# Tech Check handoffs: end-to-end test of 2026-12-03, and two fixes

**Applied 2026-12-03 13:20 UTC** on James's go ("Proceed with the recommendations", 07:02 CT), as migration
`techcheck_handoff_loopholes_v1` on Tech Check, with the text of
`tech-checks/database-maintenance/techcheck-handoff-loopholes-v1.sql`. The screens that came out of the same
test are in the pull request that adds this file.

Checked right after: `techcheck_handoff_covering_v1` md5 `1d7c40baf734d65552cd7829d07c8798`; trigger
`techcheck_transfer_checkin_release_v1` enabled; 0 units on trucks lost their cover;
`techcheck_handoff_gaps_v1()` lists nothing; neither function is runnable by `anon` or `authenticated`;
sweep watchdog `ok`. The optional one-time clean-up was not needed (no handoff is in `returned_review`).

## What was tested

Live Tech Check database, as the Test IT (`ittech`) and Test Service (`service`) accounts, inside
blocks that end in `raise exception`, so every row was rolled back. Checked afterwards: 2 handoffs
(as before), no new events, returns, moves or stored photos.

About 60 steps, all behaved as intended:

- IT check-out: refused for Service, for a Field unit, for a unit on a truck, with a blank check, with
  no photo, with a "needs …" note, and under another name. A good one saved as `awaiting_service`
  and held the unit.
- Service receipt: refused for another tech, with a blank check, with a Problem and no note, and
  twice. A good one saved as `accepted`, reusing IT's photo; the same request again answered `replayed`.
- Truck: before signing, the truck refused the unit with a NEXT STEP. After signing, "from IT"
  listed it and Put on my truck placed it. Handoff check stayed all clear.
- Service to IT: return refused with no photo; sent; IT check-in refused with a failed check marked
  Ready and with no photo; a good check-in put the unit back on the Check Out list.
- Problem receipt saved as `discrepancy` and the truck refused it. IT cancel needed a reason and freed
  the unit. Owner completion worked; IT could not do it.
- Installation: wrong battery count and missing install checks refused; Service needed its own photo;
  a battery difference saved as `discrepancy`.
- Tech to tech: give refused with no photo and for a unit not on the truck; take refused with a blank
  check and under another name; a good take moved the unit to the other truck.

## What it found

1. **A unit sent back to IT could go straight back on the same truck.** The old accepted handoff
   still "covered" it. Same for a truck unit installed in a swap.
2. **"Check in this handoff" left the unit held for ever** (`returned_review` keeps its row in
   `techcheck_transfer_reservations`; nothing ever removes it).
3. **IT had no Cancel on the screen** (the database always allowed it). Fixed in the screens.
4. **The Check Out list is not the real shop.** `equipment_master` placement comes from
   `app_private.cos_mhelp_field_list`, last filled 2026-11-24 by hand; no job refreshes it. Against that copy
   the list offers 422 units: 279 are on mHelp and unflagged, 56 are DO NOT USE or MISSING in mHelp,
   87 are not on mHelp. Against today's mHelp read (Operations, 12:06 UTC): Rangers 007 and 008
   are Field but offered; Solar Spotter 020 is Shop but blocked. The screens now refuse a unit
   whose own name says DO NOT USE (33 of the 56). The rest needs a scheduled copy of mHelp and a
   hold for flagged and off-mHelp units; that is a separate change, not in this file.
5. Test Service's truck holds placeholder units (Sniper 001, Ranger 002, Spotter 003) that are not
   in the equipment list, so they cannot be given tech to tech. Test data only.

## The change (items 1 and 2), applied

- `app_private.techcheck_handoff_covering_v1`: same text plus `left_truck`. A handoff, baseline row
  or tech-to-tech move stops covering a unit for a tech once that tech has a ticket-free return for
  it (`returned_key`) or used it in a swap (`used_key`) at or after the covering time. Guarded by
  the live md5 `596b1782b935b7427efc2f86c669653c`.
- New AFTER UPDATE OF `state` trigger `techcheck_transfer_checkin_release_v1` on
  `app_private.techcheck_transfers`: a move to `returned_review` deletes that handoff's reservations.
  `returned_repair` stays held. Errors are swallowed so a signed check-in is never blocked.

Checked: `tests/truck-extras-sql.test.mjs` (3 new cases, 11 pass). Live, rolled back, with the
change in place: 0 units on today's trucks lose their cover, the handoff check stays all clear, the
returned unit is refused with a NEXT STEP, and a passed check-in shows the unit as free.

Shared ground: none of `camera_inventory_audit`, `camera_devices`, `equipment_master`, cron or edge
functions is written. `submit_techcheck_transfer_v2` is not edited, so the held
`operations/transfer-placement-review/` package is unaffected.

## Rollback

At the end of the SQL file: drop the trigger and its function, then re-create
`app_private.techcheck_handoff_covering_v1` from `techcheck-truck-extras-v1.sql` (md5 `596b1782b935b7427efc2f86c669653c`).
