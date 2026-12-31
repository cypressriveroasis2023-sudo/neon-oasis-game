# Match Watchful for recorder units (cameras behind an NVR)

James, 31 Dec 2026, 4:10 PM CT: "we need to fix the 'match watchful' so it works with all the cameras on an nvr or we make
it to where we can click it and it will do one at a time on the recorder"; 4:51 PM CT: "yes go" (build now, the deploy
waits for his go).

Why: Match Watchful only worked on single Alibi cameras. A unit whose cameras sit behind an ALI-NR / ALI-HR recorder
(most Spotters, e.g. Spotter 283 at Weisinger Parkway) answered "COS has no Alibi cameras", which is what James hit.

## What changes (function and screens only)

No table, SQL function, cron job, secret or audit action. `cos-match-watchful` gets a new file `recorder.ts`; `index.ts`
sends a unit whose only cameras are behind a recorder (or the undo of such a run) there.

- Per recorder: one sign-in with the one saved password COS knows it takes (`camera_login_hints`), never a list.
  A refusal is logged in the camera settings log as setting `login`; the next press waits an hour; after three refusals
  in 20 hours (that log plus the holiday writers' `login_failed` events) COS does not try again.
- Recorder serial checked against COS; each channel's camera serial read before the write and checked after.
- Per channel, one at a time: `Channels/N/Smart/IntrusionDetection/WeekPlan` (the page the holiday writer has written on
  these recorders since 10 Dec). Monday to Sunday are set to the site's regular Watchful armed hours; the holiday day
  (ID 8) and the top level are kept; each new slot copies the day's first slot (ArmingType). At most 4 blocks a day; a
  Watchful day with no armed time is held (COS has not seen a recorder take an empty day).
- Saved first in `app_private.match_watchful_runs` (channel ids are `1000000 + recorder id x 100 + channel`, the same
  numbering the recorder pictures use), written, read back, logged as setting `intrusionPlan chN`. Undo restores only
  where the channel still holds what Match wrote and the same camera is on it.
- Light and sound (`.../LinkageActions`) are read and described on the card, never written.
- Holiday: every channel of a unit whose holiday window runs, or a channel on its 24-hour plan, is left alone without
  signing in (same rule as the cameras).
- Fence: GET only the recorder's DeviceInfo, channel list, channel DeviceInfo, WeekPlan and LinkageActions; PUT only the
  login and a channel WeekPlan; only to that recorder's address and port.
- `preview` / `apply` take an optional `channel` (1-32): one camera of the recorder.

Card (`boardMatch.ts`, phone and desk): a recorder answer lists each camera with **Match this camera only** (until it
matches); the gold Match Watchful still does every camera, one at a time; light and sound read "left as they are on the
recorder". Client `matchWatchfulChannel`, hook `match.applyChannel`.

Not covered: a unit with both single cameras and a recorder still matches only the single cameras.

## Release (on James's go)

1. Merge the PR.
2. Deploy `cos-match-watchful` v15 as a one-line loader pinned to the merge commit (verify_jwt off), record in
   `tech-checks/docs/cos-match-watchful-v15-entry/index.ts`. It now imports `./recorder.ts`.
3. Check: no sign-in answers 401; Verify now on a recorder unit that is not on a holiday reads its channels.

## Rollback

Redeploy the v14 loader pinned to `582d8fab2e8816ef1498956c55a81919f65fb4ae`, then revert the merge. Any channel changed
by a v15 press can be put back first with Undo on its card (the run is saved).

Tests: `cos-match-watchful/index_test.mjs` (+7 recorder tests, 94), `match-watchful.test.mjs` (+1),
`camera-schedule-cards.browser.spec.mjs` (+1 at 3 widths). `operations/dist` rebuilt.
