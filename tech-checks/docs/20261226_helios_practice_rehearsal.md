# Helios Tech Check practice — draft repair, not a deployment

The practice ticket is an Owner Test Center draft; no customer mHelpDesk job or physical placement was modified. The isolated browser rehearsal used a synthetic copy of the shop equipment identity and synthetic evidence. A separate transaction on the live backend used only the existing dedicated test actors and rolled back all results. Neither establishes physical installation, signed real evidence, live notifications or camera configuration.

## Findings and changes

- Modern named handoff backend accepted the test-only preparation, Service receipt and IT return; 12/12 guard checks passed inside a rolled-back rehearsal. Isolated browser UI also enforced missing checks/photos and recorded released, received and returned-for-review states using the existing PGlite fixture.
- The legacy Helios yard-completion UPSERT constructs a BEFORE INSERT candidate with the Alibi verification left at its false default, even if its existing row contains the separately verified true value. PostgreSQL runs BEFORE INSERT before ON CONFLICT DO UPDATE. The proposed correction copies the existing ticket's locked, saved Alibi verification into the INSERT candidate while retaining the independent gate and existing final update semantics. Missing or false verification still blocks.
- Owner Test Center previously left orphan operational registry records, and the existing broad release notification trigger could target real Service accounts. The proposed migration skips only TEST prep registry synchronization and the broad TEST notification trigger; real prep behavior remains unchanged, and the existing explicit test-assignment path is preserved. The server rejects ordinary employees as practice personas; existing technician front-end files and their preservation gates remain unchanged.
- Owner Test as IT is still held by the daily host. **Do not unshield the production legacy IT screen or mount live transfer controls for a preview identity.** A fully isolated Owner practice UI is a separate remaining task. Do not call live end-to-end install complete.

## Known orphan, follow-up

An old legacy test record incorrectly remains ready_for_service without prep/assignment refs. The original canonical identity and live placement were separately checked; those private operational details are retained outside this repository. Other orphan records may be field or ambiguous; never bulk reset old test records. This draft deliberately does not delete or change the old row. Any audited corrective action must reverify exact canonical placement, absence of real custody/assignments, retain original row history and receive its appropriate release approval. The new isolation guard avoids future test prep writes to operational registry.

## Validation

- Isolated PGlite regression: original yard failure reproduced, correction succeeds with true saved verification, blocks absent and false verification on another ticket. Test rows leave real registry unchanged and real rows continue normal state transitions. Test releases do not broadcast; normal releases still enqueue. Regular employees rejected as test personas.
- Actual browser components using the same local fixture and synthetic test equipment, with missing check/photo and return-check gating, signed receipt and returned-for-review state verified. No external network or production storage/API contacts in this test.
- Isolated legacy backend regression verifies corrected yard save, Service acceptance, ordered field-install steps, final photo/signature gate, Service denied Owner final approval, and synthetic Owner final closeout to closed. No real evidence or real job status was created. Run full required release checks from the final exact commit; do not deploy or apply the migration until authorized. Verify the live test-only practice entry point separately.
