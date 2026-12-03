-- Tech Check: a row whose own name cannot be matched to mHelp counts as not on mHelp.
-- Applied 2026-12-03 15:48 UTC (migration techcheck_mhelp_follow_unreadable_v1), James ("alpha 010 is not a unit anymore, i have helios 010 now"). Safe to run twice.
--
-- Why: one equipment_master row, "ALPHA 010" (key helios:010), has a name Tech Check cannot read, so its flag in
-- app_private.techcheck_equipment_mhelp was "unknown" (on_mhelp null) and it stayed on IT's Check Out list and in
-- Service's returns picker. mHelp lists the unit as Helios 010 (its own row). ALPHA 010 is the only such row, and
-- the refresh only adds rows whose names it can read, so this rule touches nothing else.
--
-- What: one word in public.cos_mhelp_follow_apply_v1 (anchored edit): the flag for an unreadable name is false, not
-- null. Then the refresh is run once so the flags are rebuilt by the new rule. equipment_master is NOT changed.
-- The row comes off both lists the same way the old tracker rows did, and the server refuses it as
-- "Not on the mHelp equipment list".
--
-- The block proves itself before it commits: exactly the unknown rows change, no unknown row is left, and the units
-- offered on the Check Out list are the same as before apart from those rows.

do $edit$
declare v_src text; v_def text; v_new text; v_run jsonb;
  v_anchor text := 'case when x.key is null then null else k.key is not null end';
  v_before jsonb; v_after jsonb; v_unknown text[]; n_false_before int; n_false_after int; n_null_after int;
  v_off_before text; v_off_after text;
begin
  select p.prosrc, pg_get_functiondef(p.oid) into v_src, v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'cos_mhelp_follow_apply_v1';
  if position('case when x.key is null then false else k.key is not null end' in v_src) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'cos_mhelp_follow_apply_v1 is not the text this change was written against. Nothing changed.';
  end if;

  select coalesce(array_agg(equipment_key), '{}') into v_unknown from app_private.techcheck_equipment_mhelp where on_mhelp is null;
  select count(*) into n_false_before from app_private.techcheck_equipment_mhelp where on_mhelp is false;
  perform set_config('request.jwt.claims', '{"sub":"05bf20fe-19f7-4db7-ac05-5b2a5f681fdf","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', '05bf20fe-19f7-4db7-ac05-5b2a5f681fdf', true);
  v_before := public.techcheck_transfer_context_v1();
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  v_new := replace(v_def, v_anchor, 'case when x.key is null then false else k.key is not null end');
  execute v_new;
  v_run := public.cos_mhelp_follow_apply_v1();
  if v_run->>'status' is distinct from 'applied' then
    raise exception 'The refresh did not run (%), so the flags were not rebuilt. Nothing changed.', v_run::text;
  end if;

  perform set_config('request.jwt.claims', '{"sub":"05bf20fe-19f7-4db7-ac05-5b2a5f681fdf","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', '05bf20fe-19f7-4db7-ac05-5b2a5f681fdf', true);
  v_after := public.techcheck_transfer_context_v1();
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  select count(*) into n_false_after from app_private.techcheck_equipment_mhelp where on_mhelp is false;
  select count(*) into n_null_after from app_private.techcheck_equipment_mhelp where on_mhelp is null;
  select md5(coalesce(string_agg(e->>'equipment_key', ',' order by e->>'equipment_key'), '')) into v_off_before from jsonb_array_elements(v_before->'equipment') e
   where (e->>'supported')::boolean and not (e->>'reserved')::boolean and e->>'tracker_state' = 'shop' and e->>'hold_reason' is null
     and not (e->>'equipment_key' = any(v_unknown));
  select md5(coalesce(string_agg(e->>'equipment_key', ',' order by e->>'equipment_key'), '')) into v_off_after from jsonb_array_elements(v_after->'equipment') e
   where (e->>'supported')::boolean and not (e->>'reserved')::boolean and e->>'tracker_state' = 'shop' and e->>'hold_reason' is null;

  if cardinality(v_unknown) = 0 or cardinality(v_unknown) > 3 or n_null_after <> 0
     or (v_run->>'placement_changes')::int = 0 and (v_run->>'added')::int = 0 and n_false_after <> n_false_before + cardinality(v_unknown)
     or (v_run->>'placement_changes')::int = 0 and (v_run->>'added')::int = 0 and v_off_before is distinct from v_off_after
     or exists(select 1 from jsonb_array_elements(v_after->'equipment') e where e->>'equipment_key' = any(v_unknown)) then
    raise exception 'Check failed, nothing changed: unknown rows %, unknown left %, not-on-mHelp % -> %, offered same %, run %',
      v_unknown, n_null_after, n_false_before, n_false_after, v_off_before is not distinct from v_off_after, (v_run - 'changes' - 'kept')::text;
  end if;
end $edit$;

-- Rollback: in public.cos_mhelp_follow_apply_v1 put "then null" back in
--   case when x.key is null then false else k.key is not null end
-- and run select public.cos_mhelp_follow_apply_v1(); the row shows on both lists again.
