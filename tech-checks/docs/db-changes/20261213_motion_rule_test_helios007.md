# 2026-12-13 — Motion rule on, one-camera test (Helios 007 Cam 001)

James: "Yes" (7:59 AM CT) to turning motion on at one camera as a test.

- Read first (read-only probe `cos-cam-motion-probe-20261213`, ids 112, 113, 45, 47): `/LAPI/V1.0/Channel/0/Alarm/MotionDetection/Rule` read `{"Enabled":0,"Mode":0}` on all four, even SS006_1 (which shows motion segments). All four report MotionDetection `IsSupportCfg: 1`.
- Write (~14:05 UTC): function `cos-cam-motion-on-20261213` v1, locked to `camera_devices.id = 45`; the only write is PUT on that Rule path. Sent `{"Enabled":1,"Mode":0}`, camera answered Succeed, read back `{"Enabled":1,"Mode":0}`.
- Backup: `app_private.rec_encode_changes` id 35 (`motion_rule_backup`); change row action `motion_rule_on`.
- Watch: Motion tab / `app_private.camera_motion` for camera 45, and whether Watchful / Becklar get new alarms from Helios 007.

Rollback: POST the same function with `{"enable":false}` (puts `{"Enabled":0,"Mode":0}` back).
