# Watchful setup check: 4 more camera models (2026-11-28)

**Status: APPLIED 2026-11-29 00:00 UTC (18:00 CT 28 Nov), James's go** (migration `watchful_setup_models_20261128`, the file without its `begin`/`commit`). Tech Check `goqrnolcvqnirjmzaeyk`.
Checked after: all 4 on their unit type's pick list with a published checklist (17 steps for each camera, 13 for each recorder, none CONFIRMED); camera sweep watchdog `ok` (38 of 45 fresh).

- Change: `tech-checks/database-maintenance/watchful-setup-models-20261128.sql`
- Rollback: `tech-checks/database-maintenance/watchful-setup-models-20261128-rollback.sql`
- Test: `tech-checks/operations/tests/watchful-setup-models.test.mjs` (apply, start a check, roll back)

## Why

These models are on COS units in `camera_devices` but were not in `model_catalog_v3.csv`, so a tech on these
units had to pick "Not on the list" and got the generic checklist.

| Model | What | Units | Steps borrowed from |
| --- | --- | --- | --- |
| ALI-PB50-UAI-D | standalone camera | SOLARSPOTTER 010, 029 (4 cameras) | ALI-PB50-LUAIS |
| ALI-FB81-LUA-D | standalone camera | SOLARSPOTTER 035 | ALI-FB41-LUA-D |
| ALI-NR080F-1 | 8-channel recorder | SPOTTER 197, 198 | ALI-NR040F-1 |
| ALI-HR040F-1 | hybrid recorder | SPOTTER 019, 027 | ALI-NR040F-1 |

Not added (bench/test cameras on no unit): ALI-PS40-VAI, ALI-PS40-VAI-D, ALI-PT50-VUAIF.

## What it does

- Adds the 4 models, links each to its unit type's pick list, and publishes a checklist for each, copied item for
  item from the borrowed model. Every item is UNCONFIRMED (event-path items stay PLACEHOLDER, with a new placeholder
  key per model) and its help text says which model the steps come from and to check with James.
- Changes nothing that exists: no v1 model, template, item or check is edited (the test proves the v1 items are byte
  for byte the same). No cron job, edge function, `camera_inventory_audit` row or action value.

## Rollback

Published checklists cannot be deleted by design, so the rollback retires them, takes the 4 models off every pick
list (`is_active = false`, links removed) and removes their unfilled placeholders. A check already started on one of
them keeps the steps it was given.
