# Tech Check: a checked-in unit comes off the truck; a given unit follows the tech · December 23, 2026

James, 2:50 AM CT: "Tech check needs to be fixed." The nightly handoff self-test (cron job 25) has
failed every night since 16 Dec with `Equipment unavailable: Existing equipment custody or maintenance.`
and alerted Owner + IT each night.

**Status: LIVE on Tech Check 23 Dec 09:02 UTC (James 3:01 AM CT: "A").** Migration
`techcheck_checkin_off_truck_v1` (version `20261223090223`), the text of the SQL file below. Auto mode
blocked the first try; applied after James's yes. Checked right after: src md5s `fcd5246d…` (check-in),
`3e6d24b6…` (truck-move holder), `ff2ca2a9…` (self-test); trigger present; no anon / authenticated
execute; backup row saved. `app_private.techcheck_selftest_run_v1()` run by hand: **45 of 45 on
Spotter 006** (log id 33; ids 30-32 were used by the rolled-back trial). Handoffs 5, returns 4, truck
moves 1, live extras 0 before and after. Job 16 sends Owner + IT "handoff self-test passes again" at its
next run (:11 / :41). Cron job 25 unchanged.

SQL: `tech-checks/database-maintenance/techcheck-checkin-off-truck-v1.sql` (safe to run twice).
Migration name to use: `techcheck_checkin_off_truck_v1`.

## Cause

`techcheck-accept-to-truck-v1.sql` (15 Dec) made a signed receipt put the unit on the Service truck and
record the tech as holder in `unit_registry`. Two later steps did not undo or move that:

1. **IT "Check in this handoff"** (transfer kind `return` → `returned_review`): the hold was released, but
   the unit stayed on the tech's truck (extra or slot) and stayed `assigned_to_tech`. The Check Out list
   then refused it for ever. This is what the self-test hit.
2. **Tech to tech** (`truck_take_v1`): the truck place moved, the registry holder did not, so the second
   tech's Return to IT was refused: "This unit is assigned to a different technician."

No real unit was caught: on 23 Dec there are 5 handoffs, none `returned_review` / `returned_repair`, no
tech-to-tech move since 25 Nov, no live truck extra.

## Change

- `app_private.techcheck_transfer_checkin_release_v1()` (trigger function, replaced; src md5
  `cbbb0e22…` → `fcd5246d…`): on `accepted` → `returned_review` / `returned_repair`, each unit in the
  handoff comes off the receiving tech's truck (extra `removed_why = 'returned_to_it'`, or slot emptied as
  `truck_take_v1` does), one `service_truck_unit_history` row. On `returned_review` the registry row goes
  back to `shop_inventory` with no holder, only when it still says `assigned_to_tech` held by that tech.
  Per-unit block; a failure is a warning and never blocks the signed check-in.
- New `app_private.techcheck_truck_move_holder_v1()` + trigger `techcheck_truck_move_holder_v1`
  (AFTER UPDATE OF state on `app_private.truck_moves`; src md5 `3e6d24b6…`): a signed move changes the
  registry holder from the giving tech to the taking tech. Never blocks the signature.
- `app_private.techcheck_selftest_body_v1()` (anchored edit; src md5 `379456209e…` → `ff2ca2a9…`): 45
  steps (was 41). New: checked-in unit is off the truck, is back in Shop stock, is handed out again
  (a named step now, was a silent call), and the other tech can bring a given unit back to IT.
- Old check-in function text saved in `app_private.truck_accept_backup_v1` under
  `techcheck_transfer_checkin_release_v1 (before 20261223)`.
- No cron change, no audit row, no `equipment_master` write, no screen change.

## Trial (23 Dec ~09:30 UTC, one transaction, rolled back; live md5s unchanged after)

| Run | Passed | Failed |
| --- | --- | --- |
| Both changes | 45 | 0 (Spotter 006) |
| Without the truck-move trigger | 44 | "other tech can bring it back to IT": This unit is assigned to a different technician. |
| Without either | 0 | the hand-out after a check-in is refused and the run stops |

## Known limits (not changed here)

- A **Needs repair** check-in (`returned_repair`) keeps its hold, and nothing in COS ever releases it:
  no screen or function moves a handoff out of `returned_repair`. The truck place is cleared; the
  registry row is left (the registry guard refuses a change while the hold stands).
- Two handoffs from 8 Dec are still waiting on a tech who has left (Solar Spotter 009, Sniper 329), so
  both units stay held. PR #767 shows equipment logged to a tech who has left.

## Rollback

```sql
drop trigger if exists techcheck_truck_move_holder_v1 on app_private.truck_moves;
drop function if exists app_private.techcheck_truck_move_holder_v1();
do $$ declare r record; begin
  for r in select definition from app_private.truck_accept_backup_v1
            where fn = 'techcheck_transfer_checkin_release_v1 (before 20261223)' loop execute r.definition; end loop;
end $$;
-- self-test: re-apply app_private.techcheck_selftest_body_v1() from the commit before this file.
```
