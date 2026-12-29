# Shelf: the "Not ready yet" list (29 Dec 2026)

Project: Tech Check `goqrnolcvqnirjmzaeyk`. File: `tech-checks/database-maintenance/techcheck-shelf-waiting-v1.sql`.
Status: LIVE 29 Dec 2026, about 10:40 AM CT, on James's "A" (10:30 AM CT). Migration `techcheck_shelf_waiting_v1`, before the
screens (#1083). The migration also ran a trial as the Owner on Spotter 253 (listed, then taken off) and rolled that trial back.

- New `app_private.shelf_waiting`: what a unit on the rack still needs, who said so and when. RLS on, no policy.
- New `app_private.shelf_waiting_v1()`: the units still waiting (in the shop, free, not tested or sent since).
- New `public.shelf_wait_v1(p_key, p_needs, p_note)` and `public.shelf_wait_done_v1(p_id)`: IT and the Owner only.
- `public.shelf_v1` (anchored edit, before md5 `63392c784b512ea00f808198e9b748b2`): adds `waiting`. A later replace must keep it.
- No unit, truck, handoff or `equipment_master` record is changed.

Rollback: revert the merge, take the `'waiting'` line out of `public.shelf_v1`, then
`drop function public.shelf_wait_v1(text,jsonb,text), public.shelf_wait_done_v1(uuid), app_private.shelf_waiting_v1(); drop table app_private.shelf_waiting;`
