# Tech Check inventory · December 18, 2026

The deployment named `cos_mhelp_follow_one_reviewed_product_id` updates the existing private job's projection in `public.cos_mhelp_follow_apply_v1(bigint,boolean)`. A current support equipment label contains two plausible numbers. An independently reviewed Product ID binding identifies one tracker record. The narrow exception requires the exact source ID, label, category, placement and lifecycle, no source hold, one matching tracker key, no outstanding transfer reservation and no waiting return. It affects the temporary key only. Existing movement checks still apply. No global name parsing rule, camera, scheduler, permission, identity, customer or custody changes are included.

Rehearsal found only the reviewed Shop to Field change. Readback of the current list found no unreadable units or additional changes. The deployment record in Supabase contains the scoped ID. Do not post live inventory details here.

Rollback the code by removing the block between the Start and End reviewed A# exception comments, inclusive, from the stored routine. Before replacing it, verify that the resulting definition has MD5 af6a5670fd7e3bd37f6a284a07d1f3d3. If another change has landed, review it first. Preserve the placement log and recheck current custody and mHelp before any data correction.

Fleet's Force inventory uses the existing guarded mHelp run and reads its status and complete list via the authenticated cos-fix-list handler. It leaves normal schedules and operator overrides in place. To roll back the control, revert the client artifact and restore the prior cos-fix-list entry point, rules and handler.
