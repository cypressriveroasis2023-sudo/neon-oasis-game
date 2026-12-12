# cos-cam-encode-20261212 (Tech Check, v1, deployed 12 Dec 2026)

Changes one SD camera's main-stream bitrate cap to 2048 kbps (VBR kept; resolution, frame rate, codec, sub streams
unchanged). Only `GET`/`PUT /LAPI/V1.0/Channel/0/Media/Video/Streams/DetailInfos`, `GET` record search (to prove the
login may read) and the sign-in `PUT`, on the camera's web port (80 / 1400-1700). Refuses recorders. Cron secret only.

Body: `{id, host, port, action: 'dry' | 'apply' | 'restore', restore?}`. The caller saves `before` from a dry run into
`app_private.rec_encode_changes` (channel 0, action 'backup') before any apply.

The deployed `camera.ts` is this folder's copy without the unused `guarded()` helper. Retire: redeploy as a 410 stub.
