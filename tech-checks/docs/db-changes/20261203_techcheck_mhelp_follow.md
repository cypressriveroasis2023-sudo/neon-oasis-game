# Tech Check follows mHelp (Check Out list)

**Applied 2026-12-03 15:02 UTC** to Tech Check `goqrnolcvqnirjmzaeyk`, on James's go ("GO AND YES"), as migration
`techcheck_mhelp_follow_v1`. Source: `tech-checks/database-maintenance/techcheck-mhelp-follow-v1.sql`.

## Why

`equipment_master.tracker_state` (Shop / Field) came from a hand copy of mHelp made 24 Nov. Nothing refreshed it, so
IT's Check Out list drifted: it offered units mHelp marks DO NOT USE and old 2026-tracker rows mHelp no longer has.

## What changed

- New tables (RLS on, no client access): `app_private.techcheck_equipment_mhelp` (one row per unit: on mHelp? flagged?),
  `app_private.cos_mhelp_follow_state`, `app_private.cos_mhelp_follow_log` (every change it makes, with the old value).
- `public.cos_mhelp_follow_fire_v1()` (service_role): asks Operations `cos-mhelp-field-list` for the list (read only there).
- `public.cos_mhelp_follow_apply_v1(request_id, dry)` (service_role): checks the answer, refreshes
  `app_private.cos_mhelp_field_list`, moves `equipment_master.tracker_state` to match mHelp, adds units new to mHelp,
  rebuilds the flags table. `select public.cos_mhelp_follow_apply_v1(null, true)` shows what a run would do, writing nothing.
- `app_private.techcheck_transfer_custody_hold_v1` (anchored edit; md5 `744beb31…` -> `e679437a…`): two new holds in
  front, "Marked DO NOT USE in mHelp" / "Marked MISSING in mHelp" and "Not on the mHelp equipment list".
- Cron job 18 `cos-mhelp-follow-fire` at `14,44` and job 19 `cos-mhelp-follow-apply` at `16,46`.

## Rules it keeps

- Writes nothing unless the answer is status 200, the right contract, `complete`, 800 to 5000 units.
- Writes nothing when one run would move more than 40 placements, add more than 40 units, drop more than 40 mHelp rows,
  or more than 10 names cannot be read. It records `held` and why in `cos_mhelp_follow_state`.
- IT's signed check-in wins for 14 days when mHelp still says Field; a swap install wins for 14 days when mHelp still
  says Shop (James: yes). After that mHelp wins.
- Retired rows are never touched. A name it cannot read is skipped, never guessed.

## Trial and first run

- Trial 14:50 UTC inside a transaction that was rolled back: applied cleanly, a second run changed nothing, the Check
  Out list read took 223 ms.
- First live run 15:02 UTC (mHelp list `3ab5b2dfc6b7`, 925 units): 8 placement changes, 1 unit added, 1 name unreadable.
  - To Field: Ranger 007, Ranger 008, Solar Stand 073.
  - To Shop: Solar Spotter 020, Solar Spotter 041, SOLAR STAND 052, SOLAR STAND 059, Solar Stand 72 044.
  - Added: Spotter 028 (Solar Compatible), Field.
  - Unreadable in mHelp: "Solar Pole 013 72 (Hybrid solar stand) 074" (skipped).
- Check Out list after: 280 offered (was 422). Spotter 175, Sniper 56, Recon 2 32, Solar Spotter 8, Helios 5, Ranger 4.
  Held: 55 Marked DO NOT USE in mHelp, 101 Not on the mHelp equipment list (all old "2026 UNIT TRACKER.pdf" rows).
- No Sniper or CAM V changed Shop / Field, so the camera sweep's list is the same. 0 duplicate equipment keys.
  Handoff check (`techcheck_handoff_gaps_v1`) all clear. Check Out list read 231 ms.

## Watch

- Shared ground: this writes `equipment_master.tracker_state`. When mHelp moves a Sniper or CAM V to Field the camera
  sweep starts checking it; moved to Shop, it stops. Every move is in `app_private.cos_mhelp_follow_log`.
- A unit missing from mHelp cannot be handed out until it is added in mHelp.
- A later replace of `techcheck_transfer_custody_hold_v1` must keep the two mHelp lines.

## Rollback

