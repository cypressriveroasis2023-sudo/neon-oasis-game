-- Tech Check truck restart, part 2: each Service tech counts their own truck.
--
-- James, 23 Dec 2026: "I would like to start over ... have the techs verify the units on the truck and
-- all other equipment and start from the beginning, adding it to the truck." He chose: the tech counts
-- their own truck (units with a photo each, SIM cards, batteries) and signs; that count is the truck's
-- new starting point. Part 1 (migration techcheck_truck_restart_v1_snapshot_and_clear, same day) saved
-- what the app had on every truck in app_private.truck_restart_trucks.was and cleared the trucks.
--
-- What this adds (nothing existing is replaced except one anchored line in the photo read rule):
--   app_private.truck_count_unit_v1(tech, type, tag)   what COS knows about a unit a tech is counting
--   public.truck_count_state_v1()                      Service: do I still have to count? what did I count?
--   public.truck_count_check_v1(type, tag)             Service: check one unit number while counting
--   public.truck_count_submit_v1(...)                  Service: the signed count; puts it on the truck
--   public.owner_truck_restart_v1()                    Owner / IT: before, counted and now, per truck
--   truck_extra_units.came_from may be 'truck_count'
--   app_private.truck_move_file_v1: Owner / IT may open a count's photos
--
-- Rules of a count:
--   * One count per tech per restart. Sending the same count twice answers the same (no double).
--   * A unit: Sniper, Ranger, Spotter or Solar Spotter, its number, and the tech's own photo of it.
--     A number COS does not know is still counted and put on the truck (flagged for the manager);
--     the truck must match what is really on it.
--   * Refused, with the next step: a unit on another tech's truck in the app, a unit with an open IT
--     handoff that is not this tech's signed one, a unit waiting for IT's check-in.
--   * Each counted unit gets a row in app_private.techcheck_handoff_baseline (as on 25 Nov), so the
--     handoff rule treats it as handed over. Anything added later needs an IT handoff as before.
--   * Up to three SIM cards (the truck has three SIM places) and the four battery counts.
--   * Signed with the tech's own name, typed or drawn.
--
-- Safe to run twice.
--
-- Rollback (the counts already made stay as normal truck slots, extras and baseline rows):
--   drop function if exists public.truck_count_submit_v1(uuid, jsonb, jsonb, jsonb, text, jsonb);
--   drop function if exists public.truck_count_check_v1(text, text);
--   drop function if exists public.truck_count_state_v1();
--   drop function if exists public.owner_truck_restart_v1();
--   drop function if exists app_private.truck_count_unit_v1(uuid, text, text);
--   select definition from app_private.truck_accept_backup_v1 where fn = 'truck_move_file_v1 (before 20261223)';  -- execute it

begin;

-- ---------------------------------------------------------------- an extra may come from a count

do $$
declare c record;
begin
  for c in select k.conname from pg_constraint k join pg_class t on t.oid = k.conrelid join pg_namespace n on n.oid = t.relnamespace
            where n.nspname = 'app_private' and t.relname = 'truck_extra_units' and k.contype = 'c'
              and pg_get_constraintdef(k.oid) like '%came_from%' and pg_get_constraintdef(k.oid) not like '%truck_count%' loop
    execute format('alter table app_private.truck_extra_units drop constraint %I', c.conname);
    alter table app_private.truck_extra_units add constraint truck_extra_units_came_from_check
      check (came_from = any (array['it_handoff','tech_move','own_slot','owner','truck_count']));
  end loop;
end $$;

-- ---------------------------------------------------------------- Owner / IT may open a count's photos

insert into app_private.truck_accept_backup_v1(fn, definition)
select 'truck_move_file_v1 (before 20261223)', pg_get_functiondef(p.oid)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'app_private' and p.proname = 'truck_move_file_v1' and p.prosrc not like '%truck_restart_trucks%'
on conflict (fn) do nothing;

