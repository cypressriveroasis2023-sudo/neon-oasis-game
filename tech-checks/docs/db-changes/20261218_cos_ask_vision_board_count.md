# Ask Vision counts down units the way the COS Board does (18 Dec 2026)

**Why.** 9:15 AM CT, James: "Why does it show more units down than on the fleet screen? Vision says there are more
than 4 but I only see 4". The Board showed 4 down (Ranger 007, Ranger 015, Sniper 227, Spotter 269). Vision's
`board_status` also listed Spotter 183. The camera feed has Spotter 183 in the Field (David Weekley, offline since
Dec 6), but mHelp, the official count, has it in the Shop, and the Board never counts a Shop unit as down. Snipers
168 and 323, which Vision listed as unknown, are in the Shop in mHelp too. Vision also gave the feed read time as
"last seen" for every unit.

**Change (Tech Check `cos-ask-vision`).**
- New `boardCount.ts`: the Board's own count. The matching helpers (`nameOf` to `GROUP`) are copied word for word from
  `operations/src/cosBoard/boardApp.ts`; `operations/tests/ask-vision-board-count.test.mjs` fails if they drift.
  mHelp decides Field or Shop unless a person set the place by hand; a feed unit mHelp lacks is not counted; a Field
  unit mHelp lists with no camera record is Unknown (not Wall-E, witness Spotters or stands), as on the Board.
- `board_status` now also reads Operations `cos-operations-pages` `/api/field-map` with the person's own token (45 s),
  applies `manualShopInventory` (pinned `fleetShopProjection.ts` at `bf46828`), and counts with `boardCount.ts`.
  If that read fails it falls back to the feed placement and tells Vision to say the numbers may differ.
- Each unit now has `last_seen` and `last_seen_source`: the provider's last-online time (VCC / Star4Live
  `camera_devices.last_online_at`), else COS's last successful check (`last_probe_online_at`), the Board's order.
  The offline reading time is separate (`offline_reading_at`). The prompt says which is which.
No table, secret or cron change. Read only.

**Not ported (can still differ by a unit).** The Board's router witness (a fresh InHand reading can turn a COS-checked
Unknown into Up or Down) and its per-camera freshness clock; Vision uses the feed's own state for those.

**Deploy.** Whole `index.ts` plus `boardCount.ts` deployed directly. **Rollback:** redeploy `index.ts` alone from
commit `bf46828` (v15).

## Live
- 18 Dec 2026 ~15:28 UTC, on James's "Put it live": Tech Check `cos-ask-vision` v16 deployed from this change's `index.ts` and `boardCount.ts` (verify_jwt false, entrypoint `index.ts`). Before it, v15 matched `index.ts` at `bf46828` and `main` had not moved.
