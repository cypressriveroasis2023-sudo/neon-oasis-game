# Owner accepts an mHelp rename (prepared 29 Nov 2026, **not applied, not deployed**)

Operations `tughscoxralhofrckvxy`. Each step needs James's go.

## Why

`cos-mhelp-inventory-sync` keeps `holdReason: api_equipment_label_changed` for good once a Product is renamed
in mHelp, even when the new name is right. A held Sniper / CAM V is left out of the automatic camera check
(`endpoint-source` marks it `existing_source_hold`), so it reads Unknown until someone taps "Check this unit now".
Sniper 318 (A# 1832148) is the only field camera losing its check this way (renamed from
"Sniper 318 - DO NOT USE" on 28 Nov). Nine other Products carry the same hold; they are Spotters, stands or Shop
units and keep their status from other feeds.

Correction to `docs/mhelp-rename-hold-handoff-20261128.md`: `endpoint-source` does **not** need a binding.
It holds a unit for `holdReason`, `placementHeld`, `possibleAliasUnitIds`, a DO NOT USE name or a tracker
placement mismatch (`trackerEndpointNativeSource.mjs`, line 49). Sniper 318 has never had a binding and was
checked before the rename, so clearing the hold is enough; no binding restoration is needed.

## What

1. SQL `tech-checks/database-maintenance/mhelp-accept-rename-v1.sql`:
   - `cos_mhelp_placement_private.accepted_label_changes` (append-only).
   - `public.cos_mhelp_accept_rename_v1(product_id, label, accepted_by, note)` (service_role only). Accepts
     only a Product the active upload holds for a label change, whose current mHelp name is the one given
     (spaces aside), UNFLAGGED and not placement-held. Stores the name and mHelp's edit time.
   - `public.cos_mhelp_inventory_baseline()` anchored edit (refuses unless md5 is `2d0cc924…`): adds
     `acceptedLabelChanges` (latest per Product, last 30 days). The previous text is saved in
     `cos_mhelp_placement_private.function_backups`.
2. Sync patch `cos-mhelp-inventory-sync/source.ts` (`acceptedRename`): clears the hold only when the Product
   is still held for a label change, its name and type are unchanged since that run, and mHelp's name and
   `updatedAt` are exactly the accepted ones. Any later edit in mHelp stops the acceptance applying.
   No binding, link, tracker, `camera_devices` or `camera_inventory_audit` row is written.

Order: SQL first (the live sync ignores the new key), then the sync deploy, then accept Sniper 318.

## Proof

- `tests/mhelp-accept-rename-sql.test.mjs` (PGlite, over the exact live baseline text): output unchanged
  except the new key; all refusals; append-only; grants; refuses a changed baseline.
- `tests/mhelp-live-inventory-source.test.mjs`: hold clears only with the exact name + edit time; other holds,
  type changes, duplicates and malformed lists keep it. `mhelp-inventory-live-v31-guard` allows this one addition.

## Accept (after both are live)

```sql
select public.cos_mhelp_accept_rename_v1('1832148','Sniper 318','James Martin (approved in chat)');
```

Check after the next sync (every 15 min), then the next sweep:

```sql
select x->>'unitNumber', x->>'holdReason' from cos_mhelp_placement_private.upload_batches b,
 jsonb_array_elements(b.records) x where b.source_sha256=(select active_sha256 from cos_mhelp_placement_private.upload_control)
 and x->>'productId'='1832148';
-- Tech Check
select overall_status, checked_at from public.camera_health_current where camera_device_id=609;
select public.cos_sweep_watchdog_recent_v1(5);
```

## Rollback

1. Redeploy `cos-mhelp-inventory-sync` v32 (files of `main` before this change).
2. Restore the baseline from `cos_mhelp_placement_private.function_backups` (latest row for
   `public.cos_mhelp_inventory_baseline()`).
3. `drop function public.cos_mhelp_accept_rename_v1(text,text,text,text); drop table cos_mhelp_placement_private.accepted_label_changes;`

A hold already cleared stays cleared after rollback.
