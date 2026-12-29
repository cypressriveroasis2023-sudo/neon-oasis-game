# MHELP MATCH INDEX column H can no longer stop the Fleet board or the Sniper / CAM V checks

James 29 Dec 2026 12:20 PM CT: "Fix it to where it's never going to have an issue … for sniper." No SQL, cron, screen or tracker change.

## What kept happening
The 2027 tracker reader needs one label in MHELP MATCH INDEX column H on every row and refuses the whole tracker otherwise. Edits for swaps gave rows their own label three times in two days (28 Dec 05:10 UTC, H348 / H356; 29 Dec 16:55 UTC, H50 / H363 / H379). Each time the saved Fleet board failed every run (`source_read_failed`) and every Sniper / CAM V was held until the cells were put back by hand.

## The change, in both readers
In the downloaded copy, before the unchanged reader sees it, column H is made the same on every row: the valid label most rows carry, on every row that has a unit; nothing on a row with no unit. Logged when it changes anything. No valid label anywhere: nothing changed, refused as before. Every identity, placement, customer and IP check is unchanged.

- `cos-sheets-placement-publish` (`/endpoint-source`): `docs/endpoint-source-tracker-labels-20261229/`, loader pinned to the merge commit. Rollback: the v30 loader (`endpoint-source-new-units-20261228` at `de37394`).
- `cos-operations-pages` (saved Fleet board): `.github/function-patches/cos-operations-pages/tracker-labels-v176.json` = new-units-v175 plus the same step, deployed by the workflow **Deploy recorded cos-operations-pages patch**; it refuses unless live is archive `b63a7966` (v176). Rollback: the same workflow with `rollback-tracker-labels-to-v176`. After deploy, record the new version and archive in a new `deployed-cos-operations-pages-v...` manifest and point `verify-deployed-function-digest.mjs` at it.

Check: `select started_at,state,error_code from cos_fleet_board_private.runs order by 1 desc limit 5` reads completed, and the sweep publishes about 35 of 45.

Tests: `operations/tests/endpoint-source-tracker-labels.test.mjs`, `operations/tests/fleet-board-tracker-labels.test.mjs`.
