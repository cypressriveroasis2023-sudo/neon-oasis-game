# 13 Dec 2026: router restart trial off, Helios 020 restarted, old clips moved to Drive / deleted

James, 2:27 PM CT: "Yes" to (1) turning off the shop-only router restart trial and restarting Helios 020's router,
(2) merging PR #784 (footage to the phone, Drive only when kept), (3) copying the Helios 002 request clips into Drive,
then deleting every clip COS kept.

## Live changes (Tech Check `goqrnolcvqnirjmzaeyk`)

1. `update inhand_private.restart_settings set shop_only = false` (20:28 UTC). Field routers can now be restarted
   through COS's normal rules (online in a pull under 45 min old, 30 min between restarts of one router, 3 per 10 min,
   6 an hour, 30 a day; links in doubt refused). The unit card offers Restart on field units again.
   Rollback: `update inhand_private.restart_settings set shop_only = true, updated_at = now() where singleton;`
2. HELIOS 020's router (InHand device `6a1d8b9b48f8a600014d9eae`) restarted once through
   `cos_router_restart_begin_v1` / `_finish_v1` (logged in `inhand_private.router_restarts`, actor
   "Claude for James Martin"), sent by one-off `cos-router-restart-once-20261213` (now a 410 stub). InHand answered
   `succeeded`. **It did not fix it:** at 14:31 CT Cam 002 still answered RTSP and sent no video. Why it was tried: none of its 3 cameras has given COS video since 12 Dec 5:26 AM (RTSP answers, no video); its saved
   config (read only, InHand `/api/devices/<id>/config`) shows the same port forwards and MTU 1500 as Helios 002 (works),
   data use is normal (11-14 MB/h), LAN shows the 4 cameras and the Victron GX ("einstein").
3. Helios 002 request "Helios 002 2026-12-13": its 2 clips copied to Drive (`COS Footage` / request name), sizes
   checked equal, new `incident_review_clips` rows with `path 'drive:<id>/<unit>'`.
4. Bucket `incident-review` emptied: 151 objects removed (11 Camera Desk clips, 1 before-offline clip, test and
   investigation folders from 10-11 Dec, ~140 MB); the 29 `incident_review_clips` rows that pointed at them deleted
   (Drive rows kept). Not reversible. One-off `cos-clips-to-drive-20261213` (now a 410 stub).

## Watch
- `cos-camera-wall` still saves "before it went offline" clips into `incident-review/drops/` (30-day cleanup by
  `cos_drop_clips_expire_v1`). That is the one remaining place COS keeps video.
- Read-only one-off `cos-router-config-read-20261213` and `cos-desk-replay-probe-20261213` are 410 stubs.
