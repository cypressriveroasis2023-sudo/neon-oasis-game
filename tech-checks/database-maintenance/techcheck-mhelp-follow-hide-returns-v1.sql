-- Tech Check: units that are not on mHelp no longer show in Service's "What are you bringing back?" picker.
-- Applied 2026-12-03 15:40 UTC, James's go ("go"). Safe to run twice. Rollback at the end.
--
-- Same rule as techcheck-mhelp-follow-hide-v1.sql, for the ticket-free returns picker: one condition added to the
-- equipment list in app_private.techcheck_ticketfree_context_v1 (anchored on md5 5998958fa809808e666e635f54f2aa8d).
-- A row whose flag in app_private.techcheck_equipment_mhelp says on_mhelp = false is left out.
-- equipment_master is NOT changed. The truck list and the returns list in the same answer are not touched, and a
-- return already saved keeps its own unit name. A row comes back by itself when mHelp lists its name.
--
-- The block proves itself before it commits: read as the Test Service account, the truck and the returns must be
-- identical before and after, the picker must shrink by exactly the flagged rows, and no flagged row may be left.

do $edit$
declare v_src text; v_def text; v_new text;
  v_anchor text := E' from public.equipment_master where canonical_family is not null and nullif(btrim(unit_tag),'''') is not null;';
  v_before jsonb; v_after jsonb; n_hidden int; n_left int;
begin
  select p.prosrc, pg_get_functiondef(p.oid) into v_src, v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app_private' and p.proname = 'techcheck_ticketfree_context_v1';
  if position('techcheck_equipment_mhelp' in v_src) > 0 then return; end if;
  if md5(v_src) <> '5998958fa809808e666e635f54f2aa8d' or (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'techcheck_ticketfree_context_v1 is not the text this change was written against. Nothing changed.';
  end if;

  perform set_config('request.jwt.claims', '{"sub":"b9465a4e-c003-4205-8154-56792c9cfed9","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'b9465a4e-c003-4205-8154-56792c9cfed9', true);
  v_before := public.techcheck_ticketfree_context_v1();

  v_new := replace(v_def, v_anchor, E' from public.equipment_master where canonical_family is not null and nullif(btrim(unit_tag),'''') is not null\n'
    || E'  and not exists(select 1 from app_private.techcheck_equipment_mhelp f where f.equipment_key=equipment_master.equipment_key and f.on_mhelp is false);');
  execute v_new;

  v_after := public.techcheck_ticketfree_context_v1();
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  select count(*) into n_hidden from public.equipment_master m join app_private.techcheck_equipment_mhelp f on f.equipment_key = m.equipment_key
   where f.on_mhelp is false and m.canonical_family is not null and nullif(btrim(m.unit_tag), '') is not null;
  select count(*) into n_left from jsonb_array_elements(v_after->'equipment') e
   join app_private.techcheck_equipment_mhelp f on f.equipment_key = e->>'equipment_key' where f.on_mhelp is false;

  if n_hidden = 0 or jsonb_array_length(v_after->'equipment') <> jsonb_array_length(v_before->'equipment') - n_hidden or n_left <> 0
     or (v_before->'truck') is distinct from (v_after->'truck') or (v_before->'returns') is distinct from (v_after->'returns')
     or (v_before->'pending_count') is distinct from (v_after->'pending_count') then
    raise exception 'Check failed, nothing changed: picker % -> %, flagged %, flagged left %, truck same %, returns same %',
      jsonb_array_length(v_before->'equipment'), jsonb_array_length(v_after->'equipment'), n_hidden, n_left,
      (v_before->'truck') is not distinct from (v_after->'truck'), (v_before->'returns') is not distinct from (v_after->'returns');
  end if;
end $edit$;

-- Rollback: re-create app_private.techcheck_ticketfree_context_v1 without the "and not exists(... techcheck_equipment_mhelp ...)"
-- condition (its text before this change has md5 5998958fa809808e666e635f54f2aa8d; see techcheck-truck-extras-v1.sql).
