# 13 Dec 2026: Helios 020's three cameras restarted (did not fix it)

James, 2:36 PM CT: "Yes" to restarting Helios 020's three cameras remotely.

- One-off Tech Check function `cos-cam-reboot-once-20261213` (cron secret only; only cameras 3334, 3335, 3336;
  only the camera login, `GET /LAPI/V1.0/System/DeviceInfo` and `PUT /LAPI/V1.0/System/Reboot`). Now a 410 stub.
- Read first: COS signed in to all three (Cam 001/002 ALI-PB50-LUAIS-D firmware GIPC-B6213.3.5.C00746.NB.241225,
  PTZ ALI-PZ40-UZAI-D CIPC-B2501.5.16.C019153.NB.251204).
- Restarts (each answered `Succeed`, logged in `app_private.camera_setting_changes` as setting `reboot`):
  Cam 001 ~20:39 UTC, Cam 002 and PTZ ~20:43 UTC. No setting changed.
- After: all three sign in again; Wall probe on each still `camera stopped sending video` (20:46 UTC).
- Comparison: HELIOS 017 and 019 (same camera models, same carrier AT&T) had Wall pictures at 20:26 UTC.
  So it is not the cameras being stuck and not the router being stuck (router restarted 20:28 UTC).
  Left: something on this unit's line or SIM, or on the cameras' video settings; needs someone on site.

Rollback: none needed (a restart changes nothing).
