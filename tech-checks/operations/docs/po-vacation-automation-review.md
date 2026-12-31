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


## Later Owner decision and draft progress (same review only)
James approved COS as the sole PO number allocator for Owner, Accounting and automatic tech material requests.
Accounting can still enter actual costs, invoices and receipt detail, but must not assign numbers independently.
Owner approved and the operations thread verified direct Editor sharing to the existing securely configured COS Google account
for this workbook only; other grants unchanged. This permission readback does NOT prove the deployed service identity can read
the workbook. The existing deployed reader/writer remains restricted to the equipment tracker. No credential was copied or rotated.
Build a PO-specific read-only account preflight with the existing server token helper and fixed private workbook configuration;
return only account-match, workbook-match, tabs/year, exact column/layout/protection and duplicate-number counts.
Do not allow arbitrary browser-provided workbook IDs and do not return tokens or raw accounting rows.

New isolated draft SQL `operations/db/draft-po-single-allocator-v2.sql` is deliberately not applied or registered for migration.
It creates a default-off shared singleton allocator control, exact manual issuer ACL (Owner/Accounting),
non-test staff eligibility, immutable server admission, unique tracker-row binding, single ledger reservation, historical budget,
tracker publication claim and durable private SMS outbox. It replaces legacy direct approval only in a coordinated future cutover,
guards cancellation and premature approved states, and does not expose reserved numbers in request status. The request becomes
approved only after exact tracker issuance-field readback. Manual and auto use the same existing counter lock and ledger.
Unknown external writes remain held; no claim expiration or silent reuse. It does not send texts or perform Sheets operations.
No production data or permissions are seeded. Do not deploy this migration independently of authenticated UI/RPC transport.
Accounting identities require a uniquely verified, scoped PO-only auth path and ACL; never grant Owner or Service permissions
merely to get access to PO requests. Current general profile role enum has no Accounting role.

New isolated `po-tracker-publisher.mjs` uses fixed reviewed current-year workbook configuration and injected server Google transport.
It validates exact workbook/sheet/row identity, verifies blank/pre-numbered prior row, rejects unexpected formula/validation,
requires a second identical protected issuance-cell read, writes only explicitly admitted protected cells and reads those fields back.
The 2027 layout must be approved to distinguish estimated ceiling from actual invoice amount. Accounting-only columns are excluded from writes
and receipt equality; no "actual cost" inferred from requested limit. If accounting rows already contain unrelated data, admission must hold.
Columns for exact number, date, initials, vendor, quantity, description, estimated ceiling, payment type and issuance state are
protected from all humans at issue time; Accounting separately owns actual expense/invoice/receipt detail. Protect layout and row moves too.
Publisher rejects arbitrary workbook/range, missing reviewed layout, wrong year, nonvacant protected fields,
and ambiguous outcomes; recovery never re-POSTs. Mock transport only; no real account access or write.

Testing: actual local Node runner passed 11 policy tests and 5 fake Sheets publisher tests. Isolated PGlite SQL fixture test
is included in the existing Operations suite; PGlite/real PostgreSQL is unavailable locally on the connected computers used for this task.
No GitHub Actions run was observed on the checked draft head. The DB test remains unexecuted; real multi-session contention,
legacy path/role and end-to-end UI/server adapter tests remain mandatory. No merge/publish/deploy to production.


## 2027 protected template and read-only commissioning
Separately authorized operations work prepared a blank `01.2027` tab, sheet ID 20270104, 1000 rows x 16 columns.
Readback verified all A2:P1000 cells blank. A:N retains legacy headers and Accounting columns exactly; new O Estimated Ceiling $
and P Issuance Status distinguish requested/approved ceiling from Accounting actual amount. Protected-range creation receipts cover
the full header and COS issuance columns A:D, F:G, I, O:P, with only approved owner and service account editor exception.
Accounting can continue E invoice, H actual amount, J:N approval/receiving/packing slip/invoice/PO documentation.
Accounting must not independently assign numbers. Existing 2026 rows remain untouched.
Google connector readback omitted protected-range detail, so only the protected-range creation receipts and blank row/header are
confirmed; actual service-runtime ACL and metadata verification remains required.
Existing legacy duplicate used rows in 2025 and 2026 require an Accounting reconciliation baseline, not deletion or renumbering.
The two duplicate unused next-number placeholders in prior year are a separate current allocation collision. No number seeded in new year.
Classify same vendor+invoice repeated rows as possible paperwork duplicate or split; distinct vendor/document as possible duplicate
number/reuse or split needing reconciliation. No evidence of actual duplicate payment from PO rows alone.
Preserve the actual legacy coordinates and documents privately. Verify final first-unused number in tracker and sent PO mail after baseline.

