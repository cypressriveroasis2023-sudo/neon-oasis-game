-- Tech Check: IT can put a repaired unit back on the shelf.
--
-- James, 24 Dec 2026: "I need a perfect flow back and forth." Until now a unit
-- that IT checked in with a Problem had no way back:
--   * a signed handoff checked in with a failed check goes to returned_repair,
--     and its reservation is kept, so the unit can never be checked out again;
--   * a unit Service brought back and IT checked in as Needs repair is set to
--     maintenance in the unit registry, and only the Owner's inventory screen
--     could put it back.
-- Nothing was ever stuck (0 of each on 24 Dec), because nobody had marked a
-- Problem yet; the first one would have been.
--
-- Adds, and changes nothing that exists:
--   app_private.techcheck_repairs_done_v1   who put which unit back, when, and what was fixed
--   public.techcheck_repairs_v1()           IT / Owner: units waiting on a repair, and the last 90 days put back
--   public.techcheck_repair_done_v1(request, equipment_key, notes)
--                                           IT / Owner: "Fixed. Back on the shelf." A note saying what was fixed is required.
-- Putting a unit back: removes the returned_repair handoff's hold on that one
-- unit, and sets its registry line to shop_inventory when it reads maintenance
-- (from a return) or is still under the Service tech's name (from a handoff).
-- A unit with an older open return (public.unit_returns) is refused: that hold
-- is the Owner's. No existing function, trigger, cron job or edge function is
-- touched, and no handoff or return record is edited.
--
-- Rollback (units already put back stay back):
--   drop function public.techcheck_repair_done_v1(uuid,text,text);
--   drop function public.techcheck_repairs_v1();
--   drop function app_private.techcheck_repair_done_v1(uuid,text,text);
--   drop function app_private.techcheck_repairs_v1();
--   drop function app_private.techcheck_repairs_open_v1();
--   drop table app_private.techcheck_repairs_done_v1;

create table if not exists app_private.techcheck_repairs_done_v1(
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  equipment_key text not null,
  family text not null,
  unit_tag text not null,
  source text not null check (source in ('handoff','return')),
  source_id uuid not null,
  problem text,
  notes text not null check (length(btrim(notes)) > 0 and length(notes) <= 2000),
  fixed_by uuid not null,
  fixed_by_name text not null,
  fixed_at timestamptz not null default now(),
  unique (source, source_id, equipment_key)
);
alter table app_private.techcheck_repairs_done_v1 enable row level security;
revoke all on app_private.techcheck_repairs_done_v1 from public, anon, authenticated;

-- What is waiting on a repair right now, one line per unit.
create or replace function app_private.techcheck_repairs_open_v1()
returns table(equipment_key text, family text, unit_tag text, source text, source_id uuid, since timestamptz, checked_in_by text, came_from text, problem text, failed jsonb)
language sql stable security definer set search_path = '' as $$
  select r.equipment_key, e.canonical_family, e.unit_tag, 'handoff'::text, t.id, t.updated_at, t.it_name, t.service_name,
         nullif(btrim(coalesce(ev.snapshot->>'notes','')),''),
         coalesce((select jsonb_agg(c.key order by c.key) from jsonb_each(coalesce(ev.snapshot->'checks'->r.equipment_key,'{}'::jsonb)) c where c.value = 'false'::jsonb), '[]'::jsonb)
    from app_private.techcheck_transfer_reservations r
    join app_private.techcheck_transfers t on t.id = r.transfer_id and t.state = 'returned_repair'
    join public.equipment_master e on e.equipment_key = r.equipment_key
    left join lateral (select x.snapshot from app_private.techcheck_transfer_events x where x.transfer_id = t.id and x.kind = 'return' order by x.signed_at desc limit 1) ev on true
  union all
  select x.returned_key, x.family, x.unit_tag, 'return'::text, x.id, x.received_at, x.it_tech_name, x.service_tech_name,
         nullif(btrim(coalesce(x.intake_notes,'')),''),
         coalesce((select jsonb_agg(c.key order by c.key) from jsonb_each(coalesce(x.checks,'{}'::jsonb)) c where c.value = 'false'::jsonb), '[]'::jsonb)
    from app_private.techcheck_ticketfree_returns_v1 x
   where x.state = 'repair'
     and not exists(select 1 from app_private.techcheck_repairs_done_v1 d where d.source = 'return' and d.source_id = x.id)
     and exists(select 1 from public.unit_registry u where u.unit_key = x.registry_key and u.lifecycle_status = 'maintenance')
$$;
revoke all on function app_private.techcheck_repairs_open_v1() from public, anon, authenticated;

create or replace function app_private.techcheck_repairs_v1() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles%rowtype;
begin
  p := app_private.techcheck_ticketfree_actor_v1();
  if p.role::text not in ('it','owner') then raise exception 'Only IT or the Owner can see the repair shelf.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'open', coalesce((select jsonb_agg(to_jsonb(o) order by o.since) from app_private.techcheck_repairs_open_v1() o), '[]'::jsonb),
    'done', coalesce((select jsonb_agg(jsonb_build_object('equipment_key', d.equipment_key, 'family', d.family, 'unit_tag', d.unit_tag, 'source', d.source,
                'fixed_at', d.fixed_at, 'fixed_by_name', d.fixed_by_name, 'notes', d.notes, 'problem', d.problem) order by d.fixed_at desc)
              from app_private.techcheck_repairs_done_v1 d where d.fixed_at > now() - interval '90 days'), '[]'::jsonb));
