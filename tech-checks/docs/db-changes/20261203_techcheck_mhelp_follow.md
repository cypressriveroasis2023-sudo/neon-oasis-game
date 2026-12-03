# Tech Check follows mHelp (Check Out list)

**Applied 2026-12-03 15:02 UTC** to Tech Check `goqrnolcvqnirjmzaeyk`, on James's go ("GO AND YES"), as migration
`techcheck_mhelp_follow_v1`. Source: `tech-checks/database-maintenance/techcheck-mhelp-follow-v1.sql`.

## Why

`equipment_master.tracker_state` (Shop / Field) came from a hand copy of mHelp made 24 Nov. Nothing refreshed it, so
IT's Check Out list drifted: it offered units mHelp marks DO NOT USE and old 2026-tracker rows mHelp no longer has.

## What changed

- New tables (RLS on, no client access): `app_private.techcheck_equipment_mhelp` (one row per unit: on mHelp? flagged?),
  `app_private.cos_mhelp_follow_state`, `app_private.cos_mhelp_follow_log` (every change it makes, with the old value).
- `public.cos_mhelp_follow_fire_v1()` (service_role): asks Operations `cos-mhelp-field-list` for the list (read only there).
- `public.cos_mhelp_follow_apply_v1(request_id, dry)` (service_role): checks the answer, refreshes
  `app_private.cos_mhelp_field_list`, moves `equipment_master.tracker_state` to match mHelp, adds units new to mHelp,
  rebuilds the flags table. `select public.cos_mhelp_follow_apply_v1(null, true)` shows what a run would do, writing nothing.
- `app_private.techcheck_transfer_custody_hold_v1` (anchored edit; md5 `744beb31…` -> `e679437a…`): two new holds in
  front, "Marked DO NOT USE in mHelp" / "Marked MISSING in mHelp" and "Not on the mHelp equipment list".
- Cron job 18 `cos-mhelp-follow-fire` at `14,44` and job 19 `cos-mhelp-follow-apply` at `16,46`.

## Rules it keeps

- Writes nothing unless the answer is status 200, the right contract, `complete`, 800 to 5000 units.
- Writes nothing when one run would move more than 40 placements, add more than 40 units, drop more than 40 mHelp rows,
  or more than 10 names cannot be read. It records `held` and why in `cos_mhelp_follow_state`.
- IT's signed check-in wins for 14 days when mHelp still says Field; a swap install wins for 14 days when mHelp still
  says Shop (James: yes). After that mHelp wins.
- Retired rows are never touched. A name it cannot read is skipped, never guessed.

## Trial and first run

- Trial 14:50 UTC inside a transaction that was rolled back: applied cleanly, a second run changed nothing, the Check
  Out list read took 223 ms.
- First live run 15:02 UTC (mHelp list `3ab5b2dfc6b7`, 925 units): 8 placement changes, 1 unit added, 1 name unreadable.
  - To Field: Ranger 007, Ranger 008, Solar Stand 073.
  - To Shop: Solar Spotter 020, Solar Spotter 041, SOLAR STAND 052, SOLAR STAND 059, Solar Stand 72 044.
  - Added: Spotter 028 (Solar Compatible), Field.
  - Unreadable in mHelp: "Solar Pole 013 72 (Hybrid solar stand) 074" (skipped).
- Check Out list after: 280 offered (was 422). Spotter 175, Sniper 56, Recon 2 32, Solar Spotter 8, Helios 5, Ranger 4.
  Held: 55 Marked DO NOT USE in mHelp, 101 Not on the mHelp equipment list (all old "2026 UNIT TRACKER.pdf" rows).
- No Sniper or CAM V changed Shop / Field, so the camera sweep's list is the same. 0 duplicate equipment keys.
  Handoff check (`techcheck_handoff_gaps_v1`) all clear. Check Out list read 231 ms.

## Watch

- Shared ground: this writes `equipment_master.tracker_state`. When mHelp moves a Sniper or CAM V to Field the camera
  sweep starts checking it; moved to Shop, it stops. Every move is in `app_private.cos_mhelp_follow_log`.
- A unit missing from mHelp cannot be handed out until it is added in mHelp.
- A later replace of `techcheck_transfer_custody_hold_v1` must keep the two mHelp lines.

## Rollback

```sql
select cron.unschedule('cos-mhelp-follow-fire'); select cron.unschedule('cos-mhelp-follow-apply');
-- re-create app_private.techcheck_transfer_custody_hold_v1 from techcheck-truck-extras-v1.sql (md5 744beb31b9633aa221f32d8c65318804)
drop function public.cos_mhelp_follow_apply_v1(bigint, boolean); drop function public.cos_mhelp_follow_fire_v1();
-- placement changes it made: app_private.cos_mhelp_follow_log (from_value is the old state); put those back, then
drop table app_private.techcheck_equipment_mhelp, app_private.cos_mhelp_follow_state, app_private.cos_mhelp_follow_log;
```
