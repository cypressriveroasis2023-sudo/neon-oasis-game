-- APPLIED 2026-12-03 ~22:50 UTC on James's go ("GO", 16:47 CT), migration cos_down_email_v1 (this text without the
-- cron comments). Mode set to 'dry_run' (James only). AT&T contact set in config at apply time (not in the repo).
-- Cron jobs 22 and 23 scheduled as below.
--
-- Tech Check (goqrnolcvqnirjmzaeyk). Down-unit emails (James, Thu 3 Dec 2026), function cos-down-unit-email.
-- Not under tech-checks/supabase/migrations/ (pinned by the verify workflow).
-- Rollback: 20261203_down_unit_email_techcheck_rollback.sql. Runbook: 20261203_down_unit_email.md.
--
-- Touches: new app_private tables and public functions only. camera_devices, camera_health_current and
-- camera_unit_routers are READ, never written. No camera_inventory_audit row and no new audit action value, so the
-- sweep allow-list (cos_tracker_endpoint_claims_v1) is not touched. No secret is stored in any table.
-- Mode starts 'off'. Going to 'dry_run' and then 'live' is a one-line update each, on James's go (runbook).

-- ---------- config (one row) ----------
create table if not exists app_private.down_email_config (
  singleton boolean primary key default true check (singleton),
  mode text not null default 'off' check (mode in ('off', 'dry_run', 'live')),
  settings jsonb not null default '{}'::jsonb,   -- see rules.ts Config; office_phone, att_contact, class_overrides go here
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into app_private.down_email_config (singleton, mode, settings, updated_by)
values (true, 'off', jsonb_build_object('office_phone', null, 'att_contact', null, 'class_overrides', '{}'::jsonb), 'NOT_APPLIED record 20261203')
on conflict (singleton) do nothing;

-- ---------- per-unit state ----------
create table if not exists app_private.down_email_units (
  unit_key text primary key,                     -- e.g. 'SNIPER:302', 'SPOTTER:230', 'SOLAR SPOTTER:2'
  product_id text,                               -- mHelp A#
  label text,
  state text not null check (state in ('up', 'pending', 'down', 'unknown', 'baseline_down', 'out_of_scope')),
  pending_since timestamptz,
  last_answer_at timestamptz,                    -- last time the cloud TCP check got an answer
  last_probe_at timestamptz,
  last_probe_result text,
  site_key text,
  site_since timestamptz,
  placement text,
  outage_id text,
  checks jsonb not null default '[]'::jsonb,
  reason text,
  updated_at timestamptz not null default now()
);

-- ---------- one row per outage ----------
create table if not exists app_private.down_email_outages (
  id text primary key,
  unit_key text not null,
  product_id text,
  label text,
  started_at timestamptz not null,               -- the first failed check
  confirmed_at timestamptz not null,             -- the second failed check
  cls text not null check (cls in ('solar', '110', '110_presumed', 'ambiguous')),
  why text,
  route jsonb not null,                          -- {group,to,cc,bcc,label}
  customer_state text not null,
  internal_sent boolean not null default false,
  closed_at timestamptz,
  back_state text not null default 'none',
  facts jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists down_email_outages_open on app_private.down_email_outages (unit_key) where closed_at is null;

-- ---------- one row per email: the claim makes every email go once ----------
create table if not exists app_private.down_email_sends (
  outage_id text not null,
  kind text not null,
  mode text not null,
  state text not null check (state in ('claimed', 'sent', 'failed', 'review')),
  recipients jsonb not null,                     -- intended to/cc/bcc, delivered_to (James only in dry_run), subject
  gmail_id text,
  error text,
  attempts integer not null default 1,
  claimed_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (outage_id, kind)
);

-- ---------- audit: every check, decision and email ----------
create table if not exists app_private.down_email_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  unit_key text,
  product_id text,
  kind text not null check (kind in ('check', 'decision', 'email', 'run')),
  decision text not null,
  detail jsonb not null default '{}'::jsonb,
  mode text not null
);
create index if not exists down_email_log_at on app_private.down_email_log (at desc);
create index if not exists down_email_log_unit on app_private.down_email_log (unit_key, at desc);

revoke all on table app_private.down_email_config, app_private.down_email_units, app_private.down_email_outages,
  app_private.down_email_sends, app_private.down_email_log from public, anon, authenticated;

-- ---------- worker functions (service_role only) ----------
create or replace function public.cos_down_email_load_v1()
 returns jsonb language sql stable security definer set search_path to 'public', 'app_private', 'pg_temp'
as $function$
  select jsonb_build_object(
    'config', coalesce((select c.settings || jsonb_build_object('mode', c.mode) from app_private.down_email_config c where c.singleton), '{"mode":"off"}'::jsonb),
    'units', coalesce((select jsonb_agg(to_jsonb(u) - 'updated_at') from app_private.down_email_units u), '[]'::jsonb),
    'outages', coalesce((select jsonb_agg(to_jsonb(o) - 'updated_at') from app_private.down_email_outages o
                          where o.closed_at is null or o.back_state = 'pending_window'), '[]'::jsonb))
$function$;

-- The units Tech Check monitors, one row per unit: its IPs (never logged or emailed), how many cameras, how many read
-- 'offline' within p_fresh_minutes, and whether an InHand router reads online. Unknown/stale/verifying never count.
create or replace function public.cos_down_email_techcheck_v1(p_fresh_minutes integer default 45)
 returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('name', u.unit_key, 'ips', u.ips, 'cams', u.cams, 'offlineFresh', u.off, 'routerOnline', r.online)), '[]'::jsonb)
    from (select d.unit_key,
                 coalesce(jsonb_agg(distinct host(d.public_ip)) filter (where d.public_ip is not null), '[]'::jsonb) as ips,
                 count(*) as cams,
                 count(*) filter (where h.overall_status = 'offline'
                                    and h.checked_at > now() - make_interval(mins => greatest(5, least(coalesce(p_fresh_minutes, 45), 180)))) as off
            from public.camera_devices d
            left join public.camera_health_current h on h.camera_device_id = d.id
           where coalesce(d.monitoring_enabled, false)
             and not coalesce(d.do_not_use, false)
             and coalesce(d.activation_state, '') <> 'deactivated'
             and lower(coalesce(d.organization, '')) <> 'root'
             and d.monitoring_profile in ('sniper', 'camv', 'nvr', 'solar_spotter')
             and d.unit_key is not null
           group by d.unit_key) u
    left join lateral (select bool_or(lower(coalesce(x.current_status, '')) = 'online') as online
                         from public.camera_unit_routers x where x.unit_key = u.unit_key) r on true
