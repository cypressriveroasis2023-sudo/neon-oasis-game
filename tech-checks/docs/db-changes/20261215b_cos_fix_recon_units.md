# 2026-12-15 — Recons on the COS Fix list

Project: Operations (`tughscoxralhofrckvxy`). File: `tech-checks/operations/db/20261215b_cos_fix_recon_units.sql`.

James asked for the Fix list to say what to do about each Recon that stays Unknown or Down ("Yes", 15 Dec 2026).

- `public.cos_fix_tracker_units_v1()` is replaced. Its `items` output is unchanged.
- It adds a `recons` array: field, unflagged Recons that the newest board run shows unverified or offline, each with
  its Reconeyez site and every detector's name, status, last report time and battery. No customer text is returned.
- Grants are unchanged: service_role only, read through the existing `cos-fix-holds` / `cos-fix-list` functions.
- Read only. It writes nothing.

Rollback: run the `cos_fix_tracker_units_v1()` definition from `tech-checks/operations/db/20261215_cos_owner_tracker_links.sql` again.
