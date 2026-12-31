# Vacation PO automation — isolated policy rehearsal (DRAFT / OFF)
**Not an operational release.** The new module is not imported by cos-work-desk or by any timer,
UI, database migration or Edge Function loader. It cannot allocate a real number, write Sheets,
text a staff member, purchase goods or approve payment. Tests use fabricated identities and numbers.
The existing Owner button still follows the older allocator; it must not be used until numbers are reconciled.

## Owner-approved scope
Jan. 4–8, 2027, Central workdays only; $250 maximum per routine job-material request,
$500 total per technician per Central workday, all-in estimated cost including fees, shipping and tax.
Count both issued and unresolved reserved amounts, including manually issued POs. No split requests.
These limits are not approval to place orders, pay invoices, authorize Ramp charges, or send vendor email.
Exclude fuel/diesel/DEF, meals/per diem/hotel and other no-PO expenses; formal vendor orders/nonroutine costs are review-only.
Owner must review the exact staff, vendor and routine-material catalog before any enablement. Unknown/test identities hold.

## Observed existing system and blockers
- Existing cos-work-desk API accepts only vendor/what/amount_limit/unit, de-duplicates a subset,
  and calls cos_po_decide_v1 only for an Owner. This is insufficient for automatic approval.
  It is not a verified job, exact material quantity, item price or all-in calculation.
- Existing DB counter is not authoritative when manual Google PO Tracker edits or sent PO emails exist.
  Live tracker read confirmed counter drift, duplicated unused PO number and absent current-year tab for the vacation.
  Never infer a number, repair rows, allocate, approve the outstanding test request or bypass the Owner path.
  Actual production identifiers and values remain private; refer to the owner's verified operations record.
- The existing Google placement writer is scoped to the equipment Unit Tracker workbook, not the accounting PO Tracker.
  Do not repurpose its service-account access blindly. Google Sheets has no cell compare-and-set.
  A final read then write cannot exclude a concurrent human edit. Do NOT claim that a database lock prevents
  this cross-system race until a genuine single-writer arrangement is explicitly established.
- Existing staff text transport is distinct from the PO approval function. Do not use browser-provided
  numbers or a general arbitrary-recipient sender.
- No tested real adapter for PO Tracker writes, exact job/price evidence or durable PO SMS outbox yet.

## Required implementation before activation
1. Owner/Accounting confirm current-year tracker and existing numbered rows, compare against sent PO emails and
   vendor workbooks, resolve duplicate pre-numbered blank rows. Verify first genuinely unused number; never copy
   a 2026 sheet or reset/increment the counter automatically. Explicitly review exact 2027 tab and ranges.
2. Establish one authoritative, serialized allocator for *both* manual and automatic PO approval. Refuse the legacy direct
   counter path while auto issuance is considered. Prefer database allocator plus durable outbox with restricted
   protected tracker rows and a controlled writer for every PO-number assignment; all manual users must use this
   exact allocator. If simultaneous manual Sheet edits remain allowed, automatic issue remains OFF.
   Perform owner-approved counter reconciliation only after verifying no pending uncertain reservations.
3. Use exact authenticated current staff IDs (never display-name match), enrolled/verified COS SMS identity,
   exact job/site and technician assignment from current mHelp schedule or owner-authorized shop task (Teddy has no mHelp).
   Missing current source authority, unassigned request, test identity, old free-text request, or unavailable verified phone holds.
   Add structured request fields: approved vendor ID, exact job/site ID, material ID and quantity, verified current price evidence,
   tax/shipping/fees/discount, verified estimated all-in total and payment method, purpose. Do not infer missing amounts as zero.
   For routine pre-approved stock materials, owner must explicitly define eligible catalog/vendors and evidence that qualifies.
   Do not treat free-text "sand", a vendor suggestion, or a client's verified flag as authorization.
4. A server-only SQL transaction with a singleton allocator lock must read current source authority, aggregate budget,
   hold duplicate/suspected split by exact job/vendor/material, reserve one ID per immutable request, and persist tracker intent.
   Use uniqueness constraints for request and number, persist same-workday anti-split scope, and count all manual/automatic reservations.
   Manual historical amounts lacking staff/day evidence are a daily-budget hold, not assumed zero. Use integer cents.
   Keep unresolved requests reserved until explicit reconciliation; do not reuse failed numbers.
   The module's port.withAllocatorLock contract is NOT a real lock; implementation must prove transaction boundaries and
   use real PostgreSQL contention tests. Adapter context is hydrated only by trusted server, not from submitted JSON or SMS.
5. Restricted server-side credential for PO Tracker only, explicit approved editor sharing, no arbitrary workbook IDs.
   Read exact current row identity, pre-numbered PO cell, vacancy and revision under exclusive writer procedure, persist intent first,
   write existing row (preserve PO number/style; correct date, initials, vendor, qty, description, amount, payment type;
   leave unknown invoice blank). Read back exact row and every intended field. Store private receipt and revision.
   An uncertain timeout must be re-read and matched to the same intent, never allocate another number or overwrite changed row.
   Formal vendor workbook preparation remains separately approved; do not invent quote/receipt/vendor invoice.
6. On successful verified tracker readback only, set issued with durable receipt in same controlled transaction,
   and queue one idempotent private COS text to verified requesting staff identity. Revalidate identity and opt-out status at send;
   no email, customer/vendor message, payment or purchase order submission. Use COS existing authenticated transport and durable
   provider-ID logging. On ambiguous provider response, reconcile before retry; never claim a handset read.
   Example: "Hi [first name], your PO #[number] for [job] is approved up to $[amount].
   Please use that PO and upload the itemized receipt. Thank you! — Cameras Onsite Support Contact"
7. Post-purchase reconcile actual receipt to the exact PO, actual price, quantity, approved payment method and Ramp transaction.
   Exceptions go to Accounting review, no automatic spend/payment or rewritten history. Maintain owner-only queue and audit.

## Testing and release gate
Run `node --test tech-checks/supabase/functions/cos-work-desk/po-auto-review.test.mjs` and existing work desk/authorization checks.
The supplied tests use only fake adapters for policies, mutex simulation, receipt and recipient guards. They do not prove real
database lock or external Sheets/SMS behavior. Add isolated real DB migration and concurrency checks; verify manual and auto
competing reservations, Central midnight/DST behavior, request mutation, exact-number uniqueness, tracker year/duplicate drift,
separate tech permission checks, stale source/phone/price, duplicate/split, receipt timeout/readback, SMS outbox retries,
the current UI create/read path and approved in-app staff request display.
Run fixture-only sandbox end-to-end (including fake tracker and fake SMS outbox); no real test purchase, PO number or SMS.
Review secure connection and actual write authorization separately, verify manual paths and no production-side trigger during testing.
Enable only after James explicitly reviews the final readiness evidence and approves production, with a kill switch,
expiry at end of Jan. 8 Central, and independent exception alerting. No enabled live schedule in this draft.
