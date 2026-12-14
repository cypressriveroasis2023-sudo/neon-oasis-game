# Camera-card schedule verification and controls — 14 December 2026

## Problem and resulting behavior

The owner requested full COS card testing, starting with intrusion and light/sound schedules, and clearer camera settings. A Match run changed actual camera pages while Schedule vs Watchful still displayed an older cached camera plan. Independent reads confirmed the stale comparison. Some camera models report a sound week plan without an independent light week plan; that absence must remain unverified. Device-specific readings and operational evidence are retained in the owner's private verification report.

Camera settings now exposes separate light and sound weekly editors, explicit read times and partial-read warnings. It preserves unsaved drafts across refreshes, requires the original settings as an optimistic conflict guard, verifies the exact camera serial, durably saves the original page before PUT, and classifies only observed readback as verified. A lost response is unknown until a fresh GET resolves it. Switches, clips, counts, volume and unrelated actions are preserved. Undo uses the same conflict protection.

Match Watchful adds read-only Verify now, current-versus-Watchful schedules, and a shortcut to settings. Match keeps warning switches unchanged, holds malformed or unsupported plans and ambiguous per-period sound settings, reads both native and legacy schedules, and refreshes comparison records only from actual agreeing observations. Disabled detection, disarm overrides and unverified PTZ light plans stay visible. Undo survives a later no-op or reload through the latest recoverable run ID. A unit-level UI operation guard prevents simultaneous manual settings and Match operations.

The comparison SQL returns per-camera and per-site read times, honors disabled plans/days/slots, returns all relevant weekdays, handles an empty Watchful schedule correctly, and prevents the end of a day from spilling into minute 1441. Existing privileges remain unchanged.

## Scope

- Existing COS frontend and its committed `operations/dist`.
- Existing Tech Check project `goqrnolcvqnirjmzaeyk` functions `cos-camera-settings` and `cos-match-watchful`, preserving their existing authentication.
- Forward SQL: `20261214_schedule_comparison_verified.sql`; replacements of existing functions only, no new inventory data or cron jobs.
- No customer messages, Watchful schedule changes, alarm triggers, or camera settings writes are part of the read-only production checks.

## Validation and limits

- Actual request handlers tested with all external I/O mocked: serial/role/target protection, backup failure, concurrent changes, accepted/lost/rejected PUT responses, exact readback, comparison storage failure, partial restoration, and missing warning plans.
- PostgreSQL function bodies executed with synthetic records in PGlite, including permissions and history/Undo lookup.
- Real built UI exercised on 390/1024/1440 layouts against mocked services; broader card regressions include camera settings, schedules, recording/SD, connection, router, power and navigation.
- Read-only production previews prove reported schedules; they do not prove physical light/speaker activation or delivery of an alarm clip to Watchful.
- An unlinked unit correctly refuses a normal Match request. No guessed customer association is created. A controlled physical test needs a verified dedicated test-site binding and confirmed test mode.

## Release order and rollback

Apply the forward SQL after its runtime tests pass; deploy both function directories with their existing `verify_jwt:false` and unchanged in-function authorization; publish the committed frontend build. Re-read the deployed code and verify the public build hashes, then run a read-only preview and check actual comparison timestamps.

Rollback: restore the two Edge Function directories from baseline commit `6d3af99983b0436124c5068bfd77e4c423bb42c7`, revert the frontend/build commit, and use the rollback instructions in the SQL record to restore the prior four database function definitions. Retain all saved originals and audit/run records. Rolling back software does not restore a camera setting; camera restoration must use its saved original and a fresh conflict-checked read.
