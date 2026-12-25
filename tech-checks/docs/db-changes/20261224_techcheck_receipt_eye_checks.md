# 2026-12-24 — On a receipt, Service answers what eyes can see

Status: **APPLIED** 24 Dec 2026 ~19:35 UTC (migration `techcheck_receipt_eye_checks_v1`), on James's 'a' (1:33 PM CT). Screens: #1015.

Project: Tech Check `goqrnolcvqnirjmzaeyk`
SQL: `tech-checks/database-maintenance/techcheck-receipt-eye-checks-v1.sql`
Screens: `tech-checks/transfers/desk.js`, `phone-guide.js`, `model.js` (`RECEIPT_EYE_CHECKS`)

## Why

James, 24 Dec 2026: "I need a perfect flow back and forth that makes it easy for the techs to do their jobs."
Since 25 Nov a Service receipt had to answer IT's whole bench checklist again: 11 lines for a Sniper install,
29 for a Helios, including things nobody can see at the tailgate. IT already signs every one of them at
checkout, and the database refuses a checkout with any of them failed.

## What changes

`app_private.submit_techcheck_transfer_v2`, receipt branch only. For every unit Service received, a receipt is
accepted when two answers are given, Pass or Problem:

| Key | Question on the screen |
| --- | --- |
| `number_matches` | Does the unit say Sniper 001? |
| `no_damage` | Is it free of damage? |

A Problem is saved as a difference (`check:number_matches` / `check:no_damage`), the handoff goes to IT / Owner
review, and Notes must say what is wrong: the same as a failed check today. SIMs, batteries and parts are still
compared with what IT sent.

A phone still on the older screen sends IT's whole list and no eye answers; that receipt is checked the old
way, unchanged. Nothing else in the function changes: checkout, check-in, cancel, photos, signatures and the
note rule are as they were. No table, trigger, cron job or edge function changes. The signed PDF prints the two
answers like any other check ("number matches: PASS").

Screens on a phone, an install: 16 steps before, 7 after (the list, two things to look at, the photo, a note,
the signature, a last look). Sniper truck stock: 11 before, 6 after.

## Order

**SQL first, then the screens.** The SQL accepts both the old and the new receipt, so it is safe alone. The new
screen sends only the two answers, so before the SQL it would be refused with "Answer every check".

## Guards

Edits the live text in place: md5 of `pg_get_functiondef` must be `34eda296fd728d455244c7337f01c6b3`
(checked live 24 Dec 18:00 UTC; the test database built from the repo's own files has the same md5), and the
anchor must be found exactly once. Re-running is a no-op (marker `TC_RECEIPT_EYE_CHECKS_V1`). The definition
before the change is saved in `app_private.techcheck_receipt_eye_checks_backup_v1`.

## Tests

`operations/tests/transfer.browser.spec.mjs` (the two answers accepted; the whole list from an older phone still
accepted; one answer alone, or a word in place of Pass / Problem, refused; a Problem with no note refused),
`guided-trail`, `handoff-sheet`, `tech-check-one-look.test.mjs` (the same words as a truck-to-truck move).

## Note for the held placement-review package

`tech-checks/operations/transfer-placement-review/` replaces this same function. Before it is ever applied it
must carry the `TC_RECEIPT_EYE_CHECKS_V1` block too.

## Not in it

The nightly handoff self-test (job 25) sends the whole list on its receipt step, which stays valid; a step for
the two-answer receipt is worth adding once this is live.

## Rollback

Publish the older screens first (revert the PR), then:

```sql
do $$ begin execute (select definition from app_private.techcheck_receipt_eye_checks_backup_v1 where fn='submit_techcheck_transfer_v2'); end $$;
```
