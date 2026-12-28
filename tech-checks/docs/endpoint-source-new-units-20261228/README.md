# A unit new in mHelp no longer stops the Sniper and CAM V checks

**Live 28 Dec 2026 15:44 UTC as v30, loader pinned to `de373945004a9357e4889a242f216ed93727d2d5` (James's go).** The 15:45 UTC sweep published 35 of 45. Operations (`tughscoxralhofrckvxy`), `cos-sheets-placement-publish`, `/endpoint-source` only.

## Why
Helios 021 to 030 (2351454, 2351455, 2351457 to 2351464) were added in mHelpDesk between 14:58 and 15:09 UTC. They are not on the 2027 tracker (UNIT OVERVIEW and MHELP MATCH INDEX end at row 926, 925 units; mHelp has 935). The tracker reader refuses the whole census when one Product ID is missing, so from the 15:15 UTC sweep on it answered 503 ("Protected 2027 Product-ID/IP evidence is unavailable or changed") and all 45 Snipers / CAM Vs were held: published 0.

## The change
`source/newUnits.mjs`: when the read is refused and some units are on **neither** tracker tab, those units are left out and read again from the same downloaded copy, then added back with no IP and the review reason `not_on_2027_tracker`, so only they are held. At most 100, and fewer than half of the list. Everything else still refuses the whole read: a unit on one tab only, a doubled unit, a row mHelp does not have, an emptied tracker. The reader, publisher and `/camera-snapshot-source` are unchanged.

## Deploy
verify_jwt off, `deno.json` `{"nodeModulesDir":"auto","imports":{"jose":"npm:jose@6.2.12"}}`, `index.ts` importing `source/serve.ts` of this folder by raw URL at the merge commit. Check: the next sweep (:00/:15/:30/:45) publishes about 35 of 45.

## Rollback
The live v29 loader: the same `index.ts` importing `endpoint-source-inventory-grace-20261127/source/serve.ts` at `c1733c19d1ad289cf3f887ddb195520add8f5f81`.
