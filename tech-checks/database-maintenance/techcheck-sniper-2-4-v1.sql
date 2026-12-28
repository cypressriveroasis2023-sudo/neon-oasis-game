-- Sniper 2- and Sniper 4- units are Snipers in Tech Check (James, 28 Dec 2026: newer style, "they would be considered snipers").
-- equipment_master files them as families "Sniper 2" / "Sniper 4" with the bare number, and the camera sweep and the mHelp follow
-- read them that way, so those rows are NOT changed. Tech Check reads its equipment through this view instead: family Sniper,
-- number 2-344 / 4-101 (mHelp's own name). The prefix stays because Sniper 101 and Sniper 4-101 are two different units.
create or replace view app_private.techcheck_units as
  select e.equipment_key,
    case when e.canonical_family in ('Sniper 2', 'Sniper 4') then right(e.canonical_family, 1) || '-' || btrim(e.unit_tag) else e.unit_tag end as unit_tag,
    e.source_family, case when e.canonical_family in ('Sniper 2', 'Sniper 4') then 'Sniper' else e.canonical_family end as canonical_family,
    e.workflow_type, e.source_label, e.tracker_state, e.updated_at
  from public.equipment_master e;
revoke all on app_private.techcheck_units from public, anon, authenticated;

-- Point Tech Check's own functions at the view. The camera, tracker and mHelp functions keep the table.
do $$
declare p record; d text; n text; names text[] := array['it_adjust_service_truck_inventory_v3','it_load_service_truck_unit_v1','it_prepare_service_truck_unit_restock_v1',
  'owner_resolve_techcheck_transfer_v1','receive_techcheck_ticketfree_return_v1','service_accept_truck_restock_v1','service_use_permanent_truck_unit_v1','shelf_put_v1','shelf_ready_v1',
  'submit_techcheck_ticketfree_return_v1','submit_techcheck_ticketfree_unlinked_v1','submit_techcheck_transfer_core_v1','submit_techcheck_transfer_v2','techcheck_handoff_covering_v1',
  'techcheck_handoff_gaps_v1','techcheck_handoff_next_step_v1','techcheck_repair_done_v1','techcheck_repairs_open_v1','techcheck_selftest_body_v1','techcheck_selftest_day_v1',
  'techcheck_ticketfree_context_v1','techcheck_transfer_accept_to_truck_v1','techcheck_transfer_checkin_release_v1','techcheck_transfer_context_core_v1','techcheck_transfer_custody_hold_v1',
  'techcheck_transfer_legacy_guard_v1','techcheck_transfer_legacy_ticket_guard_v1','truck_count_unit_v1','truck_from_it_v1','truck_give_v1','truck_held_v1','truck_take_v1'];
begin
  for p in select f.oid, f.proname from pg_proc f where f.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace) and f.proname = any(names)
      and f.prosrc like '%public.equipment_master%' loop
    d := pg_get_functiondef(p.oid);
    n := replace(replace(d, 'public.equipment_master', 'app_private.techcheck_units'), '=equipment_master.', '=techcheck_units.');
    if p.proname = 'truck_count_unit_v1' then
      -- "2 344", "2-344" and plain "344" all find Sniper 2-344. A plain number that is also a regular Sniper stays the regular one.
      n := replace(n, 'v_tag text := btrim(coalesce(p_tag, ''''));', 'v_tag text := case when p_type = ''Sniper'' then regexp_replace(btrim(coalesce(p_tag, '''')), ''^([24])\s*[- ]\s*'', ''\1-'') else btrim(coalesce(p_tag, '''')) end;');
      n := replace(n, 'ltrim(lower(btrim(x.unit_tag)), ''0'') = v_loose', 'v_loose in (ltrim(lower(btrim(x.unit_tag)), ''0''), regexp_replace(lower(btrim(x.unit_tag)), ''^[24]-0*'', ''''))');
      if position('^([24])' in n) = 0 or position('^[24]-0*' in n) = 0 then raise exception 'truck_count_unit_v1 changed'; end if;
    end if;
    if p.proname = 'techcheck_selftest_day_v1' then
      -- the nightly walk carries a Sniper 4- through the whole day, and a regular one as its replacement
      n := replace(n, 'order by e.unit_tag desc limit 2', 'order by (e.unit_tag = (select max(v.unit_tag) from app_private.techcheck_units v where v.unit_tag ~ ''^4-'' and app_private.techcheck_transfer_custody_hold_v1(v.equipment_key) is null)) desc nulls last, e.unit_tag desc limit 2');
      if position('^4-' in n) = 0 then raise exception 'techcheck_selftest_day_v1 changed'; end if;
    end if;
    execute n;
  end loop;
end $$;

-- The mHelp follow keeps "installed in a swap" for 14 days by the name Tech Check wrote, so that one read uses the view too.
do $$
declare d text; a text := 'm.unit_tag, m.tracker_state' || E'\n' || '      from public.equipment_master m;';
begin
  if to_regprocedure('public.cos_mhelp_follow_apply_v1(bigint,boolean)') is null then return; end if;
  d := pg_get_functiondef('public.cos_mhelp_follow_apply_v1(bigint,boolean)'::regprocedure);
  if position('techcheck_units' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception 'cos_mhelp_follow_apply_v1 changed'; end if;
  execute replace(d, a, replace(a, 'public.equipment_master', 'app_private.techcheck_units'));
end $$;
