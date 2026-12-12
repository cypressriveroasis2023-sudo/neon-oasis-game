# SD check, Wall and board numbers agree; Schedules tab (11 Dec 2026, evening)

James, 5:32 PM CT: "The numbers are saying weird things... I want pics for the video wall also. I see 92 that have no pics...
44 offline in the field offline? Is that right? ... the descriptions ... easy to understand so my tech can do it. And the
watchful schedules, shouldn't be in the sd cards tab."

## What was wrong
- **Rangers were checked on the wrong port.** Most Rangers' camera answers on port 80; COS asked 1400 (worked out from the
  inside address .14). Whatever answers 1400 on a Ranger is not the camera, so the camera login looked "refused" and the
  Wall's video port 1454 was closed. The holiday tool already proved port 80 on 22 Rangers (`holiday_schedule_baselines`).
- **"Offline" lumped three things together**: really offline (Star4Live too), online but COS could not get in, and
  units not in mHelp that have been off for months.
- The SD check and the Wall used only the first stored camera password (`get_camera_playback_secrets` also holds two spares).

## Applied live (Tech Check goqrnolcvqnirjmzaeyk)
- `cos_camera_ports_proven_v1` (`database-maintenance/cos-camera-ports-proven-v1.sql`): new `app_private.cos_camera_port_v1`
  (the holiday tool's proven port 80/1400-1700 first, else .14 -> 1400 ...); `cos_wall_targets_v1` and `cos_sd_targets_v1`
  use it.
- `cos_sd_check_v3_plain`, then `cos_sched_all_cameras_and_sd_login_word` (`database-maintenance/cos-sd-check-v3.sql`):
  `cos_sd_report_v1` judges an unreached camera when the report is read, against Star4Live now: shop or not in mHelp for
  30+ days = grey "Shop / not in use"; Star4Live online = **`login`** "Online, can't get in"; else `offline` with since-when.
  Every camera gets a plain `todo` ("What to do"). Stored rows are not changed. `cos_sched_report_v1` now returns every
  camera (match and not linked too) for the unit card.
- `cos-sd-check` **v5**: tries the stored password then the spares, one try each, stops at the first that works (only on
  "login refused"). Email: OFFLINE, ONLINE BUT COS COULD NOT GET IN, a "What to do" line per unit.
- `cos-camera-wall` **v9/v10**: same spare passwords; video port 554 behind web port 80, else web port + 54; plain reasons
  ("camera refused COS's password", "video port closed on the router", "camera did not answer (offline, or router down)").
- Ran the Wall twice by hand: pictures 243 -> 269; of online field cameras only 5 have none. SD report for Dec 10:
  offline 44 -> 15 (the same cameras Star4Live shows offline), login 21, shop/not in use 73.

## Board (PR)
- SD cards: 6 tiles (Service, Offline, Online can't get in, Look at, Shop / not in use, Good), a "What to do" line per camera.
- New **Schedules** tab (`tabSched`, filters Missing time / Detects more / Matches / Not linked, What to do per camera).
- Unit card: **Schedule** tile beside Star4Live, opening "Schedule vs Watchful" for that unit (`cardSched`).
- Wall: "Up, no picture" chip; a camera with no picture says why. TV board: **Video wall** screen (12 pictures a page, down first).

## Rollback
Re-apply `cos_wall_targets_v1` (20261211_camera_wall.md), `cos_sd_targets_v1` and `cos_sd_report_v1` (cos-sd-check-v2.sql),
`cos_sched_report_v1` (cos-schedule-check-v1.sql at the commit before this one); `drop function app_private.cos_camera_port_v1(bigint, text);`
Redeploy cos-sd-check v4 and cos-camera-wall v8 sources from the commit before this one.
