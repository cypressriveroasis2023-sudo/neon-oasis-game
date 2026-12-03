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
