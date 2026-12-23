# Signed IT receipt puts the unit on the Service truck · December 15, 2026

Before this change, signing for a truck-replenishment handoff from IT moved nothing. A Sniper, Ranger, Spotter or Solar Spotter needed a separate "Put … on my truck" tap, and any other unit (such as a Helios) had no place on the truck at all, so Service could not return it unused.

SQL: `tech-checks/database-maintenance/techcheck-accept-to-truck-v1.sql` (safe to run twice).

- **Trigger** `techcheck_transfer_accept_to_truck_v1` runs after a `truck_replenishment` transfer turns to `accepted`. A `discrepancy` receipt and every other purpose move nothing. Each unit is handled in its own block; a failure raises a warning and never blocks the receipt.
  - Truck families fill the tech's empty slot, otherwise become an extra (`came_from = 'it_handoff'`, `came_ref` = transfer id), with one truck history row. A unit already placed is left alone.
  - `unit_registry` becomes `assigned_to_tech` held by the receiving tech only when the unit has at most one row and it is absent or `shop_inventory`, with no identity clash.
- **`app_private.truck_held_v1(tech)`** lists accepted units outside the four truck families that this tech still holds (accepted on or after 2026-11-25, still covered by that handoff, and not moved since unless still held by the tech).
- **Anchored edits** (definitions saved first in `app_private.truck_accept_backup_v1`): `truck_my_v1` returns `held`; `techcheck_ticketfree_context_v1` adds held units to `truck` with status `held`.
- Screens: My truck shows them under "Also with you". Return unused equipment lists them; a swap never offers them as installed.

Checked in a rolled-back transaction on the live project (Helios 012, Sniper 105 and Ranger 006 to Test Service): slot filled, extra recorded, registry holder set, Helios listed as held, re-update made no duplicates. Afterwards the trigger, function and backup table were absent and `truck_my_v1` was unchanged.

Definitions before the change: `truck_my_v1` md5 `26f1476b65bb2cc542ccbff94a7a7288`, `techcheck_ticketfree_context_v1` md5 `327926b535525c1feec1250bd29b1b78`.

Known limits: a held unit cannot be recorded as the installed unit in a swap (the server swap needs truck stock). Installation-purpose handoffs are unchanged.

Rollback:

```sql
drop trigger if exists techcheck_transfer_accept_to_truck_v1 on app_private.techcheck_transfers;
do $$ declare r record; begin
  for r in select definition from app_private.truck_accept_backup_v1 loop execute r.definition; end loop;
end $$;
drop function if exists app_private.techcheck_transfer_accept_to_truck_v1();
drop function if exists app_private.truck_held_v1(uuid);
```

Rows already placed by the trigger stay as normal truck slots, extras and registry holders; remove them through My truck if needed.
