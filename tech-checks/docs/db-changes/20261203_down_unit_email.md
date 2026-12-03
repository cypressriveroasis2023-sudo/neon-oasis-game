# Down-unit emails: change record and runbook (NOT_APPLIED)

Status: **DRY RUN, live since Thu 3 Dec 2026 ~4:55 PM CT** (James: "GO … send these downed units to my email first … then after 7 days we send them to customers").

- **Applied:** Operations migration `cos_down_email_roster_v1` and Tech Check migration `cos_down_email_v1`.
- **Deployed:** `cos-down-unit-roster` v1 (Operations) and `cos-down-unit-email` v1 (Tech Check). Both are verify_jwt off, with loaders pinned to commit `78d27cf`.
- **Config:** `mode = 'dry_run'`, so every email goes to jmartin@ only. `att_contact` is set; `office_phone` is not set.
- **Cron:** job 22 `cos-down-unit-email` runs `* * * * *`. Job 23 `cos-down-unit-email-summary` runs `26 13 * * *` (7:26 AM CST) and emails James the rolling 7-day summary.
- **First run:**
  - 138 units up; 10 already down when first seen (baseline, no email): Sniper 168, 227, 302, 304, Spotter 183, 258, 264, 273, 312, Solar Spotter 059.
  - 5 field units not watched (no Tech Check record).
  - Gmail send confirmed (summary message `1a23e1c645a5686e`).
- **Ticket census ON** since ~23:10 UTC (James: "ticket go"): cron job 24, `25,55`. A unit's tickets count as known only after the census has read that unit's own list (2 units per run, a full pass in about 4.5 days). Until then, the unit's 110 customer email is held, and James gets the note with the exact customer email inside.
- **Tickets are checked first** (James, 17:03 CT: "always need to check mhelp tickets before it has an issue"; `20261203_down_unit_email_ticket_first_v3.sql`):
  - The census reads from a queue: units about to be emailed first, then every field unit in rotation (the 91 missing from `links` included).
  - A customer email goes only after a read of that unit's own mHelp tickets made after it went down.
  - It waits quietly up to 60 minutes. After that, James gets a held note with the email inside.
