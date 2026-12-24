-- Text replies: COS reads what customers text back. STATUS: APPLIED 24 Dec 2026 ~18:08 UTC (12:08 PM CT) on James's "a", migration `cos_text_replies_v1`.
-- Checked after: reply reading off, three tables RLS on with no policy, ten functions service_role only, a rolled-back
-- round trip stored and replaced the vault secret (one row), nothing left behind.
-- Tech Check project (goqrnolcvqnirjmzaeyk).
--
-- James Martin, 24 Dec 2026, 10:27 AM CT: "i sent a test text to myself and replied back."; 10:36 AM: "you can get it
-- to work with cos so that it reads it and then updates the schedules on cameras and accounts when they reply on or
-- before the due date".
--
-- Dialpad pushes each incoming text to cos-text-blast (its /inbound path), signed with a secret only COS and Dialpad
-- hold. A reply of 1 (closed) or 2 (no change) from a person the Holiday calendar texted about ONE site, on or before
-- the holiday's last day to answer, is saved as that site's answer through the answer page's own save, so Watchful and
-- the cameras follow exactly as they do for a link answer. STOP takes the number off the list. Anything else (other
-- words, a late reply, a person with several sites, a person with no open holiday question) is kept for the Owner.
-- Only a text sent to the office line the holiday texts go from is read at all, and only from a number COS has
-- texted (asked by the Holiday calendar, or texted from Text customers in the last 30 days): any other text is
-- dropped by the function or by the claim below, unread and unsaved.
--
-- THIS CHANGES A RULE: COS now keeps the words of a reply, for 30 days, so the Owner can read what COS could not.
-- It still keeps no words of what it sends. A sender is still a keyed hash plus the last four digits.
--
--   app_private.text_reply_settings (one row)  reply reading on or off, the Dialpad webhook and subscription ids.
--   app_private.text_reply_asks                who the Holiday calendar texted about which site (hash, last four, name).
--   app_private.text_replies                   each incoming text: what it was, what COS did, the words (30 days).
--   vault secret 'dialpad_sms_webhook_secret'  the signing secret (never in a table, a file or an answer to a browser).
-- Ten functions, all service_role only. No cron job, audit action or existing object changes.
--
-- Apply this BEFORE deploying cos-text-blast (its reads name these functions). Reply reading stays OFF until the Owner
-- turns it on from Text customers.
--
-- ROLLBACK (after turning reply reading off on the screen, which removes the Dialpad webhook, and redeploying the
-- cos-text-blast v6 loader pinned to 41fdbb1 and the holiday-cal v10 loader pinned to 41fdbb1):
--   drop function if exists public.cos_text_reply_confirm_v1(bigint,text), public.cos_text_reply_handle_v1(bigint,text), public.cos_text_replies_v1(), public.cos_text_reply_finish_v1(bigint,text,text,text,text,text,text),
--     public.cos_text_reply_claim_v1(text,text,text,text,text), public.cos_text_reply_open_v1(text), public.cos_text_reply_asks_v1(jsonb),
--     public.cos_text_reply_secret_v1(), public.cos_text_reply_settings_set_v1(boolean,text,text,text,text), public.cos_text_reply_settings_v1();
--   drop table if exists app_private.text_replies, app_private.text_reply_asks, app_private.text_reply_settings;
--   delete from vault.secrets where name = 'dialpad_sms_webhook_secret';

create table if not exists app_private.text_reply_settings (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  webhook_id text check (webhook_id is null or webhook_id ~ '^[0-9]{1,24}$'),
  subscription_id text check (subscription_id is null or subscription_id ~ '^[0-9]{1,24}$'),
  turned_on_at timestamptz,
  turned_on_by text check (turned_on_by is null or length(turned_on_by) <= 80),
  last_event_at timestamptz,
  proven_at timestamptz,       -- the first reply that arrived WITH its words: only then are customers told they can reply
  wordless_at timestamptz      -- the last reply that arrived without words (the Dialpad key lacks Message content export)
);
insert into app_private.text_reply_settings (id) values (1) on conflict (id) do nothing;
alter table app_private.text_reply_settings enable row level security;
revoke all on app_private.text_reply_settings from public, anon, authenticated;

