# 2026-12-24 — IT can put a repaired unit back on the shelf

Status: **APPLIED** 24 Dec 2026 ~19:35 UTC (migration `techcheck_repair_done_v1`), on James's 'a' (1:33 PM CT). Screens: #1015.

Project: Tech Check `goqrnolcvqnirjmzaeyk`
SQL: `tech-checks/database-maintenance/techcheck-repair-done-v1.sql`
Screens: `tech-checks/start-here/repairs.js`, `start-here/host.js`

## Why

A unit IT checked in with a Problem had no way back to the Check Out list:

- a signed handoff checked in with a failed check goes to `returned_repair`; the check-in trigger takes the unit
  off the truck but keeps its reservation, and the registry line stays under the Service tech;
- a unit Service brought back and IT checked in as Needs repair is set to `maintenance` in `unit_registry`,
  and only the Owner's inventory function (`owner_set_inventory_asset_status`) could put it back.

Checked live 24 Dec: 0 handoffs in `returned_repair`, 0 returns in `repair`, 0 registry lines in `maintenance`.
Nothing is stuck today because nobody has marked a Problem yet; the first one would have been.

## What it adds (nothing existing is changed)

| Object | What it is |
| --- | --- |
| `app_private.techcheck_repairs_done_v1` | Who put which unit back, when, what was wrong and what was fixed. RLS on, no policy. |
| `app_private.techcheck_repairs_open_v1()` | Units waiting on a repair, one line per unit. Not callable by a signed-in user. |
| `public.techcheck_repairs_v1()` | IT / Owner: what is waiting, and the last 90 days put back. |
| `public.techcheck_repair_done_v1(request, equipment_key, notes)` | IT / Owner: "Fixed. Back on the shelf." A note is required. |

Putting a unit back removes the `returned_repair` handoff's reservation for that one unit, and sets its registry
line to `shop_inventory` when it reads `maintenance` (from a return) or is still under the Service tech's name
(from a handoff). A unit with an older open `public.unit_returns` row is refused: that hold is the Owner's. The
handoff and return records themselves are not edited. A request ID makes a second tap after a lost answer do
nothing twice. No cron job, trigger, audit action or edge function.

## Screens

IT's Tech Check home reads `techcheck_repairs_v1` once when it is drawn. Until the database answers for it the
button is simply not there, so the screens can be published before or after the SQL. Phone: More tools >
**Units in repair**, and the More tools tile carries the number. Wide screen: its own tile. Each card says who
the unit came from, what was wrong and which check-in questions were marked Problem; IT types what was fixed and
taps **Fixed. Back on the shelf**. "Where is a unit?" then reads "Fixed by … and back on the shelf".

## Tests

`operations/tests/repair-done-sql.test.mjs` (the file on a blank PostgreSQL with the live column names),
`repair-shelf.browser.spec.mjs`, `start-here-model.test.mjs`.

## Rollback (units already put back stay back)

```sql
drop function public.techcheck_repair_done_v1(uuid,text,text);
drop function public.techcheck_repairs_v1();
drop function app_private.techcheck_repair_done_v1(uuid,text,text);
drop function app_private.techcheck_repairs_v1();
drop function app_private.techcheck_repairs_open_v1();
drop table app_private.techcheck_repairs_done_v1;
```
