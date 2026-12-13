# 12 Dec 2026: days of video kept in the SD report; SD-camera bitrate cap (James: "manage it and fix it")

## Days of video kept (live)
- Tech Check migration `cos_sd_days_held`: `app_private.sd_check_results` gains `days_held numeric(5,1)` and
  `oldest_at timestamptz`; `public.cos_sd_save_v1` stores them (a row that is re-read but unreached keeps the last value);
  `public.cos_sd_report_v1` (anchored edit on md5 `aa742bf9…`) adds `daysHeld` / `oldestAt` per camera and the
  under-a-week line reads "keeps N days of video". A later replace of that function must keep both.
- `cos-sd-check` **v11** (repo = deployed): `held()` finds the oldest recording (halving over 1..60 days back at the
  check hour, then the earliest on that day; ~7 record searches, read only); camera and recorder lines say
  "keeps N days of video"; the morning email has a DAYS OF VIDEO KEPT section (counts by band, list under 7 days).
- Board SD tab: each camera shows "Keeps N days of video" (amber under 7). `sdCards.ts` `daysHeld`.
- Rollback: redeploy `cos-sd-check` v10 from git history; `alter table app_private.sd_check_results drop column days_held,
  drop column oldest_at;` and restore the two functions from the previous migration text.

## Bitrate cap on short SD cameras
Measured (`cos-cam-probe-20261212`): every short camera was VBR with a high cap (4096-8192); cameras at a 2048 cap keep
10-31 days on the same 256 GB card. Tool `cos-cam-encode-20261212` (only `/LAPI/V1.0/Channel/0/Media/Video/Streams/DetailInfos`
GET/PUT + sign-in; main stream `BitRate` capped at 2048, everything else unchanged; refuses recorders).
- **Applied:** Ranger 003 (id 270) 8192 → 2048, read back 2048, still recording (segment ended 12 s before the check).
- **Applied 12 Dec ~6:05 PM CT** (James: "Yes to both"): Ranger 001, 004, 005, 012, 016, 017, SolarSpotter 053 cams 1-4,
  SolarSpotter 254 cams 2-3. All answered Succeed, read back 2048 with every other field unchanged, and were recording
  within a minute of the check.
- Old settings: `app_private.rec_encode_changes` rows with `channel = 0` and `action = 'backup'`.
- Rollback for one camera: call the tool with `action:'restore'` and `restore` = that camera's backup `before` row.