create table if not exists app_private.text_reply_asks (
  phone_hash text not null check (phone_hash ~ '^[0-9a-f]{64}$'),
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  person text check (person is null or length(person) <= 60),
  holiday_label text not null check (holiday_label ~ '^[a-z0-9_]{3,60}$'),
  site_label text not null check (length(site_label) between 1 and 200),
  sites_in_text int not null default 1 check (sites_in_text between 1 and 200),
  practice boolean not null default false,
  asked_at timestamptz not null default now(),
  primary key (phone_hash, holiday_label, site_label)
);
alter table app_private.text_reply_asks enable row level security;
revoke all on app_private.text_reply_asks from public, anon, authenticated;

create table if not exists app_private.text_replies (
  id bigserial primary key,
  event_id text not null unique check (length(event_id) between 1 and 40),
  received_at timestamptz not null default now(),
  phone_hash text not null check (phone_hash ~ '^[0-9a-f]{64}$'),
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  line_last4 text check (line_last4 is null or line_last4 ~ '^[0-9]{4}$'),
  body text check (body is null or length(body) <= 600),
  kind text not null default 'pending' check (kind in ('pending', 'answer', 'stop', 'start', 'late', 'unclear', 'multi', 'unknown', 'wordless', 'refused')),
  person text check (person is null or length(person) <= 60),
  holiday_label text,
  site_label text,
  choice text check (choice is null or choice in ('closed', 'normal')),
  result text check (result is null or length(result) <= 300),
  confirm text check (confirm is null or confirm in ('sent', 'failed')),
  handled_at timestamptz,
  handled_by text check (handled_by is null or length(handled_by) <= 80)
);
create index if not exists text_replies_recent on app_private.text_replies (received_at desc);
create index if not exists text_replies_phone on app_private.text_replies (phone_hash, received_at desc);
alter table app_private.text_replies enable row level security;
revoke all on app_private.text_replies from public, anon, authenticated;

-- What a reply needs from the Owner: every kind COS could not act on by itself.
create or replace function public.cos_text_reply_settings_v1()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('enabled', s.enabled, 'webhook_id', s.webhook_id, 'subscription_id', s.subscription_id, 'on_at', s.turned_on_at, 'on_by', s.turned_on_by,
    'last_event_at', s.last_event_at, 'proven_at', s.proven_at, 'wordless_at', s.wordless_at,
    'open', (select count(*) from app_private.text_replies r where r.handled_at is null and r.received_at > now() - interval '30 days'
      and (r.kind in ('start', 'late', 'unclear', 'multi', 'unknown', 'wordless', 'refused') or (r.kind = 'pending' and r.received_at < now() - interval '5 minutes'))))
  from app_private.text_reply_settings s where s.id = 1
$$;

