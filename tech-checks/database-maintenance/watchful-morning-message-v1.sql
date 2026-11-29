-- Watchful setup check: the 7 AM message (spec 2026-11-27, "quiet-camera alerts" and the daily digest).
-- Tech Check (goqrnolcvqnirjmzaeyk). APPLIED 2026-11-29 ~01:52 UTC, James's go (migration watchful_morning_message_v1).
--
-- What: once a day, on the first run of the router-down alert job (16, :11/:41) at or after the digest time
-- (ws_alert_settings global digest_time, 07:00 Central), public.ws_morning_alerts_v1() builds the day's digest
-- (app_private.ws_build_digest(), which also opens/closes quiet-camera alerts) and, only when there is something
-- to act on, returns one alert in the router-alert shape and writes it in-app for Owner + IT:
--   * cameras quiet in Watchful (no event in the quiet window), the worst five by name, and how many never sent;
--   * cameras whose Watchful reading is too old to judge (the last-event list was not imported recently);
--   * setup checks waiting for the office to sign off, and checks sent back to the tech.
-- Nothing to act on = no message (the digest row is still saved). It never changes any camera, unit or check.
-- Job 16's edge function turns the alert into the phone push, exactly as it does for the camera-check alert:
-- cos_router_down_alerts_v1 appends ws_morning_alerts_safe_v1() after cos_sweep_watchdog_alerts_safe_v1(),
-- on both of its answers. The safe wrapper swallows errors, so a fault here never stops router alerts.
-- No new cron job, no audit row, no edge function change.
--
-- Rollback: watchful-morning-message-v1-rollback.sql

create table if not exists app_private.ws_morning_watch (
  singleton boolean primary key default true check (singleton),
  sent_on date not null,           -- the Central-time day the morning check last ran
  digest_id uuid,
  alerted boolean not null default false,
  updated_at timestamptz not null default now());
revoke all on app_private.ws_morning_watch from public, anon, authenticated;

create or replace function public.ws_morning_alerts_v1(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare
  local_ts timestamp := p_now at time zone 'America/Chicago';
  at_time time := coalesce((select digest_time from app_private.ws_alert_settings where scope = 'global' and scope_id is null limit 1), '07:00');
  w app_private.ws_morning_watch;
  d uuid; quiet int; never int; unknown int; waiting int; back int; worst text; lines text[] := '{}'; title text;
  out_ jsonb := '[]'::jsonb; recipients uuid[];
begin
  if local_ts::time < at_time then return out_; end if;
  select * into w from app_private.ws_morning_watch where singleton for update;
  if found and w.sent_on >= local_ts::date then return out_; end if;

  d := app_private.ws_build_digest();
  select count(*) filter (where status = 'quiet'), count(*) filter (where status = 'never_sent'), count(*) filter (where status = 'unknown')
    into quiet, never, unknown from app_private.ws_camera_status_at(p_now);
  select string_agg(coalesce(unit_name, unit_key) || ' ' || camera_name || ' (' || floor(days_quiet)::int || ' days)', ', ' order by days_quiet desc)
    into worst from (select * from app_private.ws_camera_status_at(p_now) where status = 'quiet' order by days_quiet desc limit 5) q;
  select count(*) filter (where status = 'awaiting_office'), count(*) filter (where status = 'returned')
    into waiting, back from app_private.ws_installs;

  if quiet > 0 then lines := lines || (quiet || ' camera' || case when quiet = 1 then ' has' else 's have' end ||
    ' sent Watchful nothing lately: ' || worst || case when quiet > 5 then ' and ' || (quiet - 5) || ' more' else '' end); end if;
  if never > 0 then lines := lines || (never || ' camera' || case when never = 1 then ' has' else 's have' end || ' never sent Watchful an event'); end if;
  if unknown > 0 then lines := lines || (unknown || ' camera' || case when unknown = 1 then '' else 's' end ||
    ' cannot be judged: import the Watchful last-event list (this is not the same as offline)'); end if;
  if waiting > 0 then lines := lines || (waiting || ' setup check' || case when waiting = 1 then ' is' else 's are' end || ' waiting for the office to sign off'); end if;
  if back > 0 then lines := lines || (back || ' setup check' || case when back = 1 then ' was' else 's were' end || ' sent back to the tech'); end if;

  insert into app_private.ws_morning_watch (singleton, sent_on, digest_id, alerted, updated_at)
  values (true, local_ts::date, d, cardinality(lines) > 0, now())
  on conflict (singleton) do update set sent_on = excluded.sent_on, digest_id = excluded.digest_id, alerted = excluded.alerted, updated_at = now();

  if cardinality(lines) = 0 then return out_; end if;
  title := 'Watchful this morning: ' || case
    when quiet > 0 then quiet || ' quiet camera' || case when quiet = 1 then '' else 's' end
    when never > 0 then never || ' camera' || case when never = 1 then '' else 's' end || ' never sent'
    when waiting > 0 then waiting || ' to sign off'
    when back > 0 then back || ' sent back'
    else 'list needs importing' end;
  out_ := jsonb_build_array(jsonb_build_object('kind', 'down', 'unit', null, 'title', title,
    'body', array_to_string(lines, '. ') || '. Open Tech Check > Watchful setup check.'));

  select array_agg(user_id) into recipients from public.profiles
   where active and archived_at is null and role in ('owner', 'it');
  if coalesce(array_length(recipients, 1), 0) > 0 then
    insert into public.app_notifications (recipient_user_id, kind, title, body, unit_tag)
    select u, 'camera_health', a->>'title', a->>'body', null from unnest(recipients) u cross join jsonb_array_elements(out_) a;
  end if;
  return out_;
end $$;

create or replace function public.ws_morning_alerts_safe_v1()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return coalesce(public.ws_morning_alerts_v1(), '[]'::jsonb);
exception when others then
  return '[]'::jsonb;
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.ws_morning_alerts_v1(timestamptz)', 'public.ws_morning_alerts_safe_v1()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Hook into the router-down alert job's answer, after the camera-check alert. Anchored; does nothing if done.
do $$
declare d text := pg_get_functiondef('public.cos_router_down_alerts_v1()'::regprocedure);
        anchor text := 'public.cos_sweep_watchdog_alerts_safe_v1()';
begin
  if position('ws_morning_alerts_safe_v1' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 2 then
    raise exception 'cos_router_down_alerts_v1 is not as expected (camera-check alert hook not found twice)';
  end if;
  d := replace(d, anchor, anchor || ' || public.ws_morning_alerts_safe_v1()');
  execute d;
end $$;
