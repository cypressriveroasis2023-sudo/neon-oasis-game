# 2026-12-11 Camera Desk (cos-camera-desk)

James Martin, 11 Dec 2026: "you should make a tool that will help you get into the camera, read info on the interface
that i ask for, and pull video clips if requested" -> chose "a" (incident pulls first).

## Live (applied by hand, 11 Dec 2026 ~20:00 UTC)

- Tech Check edge function **`cos-camera-desk` v1** (verify_jwt off; checks the caller's own sign-in, Owner or IT only,
  as `cos-helios-speaker-check`). Source: `tech-checks/supabase/functions/cos-camera-desk/`.
  Actions `cameras`, `clips`, `info`, `search`, `clip`. Alibi cameras only (`device_model` ALI-*). Read-only at the
  camera: LAPI login PUT, GET DeviceInfo, GET record search, RTSP DESCRIBE/SETUP/PLAY/TEARDOWN on `/media/record1`.
  The camera login comes from `get_camera_playback_secrets()` on the server and is never returned.
- `public.incident_review_clips` (made earlier the same day for the Clark IAH case): new columns `requested_by uuid`,
  `requested_by_email text`; index `incident_review_clips_cam_created (camera_device_id, created_at desc)`.
  Clips are saved in the private bucket `incident-review` under `desk/<unit>/<camera>/`.
- Also recorded here: `incident-review` and `incident-clip` (cron-secret only, used by hand for the IAH case) are
  copied under `tech-checks/supabase/functions/` as deployed (v6 / v3).

No cron job, no `camera_inventory_audit` row or action, no change to `camera_devices`.

## Rollback

```sql
drop index if exists public.incident_review_clips_cam_created;
alter table public.incident_review_clips drop column if exists requested_by, drop column if exists requested_by_email;
```
Delete the function `cos-camera-desk` from the dashboard. The board hides the desk when the function answers an error.