$function$;

create or replace function public.cos_down_email_save_v1(p jsonb)
 returns integer language plpgsql security definer set search_path to 'public', 'app_private', 'pg_temp'
as $function$
declare n integer := 0;
begin
  if jsonb_typeof(p) <> 'object' or jsonb_array_length(coalesce(p->'units', '[]')) > 2000
     or jsonb_array_length(coalesce(p->'log', '[]')) > 5000 then raise exception 'bad save'; end if;
  insert into app_private.down_email_units as t (unit_key, product_id, label, state, pending_since, last_answer_at, last_probe_at,
         last_probe_result, site_key, site_since, placement, outage_id, checks, reason, updated_at)
  select x.unit_key, x.product_id, x.label, x.state, x.pending_since, x.last_answer_at, x.last_probe_at, left(x.last_probe_result, 300),
         x.site_key, x.site_since, x.placement, x.outage_id, coalesce(x.checks, '[]'), left(x.reason, 300), now()
    from jsonb_populate_recordset(null::app_private.down_email_units, coalesce(p->'units', '[]')) x
  on conflict (unit_key) do update set product_id = excluded.product_id, label = excluded.label, state = excluded.state,
         pending_since = excluded.pending_since, last_answer_at = excluded.last_answer_at, last_probe_at = excluded.last_probe_at,
         last_probe_result = excluded.last_probe_result, site_key = excluded.site_key, site_since = excluded.site_since,
         placement = excluded.placement, outage_id = excluded.outage_id, checks = excluded.checks, reason = excluded.reason, updated_at = now();
  insert into app_private.down_email_outages as t (id, unit_key, product_id, label, started_at, confirmed_at, cls, why, route,
         customer_state, internal_sent, closed_at, back_state, facts, updated_at)
  select x.id, x.unit_key, x.product_id, x.label, x.started_at, x.confirmed_at, x.cls, x.why, x.route, x.customer_state,
         coalesce(x.internal_sent, false), x.closed_at, coalesce(x.back_state, 'none'), coalesce(x.facts, '{}'), now()
    from jsonb_populate_recordset(null::app_private.down_email_outages, coalesce(p->'outages', '[]')) x
  on conflict (id) do update set customer_state = excluded.customer_state, internal_sent = excluded.internal_sent,
         closed_at = excluded.closed_at, back_state = excluded.back_state, updated_at = now();
  insert into app_private.down_email_log (at, unit_key, product_id, kind, decision, detail, mode)
  select coalesce((l->>'at')::timestamptz, now()), l->>'unit_key', l->>'product_id', l->>'kind', left(l->>'decision', 80),
         coalesce(l->'detail', '{}'), coalesce(l->>'mode', 'off')
    from jsonb_array_elements(coalesce(p->'log', '[]')) l;
  get diagnostics n = row_count;
  delete from app_private.down_email_log where at < now() - interval '180 days';
  return n;
