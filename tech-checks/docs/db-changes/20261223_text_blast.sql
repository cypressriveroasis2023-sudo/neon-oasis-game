-- Text customers (More > Text customers). James Martin, 23 Dec 2026: "Okay let's do all upgrades"; the sixth of eight:
-- "Pick sites, pick a standard message (holiday, unit down, tech on the way), and send through Dialpad. People who
-- asked off the list are skipped."
--
-- STATUS: APPLIED 23 Dec 2026 ~21:44 UTC, Tech Check (goqrnolcvqnirjmzaeyk), migration cos_text_blast_v1, on James's
-- "yes apply" (3:43 PM CT). Checked after: RLS on, 0 policies, the five functions service_role only.
--
-- Two new tables and five new functions. No cron job, audit action or existing object changes.
-- COS keeps no phone number: a number is stored only as a keyed hash the server makes (HMAC-SHA256 with the server
-- key, so it cannot be worked back) plus its last four digits for the screen. No message text is kept.
--
--   app_private.text_optouts  (RLS on, no policy)   the people who asked off the list. One row per number.
--   app_private.text_sends    (RLS on, no policy)   who sent which standard message to which number (hash) and when:
--                                                   the record, the double-send guard and the daily cap.
--   public.cos_text_claim_v1      one number of one send: 'new' (this call texts it) or why not
--                                 ('off' the list, 'already' in this send, 'recent' text in the last 10 minutes,
--                                 'cap' of 300 texts a Central day reached).
--   public.cos_text_finish_v1     the result of that text.
--   public.cos_text_optouts_v1 / cos_text_optout_set_v1   read the list; put a number on it or take it off.
--   public.cos_text_recent_v1     the last sends for the screen, and today's count.
-- All service_role only.
--
-- ROLLBACK (after replacing cos-text-blast with a 410 stub):
--   drop function if exists public.cos_text_recent_v1(), public.cos_text_optout_set_v1(text,text,text,text,boolean,uuid,text),
--     public.cos_text_optouts_v1(), public.cos_text_finish_v1(uuid,text,text,text),
--     public.cos_text_claim_v1(uuid,text,text,uuid,text,text,uuid,text);
--   drop table if exists app_private.text_sends, app_private.text_optouts;
--   (Dropping text_optouts forgets who asked off the list. Copy it out first if any row exists.)

create table if not exists app_private.text_optouts (
  phone_hash text primary key check (phone_hash ~ '^[0-9a-f]{64}$'),
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  label text check (label is null or length(label) <= 120),
  reason text check (reason is null or length(reason) <= 200),
  added_by uuid not null,
  added_by_name text not null check (length(added_by_name) <= 80),
  added_at timestamptz not null default now()
);
alter table app_private.text_optouts enable row level security;
revoke all on app_private.text_optouts from public, anon, authenticated;

create table if not exists app_private.text_sends (
  id bigserial primary key,
  request_id uuid not null,
  phone_hash text not null check (phone_hash ~ '^[0-9a-f]{64}$'),
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  site_id uuid,
  site_name text check (site_name is null or length(site_name) <= 160),
  template text not null check (template in ('holiday', 'unit_down', 'tech_on_way', 'custom')),
  state text not null default 'sending' check (state in ('sending', 'sent', 'failed', 'unknown')),
  error text check (error is null or length(error) <= 200),
  actor uuid not null,
  actor_name text not null check (length(actor_name) <= 80),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (request_id, phone_hash)
);
create index if not exists text_sends_phone on app_private.text_sends (phone_hash, created_at desc);
create index if not exists text_sends_recent on app_private.text_sends (created_at desc);
alter table app_private.text_sends enable row level security;
revoke all on app_private.text_sends from public, anon, authenticated;

