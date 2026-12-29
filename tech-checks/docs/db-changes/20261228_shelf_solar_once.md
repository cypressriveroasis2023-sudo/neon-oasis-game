# Shelf: the solar question, and one test for a job (28 Dec 2026)

Project: Tech Check `goqrnolcvqnirjmzaeyk`. File: `tech-checks/database-maintenance/techcheck-shelf-solar-once-v1.sql`.
Status: LIVE 28 Dec 2026, about 9:30 PM CT, on James's "Yes" (9:25 PM CT). Migration `techcheck_shelf_solar_once_v1`, after the screens (#1074).

- New `app_private.techcheck_runs_on_solar_v1(family, name)`: a Solar Spotter, or a Spotter whose mHelp name says solar.
- `public.shelf_put_v1` (anchored edit): such a unit also needs `solar_charging_ok`. A later replace must keep that line.
- `public.shelf_v1` (anchored edit): each ready unit also carries `checks`, which the New install / Swap handoff uses.
- `submit_techcheck_transfer_v2` and `techcheck_transfer_rules` are unchanged. A Solar Spotter checked out without the shelf is asked
  the solar question by the screen; the database does not require it there.

Trial on the live database, rolled back: Spotter 253 refused without the solar answer, shelved with it, sent to a truck.

Rollback: revert the merge, then run `shelf_put_v1` and `shelf_v1` again from `techcheck-shelf-stock-v1.sql` with
`app_private.techcheck_units` in place of `public.equipment_master` in `shelf_put_v1` (type and select), and
`drop function app_private.techcheck_runs_on_solar_v1(text, text);`.
