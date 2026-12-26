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
   jobs, as a phone notification, never a text. Up for an hour = COS closes it. Taken off by the Owner = stays off for that
   outage. Marked done but still down two hours later = opened again. Compared with the live Board 26 Dec 3:45 PM: the same
   five units. Reconeyez units are not in it. Independent of the paused down-unit emails.
3. **Truck count reminders** (same SQL; cron `truck-count-remind` `42 12-15 * * 1-5`, no function). One notice per tech each
   workday from 7 AM Central until counted, through `techcheck-handoff-notify`: phone notification, then a text after 15
   minutes only if Tech Check was not opened and a number is saved.
4. Alonzo Parker's password: nothing to build. `must_change_password` is already on and he has never signed in.

`techcheck_notices.kind` gains `count` and `job`: a later replace of that check must keep them.

Order on his go: Operations SQL, once, cron; Tech Check SQL; functions `cos-work-desk`, `techcheck-handoff-notify`,
`cos-down-jobs`; crons; merge. `cos-work-desk` names the new columns, so the SQL goes first.
Rollback: at the end of each SQL file.
Tests: `cos-does-it-sql.test.mjs`, `cos-down-jobs/tickets_test.mjs`, `needs-you`, `work-desk` (unit and browser, 3 widths).
