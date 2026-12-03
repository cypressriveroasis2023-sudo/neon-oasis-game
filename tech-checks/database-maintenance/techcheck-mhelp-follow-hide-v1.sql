-- Tech Check: units that are not on mHelp no longer show on IT's Check Out list at all.
-- Applied 2026-12-03 15:36 UTC, James's go ("240 and 227 are not in mhelp / yes proceed go"). Safe to run twice. Rollback at the end.
--
-- Why: after techcheck-mhelp-follow-v1 the old 2026-tracker rows that mHelp does not list (101 the handoff
-- supports, 224 in all) still showed on the list as "Not on the mHelp equipment list". They read as missing units.
-- They are not units: none was ever handed over, returned or on a truck.
--
-- What: one line added to app_private.techcheck_transfer_context_core_v1 (anchored on md5
-- 0c9536b4fb2ccbf74c6107c5e77244c1): the equipment list leaves out a row whose flag says on_mhelp = false.
-- equipment_master is NOT changed (the camera check reads it), and the hold in techcheck_transfer_custody_hold_v1
-- stays, so the server still refuses such a unit. A row comes back by itself when mHelp lists its name: the flag
-- is rebuilt every 30 minutes by cos_mhelp_follow_apply_v1.
--
-- The block proves itself before it commits: the units offered must be exactly the same before and after, the
-- list must shrink by exactly the flagged rows, and no "Not on the mHelp equipment list" row may be left.

do $edit$
declare v_src text; v_def text; v_new text;
  v_anchor text := E'rules.workflow_type=e.canonical_family;\n end if;';
  v_before jsonb; v_after jsonb; n_hidden int;
  n_rows_before int; n_rows_after int; n_left int; v_off_before text; v_off_after text;
begin
  select p.prosrc, pg_get_functiondef(p.oid) into v_src, v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app_private' and p.proname = 'techcheck_transfer_context_core_v1';
  if position('techcheck_equipment_mhelp' in v_src) > 0 then return; end if;
  if md5(v_src) <> '0c9536b4fb2ccbf74c6107c5e77244c1' or (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'techcheck_transfer_context_core_v1 is not the text this change was written against. Nothing changed.';
  end if;

  -- read the list as the Test IT account, before and after
  perform set_config('request.jwt.claims', '{"sub":"05bf20fe-19f7-4db7-ac05-5b2a5f681fdf","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', '05bf20fe-19f7-4db7-ac05-5b2a5f681fdf', true);
  v_before := public.techcheck_transfer_context_v1();

  v_new := replace(v_def, v_anchor, E'rules.workflow_type=e.canonical_family\n'
    || E'   where not exists(select 1 from app_private.techcheck_equipment_mhelp f where f.equipment_key=e.equipment_key and f.on_mhelp is false);\n end if;');
  execute v_new;

  v_after := public.techcheck_transfer_context_v1();
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  select count(*) into n_hidden from app_private.techcheck_equipment_mhelp where on_mhelp is false;
  n_rows_before := jsonb_array_length(v_before->'equipment');
  n_rows_after := jsonb_array_length(v_after->'equipment');
  select count(*) into n_left from jsonb_array_elements(v_after->'equipment') e where e->>'hold_reason' = 'Not on the mHelp equipment list';
  select md5(coalesce(string_agg(e->>'equipment_key', ',' order by e->>'equipment_key'), '')) into v_off_before from jsonb_array_elements(v_before->'equipment') e
   where (e->>'supported')::boolean and not (e->>'reserved')::boolean and e->>'tracker_state' = 'shop' and e->>'hold_reason' is null;
  select md5(coalesce(string_agg(e->>'equipment_key', ',' order by e->>'equipment_key'), '')) into v_off_after from jsonb_array_elements(v_after->'equipment') e
   where (e->>'supported')::boolean and not (e->>'reserved')::boolean and e->>'tracker_state' = 'shop' and e->>'hold_reason' is null;

  if n_hidden = 0 or n_rows_after <> n_rows_before - n_hidden or n_left <> 0 or v_off_before is distinct from v_off_after then
    raise exception 'Check failed, nothing changed: rows % -> %, flagged %, still blocked %, offered same %',
      n_rows_before, n_rows_after, n_hidden, n_left, v_off_before is not distinct from v_off_after;
  end if;
  raise notice 'Check Out list rows % -> % (% left out), offered units unchanged', n_rows_before, n_rows_after, n_hidden;
end $edit$;

-- Rollback: re-create app_private.techcheck_transfer_context_core_v1 without the "where not exists(... techcheck_equipment_mhelp ...)"
-- line (its text before this change has md5 0c9536b4fb2ccbf74c6107c5e77244c1; see techcheck-handoff-activation-v1.sql).
