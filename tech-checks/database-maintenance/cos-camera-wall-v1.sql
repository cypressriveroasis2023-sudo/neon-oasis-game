-- COS video wall (James, 11 Dec 2026): each Alibi camera's last picture, refreshed every ~2 hours and on tap.
-- Pictures live in the private bucket camera-wall (one per camera, overwritten). This table holds when and how.
create table if not exists app_private.camera_wall (
  camera_device_id bigint primary key,
  snap_path text,                 -- the camera's own snapshot address (path only), learned once over ONVIF
  tried_at timestamptz not null default now(),
  taken_at timestamptz,           -- last good picture
  ok boolean not null default false,
  error text,
  bytes int
);
alter table app_private.camera_wall enable row level security;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('camera-wall', 'camera-wall', false, 5242880, array['image/jpeg']) on conflict (id) do nothing;

-- Cameras to photograph: active Alibi cameras COS can reach, oldest try first; or one camera by id.
create or replace function public.cos_wall_targets_v1(p_limit int default 60, p_camera bigint default null)
returns table (camera_device_id bigint, unit_key text, camera text, host text, port int, snap_path text)
language sql security definer set search_path = public, app_private as $$
  select d.id, d.unit_key, d.device_name,
         replace(coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)), '/32', ''),
         (split_part(d.source_metadata->>'localIp', '.', 4))::int * 100, w.snap_path
  from public.camera_devices d
  left join app_private.camera_wall w on w.camera_device_id = d.id
  where d.device_model ilike 'ALI-%' and d.activation_state is distinct from 'deactivated'
    and d.unit_key is not null and d.source_metadata->>'localIp' ~ '\.(14|15|16|17)$'
    and coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)) ~ '^\d{1,3}(\.\d{1,3}){3}'
    and (p_camera is not null and d.id = p_camera
         or p_camera is null and (w.tried_at is null or w.tried_at < now() - interval '110 minutes'))
  order by w.tried_at nulls first, d.unit_key, d.id
  limit greatest(1, least(p_limit, 200));
$$;

create or replace function public.cos_wall_save_v1(p_rows jsonb)
returns int language plpgsql security definer set search_path = public, app_private as $$
declare n int;
begin
  insert into app_private.camera_wall as w (camera_device_id, snap_path, tried_at, taken_at, ok, error, bytes)
  select (r->>'camera_device_id')::bigint, nullif(r->>'snap_path',''), now(),
         case when (r->>'ok')::boolean then now() end, (r->>'ok')::boolean, r->>'error', (r->>'bytes')::int
  from jsonb_array_elements(p_rows) r
  on conflict (camera_device_id) do update set
    snap_path = coalesce(excluded.snap_path, w.snap_path), tried_at = excluded.tried_at,
    taken_at = coalesce(excluded.taken_at, w.taken_at), ok = excluded.ok, error = excluded.error,
    bytes = coalesce(excluded.bytes, w.bytes);
  get diagnostics n = row_count;
  return n;
end $$;

-- The wall: every Alibi camera COS knows, with placement and customer from mHelp's field list.
create or replace function public.cos_wall_read_v1()
returns table (camera_device_id bigint, unit_key text, camera text, placement text, customer text, taken_at timestamptz, tried_at timestamptz, ok boolean, error text)
language sql security definer set search_path = public, app_private as $$
  select d.id, d.unit_key, d.device_name,
         coalesce(f1.placement, f2.placement), coalesce(f1.customer, f2.customer),
         w.taken_at, w.tried_at, coalesce(w.ok, false), w.error
  from public.camera_devices d
  left join app_private.camera_wall w on w.camera_device_id = d.id
  left join app_private.cos_mhelp_field_list f1 on f1.mhelp_product_id = d.mhelp_product_id
  left join lateral (select f.placement, f.customer from app_private.cos_mhelp_field_list f
                     where upper(regexp_replace(f.unit_number, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(d.unit_key, '[^A-Za-z0-9]', '', 'g'))
                     limit 1) f2 on f1.mhelp_product_id is null
  where d.device_model ilike 'ALI-%' and d.activation_state is distinct from 'deactivated' and d.unit_key is not null
  order by d.unit_key, d.source_metadata->>'localIp', d.id;
$$;

revoke all on function public.cos_wall_targets_v1(int, bigint), public.cos_wall_save_v1(jsonb), public.cos_wall_read_v1() from public, anon, authenticated;
grant execute on function public.cos_wall_targets_v1(int, bigint), public.cos_wall_save_v1(jsonb), public.cos_wall_read_v1() to service_role;

-- Rollback:
-- drop function if exists public.cos_wall_targets_v1(int,bigint), public.cos_wall_save_v1(jsonb), public.cos_wall_read_v1();
-- drop table if exists app_private.camera_wall;
-- (empty and delete the camera-wall bucket from the dashboard)
