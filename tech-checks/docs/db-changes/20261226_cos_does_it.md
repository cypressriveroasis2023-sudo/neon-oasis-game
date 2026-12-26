# COS does it: hand placements, down-unit jobs, truck reminders (26 Dec 2026)

Status: **NOT APPLIED, NOT DEPLOYED.** Built on James's "Do it all" (3:42 PM CT); he sees it first, then says go.

1. **Field or Shop** (Operations, `operations/db/hand-placement-follow.sql`, then `hand-placement-follow-once.sql`, then cron
   `cos-hand-placement-follow` `11,26,41,56 * * * *`). A placement set by hand is cleared once mHelp agrees with it, so the
   unit follows mHelp when it is next moved. One append-only `clear` row per unit by "COS (automatic)". A hand placement mHelp
   never agreed with is left alone and shown on Needs you. Solar Spotter 044: set Shop 11 Dec, mHelp Shop 14 Dec, mHelp Field
   (Clark Construction) 24 Dec, still Shop on the Board.
2. **Down-unit jobs** (Tech Check, `database-maintenance/cos-down-jobs-v1.sql`, function `cos-down-jobs`, cron every 15 min).
   Field unit, every camera off by a current reading, two hours. An open mHelp ticket = no job, listed in Jobs and POs. Not
   read since it went down = wait for the ticket census, four hours at most. The job goes to the IT tech with the fewest open
   jobs, as a phone notification, never a text. Up for an hour = the job says so; it stays open. Taken off by the Owner = stays off for that
   outage. Closed but still down two hours later = opened again.
   **COS closes the jobs** (James, 4:00 PM CT: "I want you to look and close it", "be accurate"; "A" at 4:06 PM), by
   `database-maintenance/cos-job-review-v1.sql`, cron `cos-job-review` `*/5 * * * *`, for every IT job:
   - Closed only when the tech tapped Done, the notes say what was wrong and what was done (two boxes; "fixed it, all good"
     is refused on the page and in the database), and every camera on the unit has read online for an hour. A recorder's
     cameras 2 to 4 count by their own pictures. An open port alone is not online.
   - Notes missing: one reminder per tech each workday from 4 PM, notification then text (kind `notes`, opens My work).
   - Still off two hours after Done: back to the tech, once.
   - James is asked (Needs you) only after two unanswered reminders, a second disagreement, a day without a steady reading,
     or when COS cannot check it: no unit on the job, a Recon, or a unit not in the field. COS never closes those.
   - Every close keeps its reason (`review_note`); the Owner can open a job again (`job_reopen`), and it then needs a new report.
   Live reading 26 Dec 4:15 PM (read only): 168 of 189 Field units could be proven online, 5 fully down, the rest unclear.
   mHelp tickets are still closed in mHelp by a person; COS does not write there. Compared with the live Board 26 Dec 3:45 PM: the same
   five units. Reconeyez units are not in it. Independent of the paused down-unit emails.
3. **Truck count reminders** (same SQL; cron `truck-count-remind` `42 12-15 * * 1-5`, no function). One notice per tech each
   workday from 7 AM Central until counted, through `techcheck-handoff-notify`: phone notification, then a text after 15
   minutes only if Tech Check was not opened and a number is saved.
4. Alonzo Parker's password: nothing to build. `must_change_password` is already on and he has never signed in.

`techcheck_notices.kind` gains `count`, `job` and `notes`: a later replace of that check must keep them.

Order on his go: Operations SQL, once, cron; Tech Check SQL (`cos-down-jobs-v1.sql`, then `cos-job-review-v1.sql`); functions `cos-work-desk`, `techcheck-handoff-notify`,
`cos-down-jobs`; crons; merge. `cos-work-desk` names the new columns, so the SQL goes first.
Rollback: at the end of each SQL file.
Tests: `cos-does-it-sql.test.mjs`, `cos-down-jobs/tickets_test.mjs`, `needs-you`, `work-desk` (unit and browser, 3 widths).
