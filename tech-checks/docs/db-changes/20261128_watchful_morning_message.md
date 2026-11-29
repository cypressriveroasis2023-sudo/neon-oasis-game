# Watchful setup check: the 7 AM message (2026-11-28)

**Status: APPLIED 2026-11-29 ~01:52 UTC (19:52 CT 28 Nov), James's go** (migration `watchful_morning_message_v1`, the file as merged in #629). Tech Check `goqrnolcvqnirjmzaeyk`.
Checked after: hooked on both answers of `cos_router_down_alerts_v1`; both functions service_role only; camera sweep watchdog `ok`.

- Change: `tech-checks/database-maintenance/watchful-morning-message-v1.sql`
- Rollback: `tech-checks/database-maintenance/watchful-morning-message-v1-rollback.sql`
- Test: `tech-checks/operations/tests/watchful-morning-message.test.mjs`

## What it does

Once a day, on the first run of the router-down alert job (cron job 16, `:11` / `:41`) at or after 07:00 Central
(the Watchful setup check's own `digest_time`), it saves the day's digest and, **only when there is something to act
on**, sends Owner + IT one message (phone push and in-app), for example:

> **Watchful this morning: 3 quiet cameras** — 3 cameras have sent Watchful nothing lately: Spotter 236 ch1 (9 days), …
> 1 setup check is waiting for the office to sign off. Open Tech Check > Watchful setup check.

It covers quiet cameras (worst five by name), cameras that never sent an event, cameras that cannot be judged because
the Watchful last-event list is not current (never called offline), checks waiting for office sign-off, and checks sent
back to the tech. Nothing to act on: no message.

## How it is wired

- New `public.ws_morning_alerts_v1(timestamptz)` and `public.ws_morning_alerts_safe_v1()` (service_role only), state in
  `app_private.ws_morning_watch` (one row: the Central day it last ran).
- `cos_router_down_alerts_v1` (anchored edit, the same way as the camera-check alert): `ws_morning_alerts_safe_v1()` is
  appended after `cos_sweep_watchdog_alerts_safe_v1()` on both of its answers. The safe wrapper swallows errors, so a
  fault here never stops router alerts. A later replace of `cos_router_down_alerts_v1` must keep that call.
- No new cron job, no edge function change, no audit row, no camera, unit or check is changed.

## Checked

- Copy of the database (PGlite): silent before 07:00; silent and once-a-day when there is nothing to act on; a message
  to Owner + IT (not Service) the next morning; applying twice changes nothing; the rollback unhooks it and leaves the
  camera-check alert and the router job working.
- Live Tech Check, inside a transaction that was rolled back (2026-11-29 00:02 UTC): hooked on both answers; tonight's
  answer is no message (no camera is on the Watchful list yet). Afterwards: no `ws_morning` function, table or hook left.
