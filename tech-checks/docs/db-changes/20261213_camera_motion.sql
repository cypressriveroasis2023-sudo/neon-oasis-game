-- 13 Dec 2026 (James: "I want to be able to get the cameras to all start sending motion as well so we can see it and
-- flag it", then "Yes" to option A: COS collects it, no camera changes). Tech Check, migration cos_motion_v1.
-- Every 15 minutes Tech Check function cos-camera-motion reads the motion events each online field Alibi camera has
-- recorded on its card since the last read (record search, read only) and keeps them here 30 days (flagged ones 90).
-- Recorders (ALI-NR / ALI-HR) are not read yet. No camera setting, no camera_inventory_audit row.
-- Rollback (after unscheduling the cron job, see the bottom):
--   drop function if exists public.cos_motion_flag_v1(bigint, bigint, boolean, text, text);
--   drop function if exists public.cos_motion_read_v1(integer);
--   drop function if exists public.cos_motion_save_v1(jsonb);
--   drop function if exists public.cos_motion_targets_v1(integer);
--   drop table if exists app_private.camera_motion; drop table if exists app_private.camera_motion_scan;

create table if not exists app_private.camera_motion (
  camera_device_id bigint not null,
  begin_unix bigint not null,
  end_unix bigint not null,
  unit_key text,
  camera text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  flagged_at timestamptz,
  flagged_by text,
  flag_note text,
  primary key (camera_device_id, begin_unix)
);
create index if not exists camera_motion_begin on app_private.camera_motion (begin_unix desc);

create table if not exists app_private.camera_motion_scan (
  camera_device_id bigint primary key,
  tried_at timestamptz,
  scanned_to bigint,
  ok boolean,
  error text,
  events_last integer
);

-- Online field Alibi cameras (not recorders) due for a read: 25 min after the last try, 6 h after a refused login.
create or replace function public.cos_motion_targets_v1(p_limit integer default 140)
returns table(camera_device_id bigint, unit_key text, camera text, host text, port integer, scanned_to bigint)
language sql security definer set search_path to 'public', 'app_private' as $$
  select d.id, d.unit_key, d.device_name,
         replace(coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)), '/32', ''),
         app_private.cos_camera_port_v1(d.id, d.source_metadata->>'localIp'),
         sc.scanned_to
  from public.camera_devices d
  left join app_private.camera_motion_scan sc on sc.camera_device_id = d.id
  left join lateral app_private.cos_camera_place_v1(d.id) pl on true
  where d.device_model ilike 'ALI-%' and d.device_model not ilike 'ALI-NR%' and d.device_model not ilike 'ALI-HR%'
    and d.activation_state is distinct from 'deactivated' and d.unit_key is not null
    and d.source_status = 'online' and coalesce(pl.placement, '') <> 'SHOP'
    and coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)) ~ '^\d{1,3}(\.\d{1,3}){3}'
    and app_private.cos_camera_port_v1(d.id, d.source_metadata->>'localIp') is not null
    and (sc.tried_at is null or sc.tried_at < now() -
         case when sc.error ilike '%refused%' or sc.error ilike '%401%' then interval '6 hours' else interval '25 minutes' end)
  order by sc.tried_at nulls first, d.unit_key, d.id
  limit greatest(1, least(p_limit, 300));
$$;

