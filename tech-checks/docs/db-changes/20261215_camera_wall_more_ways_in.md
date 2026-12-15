# Camera Wall: more ways in to a camera (15 Dec 2026)

James, 15 Dec 2026: "I know COS can't fix it but you can. Unacceptable. Fix it for me" (the up units with no Wall picture).

## What was wrong
Read-only checks from the server on 15 Dec 2026 (no password sent except the Wall's own normal pull):
- **SS018_1, SS263_2:** the router forwards the camera's web port (1400 / 1500) but refuses its video port (1454 / 1554).
  The camera answers `application/x-rtsp-tunnelled` on its web port (RTSP over HTTP).
- **Ranger 008:** COS has web port 1400, but the router refuses 1400 and 1454 and forwards the standard 80 / 554 / 443.
- **Ranger 007:** offline at the time (every port timed out).

## The change (edge function `cos-camera-wall`, `live.ts`)
- `pullClip(..., opts)` takes `{ tunnel }`: GET + POST on the camera's web port with one `x-sessioncookie`, requests
  base64-encoded on the POST side, replies and video on the GET side. Still DESCRIBE / SETUP / PLAY / TEARDOWN only.
- `takeOne` tries, in order: the video port as before; the camera's own web port through the tunnel; and 554, only on a
  unit with exactly one Wall camera in COS (so it can never be another camera's picture). The next way is tried only when
  the connection is refused, so an offline camera costs no extra time and no extra password tries.
- Nothing changes on any router or camera.

## Verified
Lab function `cos-wall-lab` (cron secret only, read-only) took a picture each from SS018_1 (tunnel, 720x576),
SS263_2 (tunnel, 1920x1080) and Ranger 008 (554, 720x576) on 15 Dec 2026.

## Roll back
Redeploy the `cos-camera-wall` loader pinned to 2d3580cda15f63f95cec4a3078cfbf86a9282968.
