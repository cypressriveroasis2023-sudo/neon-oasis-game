-- Proven camera port (James, 11 Dec 2026: Rangers showed "sign-in refused" and no Wall picture). Applied as migration
-- cos_camera_ports_proven_v1. Most Rangers answer on port 80, not 1400 (port 1400 on a Ranger is not the camera, so the
-- camera login was "refused" there). The holiday tool keeps the port it proved for each camera
-- (holiday_schedule_baselines, baseline_verified). The SD check and the Wall now use that port first, then the
-- port worked out from the camera's inside address (.14 -> 1400 ...). The Wall's video port is 554 for port 80, else +54.
create or replace function app_private.cos_camera_port_v1(p_camera bigint, p_local text) returns integer
language sql stable security definer set search_path = public, app_private as $$
  select coalesce(
    (select b.port from public.holiday_schedule_baselines b
      where b.camera_device_id = p_camera and b.baseline_verified and b.port in (80, 1400, 1500, 1600, 1700)
      order by b.baseline_captured_at desc limit 1),
    (split_part(p_local, '.', 4))::int * 100)
$$;
revoke all on function app_private.cos_camera_port_v1(bigint, text) from public, anon, authenticated;

create or replace function public.cos_wall_targets_v1(p_limit integer default 60, p_camera bigint default null)
returns table(camera_device_id bigint, unit_key text, camera text, host text, port integer, snap_path text)
language sql security definer set search_path to 'public', 'app_private' as $function$
  select d.id, d.unit_key, d.device_name,
         replace(coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)), '/32', ''),
         app_private.cos_camera_port_v1(d.id, d.source_metadata->>'localIp'), w.snap_path
  from public.camera_devices d
  left join app_private.camera_wall w on w.camera_device_id = d.id
  where d.device_model ilike 'ALI-%' and d.activation_state is distinct from 'deactivated'
    and d.unit_key is not null and d.source_metadata->>'localIp' ~ '\.(14|15|16|17)$'
    and coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)) ~ '^\d{1,3}(\.\d{1,3}){3}'
    and (p_camera is not null and d.id = p_camera
         or p_camera is null and (w.tried_at is null or w.tried_at < now() - interval '110 minutes'))
  order by w.tried_at nulls first, d.unit_key, d.id
  limit greatest(1, least(p_limit, 200));
$function$;

create or replace function public.cos_sd_targets_v1(p_day date, p_limit integer default 40)
returns table(camera_device_id bigint, unit_key text, camera text, serial text, host text, port integer, placement text, customer text)
language sql security definer set search_path to 'public', 'app_private' as $function$
  with cams as (
    select d.id, d.unit_key, d.device_name, d.device_serial,
           replace(coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)), '/32', '') as host,
           app_private.cos_camera_port_v1(d.id, d.source_metadata->>'localIp') as port
    from public.camera_devices d
    where d.device_model ilike 'ALI-%' and d.activation_state is distinct from 'deactivated'
      and d.unit_key is not null and d.source_metadata->>'localIp' ~ '\.(14|15|16|17)$'
  ), placed as (
    select c.*, pl.placement, pl.customer from cams c left join lateral app_private.cos_camera_place_v1(c.id) pl on true
  )
  select p.id, p.unit_key, p.device_name, p.device_serial, p.host, p.port, p.placement, p.customer
  from placed p
  left join app_private.sd_check_results r on r.day = p_day and r.camera_device_id = p.id
  where p.host ~ '^\d{1,3}(\.\d{1,3}){3}$'
    and (r.camera_device_id is null or (not r.reached and r.attempts < 2 and r.checked_at < now() - interval '20 minutes'))
  order by (p.placement = 'FIELD') desc nulls last, r.camera_device_id nulls first, p.unit_key, p.port
  limit greatest(1, least(p_limit, 2000));
$function$;
-- Rollback: re-apply cos_wall_targets_v1 (20261211_camera_wall.md) and cos_sd_targets_v1 (cos-sd-check-v2.sql), then
-- drop function app_private.cos_camera_port_v1(bigint, text);
