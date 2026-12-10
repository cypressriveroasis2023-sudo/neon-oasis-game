# Watchful vAlarm read-only replay pilot (not deployable)
 
No production code, connection, schema or credentials. Run from `tech-checks/operations`:
 
`node --import tsx --test tests/valarm-replay-pilot.test.mjs tests/valarm-preview.test.mjs`
 
Offline pipeline: trusted Gmail envelope → existing `parseValarm` →
`replayValarmPilot` with exact verified binding + fresh Field inventory → JSON
checkpoint + sanitized card evidence. Replaying or restarting does not clear a
failure; only a distinct, newer Watchful-reported transition on that exact
channel can change it. Same-time disagreement shows Not verified. Recorder and
camera outcomes stay independent. An unbound or invalid identity is omitted and
the card must render its normal Not verified state. No email, live-feed probe,
Fleet status change, monitor command, UI hookup or automated action.
 
## Production handoff, not implemented
 
- **Reader:** A server-owned worker with Gmail `gmail.readonly`, dedicated to the
  exact vAlarm mailbox, verified by its account profile. Dot's connected account
  is a discovery source, not app credentials. Do not use James's send-side
  `TECHCHECK_GOOGLE_*` configuration or the dry-run outbound job and do not
  forward messages into the application. Fetch actual messages and provider
  envelope directly; isolate all body/header handling from client code.
- **Schedule:** Start with a 5-minute private worker poll and configurable bounded
  catchup. Reuse the established scheduler/runtime pattern, not its cron job,
  secret, or automatic email side effects. Store one monotonic cursor in private
  server storage, drain all pages before advancement, and commit checkpoint with
  the database transaction. Distinguish an incomplete read from a successful
  poll without events; on a lost cursor, use bounded overlapping replay and
  mark the feed unverified until complete. No direct browser mailbox access.
- **Identity:** Verify one exact Watchful device UUID and channel UUID against
  current authorized equipment evidence, mHelp Product ID and stable COS UUID.
  Bind the current Field stint using an authoritative effective timestamp and
  retain source and verifier in private data. Explicitly verify channel number;
  never map by label, IP, order in message, or stale serial alone. Missing
  Field-stint/effective-time evidence or duplicate identities block the pilot.
- **Storage and serving:** A private service-only checkpoint and binding store;
  atomic compare/commit by mail stream with replay-safe identity and time. No
  raw email storage in this design. A protected existing app role's read route
  can return only exact-product channel label, reported transition and timestamp.
  Exclude ambiguous, stale and moved-to-Shop items from that projection. Do not
  grant browser direct table access. The checkpoint (private provider IDs) is
  never a response field.
- **Verification:** Prove a full synthetic mailbox-to-card replay on the approved
  staging platform including auth, duplicate/late/conflicting alerts, mixed
  channel and recorder events, cursor failure, unbound IDs, field exit/re-entry
  and no side effects. Then permit one verified read-only product pilot and
  ensure an alert cannot be displayed as confirmed live video. This harness uses
  proposed 15-minute feed, 24-hour event, and seven-day binding freshness windows;
  they are not operational SLAs or claims about current provider health.
