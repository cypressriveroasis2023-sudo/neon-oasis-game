# Service morning check: the Hino truck (applied 11 Dec 2026)

James Martin, 10-11 Dec 2026: "sometimes the service tech will take the Heno truck. That is its own trailer. It
would still need an inspection." He then identified it as the Hino truck with the green Donkey forklift on the back
and said "Yes the hino" to a 14-item list. Tech Check `goqrnolcvqnirjmzaeyk`.

- Apply: `tech-checks/database-maintenance/service-hino-truck-v1.sql` (aborts unless the three readers still have
  md5 `a36f7b17…` readiness, `f45c8905…` owner board, `d09442f9…` daily report v4).
- Adds `morning_checks.taking_hino` (default false) and `hino_checks`, `public.morning_check_vehicle_ok_v1` (Hino: 14
  `hino_1..14` all true; else the old 8 truck checks), and `public.submit_morning_check_v3` (without the Hino truck it
  calls `submit_morning_check` unchanged). The three readers use the shared rule; the owner board adds `taking_hino`.
- Tested 11 Dec in a transaction that raised and kept nothing: 9 of 9 checks right; live untouched afterwards.
- **Applied 11 Dec 2026 ~15:40 UTC** on James's "yes", migration `service_hino_truck_v1`. After: readiness md5 `e1e3bd9a…`, owner board `f33560b3…`, daily report v4 `7730f9f1…`, `submit_morning_check_v3` `ac193b6b…`; grants unchanged; 2 new columns.
- Undo tested 11 Dec in a thrown-away transaction: the three readers came back to their exact old md5s.
- Order: database first, then the app (the Service home reads `taking_hino`).
- Rollback: `tech-checks/docs/db-changes/20261211_service_hino_truck_rollback.sql`.