end $function$;

-- true once per (outage, kind). A failed send may be claimed again; a sent or 'review' one never.
create or replace function public.cos_down_email_claim_v1(p_outage text, p_kind text, p_mode text, p_mail jsonb)
 returns boolean language plpgsql security definer set search_path to 'public', 'app_private', 'pg_temp'
as $function$
declare ok boolean;
begin
  insert into app_private.down_email_sends as s (outage_id, kind, mode, state, recipients)
  values (left(p_outage, 80), left(p_kind, 60), p_mode, 'claimed', coalesce(p_mail, '{}'))
  on conflict (outage_id, kind) do update set state = 'claimed', mode = excluded.mode, recipients = excluded.recipients,
         attempts = s.attempts + 1, claimed_at = now(), error = null, finished_at = null
   where s.state = 'failed' and s.attempts < 5
  returning true into ok;
  return coalesce(ok, false);
end $function$;

create or replace function public.cos_down_email_finish_v1(p_outage text, p_kind text, p_state text, p_gmail text, p_error text)
 returns void language sql security definer set search_path to 'public', 'app_private', 'pg_temp'
as $function$
  update app_private.down_email_sends set state = p_state, gmail_id = left(p_gmail, 100), error = left(p_error, 300), finished_at = now()
   where outage_id = p_outage and kind = p_kind and state = 'claimed' and p_state in ('sent', 'failed', 'review')
$function$;

create or replace function public.cos_down_email_summary_v1(p_days integer default 7)
 returns jsonb language sql stable security definer set search_path to 'public', 'app_private', 'pg_temp'