```sql
select cron.unschedule('cos-mhelp-follow-fire'); select cron.unschedule('cos-mhelp-follow-apply');
-- re-create app_private.techcheck_transfer_custody_hold_v1 from techcheck-truck-extras-v1.sql (md5 744beb31b9633aa221f32d8c65318804)
drop function public.cos_mhelp_follow_apply_v1(bigint, boolean); drop function public.cos_mhelp_follow_fire_v1();
-- placement changes it made: app_private.cos_mhelp_follow_log (from_value is the old state); put those back, then
drop table app_private.techcheck_equipment_mhelp, app_private.cos_mhelp_follow_state, app_private.cos_mhelp_follow_log;
```

## Follow-up, same day: rows mHelp does not list are left off the Check Out list

**Applied 2026-12-03 15:36 UTC**, James's go ("240 and 227 are not in mhelp / yes proceed go"), migration
`techcheck_mhelp_follow_hide_v1`. Source: `tech-checks/database-maintenance/techcheck-mhelp-follow-hide-v1.sql`.

- Why: the 101 handoff rows held as "Not on the mHelp equipment list" (224 rows in all) read as missing units. They are
  rows from the 22 Sep "2026 UNIT TRACKER.pdf" import. None was ever handed over, returned, on a truck or in the registry.
  8 are a real unit that mHelp lists under another name and that is right under that name (Radar Sniper 500 and Solar
  Spotter 016 in Shop and available; RANGER 029 .2, Solar Spotter 015 / 023 / 028 / 030, Spotter 254 - SOLAR COMPATIBLE in
  Field). Sniper 240 and Spotter 227 still have a VCC camera row but are not in mHelp (James confirmed).
- What: `app_private.techcheck_transfer_context_core_v1` (anchored edit, md5 `0c9536b4…` -> `0cf0d00b…`) leaves out an
  equipment row whose flag in `app_private.techcheck_equipment_mhelp` says `on_mhelp = false`.
- **`equipment_master` was not changed** (1149 rows, 826 Shop, 316 Field, 7 retired, as before), so the camera check and
  every other reader see what they saw. The hold in `techcheck_transfer_custody_hold_v1` stays, so the server still
  refuses such a unit. A row comes back by itself once mHelp lists its name (flags are rebuilt every 30 minutes).
- The migration proved itself before committing: same offered units before and after, list shorter by exactly the
  flagged rows, none left blocked for that reason. After: list 1149 -> 925 rows, 280 offered (unchanged), read 190 ms,
  handoff check all clear.
- Watch: the held `operations/transfer-placement-review/wiring.sql` replaces this function and anchors on the old md5;
  it must carry the `where not exists(... techcheck_equipment_mhelp ...)` line before it is used. The ticket-free
  returns list (`techcheck_ticketfree_context_v1`) still shows every `equipment_master` row; not changed here.
- Rollback: re-create `app_private.techcheck_transfer_context_core_v1` without that line (text with md5
  `0c9536b4fb2ccbf74c6107c5e77244c1`, in `techcheck-handoff-activation-v1.sql`).

## Follow-up 2, same day: the same rows are left off Service's returns picker

**Applied 2026-12-03 15:40 UTC**, James's go ("go"), migration `techcheck_mhelp_follow_hide_returns_v1`. Source:
`tech-checks/database-maintenance/techcheck-mhelp-follow-hide-returns-v1.sql`.

- What: `app_private.techcheck_ticketfree_context_v1` (anchored edit, md5 `5998958f…` -> `434e00d6…`): the `equipment`
  list ("What are you bringing back?") leaves out a row flagged `on_mhelp = false`. Picker 1149 -> 925 rows.
- Not changed: `equipment_master`, the `truck` and `returns` parts of the same answer, saved returns (they carry their
  own unit name), and the truck key lookup inside that function (0 truck units match two equipment rows today).
- The migration proved itself before committing: read as Test Service, truck, returns and pending count identical before
  and after, picker shorter by exactly the flagged rows, no flagged row left. After: read 10 ms, handoff check all clear.
- This supersedes the "ticket-free returns list still shows every row" note above.
- Found, not changed: 29 names appear twice in that picker, because it shows family + number
  (`canonical_family || ' ' || unit_tag`) and two mHelp units can share those. It was so before this change.
- Rollback: re-create `app_private.techcheck_ticketfree_context_v1` without the `and not exists(...
  techcheck_equipment_mhelp ...)` condition (text with md5 `5998958fa809808e666e635f54f2aa8d`, in
  `techcheck-truck-extras-v1.sql`).

