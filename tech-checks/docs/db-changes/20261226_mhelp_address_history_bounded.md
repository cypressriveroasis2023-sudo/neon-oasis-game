# mHelp address job past its time limit: map pins missing (26 Dec 2026)

**Operations** `tughscoxralhofrckvxy`. Status: **LIVE 26 Dec ~21:05 UTC** (James 3:05 PM CT: "A"),
migration `mhelp_address_history_bounded_v2`, an anchored edit of prosrc md5 `38efc5b6…`, now `b0dafaa3…` (= the repo file).
First run 4.1 s inside the 25 s limit; 91 of 91 locations identical to the old function's. Before it, one manual run of the
old job at ~20:18 UTC took 26.3 s with a 55 s limit.

- Found: cron job 2 `cos-mhelp-address-automation` failed 88 of its last 96 runs, all on its 25 s limit. The active mHelp
  list had no imported addresses, so the map showed 73 of 197 camera units and 0 of 75 stands (188 and 66 after the run).
- Cause: `address_automation_sync_v1` built one map of every saved address of every upload (1,177 uploads, ~100,000
  entries) and unpacked it again for each address. It grows with every upload.
- Fix: `operations/db/mhelp-address-history-bounded.sql` keeps only what this import can use. Matching, order and the
  customer checks are unchanged; the same read took 1.4 s on live data.
- Rollback: run `operations/db/mhelp-address-history-lookup.sql`.
- Test: `operations/tests/mhelp-address-history-bounded.test.mjs` (11).
