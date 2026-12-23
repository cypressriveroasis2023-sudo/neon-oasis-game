# Investigations: an exact unit at its written street address finds the site (20 Dec 2026)

Why: the Inteplast speed-test re-run stopped twice on "No single COS site matches these details" (11:45 PM 19 Dec,
10:49 AM 20 Dec). Vision's intake wrote the site as "Inteplast Warehouse - 7255 Neuhaus St, Houston, TX 77061 -
Rosenberger Construction / Rino Construction" and the unit as "SOLARSPOTTER 007 / Solar Spotter 007 Cam 1".
`resolveSite` needs every site word at one location ("Rino" is in no COS record) and the unit letter for letter.

Change (`tech-checks/supabase/functions/cos-investigations/sources.ts` only):
- `unitHint`: a unit hint split on `/ , ; | and` is kept when exactly one part is, letter for letter, a unit in
  the assignment register; otherwise it stays whole and strict.
- A location also matches when that exact unit is there AND the request writes the location's street number and
  street name (`streetOf`). Extra words no longer block it. Without a unit, or with only the street name, or a
  different number, nothing changes. Several matches still stop with "Several COS sites match".
- Checked on the live register for this case's window: the stuck input resolves to
  "Rosenberger Construction: Inteplast Warehouse · 7255 Neuhaus St" with the same 8 cameras as the 19 Dec case.

No table, SQL, cron or other function change. **LIVE 20 Dec ~17:18 UTC (James: "Yes"):** `cos-investigations` **v18**
is a one-line loader pinned to merge `ec2e63ef8fafbd34b8b0351481b51d75747ff2d3` (v17 was the same source bundled,
13 files; verify_jwt off as before). A next change must redeploy with a new pin.

Rollback: redeploy `cos-investigations` from `main` before this change (sources.ts at 0001a371).