as $function$
  with w as (select now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 31))) as since)
  select jsonb_build_object(
    'days', greatest(1, least(coalesce(p_days, 7), 31)),
    'mode', (select mode from app_private.down_email_config where singleton),
    'decisions', coalesce((select jsonb_object_agg(k, n) from (select l.kind || ':' || l.decision as k, count(*) as n
                             from app_private.down_email_log l, w where l.at >= w.since group by 1) d), '{}'::jsonb),
    'emails', coalesce((select jsonb_agg(jsonb_build_object('unit', coalesce(o.label, s.outage_id), 'kind', s.kind,
                          'to', coalesce(s.recipients->'to', '[]'), 'subject', s.recipients->>'subject', 'at', s.finished_at) order by s.finished_at)
                          from app_private.down_email_sends s left join app_private.down_email_outages o on o.id = s.outage_id, w
                         where s.state = 'sent' and s.finished_at >= w.since), '[]'::jsonb),
    'unknown', coalesce((select jsonb_agg(jsonb_build_object('unit', u.label, 'reason', u.reason) order by u.label)
                          from app_private.down_email_units u where u.state = 'unknown'), '[]'::jsonb),
    'unwatched', coalesce((select jsonb_agg(jsonb_build_object('unit', u.label, 'reason', u.reason) order by u.label)
                          from app_private.down_email_units u where u.state = 'out_of_scope' and u.placement = 'FIELD'), '[]'::jsonb),
    'classes', coalesce((select jsonb_agg(distinct jsonb_build_object('unit', o.label, 'cls', o.cls, 'why', o.why))
                          from app_private.down_email_outages o, w where o.confirmed_at >= w.since), '[]'::jsonb))
$function$;

revoke all on function public.cos_down_email_load_v1() from public, anon, authenticated;
revoke all on function public.cos_down_email_techcheck_v1(integer) from public, anon, authenticated;
revoke all on function public.cos_down_email_save_v1(jsonb) from public, anon, authenticated;
revoke all on function public.cos_down_email_claim_v1(text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.cos_down_email_finish_v1(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.cos_down_email_summary_v1(integer) from public, anon, authenticated;
grant execute on function public.cos_down_email_load_v1(), public.cos_down_email_techcheck_v1(integer), public.cos_down_email_save_v1(jsonb),
  public.cos_down_email_claim_v1(text, text, text, jsonb), public.cos_down_email_finish_v1(text, text, text, text, text),
  public.cos_down_email_summary_v1(integer) to service_role;

-- ---------- Owner / IT read (COS sign-in) ----------
create or replace function public.cos_down_email_recent_v1(p_limit integer default 200)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'app_private', 'pg_temp'
as $function$
begin
  if not app_private.cos_verified_fleet_actor(auth.uid()) then raise exception 'Owner or IT only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'mode', (select mode from app_private.down_email_config where singleton),
    'log', coalesce((select jsonb_agg(to_jsonb(l) order by l.at desc) from (select * from app_private.down_email_log order by at desc
             limit greatest(1, least(coalesce(p_limit, 200), 1000))) l), '[]'::jsonb),
    'open', coalesce((select jsonb_agg(to_jsonb(o) order by o.confirmed_at desc) from app_private.down_email_outages o where o.closed_at is null), '[]'::jsonb));
end $function$;
revoke all on function public.cos_down_email_recent_v1(integer) from public, anon;
grant execute on function public.cos_down_email_recent_v1(integer) to authenticated;

-- ---------- cron job 22 (scheduled 2026-12-03 by the statement below, not by this file) ----------
-- Every minute, so the second check lands 5-6 minutes after the first. This shares minutes with other jobs; the
-- function is light (only units showing offline are checked, plus <= 20 background checks) and holds no lock.
-- us-east-1 as the camera sweep and speaker check (us-east-2 workers are refused by the AT&T range).
--
-- select cron.schedule('cos-down-unit-email', '* * * * *', $cron$
--   select net.http_post(
--     url := 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-down-unit-email',
--     headers := jsonb_build_object('Content-Type', 'application/json', 'x-region', 'us-east-1',
--       'x-camera-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'camera_health_cron_secret')),
--     body := '{}'::jsonb, timeout_milliseconds := 55000)
-- $cron$);
--
-- Cron job 23: rolling 7-day summary to James, daily 7:26 AM CST (13:26 UTC):
-- select cron.schedule('cos-down-unit-email-summary', '26 13 * * *', $cron$
--   select net.http_post(url := 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-down-unit-email',
--     headers := jsonb_build_object('Content-Type', 'application/json',
--       'x-camera-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'camera_health_cron_secret')),
--     body := '{"action":"summary"}'::jsonb, timeout_milliseconds := 30000)
-- $cron$);
