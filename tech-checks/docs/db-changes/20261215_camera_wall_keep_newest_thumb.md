# Camera Wall: never throw away a camera's newest picture

## Cause and change

James asked on 15 Dec 2026 (6:55 AM CT) to check which wall tiles load and
which don't, and: "If trashing the old pics from the program is causing an
issue, solve it. Find a way to make this program for the video wall efficient".

Each camera's one-frame clip (`<id>.mp4`) is overwritten in place by every run,
and phones keep the JPEG they make from it as `thumbs/<id>-<picture time>.jpg`.
When a phone kept a JPEG, `thumb` removed every other JPEG of that camera. A
desk still holding a link from before a run decodes the new clip but sends it
under the old picture time. That removed the newer, correctly named JPEG, so
the camera had no current JPEG and every desk decoded it again. No camera was
in that state on the 15 Dec check (342 JPEGs, one per camera, all current), but
the race is real.

`cos-camera-wall` `thumb` now:

- refuses a JPEG (HTTP 409, nothing kept) when a newer JPEG of that camera is
  already kept;
- removes only JPEGs of that camera older than the one it keeps.

`read` signs its batches of 200 links at the same time instead of one after
another, so the wall list comes back sooner (it took 2.5 to 4.2 s).

## Verification

Logic check of the file-name filter (prefix search confirmed on
`storage.search` against the live bucket: `1-` returns only names starting
`1-`). Syntax check with esbuild. The client already treats a non-200 `thumb`
answer as "not kept" (`saveWallThumb` returns null).

No table, policy, cron, camera or device setting changes. No frontend change.

Deploy: a new `cos-camera-wall` loader pinned to the merged main commit.
Rollback: redeploy loader pin `6c3bde5df482a5ab5bb33b2df2d4d5ece97b23ef`.
