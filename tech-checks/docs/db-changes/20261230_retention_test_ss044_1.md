# Two-week footage test on Solar Spotter 044 Cam 1 (30 Dec 2026)

James 11:22 AM CT: "I definitely need at least 2 weeks of footage for all these cameras and NVR units"; 11:31 AM: "Yes but do
the lowering to 1 and see what the quality looks like" (and Uniview's advice, Robert 17 Nov / 23 Dec, Freya 24 Dec: turn on
Smart Encoding Advanced Mode); 11:43 AM "Yes please proceed" (15 fps).

One camera only: SS044_1 (camera_devices 250, ALI-PB40-UAIS-D, 2688x1520, H.264, 238 GB card, held 5.4 days).
Changed through the one-off function `cos-retention-test-20261230` (cron secret only; loader pinned to branch
`retention-test`), main stream (ID 0) of `/LAPI/V1.0/Channel/0/Media/Video/Streams/DetailInfos` only, one field at a time,
read back after each:

| Step | Setting | Live 10 s sample |
| --- | --- | --- |
| before | SmartEncodeMode 0, 30 fps, VBR cap 6144 | 5.05 Mbps |
| 1 | SmartEncodeMode 2 (Advanced) | 4.49 Mbps |
| 2 | FrameRate 15 | 4.10 Mbps |
| 3 | BitRate 2048 | 2.11 Mbps (about 23 GB a day at most) |

Picture compared on full-quality frames (saved in Google Drive, COS Footage / Retention test SS044_1): vehicles and fence the
same; fine gravel texture slightly softer. Records: `app_private.rec_encode_changes` rows `retention_backup` (the page before
any change) and three `retention_apply`.

Rollback: POST the function `{"action":"restore","id":250,"host":"38.246.195.99","port":1400,"restore": <before of the
retention_backup row>}`.
