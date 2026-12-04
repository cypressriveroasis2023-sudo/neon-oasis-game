-- COS Board Fix list (James, 3 Dec 2026: "i should be able to fix it and press continue somewhere and it
-- should update and fix"). Tech Check side.
--
-- public.cos_fix_refresh_v1(actor)  asks every source for a fresh reading now: mHelp inventory sync (as cron
--                                   job 11), Star4Live/VCC and Recon (jobs 4 and 5) and the camera sweep (job 2,
--                                   skipped when the timer's own run is under way or due). Two minutes between asks.
-- public.cos_fix_log_v1(...)        one row per Continue: who, what, and what COS found after.
-- Both service_role only; called by the cos-fix-list edge function after it has checked the person's sign-in.
-- No audit-table row, no new action value, no cron job. Rollback at the end.

create table if not exists app_private.cos_fix_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  actor_id uuid not null,
  actor_name text not null check (length(actor_name) between 1 and 160),
  kind text not null check (kind ~ '^[a-z_]{1,32}$'),
  item_key text not null check (length(item_key) between 1 and 240),
  unit text check (length(unit) <= 120),
  result text not null check (result in ('fixed','not_fixed','applied','released','asked','failed')),
  detail jsonb not null default '{}'::jsonb check (pg_column_size(detail) < 8192)
);
revoke all on app_private.cos_fix_log from public, anon, authenticated;

create table if not exists app_private.cos_fix_refresh_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  actor_id uuid not null,
  reason text not null,
  request_ids bigint[] not null default '{}'
);
revoke all on app_private.cos_fix_refresh_log from public, anon, authenticated;

create or replace function public.cos_fix_refresh_v1(p_actor uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_quarter timestamptz := date_trunc('hour', v_now) + floor(extract(minute from v_now) / 15) * interval '15 minutes';
  v_last timestamptz; v_secret text; v_headers jsonb; v_ids bigint[] := '{}'; v_sweep boolean; v_reason text;
  c_base constant text := 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/';
begin
  if not app_private.cos_verified_fleet_actor(p_actor) then
    raise exception 'An active Owner or approved IT account is required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cos_fix_refresh', 0));
  select max(at) into v_last from app_private.cos_fix_refresh_log where reason = 'started';
  if v_last is not null and v_now < v_last + interval '2 minutes' then
    v_reason := 'asked_recently';
  else
    select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'camera_health_cron_secret' limit 1;
    if v_secret is null or v_secret = '' then raise exception 'A fresh reading could not be asked for' using errcode = 'PT503'; end if;
    v_headers := jsonb_build_object('Content-Type', 'application/json', 'x-camera-cron-secret', v_secret);
    -- The camera sweep is skipped while the timer's own run is going or due (same windows as cos_check_now_v1).
    v_sweep := not (v_now < v_quarter + interval '75 seconds' or v_quarter + interval '15 minutes' - v_now <= interval '20 seconds');
    v_ids := array[
      -- mHelp: the same call as cron job 11. Its own read lease refuses a second read while one runs.
      net.http_post(url := 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-mhelp-inventory-sync', headers := v_headers,
        body := '{"action":"run"}'::jsonb, timeout_milliseconds := 180000),
      net.http_post(url := c_base || 'camera-provider-reconcile', headers := v_headers, body := '{"mode":"vigilant"}'::jsonb, timeout_milliseconds := 60000),
      net.http_post(url := c_base || 'camera-provider-reconcile', headers := v_headers, body := '{"mode":"reconeyez"}'::jsonb, timeout_milliseconds := 60000)];
    if v_sweep then
      v_ids := v_ids || net.http_post(url := c_base || 'camera-health-sweep', headers := v_headers || jsonb_build_object('x-region', 'us-east-1'),
        body := '{"batch_size":64}'::jsonb, timeout_milliseconds := 145000);
    end if;
    v_reason := 'started';
  end if;
  insert into app_private.cos_fix_refresh_log (at, actor_id, reason, request_ids) values (v_now, p_actor, v_reason, v_ids);
  return jsonb_build_object('contract', 'COS_FIX_REFRESH_V1', 'reason', v_reason,
    'askedAt', case when v_reason = 'started' then v_now else v_last end,
    -- mHelp's read takes about 85 s; the camera readings are in well before that.
    'waitSeconds', greatest(0, ceil(extract(epoch from (coalesce(case when v_reason = 'started' then v_now else v_last end, v_now) + interval '100 seconds' - v_now))))::int);
end $$;
revoke all on function public.cos_fix_refresh_v1(uuid) from public, anon, authenticated;
grant execute on function public.cos_fix_refresh_v1(uuid) to service_role;

create or replace function public.cos_fix_log_v1(p_actor uuid, p_actor_name text, p_kind text, p_key text, p_unit text, p_result text, p_detail jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_id bigint;
begin
  if not app_private.cos_verified_fleet_actor(p_actor) then
    raise exception 'An active Owner or approved IT account is required' using errcode = '42501';
  end if;
  insert into app_private.cos_fix_log (actor_id, actor_name, kind, item_key, unit, result, detail)
  values (p_actor, left(coalesce(nullif(btrim(p_actor_name), ''), 'COS user'), 160), p_kind, left(p_key, 240), left(p_unit, 120), p_result, coalesce(p_detail, '{}'::jsonb))
  returning id into v_id;
  return jsonb_build_object('contract', 'COS_FIX_LOGGED_V1', 'id', v_id);
end $$;
revoke all on function public.cos_fix_log_v1(uuid, text, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.cos_fix_log_v1(uuid, text, text, text, text, text, jsonb) to service_role;

-- Recent Continues for the Fix list's "Fixed" section (last 7 days).
create or replace function public.cos_fix_recent_v1(p_actor uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not app_private.cos_verified_fleet_actor(p_actor) then
    raise exception 'An active Owner or approved IT account is required' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('at', l.at, 'by', l.actor_name, 'kind', l.kind, 'key', l.item_key, 'unit', l.unit,
            'result', l.result, 'detail', l.detail) order by l.at desc), '[]'::jsonb)
    from (select * from app_private.cos_fix_log where at > now() - interval '7 days' order by at desc limit 200) l);
end $$;
revoke all on function public.cos_fix_recent_v1(uuid) from public, anon, authenticated;
grant execute on function public.cos_fix_recent_v1(uuid) to service_role;

-- Rollback:
-- drop function public.cos_fix_recent_v1(uuid); drop function public.cos_fix_log_v1(uuid,text,text,text,text,text,jsonb);
-- drop function public.cos_fix_refresh_v1(uuid); drop table app_private.cos_fix_refresh_log; drop table app_private.cos_fix_log;
