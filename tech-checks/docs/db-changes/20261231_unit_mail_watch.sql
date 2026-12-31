-- Tech Check. Emails about a down unit sent outside COS show on its card (James, 31 Dec 2026 7:41 AM CT, photo of
-- Sniper 227: "I see this unit doesn't have an email that I sent on the bottom and the follow up I did after"; 7:43 AM "A"
-- = connect a mailbox read-only once and let COS find "Camera offline | <unit>" emails and their replies by itself).
-- The Owner connects one camerasonsite.com Gmail, read only (gmail.readonly). Its refresh token is kept in Vault as
-- cos_mail_watch_refresh and is never returned to a screen. Every 15 min cos-mail-watch reads only messages whose subject
-- says "camera offline", headers only (no message body), and keeps per message: the unit named in the subject, first
-- email / follow-up / customer reply / automatic reply, who sent it (our sign-in name, or the customer's domain), how many
-- people it went to, and when. No subject line, no address, no words of the email. Kept 60 days.
-- cos_unit_actions_v1 (read by cos-down-alerts for the card's "Done so far") gains these rows as kinds gmail_first /
-- gmail_follow / gmail_reply / gmail_auto; an email COS itself sent from the card is not listed twice.
-- No cron change here (the job is its own step), no audit action, nothing written to Gmail.

create table if not exists app_private.mail_watch (
  id smallint primary key default 1 check (id = 1),
  email text, connected_at timestamptz, connected_by uuid,
  last_run timestamptz, last_ok timestamptz, last_error text
);
alter table app_private.mail_watch enable row level security;

create table if not exists app_private.unit_mail_seen (
  msg_id text primary key check (msg_id ~ '^[0-9a-f]{8,32}$'),
  thread_id text not null check (thread_id ~ '^[0-9a-f]{8,32}$'),
  unit text not null check (length(unit) between 1 and 60),
  kind text not null check (kind in ('first','follow','reply','auto')),
  by text check (by is null or length(by) <= 80),
  to_count integer check (to_count is null or to_count between 0 and 200),
  sent_at timestamptz not null,
  saved_at timestamptz not null default now()
);
create index if not exists unit_mail_seen_sent_idx on app_private.unit_mail_seen (sent_at desc);
alter table app_private.unit_mail_seen enable row level security;

-- Who may connect (Owner) and read the status (Owner, IT).
create or replace function public.cos_mail_watch_role_v1(p_actor uuid)
returns text language sql stable security definer set search_path to '' as $$
  select p.role::text from public.profiles p
   where p.user_id = p_actor and p.active is true and p.archived_at is null and p.role::text in ('owner','it') limit 1;
$$;

create or replace function public.cos_mail_watch_connect_v1(p_token text, p_email text, p_actor uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare v_id uuid;
begin
  if coalesce(public.cos_mail_watch_role_v1(p_actor), '') <> 'owner' then raise exception 'owner only'; end if;
  if p_token is null or length(p_token) not between 20 and 2048 then raise exception 'bad token'; end if;
  if p_email is null or p_email !~* '^[a-z0-9._%+-]+@camerasonsite\.com$' then raise exception 'bad mailbox'; end if;
  select id into v_id from vault.secrets where name = 'cos_mail_watch_refresh';
  if v_id is null then perform vault.create_secret(p_token, 'cos_mail_watch_refresh', 'COS mail watch: Gmail read-only refresh token');
  else perform vault.update_secret(v_id, p_token); end if;
  insert into app_private.mail_watch (id, email, connected_at, connected_by, last_error)
       values (1, lower(p_email), now(), p_actor, null)
  on conflict (id) do update set email = excluded.email, connected_at = excluded.connected_at,
       connected_by = excluded.connected_by, last_error = null;
end $$;

create or replace function public.cos_mail_watch_disconnect_v1(p_actor uuid)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if coalesce(public.cos_mail_watch_role_v1(p_actor), '') <> 'owner' then raise exception 'owner only'; end if;
  delete from vault.secrets where name = 'cos_mail_watch_refresh';
  update app_private.mail_watch set email = null, connected_at = null, connected_by = null, last_error = null where id = 1;
end $$;

create or replace function public.cos_mail_watch_token_v1()
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('token', (select decrypted_secret from vault.decrypted_secrets where name = 'cos_mail_watch_refresh' limit 1),
                            'email', (select email from app_private.mail_watch where id = 1));
$$;

create or replace function public.cos_mail_watch_status_v1()
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'connected', exists(select 1 from vault.secrets where name = 'cos_mail_watch_refresh'),
    'email', w.email, 'connectedAt', w.connected_at, 'lastRun', w.last_run, 'lastOk', w.last_ok, 'lastError', w.last_error,
    'emails', (select count(*) from app_private.unit_mail_seen s where s.sent_at > now() - interval '14 days'))
  from (select 1) one left join app_private.mail_watch w on w.id = 1;
$$;

-- The message ids of the list that COS already has, so a run only fetches new ones.
create or replace function public.cos_mail_watch_known_v1(p_ids text[])
returns text[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(msg_id), '{}') from app_private.unit_mail_seen where msg_id = any(coalesce(p_ids, '{}'));
$$;

-- Units we have already emailed about (last 21 days), letters and digits only, so a later email of ours is a follow-up.
create or replace function public.cos_mail_watch_units_v1()
returns text[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(distinct upper(regexp_replace(unit, '[^A-Za-z0-9]', '', 'g'))), '{}')
    from app_private.unit_mail_seen where kind in ('first','follow') and sent_at > now() - interval '21 days';
$$;

create or replace function public.cos_mail_watch_save_v1(p_rows jsonb, p_error text)
returns integer language plpgsql security definer set search_path to '' as $$
declare n integer := 0;
begin
  if jsonb_typeof(p_rows) = 'array' then
    insert into app_private.unit_mail_seen (msg_id, thread_id, unit, kind, by, to_count, sent_at)
    select r->>'id', r->>'thread', left(r->>'unit', 60), r->>'kind', nullif(left(r->>'by', 80), ''),
           case when jsonb_typeof(r->'to') = 'number' then least((r->>'to')::int, 200) end, (r->>'at')::timestamptz
      from jsonb_array_elements(p_rows) r
     where r->>'kind' in ('first','follow','reply','auto') and coalesce(r->>'unit','') <> ''
    on conflict (msg_id) do nothing;
    get diagnostics n = row_count;
  end if;
  delete from app_private.unit_mail_seen where sent_at < now() - interval '60 days';
  insert into app_private.mail_watch (id, last_run, last_ok, last_error)
       values (1, now(), case when p_error is null then now() end, left(p_error, 300))
  on conflict (id) do update set last_run = now(),
       last_ok = case when p_error is null then now() else app_private.mail_watch.last_ok end,
       last_error = left(p_error, 300);
  return n;
end $$;

-- cos_unit_actions_v1, the same answer plus the emails the mailbox shows (the 28 Dec text, with one more union).
create or replace function public.cos_unit_actions_v1(p_days integer default 14)
returns jsonb language sql stable security definer set search_path to '' as $$
with lim as (select now() - make_interval(days => least(greatest(coalesce(p_days, 14), 1), 60)) as since)
select coalesce(jsonb_agg(x order by x->>'at' desc), '[]'::jsonb) from (
  select jsonb_build_object('kind', 'customer_email', 'product', m.product, 'unit', m.unit, 'at', m.sent_at,
           'to', coalesce(jsonb_array_length(case when jsonb_typeof(m.mail->'to') = 'array' then m.mail->'to' end), 0),
           'subject', left(coalesce(m.mail->>'subject', ''), 160),
           'by', (select split_part(u.email, '@', 1) from auth.users u where u.id = m.actor)) x
    from app_private.customer_down_mails m, lim
   where m.state = 'sent' and m.sent_at > lim.since
  union all
  select jsonb_build_object('kind', 'alert_email', 'product', a.product, 'unit', a.unit_label, 'at', a.finished_at,
           'to', null, 'subject', null,
           'by', (select split_part(u.email, '@', 1) from auth.users u where u.id = a.actor)) x
    from app_private.alert_mail_log a, lim
   where a.state = 'sent' and a.finished_at > lim.since
  union all
  -- Seen in the connected mailbox. An email COS sent from the card is already listed above: leave out its copy (same Gmail
  -- message, or our own email about the same unit within 3 minutes of a card send).
  select jsonb_build_object('kind', 'gmail_' || s.kind, 'product', null, 'unit', s.unit, 'at', s.sent_at,
           'to', s.to_count, 'subject', null, 'by', s.by, 'thread', s.thread_id) x
    from app_private.unit_mail_seen s, lim
   where s.sent_at > lim.since
     and not exists (select 1 from app_private.customer_down_mails m
                      where m.state = 'sent' and (m.gmail = s.msg_id or (s.kind in ('first','follow')
                        and upper(regexp_replace(coalesce(m.unit,''), '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(s.unit, '[^A-Za-z0-9]', '', 'g'))
                        and abs(extract(epoch from (m.sent_at - s.sent_at))) < 180)))
) s;
$$;

revoke all on function public.cos_mail_watch_role_v1(uuid), public.cos_mail_watch_connect_v1(text, text, uuid),
  public.cos_mail_watch_disconnect_v1(uuid), public.cos_mail_watch_token_v1(), public.cos_mail_watch_status_v1(),
  public.cos_mail_watch_known_v1(text[]), public.cos_mail_watch_units_v1(), public.cos_mail_watch_save_v1(jsonb, text), public.cos_unit_actions_v1(integer)
  from public, anon, authenticated;
grant execute on function public.cos_mail_watch_role_v1(uuid), public.cos_mail_watch_connect_v1(text, text, uuid),
  public.cos_mail_watch_disconnect_v1(uuid), public.cos_mail_watch_token_v1(), public.cos_mail_watch_status_v1(),
  public.cos_mail_watch_known_v1(text[]), public.cos_mail_watch_units_v1(), public.cos_mail_watch_save_v1(jsonb, text), public.cos_unit_actions_v1(integer)
  to service_role;

-- Rollback (cron job first, then):
-- select cron.unschedule('cos-mail-watch');
-- re-run tech-checks/docs/db-changes/20261228_unit_actions.sql (puts cos_unit_actions_v1 back);
-- drop function if exists public.cos_mail_watch_save_v1(jsonb, text), public.cos_mail_watch_known_v1(text[]), public.cos_mail_watch_units_v1(),
--   public.cos_mail_watch_status_v1(), public.cos_mail_watch_token_v1(), public.cos_mail_watch_disconnect_v1(uuid),
--   public.cos_mail_watch_connect_v1(text, text, uuid), public.cos_mail_watch_role_v1(uuid);
-- delete from vault.secrets where name = 'cos_mail_watch_refresh';
-- drop table if exists app_private.unit_mail_seen, app_private.mail_watch;

-- Step 2, after cos-mail-watch is deployed (verify_jwt off) and the Owner has connected Gmail:
-- select cron.schedule('cos-mail-watch', '10,25,40,55 * * * *', $c$
--   select net.http_post(url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-mail-watch',
--     headers:=jsonb_build_object('Content-Type','application/json','x-camera-cron-secret',
--       (select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret' limit 1)),
--     body:='{}'::jsonb, timeout_milliseconds:=60000)
--   where exists(select 1 from vault.secrets where name='cos_mail_watch_refresh');
-- $c$);
-- (shares minutes with jobs 8 and 24; no minute is free; it calls only while a mailbox is connected)
