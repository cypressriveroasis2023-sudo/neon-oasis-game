-- Up/down history per camera (James, 28 Dec 2026: "a better grasp on the cameras and locations and when they are up and
-- down"; chose A: Sites first, then up/down history). Tech Check.
--
-- Two triggers write a row only when a camera's state changes between Up and Down, nothing in between:
--  * app_private.cos_pulse_latest (the minute check, Star4Live / direct cameras): Up = two of three votes (the camera
--    answered, Star4Live online, a picture in the last 5 minutes), the board's own rule; Down = two misses in a row
--    (`misses` >= 2: no answer and Star4Live offline twice).
--  * public.camera_health_current (the 15-minute sweep, Snipers / CAM Vs): Up = online; Down = offline on a confirmed
--    outage or a second miss, the board's own rule.
-- Anything else (one miss, no reading) writes nothing, so a gap is never drawn as down. Each trigger swallows its own
-- errors: the check that fires it is never stopped. Kept 120 days. Read only by public.cos_camera_updown_v1 (service_role).
-- Nothing else is changed: no existing function, cron job, audit action or screen.

create table if not exists app_private.camera_updown (
  id bigserial primary key,
  camera_device_id bigint not null,
  unit_key text not null,
  state text not null check (state in ('up','down')),
  at timestamptz not null,
  source text not null check (source in ('pulse','sweep'))
);
create index if not exists camera_updown_unit_at on app_private.camera_updown (upper(regexp_replace(unit_key,'[^A-Za-z0-9]','','g')), at desc);
create index if not exists camera_updown_at on app_private.camera_updown (at);
alter table app_private.camera_updown enable row level security;

create table if not exists app_private.camera_updown_last (
  camera_device_id bigint primary key,
  state text not null check (state in ('up','down')),
  at timestamptz not null
);
alter table app_private.camera_updown_last enable row level security;

create or replace function app_private.camera_updown_note(p_camera bigint, p_state text, p_at timestamptz, p_source text)
returns void language plpgsql security definer set search_path='' as $$
declare prev text; unit text;
begin
  if p_state is null or p_at is null then return; end if;
  select state into prev from app_private.camera_updown_last where camera_device_id = p_camera;
  if prev is not distinct from p_state then return; end if;
  select unit_key into unit from public.camera_devices where id = p_camera;
  if unit is null then return; end if;
  insert into app_private.camera_updown_last as l values (p_camera, p_state, p_at)
    on conflict (camera_device_id) do update set state = excluded.state, at = excluded.at;
  insert into app_private.camera_updown (camera_device_id, unit_key, state, at, source) values (p_camera, unit, p_state, p_at, p_source);
  if random() < 0.01 then delete from app_private.camera_updown where at < now() - interval '120 days'; end if;
end $$;
revoke all on function app_private.camera_updown_note(bigint,text,timestamptz,text) from public, anon, authenticated;

create or replace function app_private.camera_updown_pulse() returns trigger
language plpgsql security definer set search_path='' as $$
declare votes int;
begin
  begin
    votes := (case when new.direct is true then 1 else 0 end)
           + (case when new.star = 'online' then 1 else 0 end)
           + (case when new.frame_at is not null and new.frame_at > new.observed - interval '5 minutes' then 1 else 0 end);
    perform app_private.camera_updown_note(new.id,
      case when votes >= 2 then 'up' when new.misses >= 2 then 'down' end, new.observed, 'pulse');
  exception when others then null;
  end;
  return null;
end $$;

create or replace function app_private.camera_updown_sweep() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  begin
    perform app_private.camera_updown_note(new.camera_device_id,
      case when new.overall_status = 'online' then 'up'
           when new.overall_status = 'offline' and (new.confirmed_outage is true or coalesce(new.consecutive_failures,0) >= 2) then 'down' end,
      new.checked_at, 'sweep');
  exception when others then null;
  end;
  return null;
end $$;

drop trigger if exists camera_updown_pulse on app_private.cos_pulse_latest;
create trigger camera_updown_pulse after insert or update on app_private.cos_pulse_latest
  for each row execute function app_private.camera_updown_pulse();
drop trigger if exists camera_updown_sweep on public.camera_health_current;
create trigger camera_updown_sweep after insert or update on public.camera_health_current
  for each row execute function app_private.camera_updown_sweep();

-- One unit's history: each camera with its changes in the window, the state just before the window, and when COS
-- started keeping this record for it. The unit is matched on letters and digits only (Sniper 2-347 = SNIPER 2 347).
create or replace function public.cos_camera_updown_v1(p_unit text, p_days integer default 30)
returns jsonb language sql stable security definer set search_path='' as $$
  with want as (select upper(regexp_replace(coalesce(p_unit,''),'[^A-Za-z0-9]','','g')) k,
                       now() - make_interval(days => least(greatest(coalesce(p_days,30),1),120)) since),
  cams as (
    select d.id, coalesce(nullif(d.device_name,''), d.unit_key) as name
    from public.camera_devices d, want
    where upper(regexp_replace(d.unit_key,'[^A-Za-z0-9]','','g')) = want.k and want.k <> ''
      and coalesce(d.activation_state,'active') = 'active'
  )
  select jsonb_build_object(
    'since', (select since from want),
    'cameras', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name,
        'first', (select min(u.at) from app_private.camera_updown u where u.camera_device_id = c.id),
        'before', (select u.state from app_private.camera_updown u, want where u.camera_device_id = c.id and u.at < want.since order by u.at desc limit 1),
        'changes', coalesce((select jsonb_agg(jsonb_build_object('state', u.state, 'at', u.at) order by u.at)
                    from app_private.camera_updown u, want where u.camera_device_id = c.id and u.at >= want.since), '[]'::jsonb)
      ) order by c.name) from cams c), '[]'::jsonb))
$$;
revoke all on function public.cos_camera_updown_v1(text,integer) from public, anon, authenticated;
grant execute on function public.cos_camera_updown_v1(text,integer) to service_role;

-- Rollback:
--   drop trigger if exists camera_updown_pulse on app_private.cos_pulse_latest;
--   drop trigger if exists camera_updown_sweep on public.camera_health_current;
--   drop function if exists public.cos_camera_updown_v1(text,integer);
--   drop function if exists app_private.camera_updown_pulse(); drop function if exists app_private.camera_updown_sweep();
--   drop function if exists app_private.camera_updown_note(bigint,text,timestamptz,text);
--   drop table if exists app_private.camera_updown; drop table if exists app_private.camera_updown_last;
