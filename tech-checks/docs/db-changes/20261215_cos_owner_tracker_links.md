# Unknown Field Snipers/CAMVs and Recons (15 Dec 2026), not live yet

James, 15 Dec 2026: "i have tons of "unknown" snipers and recons on cos. Fix it now. there should be a button where i
can push it and it foxes what the issues are and if its not fixed it will tell me what i need to do."

## Why they were Unknown

- **Recons.** Reconeyez detectors report every few hours, but the board judged them by the 20-minute camera window, so a
  detector seen at 18:29 read as "review" on the 21:27 board. `src/cameraEvidence.ts` `providerFresh` now gives a
  Reconeyez detector its own window (`reconTimestamp`); cameras keep 20 minutes; a Star4Live "detector" does not get it.
- **Field Snipers and CAM Vs.** They are 2027-tracker units (`app_private.vision_tracker_locations`) with no
  equipment association, and `mhelpFieldHealth` counts a completed camera check only when the association lists that
  device. So their check never counted and they read "unverified". The Owner identity review cannot link them, because
  it only works for `equipment_units`.

On the 21:33 board: 37 Unknown Field Snipers/CAMVs, 31 ready to link, 6 needing James (Sniper 148 no check this run;
Sniper 2-347, 2-348 and 318 not in the 2027 tracker; Sniper 227 tracker and mHelp give different sites; SNIPER 317 ES
named "Sniper 317" in the tracker).

## Pieces

- `tech-checks/operations/db/20261215_cos_owner_tracker_links.sql` (Operations `tughscoxralhofrckvxy`):
  `app_private.cos_owner_tracker_links` (one active link per A#, per tracker unit and per device; service only) and
  four service-only functions: `cos_fix_tracker_units_v1` (the list with a verdict and need code per unit),
  `cos_fix_tracker_link_v1` (saves only links it still offers, under an advisory lock), `cos_fix_tracker_unlink_v1`,
  `cos_owner_tracker_links_read_v1` (what the board reads).
- `durable-board/runtime.mjs` reads the links after the sources, 8-second limit, and carries on with none if the read
  fails. `durable-board/project.ts` attaches them; `src/mhelpFieldHealth.ts` counts a check only when the link's unit id
  and device id both match and the row has no association of its own. Rebuilt into
  `supabase/functions/cos-operations-pages/savedFleetBoard.mjs`.
- `cos-fix-holds` (Operations): actions `trackers` and `link_trackers` (1 to 200 exact lines).
- `cos-fix-list` (Tech Check): `trackers` for Owner and approved IT; `link_trackers` for the Owner only, after the
  approved-account check; each press logged in `cos_fix_log` as kind `tracker_link`.
- Board: Fix list panel "Unknown Snipers and CAM Vs" with one big button, then a fresh reading and the outcome; each
  unit that needs James says what to do (`src/cosBoard/boardTrackers.ts`).

## Going live (each waits for James's yes)

1. Apply the SQL file on Operations.
2. Deploy `cos-fix-holds` (Operations) and `cos-fix-list` (Tech Check).
3. Publish a source folder with the rebuilt `savedFleetBoard.mjs` on a commit and redeploy `cos-fleet-board-producer`
   pointing its import at that commit (today it pins `b5b188229346182d9a4e29da42415a1b9d3b9d53`). Optional: update the
   cos-operations-pages fallback, with a new drift record beside `deployed-cos-operations-pages-v174`.
4. Publish `dist`.

The preview source folder `tech-checks/docs/vision-native-preview-20261107/source/` in this branch already carries the
rebuilt `savedFleetBoard.mjs` (manifest hash updated), so step 3 is a re-point of the producer import to this branch's merge commit.

Order matters only in that 1 comes before 2; the board works without the links (step 3 alone gives the Recon fix).

## Rollback

```sql
-- Operations
drop function public.cos_owner_tracker_links_read_v1(); drop function public.cos_fix_tracker_unlink_v1(text,text);
drop function public.cos_fix_tracker_link_v1(jsonb,text); drop function public.cos_fix_tracker_units_v1();
drop table app_private.cos_owner_tracker_links;
```
Re-point the producer at `b5b188229346182d9a4e29da42415a1b9d3b9d53`, redeploy the two edge functions from the previous
commit, revert the app commit and republish `dist`. With the read function gone the board simply has no links.

## Also changed by hand (15 Dec 2026)

2027 tracker, tab MHELP MATCH INDEX, column E set to the mHelp customer (UNIT OVERVIEW untouched). Old values:
E426 Sniper 227 "Cameras Onsite LLC"; E459 Sniper 328 "Cameras Onsite LLC"; E476 Sniper 2-347 "OHC-BSC-SI- Vantage,
LP.: Vantage Parkway E."; E477 Sniper 2-348 "OHC-BSC-SI- Vantage, LP.: 15370 Vantage Pkwy W."; E561 Recon II 024 "GVP
Rise Loop 410, LLC.: Rise Loop 410".
