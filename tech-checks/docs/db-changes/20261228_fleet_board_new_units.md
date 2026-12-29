# A unit new in mHelp no longer stops the saved Fleet board

**LIVE 29 Dec 2026 12:17:37 UTC (6:17 AM CT) as v176, archive `b63a7966`, on James's go of 28 Dec 10:53 PM CT (workflow run 52518722358).** First board run on it completed at 12:28 UTC. Operations `cos-operations-pages`, one file (`productTcpRuntime.ts`). No SQL, cron or screen change.

## What happened
28 Dec 2026, 15:10 to 22:48 UTC (9:10 AM to 4:48 PM CT): all 175 saved-board runs failed at `connections` / `tracker_source` (503, three tries each). Helios 021 was first in the accepted mHelp list at 15:05 UTC and 022 to 030 by 15:21, none on the 2027 tracker. The tracker reader refuses the whole census when one Product ID is missing. The camera checks had the same fault and were fixed that morning (#1055), the board was not. Runs completed again from 22:54 UTC; the camera checks stopped listing the ten units as missing after 22:45, so they were most likely added to the tracker.

## The change
Same rule as `endpoint-source-new-units-20261228`: a unit on **neither** tracker tab is left out, the rest is read again from the same downloaded copy, and the unit is added back held (`not_on_2027_tracker`, no IP). In the field it reads unknown; in the shop it has no connection line, as every shop unit. At most 100 units and fewer than half the list. Any other tracker problem still refuses the whole read.

## Go live
Merge, then run the workflow **Deploy recorded cos-operations-pages patch** with `new-units-v175`. It refuses unless the live archive is still `dad48cbb`. Then record the new version and archive in a new `deployed-cos-operations-pages-v...` manifest and point `verify-deployed-function-digest.mjs` at it, or the nightly drift check goes red. Check: `select started_at,state,error_code from cos_fleet_board_private.runs order by 1 desc limit 5` reads completed.

## Rollback
The same workflow with `rollback-new-units-to-v175`.


## Also on 29 Dec: two tracker cells
2027 UNIT TRACKER, MHELP MATCH INDEX, H348 and H356 changed from `MHelpDesk verified asset transfer 2026-12-28 23:09 CT` to `MHelpDesk pull accepted 2026-12-28 16:43 CT` (James: "Yes", 6:07 AM CT). The reader needs one label on every row; the odd ones had stopped the board and the Sniper / CAM V checks since 05:10 UTC. Rollback: put the old text back in those two cells (this stops the board again).
