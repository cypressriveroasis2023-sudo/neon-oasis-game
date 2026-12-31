-- Recorder check on a schedule (James, 31 Dec 2026 12:35 PM CT: "yes"): COS reads each set-up Sniper / CAM V recorder
-- over its COS-signed certificate (read only: sign in, list cameras, recording timeline, sign out) and keeps the answer,
-- so the Board can say "Recorder verified" without anyone opening the unit's card. Names and states only; no picture,
-- no password, no address is kept here. Applied as migration cos_wep_recorder_sweep_v1.
create table if not exists app_private.wep_health (
  unit_key text primary key,
  checked_at timestamptz not null default now(),
  ok boolean not null default false,
  total int not null default 0,
  up int not null default 0,
  recording int not null default 0,
  recorder text,
  error text,
  cameras jsonb not null default '[]'::jsonb
);
alter table app_private.wep_health enable row level security;

-- The units due a check: every set-up recorder (plus the pilot, Sniper 166), oldest check first, not checked in 10 min.
create or replace function public.cos_wep_sweep_due_v1(p_n int)
returns setof text language sql stable security definer set search_path to '' as $$
  with u as (select unit_key from app_private.wep_units union select 'SNIPER 166')
  select u.unit_key from u left join app_private.wep_health h on h.unit_key = u.unit_key
  where h.checked_at is null or h.checked_at < now() - interval '10 minutes'
  order by h.checked_at nulls first, u.unit_key
  limit greatest(1, least(coalesce(p_n, 4), 10));
$$;

create or replace function public.cos_wep_health_save_v1(p_unit text, p_row jsonb)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if p_unit is null or length(p_unit) not between 3 and 40 or jsonb_typeof(p_row) <> 'object' then return; end if;
  insert into app_private.wep_health as h (unit_key, checked_at, ok, total, up, recording, recorder, error, cameras)
  values (p_unit, now(), coalesce((p_row->>'ok')::boolean, false), coalesce((p_row->>'total')::int, 0), coalesce((p_row->>'up')::int, 0),
          coalesce((p_row->>'recording')::int, 0), left(p_row->>'recorder', 20), left(p_row->>'error', 200),
          case when jsonb_typeof(p_row->'cameras') = 'array' then p_row->'cameras' else '[]'::jsonb end)
  on conflict (unit_key) do update set checked_at = excluded.checked_at, ok = excluded.ok, total = excluded.total, up = excluded.up,
    recording = excluded.recording, recorder = excluded.recorder, error = excluded.error, cameras = excluded.cameras;
end $$;

create or replace function public.cos_wep_health_read_v1()
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('unit', unit_key, 'at', checked_at, 'ok', ok, 'total', total, 'up', up,
    'recording', recording, 'recorder', recorder, 'error', error, 'cameras', cameras) order by unit_key), '[]'::jsonb)
  from app_private.wep_health;
$$;

revoke all on function public.cos_wep_sweep_due_v1(int), public.cos_wep_health_save_v1(text, jsonb), public.cos_wep_health_read_v1() from public, anon, authenticated;
grant execute on function public.cos_wep_sweep_due_v1(int), public.cos_wep_health_save_v1(text, jsonb), public.cos_wep_health_read_v1() to service_role;

-- Cron (after the function is live): see the schedule line in CLAUDE.md for this change.
-- Rollback: select cron.unschedule('cos-wep-recorder-sweep');
--   drop function public.cos_wep_health_read_v1(); drop function public.cos_wep_health_save_v1(text, jsonb);
--   drop function public.cos_wep_sweep_due_v1(int); drop table app_private.wep_health;