-- Turns reply reading on (with the ids Dialpad gave and the signing secret) or off. The secret goes to the vault.
create or replace function public.cos_text_reply_settings_set_v1(p_enabled boolean, p_webhook text, p_subscription text, p_secret text, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_enabled is null then return jsonb_build_object('ok', false, 'error', 'bad_request'); end if;
  if p_enabled then
    if coalesce(p_webhook, '') !~ '^[0-9]{1,24}$' or coalesce(p_subscription, '') !~ '^[0-9]{1,24}$' or length(coalesce(p_secret, '')) < 32 then
      return jsonb_build_object('ok', false, 'error', 'bad_request'); end if;
    select id into v_id from vault.secrets where name = 'dialpad_sms_webhook_secret';
    if v_id is null then perform vault.create_secret(p_secret, 'dialpad_sms_webhook_secret', 'Signs the incoming-text events Dialpad sends COS');
    else perform vault.update_secret(v_id, p_secret); end if;
    -- A new subscription is made with whatever the key allows now, so "arrives with its words" is proven again.
    update app_private.text_reply_settings set enabled = true, webhook_id = p_webhook, subscription_id = p_subscription, turned_on_at = now(),
      turned_on_by = left(coalesce(nullif(btrim(p_name), ''), 'COS Owner'), 80), proven_at = null, wordless_at = null where id = 1;
  else
    update app_private.text_reply_settings set enabled = false, webhook_id = null, subscription_id = null, proven_at = null where id = 1;
  end if;
  return jsonb_build_object('ok', true, 'enabled', p_enabled);
end $$;

create or replace function public.cos_text_reply_secret_v1()
returns text language sql stable security definer set search_path = '' as $$
  select d.decrypted_secret from vault.decrypted_secrets d where d.name = 'dialpad_sms_webhook_secret' limit 1
$$;

-- Who the Holiday calendar just texted about which site. One row per person per site per holiday; a reminder refreshes it.
create or replace function public.cos_text_reply_asks_v1(p_rows jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int := 0;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then return 0; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    continue when coalesce(r->>'hash', '') !~ '^[0-9a-f]{64}$' or coalesce(r->>'last4', '') !~ '^[0-9]{4}$'
      or coalesce(r->>'label', '') !~ '^[a-z0-9_]{3,60}$' or length(btrim(coalesce(r->>'site', ''))) not between 1 and 200;
    insert into app_private.text_reply_asks (phone_hash, last4, person, holiday_label, site_label, sites_in_text, practice)
      values (r->>'hash', r->>'last4', nullif(left(btrim(coalesce(r->>'name', '')), 60), ''), r->>'label', btrim(r->>'site'),
        case when (r->>'sites') ~ '^[0-9]{1,3}$' then greatest(1, least(200, (r->>'sites')::int)) else 1 end, coalesce(r->>'practice', '') = 'true')
      on conflict (phone_hash, holiday_label, site_label) do update set last4 = excluded.last4, person = coalesce(excluded.person, app_private.text_reply_asks.person),
        sites_in_text = excluded.sites_in_text, practice = excluded.practice, asked_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;

-- The sites a number was asked about, for holidays that are approved and not over. The answer token never leaves the server.
create or replace function public.cos_text_reply_open_v1(p_hash text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('label', a.holiday_label, 'holiday', c.name, 'site', a.site_label, 'person', a.person, 'sites', a.sites_in_text,
    'practice', c.practice, 'answer_by', c.answer_by, 'token', s.answer_token) order by a.asked_at desc), '[]'::jsonb)
  from app_private.text_reply_asks a
  join public.holiday_calendar c on c.label = a.holiday_label and c.status = 'approved'
    and (c.end_local::timestamp at time zone 'America/Chicago') > now()
  join public.holiday_form_sends s on s.holiday_label = a.holiday_label and s.site_label = a.site_label and s.answer_token is not null and s.status <> 'removed'
  where a.phone_hash = p_hash
$$;

-- One incoming text, once: the id it will be finished under, or null when Dialpad sent it before (or one number is flooding).
create or replace function public.cos_text_reply_claim_v1(p_event text, p_hash text, p_last4 text, p_line4 text, p_body text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if length(coalesce(p_event, '')) not between 1 and 40 or coalesce(p_hash, '') !~ '^[0-9a-f]{64}$' or coalesce(p_last4, '') !~ '^[0-9]{4}$' then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('cos-text-reply:' || p_hash, 31));
  delete from app_private.text_replies where received_at < now() - interval '30 days';
  delete from app_private.text_reply_asks where asked_at < now() - interval '120 days';
  update app_private.text_reply_settings set last_event_at = now(),
    proven_at = case when p_body is not null then coalesce(proven_at, now()) else proven_at end,
    wordless_at = case when p_body is null then now() else wordless_at end where id = 1;
  -- A text from a number COS has not texted is not a reply to COS: it is not kept, not even counted.
  if not exists (select 1 from app_private.text_reply_asks a where a.phone_hash = p_hash)
    and not exists (select 1 from app_private.text_sends s where s.phone_hash = p_hash and s.created_at > now() - interval '30 days') then return null; end if;
  if (select count(*) from app_private.text_replies r where r.phone_hash = p_hash and r.received_at > now() - interval '1 day') >= 20 then return null; end if;
  if (select count(*) from app_private.text_replies r where r.received_at > now() - interval '1 day') >= 1000 then return null; end if;
  insert into app_private.text_replies (event_id, phone_hash, last4, line_last4, body)
    values (p_event, p_hash, p_last4, case when coalesce(p_line4, '') ~ '^[0-9]{4}$' then p_line4 end, nullif(left(coalesce(p_body, ''), 600), ''))
    on conflict (event_id) do nothing returning id into v_id;
  return v_id;
end $$;

create or replace function public.cos_text_reply_finish_v1(p_id bigint, p_kind text, p_person text, p_label text, p_site text, p_choice text, p_result text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_kind not in ('answer', 'stop', 'start', 'late', 'unclear', 'multi', 'unknown', 'wordless', 'refused') then return false; end if;
  update app_private.text_replies set kind = p_kind, person = nullif(left(btrim(coalesce(p_person, '')), 60), ''), holiday_label = nullif(p_label, ''), site_label = nullif(left(coalesce(p_site, ''), 200), ''),
    choice = case when p_choice in ('closed', 'normal') then p_choice end, result = nullif(left(coalesce(p_result, ''), 300), '')
    where id = p_id and kind = 'pending';
  return found;
end $$;

-- For the Owner's screen: the setting, what needs reading, and the last ones COS handled by itself.
create or replace function public.cos_text_replies_v1()
returns jsonb language sql stable security definer set search_path = '' as $$
  with r as (
    select t.*, (t.kind in ('start', 'late', 'unclear', 'multi', 'unknown', 'wordless', 'refused') or (t.kind = 'pending' and t.received_at < now() - interval '5 minutes')) as look,
      (select c.name from public.holiday_calendar c where c.label = t.holiday_label) as holiday
    from app_private.text_replies t where t.received_at > now() - interval '30 days'),
  row as (
    select r.look, r.handled_at, r.received_at, jsonb_build_object('id', r.id, 'at', r.received_at, 'last4', r.last4, 'person', r.person, 'kind', r.kind, 'words', r.body, 'holiday', r.holiday,
      'site', r.site_label, 'choice', r.choice, 'result', r.result, 'confirm', r.confirm, 'handled_at', r.handled_at, 'handled_by', r.handled_by) as j from r)
  select jsonb_build_object(
    'settings', public.cos_text_reply_settings_v1(),
    'open', coalesce((select jsonb_agg(x.j order by x.received_at desc) from (select * from row where look and handled_at is null order by received_at desc limit 60) x), '[]'::jsonb),
    'done', coalesce((select jsonb_agg(x.j order by x.received_at desc) from (select * from row where not look or handled_at is not null order by received_at desc limit 40) x), '[]'::jsonb))
$$;

create or replace function public.cos_text_reply_handle_v1(p_id bigint, p_name text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update app_private.text_replies set handled_at = now(), handled_by = left(coalesce(nullif(btrim(p_name), ''), 'COS Owner'), 80) where id = p_id and handled_at is null;
  return found;
end $$;

-- The confirmation text COS sent back (or could not).
create or replace function public.cos_text_reply_confirm_v1(p_id bigint, p_confirm text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_confirm not in ('sent', 'failed') then return false; end if;
  update app_private.text_replies set confirm = p_confirm where id = p_id;
  return found;
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.cos_text_reply_settings_v1()', 'public.cos_text_reply_settings_set_v1(boolean,text,text,text,text)', 'public.cos_text_reply_secret_v1()',
    'public.cos_text_reply_asks_v1(jsonb)', 'public.cos_text_reply_open_v1(text)', 'public.cos_text_reply_claim_v1(text,text,text,text,text)',
    'public.cos_text_reply_finish_v1(bigint,text,text,text,text,text,text)', 'public.cos_text_replies_v1()', 'public.cos_text_reply_handle_v1(bigint,text)',
    'public.cos_text_reply_confirm_v1(bigint,text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon, authenticated';
    execute 'grant execute on function ' || f || ' to service_role';
  end loop;
end $$;

-- Check after applying:
--   select public.cos_text_reply_settings_v1();   -- enabled false, open 0
--   select count(*) from pg_policies where schemaname = 'app_private' and tablename like 'text_repl%';   -- 0
--   select has_function_privilege('anon', 'public.cos_text_reply_secret_v1()', 'execute');   -- false
