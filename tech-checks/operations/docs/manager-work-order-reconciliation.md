# Manager work-order reconciliation (first read-only increment)

Goal: use the existing Manager view as the operations queue. mHelpDesk retains ownership of work orders and billing state; Tech Check retains equipment and receipt evidence. No parallel job records, auto-closeouts, or new write permissions.

## What changes
- The existing schedule worker reads the mHelpDesk status dictionary through its existing shared request budget, once per nonempty refresh, and attaches a small canonical status to each projected appointment. A missing/invalid status dictionary, missing ticket, or unknown status is never interpreted as completion.
- Manager phone and desktop reuse the same cached day and pure model. Duplicate appointments for the same exact work order produce one row; conflicting site/type/status is unverified. No name-based equipment matching. A truck record is shown only with the same exact work-order number and current manager day; it is not a certificate or dispatch approval.
- Ready for Ops Review, Ready for Billing and Closed remain distinct. A completed job type or past appointment never certifies cameras, recording, equipment placement, or customer billing.
- Older cached rows remain readable but their new status is unverified. Stale, failed or wrong-date cache is called out, not a green board.
- Existing wall TV schedule, owner permissions, customer messaging, and all MHelp mutations stay unchanged. The cache read includes scheduled appointments only, not unscheduled/backlog tickets.

## Release and live pilot
1. Verify exact-head checks; no merge/publish until applicable release authorization.
2. Release the existing schedule worker through the authorized route (no schema change); validate refresh success, dictionary lookup against actual mHelp labels, shared request budget and saved job projection.
3. Validate one exact current-day Ready for Ops Review ticket, one Ready for Billing ticket and one Closed ticket by independent MHelp readback. Compare the Manager phone/desktop view to the source; never change a ticket just to test.
4. Use real next-day appointments and fail closed if a job is not on the schedule or if a provider read is incomplete.
5. Next increment: extend to unscheduled open jobs through authorized bounded ticket census, attach exact job/asset custody and dated one-time IT shelf certification with per-camera SD capacity and recording/playback evidence. Do not require repeat IT tests for unchanged certified stock. Existing shelf/handoff records cannot be interpreted as new per-camera certification without the evidence. Then add documented receipt/PO exceptions and closeout evidence after verifying source access. Keep Ramp accounting details private to authorized owner.
