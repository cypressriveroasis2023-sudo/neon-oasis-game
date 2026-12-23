# Star4Live sign-in retried in camera-provider-reconcile (18 Dec 2026)

**Why.** At 14:18 UTC (8:18 AM CT) the Vigilant run of `camera-provider-reconcile` (cron job 4) answered 500
`Star4Live login succeeded but no token was returned`. Star4Live answered the token request without a token once.
Nothing else failed: the 14:03 run before and the 14:33 run after both read the whole account (331/334 online).
Because the board treats a Star4Live reading over 20 minutes old as Unknown and the job runs every 15 minutes,
that one miss showed James 152 units Unknown and 37 Up on his phone at 8:30 AM. It was the only such failure in
the previous 6 hours (23 good runs).

**Change.** `starInventory()` asks for the token up to three times (waits 3 s, then 6 s), and gives up with the same
error as before only after the third answer. Nothing else in the function changed; it stays read-only toward
Star4Live. No database, cron, secret or audit-action change.

**Deploy.** Tech Check `camera-provider-reconcile` is a one-line loader pinned to a commit. The new loader is pinned
to the merge of this change (see the CLAUDE.md log line).

**Rollback.** Redeploy the previous loader, pinned to
`c4f42b5a4adc472e19201fb00aa35b10c23f6cb9` (`tech-checks/supabase/functions/camera-provider-reconcile/index.ts`).
