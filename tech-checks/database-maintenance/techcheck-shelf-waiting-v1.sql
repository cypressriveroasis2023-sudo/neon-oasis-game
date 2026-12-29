-- Shelf: "Not ready yet" (James, 29 Dec 2026: "A"). A unit can stand on the shop's rack and still need something: HD253 was tested
-- good but two cameras had no SD card, and only the tape on it said so. IT (or the Owner) says what it needs; it is listed beside
-- the ready units until it is tested onto the shelf, sent out, or taken off the list. It never counts as ready.
-- Tech Check. Additive, plus one key ('waiting') in shelf_v1 by anchored edit. Any order with the screens is safe.
create table if not exists app_private.shelf_waiting(
  id uuid primary key default gen_random_uuid(), equipment_key text not null, family text not null, unit_tag text not null,
  needs jsonb not null default '[]'::jsonb, note text not null default '',
  noted_by uuid not null, noted_by_name text not null, noted_at timestamptz not null default now(),
  done_at timestamptz, done_by_name text);
create unique index if not exists shelf_waiting_one_open on app_private.shelf_waiting(equipment_key) where done_at is null;
alter table app_private.shelf_waiting enable row level security;
revoke all on app_private.shelf_waiting from public, anon, authenticated;

-- Still waiting: in the shop, free, and not tested onto the shelf or sent anywhere since it was written down.
create or replace function app_private.shelf_waiting_v1() returns setof app_private.shelf_waiting language sql stable security definer set search_path to '' as $$
  select w.* from app_private.shelf_waiting w join app_private.techcheck_units e on e.equipment_key = w.equipment_key and e.tracker_state = 'shop'
   where w.done_at is null
     and not exists(select 1 from app_private.techcheck_transfer_reservations r where r.equipment_key = w.equipment_key)
     and not exists(select 1 from app_private.shelf_stock s where s.equipment_key = w.equipment_key and s.tested_at > w.noted_at)
     and not exists(select 1 from app_private.techcheck_transfers t, jsonb_array_elements(t.manifest) m where t.created_at > w.noted_at and t.state <> 'cancelled' and m->>'equipment_key' = w.equipment_key)
     and app_private.techcheck_transfer_custody_hold_v1(w.equipment_key) is null
$$;
create or replace function public.shelf_wait_v1(p_key text, p_needs jsonb, p_note text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e record; h text; v_name text; v_note text := btrim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g')); v_needs jsonb;
begin
  perform app_private.shelf_it_v1();
  if jsonb_typeof(p_needs) is distinct from 'array' then raise exception 'Tap what it needs.'; end if;
  select coalesce(jsonb_agg(distinct btrim(n)), '[]'::jsonb) into v_needs from jsonb_array_elements_text(p_needs) n where btrim(n) <> '';
  if v_needs = '[]'::jsonb and v_note = '' then raise exception 'Tap what it needs.'; end if;
  if jsonb_array_length(v_needs) > 10 or exists(select 1 from jsonb_array_elements_text(v_needs) n where length(n) > 40) or length(v_note) > 200 then raise exception 'Keep it short: what does it need?'; end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(p_key, ''), 2));
  select equipment_key, canonical_family, unit_tag, tracker_state into e from app_private.techcheck_units where equipment_key = p_key;
  if not found or e.canonical_family not in ('Sniper','Ranger','Spotter','Solar Spotter') then raise exception 'Pick a Sniper, Ranger, Spotter or Solar Spotter.'; end if;
  if e.tracker_state is distinct from 'shop' then raise exception '% % is not in the shop.', e.canonical_family, e.unit_tag; end if;
  h := app_private.techcheck_transfer_custody_hold_v1(p_key);
  if h is null and exists(select 1 from app_private.techcheck_transfer_reservations where equipment_key = p_key) then h := 'Already sent to a tech or waiting on a return'; end if;
  if h is not null then raise exception '% % cannot go on this list: %.', e.canonical_family, e.unit_tag, h; end if;
  select coalesce(nullif(btrim(full_name), ''), username) into v_name from public.profiles where user_id = auth.uid();
  -- It was on the shelf as ready: it is not any more.
  update app_private.shelf_stock set removed_at = now(), removed_by_name = v_name where removed_at is null and id in (select s.id from app_private.shelf_ready_v1() s where s.equipment_key = p_key);
  update app_private.shelf_waiting set done_at = now(), done_by_name = v_name where equipment_key = p_key and done_at is null;
  insert into app_private.shelf_waiting(equipment_key, family, unit_tag, needs, note, noted_by, noted_by_name, noted_at) values (p_key, e.canonical_family, e.unit_tag, v_needs, v_note, auth.uid(), v_name, clock_timestamp());
  return public.shelf_v1();
end $$;
create or replace function public.shelf_wait_done_v1(p_id uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  perform app_private.shelf_it_v1();
  update app_private.shelf_waiting set done_at = now(), done_by_name = (select coalesce(nullif(btrim(full_name), ''), username) from public.profiles where user_id = auth.uid()) where id = p_id and done_at is null;
  return public.shelf_v1();
end $$;
do $$ declare f text; begin
  foreach f in array array['public.shelf_wait_v1(text,jsonb,text)','public.shelf_wait_done_v1(uuid)'] loop
    execute 'revoke all on function ' || f || ' from public, anon'; execute 'grant execute on function ' || f || ' to authenticated'; end loop;
  revoke all on function app_private.shelf_waiting_v1() from public, anon, authenticated;
end $$;
do $$ declare d text := pg_get_functiondef('public.shelf_v1()'::regprocedure); a text := '    ''techs'', coalesce(('; b text; begin
  if position('''waiting''' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception 'shelf_v1 changed'; end if;
  b := '    ''waiting'', coalesce((select jsonb_agg(jsonb_build_object(''id'', w.id, ''key'', w.equipment_key, ''type'', w.family, ''tag'', w.unit_tag, ''needs'', w.needs, ''note'', w.note, ''by'', w.noted_by_name, ''at'', w.noted_at) order by w.family, w.unit_tag) from app_private.shelf_waiting_v1() w), ''[]''::jsonb),' || chr(10);
  execute replace(d, a, b || a);
end $$;
