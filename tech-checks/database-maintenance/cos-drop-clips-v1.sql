-- The 30 seconds before a camera went offline (James, 11 Dec 2026 6:21 PM: "a" and "b"). Applied as migration
-- cos_drop_clips_v1. While a camera is offline nothing can reach it, but its SD card keeps the recording, so:
--   1. each Wall run notes every field Alibi camera Star4Live reports offline (dropped_at = Star4Live's last online time);
--   2. once Star4Live reports it online again, the Wall run pulls the recording from 35 s to 5 s before the drop
--      (read only at the camera, same replay as the Camera Desk) and saves it privately (bucket incident-review);
--   3. the board shows it on the unit card ("Before it went offline") and the Alerts card.
-- Also (b): online field cameras get a Wall picture about every 50 min; shop and offline ones every 6 h.
create table if not exists app_private.camera_drop_clips (
  id bigserial primary key,
  camera_device_id bigint not null,
  unit_key text,
  camera text,
  dropped_at timestamptz not null,
  back_at timestamptz,
  state text not null default 'waiting' check (state in ('waiting', 'pulled', 'no_video', 'failed', 'gave_up')),
  attempts integer not null default 0,
  tried_at timestamptz,
  error text,
  path text,
  bytes bigint,
  seconds numeric,
  created_at timestamptz not null default now(),
  unique (camera_device_id, dropped_at)
);
revoke all on app_private.camera_drop_clips from public, anon, authenticated;

/* Note new drops, give up on old ones, and hand back the ones due for a pull (camera online again). */
create or replace function public.cos_drop_clips_due_v1(p_limit integer default 2)
returns table(id bigint, camera_device_id bigint, unit_key text, camera text, host text, port integer, dropped_at timestamptz)
language plpgsql security definer set search_path = public, app_private as $$
begin
  insert into app_private.camera_drop_clips (camera_device_id, unit_key, camera, dropped_at)
  select d.id, d.unit_key, d.device_name, to_timestamp((d.source_metadata->>'latestOnline')::bigint)
  from public.camera_devices d
  left join lateral app_private.cos_camera_place_v1(d.id) pl on true
  where d.device_model ilike 'ALI-%' and d.activation_state is distinct from 'deactivated' and d.unit_key is not null
    and d.source_status = 'offline' and coalesce(pl.placement, '') <> 'SHOP' and pl.placement is not null
    and d.source_metadata->>'latestOnline' ~ '^\d{9,11}$'
    and to_timestamp((d.source_metadata->>'latestOnline')::bigint) between now() - interval '3 days' and now() - interval '3 minutes'
  on conflict (camera_device_id, dropped_at) do nothing;

  update app_private.camera_drop_clips c set state = 'gave_up', error = coalesce(c.error, 'Not back online within 7 days')
  where c.state = 'waiting' and (c.dropped_at < now() - interval '7 days' or c.attempts >= 3);

  update app_private.camera_drop_clips c set back_at = coalesce(c.back_at, now())
  from public.camera_devices d where d.id = c.camera_device_id and c.state = 'waiting' and d.source_status = 'online';

  return query
  select c.id, c.camera_device_id, c.unit_key, c.camera,
    replace(coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)), '/32', ''),
    app_private.cos_camera_port_v1(d.id, d.source_metadata->>'localIp'), c.dropped_at
  from app_private.camera_drop_clips c join public.camera_devices d on d.id = c.camera_device_id
  where c.state = 'waiting' and d.source_status = 'online' and c.back_at is not null
    and (c.tried_at is null or c.tried_at < now() - interval '20 minutes')
    and coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)) ~ '^\d{1,3}(\.\d{1,3}){3}'
  order by c.dropped_at desc
  limit greatest(1, least(p_limit, 6));
end $$;

