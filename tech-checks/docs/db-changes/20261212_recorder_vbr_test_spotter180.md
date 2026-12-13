# Recorder stream setting test: SPOTTER 180 to VBR (12 Dec 2026)

James: "Get into these units and fix them ... 1tb should be a lot more", then "Yes" to option A (test one unit, then the
other 26 if it holds).

Cause (measured, see `tech-checks/docs/equipment-reference.md`): short-retention Spotter recorders record each camera's
main stream at 1080p, **CBR 4096 kbps**, 24/7 (≈173 GB/day for 4 cameras → a 932 GB drive lasts ~5½ days). Units that
keep 14+ days use VBR.

Change (20:47 UTC, recorder SPOTTER 180, camera_device_id 386, channels 1-4): `PUT /LAPI/V1.0/Channels/{n}/Media/Video/
Streams/DetailInfos` with the same settings except the main streams: normal stream `BitRateType` 1 (VBR) / `BitRate`
2048, event stream VBR / 4096. Resolution, frame rate, codec and sub stream unchanged. Read back: all 4 channels VBR 2048.

Tools: Tech Check `cos-rec-encode-20261212` (only that page GET/PUT plus sign-in, one try with the recorder's known
password; actions dry / apply / restore) and `cos-rec-probe-20261212` (read only; v2 adds the oldest recording on the
drive). Sources in `tech-checks/docs/rec-encode-20261212/` and `tech-checks/docs/rec-probe-20261212/`.

Records: `app_private.rec_encode_changes` (exact before / sent / after per channel), `app_private.rec_retention_watch`
(oldest recording: 180 = 2026-12-07 12:29 CT, control 179 = 2026-12-06 06:31 CT). Check scheduled 13 Dec 3 PM CT.

Rollback: call `cos-rec-encode-20261212` with `{"id":386,"action":"restore","restore":{"1":<before>,...}}` using the
`before` rows of `app_private.rec_encode_changes` where `camera_device_id = 386 and action = 'backup'`.

## 13 Dec check (21:00 UTC, ~24 h after the change)

- Oldest recording still on the drive (read only, `cos-rec-probe-20261212`, rows 3-4 in `app_private.rec_retention_watch`):
  SPOTTER 180 (VBR) 12-07 18:29 → 12-07 23:57 UTC, moved about 5.5 h. SPOTTER 179 (control, CBR) 12-06 12:31 → 12-07 12:38, moved about 24 h.
- SPOTTER 180 recorded the whole of 12 Dec (86400 s, `sd_check_results`); all 4 channels still read VBR 2048 (dry run).
- **The test holds.** Nothing else changed: the rollout to the other CBR recorders waits for James's go.
