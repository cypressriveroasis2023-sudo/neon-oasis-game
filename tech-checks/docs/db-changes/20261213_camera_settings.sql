-- 2026-12-13 Camera settings on the unit card, stage 1 (James: "Yes" 8:36 AM CT).
-- Tech Check. Every camera setting change made from COS (cos-camera-settings) is logged here with the value before,
-- what was sent, and the value read back after. service_role only.
create table if not exists app_private.camera_setting_changes (
  id bigserial primary key,
  at timestamptz not null default now(),
  camera_device_id bigint not null,
  unit_key text,
  camera text,
  setting text not null,
  before jsonb,
  sent jsonb,
  after jsonb,
  ok boolean not null default false,
  answer text,
  by_user uuid,
  by_email text
);
create index if not exists camera_setting_changes_cam on app_private.camera_setting_changes (camera_device_id, at desc);
revoke all on app_private.camera_setting_changes from public, anon, authenticated;

create or replace function public.cos_cam_setting_log_v1(p jsonb)
returns bigint language plpgsql security definer set search_path = app_private, public as $$
declare v_id bigint;
begin
  insert into app_private.camera_setting_changes (camera_device_id, unit_key, camera, setting, before, sent, after, ok, answer, by_user, by_email)
  values ((p->>'camera_device_id')::bigint, left(p->>'unit_key', 80), left(p->>'camera', 120), left(p->>'setting', 60),
          p->'before', p->'sent', p->'after', coalesce((p->>'ok')::boolean, false), left(p->>'answer', 200),
          nullif(p->>'by_user','')::uuid, left(p->>'by_email', 200))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.cos_cam_setting_recent_v1(p_camera bigint, p_limit int default 10)
returns jsonb language sql stable security definer set search_path = app_private, public as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', at, 'setting', setting, 'before', before, 'after', after, 'ok', ok, 'by', by_email) order by at desc), '[]'::jsonb)
  from (select * from app_private.camera_setting_changes where camera_device_id = p_camera order by at desc limit least(greatest(p_limit,1),50)) x
$$;

revoke all on function public.cos_cam_setting_log_v1(jsonb) from public, anon, authenticated;
revoke all on function public.cos_cam_setting_recent_v1(bigint, int) from public, anon, authenticated;
grant execute on function public.cos_cam_setting_log_v1(jsonb) to service_role;
grant execute on function public.cos_cam_setting_recent_v1(bigint, int) to service_role;

-- The Helios 007 test of this morning, so the card shows it.
insert into app_private.camera_setting_changes (at, camera_device_id, unit_key, camera, setting, before, sent, after, ok, answer, by_email)
select '2026-12-13 14:00:00+00', 45, 'HELIOS 007', 'Helios 007 / Cam 001', 'motion', '{"Enabled":0,"Mode":0}', '{"Enabled":1,"Mode":0}', '{"Enabled":1,"Mode":0}', true, 'Succeed (one-camera test)', 'jmartin@camerasonsite.com'
where not exists (select 1 from app_private.camera_setting_changes where camera_device_id = 45 and setting = 'motion');

-- Rollback:
-- drop function if exists public.cos_cam_setting_recent_v1(bigint, int); drop function if exists public.cos_cam_setting_log_v1(jsonb);
-- drop table if exists app_private.camera_setting_changes;