create or replace function public.cos_text_claim_v1(p_request uuid, p_hash text, p_last4 text, p_site uuid, p_site_name text, p_template text, p_actor uuid, p_name text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_day timestamptz := date_trunc('day', now() at time zone 'America/Chicago') at time zone 'America/Chicago';
begin
  if p_request is null or p_actor is null or coalesce(p_hash, '') !~ '^[0-9a-f]{64}$' or coalesce(p_last4, '') !~ '^[0-9]{4}$' then return 'bad'; end if;
  perform pg_advisory_xact_lock(hashtextextended('cos-text:' || p_hash, 31));
  if exists (select 1 from app_private.text_optouts o where o.phone_hash = p_hash) then return 'off'; end if;
  if exists (select 1 from app_private.text_sends s where s.request_id = p_request and s.phone_hash = p_hash) then return 'already'; end if;
  if exists (select 1 from app_private.text_sends s where s.phone_hash = p_hash and s.state <> 'failed' and s.created_at > now() - interval '10 minutes') then return 'recent'; end if;
  -- One fleet-wide ceiling a day, so a mistake cannot text everyone twice. Counted under one lock.
  perform pg_advisory_xact_lock(hashtextextended('cos-text:day', 31));
  if (select count(*) from app_private.text_sends s where s.created_at >= v_day and s.state <> 'failed') >= 300 then return 'cap'; end if;
  insert into app_private.text_sends (request_id, phone_hash, last4, site_id, site_name, template, actor, actor_name)
    values (p_request, p_hash, p_last4, p_site, nullif(left(btrim(coalesce(p_site_name, '')), 160), ''), p_template, p_actor, left(coalesce(nullif(btrim(p_name), ''), 'COS Owner'), 80));
  return 'new';
end $$;

create or replace function public.cos_text_finish_v1(p_request uuid, p_hash text, p_state text, p_error text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_state not in ('sent', 'failed', 'unknown') then return false; end if;
  update app_private.text_sends set state = p_state, error = nullif(left(coalesce(p_error, ''), 200), ''), finished_at = now()
    where request_id = p_request and phone_hash = p_hash and state = 'sending';
  return found;
end $$;

create or replace function public.cos_text_optouts_v1()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('hash', o.phone_hash, 'last4', o.last4, 'label', o.label, 'reason', o.reason, 'by', o.added_by_name, 'at', o.added_at) order by o.added_at desc), '[]'::jsonb)
  from app_private.text_optouts o
$$;

create or replace function public.cos_text_optout_set_v1(p_hash text, p_last4 text, p_label text, p_reason text, p_on boolean, p_actor uuid, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_actor is null or p_on is null or coalesce(p_hash, '') !~ '^[0-9a-f]{64}$' or coalesce(p_last4, '') !~ '^[0-9]{4}$' then return jsonb_build_object('ok', false, 'error', 'bad_request'); end if;
  if p_on then
    insert into app_private.text_optouts (phone_hash, last4, label, reason, added_by, added_by_name)
      values (p_hash, p_last4, nullif(left(btrim(coalesce(p_label, '')), 120), ''), nullif(left(btrim(coalesce(p_reason, '')), 200), ''), p_actor, left(coalesce(nullif(btrim(p_name), ''), 'COS Owner'), 80))
      on conflict (phone_hash) do nothing;
  else
    delete from app_private.text_optouts where phone_hash = p_hash;
  end if;
  return jsonb_build_object('ok', true, 'hash', p_hash, 'off', p_on);
end $$;

create or replace function public.cos_text_recent_v1()
returns jsonb language sql stable security definer set search_path = '' as $$
  with day as (select date_trunc('day', now() at time zone 'America/Chicago') at time zone 'America/Chicago' as start),
  g as (
    select s.request_id, min(s.created_at) as at, max(s.actor_name) as by, max(s.template) as template,
      count(*) filter (where s.state = 'sent') as sent, count(*) filter (where s.state = 'failed') as failed,
      count(*) filter (where s.state in ('unknown', 'sending')) as unknown, count(distinct s.site_id) as sites
    from app_private.text_sends s where s.created_at > now() - interval '30 days' group by s.request_id order by min(s.created_at) desc limit 20)
  select jsonb_build_object(
    'today', (select count(*) from app_private.text_sends s, day where s.created_at >= day.start and s.state <> 'failed'),
    'cap', 300,
    'sends', coalesce((select jsonb_agg(jsonb_build_object('id', g.request_id, 'at', g.at, 'by', g.by, 'template', g.template, 'sent', g.sent, 'failed', g.failed, 'unknown', g.unknown, 'sites', g.sites) order by g.at desc) from g), '[]'::jsonb))
$$;

do $$
declare f text;
begin
  foreach f in array array['public.cos_text_claim_v1(uuid,text,text,uuid,text,text,uuid,text)', 'public.cos_text_finish_v1(uuid,text,text,text)', 'public.cos_text_optouts_v1()',
    'public.cos_text_optout_set_v1(text,text,text,text,boolean,uuid,text)', 'public.cos_text_recent_v1()'] loop
    execute 'revoke all on function ' || f || ' from public, anon, authenticated';
    execute 'grant execute on function ' || f || ' to service_role';
  end loop;
end $$;
