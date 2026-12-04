# 2026-12-03 — mHelp hold release (Sniper 318) and 17 VCC-removed camera records

James's go in chat, 09:17 CT ("go and go").

## 1. Tech Check: 17 camera records VCC no longer lists → `deactivated`

James removed these from VCC (last seen 2 Dec 23:03–23:18 UTC). All 17 were listed as `gone`,
`canApply: true` in `app_private.cos_vcc_moves_compute()`. Applied directly (not through
`cos_vcc_move_apply_v1`, which needs a signed-in Owner), so there are no `cos_vcc_move_log` rows.

`camera_devices.id`: 468, 195, 463, 453, 458, 464, 269, 449, 304, 305, 459, 371, 306, 462, 442, 467, 443
(SPOTTER 181/195/227/244/287, SNIPER 240, Sniper Alibi 243/244/246, 1400/1500/1600/1700 test, AI BOX,
Boob Camera 1, RandomFB21, PS40_4). All `root`, all `monitoring_enabled=false`.

Added 09:23 CT: id 461 `Sniper Alibi 245` (James: removed from VCC, "not a unit we have"; VCC last listed it 15:18 UTC). Same backup table, 18 rows in all.

```sql
create table app_private.camera_devices_vcc_removed_backup_20261203 as select d.* from public.camera_devices d where d.id in (...17 ids...) and d.activation_state='active' ...;
update public.camera_devices set activation_state='deactivated', updated_at=now() where id in (select id from app_private.camera_devices_vcc_removed_backup_20261203);
```

No audit row, no new action value; watchdog `ok` after.

Rollback:
```sql
update public.camera_devices d set activation_state=b.activation_state, updated_at=now()
from app_private.camera_devices_vcc_removed_backup_20261203 b where d.id=b.id;
```

## 2. Operations: Owner or IT hold releases for `api_equipment_label_changed`

James, 3 Dec 3:36 PM CT: IT users are allowed to release these holds on the COS Fix list, in addition to the Owner. The live `cos-fix-list` v1 already lets an IT sign-in do that. The database still requires an approved IT account before a release is written.

Why: `cos-mhelp-inventory-sync` carries `holdReason` forward from the baseline (`old?.holdReason`), so a
label-changed hold never clears, even after the name goes back
(`docs/mhelp-rename-hold-handoff-20261128.md`). The camera endpoint source holds any record with a
`holdReason`, so Sniper 318 (A# 1832148) has not been checked since.

Change (no edge function deploy):
- New `cos_mhelp_placement_private.hold_releases` (append-only list: product_id, exact unit_number,
  hold_reason = `api_equipment_label_changed` only, approved_by, approved_at, note). No grants.
- New `cos_mhelp_placement_private.apply_hold_releases(jsonb)` (stable, security definer, search_path '').
  Clears `holdReason` on a record only when the hold is `api_equipment_label_changed`, the record has
  **no binding**, and a release row matches its Product ID **and exact current name**.
- `public.cos_mhelp_inventory_baseline()` anchored edit: `upload_snapshot()` →
  `apply_hold_releases(upload_snapshot())`. md5 `7484d653…` → `c9cecca3…`. Same attributes and grants.
- Release row: 1832148 / `Sniper 318` / James Martin.

Effect: the next sync reads the released record without the hold, keeps the name (`exactPrior`), and
commits it with `holdReason: null`. A later rename in mHelp makes `exactPrior` false and the sync sets a
new hold; the release no longer matches the new name. Bindings are untouched; nothing is linked.

A later replace of `cos_mhelp_inventory_baseline` must keep the `apply_hold_releases(...)` wrapper.

To release another unit (an Owner or IT decision):
```sql
insert into cos_mhelp_placement_private.hold_releases(product_id,unit_number,hold_reason,approved_by,note)
values ('<A#>','<exact mHelp name>','api_equipment_label_changed','<who>','<why>');
```

Rollback:
```sql
-- restore the original text (repo: tech-checks/operations/db/mhelp-publisher-freshness.sql) by replacing
-- 'cos_mhelp_placement_private.apply_hold_releases(cos_mhelp_placement_private.upload_snapshot())'
-- with 'cos_mhelp_placement_private.upload_snapshot()' in public.cos_mhelp_inventory_baseline, then:
drop function cos_mhelp_placement_private.apply_hold_releases(jsonb);
drop table cos_mhelp_placement_private.hold_releases;
```
(A record already committed without the hold stays without it; to re-hold, rename it in mHelp.)
