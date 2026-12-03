-- Tech Check: Service's "What are you bringing back?" picker shows mHelp's own unit name.
-- Applied 2026-12-03 15:45 UTC, James's go ("go"), migration techcheck_returns_picker_names_v1. Safe to run twice. Rollback at the end.
--
-- Why: the picker printed family + number (canonical_family || ' ' || unit_tag). Two mHelp units can share those,
-- so 29 names showed twice (SOLAR STAND 051 and ST 051 both read "Solar Stand 72 51"; Sniper 148 and Thermal
-- Sniper 148 both read "Sniper 148"). A tech could not tell which one they were picking.
--
-- What: the `name` of each picker row is now mHelp's unit name (app_private.techcheck_equipment_mhelp.unit_number,
-- rebuilt every 30 minutes). When that name does not contain the family and number a tech may type, they are added
-- in brackets: "RSU 012 (CAMV 12)", "ST 051 (Solar Stand 72 51)". So both ways of searching still find the unit.
-- A row with no mHelp name uses Tech Check's own label the same way ("ALPHA 010 (Helios 010)"). The first try gave
-- such a row plain family + number; this file's own check refused it, because it then read the same as the real
-- Helios 010, and nothing was changed.
-- Display only: the picker still sends the same equipment key, and nothing is stored from the name.
-- equipment_master is NOT changed (its source_label is read by the camera check).

create or replace function app_private.techcheck_equipment_display_name_v1(p_key text, p_family text, p_tag text, p_label text) returns text
 language sql stable set search_path to ''
as $f$
 select case
   when n.nm is null then p_family || ' ' || p_tag
   when (select bool_and(position(tok in lower(n.nm)) > 0) from regexp_split_to_table(lower(p_family || ' ' || p_tag), '\s+') tok) then n.nm
   else n.nm || ' (' || p_family || ' ' || p_tag || ')' end
 from (select coalesce((select nullif(btrim(f.unit_number), '') from app_private.techcheck_equipment_mhelp f where f.equipment_key = p_key),
                       nullif(btrim(p_label), '')) as nm) n
$f$;
revoke all on function app_private.techcheck_equipment_display_name_v1(text, text, text, text) from public, anon, authenticated;

-- Anchored edit of app_private.techcheck_ticketfree_context_v1 (md5 434e00d608410e93f11d359c0ab28a5e).
-- The block proves itself before it commits: read as the Test Service account, the same units in the same order,
-- truck and returns identical, every name different from every other, and every unit still found by its old
-- family + number.
do $edit$
declare v_src text; v_def text; v_new text;
  v_anchor text := E'''name'',canonical_family||'' ''||unit_tag)';
  v_before jsonb; v_after jsonb; n_rows int; n_names int; n_changed int; n_findable int; v_keys_before text; v_keys_after text;
begin
  select p.prosrc, pg_get_functiondef(p.oid) into v_src, v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app_private' and p.proname = 'techcheck_ticketfree_context_v1';
  if position('techcheck_equipment_display_name_v1' in v_src) > 0 then return; end if;
  if md5(v_src) <> '434e00d608410e93f11d359c0ab28a5e' or (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'techcheck_ticketfree_context_v1 is not the text this change was written against. Nothing changed.';
  end if;

  perform set_config('request.jwt.claims', '{"sub":"b9465a4e-c003-4205-8154-56792c9cfed9","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'b9465a4e-c003-4205-8154-56792c9cfed9', true);
  v_before := public.techcheck_ticketfree_context_v1();

  v_new := replace(v_def, v_anchor, E'''name'',app_private.techcheck_equipment_display_name_v1(equipment_key,canonical_family,unit_tag,source_label))');
  execute v_new;

  v_after := public.techcheck_ticketfree_context_v1();
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  n_rows := jsonb_array_length(v_after->'equipment');
  select string_agg(e->>'equipment_key', ',' order by o) into v_keys_before from jsonb_array_elements(v_before->'equipment') with ordinality x(e, o);
  select string_agg(e->>'equipment_key', ',' order by o) into v_keys_after from jsonb_array_elements(v_after->'equipment') with ordinality x(e, o);
  select count(distinct lower(e->>'name')) into n_names from jsonb_array_elements(v_after->'equipment') e;
  select count(*) into n_changed from jsonb_array_elements(v_after->'equipment') with ordinality a(e, o)
    join jsonb_array_elements(v_before->'equipment') with ordinality b(e, o) on a.o = b.o where a.e->>'name' is distinct from b.e->>'name';
  select count(*) into n_findable from jsonb_array_elements(v_after->'equipment') e
   where (select bool_and(position(tok in lower((e->>'name') || ' ' || (e->>'equipment_key'))) > 0)
            from regexp_split_to_table(lower((e->>'family') || ' ' || (e->>'unit_tag')), '\s+') tok);

  if n_rows = 0 or v_keys_before is distinct from v_keys_after or n_names <> n_rows or n_findable <> n_rows or n_changed = 0
     or (v_before->'truck') is distinct from (v_after->'truck') or (v_before->'returns') is distinct from (v_after->'returns') then
    raise exception 'Check failed, nothing changed: rows %, same units %, different names %, still found %, names changed %, truck same %, returns same %',
      n_rows, v_keys_before is not distinct from v_keys_after, n_names, n_findable, n_changed,
      (v_before->'truck') is not distinct from (v_after->'truck'), (v_before->'returns') is not distinct from (v_after->'returns');
  end if;
end $edit$;

-- Rollback: in app_private.techcheck_ticketfree_context_v1 put 'name',canonical_family||' '||unit_tag) back in place of the
-- techcheck_equipment_display_name_v1(...) call (text with md5 434e00d608410e93f11d359c0ab28a5e), then
-- drop function app_private.techcheck_equipment_display_name_v1(text, text, text, text);