New `cos-po-tracker-preflight` is the first commissioning candidate, but is still **unreleased** and must not deploy with
the allocator migration. It performs only read-only GETs to Google Sheets and private counter reads after an authenticated active
unarchived exact Owner profile. No arbitrary workbook ID, row, range, URL, token or email taken from the request.
Only POST empty object, exact configured COS Origin CORS, no wildcard, bounded body/Google response, bounded time, no-store.
Returns minimal aggregate layout, historical/forward collision, counter and duplicate coordinates; never raw accounting rows,
vendors, invoice amounts, personal data, keys or access token. The result always returns `canIssue:false`.
`index.ts` uses existing protected server credential and PINNED service identity, signs read-only Google OAuth scope and
reuses the shared `parseSheetsAccount` and `readSheetsJson` guards from the existing Google integration. No new credential.
Public source `commissioning-config.ts` deliberately contains blank disabled values. The reviewed private deployment bundle (not GitHub)
must pin the exact approved workbook ID, approved owner editor and actual HTTPS COS origin. All three are non-secret application
configuration, not additional secrets. Packaging from a common functions root includes:
- `cos-po-tracker-preflight/index.ts` entry;
- `cos-po-tracker-preflight/preflight.mjs`;
- `cos-po-tracker-preflight/commissioning-config.ts` privately configured;
- unchanged `cos-operations-pages/googleSheets.ts` and its unchanged relative dependency `unitTracker.ts`;
- existing pinned npm:jose dependency. Reuse the existing Supabase Auth/server credentials and protected Google service identity.
Do not expose production workbook ID or configuration in public source, logs or exported URLs.
Before any read-only deployment, complete latest hosted checks, validate Deno bundle compilation/imports and independently review exact
privately configured source and endpoint identity. Separately approved deploy only this new read-only function. Prefer gateway verification
of user JWT in addition to internal Auth/profile check if compatible with live user JWT. Test no-token denial, Service and IT rejection,
Owner empty-body success, malicious arbitrary ID/range denied, exact Origin, no secrets or row contents; read-only result still holds
on duplicate/counter/layout issues. No migration, number, write scope, scheduler or SMS sender enabled. Verify own deployed source.
After commissioning, resolve collision and legacy baseline in separate approved cutover; test actual actor/job/catalog/price admission,
manual/auto shared allocator DB locks, protected writer, actual private staff sender and disclosure boundary. No false "automatic issuance ready".

## Home Depot eligible-material QR
The private business record shows retailer-confirmed activation Dec29, Dec30 refund confirmation, and an exact private staff email
attachment from Dec29 matching the owner's Library artifact name and byte count. That is historical status proof, not a current status check.
No QR ID/file path, staff names or artifact bytes in public source. Privately import the exact previously approved staff attachment into
authenticated COS storage, pin immutable asset version and compute/compare original attachment SHA-256; do not generate a new QR or share
an owner's Library link publicly. Confirm currently active through direct retailer or authenticated retailer account evidence; conservative
24-hour freshness policy and latest status checked before showing/sending, no reliance on the older confirmation alone.
Only exact catalog Home Depot vendor ID and purchase-specific verified Texas manufacturing-eligible items (all items eligible) get
tax-exempt QR link after verified PO issuance. Ordinary taxable/uncertain items must use correct all-in estimate and no QR;
if tax uncertainty affects approved cost, hold. Link is fixed COS authenticated staff route for exact request ID,
not bearer token or public artifact URL; download independently verifies exact current requesting staff and active/verified non-test
identity, rechecks eligibility and current exemption, reads pinned artifact only, private no-store delivery.
Draft `po-tax-qr.mjs` and fixture tests enforce intent/authorization. Actual asset import, retailer status adapter, route and SMS outbox
integration are deliberately not connected. Do not impersonate a human Owner for autonomous SMS. Existing owner-only staff reminder
claim has PO category, provider receipt ID and request dedup, but requires a narrow separately authorized system/outbox sender and exact
native profile-to-recipient binding plus STOP/identity checks; no arbitrary phone or bypass of existing approval/opt-out.

Latest actual local Node run: **24/24** fixture tests (11 policy, 5 tracker publication, 5 read-only preflight, 3 private QR).
DB PGlite fixture is in the existing Operations suite but real database/multi-session contention and Deno/external integrations remain
unverified. Hosted checks must pass on the latest head. Keep this PR draft; no merge, deployment, grant, production number or SMS.


## Native Owner UI rehearsal
Existing More > Jobs and POs > PO requests now includes an Owner-only "Verify PO Tracker" read-only card in this draft.
`operations/src/poTrackerPreflight.ts` deliberately uses source-level `PO_TRACKER_PREFLIGHT_COMMISSIONED=false`.
The flag cannot be toggled by URL, browser storage, API request or staff. The button is visibly disabled and no session or network
call happens until the separately reviewed read-only backend is commissioned and a deliberate frontend release enables it.
It uses the established same-origin current-session parent access-token bridge, never browser credential extraction.
`poTrackerPreflightTransport.ts` only invokes the fixed Tech Check PO preflight address with POST empty JSON and current bearer;
explicitly projects minimal booleans and counter/duplicate counts, rejects malformed or canIssue=true payloads, ignores raw data,
handles denial and unavailable server, aborts stale reads. The panel clears on unmount and performs no writes.
When the future read-only flag is deliberately enabled, existing legacy Approve is visibly disabled pending allocator cutover;
Decline remains available. Default-off leaves existing UI actions unchanged. This is a UI guard, not permission to change backend;
legacy backend allocation path must be separately shut off before new allocator enablement.

Commissioning sequence: after read-only deployment and source/ACL review, approve a separate frontend-only release changing
the one read-only flag to true. Verify authenticated Owner card and exact POST, read-only facts and visible NOT LIVE/Approve held;
IT/Service/no-token rejection and no request until a deliberate button click. Never turn on the allocator, tracker writer or SMS.
Use existing COS navigation and normal user session; do not extract tokens through browser tooling.
Five additional local Node unit/source tests passed (now 29 policy/transport fixtures total), and a Playwright browser fixture
asserting disabled default Owner action/no network/no PO writes is committed to the existing Work Desk browser suite.
Actual built browser test, TypeScript/Deno checks, real native readback and hosted checks remain pending on latest head.
