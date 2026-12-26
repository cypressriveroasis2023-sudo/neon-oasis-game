# Helios console: "Full by" and device firmware (26 Dec 2026)

James, 26 Dec 10:52 AM CT: "What about firmware updates and other settings. How can I tell how long the sun
will take to charge up the batteries?" He chose A (10:56 AM): a "Full by" line on each unit and each device's
firmware version on Details, both read only; firmware updates stay a step in VRM.

**Status: server side LIVE 26 Dec 2026 on James's "A" (12:09 PM CT): migration `cos_vrm_device_firmware_v1`, then both
functions redeployed as pinned loaders. The screen merges after #1031 and when its own `verify` passes.**

**Found on the first live read (18:22 UTC) and fixed the same day:** only HELIOS 012 and 020 came back, because the reader
dropped a version whose own stamp was over two days old. Victron stamps a version once, when the hub starts. A device is now
left out only when nothing at all has come from it in two days. The hub's own version is not in Victron's feed
(`platform` carries only `/Firmware/Installed/ImageType`), so no hub line shows.
It sits on top of #1031 (battery temperature, Inverter / charger, AC loads), whose SQL and functions are live.

## 1. Full by (screen only)

No database, cron or function change: it uses the 48 hours of readings the Victron page already has.
`src/vrmHistory.ts` `fullBy(points, now)`:

- What is needed: the energy to the top at 29.5 Wh per 1% (`WH_PER_POINT`), counted from the real charge
  (`systemLead`), so a system number that has run ahead still shows the time it takes to catch up.
- What comes in: what is going into the battery now, carried forward along the day's sun (strongest at midday,
  nothing at either end), never more than the battery has been seen to take in the last two days.
- The sun's hours are the unit's own: yesterday's first and last reading with the panel making 15 W or more,
  widened 40 minutes at each end. With no usable yesterday, the season's hours.
- Answers: a time (shown to the quarter hour), "Not today" with about where it will be by sundown, "Not
  gaining", "Topping off" (reads full and still taking 60 W or more), "Full", too early to tell (the first
  hour or so after sunrise), or after dark. Nothing is said on a reading over 45 minutes old.

It is an estimate for the sky as it is now. Checked against real readings (HELIOS 017 and 020, 25 and 26 Dec):
from about 8:30 AM the time was within 15 to 30 minutes of when the battery stopped taking charge, and
HELIOS 020 (a panel making about 50 W all day) read "will not fill, about 49% by sundown" against a real 48%.

## 2. Device firmware (Operations `tughscoxralhofrckvxy`)

File: `tech-checks/operations/db/20261226b_cos_vrm_device_firmware.sql` (migration name
`cos_vrm_device_firmware_v1`).

- New `cos_vrm_private.device_firmware` (one row per device: service, instance, version as Victron prints it,
  product id; RLS on, no policy) and `public.cos_vrm_firmware_save(jsonb)` (service_role).
- `public.cos_vrm_extra_read()` is **replaced**: the same answer plus `devices` per unit, each with `common`,
  the version most Helios devices of the same kind and product run (needs three or more). Live md5 before:
  `91d04f3440abf78ecf49ccb6c695cd92`. Its other fields and its callers are unchanged.

Functions:

- `cos-vrm-mppt-sync` (live v7, a loader pinned to `d76c2f99`): `parseFirmwareRecords` reads `/FirmwareVersion`
  of the solar charger, battery monitor, BMS and any inverter, and `/Firmware/Installed/Version` of the GX
  (`platform`), from the same Victron answer; `/ProductId` tells like devices apart. The version is Victron's
  printed text when it reads like a version, else the raw value: **never decoded by guess**. Saved best effort
  through `cos_vrm_firmware_save`; the run and its answer are unchanged without it. It also lists path names
  for the `bms` and `platform` services (names only). Redeploy as a loader pinned to this PR's head.
- `cos-vrm-mppt-read` (live v8, a loader pinned to `d76c2f99`): `safeVrmExtras` checks and passes `devices`
  (an answer without it is an empty list). Redeploy the same way.

COS never updates a device and sends nothing to Victron. The Details tab says where updates are done (VRM:
Device list, Firmware update) and carries Victron's own advice to leave a working unit alone.

Not known until the first live run: how Victron prints these versions, and whether the GX's version is under
`platform /Firmware/Installed/Version`. If a device shows no version, `extra_paths_seen` will name the path.

## Order

Any order is safe. Suggested: SQL, reader, wait one quarter-hour run, check, read function, merge.

```sql
select service, count(*), min(version), max(version), count(distinct product) from cos_vrm_private.device_firmware group by 1;
select service, path from cos_vrm_private.extra_paths_seen where service in ('bms','platform') order by 1, 2;
select public.cos_vrm_extra_read() -> 'units' -> 0 -> 'devices';
```

## Rollback

Revert the merge. Redeploy both functions as the loaders pinned to `d76c2f99`. Then restore the read from
`tech-checks/operations/db/20261226_cos_vrm_extra_readings.sql` (its `cos_vrm_extra_read` block) and:

```sql
drop function if exists public.cos_vrm_firmware_save(jsonb);
drop table if exists cos_vrm_private.device_firmware;
```

## Tests

`tests/helios-full-by.test.mjs` (10: the estimate, console words, firmware reader, SQL on a blank PostgreSQL,
server check and page parser), `tests/helios-console.browser.spec.mjs` (4 at 3 widths).
