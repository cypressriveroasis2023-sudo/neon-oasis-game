# 2026-12-11 — Nightly SD check reads recorders; 30-day clip cleanup

James, 11 Dec 2026 ~11:12 PM CT: "Do it all?" (build the recorder SD check, 30-day cleanup option A, merge #751), then "Yes".

## What changed (Tech Check `goqrnolcvqnirjmzaeyk`, all live)

- **Migration `cos_sd_recorders_v2`**
  - New `public.cos_sd_targets_v2(day, limit)` (service_role): v1's list plus recorders (`localIp` .19, model `ALI-NR%` / `ALI-HR%`) and a `kind` column (`camera` | `recorder`). A recorder that refused the sign-in is **not retried that day** (its account must never lock).
  - `public.cos_sd_targets_v1` keeps its shape and now selects from v2 (the report's `notChecked` count includes recorders). No function was dropped.
- **Migration `cos_sd_report_recorders`**: `public.cos_sd_report_v1` adds `rec` (from `localIp` .19), recorder `why` / `todo` lines before the camera ones, `counts.recorders`, and `recorder: true` on each recorder row. Every camera line is unchanged (the 11 Dec "card is in" step and the 80/81/1400-1900 port line are kept).
- **Migration `cos_drop_clips_expire`**: `public.cos_drop_clips_expire_v1(days)` (service_role). It returns `incident-review/drops/` files older than max(days, 30) and deletes their `incident_review_clips` rows. Camera Desk clips (`desk/`) and every other folder are never touched.
- **`cos-sd-check` v8** (repo source = deployed):
  - Recorders: one sign-in try with the password from `camera_login_hints` (index only).
  - Reads are GET only: `Storage/Containers/DetailInfos` (`LocalHDDList`), `Channels/System/DeviceInfos`, and per channel `Channels/{n}/Media/Video/Streams/0/Records`.
  - One result row per recorder; the worst channel decides (`judgeRecorder` in `rules.ts`, tests in `rules_test.mjs`).
  - Recorders give no session key, so `login()` no longer requires one, and `get()` leaves `randomKey` off when there is none.
  - A channel the recorder cannot list counts as nothing recorded, not the recorder being offline.
  - The `email` action (6:59 AM) first removes expired drop clips through Storage. This is best effort: it never blocks the email, and a file that isn't removed is returned again the next day.
- No new cron job. The runs (`26,31,56,59 7-10`) now cover about 363 cameras plus 115 recorders; one run of 40 recorders took 56 s.
- Board: on the SD tab a recorder row shows "N GB recorder drive" (no free space; the drive runs full and overwrites). Files: `sdCards.ts` (`recorder`), `boardApp.ts`. `operations/dist` rebuilt.

## Found while testing (Dec 10, 40 recorders, 37 reached)

- 10 recorders were green.
- About 20 were flagged "nothing from a week ago". This is real: SPOTTER 233's 932 GB drive is full and its oldest video is about 4 days old, so these recorders keep roughly 4–6 days.
- A few showed short days: SPOTTER 224 (8.6 h), SPOTTER 260 (2.6–7.7 h per camera), SPOTTER 273 (14 h) and SOLARSPOTTER 285 (17 h).
- A recorder's record search has no list cap: a full day returned 464 records covering 24 h.
- SPOTTER 179 recorder: a first probe that wrongly required a session key caused 4 refused sign-ins on 11 Dec around 11:10 PM CT. The saved password (alternate 1) is fine.
- A one-off probe function `cos-sd-recorder-probe-20261211` is now a 410 stub; it can be deleted from the dashboard.

## Rollback

```sql
create or replace function public.cos_sd_targets_v1(p_day date, p_limit integer default 40) ... -- the 11 Dec text (cameras .14-.17 only), from git history of 20261211_numbers_match.md
drop function public.cos_sd_targets_v2(date, integer);
drop function public.cos_drop_clips_expire_v1(integer);
-- cos_sd_report_v1: re-apply the text from 20261211_sd_todo_card_seen.md
```

Then redeploy `cos-sd-check` v5 (git history of `tech-checks/supabase/functions/cos-sd-check/`, before this change).
