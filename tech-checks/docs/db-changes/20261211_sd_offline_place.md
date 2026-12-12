# SD cards: offline is not "could not check"; shop/field from the board's A# link (11 Dec 2026)

James, 11 Dec 2026, 4:40 PM CT: "if it says offline then it shouldnt be in the 'could not check' tab … some say its in the shop
and other say field but it seems like its not updating the camera walls."

Applied live on Tech Check `goqrnolcvqnirjmzaeyk`:

- Migration `cos_sd_check_v2_place_offline` (`tech-checks/database-maintenance/cos-sd-check-v2.sql`)
  - New `app_private.cos_camera_place_v1(camera_id)`: shop/field and customer in the board's own order —
    hand A# link (`cos_mhelp_unit_link`), then the camera's `mhelp_product_id`, then a name match.
  - `public.cos_sd_targets_v1` and `public.cos_wall_read_v1` use it, so the SD tab, the Wall and the board agree.
  - `app_private.sd_check_results.verdict` allows `offline`; `cos_sd_report_v1` counts it and sorts it after red.
  - Saved rows from the last 7 days re-placed and re-judged: unreached and not in the shop → `offline`;
    unreached in the shop → grey "In the shop · could not reach the camera".
- Migration `cos_sd_check_v2_not_checked`: `notChecked` counts only cameras never tried that day (a camera waiting
  for its second try already has a result). Yesterday read 106 "not checked" that were all second-try waits.
- `cos-sd-check` **v4** (`rules.ts` `judge`): an unreached camera not in the shop is `offline`. The 6:59 AM email
  has an "OFFLINE IN THE FIELD" group; grey is now "IN THE SHOP".

Still no placement for SPOTTER 019, 028, 199, 250, SS HYBRID 215, SS023.1 (no A# link and no name match).

Rollback: re-apply the v1 bodies of `cos_sd_targets_v1`, `cos_wall_read_v1`, `cos_sd_report_v1` from
`tech-checks/database-maintenance/cos-sd-check-v1.sql` and the wall record, then
`update app_private.sd_check_results set verdict='grey' where verdict='offline';`
`drop function app_private.cos_camera_place_v1(bigint);` and restore the verdict check without `offline`.
Redeploy `cos-sd-check` v3 (repo commit before this change).
