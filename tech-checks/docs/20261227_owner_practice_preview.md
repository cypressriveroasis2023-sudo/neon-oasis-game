# Owner-only, disposable Helios 012 practice preview
This separate UI appears only on the known TEST-HELIOS012-20261226 row in Owner Test Center. It does not change the existing IT or Service role guards, normal transfer desk, technician forms, or protected app.js/wizard.

The UI reads the exact test prep and sole Helios delivery item, and verifies both dedicated active Test IT and Test Service identities and their Owner Test Center assignments. It declines an unverified or missing fixture. It never switches credentials, impersonates a technician, writes DB records, calls RPCs, uploads photos, collects signatures, or dispatches work.

The explicit TEST ONLY experience uses the existing IT checklist/ready predicate and 13 ordered field steps. It simulates readiness, receipt, yard including separate Alibi visibility, field evidence, and owner closeout. Evidence/signoff toggles are simulation attestations only. Refresh, close or loss of Owner access discards progress.

The actual deployed backend RPC rollback test from Dec 26 remains separate; this preview is not a real staff signoff or physical inspection. Full phone/device staff workflow still needs a real authorized IT/Service pilot.

Local Chromium tests: 390, 1024, 1440 px; three scenarios at each width. Exact test-only reads, wrong ticket, wrong actor, invalid identity, missing evidence, incomplete field steps, logout/role loss, and refresh verified. No live calls/writes from the browser fixtures. Production publication requires normal CI and approval.
