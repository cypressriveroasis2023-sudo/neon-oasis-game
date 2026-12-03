# Tech Check handoff self-test (2026-12-03, ~23:45 UTC)

James: "This needs to be working all the time" … "proceed with your recommendations".

Applied on Tech Check as migrations `techcheck_handoff_selftest_v1` and `techcheck_handoff_selftest_v1_order`,
with the text of `tech-checks/database-maintenance/techcheck-handoff-selftest-v1.sql`.

- `app_private.techcheck_selftest_run_v1()` runs the IT -> Service -> IT handoff as Test IT / Test Service on a free shop
  Spotter (41 steps: refusals, check-out, receipt, truck, return, check-in, Problem + cancel, "Check in this handoff",
  tech to tech with another Service tech, install checks) inside a block that always rolls back, then keeps only the result
  in `app_private.techcheck_selftest_log`. Postgres only (it switches the request role).
- First run: 41 of 41 passed on Spotter 006. Before and after: transfers 2, returns 3, truck moves 1, notifications and
  storage objects unchanged.
- **Not scheduled.** No cron job, no screen yet. Waiting on James's go for the nightly run and the Manager-tab line.
- No `camera_inventory_audit` row, no `equipment_master` write that survives (the run's writes are all rolled back).

## Rollback
```sql
drop function app_private.techcheck_selftest_run_v1(), app_private.techcheck_selftest_body_v1(),
  app_private.techcheck_selftest_step_v1(text,uuid,text,text), app_private.techcheck_selftest_photo_v1(text,uuid,uuid),
  app_private.techcheck_selftest_as_v1(uuid,text);
drop table app_private.techcheck_selftest_log;
```

## Scheduled (2026-12-03 ~23:59 UTC, James: "merge 708 and schedule it")

Migrations `techcheck_handoff_selftest_schedule_v1` and `techcheck_handoff_selftest_newest_by_id`, text in
`tech-checks/database-maintenance/techcheck-handoff-selftest-schedule-v1.sql`:

- **Cron job 25** `techcheck-handoff-selftest` at `29 8 * * *` (2:29 AM Central; minute 29 was free).
- `public.techcheck_selftest_alerts_v1()` / `_safe_v1()` (service_role), state `app_private.techcheck_selftest_alert_watch`:
  one "Tech Check handoff self-test failed" alert per failed run (first failed step in the text), one "passes again" when it
  recovers, to Owner + IT (in-app `camera_health` / `camera_recovered`; pushed by job 16).
- `cos_router_down_alerts_v1` (anchored on md5 `bc72d684…`, now `89e91869…`, both return lines): appends
  `techcheck_selftest_alerts_safe_v1()` after `ws_morning_alerts_safe_v1()`. A later replace must keep that call.
- `public.techcheck_selftest_latest_v1()` (Owner / IT, read only) feeds the Manager tab's Handoff check line.
- Checked: job 25 active; alert call present twice; failure and recovery alerts tested in a rolled-back block; watchdog `ok`.

Rollback: at the end of the schedule SQL file.