- **Going live** is `update app_private.down_email_config set mode = 'live' … where singleton;`, only on James's separate go after the week (about Thu 10 Dec).
Built to "Down-unit emails: build spec for Claude" (James's decisions, Thu 3 Dec 2026).

## What it does

- **Who** (`rules.ts` `routeFor`):
  - 110 units (proven or presumed): the contact-card email(s), comma-split, IT in Cc.
  - Solar units: IT, James on Bcc. Never the customer.
  - Ambiguous units, and 110 units with no usable email: IT, James on Bcc.
  - AT&T: only the one person James named (`att_contact` in config). Never the two shared card addresses. Until it's set, AT&T goes to IT and James as "no customer email".
- **Down** (`run.ts`):
  - The first time Tech Check shows every camera of a unit offline (fresh reading under 45 min), the cloud checks its IP: a TCP connect to 443, then 80.
  - It checks again 5 minutes later. The unit is down only if both checks get no answer.
  - Any answer means no email. A refused connection counts as an answer (`refused_counts_as_answer`).
  - A check that errors, a missing IP, or cameras that disagree on the IP is **Unknown**, never down.
  - A unit the cloud hasn't reached in 7 days (firewall) is Unknown too. A background check reaches each unit showing up about every 6 h, so the dry run can list those units.
  - A unit already offline the first time it's seen is never emailed (`baseline_down`).
- **Hours:** customer emails go 7 AM–7 PM CT every day. A drop outside those hours is held, then re-checked at 7 AM and sent only if the unit still gets no answer. IT and James emails go 24/7.
- **Tickets:** an open service ticket for the unit, opened in the last 7 days, holds the customer email; IT and James get a note instead.
  - With no current ticket data, the customer email is also held (`ticket_unknown_policy: 'hold'`).
  - An open pickup or swap ticket takes the unit out of scope.
- **One email per outage.** A unit that answers again gets a back-online email to the same recipients. A new outage starts only after that.
- **More than 10 customer emails in one run:** none are sent, and James gets an alert.
- **Modes:** `off` → `dry_run` (every email goes only to James, with "[DRY RUN would send to: …]" in the subject) → `live`.
- **Audit:** `app_private.down_email_log` records every check, decision and email. `down_email_outages` has one row per outage, and `down_email_sends` makes each email go once.
- **Security:** never signs in to anything. No IP, SIM or IMEI number, gate code or password goes in an email (`assertClean`).

## Files

- `tech-checks/supabase/functions/cos-down-unit-email/`: Tech Check function: `rules.ts`, `run.ts`, `index.ts`, `serve.ts` (entry).
- `tech-checks/supabase/functions/cos-down-unit-roster/`: Operations function, read-only: the mHelp units and stands, contact cards and ticket census rows.
- `tech-checks/supabase/functions/cos-vendor-request/templates.ts`: `SIGNATURE` is now exported (one word), so the signature appears once.
- `20261203_down_unit_email_techcheck.sql` and its `_rollback.sql`.
- `20261203_down_unit_email_operations.sql`.
- Tests: `tech-checks/operations/tests/down-unit-email.test.mjs` (24 tests, including the Tech Check SQL run twice in PGlite).

## Rollout (each line is its own go)

1. **QA** (Felix) on the draft PR head.
2. **Apply and deploy, mode stays `off`:**
   - Operations: apply `…_operations_NOT_APPLIED.sql`, then deploy `cos-down-unit-roster` (verify_jwt off, entry `serve.ts`).
   - Tech Check: apply `…_techcheck_NOT_APPLIED.sql`, then deploy `cos-down-unit-email` (verify_jwt off, entry `serve.ts`).
   - Rename the applied files without `_NOT_APPLIED` and note the md5s.
3. **Ticket census on** (needed before any customer email can go, because of the hold rule):
   - Schedule the existing read-only `cos-mhelp-ticket-census` (Operations) as its own change.
   - Until it has data, every 110 email is held and IT and James are told.
4. **Config at apply time** (kept out of the repo):

   ```sql
   update app_private.down_email_config set settings = settings || jsonb_build_object('att_contact', '<the AT&T address James named>'), updated_at = now(), updated_by = 'James go' where singleton;
   ```

   Optional: `office_phone`. Until it's set, the email says "call our office at the number below", and the signature carries the office line.
5. **Dry run, 7 days:**
   - Schedule cron job 22 (and the Monday summary) from the commented block in the Tech Check SQL.
   - Then: `update app_private.down_email_config set mode = 'dry_run' … where singleton;`
   - Only James receives email.
6. **James reviews the summary.** Fix classes with `class_overrides` (for example `{"SPOTTER:230": "solar"}`) and fix contacts.
7. **Live, on James's separate go:** `update app_private.down_email_config set mode = 'live' … where singleton;`

**Rollback:** `20261203_down_unit_email_techcheck_rollback.sql`. It unschedules the jobs and sets the mode to `off`; the tables stay for the audit.

## Checked against live data (read-only, 3 Dec ~4:30 PM CT)

- The classifier on the active mHelp upload gives the design's numbers:
  - 110 proven 9, presumed 70, solar 68 (49 Solar Spotters plus 19 on solar stands), ambiguous 7.
  - The ambiguous units are Clinton Dr Spotter 180, 184, 285, 286, 293 and Bristol Friendswood Spotter 230, 294.
- Unit names match Tech Check, except: Spotter 052, Spotter 088, Spotter 305, Spotter 298 HDC2S and Spotter 023 (Solar Compatible).
  - These have no matching active Tech Check record, so they are out of scope ("not watched") and listed in the summary.
  - Tech Check's "SOLARSPOTTER 254/285/310" are matched to mHelp's Spotter 254/285/310 (Solar Compatible).
- `census_mhelp_ticket`: 0 rows (see step 3).
