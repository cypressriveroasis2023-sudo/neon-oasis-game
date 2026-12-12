# The 30 seconds before a camera went offline; hourly Wall pictures (11 Dec 2026, evening)

James, 5:46 PM CT: "when the camera goes offline we can see the last 30 seconds of the video? ... or even a last known
screen shot?" Chose "a" (pull the 30 s once it is back online) "and b" (hourly pictures), 6:21 PM.

While a camera is offline nothing can reach it; its SD card keeps the recording. So:

1. Every Wall run notes each field Alibi camera Star4Live reports offline: `dropped_at` = Star4Live's last online time
   (`source_metadata.latestOnline`), one row per drop in `app_private.camera_drop_clips`.
2. Once Star4Live reports it online again, the Wall run pulls the recording from 35 s to 5 s before the drop (read only:
   RTSP replay `/media/record1`, the Camera Desk's replay) and saves it in the private bucket `incident-review`
   (`drops/<unit>/<camera>/before_<unix>.mp4`), also listed in `incident_review_clips` (`case_label` `before-offline`).
3. Board: unit card "Before it went offline" (`cardDrops`), and a "Watch the 30 s before it went offline" button on the
   Alerts card.

## Applied live (Tech Check goqrnolcvqnirjmzaeyk)
- Migrations `cos_drop_clips_v1` and `cos_drop_clips_claim_and_no_ptz` (`database-maintenance/cos-drop-clips-v1.sql`):
  `app_private.camera_drop_clips`; `public.cos_drop_clips_due_v1` (notes new drops, gives up after 7 days or 3 tries,
  claims due rows before pulling), `cos_drop_clip_save_v1`, `cos_drop_clips_read_v1` (service_role only).
  **PTZ cameras are left out** (`ALI-PT*`, `ALI-PZ*`): a 30 s PTZ recording ran the function out of memory
  (WORKER_RESOURCE_LIMIT on HELIOS 009's PTZ in the test); pull those with the Camera Desk.
- `cos_wall_targets_v1` (b): online field cameras get a picture about every 50 min, shop and offline ones every 6 h, so
  the three runs an hour cover the online cameras.
- `cos-camera-wall` **v11**: `run` also pulls up to 2 drop clips (one at a time); new cron-secret action `drops` and Owner/IT
  action `drops` (the last 14 days with 1-hour links). No new cron job.
- Test: a pretend drop on SS039_3 pulled 30 s (359 KB). That row and its clip are pushed out of the board's lists
  (dropped_at 20 days back; clip `case_label` `test-before-offline`, created_at 31 days back). First real list: the 15
  field cameras Star4Live shows offline.

## Rollback
`drop function public.cos_drop_clips_due_v1(integer), public.cos_drop_clip_save_v1(jsonb), public.cos_drop_clips_read_v1();`
`drop table app_private.camera_drop_clips;` re-apply `cos_wall_targets_v1` from `cos-camera-ports-proven-v1.sql`;
redeploy `cos-camera-wall` v10 (source at the commit before this one).
