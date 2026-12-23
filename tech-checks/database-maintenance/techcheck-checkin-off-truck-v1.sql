-- Tech Check: a unit IT checks back in comes off the Service truck, and a unit one tech
-- gives to another is recorded as held by the tech who took it.
--
-- Why (2026-12-23; James: "Tech check needs to be fixed"): the nightly handoff self-test
-- (cron job 25) has failed every night since 16 Dec with
--   "Equipment unavailable: Existing equipment custody or maintenance."
-- Since techcheck-accept-to-truck-v1.sql (15 Dec) a signed receipt puts the unit on the
-- Service truck and records the tech as its holder in unit_registry. Two later steps were
-- never taught to undo or move that record:
--
--   1. IT "Check in this handoff" (transfer kind 'return'). The handoff's hold was released,
--      but the unit stayed on the tech's truck in the app and stayed "assigned to tech" in
--      unit_registry. The Check Out list then refused it for ever, and My truck kept showing a
--      unit that is back in the shop.
--   2. Tech to tech ("Give a unit"). The truck place moved to the tech who signed, but
--      unit_registry still named the first tech, so the second tech's "Return to IT" was
--      refused with "This unit is assigned to a different technician."
--
-- No real unit was caught by either before this fix (checked 23 Dec: no handoff has been
-- checked in this way and no tech-to-tech move has been signed since 15 Dec).
--
-- What this changes:
--   A. app_private.techcheck_transfer_checkin_release_v1() (trigger on techcheck_transfers):
--      when an accepted handoff is checked in (returned_review or returned_repair), each unit
--      in it comes off the receiving tech's truck (extra removed as 'returned_to_it', or the
--      slot emptied the way truck_take_v1 empties one), with one truck history row.
--      On a passed check-in (returned_review) the unit's registry row goes back to
--      shop_inventory with no holder, only when it still says assigned_to_tech held by that
--      tech. A "needs repair" check-in keeps its hold as before (the registry guard does not
--      allow a registry change while that hold stands), so only the truck place is cleared.
--      Each unit is done in its own block; a failure raises a warning and never blocks the
--      signed check-in.
--   B. New trigger techcheck_truck_move_holder_v1 on app_private.truck_moves: when a move is
--      signed (state 'accepted'), a registry row that says assigned_to_tech held by the giving
--      tech is moved to the tech who took it. Never blocks the signature.
--   C. The self-test (techcheck-handoff-selftest-v1.sql) gains four steps that prove A and B,
--      and the hand-out after a check-in is now a named step instead of a silent call.
--
-- Safe to run twice. Old definition of A is saved in app_private.truck_accept_backup_v1
-- under 'techcheck_transfer_checkin_release_v1 (before 20261223)'.
--
-- Rollback:
--   drop trigger if exists techcheck_truck_move_holder_v1 on app_private.truck_moves;
--   drop function if exists app_private.techcheck_truck_move_holder_v1();
--   select definition from app_private.truck_accept_backup_v1
--    where fn = 'techcheck_transfer_checkin_release_v1 (before 20261223)';   -- execute it
--   then re-apply app_private.techcheck_selftest_body_v1() from the commit before this file.

begin;

insert into app_private.truck_accept_backup_v1(fn, definition)
select 'techcheck_transfer_checkin_release_v1 (before 20261223)', pg_get_functiondef(p.oid)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'app_private' and p.proname = 'techcheck_transfer_checkin_release_v1'
   and md5(p.prosrc) = 'cbbb0e22152121fd4d560ab31a7b42fe'
on conflict (fn) do nothing;

-- ---------------------------------------------------------------- A. check-in takes it off the truck