create or replace function public.cos_drop_clip_save_v1(p_row jsonb) returns void
language sql security definer set search_path = public, app_private as $$
  update app_private.camera_drop_clips c set
    attempts = c.attempts + 1, tried_at = now(),
    state = coalesce(p_row->>'state', 'failed'),
    error = p_row->>'error', path = coalesce(p_row->>'path', c.path),
    bytes = coalesce((p_row->>'bytes')::bigint, c.bytes), seconds = coalesce((p_row->>'seconds')::numeric, c.seconds)
  where c.id = (p_row->>'id')::bigint;
  -- a failed try stays waiting until it has had 3 tries
  update app_private.camera_drop_clips c set state = 'waiting'
  where c.id = (p_row->>'id')::bigint and c.state = 'failed' and c.attempts < 3;
$$;

create or replace function public.cos_drop_clips_read_v1() returns setof jsonb
language sql stable security definer set search_path = public, app_private as $$
  select jsonb_build_object('id', c.id, 'cameraId', c.camera_device_id, 'unit', c.unit_key, 'camera', c.camera,
    'droppedAt', c.dropped_at, 'backAt', c.back_at, 'state', c.state, 'error', c.error, 'path', c.path, 'seconds', c.seconds)
  from app_private.camera_drop_clips c
  where c.dropped_at > now() - interval '14 days'
  order by c.dropped_at desc limit 300
$$;

-- (b) hourly pictures for online field cameras; shop and offline ones every 6 hours
create or replace function public.cos_wall_targets_v1(p_limit integer default 60, p_camera bigint default null)
returns table(camera_device_id bigint, unit_key text, camera text, host text, port integer, snap_path text)
language sql security definer set search_path to 'public', 'app_private' as $function$
  select d.id, d.unit_key, d.device_name,
         replace(coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)), '/32', ''),
         app_private.cos_camera_port_v1(d.id, d.source_metadata->>'localIp'), w.snap_path
  from public.camera_devices d
  left join app_private.camera_wall w on w.camera_device_id = d.id
  left join lateral app_private.cos_camera_place_v1(d.id) pl on p_camera is null
  where d.device_model ilike 'ALI-%' and d.activation_state is distinct from 'deactivated'
    and d.unit_key is not null and d.source_metadata->>'localIp' ~ '\.(14|15|16|17)$'
    and coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)) ~ '^\d{1,3}(\.\d{1,3}){3}'
    and (p_camera is not null and d.id = p_camera
         or p_camera is null and (w.tried_at is null or w.tried_at < now() -
              case when d.source_status = 'online' and coalesce(pl.placement, '') <> 'SHOP' then interval '50 minutes' else interval '6 hours' end))
  order by (d.source_status = 'online') desc, w.tried_at nulls first, d.unit_key, d.id
  limit greatest(1, least(p_limit, 200));
$function$;

revoke all on function public.cos_drop_clips_due_v1(integer), public.cos_drop_clip_save_v1(jsonb), public.cos_drop_clips_read_v1() from public, anon, authenticated;
grant execute on function public.cos_drop_clips_due_v1(integer), public.cos_drop_clip_save_v1(jsonb), public.cos_drop_clips_read_v1() to service_role;
-- Rollback: drop function public.cos_drop_clips_due_v1(integer), public.cos_drop_clip_save_v1(jsonb), public.cos_drop_clips_read_v1();
--   drop table app_private.camera_drop_clips; re-apply cos_wall_targets_v1 from cos-camera-ports-proven-v1.sql.

-- Then migration cos_drop_clips_claim_and_no_ptz (same evening): cos_drop_clips_due_v1 leaves PTZ cameras out
-- (device_model ~* '^ALI-(PT|PZ)'; a 30 s PTZ recording ran the function out of memory) and claims each due row first
-- (attempts + 1, tried_at = now(), FOR UPDATE SKIP LOCKED), so a run that dies part way cannot retry it forever;
-- cos_drop_clip_save_v1 no longer counts the try and puts a failed row back to waiting while attempts < 3.
-- Waiting PTZ rows were set gave_up ('PTZ: pull it with the Camera Desk'). The live text is in the migration.
