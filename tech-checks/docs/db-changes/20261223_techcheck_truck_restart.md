# Tech Check: truck restart, each tech counts their own truck, Truck inventory · December 23, 2026

James, 3:09 AM CT: "I would like to start over. I have a new tech. Alonzo Parker ... I would like to have
the techs verify the units on the truck and all other equipment and start from the beginning, adding it
to the truck." His three choices the same morning: the tech counts their own truck; the count covers
camera units, SIM cards and batteries; "Clear it but give me an inventory page that shows what was on
there".

**Status.** The database side is LIVE on Tech Check (`goqrnolcvqnirjmzaeyk`). The screens (Service
"Count my truck", Manager "Truck inventory") are in this PR and reach phones when it merges. Until then
both real trucks read empty in the app and no tech is asked to count.

## What was done live, in order

1. **Two unsigned handoffs to Nick Marin cancelled** (James: "A"), by hand, 23 Dec ~09:10 UTC. Nick left
   on 9 Dec and could never sign them. Transfers `54d61a8d-e5bb-4ce0-bf32-0588526c3a8a` (Solar Spotter
   009) and `c8ac7bc7-a8e9-4aff-ae89-13769c5b68f1` (Sniper 329), both from 8 Dec: state `cancelled`,
   revision 2, their rows in `app_private.techcheck_transfer_reservations` removed, one administrative
   `cancel` event each in `app_private.techcheck_transfer_events` (actor James Martin, recorded by Claude
   on his instruction). No outbox row, so no email. After: 0 holds; Solar Spotter 009 is free in the
   Check Out list; Sniper 329 reads "Not recorded in Shop" (mHelp has it in the field).
2. **What each truck held was saved, then the trucks were cleared**, 09:16 UTC. Migration
   `techcheck_truck_restart_v1_snapshot_and_clear` (version `20261223091629`, md5 `16ef6f90…`), kept word
   for word in `tech-checks/database-maintenance/techcheck-truck-restart-snapshot-clear-v1.sql`.
   New `app_private.truck_restarts` (one row per restart) and `app_private.truck_restart_trucks` (one row
   per tech: `was` = units, SIMs, batteries and last truck check as the app had them; later `count` and
   `signature`). Cleared for Josh Mireles and Nick Marin: unit slots (`old_unit_tag` keeps the number),
   live extras (none), SIM slots, battery counts. The test account's truck was not touched.
3. **The count functions**, 09:21 UTC. Migration `techcheck_truck_count_v1` (version `20261223092140`),
   file `tech-checks/database-maintenance/techcheck-truck-count-v1.sql` (safe to run twice). The live
   function bodies match the file; `truck_count_submit_v1` is stored without its three comment lines
   (live src md5 `d2823482…`, 11713 characters).

What was on the trucks (now in `truck_restart_trucks.was`):

| Truck | Units | SIMs ending | Batteries | Last truck check |
| --- | --- | --- | --- | --- |
| Josh Mireles | Sniper 332 (mHelp: shop), Spotter 268 (mHelp: field), Solar Spotter 202 (not in the COS list) | 9534, 9385, 8023 | 25 Recon, 4 AGM 110Ah, 2 LiTime 100Ah, 4 × 35Ah | 25 Nov |
| Nick Marin (left 9 Dec) | Sniper 322 (shop), Spotter 261 (field), Solar Spotter 010 (shop) | 9849, 8015, 9302 | same | 24 Nov |

## The count (Service)

- `public.truck_count_state_v1()`: does this tech still have to count, and what they counted.
- `public.truck_count_check_v1(type, tag)`: one unit number while counting. Gives COS's own spelling of
  the number, whether COS knows it, and a refusal with its next step: on another tech's truck, an open
  IT handoff that is not this tech's signed one, or waiting for IT's check-in.
- `public.truck_count_submit_v1(count id, units, sims, stock, note, signature)`: one count per tech per
  restart (the same count sent twice answers the same). Each unit needs the tech's own photo of it
  (bucket `techcheck-truck-moves`, `<tech>/<unit line>/<sha256>.jpg`). Up to 24 units, three SIM cards,
  the four battery counts, a note, and the tech's name typed or drawn. Each unit not already on the
  truck gets a row in `app_private.techcheck_handoff_baseline` (as on 25 Nov), fills its empty slot or
  becomes an extra (`came_from = 'truck_count'`), one history row, and the registry says the tech holds
  it when it was in Shop stock. A number COS does not know is still counted and is flagged for the
  manager. Every active owner gets one in-app note "<tech> counted their truck".
- Anything added after the count needs a signed IT handoff, as before.
- `app_private.truck_move_file_v1` (anchored edit; old text in `app_private.truck_accept_backup_v1`
  under `truck_move_file_v1 (before 20261223)`): Owner and IT may open a count's photos.

