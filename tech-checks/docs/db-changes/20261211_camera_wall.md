# 2026-12-11 Video wall (cos-camera-wall)

James Martin, 11 Dec 2026: "I want to be able to view the cameras last image on each camera. Is there a way to get a video
wall and see what is up or down?" Chose: every 2 hours + on tap.

## Live (applied 11 Dec 2026 ~21:20-21:55 UTC)

- Migration `cos_camera_wall_v1` = `tech-checks/database-maintenance/cos-camera-wall-v1.sql`: `app_private.camera_wall`,
  private bucket **`camera-wall`** (one file per camera, overwritten), `public.cos_wall_targets_v1` / `cos_wall_save_v1` /
  `cos_wall_read_v1` (service_role only).
- Edge function **`cos-camera-wall`** v7 (verify_jwt off): cron secret for `run` / `probe`; Owner/IT sign-in for `read` /
  `snap`. Read-only at the camera: RTSP DESCRIBE/SETUP/PLAY/TEARDOWN on the live sub stream `/media/video2` (falls back to
  `/media/video1` only on a 4xx), first key frame kept as a one-frame MP4 (`<camera id>.mp4`, ~10-100 KB).
  Why not JPEG: the stored camera login (`get_camera_playback_secrets`) is refused the LAPI and ONVIF snapshot pages
  (HTTP 401 on `/LAPI/V1.0/Media/Video/Streams/0/Snapshot`, checked on SS030_4), so the live stream is used instead.
- Migration `cos_camera_wall_cron_v1`: bucket also allows `video/mp4`; Tech Check cron **`cos-camera-wall-run`**
  `26,31,56 0-6,11-23 * * *` (96 cameras a run, about 30 s; a camera is retried once its picture is over 110 min old). Hours 7-10 UTC
  are left to the SD card check, which uses the same minutes then.

No `camera_inventory_audit` row or action; `camera_devices` only read.

## Rollback

```sql
select cron.unschedule('cos-camera-wall-run');
drop function if exists public.cos_wall_targets_v1(int,bigint), public.cos_wall_save_v1(jsonb), public.cos_wall_read_v1();
drop table if exists app_private.camera_wall;
```
Empty and delete the `camera-wall` bucket from the dashboard; delete the function.

## v8 (11 Dec 2026 ~22:20 UTC)

Pictures from a smaller sub stream showed in the top-left corner of a green frame: the SDP had no size and the one-frame MP4 claimed 1920x1080. `sps.ts` now reads the real width and height from the stream's own SPS (H.264 and H.265; tested on 704x480, 640x360, 1280x720, 1920x1080, 2592x1944). All pictures were marked due and re-taken. Same read-only camera requests.
