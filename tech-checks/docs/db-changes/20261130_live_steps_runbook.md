# Live steps for the 30 Nov wrong-numbers work

Nothing here is applied or deployed. Each step needs its own explicit go. Do not run a later step because an earlier one was approved.

The two SQL files are the ones merged in #648 (`adc4e26f`), corrected so a rollback restores the function that is live today and so a manual Watchful run cannot be mistaken for a read.

## 1. Tech Check `goqrnolcvqnirjmzaeyk` — apply the daily-check function

Apply only the APPLY section of `tech-checks/docs/db-changes/20261130_ws_signal_daily_unknown_cameras.sql`. Do not re-apply the whole v2 file. The 7 AM cron stays off. This step does not call `ws_signal_daily_check`.

- Before: `md5(prosrc)` of `app_private.ws_signal_daily_check` is `5b0fe2eeba562ef24b4f35f188b7ee8f`. APPLY raises, and rolls back, unless the live md5 is that or already `850f617d255f32b7bddbc3b473349806`.
- After: the DO block inside the same transaction raises unless the md5 is `850f617d255f32b7bddbc3b473349806`.

```sql
select md5(prosrc) from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'app_private' and p.proname = 'ws_signal_daily_check';
```

- Rollback: the commented previous function at the bottom of that file. It restores `5b0fe2eeba562ef24b4f35f188b7ee8f`. It does not drop camera rows.

### 1b. Separate go — one manual run (a write)

Do not run this with the apply. `ws_signal_daily_check` inserts a row in `ws_daily_check_runs` and clears signal acknowledgements (`update app_private.ws_signal_acks`). The 7 AM cron stays off.

```sql
select app_private.ws_signal_daily_check(now(), '<actor uuid>') as run_id;
```

Read back that returned id only. A count across every saved run is not this check.

```sql
select count(*) from app_private.ws_daily_check_cameras c
join app_private.ws_daily_check_units u on u.run_id = c.run_id and u.unit_key = c.unit_key
where c.run_id = '<run_id>'
  and u.bucket in ('A','D') and c.state in ('not_reaching','never_sent');
```

Expect 0.

## 2. Operations `tughscoxralhofrckvxy` — apply the battery function

Apply only the APPLY section of `tech-checks/docs/db-changes/20261130_cos_vrm_battery_health_gaps.sql`. It replaces `cos_vrm_private.battery_health_refresh` and does not call it.

The cron is not changed. It stays `17 18 * * *` (12:17 PM CT). The next time it fires, it runs the new function.

- Before: `md5(prosrc)` is `9fe3ccd9a20f505f6769970cc7229e3a` (the 28 Nov function). APPLY raises, and rolls back, unless the live md5 is that or already `15bbd99a11621551b849491b469a665e`.
- After, still inside the transaction: the DO block raises unless the md5 is `15bbd99a11621551b849491b469a665e`.

```sql
select md5(prosrc) from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'cos_vrm_private' and p.proname = 'battery_health_refresh';
```

The refresh is another go, and it should be at midday, not between about 7 PM and 6 AM Central:

```sql
select cos_vrm_private.battery_health_refresh();
select installation_id, night, energy_wh, soc_drop, capacity_wh
from cos_vrm_private.battery_health_nights order by night desc limit 20;
```

A night with a gap over 1 hour is absent. A clean night's `soc_drop` equals the sum of the per-interval drops. A night whose 19:00 is no longer in `power_history` is still there.

- Rollback: the commented 2026-11-28 function in that file. Its body is that function, including `-- completed nights only`, and `md5(prosrc)` is `9fe3ccd9a20f505f6769970cc7229e3a`. Do not unschedule the cron.

## 3. Camera status v29 — prepared only

Do not deploy. `cos-unit-camera-status` v29 waits until James picks the Offline limit: 24 h, 48 h, or 72 h. The patch is `.github/function-patches/cos-unit-camera-status/recon-offline-limit-v29.json`, dry-run only, from live v28 `e1fd4e2f`. The pin stays version 28. 48 h is the placeholder. If he picks another number, change `RECON_OFFLINE_FRESH_MS` and rebuild the patch before any deploy.

- Readback, only after a deploy he approves: the live version and archive sha, and one Offline report older than the chosen limit reading Unknown with `observedAt` equal to that report.
- Rollback, only after that deploy: `.github/function-patches/cos-unit-camera-status/rollback-to-v28-entry.json`.
