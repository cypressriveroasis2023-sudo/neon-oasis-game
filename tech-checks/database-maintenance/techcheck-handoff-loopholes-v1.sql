-- Tech Check handoffs: close two gaps found in the 2026-12-03 end-to-end test.
-- APPLIED 2026-12-03 13:20 UTC on James's go (migration techcheck_handoff_loopholes_v1). Safe to run twice.
--
-- 1. A handoff kept "covering" a unit for a tech after that tech had sent the unit back to IT
--    (or installed it in a swap). The tech could then type the unit straight back onto the truck
--    with no new handoff. Now a unit that has left the truck that way needs a new handoff.
-- 2. "Check in this handoff" (IT, on the handoff card) left the unit held for ever, so it never
--    came back onto the Check Out list. Now a check-in where every condition check passed frees
--    the unit. A check-in that failed a check stays held: that unit is in repair.
--
-- Not touched: submit_techcheck_transfer_v2, the truck guard trigger, camera tables, cron, edge functions.
-- Rollback is at the end of this file.

begin;

-- ---- 1. A handoff covers a unit only until the tech sends it back or installs it.
do $guard$
declare v_md5 text;
begin
  select md5(p.prosrc) into v_md5 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app_private' and p.proname = 'techcheck_handoff_covering_v1';
  -- 596b… is the text live on 2026-12-03; the second value is this file's own, so a second run is quiet.
  if v_md5 is null or (v_md5 <> '596b1782b935b7427efc2f86c669653c' and position('left_truck' in
      (select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app_private' and p.proname = 'techcheck_handoff_covering_v1')) = 0) then
    raise exception 'techcheck_handoff_covering_v1 is not the text this change was written against (md5 %). Nothing changed.', v_md5;
  end if;
end $guard$;

create or replace function app_private.techcheck_handoff_covering_v1(p_service_tech_id uuid, p_equipment_type text, p_unit_tag text)
 returns uuid language sql stable security definer set search_path to ''
as $function$
  with keys as (select e.equipment_key from public.equipment_master e where e.canonical_family = p_equipment_type and lower(btrim(e.unit_tag)) = lower(btrim(p_unit_tag))),
  handoff as (select t.id, t.service_actor, t.updated_at as at from app_private.techcheck_transfers t where t.state = 'accepted'
      and exists(select 1 from keys k, jsonb_array_elements(t.manifest) m where m->>'equipment_key' = k.equipment_key)),
  baseline as (select b.id, b.service_tech_id as service_actor, b.accepted_at as at from app_private.techcheck_handoff_baseline b
      where b.equipment_type = p_equipment_type and lower(b.unit_tag) = lower(btrim(p_unit_tag))),
  moved as (select m.id, m.to_tech as service_actor, m.decided_at as at from app_private.truck_moves m where m.state = 'accepted'
      and m.equipment_type = p_equipment_type and lower(btrim(m.unit_tag)) = lower(btrim(p_unit_tag))),
  latest as (select * from (select * from handoff union all select * from baseline union all select * from moved) x order by at desc limit 1),
  -- left_truck: after that handoff the tech sent this unit back to IT, or installed it in a swap
  left_truck as (select 1 from latest l join app_private.techcheck_ticketfree_returns_v1 r on r.service_tech_id = p_service_tech_id and r.submitted_at >= l.at
      where (r.returned_key in (select equipment_key from keys))
         or (r.used_key in (select equipment_key from keys)))
  select l.id from latest l where l.service_actor = p_service_tech_id
    and not exists(select 1 from left_truck)
    and not exists(select 1 from public.service_truck_inventory_audit a where a.item_kind = 'unit' and a.item_slot = p_equipment_type
        and lower(btrim(a.after_value)) = lower(btrim(p_unit_tag)) and a.service_tech_id is distinct from p_service_tech_id and a.created_at > l.at)
$function$;
revoke all on function app_private.techcheck_handoff_covering_v1(uuid, text, text) from public, anon, authenticated;

-- ---- 2. A passed "Check in this handoff" frees the unit for the next handoff.
create or replace function app_private.techcheck_transfer_checkin_release_v1()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.state = 'returned_review' and old.state is distinct from new.state then
    delete from app_private.techcheck_transfer_reservations where transfer_id = new.id;
  end if;
  return new;
exception when others then
  -- never block the signed check-in itself; the unit just stays held as it does today
  return new;
end $function$;
revoke all on function app_private.techcheck_transfer_checkin_release_v1() from public, anon, authenticated;
drop trigger if exists techcheck_transfer_checkin_release_v1 on app_private.techcheck_transfers;
create trigger techcheck_transfer_checkin_release_v1 after update of state on app_private.techcheck_transfers
  for each row execute function app_private.techcheck_transfer_checkin_release_v1();

commit;

-- One-time, optional, after applying: free units that were already checked in and passed before this change.
--   delete from app_private.techcheck_transfer_reservations h using app_private.techcheck_transfers t
--    where t.id = h.transfer_id and t.state = 'returned_review';
--
-- Rollback:
--   drop trigger if exists techcheck_transfer_checkin_release_v1 on app_private.techcheck_transfers;
--   drop function if exists app_private.techcheck_transfer_checkin_release_v1();
--   then re-create app_private.techcheck_handoff_covering_v1 from techcheck-truck-extras-v1.sql (md5 596b1782b935b7427efc2f86c669653c).
