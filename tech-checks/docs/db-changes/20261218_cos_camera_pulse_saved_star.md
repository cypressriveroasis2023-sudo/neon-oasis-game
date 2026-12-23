# cos-camera-pulse uses the saved Star4Live status on its scheduled run (18-19 Dec 2026)

**Why.** The minute run (cron job 54) signed in to Star4Live and listed the whole account every minute. About half
the runs came back with no complete list (every row `star:'unknown'`), so cameras had no cloud vote and, under the
two-vote rule (#912), most of the board read Unknown (James, 7:20 PM CT: 12 Up, 166 Unknown). #918 / #920 covered it
in the board; this fixes the source.

**Change (`index.ts` `provider`).** A scheduled run takes each camera's Star4Live status from `camera_devices`
(`source_status`, written by `camera-provider-reconcile` from its whole-account read every 15 minutes) when
`source_metadata.syncedAt` is under 20 minutes old; older or missing reads stay `unknown`. A one-unit check (Refresh)
still asks Star4Live live and falls back to the saved status. No sign-in every minute any more. No table, cron or
secret change; still read only toward Star4Live.

**Deploy.** Deployed directly as three files (`index.ts` importing `./recheck.ts`, `recheck.ts` = repo
`cos-camera-recheck/recheck.ts`, unchanged since 16 Dec; `renewal.ts`), the same shape as v4.
**Rollback:** redeploy v4 (the same three files with `index.ts` from commit `c619a304`).
