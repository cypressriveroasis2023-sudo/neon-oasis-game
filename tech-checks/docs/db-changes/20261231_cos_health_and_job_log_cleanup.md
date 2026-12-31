# 2026-12-31 — COS Health read, nightly job-log clean-up, nine idle test tools retired

Project: Tech Check `goqrnolcvqnirjmzaeyk`
On James's go-ahead ("Yes" to the cleanup, 31 Dec 2026, 6:11 AM CT). No existing job, schedule or command was changed.

## 1. `public.cos_job_health_v1()` (applied)

SQL: `tech-checks/database-maintenance/cos-job-health-v1.sql`

Read only. Returns one JSON answer for the COS Health screen (More > COS Health): every row of `cron.job` with its
last start, last status, runs and failed starts in 24 hours (from the newest 48 hours of `cron.job_run_details`, read
through the `runid` primary key), plus the error answers in `net._http_response` (about 6 hours), grouped by what
they said. Security definer, empty `search_path`, execute for `service_role` only. The `cos-health` function checks
the caller's sign-in (active Owner or IT) before calling it.

## 2. Cron job 76 `cos-job-log-cleanup-7d` (added), and a one-time purge

`cron.job_run_details` had never been cleaned: 654,147 runs back to 22 Sep 2026, 543 MB, a third of the database.
A plain 24-hour count against it timed out.

- One-time purge, in three batches by `runid`: 395,301 rows older than 7 days deleted (258,889 kept).
- New job, `27 9 * * *` (3:27 AM Central): `delete from cron.job_run_details where runid < (select min(runid) from
  cron.job_run_details where start_time >= now() - interval '7 days')`.
- **Slot:** there is no free minute left on Tech Check. Every minute of every hour already has a job (four jobs run
  every minute, three run every few seconds). This one shares minute 27 with `camera-field-address-geocode`. It is a
  local delete that makes no outside call and touches no camera, so it cannot collide with one.
- The table file is not smaller yet: the freed space is reused by new rows. A one-time `vacuum full` would hand the
  space back but locks the log while it runs, so it is left for after the New Year's holiday run.
- Nothing in the database reads this log (checked `pg_proc`), so the shorter history breaks nothing. COS Health
  needs 48 hours of it.

## 3. Four SS058 pilot functions retired (410 stubs)

`holiday-058-shop-pilot`, `holiday-058-shop-pilot-audio39`, `holiday-058-shop-pilot-r2`, `holiday-058-cam3-repair`.
Last used 22 Dec 2026; no call in the 7 days of function logs (which include the Christmas apply and restore), no
active cron job, no app code. An exact copy of each (5 files apiece) was saved before retiring and handed to James.
They now answer 410 and require a sign-in. The six `cos-058-*` cron jobs that pointed at them were already off and
are left as they were.

## 4. Five more idle one-off functions retired (410 stubs, no copies)

On James's "A" (31 Dec 2026, 7:40 AM CT): switch them off without keeping copies.

`cos-cam-motion-on-20261213`, `cos-helios-motion-rollout-20261213`, `holiday-schedule-lab-test`,
`cos-waltrip-camv008-outage`, `camera-inventory-seed`.

Each could change something if called with the scheduler secret (a camera's motion setting, a lab camera's schedule,
one customer email, and for `camera-inventory-seed` the whole device list as it stood in September). None had a call
in the 7 days of function logs, an active cron job or a line of app code. Each now answers 410 and requires a
sign-in. What they did is covered by tools in the app: the unit card's Camera settings (with its own log and Undo),
the Holiday calendar's practice run, and Email the customer. Their source was not saved and is not in this repo, so
they cannot be put back as they were.

## 5. COS Health page

Screen and function source are in this repo (`CosHealthDesk.tsx`, `cosHealth.ts`, `supabase/functions/cos-health/`).
`cos-health` v1 is deployed from that folder (repo = deployed, verify_jwt off, checks the caller's own sign-in:
active Owner or IT, read only). Rollback of the page is a revert of the merge of PR #1135; the function and the SQL
read can stay, or go with the lines below.

## 6. COS Health read made fast (same day, 11:15 AM CT)

James opened the page and it said unavailable. The first `cos_job_health_v1()` joined the newest run id in as a row,
so the planner scanned the whole 540 MB job log: 10 seconds, over the 8-second limit the API gives a call (the
function answered 503). It was only timed as the database owner, which has no limit. The newest run id is now a plain
sub-select, so the read walks the `runid` index: 0.35 s as `service_role` under the 8-second limit, same answer
(74 jobs). Migration `cos_job_health_v1_fast`; the SQL file above carries the new text. No screen or function change.

## Rollback

```sql
select cron.unschedule('cos-job-log-cleanup-7d');
drop function if exists public.cos_job_health_v1();
```

The purged log rows cannot be put back (they were run history only). The four pilot functions can be redeployed
from the saved copies. The five in section 4 cannot.