end $$;

create or replace function app_private.techcheck_repair_done_v1(p_request_id uuid, p_equipment_key text, p_notes text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.profiles%rowtype; e public.equipment_master%rowtype; o record; d app_private.techcheck_repairs_done_v1%rowtype;
  who text; released integer := 0;
begin
  p := app_private.techcheck_ticketfree_actor_v1();
  if p.role::text not in ('it','owner') then raise exception 'Only IT or the Owner can put a repaired unit back on the shelf.' using errcode = '42501'; end if;
  if p_request_id is null or nullif(btrim(coalesce(p_equipment_key,'')),'') is null then raise exception 'Choose the unit you fixed.'; end if;
  if nullif(btrim(coalesce(p_notes,'')),'') is null then raise exception 'Say what was fixed before you put the unit back on the shelf.'; end if;
  if length(p_notes) > 2000 then raise exception 'Keep the note under 2000 characters.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 41));
  select * into d from app_private.techcheck_repairs_done_v1 where request_id = p_request_id;
  if found then
    if d.equipment_key is distinct from p_equipment_key or d.fixed_by is distinct from p.user_id or d.notes is distinct from btrim(p_notes) then
      raise exception 'This request ID was already used for different information.';
    end if;
    return jsonb_build_object('equipment_key', d.equipment_key, 'state', 'shelf', 'replayed', true);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_equipment_key, 2));
  select * into e from public.equipment_master where equipment_key = p_equipment_key;
  if not found then raise exception 'That unit is not on the equipment list.'; end if;
  if exists(select 1 from public.unit_returns r where r.equipment_type = e.canonical_family and r.unit_tag = e.unit_tag and r.status is distinct from 'completed') then
    raise exception '% % still has an older return open. James closes that one; then it can go back on the shelf.', e.canonical_family, e.unit_tag;
  end if;
  who := coalesce(nullif(p.full_name,''), p.username, 'IT');
  for o in select * from app_private.techcheck_repairs_open_v1() x where x.equipment_key = p_equipment_key loop
    insert into app_private.techcheck_repairs_done_v1(request_id, equipment_key, family, unit_tag, source, source_id, problem, notes, fixed_by, fixed_by_name)
    values (case when released = 0 then p_request_id else gen_random_uuid() end, p_equipment_key, e.canonical_family, e.unit_tag, o.source, o.source_id, o.problem, btrim(p_notes), p.user_id, who);
    if o.source = 'handoff' then
      delete from app_private.techcheck_transfer_reservations where equipment_key = p_equipment_key and transfer_id = o.source_id;
      update public.unit_registry set lifecycle_status = 'shop_inventory', current_holder_id = null, current_holder_name = null,
             last_event = 'Repaired and put back on the shelf by ' || who, updated_at = now()
       where equipment_type = e.canonical_family and unit_tag = e.unit_tag and lifecycle_status = 'assigned_to_tech'
         and current_holder_id = (select t.service_actor from app_private.techcheck_transfers t where t.id = o.source_id);
    else
      update public.unit_registry set lifecycle_status = 'shop_inventory', current_holder_id = null, current_holder_name = null,
             last_event = 'Repaired and put back on the shelf by ' || who, updated_at = now()
       where equipment_type = e.canonical_family and unit_tag = e.unit_tag and lifecycle_status = 'maintenance';
    end if;
    released := released + 1;
  end loop;
  if released = 0 then raise exception '% % is not waiting on a repair.', e.canonical_family, e.unit_tag; end if;
  return jsonb_build_object('equipment_key', p_equipment_key, 'state', 'shelf', 'released', released);
end $$;

revoke all on function app_private.techcheck_repairs_v1() from public, anon;
revoke all on function app_private.techcheck_repair_done_v1(uuid,text,text) from public, anon;
grant execute on function app_private.techcheck_repairs_v1() to authenticated;
grant execute on function app_private.techcheck_repair_done_v1(uuid,text,text) to authenticated;

create or replace function public.techcheck_repairs_v1() returns jsonb
language sql stable set search_path = '' as $$select app_private.techcheck_repairs_v1()$$;
create or replace function public.techcheck_repair_done_v1(p_request_id uuid, p_equipment_key text, p_notes text) returns jsonb
language sql set search_path = '' as $$select app_private.techcheck_repair_done_v1(p_request_id, p_equipment_key, p_notes)$$;
revoke all on function public.techcheck_repairs_v1() from public, anon;
revoke all on function public.techcheck_repair_done_v1(uuid,text,text) from public, anon;
grant execute on function public.techcheck_repairs_v1() to authenticated;
grant execute on function public.techcheck_repair_done_v1(uuid,text,text) to authenticated;
