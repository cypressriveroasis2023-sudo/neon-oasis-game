# mHelp address job past its time limit: map pins missing (26 Dec 2026)

**Operations** `tughscoxralhofrckvxy`. Status: **function change NOT APPLIED** (waiting for James). One manual run of the
existing job was made at ~20:18 UTC (2:18 PM CT) with a 55 s limit; it took 26.3 s and placed the current list.

- Found: cron job 2 `cos-mhelp-address-automation` failed 88 of its last 96 runs, all on its 25 s limit. The active mHelp
  list had no imported addresses, so the map showed 73 of 197 camera units and 0 of 75 stands (188 and 66 after the run).
- Cause: `address_automation_sync_v1` built one map of every saved address of every upload (1,177 uploads, ~100,000
  entries) and unpacked it again for each address. It grows with every upload.
- Fix: `operations/db/mhelp-address-history-bounded.sql` keeps only what this import can use. Matching, order and the
  customer checks are unchanged; the same read took 1.4 s on live data.
- Until it is applied each new mHelp list can drop the pins again.
- Rollback: run `operations/db/mhelp-address-history-lookup.sql`.
- Test: `operations/tests/mhelp-address-history-bounded.test.mjs` (11).
