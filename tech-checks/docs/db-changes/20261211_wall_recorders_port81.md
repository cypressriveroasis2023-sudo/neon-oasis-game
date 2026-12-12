# 11 Dec 2026: Video wall pictures for recorder-only Spotters (port 81)

James, 7:16 PM CT: "Did you fix the video wall?"

## What was wrong
- The Wall listed 62 online field cameras with no picture.
- 57 of those are recorders (ALI-NR*, local .19). These Spotters have only their recorder in `camera_devices`, not each camera.
- `cos_wall_targets_v1` only took local .14-.17, so the recorders were never tried.
- The recorders answer on web port 81, which the holiday tool has proven (`holiday_schedule_baselines`). `app_private.cos_camera_port_v1` only accepted 80 and 1400-1700, so it guessed 1900. Port 1954 is closed on the router.

## Applied (Tech Check `goqrnolcvqnirjmzaeyk`)
- Migration `cos_wall_targets_recorders`:
  - `public.cos_wall_targets_v1` also takes local .19.
  - A recorder with no saved path gets `/unicast/c1/s1/live` (channel 1, sub stream).
- Migration `cos_camera_port_recorders_81`: `app_private.cos_camera_port_v1` also accepts 81 and 1900. This is used by the Wall and by the SD check (`cos_sd_targets_v1`), so tonight's SD run reaches the recorders on 81.
- Function `cos-camera-wall` **v12**: the video port is 554 behind any web port under 1000 (80 and 81), else web port + 54.
- Read only at the camera, as before.
- Tested on SPOTTER 179 (camera 48): picture saved, 45 KB.

## Rollback
- `cos_wall_targets_v1`: put back the local filter `'\.(14|15|16|17)$'`, and return `w.snap_path` alone.
- `cos_camera_port_v1`: put back `b.port in (80, 1400, 1500, 1600, 1700)`.
- `cos-camera-wall`: redeploy v11, which has `port === 80 ? 554 : port + 54`.
