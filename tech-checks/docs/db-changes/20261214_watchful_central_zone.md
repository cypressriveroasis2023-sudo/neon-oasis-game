# Match Watchful: supported Central timezone correction

## Problem and change

The handler accepted only the exact identifier `America/Chicago`. Watchful can report
`America/North_Dakota/Beulah`, which uses the same current Central standard-time
offset and US daylight-saving rules. That valid zone was rejected before camera access.

Accept these two exact identifiers for current recurring camera schedules. Keep
Watchful's reported zone and armed hours unchanged. Missing, malformed and other
zones remain held before camera credentials, targets or writes are used. Do not
infer support from today's UTC offset, a "CST" abbreviation or a broad Central label.

## Evidence and scope

IANA tzdb 2026f, `northamerica`, defines both current zone eras as
`-6:00 US C%sT`. Beulah's current Central era began on 2010-11-07; its earlier
Mountain-time history means it must not be renamed to Chicago for historical timestamps.

Primary source: https://data.iana.org/time-zones/tzdb/northamerica

Only `cos-match-watchful/index.ts` changes in runtime code. Authentication,
site binding, camera identity, schedule construction, switch preservation,
original-page backups, readback, Undo and comparison publication retain their
existing checks. This change does not write Watchful or any camera by itself.

## Verification

The actual-handler suite exercises Beulah preview and apply, intrusion plus
independent light/sound schedule readback, unchanged switches and zone, rejected
zones before camera access, serial mismatch and a camera ignoring a save.
Intl comparisons cover winter/summer and the 2026/2027 DST transition boundaries;
a pre-2010 counterexample documents the historical distinction.

Run the focused Camera Schedule Verification workflow, including backend/settings
tests, TypeScript check, committed build verification and schedule browser cases,
before deployment. Record production verification separately with no private
customer/device readings in this public repository.

## Deployment and rollback

Deploy the existing Tech Check `cos-match-watchful` with the reviewed entrypoint
and unchanged `camera.ts`, `watchful.ts` and `match.ts`; retain its existing
in-function authorization and `verify_jwt=false` configuration. No schema change.

Rollback: redeploy these four files from
`4bd9b0e9de60368895fea5ecf2fbd6509c6cfc37`. This restores the previous strict
timezone check. Camera settings already changed through a user's later Match
action remain governed by that run's existing backed-up Undo process.
