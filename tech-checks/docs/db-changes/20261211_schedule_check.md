# Watchful vs camera schedule check (11 Dec 2026, James: "And A")

Option A: in the nightly SD check, read-only, in the 6:59 AM email and on the SD cards tab.
A **gap** is time Watchful is armed while the camera's intrusion plan is off (nobody on the site is seen).
An **extra** is the camera detecting outside Watchful's armed time (daytime events, no harm).

Applied live on Tech Check `goqrnolcvqnirjmzaeyk`:

- Migrations `cos_schedule_check_v1` and `cos_schedule_check_v1_span`
  (`tech-checks/database-maintenance/cos-schedule-check-v1.sql`):
  `app_private.sched_camera_plans`, `app_private.sched_watchful`, `public.cos_sched_plan_save_v1`,
  `public.cos_sched_watchful_save_v1`, `public.cos_sched_report_v1` (service_role only),
  helpers `app_private.sched_min_v1` / `sched_hm_v1` / `sched_span_v1`. Pieces under 10 min are ignored; a camera
  is a gap at 15 min or more a week. Site links come from `holiday_site_units` and `holiday_watchful_sites`.
  Seeded from the holiday baselines (camera plans 10 Dec, Watchful 11 Dec).
- `cos-sd-check` **v4**: each SD run also GETs `/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone` (read only, on the
  guard's allow list) and saves it; new action `watchful` signs in as the automation user (`WATCHFUL_BOT_*`, never
  James's login) and GETs every site's schedule (`wf()` refuses anything but GET on the admin API). First run 15:5x UTC:
  99 sites, 99 saved, 0 failed.
- **Cron job 45 `cos-sched-watchful` at `59 6 * * *`** (12:59 AM CT; minute 59 hour 6 was free).

First report: 11 gaps (Mesa Village Helios 002 Cam 002 73 h a week; SS024_2 Saturday 11 h; Enchanted Rock
Titan SS038 / SS022 cameras 12:45-1 AM and 4-4:30 AM; Bristol Ranger 016 weekdays 6-6:30 AM; Knights Estates 047_2
Saturday 4-4:30 PM), 126 extra, 118 match, 37 not linked. Not yet read: NVR channel plans, unlinked sites.

Rollback: `select cron.unschedule('cos-sched-watchful');` then
`drop function public.cos_sched_report_v1(), public.cos_sched_plan_save_v1(jsonb), public.cos_sched_watchful_save_v1(jsonb),
app_private.sched_span_v1(int,int), app_private.sched_hm_v1(int), app_private.sched_min_v1(text,boolean);`
`drop table app_private.sched_camera_plans, app_private.sched_watchful;` and redeploy `cos-sd-check` v3.
