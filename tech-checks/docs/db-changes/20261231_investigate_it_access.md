# Investigate: IT gets everything the Owner can do (31 Dec 2026)

James, 7:47 AM CT: "Make victors footage request area look exactly like mine." Asked what IT may do in Cases, he chose "Everything I can do".

## Change
- `cos-investigations/api.ts` `owner()`: the bound Owner (`cos_investigator_owner`) as before, **or** an IT account that is active, not archived, has a confirmed sign-in and does not need a new password, while the bound Owner is still an active Owner. Either way the function works in the bound Owner's cases (`owner_id` = the bound Owner), so a case IT starts is filed under the Owner and the worker, Vision tasks, `repairPlayback` and the stopped-case alerts are unchanged. IT can list, open, start, approve, stop and ask again, like the Owner.
- Screen: the Cases switch and "Looking for an investigation report?" show once the case list answers, which now happens for IT too. Two labels read "Owner and IT".
- No table, SQL function, cron, audit action or secret change.

## Not changed
- Stopped-case and ready-report alerts still go to the bound Owner only.
- Nothing records which person pressed Approve (the case table has no such column).

## Deploy (done 31 Dec: v32 pinned to `fadbbf4`)
`cos-investigations` as a loader pinned to the merge commit (live was v31, a loader pinned to `96feebe`).

## Rollback
Redeploy the loader pinned to `96feebe6718c3176e773487223f8b9fc32e39cb1`, then revert the merge.
