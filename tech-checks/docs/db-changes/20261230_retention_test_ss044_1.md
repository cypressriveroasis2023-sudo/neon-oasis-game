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

## Rollout (James 11:54 AM CT: "yes lets go")

- **37 more cameras** (the field cameras under 14 days with a full card, less the 118 GB cards that need a tech and SS023.1):
  action `recipe`, one PUT each, cameras one after another: SmartEncodeMode 2, FrameRate no higher than 15, BitRate no
  higher than 2048 (4096 on the ~1 TB Helios 002 / 004 cards). 37 of 37 confirmed by read-back. Old pages in
  `rec_encode_changes` (`retention_apply` rows carry `before`).
- **SPOTTER 274 recorder** (camera_devices 263): action `recorder`, one sign-in try; each channel's main streams (normal and
  event) VBR, SmartEncodeMode 2, 15 fps, 2048. All 4 channels confirmed by a second read; a picture was saved at 11:59 AM
  after the change. Old pages: `retention_backup` rows, channel 1-4.
- **12 more recorders** (James 12:09 PM CT: "yes"): SPOTTER 028, 189, 196, 211, 220, 225, 260, 296, 302, 304, 306,
  SOLARSPOTTER 285. Old pages saved first (`retention_backup`), then action `recorder` on each, one sign-in try each:
  every channel answered Succeed; a second read (`cos-rec-encode-20261212` dry) is saved with each `retention_apply` row
  (`after`). 10 hold the full recipe. SPOTTER 028 (was VBR 6144, 30 fps) now VBR 2048, 15 fps, smart encoding stays off;
  SPOTTER 260 (was CBR 4096, 25 fps) now VBR 2048, 15 fps, smart encoding 1 (basic): their recorders kept their own
  smart-encoding value.
- Not reached: SPOTTER 261 and 268 (timed out, as on 13 Dec); SPOTTER 221's recorder sits at .24, not .19, so both
  functions refuse it.

Rollback for a camera: action `restore` with the `before` page. For a recorder: action `recorder` with
`restore: {"1": page, "2": page, ...}` from its `retention_backup` rows.
