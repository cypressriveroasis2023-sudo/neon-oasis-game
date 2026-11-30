# Watchful setup check

Every camera on a unit has to prove it sends an event to Watchful before the unit goes live.
Built from James's spec "COS install checklist" v1.0 (2026-11-27). Lives inside Tech Check.

## How it works for the team

1. **Service, IT or the owner** taps **📡 Watchful setup check** on their home screen, then *Start a check on a unit*.
2. They find the unit. COS fills in what it already has on file (from `camera_devices`, i.e. VCC): the recorder
   model and each camera's model. The tech only confirms against the labels, or picks another model.
   A model not on the list is typed exactly as printed, with a photo of the label.
3. The checklist is built for those exact models. **▶ Do the next step** walks through it one step at a time:
   unit, recorder mail page, each channel or camera's event settings, physical checks, Watchful mapping.
   Steps marked *Standard unconfirmed* still count; *Pending standard* steps cannot be ticked and never block.
4. **Walk test**: Test mode on in Watchful (screenshot) → walk in front of each camera, enter the event time
   Watchful shows and screenshot it → Test mode off (screenshot). An event from before the last setting change
   does not count. After 3 tries with no event, the app points the tech back to that camera's settings.
5. **Send to the office.** IT or the owner (not the same person as the tech, unless the owner gives a reason)
   enters Watchful's "Cameras sending events X / Y" with a screenshot. X = Y = COS's camera count, or it goes back.
6. After sign-off the cameras are watched: **Quiet cameras** (IT and owner) imports Watchful's last-event list
   as CSV and shows Quiet / Never sent / Unknown / Going quiet soon / Not watched. No reading is *Unknown*; it
   is never shown as down. Shop / test / burn-in units are never quiet.

Rules nobody can skip are in the database, not the screens. Photos are re-drawn on the phone (drops GPS/EXIF)
and stored privately. Notes refuse anything that looks like an IP address, token or password.

## r5: Signal Jobs and the Daily Signal Check (spec COS_WATCHFUL_SETUP_SPEC r5, 11/29)

Built on top of everything above (no second system). **Not applied**: `../database-maintenance/watchful-signal-check-v2.sql`
(and its rollback) waits for James's go, and the screens need it: the button stays hidden until both changes answer.

- **Every touch opens a Signal Job** with its reason (install, move, swap, change, service, return from Shop, backfill,
  pickup) and the mHelp ticket. The reason decides the steps (spec §3); checklist items outside it start as "doesn't apply".
  Each GB-24 item is tagged with its r5 step (1-6, 10); step 7 (continuous recording + 1 minute of playback) is a new
  record per camera; a Move needs a screenshot of the old site no longer listing the unit; a Pickup is closed, never Live.
- **Walk test (8-9)**: a pass needs the Watchful alert ID (`A-` + digits), the screenshot and the "alert names this camera"
  tick, after steps 3-7 were last completed. After 3 tries: the camera's steps 3-5 and an event-log screenshot.
- **Proof**: every upload needs the "covered any password, token or IP" tick; the office checks every photo before sign-off.
  Unchecked photos block sign-off and never appear in the job PDF. Each photo carries its SHA-256 (its file name).
- **Nothing sets a unit Live** while any of that is missing: a trigger on `ws_installs` checks it whatever the path.
- **Daily Signal Check (S7)**: buckets X, D, A, B, C, E in the spec §8 order, units first. Reads only: InHand router state,
  mHelp placement, Watchful last events (CSV on S8 today; `public.ws_signal_api_import_v1` for an approved reader later,
  wrapped by `edge/signal-imports.js`, not deployed). Walk-test alerts count as events (`last_event_source`).
  **No cron job is added**: "Run the check now" on S7, and `public.ws_signal_scheduled_check_v1()` for a 7:00 AM job
  on a free minute once James says go.
- **Imports keep only allowlisted columns** (§14.4a). Serial-shaped names (2+ letters + 10+ digits, or any run of 10+
  digits) are blanked; rows with an IP are rejected; rejects are listed by row number and reason, never by value.

Tests: `tests/watchful-signal-sql.test.mjs` (spec §13 on the real files), `watchful-signal-model.test.mjs`,
`watchful-signal-rollback.test.mjs`, `watchful-signal-api.test.mjs`, `watchful-signal.browser.spec.mjs` (S3, S5, S6 PDF,
S7, S8, S9, S10 on a phone screen; `WS_SHOTS=dir`). Assemble with `node tech-checks/watchful-setup/tools/assemble-v2.mjs`.

## Files

| Path | What |
| --- | --- |
| `host.js` | The screens and the home-screen button (shown only once the database answers) |
| `client.js` | Calls to the database and photo uploads |
| `model.js` | Pure logic: prefill from COS, next step, Central time, CSV import (unit-tested) |
| `sql/10_rules.sql` | Tables and every rule |
| `sql/20_app_calls.sql` | The `public.ws_*_v1` calls the screens use, photo bucket, grants |
| `sql/30_catalog.sql` | Generated from `tools/model_catalog_v3.csv` by `tools/build_catalog.py` |
| `tools/assemble.mjs` | Builds `../database-maintenance/watchful-setup-check-v1.sql` (`--check` in CI) |
| `signal-model.js` | r5 pure logic: triggers, name scrubbing, import allowlists, the §8 table, the job PDF page |
| `sql-v2/40_signal_jobs.sql` | r5 jobs: trigger, ticket, step scope, step 7, alert ID, proof checks, the Live gate |
| `sql-v2/50_daily_check.sql` | r5 imports (allowlists, scrubbing) and the Daily Signal Check |
| `sql-v2/60_app_calls.sql` | r5 `public.ws_signal_*_v1` calls, missed-alarm packets, grants |
| `tools/assemble-v2.mjs` | Builds `watchful-signal-check-v2.sql` and its rollback (v1 bodies copied from `sql/`) |
| `edge/signal-imports.js` | §14.6 import route for an approved reader (not deployed) |

Tests: `tech-checks/operations/tests/watchful-setup-*.test.mjs` (spec section 8 on the real change file,
screen logic, rollback) and `watchful-setup.browser.spec.mjs` (the whole job on a phone screen against the
real rules; `WS_SHOTS=dir` saves screenshots). Local harness: `node tests/watchful-setup-e2e/server.mjs`,
then open `http://127.0.0.1:4180/?as=josh` (or `teddy`, `james`).

## Live test (safe, leaves nothing behind)

`tools/live-smoke.sql` runs the whole job on the live Tech Check database as the test accounts
("Test Service" does the steps, "Test IT" signs off) on SOLARSPOTTER 058, then rolls back. Run it as one batch;
the last result lists PASS/FAIL per step. First run 2026-11-28: 10 of 10 PASS, nothing left behind.

## Follow-ups (not in this change)

- A template/catalog editor screen (S8); today the owner fills placeholders with two SQL calls (see the db-change record).
- Fleet setup status (S6) and unit-card history (S5).
- Automatic Watchful last-event import and pre-filled walk-test times, if Watchful offers an API or export.
- The 7:00 AM in-app digest needs a cron job (`app_private.ws_build_digest()`), on a free minute, with James's go.