-- p_rows: [{camera_device_id, unit_key, camera, ok, error, scanned_to, motion: [{b, e}]}]
create or replace function public.cos_motion_save_v1(p_rows jsonb)
returns integer language plpgsql security definer set search_path to 'public', 'app_private' as $$
declare r jsonb; m jsonb; n integer := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    insert into app_private.camera_motion_scan as s (camera_device_id, tried_at, scanned_to, ok, error, events_last)
    values ((r->>'camera_device_id')::bigint, now(), nullif(r->>'scanned_to','')::bigint, (r->>'ok')::boolean, left(r->>'error', 200),
            coalesce(jsonb_array_length(r->'motion'), 0))
    on conflict (camera_device_id) do update set tried_at = now(), ok = excluded.ok, error = excluded.error,
      scanned_to = coalesce(excluded.scanned_to, s.scanned_to), events_last = excluded.events_last;
    for m in select * from jsonb_array_elements(coalesce(r->'motion', '[]'::jsonb)) loop
      insert into app_private.camera_motion as c (camera_device_id, begin_unix, end_unix, unit_key, camera)
      values ((r->>'camera_device_id')::bigint, (m->>'b')::bigint, (m->>'e')::bigint, r->>'unit_key', r->>'camera')
      on conflict (camera_device_id, begin_unix) do update set end_unix = greatest(c.end_unix, excluded.end_unix), last_seen = now();
      n := n + 1;
    end loop;
  end loop;
  delete from app_private.camera_motion
   where begin_unix < extract(epoch from now() - interval '30 days')::bigint
     and (flagged_at is null or begin_unix < extract(epoch from now() - interval '90 days')::bigint);
  return n;
end $$;

create or replace function public.cos_motion_read_v1(p_hours integer default 24)
returns jsonb language sql security definer set search_path to 'public', 'app_private' as $$
  with w as (select extract(epoch from now() - make_interval(hours => greatest(1, least(coalesce(p_hours, 24), 168))))::bigint as since)
  select jsonb_build_object(
    'at', now(),
    'hours', greatest(1, least(coalesce(p_hours, 24), 168)),
    'scan', (select jsonb_build_object(
        'cameras', count(*) filter (where tried_at > now() - interval '2 hours'),
        'reached', count(*) filter (where tried_at > now() - interval '2 hours' and ok),
        'lastRun', max(tried_at)) from app_private.camera_motion_scan),
    'events', coalesce((select jsonb_agg(jsonb_build_object('cameraId', e.camera_device_id, 'unit', e.unit_key, 'camera', e.camera,
        'begin', e.begin_unix, 'end', e.end_unix, 'flagged', e.flagged_at is not null, 'flaggedBy', e.flagged_by, 'note', e.flag_note) order by e.begin_unix desc)
      from (select * from app_private.camera_motion, w where begin_unix >= w.since order by begin_unix desc limit 800) e), '[]'::jsonb),
    'flagged', coalesce((select jsonb_agg(jsonb_build_object('cameraId', f.camera_device_id, 'unit', f.unit_key, 'camera', f.camera,
        'begin', f.begin_unix, 'end', f.end_unix, 'flaggedAt', f.flagged_at, 'flaggedBy', f.flagged_by, 'note', f.flag_note) order by f.begin_unix desc)
      from (select * from app_private.camera_motion where flagged_at is not null order by begin_unix desc limit 200) f), '[]'::jsonb));
$$;

create or replace function public.cos_motion_flag_v1(p_camera bigint, p_begin bigint, p_on boolean, p_by text, p_note text default null)
returns boolean language plpgsql security definer set search_path to 'public', 'app_private' as $$
begin
  update app_private.camera_motion
     set flagged_at = case when p_on then now() end,
         flagged_by = case when p_on then left(p_by, 200) end,
         flag_note = case when p_on then left(nullif(trim(coalesce(p_note, '')), ''), 300) end
   where camera_device_id = p_camera and begin_unix = p_begin;
  return found;
end $$;

revoke all on function public.cos_motion_targets_v1(integer) from public, anon, authenticated;
revoke all on function public.cos_motion_save_v1(jsonb) from public, anon, authenticated;
revoke all on function public.cos_motion_read_v1(integer) from public, anon, authenticated;
revoke all on function public.cos_motion_flag_v1(bigint, bigint, boolean, text, text) from public, anon, authenticated;
grant execute on function public.cos_motion_targets_v1(integer) to service_role;
grant execute on function public.cos_motion_save_v1(jsonb) to service_role;
grant execute on function public.cos_motion_read_v1(integer) to service_role;
grant execute on function public.cos_motion_flag_v1(bigint, bigint, boolean, text, text) to service_role;

-- Cron (scheduled separately, after the function is deployed): job 'cos-camera-motion-run' at '8,23,38,53 * * * *'
-- (shares minutes 8/38 with job 7 and 23/53 with job 20). Rollback: select cron.unschedule('cos-camera-motion-run');
