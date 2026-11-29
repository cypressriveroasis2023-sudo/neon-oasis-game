# Handoff: units stuck on mHelp's "label changed" hold (parked 28 Nov 2026)

James parked this on 28 Nov 2026 ("Park it"). Nothing was changed. This note is for whoever builds the fix (Jacob).

## What is stuck

Ten mHelp Products carry `holdReason: api_equipment_label_changed` and no binding in the active upload
(`cos_mhelp_placement_private.upload_snapshot()`): Sniper 244 (Shop), **Sniper 318 (Field)**, Solar Spotter 018,
SOLAR STAND 067, Spotter 023 / 028 / 265 (Solar Compatible, Field), Spotter 215 HDC4, Spotter 252 / 253 (Solar Compatible, Shop).

Only **Sniper 318** (Product 1832148) loses monitoring because of it: Snipers / CAM Vs are checked by IP through
`cos-sheets-placement-publish/endpoint-source`, which requires an unheld, bound record. Spotters read from Star4Live by
name and still show status.

Sniper 318 itself is otherwise clean: mHelp name "Sniper 318", UNFLAGGED, FIELD; the 2027 tracker name had
"- DO NOT USE" removed by James on 28 Nov; `camera_devices` row 609 is back on (see `db-changes/20261128_sniper318_check_back_on.md`).
Its last health row is 5 Nov.

## Why it never clears

`cos-mhelp-inventory-sync` (`source.ts`):

- `binding` is carried only from the prior record, and only when the name is unchanged (`exactPrior`) and the prior binding is `guardCurrent`.
- `holdReason` is `api_equipment_label_changed` on a rename, otherwise `old?.holdReason`, so **the hold is sticky**: it survives the name returning to the original.
- Prior records come from the active upload (`cos_mhelp_inventory_baseline` → `upload_snapshot()`), so once the binding is null nothing in the sync recreates it.
- There is no `cos_mhelp_placement_private.links` row for 1832148 (432 reviewed_product_id bindings come from links; 318 had none).

The existing Owner flows do not restore a lost binding: `assignment_review` skips null bindings; `review_scoped_inventory`
requires an existing canonical binding. The only restore design is the unfinished draft
`operations/db/canonical_binding_restoration.sql` + `operations/docs/seven-canonical-binding-holds-20261105.md`
(fixed seven Product IDs, Owner stage/commit, history examined, append-only scoped batch). It was never routed or installed.

## What a fix needs (suggested)

1. Generalise the seven-binding restoration to "Owner accepts an mHelp rename": eligible only when mHelp's current name equals the
   label the Product was last bound under in upload history, exactly one tracker/native target matches, no other Product claims it,
   and the full `upload_binding_guard` matches. Owner stages, sees the evidence, commits with explicit confirmation; append-only.
2. Clear `holdReason` for that Product in the same commit (the sync otherwise carries it forward).
3. Route it in `cos-operations-pages`. **Live is v170 and differs from `main`** (e.g. it answers `features.durableFleetBoard: true`);
   rebuild from the deployed bundle, not from `main`.
4. Prove on PGlite and PostgreSQL (as the November draft did) before any install; James's go for each live step.

Check after: `select x->>'unitNumber',x->>'holdReason',x->'binding'->>'matchMethod' from (select cos_mhelp_placement_private.upload_snapshot() s) u, jsonb_array_elements(s->'records') x where x->>'productId'='1832148';`
and `select overall_status,checked_at from public.camera_health_current where camera_device_id=609;` (Tech Check).
