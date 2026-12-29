-- Up / down history per camera, kept by COS itself (James Martin, 28 Dec 2026 6:43 PM CT: "a better grasp on the cameras and
-- locations and when they are up and down? All in one?"; chose A: Sites first, then up/down history; 29 Dec 6:32 AM CT: "Yes").
-- Tech Check project goqrnolcvqnirjmzaeyk. Additive only: two new tables, one tick function, one read function, one cron job.
-- No existing object, audit action or function changes. NOT APPLIED until James's go. Migration name: cos_up_down_history_v1.
--
-- What counts (the same firm readings the board uses, nothing weaker):
--   * cameras in the minute check (app_private.cos_pulse_latest, reading under 10 minutes old):
--       up   = the camera answered COS directly (direct = true)
--       down = two missed checks in a row AND Star4Live says offline (misses >= 2 and star = 'offline')
--   * Snipers / CAM Vs (Avigilon, public.camera_health_current, reading under 40 minutes old, not in the minute check):
--       up   = overall_status online
--       down = offline AND (confirmed outage OR two misses in a row)
--   * anything else (no reading, old reading, one miss) changes nothing: a missing check is never a drop.
-- An outage starts at the last minute COS saw the camera up (down_at) and ends at the first firm "up" (up_at). If COS never
-- saw it up before it was down (first run, or a new camera), before_record = true and down_at is when COS first saw it down
-- (for an Avigilon camera, the check's own first_failed_at when it has one). If a camera drops out of every reading for
-- 24 hours with an outage open, the outage is closed as 'no_reading' at the last time COS had a reading, never as back up.
-- Closed outages are kept 120 days.

create table if not exists app_private.camera_outages (
  id            bigint generated always as identity primary key,
  camera_id     bigint not null,
  unit_key      text not null,
  source        text not null check (source in ('camera', 'avigilon')),
  down_at       timestamptz not null,
  seen_down_at  timestamptz not null,
  up_at         timestamptz,
  closed_how    text check (closed_how is null or closed_how in ('back_up', 'no_reading')),
  before_record boolean not null default false
);
create unique index if not exists camera_outages_open on app_private.camera_outages (camera_id) where up_at is null and closed_how is null;
create index if not exists camera_outages_unit on app_private.camera_outages (unit_key, down_at desc);
create index if not exists camera_outages_down on app_private.camera_outages (down_at desc);
alter table app_private.camera_outages enable row level security;
revoke all on app_private.camera_outages from public, anon, authenticated;

create table if not exists app_private.camera_outage_state (
  camera_id  bigint primary key,
  unit_key   text not null,
  last_up_at timestamptz,
  seen_at    timestamptz not null,
  first_seen timestamptz not null default now()
);
alter table app_private.camera_outage_state enable row level security;
revoke all on app_private.camera_outage_state from public, anon, authenticated;

-- One tick: read the current firm readings and open / close outages. Pure SQL, no network. Run every minute by cron.
create or replace function app_private.cos_outage_tick_v1()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n_open int := 0; n_close int := 0; n_lost int := 0;
begin
  create temporary table if not exists cos_outage_cur (camera_id bigint primary key, unit_key text, src text, at timestamptz, st text, first_failed timestamptz) on commit drop;
  truncate cos_outage_cur;
  insert into cos_outage_cur
  select l.id, d.unit_key, 'camera', l.observed,
         case when l.direct is true then 'up' when coalesce(l.misses, 0) >= 2 and l.star = 'offline' then 'down' end, null
    from app_private.cos_pulse_latest l join public.camera_devices d on d.id = l.id
   where l.observed > now() - interval '10 minutes' and d.unit_key is not null
  on conflict do nothing;
  insert into cos_outage_cur
  select h.camera_device_id, d.unit_key, 'avigilon', h.checked_at,
         case when h.overall_status = 'online' then 'up'
              when h.overall_status = 'offline' and (h.confirmed_outage is true or coalesce(h.consecutive_failures, 0) >= 2) then 'down' end,
         h.first_failed_at
    from public.camera_health_current h join public.camera_devices d on d.id = h.camera_device_id
   where h.checked_at > now() - interval '40 minutes' and d.unit_key is not null
     and upper(d.unit_key) ~ '^(SNIPER|CAMV|CAM V|CAM-V)'
  on conflict do nothing;

  -- Back up: close the open outage at the first firm up.
  update app_private.camera_outages o set up_at = greatest(c.at, o.seen_down_at), closed_how = 'back_up'
    from cos_outage_cur c
   where c.st = 'up' and o.camera_id = c.camera_id and o.up_at is null and o.closed_how is null;
  get diagnostics n_close = row_count;

  -- Newly down: open one outage from the last minute COS saw it up.
  insert into app_private.camera_outages (camera_id, unit_key, source, down_at, seen_down_at, before_record)
  select c.camera_id, c.unit_key, c.src,
         least(coalesce(s.last_up_at, case when c.src = 'avigilon' then c.first_failed end, c.at), c.at), c.at, s.last_up_at is null
    from cos_outage_cur c left join app_private.camera_outage_state s on s.camera_id = c.camera_id
   where c.st = 'down'
     and not exists (select 1 from app_private.camera_outages o where o.camera_id = c.camera_id and o.up_at is null and o.closed_how is null);
  get diagnostics n_open = row_count;

  -- Remember the last firm up and when each camera was last read.
  insert into app_private.camera_outage_state as s (camera_id, unit_key, last_up_at, seen_at)
  select c.camera_id, c.unit_key, case when c.st = 'up' then c.at end, c.at from cos_outage_cur c
  on conflict (camera_id) do update set unit_key = excluded.unit_key, seen_at = greatest(s.seen_at, excluded.seen_at),
    last_up_at = case when excluded.last_up_at is null then s.last_up_at else greatest(coalesce(s.last_up_at, excluded.last_up_at), excluded.last_up_at) end;

  -- No reading for a day with an outage open: close it as no_reading at the last reading, never as back up.
  update app_private.camera_outages o set up_at = greatest(s.seen_at, o.seen_down_at), closed_how = 'no_reading'
    from app_private.camera_outage_state s
   where s.camera_id = o.camera_id and o.up_at is null and o.closed_how is null and s.seen_at < now() - interval '24 hours';
  get diagnostics n_lost = row_count;

  delete from app_private.camera_outages where up_at is not null and up_at < now() - interval '120 days';
  return jsonb_build_object('read', (select count(*) from cos_outage_cur), 'opened', n_open, 'closed', n_close, 'lost', n_lost);
end $$;
revoke all on function app_private.cos_outage_tick_v1() from public, anon, authenticated;

-- Read for the board (cos-down-alerts, Owner and IT). Outages that were open at any time in the last p_days days (1 to 90),
-- newest first, at most 4000, plus when the record started and when it last ran.
create or replace function public.cos_outage_history_v1(p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d int := least(greatest(coalesce(p_days, 30), 1), 90);
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'since', (select min(first_seen) from app_private.camera_outage_state),
    'at', (select max(seen_at) from app_private.camera_outage_state),
    'days', d,
    'outages', coalesce((select jsonb_agg(x order by x.down desc) from (
        select o.unit_key as unit, o.camera_id as camera, cd.device_name as name, o.source, o.down_at as down, o.seen_down_at as seen,
               o.up_at as up, o.closed_how as how, o.before_record as before
          from app_private.camera_outages o left join public.camera_devices cd on cd.id = o.camera_id
         where coalesce(o.up_at, now()) > now() - make_interval(days => d)
         order by o.down_at desc limit 4000) x), '[]'::jsonb));
end $$;
revoke all on function public.cos_outage_history_v1(integer) from public, anon, authenticated;
grant execute on function public.cos_outage_history_v1(integer) to service_role;

-- Every minute (pure SQL, no network; shares the minute like jobs 22 and 67).
select cron.schedule('cos-outage-history', '* * * * *', $$select app_private.cos_outage_tick_v1();$$);

-- Rollback (copy the outages out first if they are wanted):
-- select cron.unschedule('cos-outage-history');
-- drop function if exists public.cos_outage_history_v1(integer);
-- drop function if exists app_private.cos_outage_tick_v1();
-- drop table if exists app_private.camera_outage_state;
-- drop table if exists app_private.camera_outages;
