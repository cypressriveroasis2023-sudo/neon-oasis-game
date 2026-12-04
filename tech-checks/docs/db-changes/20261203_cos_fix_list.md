# 2026-12-03 — COS Board Fix list (Continue)

James, 3 Dec 09:39 CT: "i would like to know exactly the issues we need to fix when it comes up on COS, and i
should be able to fix it and press continue somewhere and it should update and fix." 09:42: "build all of the above
recommendations".

## What it is

A **Fix list** chip, first and selected by default on the COS Board's Punch list. One card per thing a person has to
do, worst first: what is wrong, where to fix it (with a VCC link where it applies), the exact steps, and **Continue**.

Cards come from what the board already knows (`src/cosBoard/boardFix.ts`, pure): placed differently, field units with
no IP, field feeds not in mHelp, mHelp field units with no feed, name differences, field units Down / Camera issue /
Unknown, Moved in VCC, router swaps, and mHelp "label changed" holds (from the server).

Continue (`continueFix` in `boardApp.ts`):
- **apply_swap**: the existing Router swapped route (`onRouterSwap`).
- **apply_vcc**: asks for a fresh read, then if VCC still differs and the item can be applied, the existing Moved in
  VCC route (`onVccMove`); otherwise says what VCC still shows.
- **release**: `cos-fix-list` → Operations `cos-fix-holds` → `public.cos_fix_hold_release_v1` (exact current mHelp
  name only; writes `cos_mhelp_placement_private.hold_releases`), then a fresh read.
- **recheck**: `public.cos_fix_refresh_v1` asks mHelp (as cron job 11), Star4Live/VCC and Recon (jobs 4, 5) and the
  camera sweep (job 2, skipped in the timer's own window) for a reading now; the board waits (about 100 s, mHelp's
  read takes ~85 s), reloads, and says **Fixed** or **Not fixed yet: <what COS still finds>**.
Every Continue is logged (`app_private.cos_fix_log`) with who, what and the answer. Owner or IT, and an IT
account has to be an approved one (`cos_verified_fleet_actor`). James, 3 Dec 3:36 PM CT: releasing an mHelp
name hold is for the Owner or IT, not the Owner alone. The live `cos-fix-list` v1 already does that.
Nothing is written to mHelpDesk, VCC, InHand or Reconeyez.

## Pieces

| Where | What | File |
| --- | --- | --- |
| Tech Check DB | `app_private.cos_fix_log`, `app_private.cos_fix_refresh_log`, `public.cos_fix_refresh_v1`, `public.cos_fix_log_v1`, `public.cos_fix_recent_v1` (service_role only) | `tech-checks/database-maintenance/cos-fix-list-v1.sql` |
| Operations DB | `public.cos_fix_holds_v1`, `public.cos_fix_hold_release_v1` (service_role only) | `tech-checks/operations/db/20261203_cos_fix_holds.sql` |
| Tech Check edge | `cos-fix-list` (verify_jwt off; checks the caller's own sign-in and profile) | `tech-checks/supabase/functions/cos-fix-list/` |
| Operations edge | `cos-fix-holds` (verify_jwt off; shared cron secret checked by Tech Check `camera-mhelp-readiness`) | `tech-checks/supabase/functions/cos-fix-holds/` |
| App | `fixList.ts`, `CosBoardLanding.tsx` (`fix` hook), `cosBoard/boardFix.ts`, `cosBoard/boardApp.ts` | `tech-checks/operations/src/` |

No cron job, no `camera_inventory_audit` row or action value, no change to any existing function.
`cos_fix_refresh_v1` is rate-limited to one real ask per 2 minutes across everyone; the mHelp sync's own read lease
refuses a second read while one runs.

## Rollback

```sql
-- Tech Check
drop function public.cos_fix_recent_v1(uuid); drop function public.cos_fix_log_v1(uuid,text,text,text,text,text,jsonb);
drop function public.cos_fix_refresh_v1(uuid); drop table app_private.cos_fix_refresh_log; drop table app_private.cos_fix_log;
-- Operations
drop function public.cos_fix_hold_release_v1(text,text,text); drop function public.cos_fix_holds_v1();
```
Delete the two edge functions from the dashboard. Revert the app commit and republish `dist`; without the `fix`
hook the board hides Continue and still shows the cards.
