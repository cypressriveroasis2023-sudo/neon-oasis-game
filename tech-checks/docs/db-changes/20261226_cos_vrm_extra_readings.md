# Helios console: battery temperature, inverter / charger state, AC loads (26 Dec 2026)

James, 26 Dec 8:44 AM CT, choosing "B" after the Helios unit console went live (#1028): add battery
temperature, inverter / charger state and AC loads so the console matches Victron's own screen.

**Status: prepared, NOT applied and NOT deployed.** Each live step below needs James's go.

## What it is

Victron's console shows three things COS did not collect. They are in the answer the solar-charger reader
(`cos-vrm-mppt-sync`, Operations, cron job 3 at `7,22,37,52`) already downloads for every Helios, so
**no extra request is made to Victron** and nothing is ever sent there.

| Reading | Victron service and path |
| --- | --- |
| Battery temperature | `system /Dc/Battery/Temperature`, else `battery /Dc/0/Temperature` |
| Inverter / charger state | `vebus`, `inverter` or `multi` `/State` and `/Mode` |
| Victron's system state (what its console prints on a unit with no inverter) | `system /SystemState/State` |
| AC loads | `system /Ac/Consumption/L1..L3/Power`, else the inverter's `/Ac/Out/L1/P` |

Not known until the first live run: which of these a Helios really publishes. A Helios has two battery
monitors and a solar charger and probably no inverter, which is why Victron's screen read "Off" and "--W".
The reader therefore also saves **which kinds of device reported on each unit in the last two days** and the
**path names** (names only) that the system, battery, inverter and temperature services publish, so a missing
reading can be added on evidence. The console never invents a value: no inverter reads "No inverter on this
unit", a unit not read yet reads "Not read yet", and a reading past 45 minutes is not drawn.

## Operations database (`tughscoxralhofrckvxy`)

File: `tech-checks/operations/db/20261226_cos_vrm_extra_readings.sql` (migration name
`cos_vrm_extra_readings_v1`). Additive only:

- `cos_vrm_private.extra_latest` (newest value per unit, service, instance, path)
- `cos_vrm_private.extra_units` (one row per Helios: device kinds seen, when read)
- `cos_vrm_private.extra_paths_seen` (names only, at most 800)
- `public.cos_vrm_extra_save(jsonb, jsonb, jsonb)` and `public.cos_vrm_extra_read()`, service_role only

RLS on, no policy, nothing granted to anon or authenticated. No existing table, function, cron job or audit
action changes. `mppt_latest`, `mppt_history`, `cos_vrm_mppt_save` and `cos_vrm_mppt_read` are untouched.

## Functions (Operations)

- `cos-vrm-mppt-sync` (live v6, repo = deployed): `mppt.ts` gains `EXTRA_PATHS` and `parseExtraRecords`, and
  after the charger readings are saved it calls `cos_vrm_extra_save`. That call is an extra: if it fails or
  the SQL is not there, the run is unchanged and still answers the same counts. Deploy `index.ts` + `mppt.ts`.
- `cos-vrm-mppt-read` (live v7): its answer gains `extras` (null when it cannot be read). Deploy
  `cos-vrm-mppt-read/index.ts`, `cos-vrm-mppt-read/read.ts` and `cos-vrm-history/history.ts`, entrypoint
  `cos-vrm-mppt-read/index.ts`, verify_jwt off as now.

## Order

Any order is safe: the reader tolerates the SQL being absent, the read answers `extras: null` without it, and
the console keeps its older Overview until `extras` arrives. Suggested: SQL, reader, wait for one quarter-hour
run, check, read function, merge.

Check after the first run:

```sql
select count(*) units, max(checked_at) from cos_vrm_private.extra_units;
select service, path from cos_vrm_private.extra_paths_seen order by 1, 2;
select public.cos_vrm_extra_read();
```

## Rollback

Revert the merge. Redeploy both functions from `a4d2dab4`. Then:

```sql
drop function if exists public.cos_vrm_extra_read();
drop function if exists public.cos_vrm_extra_save(jsonb, jsonb, jsonb);
drop table if exists cos_vrm_private.extra_latest, cos_vrm_private.extra_units, cos_vrm_private.extra_paths_seen;
```

Dropping the SQL alone is also safe at any time: both functions carry on without it.

## Tests

`tests/vrm-extra-readings.test.mjs` (9: Victron answer, save and read on a blank PostgreSQL, roles, reader,
server check and page parser, console words), `tests/helios-console.browser.spec.mjs` (3 at 3 widths).
