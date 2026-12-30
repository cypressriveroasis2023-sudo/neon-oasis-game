-- Two weeks of video on the SD tab and in the morning email (James, 30 Dec 2026: "I definitely need at least 2 weeks of
-- footage for all these cameras and NVR units"; "proceed with your recomendations").
-- When COS last lowered each device's data (camera page or recorder channels) from app_private.rec_encode_changes:
-- 'apply' (12-13 Dec bit-rate caps / VBR) and 'retention_apply' (30 Dec Smart Encoding Advanced, 15 fps, cap), unless a
-- later restore put it back. Read only, service_role only. cos-sd-check reads it best effort (a missing function = no
-- device counts as lowered). No table, cron, audit or camera change.
create or replace function public.cos_sd_lowered_v1()
returns jsonb language sql stable security definer set search_path = '' as $$
  with l as (
    select camera_device_id id, max(at) at from app_private.rec_encode_changes
    where action in ('apply', 'retention_apply') and camera_device_id is not null group by 1),
  r as (
    select camera_device_id id, max(at) at from app_private.rec_encode_changes
    where action in ('restore', 'retention_restore') and camera_device_id is not null group by 1)
  select coalesce(jsonb_object_agg(l.id::text, l.at), '{}'::jsonb)
  from l left join r on r.id = l.id where r.at is null or r.at < l.at;
$$;
revoke all on function public.cos_sd_lowered_v1() from public, anon, authenticated;
grant execute on function public.cos_sd_lowered_v1() to service_role;

-- Rollback: drop function if exists public.cos_sd_lowered_v1();