Screens: `truck-moves/host.js` + `client.js` + `style.css`. My truck leads with **Count your truck**
while a count is due; five steps, one thing per screen (units one at a time: kind, number, photo; SIM
cards; batteries; anything else; check and sign). The count is kept on the device until it is sent. The
Service home (`start-here/host.js`) leads with a **Count my truck** tile while it is due; the My truck
button carries the answer in `data-cos-truck-count` and sends `techcheck:truck-count`.

## Truck inventory (Manager)

`public.owner_truck_restart_v1()` (Owner or IT, read only): per truck, what it held before, what the
tech counted and signed, what is on it now. `operations-host.js` `managerRead()` adds it as
`snapshot.restart` (a failed read is simply no inventory); count photos are signed from
`techcheck-truck-moves` only for paths that read listed. Board: `mgRestart()` in `boardApp.ts`, box
`#mgRestart` (first on the Manager tab, full width on a desk, while a truck waits for its count; in its
normal place after). Phone: tile **Truck inventory** on the manager home, section `restart`. Nothing on
that page writes.

## Checks

- Rolled-back trial of the count as the Test Service account (renamed inside the transaction): Spotter
  "6" became 006 and went on as an extra; Sniper 328 was refused (open handoff to another tech); Solar
  Spotter 202 was counted as not known; a wrong typed name and a photo from another unit were refused;
  the same count sent twice answered the same and a second count was refused; 2 baseline rows; the
  registry showed the tech holding 006 and the Check Out list held it; 3 owners were told; the owner page
  listed it; a tech reading the owner page got "Not authorized". All rolled back.
- Handoff self-test by hand after all of the above: **45 of 45** on Spotter 006 (log id 34, 10:11 UTC).
  The alert watch is `ok`; "handoff self-test passes again" went out at 09:11 UTC.
- Unit: `manager-view.test.mjs` (12, one new), `cos-board-source` (link count 17), host pins; the 38 unit
  files that read the changed sources, 416 tests, all pass. Browser at 390 / 1024 / 1440: `truck-moves` +
  `truck-move-draft-recovery` (54), `manager-view` (54). At 390 only: 251 of the 253 other Tech Check and
  Service browser tests ran in the time allowed, none failed. The full `verify` run is CI's.

## Not done, known

- **Alonzo Parker's sign-in** is James's to add (Team, Add team member, username `aparker`, Service
  Tech, a temporary password). Claude does not type or choose passwords. Once he exists he shows on Truck
  inventory as "added after the restart, not counted yet" and his home leads with Count my truck.
- **SIM drawer wording.** The clear meant to relabel the six truck SIMs as "not counted yet". The truck
  slots held short numbers (six digits) and the drawer holds whole numbers, so nothing matched: three
  drawer cards still read "Josh Mireles's truck, slot N". When Josh counts and types the whole numbers the
  drawer follows by itself. A card he does not count stays worded that way until someone marks it.
- Nick Marin's three units are on no truck in the app. Someone has to find them; Truck inventory lists
  them and says when another tech counts one.
- The earlier record `20261223_techcheck_checkin_off_truck.md` says Solar Spotter 009 and Sniper 329
  "still wait on a tech who has left". Step 1 above closed that.

## Rollback

Screens: revert this PR (the count functions stay harmless: nothing calls them).

Count functions (counts already made stay as ordinary slots, extras and baseline rows):

```sql
drop function if exists public.truck_count_submit_v1(uuid, jsonb, jsonb, jsonb, text, jsonb);
drop function if exists public.truck_count_check_v1(text, text);
drop function if exists public.truck_count_state_v1();
drop function if exists public.owner_truck_restart_v1();
drop function if exists app_private.truck_count_unit_v1(uuid, text, text);
select definition from app_private.truck_accept_backup_v1 where fn = 'truck_move_file_v1 (before 20261223)';  -- execute it
```

Putting a truck back as it was (only before that tech has counted; the handoff rule accepts it because
the 25 Nov baseline rows are still there):

```sql
-- units
update public.service_truck_units u set unit_tag = x.tag, status = 'assigned', updated_at = now()
  from app_private.truck_restart_trucks w, jsonb_to_recordset(w.was->'units') as x(type text, tag text, place text)
 where w.service_tech_id = '<tech id>' and u.service_tech_id = w.service_tech_id and u.equipment_type = x.type and x.place = 'slot';
-- SIMs and batteries: the same way from w.was->'sims' (slot, sim_number) and w.was->'stock'.
```

The two cancelled handoffs are not put back: Nick cannot sign them. To hand Solar Spotter 009 or Sniper
329 out again, IT starts a new handoff.
