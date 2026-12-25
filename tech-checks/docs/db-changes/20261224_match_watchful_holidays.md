# Match Watchful works again, and leaves holiday cameras alone; Holiday schedule on the unit card (24 Dec 2026)

James, 24 Dec 2026, 12:14 PM CT: "This is not working for some reason. i need the back end to work to match schedules.
also, if the camera im looking at is in the middle of a holiday scheudle then there should be an area on the camera card
when opened to see it."

## What was wrong

`cos-match-watchful` found a unit's Watchful site in `public.holiday_site_units` and required exactly one row for the
unit (`.limit(2)`, `links.length !== 1`). The Holiday calendar copies the last site list for each new holiday, and the two
Martin Luther King Jr. Day holidays (`martin_luther_king_jr_day_2027`, prepared 20 Dec 23:19 UTC; `..._2027_2`, 24 Dec
05:33 UTC; both cancelled) copied all of them. From 20 Dec every unit had 2 or 3 rows, and every Verify now and Match
press answered 409 "COS could not verify one confirmed Watchful site for this unit". Last good press: SOLARSPOTTER 007,
18 Dec. James's presses of 24 Dec 11:19-11:21 AM CT were those 409s.

Also found: at 12:07 PM CT on 24 Dec 13 units (41 camera plans, 8 recorder channels) were already on the Christmas
24-hour plan (sites with their own earlier start). A Match press on one would have written the regular week over it,
because `Channels/0/Smart/IntrusionDetection/WeekPlan` and the writer's `Channel/0/Plan/WeekPlan/IntrosionZone` are
the same schedule.

## What changed (function and screen only)

- `cos-match-watchful/holiday.ts` (new, pure; `holiday_test.mjs`):
  - `pickLink`: the link comes from every holiday list whose calendar row is not `cancelled`, rows not `Removed`, one
    confirmed binding per (list, site). The newest such list (by `holiday_calendar.created_at`; a list with no calendar
    row counts as oldest) decides; a list that puts the unit on two sites is refused and names them.
  - `unitHoliday`: the unit's holiday state from `holiday_calendar`, `holiday_schedule_choices`, `holiday_site_windows`,
    `holiday_schedule_baselines` (plan rows only: the camera plan path and recorder `Channels/N/.../WeekPlan`; the
    10 Dec intrusion-rule rows are not plans), `holiday_schedule_events`, `holiday_watchful_schedules`,
    `holiday_watchful_events`, `camera_devices`. Windows follow the writer: own times first, then the standard ones
    (Christmas Dec 24 6 PM to Dec 26 7 AM, New Year Dec 31 6 PM to Jan 2 7 AM; calendar holidays one window). A plan
    row is on when `applied_at` is after `restored_at`. States: on, starting, due, ending, late, soon, between, back,
    hand (Sniper / CAM V / Recon).
  - `holdFor`: a camera on its 24-hour plan, or any camera of a unit whose window is running (from 30 minutes before the
    start to 45 minutes after the end), is left alone.
- `cos-match-watchful/index.ts`: new read-only action `holiday {unit}` (Owner / IT); preview, apply and undo answer the
  held cameras with result `holiday` without signing in to them, and when every camera is held nothing is saved
  (no run row) and Watchful is not read. A holiday state that cannot be read stops apply and undo (503, Start over).
- Board: `src/cosBoard/boardHoliday.ts` (new board file, in the `cos-board-source` list), `holidayArea(v)` in
  `boardApp.ts` right after What's going on (open, above the card's tools), hook `holiday` in `CosBoardLanding.tsx`,
  client `src/unitHoliday.ts`, icon `holiday` in `boardBold.ts`. The Match box says when it is leaving the cameras alone.

No table, SQL function, cron job, secret, audit action or camera setting changed. The cancelled MLK lists are left as
they are.

## Release

`cos-match-watchful` is deployed as a loader pinned to the merge commit (all five files: index.ts, match.ts,
watchful.ts, camera.ts, holiday.ts). Rollback: the v12 loader pinned to `fca1cc960e22b126292e917b7e2bffbd4f1f393a`
(then Match is stopped again by the copied lists).

## Live

24 Dec 2026 ~19:17 UTC, on James's "yes" (1:13 PM CT): #1009 merged at `af0e86b6a2312e905d088322c982d4595d52ba1c`; `cos-match-watchful` v13 (Supabase version 22) is a loader pinned to that commit, verify_jwt off as before. Checked: no press running at deploy; a call with no sign-in answers 401 (so the five files load). Not yet seen: a real signed-in press.