## Follow-up 3, same day: Service's returns picker shows mHelp's own unit name

**Applied 2026-12-03 15:45 UTC**, James's go ("go"), migration `techcheck_returns_picker_names_v1`. Source:
`tech-checks/database-maintenance/techcheck-returns-picker-names-v1.sql`.

- Why: the picker printed family + number, so 29 names showed twice (SOLAR STAND 051 and ST 051 both read
  "Solar Stand 72 51"; Sniper 148 and Thermal Sniper 148 both read "Sniper 148").
- What: new `app_private.techcheck_equipment_display_name_v1(key, family, tag, label)`; the `name` of each row in
  `app_private.techcheck_ticketfree_context_v1`'s `equipment` list (anchored edit, md5 `434e00d6...` -> `454dad20...`) is
  now mHelp's unit name. When that name lacks the family and number a tech may type, they follow in brackets:
  "RSU 012 (CAMV 12)", "ST 051 (Solar Stand 72 51)" (389 rows). A row with no mHelp name uses Tech Check's own label.
- Display only: the picker sends the same equipment key, nothing is stored from the name, `equipment_master` is not
  changed.
- The first try was refused by its own check and changed nothing: it gave the one row with no mHelp name ("ALPHA 010",
  key `helios:010`) plain family + number, which read the same as the real Helios 010. The applied version shows it as
  "ALPHA 010 (Helios 010)".
- The migration proved itself before committing: same units in the same order, truck and returns identical, 925
  different names for 925 rows, every unit still found by its old family + number. After: read 59 ms, handoff check all clear.
- Not changed: IT's check-in card and the saved return rows still print family + number.
- Rollback: in `app_private.techcheck_ticketfree_context_v1` put `'name',canonical_family||' '||unit_tag)` back (text
  with md5 `434e00d608410e93f11d359c0ab28a5e`), then drop `app_private.techcheck_equipment_display_name_v1(text, text, text, text)`.

## Follow-up 4, same day: ALPHA 010 comes off both lists

**Applied 2026-12-03 15:48 UTC**, James ("alpha 010 is not a unit anymore, i have helios 010 now"), migration
`techcheck_mhelp_follow_unreadable_v1`. Source: `tech-checks/database-maintenance/techcheck-mhelp-follow-unreadable-v1.sql`.

- Why: `equipment_master` row `helios:010`, label "ALPHA 010", has a name Tech Check cannot read, so its flag was
  unknown (`on_mhelp` null) and it stayed on IT's Check Out list and in Service's returns picker. mHelp lists the unit
  as Helios 010 (row `mhelp:2339017`, Field), which is untouched.
- What: one word in `public.cos_mhelp_follow_apply_v1` (anchored edit, md5 now `b0a611df...`): the flag for a Tech Check
  name that cannot be read is `false`, not null. The refresh was then run once to rebuild the flags.
- It is the only such row, and the refresh only adds rows whose names it can read, so nothing else changes.
- `equipment_master` is not changed (the row stays `field_or_unknown`).
- The migration proved itself before committing. After: flags 924 on mHelp, 225 not, 0 unknown; both lists 924 rows,
  neither has `helios:010`; the server refuses it as "Not on the mHelp equipment list"; 280 offered as before;
  handoff check all clear.
- Rollback: put `then null` back in `case when x.key is null then false else k.key is not null end` and run
  `select public.cos_mhelp_follow_apply_v1();`.

## Follow-up 5, same day: IT's check-in card names a unit the way the picker did (screen only)

- `tech-checks/ticketfree-returns/host.js`: the return card title, its "Installed:" line and the "Check in ..." heading
  use the picker's name for the unit's equipment key (mHelp's own name), and fall back to family + number when the key
  is not in the list or the unit has no key yet. So a returned ST 051 no longer reads the same as SOLAR STAND 051.
- Versions bumped so phones load it: `service-basics-host.js?v=returns-names-v1` (in `index.html` and the test pin),
  `ticketfree-returns/host.js?v=names-20261203`.
- No database change. Browser tests: 74 of 74 (returns, truck moves, handoffs), one new case for these names.
- Known, not changed: Tech Check files mHelp's Stand category (ST 0xx) under the family "Solar Stand 72", the same as
  SOLAR STAND 0xx. James: ST (stand) and SS (solar stand) are different units. The names now tell them apart; the
  family itself is still wrong for ST rows and shows in brackets ("ST 051 (Solar Stand 72 51)").
