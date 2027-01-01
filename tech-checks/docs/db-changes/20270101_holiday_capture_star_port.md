# Holiday camera writer: Star4Live's port when the name's port holds another camera

2027-01-01. James Martin: "B" (7:36 AM CT), fix the holiday switch itself; deploy after the New Year run ends (retries through Jan 6).

**Not deployed.** No database, cron or screen change.

## Why
SS HYBRID 252 "CAM 3" was held on every New Year apply run: the writer reads the port from the camera number in the COS name (CAM 3 = 1600), and that port answered with a camera that is in neither COS nor Star4Live. Star4Live shows the camera on file online at local address .17 (port 1700).

## What changes
`holiday-schedule-window`: new `address.ts` (the address rules, moved out of `index.ts` unchanged, plus `starPort`). In `capture`, a serial mismatch at the name's port is followed by ONE try at the port Star4Live's local address gives (192.168.10.14-17 = 1400-1700). It is used only when that camera reports COS's serial; otherwise the camera is held as before and the message names both ports. Nothing else changes: a camera with a saved original uses its saved address.

## Deploy (after Jan 6, on James's go)
Loader pinned to the merge commit (it now imports `./address.ts` and `./due.ts`). Then one check-only apply run.

## Rollback
The loader pinned to `8f6e618` (v14's pin `fa94694c` for the due-time fix: use the pin live at deploy time).

## Not proven
Not run against a real camera. The Deno type check could not run here (jsr.io is not reachable from the workspace). Tests: `address_test.mjs` (3), `due_test.mjs` (7), `node --experimental-strip-types --test`.
