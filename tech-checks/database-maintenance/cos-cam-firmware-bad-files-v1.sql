-- Firmware tab (James, 15 Dec 2026: "Fix the firmware button accross the board"). Which cloud firmware files have failed
-- the camera's own file check, across the whole fleet, so the card can say so before anyone presses Update again.
-- Read only; service role only (cos-camera-firmware). Rows come from app_private.camera_setting_changes ("Firmware update").
create or replace function public.cos_cam_firmware_bad_files_v1()
returns jsonb
language sql stable security definer
set search_path to 'app_private', 'public'
as $$
  select coalesce(jsonb_agg(jsonb_build_object('target', target, 'fails', fails, 'cameras', cameras, 'last_at', last_at)), '[]'::jsonb)
  from (
    select sent->>'target' as target, count(*)::int as fails, count(distinct camera_device_id)::int as cameras, max(at) as last_at
    from app_private.camera_setting_changes
    where setting = 'Firmware update' and ok = false and after->>'result' = 'failed'
      and answer like 'The update file failed the camera''s check%' and coalesce(sent->>'target', '') <> ''
      and at > now() - interval '90 days'
    group by 1
  ) x
$$;
revoke all on function public.cos_cam_firmware_bad_files_v1() from public, anon, authenticated;
grant execute on function public.cos_cam_firmware_bad_files_v1() to service_role;
