# A row's own column H label no longer stops the Sniper and CAM V checks

Operations (`tughscoxralhofrckvxy`), `cos-sheets-placement-publish`, `/endpoint-source` only. James 29 Dec 12:20 PM CT: "Fix it to where it's never going to have an issue … for sniper."

## Why
The 2027 tracker's MHELP MATCH INDEX column H ("MHELP SOURCE EXPORT") says where the rows came from. The tracker reader refuses the whole tracker unless every row carries one and the same label. Three edits for unit swaps gave a few rows their own label (28 Dec 05:10 UTC, Helios 012/020; 29 Dec 16:55 UTC, Solar Spotter 049 and Rangers 007/025), and each time every Sniper / CAM V check was held and the saved Fleet board stopped until the cells were put back.

## The change
`source/trackerLabels.mjs` (`evenTrackerLabels`): in the downloaded copy, before the unchanged reader sees it, column H is made the same on every row: the valid label most rows carry goes on every row that has a unit (blank ones too), and a stray cell on a row with no unit is cleared. It logs how many rows it changed and which labels it found. When no row carries a valid label it changes nothing and the reader refuses as before. Product IDs, unit names, customers, placements, IPs and the new-unit rule (28 Dec) are unchanged. `source/newUnits.mjs` calls it where it keeps the download; everything else in `source/` is the 28 Dec folder byte for byte.

## Deploy
verify_jwt off, `deno.json` `{"nodeModulesDir":"auto","imports":{"jose":"npm:jose@6.2.12"}}`, `index.ts` importing `source/serve.ts` of this folder by raw URL at the merge commit. Check: the next sweep (:00/:15/:30/:45) publishes about 35 of 45.

## Rollback
The live v30 loader: the same `index.ts` importing `endpoint-source-new-units-20261228/source/serve.ts` at `de373945004a9357e4889a242f216ed93727d2d5`.

Test: `operations/tests/endpoint-source-tracker-labels.test.mjs` (the real reader on a made-up sheet).