create or replace function app_private.techcheck_transfer_checkin_release_v1()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare m jsonb; e public.equipment_master%rowtype; v_rows integer; v_gone integer;
begin
  if new.state = 'returned_review' and old.state is distinct from new.state then
    delete from app_private.techcheck_transfer_reservations where transfer_id = new.id;
  end if;
  -- IT has the unit again: it is no longer on the Service truck, and (when it passed) no longer held by the tech.
  if new.state in ('returned_review','returned_repair') and old.state = 'accepted' then
    for m in select value from jsonb_array_elements(new.manifest) loop
      begin
        select * into e from public.equipment_master where equipment_key = m->>'equipment_key';
        if not found or nullif(btrim(e.unit_tag),'') is null then continue; end if;
        perform pg_advisory_xact_lock(hashtextextended('truck:' || lower(e.canonical_family) || ':' || lower(btrim(e.unit_tag)), 7));
        v_gone := 0;
        update app_private.truck_extra_units set removed_at = now(), removed_why = 'returned_to_it', removed_ref = new.id, removed_by_name = new.it_name
         where service_tech_id = new.service_actor and removed_at is null and equipment_type = e.canonical_family
           and lower(btrim(unit_tag)) = lower(btrim(e.unit_tag));
        get diagnostics v_rows = row_count; v_gone := v_gone + v_rows;
        update public.service_truck_units set unit_tag = null, status = 'unassigned', old_unit_tag = e.unit_tag, updated_at = now()
         where service_tech_id = new.service_actor and equipment_type = e.canonical_family and status = 'assigned'
           and lower(btrim(unit_tag)) = lower(btrim(e.unit_tag));
        get diagnostics v_rows = row_count; v_gone := v_gone + v_rows;
        if v_gone > 0 then
          insert into public.service_truck_unit_history(service_tech_id, equipment_type, unit_tag, event, actor_id, actor_name)
          values (new.service_actor, e.canonical_family, e.unit_tag,
                  case when new.state = 'returned_review' then 'CHECKED IN BY IT - SIGNED HANDOFF' else 'CHECKED IN BY IT FOR REPAIR - SIGNED HANDOFF' end,
                  new.it_actor, new.it_name);
        end if;
        if new.state = 'returned_review' then
          update public.unit_registry set lifecycle_status = 'shop_inventory', current_holder_id = null, current_holder_name = null,
                 last_event = 'Checked in by ' || new.it_name || ' (signed handoff ' || new.id::text || ')', updated_at = now()
           where equipment_type = e.canonical_family and unit_tag = e.unit_tag
             and lifecycle_status = 'assigned_to_tech' and current_holder_id = new.service_actor;
        end if;
      exception when others then
        raise warning 'checkin_off_truck % %: %', e.canonical_family, e.unit_tag, sqlerrm;
      end;
    end loop;
  end if;
  return new;
exception when others then
  -- never block the signed check-in itself; the unit just stays held as it does today
  return new;
end $function$;
revoke all on function app_private.techcheck_transfer_checkin_release_v1() from public, anon, authenticated;

-- ---------------------------------------------------------------- B. tech to tech moves the holder

create or replace function app_private.techcheck_truck_move_holder_v1()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.state = 'accepted' and old.state is distinct from new.state then
    update public.unit_registry set current_holder_id = new.to_tech, current_holder_name = new.to_name,
           last_event = 'Taken from ' || new.from_name || ' by ' || new.to_name || ' (truck move ' || new.id::text || ')', updated_at = now()
     where equipment_type = new.equipment_type and lower(btrim(unit_tag)) = lower(btrim(new.unit_tag))
       and lifecycle_status = 'assigned_to_tech' and current_holder_id = new.from_tech;
  end if;
  return new;
exception when others then
  raise warning 'truck_move_holder % %: %', new.equipment_type, new.unit_tag, sqlerrm;
  return new;
end $function$;
revoke all on function app_private.techcheck_truck_move_holder_v1() from public, anon, authenticated;
drop trigger if exists techcheck_truck_move_holder_v1 on app_private.truck_moves;
create trigger techcheck_truck_move_holder_v1 after update of state on app_private.truck_moves
  for each row execute function app_private.techcheck_truck_move_holder_v1();

-- ---------------------------------------------------------------- C. the self-test proves A and B