do $$
declare d text; a text := 'return exists(select 1 from app_private.truck_moves m';
  n text := 'if p.role::text in (''it'',''owner'') and exists(select 1 from app_private.truck_restart_trucks w
      where w.count->''photo_paths'' ? p_path or w.signature->>''path'' = p_path) then return true; end if;
  return exists(select 1 from app_private.truck_moves m';
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'app_private' and p.proname = 'truck_move_file_v1';
  if d like '%truck_restart_trucks%' then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'truck_move_file_v1 anchor not found exactly once'; end if;
  execute replace(d, a, n);
end $$;

-- ---------------------------------------------------------------- what COS knows about a counted unit

create or replace function app_private.truck_count_unit_v1(p_me uuid, p_type text, p_tag text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_tag text := btrim(coalesce(p_tag, '')); v_loose text; n integer; e public.equipment_master%rowtype;
  m app_private.techcheck_equipment_mhelp%rowtype; v_other text; v_mine boolean; v_block text; t app_private.techcheck_transfers%rowtype;
begin
  if p_type is null or p_type not in ('Sniper','Ranger','Spotter','Solar Spotter') then raise exception 'Pick Sniper, Ranger, Spotter or Solar Spotter.'; end if;
  if v_tag = '' or length(v_tag) > 40 then raise exception 'Type the unit number.'; end if;
  -- the exact number first; then the same number without leading zeros, only when that is one unit
  select x.* into e from public.equipment_master x left join app_private.techcheck_equipment_mhelp f on f.equipment_key = x.equipment_key
   where x.canonical_family = p_type and lower(btrim(x.unit_tag)) = lower(v_tag)
   order by (f.on_mhelp is true) desc, x.equipment_key limit 1;
  if not found then
    v_loose := ltrim(lower(v_tag), '0');
    select count(*) into n from public.equipment_master x where x.canonical_family = p_type and v_loose <> '' and ltrim(lower(btrim(x.unit_tag)), '0') = v_loose;
    if n = 1 then
      select x.* into e from public.equipment_master x where x.canonical_family = p_type and ltrim(lower(btrim(x.unit_tag)), '0') = v_loose;
    end if;
  end if;
  if e.equipment_key is not null then
    v_tag := btrim(e.unit_tag);
    select * into m from app_private.techcheck_equipment_mhelp f where f.equipment_key = e.equipment_key;
  end if;
  select coalesce(nullif(o.full_name, ''), o.username) into v_other
    from app_private.truck_unit_places_v1(p_type, v_tag) w join public.profiles o on o.user_id = w.service_tech_id
   where w.service_tech_id <> p_me limit 1;
  v_mine := exists(select 1 from app_private.truck_unit_places_v1(p_type, v_tag) w where w.service_tech_id = p_me);
  if v_other is not null then
    v_block := format('%s %s is on %s''s truck in the app, so it cannot be counted on yours. NEXT STEP: Read the number on the unit again. If it really is on your truck, leave it off and tell James.', p_type, v_tag, v_other);
  elsif e.equipment_key is not null then
    select x.* into t from app_private.techcheck_transfer_reservations h join app_private.techcheck_transfers x on x.id = h.transfer_id where h.equipment_key = e.equipment_key;
    if found and not (t.state = 'accepted' and t.service_actor = p_me) then
      if t.service_actor = p_me and t.state = 'awaiting_service' then
        v_block := format('IT handed you %s %s in the app and it is waiting for your signature. NEXT STEP: Leave it off this count. After the count, tap Receive a unit and sign for it.', p_type, v_tag);
      else
        v_block := format('%s %s has an open IT handoff to %s. NEXT STEP: Leave it off this count and tell IT (Teddy or Victor) it is on your truck.', p_type, v_tag, coalesce(t.service_name, 'another tech'));
      end if;
    elsif exists(select 1 from app_private.techcheck_ticketfree_returns_v1 r where r.state in ('waiting_it','identity_review')
                  and ((r.family = p_type and lower(r.unit_tag) = lower(v_tag)) or (r.used_family = p_type and lower(r.used_tag) = lower(v_tag)))) then
      v_block := format('%s %s was sent back to IT and is waiting for IT''s check-in. NEXT STEP: Leave it off this count and ask IT to finish that check-in.', p_type, v_tag);
    end if;
  end if;
  return jsonb_build_object('type', p_type, 'tag', v_tag, 'known', e.equipment_key is not null, 'equipment_key', e.equipment_key,
    'mhelp', m.placement, 'lifecycle', m.lifecycle, 'on_mhelp', m.on_mhelp, 'mine', v_mine, 'blocked', v_block);
end $$;
revoke all on function app_private.truck_count_unit_v1(uuid, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- Service: do I have to count?

create or replace function public.truck_count_state_v1() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles%rowtype; r app_private.truck_restarts%rowtype; w app_private.truck_restart_trucks%rowtype;
begin
  p := app_private.truck_me_v1();
  select * into r from app_private.truck_restarts order by opened_at desc limit 1;
  if not found then return jsonb_build_object('needed', false, 'me', coalesce(nullif(p.full_name, ''), p.username)); end if;
  select * into w from app_private.truck_restart_trucks where restart_id = r.id and service_tech_id = p.user_id;
  return jsonb_build_object('needed', w.counted_at is null, 'me', coalesce(nullif(p.full_name, ''), p.username),
    'restart_at', r.opened_at, 'counted_at', w.counted_at,
    'counted', case when w.counted_at is not null then jsonb_build_object(
      'units', coalesce((select jsonb_agg(jsonb_build_object('type', u->>'type', 'tag', u->>'tag')) from jsonb_array_elements(w.count->'units') u), '[]'::jsonb),
      'sims', coalesce(jsonb_array_length(w.count->'sims'), 0), 'stock', w.count->'stock') end);
end $$;
revoke all on function public.truck_count_state_v1() from public, anon;
grant execute on function public.truck_count_state_v1() to authenticated;

create or replace function public.truck_count_check_v1(p_type text, p_tag text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles%rowtype; c jsonb;
begin
  p := app_private.truck_me_v1();
  c := app_private.truck_count_unit_v1(p.user_id, p_type, p_tag);
  return c - 'equipment_key';
end $$;
revoke all on function public.truck_count_check_v1(text, text) from public, anon;
grant execute on function public.truck_count_check_v1(text, text) to authenticated;

-- ---------------------------------------------------------------- Service: the signed count

create or replace function public.truck_count_submit_v1(p_count uuid, p_units jsonb, p_sims jsonb, p_stock jsonb, p_note text, p_signature jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.profiles%rowtype; r app_private.truck_restarts%rowtype; w app_private.truck_restart_trucks%rowtype;
  v_name text; v_note text := btrim(coalesce(p_note, '')); u jsonb; c jsonb; v_units jsonb := '[]'; v_paths jsonb := '[]'; v_sims text[] := '{}';
  s public.service_truck_units%rowtype; v_place text; v_sim text; v_sig jsonb; k text; f text; n integer; v_qty integer;
  v_seen text[] := '{}'; v_checked jsonb := '[]'; v_stock jsonb := '{}'; v_line uuid; i integer; v_other text; rk text; reg public.unit_registry%rowtype;
begin
  p := app_private.truck_me_v1();
  v_name := coalesce(nullif(p.full_name, ''), p.username);
  if p_count is null then raise exception 'Tap Send again.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('truck-count:' || p.user_id::text, 7));
  select * into r from app_private.truck_restarts order by opened_at desc limit 1;
  if not found then raise exception 'There is no truck count to do right now.'; end if;
  select * into w from app_private.truck_restart_trucks where restart_id = r.id and service_tech_id = p.user_id for update;
  if found and w.counted_at is not null then
    if w.count_id = p_count then return public.truck_count_state_v1(); end if;
    raise exception 'Your truck count is already in. NEXT STEP: To change what is on your truck, use Receive a unit or Move or return a unit.';
  end if;

  -- ---- read and check everything before anything is saved
  if jsonb_typeof(p_units) is distinct from 'array' or jsonb_typeof(p_sims) is distinct from 'array' or jsonb_typeof(p_stock) is distinct from 'object' then
    raise exception 'The count did not arrive whole. Tap Send again.';
  end if;
  if jsonb_array_length(p_units) > 24 then raise exception 'That is more than 24 units. NEXT STEP: Tell James; he will add the rest.'; end if;
  if length(v_note) > 500 then raise exception 'Keep the note under 500 characters.'; end if;
  for u in select value from jsonb_array_elements(p_units) loop
    begin v_line := (u->>'line')::uuid; exception when others then v_line := null; end;
    if v_line is null then raise exception 'The count did not arrive whole. Tap Send again.'; end if;
    c := app_private.truck_count_unit_v1(p.user_id, u->>'type', u->>'tag');
    if c->>'blocked' is not null then raise exception '%', c->>'blocked'; end if;
    k := (c->>'type') || ':' || lower(c->>'tag');
    if k = any(v_seen) then raise exception '% % is in your count twice. NEXT STEP: Take one of them off.', c->>'type', c->>'tag'; end if;
    v_seen := v_seen || k;
    begin
      perform app_private.truck_move_photos_ok_v1(v_line, array[u->>'photo'], 1);
    exception when others then
      raise exception 'The photo of % % did not finish saving. NEXT STEP: Tap Send again. If it keeps happening, take that photo again.', c->>'type', c->>'tag';
    end;
    v_checked := v_checked || (c || jsonb_build_object('photo', u->>'photo'));
    v_paths := v_paths || to_jsonb(u->>'photo');
  end loop;
  if jsonb_array_length(p_sims) > 3 then raise exception 'A truck has three SIM places. NEXT STEP: Enter three and write the others in the note.'; end if;
  for v_sim in select app_private.sim_clean_v1(value) from jsonb_array_elements_text(p_sims) loop
    if v_sim is null then continue; end if;
    if v_sim !~ '^[0-9A-Z]{8,24}$' then raise exception 'SIM number % does not look right. NEXT STEP: Type the long number printed on the card.', v_sim; end if;
    if v_sim = any(v_sims) then raise exception 'SIM ending % is in your count twice.', right(v_sim, 4); end if;
    select coalesce(nullif(o.full_name, ''), o.username) into v_other from public.service_truck_sims x join public.profiles o on o.user_id = x.service_tech_id
     where x.service_tech_id <> p.user_id and app_private.sim_clean_v1(x.sim_number) = v_sim limit 1;
    if v_other is not null then raise exception 'SIM ending % is on %''s truck in the app. NEXT STEP: Read the card again. If it really is on your truck, leave it off and tell James.', right(v_sim, 4), v_other; end if;
    v_sims := v_sims || v_sim;
  end loop;
  foreach f in array array['recon_battery_qty','agm_12v_110ah_qty','litime_12v_100ah_qty','battery_12v_35ah_qty'] loop
    if jsonb_typeof(p_stock->f) is distinct from 'number' or (p_stock->>f) !~ '^[0-9]{1,3}$' then raise exception 'Enter a number for every battery type (0 if you have none).'; end if;
    v_stock := v_stock || jsonb_build_object(f, (p_stock->>f)::integer);
  end loop;
  if p_signature is null or coalesce(p_signature->>'method', '') not in ('typed','drawn') then raise exception 'Sign your count.'; end if;
  if p_signature->>'method' = 'drawn' then
    perform app_private.truck_move_photos_ok_v1(p_count, array[p_signature->>'path'], 1);
    v_sig := jsonb_build_object('method', 'drawn', 'path', p_signature->>'path', 'name', v_name, 'at', now());
  else
    if lower(regexp_replace(btrim(coalesce(p_signature->>'name', '')), '\s+', ' ', 'g')) <> lower(regexp_replace(btrim(v_name), '\s+', ' ', 'g')) then
      raise exception 'Type your full name exactly as it shows: %', v_name;
    end if;
    v_sig := jsonb_build_object('method', 'typed', 'name', v_name, 'at', now());
  end if;
  v_sig := v_sig || jsonb_build_object('statement', 'I looked at every unit, SIM card and battery on my truck. This count is what is on my truck right now.');

  -- ---- save it
  perform public.ensure_service_truck_baseline_v1(p.user_id);
  for c in select value from jsonb_array_elements(v_checked) loop
    perform pg_advisory_xact_lock(hashtextextended('truck:' || lower(c->>'type') || ':' || lower(c->>'tag'), 7));
    select w2.place into v_place from app_private.truck_unit_places_v1(c->>'type', c->>'tag') w2 where w2.service_tech_id = p.user_id limit 1;
    if v_place is null then
      if exists(select 1 from app_private.truck_unit_places_v1(c->>'type', c->>'tag')) then
        raise exception '% % was just put on another truck. NEXT STEP: Pull down to refresh and count again.', c->>'type', c->>'tag';
      end if;
      insert into app_private.techcheck_handoff_baseline(service_tech_id, service_tech_name, equipment_type, unit_tag, accepted_at, accepted_by, reason)
      values (p.user_id, v_name, c->>'type', c->>'tag', clock_timestamp(), v_name || ' (truck count)',
              'Counted on the truck by the tech at the ' || to_char(timezone('America/Chicago', r.opened_at), 'YYYY-MM-DD') || ' restart; photo and signature in truck count ' || p_count::text);
      select * into s from public.service_truck_units where service_tech_id = p.user_id and equipment_type = c->>'type' for update;
      if found and (s.status <> 'assigned' or nullif(btrim(s.unit_tag), '') is null) then
        update public.service_truck_units set unit_tag = c->>'tag', status = 'assigned', last_used_ticket_no = null, last_used_at = null,
               old_unit_tag = null, assigned_by = p.user_id, assigned_by_name = v_name, assigned_at = now(), updated_at = now()
         where service_tech_id = p.user_id and equipment_type = c->>'type';
        v_place := 'slot';
      else
        insert into app_private.truck_extra_units(service_tech_id, equipment_type, unit_tag, came_from, came_ref, added_by, added_by_name)
        values (p.user_id, c->>'type', c->>'tag', 'truck_count', p_count, p.user_id, v_name);
        v_place := 'extra';
      end if;
      insert into public.service_truck_unit_history(service_tech_id, equipment_type, unit_tag, event, actor_id, actor_name)
      values (p.user_id, c->>'type', c->>'tag', case when v_place = 'slot' then 'COUNTED ON TRUCK - RESTART' else 'EXTRA COUNTED ON TRUCK - RESTART' end, p.user_id, v_name);
      -- COS records the tech as holding it, the way a signed IT receipt does; never over another record
      if c->>'equipment_key' is not null then
        begin
          select count(*) into n from public.unit_registry where equipment_type = c->>'type' and unit_tag = c->>'tag';
          if n <= 1 then
            select * into reg from public.unit_registry where equipment_type = c->>'type' and unit_tag = c->>'tag' for update;
            if not found or reg.lifecycle_status = 'shop_inventory' then
              rk := coalesce(reg.unit_key, c->>'equipment_key');
              if not exists(select 1 from public.unit_registry x where x.unit_key = rk and (x.equipment_type is distinct from c->>'type' or x.unit_tag is distinct from c->>'tag')) then
                insert into public.unit_registry(unit_key, unit_tag, equipment_type, lifecycle_status, current_holder_id, current_holder_name, last_event, updated_at)
                values (rk, c->>'tag', c->>'type', 'assigned_to_tech', p.user_id, v_name, 'Counted on ' || v_name || '''s truck (truck count ' || p_count::text || ')', now())
                on conflict (unit_key) do update set lifecycle_status = excluded.lifecycle_status, current_holder_id = excluded.current_holder_id,
                  current_holder_name = excluded.current_holder_name, last_event = excluded.last_event, updated_at = now();
              end if;
            end if;
          end if;
        exception when others then
          raise warning 'truck_count registry % %: %', c->>'type', c->>'tag', sqlerrm;
        end;
      end if;
    end if;
    v_units := v_units || jsonb_build_object('type', c->>'type', 'tag', c->>'tag', 'place', v_place, 'photo', c->>'photo',
      'known', (c->>'known')::boolean, 'mhelp', c->>'mhelp', 'lifecycle', c->>'lifecycle', 'on_mhelp', c->'on_mhelp');
  end loop;
  for i in 1..3 loop
    v_sim := case when i <= cardinality(v_sims) then v_sims[i] end;
    update public.service_truck_sims set sim_number = v_sim, status = case when v_sim is null then 'unassigned' else 'assigned' end,
           last_used_ticket_no = null, last_used_at = null, assigned_by = case when v_sim is null then null else p.user_id end,
           assigned_by_name = case when v_sim is null then null else v_name end, assigned_at = case when v_sim is null then null else now() end, updated_at = now()
     where service_tech_id = p.user_id and slot_no = i
       and (app_private.sim_clean_v1(sim_number) is distinct from v_sim or status is distinct from case when v_sim is null then 'unassigned' else 'assigned' end);
  end loop;
  update public.service_truck_stock set recon_battery_qty = (v_stock->>'recon_battery_qty')::integer, agm_12v_110ah_qty = (v_stock->>'agm_12v_110ah_qty')::integer,
         litime_12v_100ah_qty = (v_stock->>'litime_12v_100ah_qty')::integer, battery_12v_35ah_qty = (v_stock->>'battery_12v_35ah_qty')::integer,
         updated_by = p.user_id, updated_by_name = v_name, updated_at = now()
   where service_tech_id = p.user_id;

  insert into app_private.truck_restart_trucks(restart_id, service_tech_id, tech_name, tech_active, was, count_id, counted_at, count, signature)
  values (r.id, p.user_id, v_name, true, jsonb_build_object('units', '[]'::jsonb, 'sims', '[]'::jsonb, 'stock', '{}'::jsonb, 'new_tech', true), p_count, now(),
          jsonb_build_object('units', v_units, 'sims', to_jsonb(v_sims), 'stock', v_stock, 'note', v_note, 'photo_paths', v_paths), v_sig)
  on conflict (restart_id, service_tech_id) do update set tech_name = excluded.tech_name, count_id = excluded.count_id, counted_at = excluded.counted_at,
    count = excluded.count, signature = excluded.signature;

  insert into public.app_notifications(recipient_user_id, kind, title, body, unit_tag)
  select o.user_id, 'owner_action', v_name || ' counted their truck',
         jsonb_array_length(v_units) || ' unit' || case when jsonb_array_length(v_units) = 1 then '' else 's' end || ', ' || cardinality(v_sims) || ' SIM card'
           || case when cardinality(v_sims) = 1 then '' else 's' end || ', signed. Open Tech Check, Manager view, Truck inventory.', null
    from public.profiles o where o.active and o.archived_at is null and o.role::text = 'owner';
  return public.truck_count_state_v1();
end $$;
revoke all on function public.truck_count_submit_v1(uuid, jsonb, jsonb, jsonb, text, jsonb) from public, anon;
grant execute on function public.truck_count_submit_v1(uuid, jsonb, jsonb, jsonb, text, jsonb) to authenticated;

-- ---------------------------------------------------------------- Owner / IT: before, counted and now

create or replace function public.owner_truck_restart_v1() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r app_private.truck_restarts%rowtype;
begin
  if not exists(select 1 from public.profiles where user_id = auth.uid() and active and archived_at is null and role::text in ('owner','it')) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select * into r from app_private.truck_restarts order by opened_at desc limit 1;
  if not found then return jsonb_build_object('restart', null, 'trucks', '[]'::jsonb, 'checked_at', now()); end if;
  return jsonb_build_object(
    'restart', jsonb_build_object('id', r.id, 'opened_at', r.opened_at, 'opened_by', r.opened_by_name, 'note', r.note),
    'trucks', coalesce((select jsonb_agg(x.truck order by x.left_company, x.name) from (
      select coalesce(w.tech_name, coalesce(nullif(o.full_name, ''), o.username)) as name,
             not (o.active and o.archived_at is null) as left_company,
             jsonb_build_object('id', o.user_id, 'name', coalesce(nullif(o.full_name, ''), o.username),
               'active', o.active and o.archived_at is null,
               'was', w.was, 'cleared_at', w.cleared_at, 'counted_at', w.counted_at, 'count', w.count - 'photo_paths',
               'signature', case when w.signature is not null then jsonb_build_object('method', w.signature->>'method', 'name', w.signature->>'name', 'at', w.signature->>'at', 'path', w.signature->>'path') end,
               'now', jsonb_build_object(
                 'units', coalesce((select jsonb_agg(jsonb_build_object('type', q.equipment_type, 'tag', q.unit_tag, 'place', q.place) order by array_position(array['Sniper','Ranger','Spotter','Solar Spotter'], q.equipment_type), q.unit_tag)
                   from (select u.equipment_type, u.unit_tag, 'slot' as place from public.service_truck_units u where u.service_tech_id = o.user_id and u.status = 'assigned' and nullif(btrim(u.unit_tag), '') is not null
                         union all select e.equipment_type, e.unit_tag, 'extra' from app_private.truck_extra_units e where e.service_tech_id = o.user_id and e.removed_at is null) q), '[]'::jsonb),
                 'sims', coalesce((select jsonb_agg(s.sim_number order by s.slot_no) from public.service_truck_sims s where s.service_tech_id = o.user_id and s.sim_number is not null), '[]'::jsonb),
                 'stock', coalesce((select jsonb_build_object('recon_battery_qty', k.recon_battery_qty, 'agm_12v_110ah_qty', k.agm_12v_110ah_qty, 'litime_12v_100ah_qty', k.litime_12v_100ah_qty, 'battery_12v_35ah_qty', k.battery_12v_35ah_qty)
                   from public.service_truck_stock k where k.service_tech_id = o.user_id), '{}'::jsonb))) as truck
        from public.profiles o left join app_private.truck_restart_trucks w on w.restart_id = r.id and w.service_tech_id = o.user_id
       where o.role::text = 'service' and coalesce(nullif(o.full_name, ''), o.username) !~* '^test'
         and (w.restart_id is not null or (o.active and o.archived_at is null))) x), '[]'::jsonb),
    'checked_at', now());
end $$;
revoke all on function public.owner_truck_restart_v1() from public, anon;
grant execute on function public.owner_truck_restart_v1() to authenticated;

commit;
