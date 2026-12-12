# Equipment still logged to a tech who has left

**Status: NOT APPLIED.** Prepared 12 Dec 2026. Needs James's go.

## Why

Nick Marin was archived 2026-12-09 02:46 UTC. Left in his name:

| Holds | Item | Since |
| --- | --- | --- |
| Truck units | Sniper 322, Solar Spotter 010, Spotter 261 | 24 Nov |
| SIMs | 19849, 18015, 19302 | 24 Nov |
| Unsigned handoffs | Solar Spotter 009, Sniper 329 (from Teddy, 8 Dec) | 8 Dec |

Teddy handed him the last two the day before the account was archived.
The Manager check reported those two only because they were slow, and read
them as a tech being late to sign. Deactivating the account moved nothing.

Abel Cervantes assigned that truck on 24 Nov and was himself deactivated on
3 Dec, so this is the second time it has happened.

## What changes

One key, `gone_tech_equipment`, added to `public.techcheck_handoff_gaps_v1`
by anchored edit. Truck units, truck SIMs and unsigned handoffs held by a
profile that is inactive or archived. Test accounts excluded, as elsewhere.
A row with no unit number is left out: an empty slot names nothing.

Screens: `operations-host.js` passes it through capped at 100 and strips ids;
`boardApp.ts` draws it first, in red, and counts it in the total.

## Apply

    psql < tech-checks/database-maintenance/techcheck-gone-tech-equipment-v1.sql

Idempotent: re-running is a no-op. It refuses if the anchor is not found
exactly once, and saves the old definition first.

## Rollback

    create or replace function ... -- text from
    select definition from app_private.techcheck_gone_tech_backup_v1
    where fn = 'techcheck_handoff_gaps_v1';

## Not included

The equipment is still recorded to Nick. Moving it is a real inventory
change and belongs to a technician in the app, by hand.
