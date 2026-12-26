# Pictures follow the camera, not the mHelp hold (Tech Check, 26 Dec 2026)

James Martin, 12:49 PM CT, screenshot of Solar Spotter 044's card with three cameras reading Overdue:
"These pics should never say over due ... Should always have a good current picture". 1:00 PM CT: "A".

## Why
The picture rotation (cron job 55 → `public.cos_wall_batch_v1`), the card's Update picture
(`public.cos_wall_card_claim_v1`) and the recorder camera 2-4 pictures (`cos_nvr_batch_v1`, `cos_nvr_card_claim_v1`)
read `app_private.cos_pulse_targets`, the list the minute check, offline alerts and down-unit emails use. That list
leaves out units mHelp does not show as FIELD or that carry an mHelp or COS hold. Before the change 31 online cameras
on 10 units had no new picture (Ranger 029, Solar Spotter 006 / 012 / 034 / 039 / 044, Spotter 304 on holds;
Helios 012 and Solar Spotter 058 in the shop; Spotter 312 failing a camera identity check).

## What changed (LIVE ~19:02 UTC)
- Migration `cos_picture_targets_v1_view` then `cos_picture_targets_v1_view_online`: new view
  `app_private.cos_picture_targets` (no grants). Same camera checks as `cos_pulse_targets` (one A# per unit, VCC
  camera matched by serial, address = Star4Live's, one camera per socket or a proven binding, monitoring on, not
  do-not-use, known port), without the mHelp placement / lifecycle / hold and COS hold conditions. A camera the
  alerts' list leaves out is taken only while Star4Live shows it online.
- Migration `cos_picture_targets_v1_functions`: the four functions above now read `cos_picture_targets` (each
  changed only on its 26 Dec source md5: `38cccdba…`, `8086fc70…`, `14d97d70…`, `6a56f162…`).
- `cos_pulse_targets` is unchanged: the minute check, offline alerts and down-unit emails still skip held and shop units.
- Card (`boardPictures.ts` `issue()`): the "Automatic pictures on hold" note shows only when the server refused a
  picture or the picture is over 3 hours old.

Source: `tech-checks/database-maintenance/cos-picture-targets-v1.sql`.

## Checked
- 319 cameras in the old list, 349 in the new, 0 lost; the 30 added are exactly the 9 units above (Spotter 312 stays out).
- Within two minutes all 30 had a picture saved (`camera_wall.ok = true`), Solar Spotter 044's four included.
- `unit-wall-pictures.browser.spec.mjs` 60/60 at 390, 1024 and 1440; `cos-board-source.test.mjs` 17/17.

## Rollback
Run the function block of the source file with the two names swapped (`cos_picture_targets` → `cos_pulse_targets`)
and the md5 guard removed, then `drop view app_private.cos_picture_targets;` and revert the card commit.
