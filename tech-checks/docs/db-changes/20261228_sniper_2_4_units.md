# Sniper 2- and Sniper 4- units in Tech Check (28 Dec 2026)

**Status: LIVE on Tech Check since 28 Dec ~22:30 UTC (4:30 PM CT), on James's "Yes" (4:29 PM CT).** Checked after: nightly walk 82 of 82, 12 units free, 16 `equipment_master` rows unchanged. SQL `tech-checks/database-maintenance/techcheck-sniper-2-4-v1.sql`, migration name `techcheck_sniper_2_4_v1`.

James, 3:51 PM CT: "Need to add sniper two- and sniper four- ... they would be considered snipers."

- `public.equipment_master` files them as families `Sniper 2` / `Sniper 4` with a bare number. The camera sweep and the mHelp follow read them that way, so **no row is changed**.
- New view `app_private.techcheck_units`: the same rows, but those two families read family `Sniper`, number `2-344` / `4-101`. 32 Tech Check functions read it in place of the table. The prefix stays: Sniper 101 and Sniper 4-101 are two different units.
- `truck_count_unit_v1` also finds `2 344` and a plain `344`. `techcheck_selftest_day_v1` carries a Sniper 4- through the nightly walk.
- `cos_mhelp_follow_apply_v1`: one read (the 14-day "installed in a swap" check) uses the view.
- A later replace of any of those functions must keep `app_private.techcheck_units`.

Trial on the live database, rolled back: handoff walk 45 of 45, day walk 37 of 37 with Sniper 4-109, mHelp follow dry run 0 changes, Sniper 2-346 shelved and sent by an Owner account.

Rollback: replace `app_private.techcheck_units` with `public.equipment_master` (and `=techcheck_units.` with `=equipment_master.`) in every function whose source names it, then `drop view app_private.techcheck_units;`. Do it only while no Sniper 2- or 4- unit is on a truck, on the shelf or in an open handoff.