-- Anchored edit of the live app_private.techcheck_selftest_body_v1() (the live text is
-- techcheck-handoff-selftest-v1.sql without its comment lines). Each anchor must be found
-- exactly once or nothing changes. Re-running is a no-op.
do $do$
declare d text; s text; h text; p integer; tail text;
  a1 text := $a$'passed check-in frees the unit', 'pass', not exists (select 1 from app_private.techcheck_transfer_reservations where equipment_key = k), 'got', '');
$a$;
  n1 text := $a$'passed check-in frees the unit', 'pass', not exists (select 1 from app_private.techcheck_transfer_reservations where equipment_key = k), 'got', '');
  out := out || jsonb_build_object('step', 'checked-in unit is off Test Service''s truck', 'pass',
    not exists (select 1 from app_private.truck_unit_places_v1(fam, tag)), 'got', '');
  out := out || jsonb_build_object('step', 'checked-in unit is back in Shop stock', 'pass',
    app_private.techcheck_transfer_custody_hold_v1(k) is null, 'got', coalesce(app_private.techcheck_transfer_custody_hold_v1(k), ''));
$a$;
  mark text := $a$interval '80 minutes' where id = tid;$a$;
  a2 text := $a$  perform app_private.techcheck_selftest_as_v1(it, format(co, tid, tid, svc, item, jsonb_build_object(k, chk), sig_it, jsonb_build_array(jsonb_build_object('equipment_key', k, 'kind', 'unit', 'path', ph)), 'self-test'));
$a$;
  n2 text := $a$  out := out || app_private.techcheck_selftest_step_v1('same unit handed out again after "Check in this handoff"', it,
    format(co, tid, tid, svc, item, jsonb_build_object(k, chk), sig_it, jsonb_build_array(jsonb_build_object('equipment_key', k, 'kind', 'unit', 'path', ph)), 'self-test'), 'ok:awaiting_service');
$a$;
  a3 text := $a$w.service_tech_id = svc), 'got', '');
  end if;
$a$;
  n3 text := $a$w.service_tech_id = svc), 'got', '');
    rid := gen_random_uuid(); ph := app_private.techcheck_selftest_photo_v1('techcheck-ticketfree-evidence', other, rid);
    out := out || app_private.techcheck_selftest_step_v1('other tech can bring it back to IT', other,
      format('select public.submit_techcheck_ticketfree_return_v1(%L,%L,null,''self-test'',%L::text[])', rid, k, array[ph]), 'ok:waiting_it');
  end if;
$a$;
begin
  select pg_get_functiondef(pr.oid), pr.prosrc into d, s from pg_proc pr join pg_namespace n on n.oid = pr.pronamespace
   where n.nspname = 'app_private' and pr.proname = 'techcheck_selftest_body_v1';
  h := md5(s);
  if h = 'ff2ca2a9f1aea2177211e27ae6da1205' then return; end if;
  if h <> '379456209e8a90ce46d79b7c5a5128c1' then raise exception 'techcheck_selftest_body_v1 is not the reviewed text (%)', h; end if;
  if (length(d) - length(replace(d, a1, ''))) / length(a1) <> 1 or (length(d) - length(replace(d, mark, ''))) / length(mark) <> 1
     or (length(d) - length(replace(d, a3, ''))) / length(a3) <> 1 then raise exception 'self-test anchor not found exactly once'; end if;
  d := replace(d, a1, n1);
  p := position(mark in d); tail := substr(d, p);
  if (length(tail) - length(replace(tail, a2, ''))) / length(a2) <> 1 then raise exception 'self-test hand-out anchor not found exactly once'; end if;
  d := left(d, p - 1) || replace(tail, a2, n2);
  d := replace(d, a3, n3);
  execute d;
  select md5(pr.prosrc) into h from pg_proc pr join pg_namespace n on n.oid = pr.pronamespace
   where n.nspname = 'app_private' and pr.proname = 'techcheck_selftest_body_v1';
  if h <> 'ff2ca2a9f1aea2177211e27ae6da1205' then raise exception 'self-test edit gave an unexpected text (%)', h; end if;
end $do$;
revoke all on function app_private.techcheck_selftest_body_v1() from public, anon, authenticated;

commit;
