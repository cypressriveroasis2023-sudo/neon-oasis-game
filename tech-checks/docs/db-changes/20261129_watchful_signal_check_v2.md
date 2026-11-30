# 2026-11-29 — Tech Check: Watchful signal setup r5 (Signal Jobs + Daily Signal Check) applied

**James's go** ("Apply", 19:01 CT, after PR #638 merged and the screens published). Applied ~19:10 CT.

- Source: `tech-checks/database-maintenance/watchful-signal-check-v2.sql`
  (SHA-256 `ac5fcc4b84d5570b41af3a509a649cbd3497952a9751c82ffb484a830ce302ef`), built from
  `tech-checks/watchful-setup/sql-v2/` by `tools/assemble-v2.mjs`.
- Applied as three migrations, in order, each the exact text of its source part:
  `watchful_signal_check_v2_40_signal_jobs` (`40_signal_jobs.sql`, SHA-256 `9e42a4ac…`),
  `watchful_signal_check_v2_50_daily_check` (`50_daily_check.sql`, `dea8d345…`),
  `watchful_signal_check_v2_60_app_calls` (`60_app_calls.sql`, `18990794…`).
- Before: the six v1 objects r5 replaces (`ws_submit_blockers`, `ws_camera_last_item_done`, `ws_file_ok`,
  `ws_status_text`, `public.ws_import_v1`, view `ws_walk_test_status`) matched the repo's v1 byte for byte, so the
  rollback restores them exactly. Live data then: 1 setup check (cancelled), no evidence, no placements.
- After: every `ws_*` function (141), every `app_private.ws_*` column and trigger, and the walk-test view match a
  test database built from v1 + `watchful-setup-models-20261128.sql` + v2 (fingerprints identical). Called as the
  Test IT account: the screens' calls answer; 11 ASSUMPTION / CONFIRM badges; settings 7 days / 24 h / 5 min / 07:00.
- Not touched: no `camera_inventory_audit` row or action value, no `camera_devices` write, no cron job, no edge
  function. Watchdog `ok` afterwards (39 of 45 fresh, no unknown audit actions).
- Not added (needs James's go): a 7:00 AM cron job for `public.ws_signal_scheduled_check_v1()` on a free minute;
  the import route `tech-checks/watchful-setup/edge/signal-imports.js` and its `COS_SIGNAL_IMPORT_TOKEN` secret.

**Rollback:** `tech-checks/database-maintenance/watchful-signal-check-v2-rollback.sql` (stops, changing nothing, if
a closed Pickup or an archived/unknown placement exists). The screens hide the Watchful button again until v2 is back,
so a rollback also needs PR #638 reverted to bring the v1 screens back.
