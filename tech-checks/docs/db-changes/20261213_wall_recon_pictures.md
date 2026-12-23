# Wall: Recon pictures — 13 Dec 2026

James, 7:36 PM CT: "For the recons and Avigilons can't you just use that pic that watchful shows already but use it for my wall?"

## What was found
- Watchful's alarm pictures (`Monitoring/event/search`, `monitoring/incidents/search?includeSnapshots=true`) are all
  IntegrationHub = Alibi cameras. In 48 h of alarms no Recon or Avigilon camera appears: Recons report to Immix/Becklar
  (`device_info.description` "Immix:S…"), not Watchful. So Watchful has no picture for them.
- Recons send a photo with their Routine Check (`RP`) and alarm (`BA`) events. The Reconeyez webhook already keeps each
  event in `public.camera_integration_events` and moves the photo (base64 JPEG thumbnail) into the private bucket
  `camera-event-archives` (`payload.cos_private_archive`). 22 detectors reported in 7 days; 13 sent a photo.

## What changed
- Tech Check `cos-camera-wall` **v20**, loader pinned to `15262845` (source = repo): actions `recons` (newest photo
  event per detector, last 7 days, Owner/IT or the cron check key) and `recon_pic {event_id}` (the JPEG, via
  `restoreReconPayload`). Read only; nothing new kept. New file `cos-camera-wall/recon.ts`.
- Board Wall: a Recon unit's "the wall shows Alibi cameras" tile becomes one tile per detector with its photo
  (`reconFor`, `reconImg`, `.wrecon`, `.wkind` Alarm/Routine photo, battery), matched by RII number; tap opens the unit.
  `cameraWall.ts` `readRecons`, `loadReconPicture`; hooks `wall.recons`, `wall.reconPic`.
- No table, cron or camera change. Avigilon left alone (another session's `cos-avigilon-probe-20261212`).

## Rollback
Redeploy `cos-camera-wall` from main's previous source (v19, repo `cos-camera-wall/` before this change); the board
skips Recon photos when `recons` errors.
