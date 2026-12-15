-- Tech Check: a unit Service signs for from IT goes on their truck.
--
-- What James asked for (2026-12-15, after the Helios 012 round trip test):
--   "Should I fix it so a unit Service signs for shows on their truck?" -> "Fix it".
--
-- Found in the test: Test Service signed for Helios 012 (truck replenishment), but
--   * My truck did not show it, and "Return unused equipment" did not list it;
--   * COS never recorded Test Service as holding it (no unit_registry row until the return);
--   * Sniper, Ranger, Spotter and Solar Spotter units waited for a second, manual step
--     ("Put ... on my truck"); Helios and other families had no place at all.
--
-- What this changes, only for a truck replenishment handoff that Service has accepted:
--   1. Sniper, Ranger, Spotter and Solar Spotter go on the truck at once: the empty slot of
--      that type, otherwise an extra (came_from 'it_handoff'). Same rule as
--      public.truck_put_from_it_v1, which stays as the fallback.
--   2. Every unit in the handoff is recorded as held by that tech in unit_registry
--      (assigned_to_tech, holder = the tech), when the unit was in Shop inventory or had
--      no row. techcheck_transfer_legacy_guard_v1 already allows exactly this.
--   3. Units that are not truck stock (Helios and the rest) are listed as "held":
--      public.truck_my_v1() gets 'held', and the Service return context lists them with
--      status 'held', so "Return unused equipment" offers them. They are never offered as
--      an installed replacement in a swap.
--   The signed receipt never fails because of this: each unit is done in its own
--   sub-transaction, and a unit that cannot be placed is left to the manual step.
--
-- Edits to existing functions are anchored like techcheck-truck-extras-v1.sql: the anchor
-- must be found exactly once or nothing changes. Old definitions are saved in
-- app_private.truck_accept_backup_v1. Re-running is a no-op.
--
-- Rollback (in this order):
--   drop trigger if exists techcheck_transfer_accept_to_truck_v1 on app_private.techcheck_transfers;
--   select definition from app_private.truck_accept_backup_v1;  -- execute each, which restores
--     public.truck_my_v1() and app_private.techcheck_ticketfree_context_v1()
--   drop function if exists app_private.techcheck_transfer_accept_to_truck_v1();
--   drop function if exists app_private.truck_held_v1(uuid);
-- Units already placed on trucks by the trigger stay there (they are real custody).

create table if not exists app_private.truck_accept_backup_v1(fn text primary key, definition text not null, saved_at timestamptz not null default now());
revoke all on app_private.truck_accept_backup_v1 from public, anon, authenticated;

-- ---------------------------------------------------------------- held units

-- Units a tech signed for from IT (truck replenishment) that are not truck stock, still
-- with that tech: the latest custody record is this handoff, and nothing has moved the
-- unit's registry row elsewhere since.
create or replace function app_private.truck_held_v1(p_tech uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('type', e.canonical_family, 'tag', e.unit_tag, 'equipment_key', e.equipment_key,
           'handoff_id', t.id, 'from', t.it_name, 'accepted_at', t.updated_at) order by t.updated_at, e.canonical_family, e.unit_tag), '[]'::jsonb)
  from app_private.techcheck_transfers t
  cross join lateral jsonb_array_elements(t.manifest) m
  join public.equipment_master e on e.equipment_key = m->>'equipment_key'
  where t.state = 'accepted' and t.service_actor = p_tech and t.purpose = 'truck_replenishment'
    and t.updated_at >= timestamptz '2026-11-25 00:00:00-06'
    and e.canonical_family not in ('Sniper','Ranger','Spotter','Solar Spotter')
    and nullif(btrim(e.unit_tag),'') is not null
    and app_private.techcheck_handoff_covering_v1(p_tech, e.canonical_family, e.unit_tag) = t.id
    and not exists(select 1 from public.unit_registry u where u.equipment_type = e.canonical_family and u.unit_tag = e.unit_tag
                   and u.updated_at > t.updated_at
                   and not (u.lifecycle_status = 'assigned_to_tech' and u.current_holder_id = p_tech))
$$;
revoke all on function app_private.truck_held_v1(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- on accept

create or replace function app_private.techcheck_transfer_accept_to_truck_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare m jsonb; e public.equipment_master%rowtype; s public.service_truck_units%rowtype; u public.unit_registry%rowtype;
  n integer; rk text; v_place text;
begin
  if new.state is distinct from 'accepted' or old.state is not distinct from 'accepted'
     or new.purpose is distinct from 'truck_replenishment' then return new; end if;
  for m in select value from jsonb_array_elements(new.manifest) loop
    begin
      select * into e from public.equipment_master where equipment_key = m->>'equipment_key';
      if not found or nullif(btrim(e.unit_tag),'') is null then continue; end if;
      perform pg_advisory_xact_lock(hashtextextended('truck:' || lower(e.canonical_family) || ':' || lower(btrim(e.unit_tag)), 7));
      -- 1. truck stock goes on the truck, unless it already sits on one
      v_place := null;
      if e.canonical_family in ('Sniper','Ranger','Spotter','Solar Spotter')
         and not exists(select 1 from app_private.truck_unit_places_v1(e.canonical_family, e.unit_tag)) then
        select * into s from public.service_truck_units where service_tech_id = new.service_actor and equipment_type = e.canonical_family for update;
        if found and (s.status <> 'assigned' or nullif(btrim(s.unit_tag),'') is null) then
          update public.service_truck_units set unit_tag = e.unit_tag, status = 'assigned', last_used_ticket_no = null, last_used_at = null,
                 old_unit_tag = null, assigned_by = new.service_actor, assigned_by_name = new.service_name, assigned_at = now(), updated_at = now()
           where service_tech_id = new.service_actor and equipment_type = e.canonical_family;
          v_place := 'slot';
        else
          insert into app_private.truck_extra_units(service_tech_id, equipment_type, unit_tag, came_from, came_ref, added_by, added_by_name)
          values (new.service_actor, e.canonical_family, e.unit_tag, 'it_handoff', new.id, new.service_actor, new.service_name);
          v_place := 'extra';
        end if;
        insert into public.service_truck_unit_history(service_tech_id, equipment_type, unit_tag, event, actor_id, actor_name)
        values (new.service_actor, e.canonical_family, e.unit_tag,
                case when v_place = 'slot' then 'RECEIVED FROM IT - SIGNED HANDOFF' else 'EXTRA RECEIVED FROM IT - SIGNED HANDOFF' end,
                new.service_actor, new.service_name);
      end if;
      -- 2. the tech holds it
      select count(*) into n from public.unit_registry where equipment_type = e.canonical_family and unit_tag = e.unit_tag;
      if n <= 1 then
        select * into u from public.unit_registry where equipment_type = e.canonical_family and unit_tag = e.unit_tag for update;
        if not found or u.lifecycle_status = 'shop_inventory' then
          rk := coalesce(u.unit_key, e.equipment_key);
          if not exists(select 1 from public.unit_registry r where r.unit_key = rk
                        and (r.equipment_type is distinct from e.canonical_family or r.unit_tag is distinct from e.unit_tag)) then
            insert into public.unit_registry(unit_key, unit_tag, equipment_type, lifecycle_status, current_holder_id, current_holder_name, last_event, updated_at)
            values (rk, e.unit_tag, e.canonical_family, 'assigned_to_tech', new.service_actor, new.service_name,
                    'Received from IT by ' || new.service_name || ' (signed handoff ' || new.id::text || ')', now())
            on conflict (unit_key) do update set lifecycle_status = excluded.lifecycle_status, current_holder_id = excluded.current_holder_id,
              current_holder_name = excluded.current_holder_name, last_event = excluded.last_event, updated_at = now();
          end if;
        end if;
      end if;
    exception when others then
      -- never block the signed receipt; a truck unit is then left to "Put ... on my truck"
      raise warning 'accept_to_truck % %: %', e.canonical_family, e.unit_tag, sqlerrm;
    end;
  end loop;
  return new;
end $$;
revoke all on function app_private.techcheck_transfer_accept_to_truck_v1() from public, anon, authenticated;
drop trigger if exists techcheck_transfer_accept_to_truck_v1 on app_private.techcheck_transfers;
create trigger techcheck_transfer_accept_to_truck_v1 after update of state on app_private.techcheck_transfers
  for each row execute function app_private.techcheck_transfer_accept_to_truck_v1();

-- ---------------------------------------------------------------- edits to existing functions

do $edits$
declare
  d text; n integer;
  edits constant jsonb := jsonb_build_array(
    -- My truck shows the units the tech holds that are not truck stock.
    jsonb_build_object('fn','public.truck_my_v1()', 'mark','truck_held_v1',
      'old', $o$    'from_it', app_private.truck_from_it_v1(p.user_id),$o$,
      'new', $n$    'from_it', app_private.truck_from_it_v1(p.user_id),
    'held', app_private.truck_held_v1(p.user_id),$n$),
    -- The Service return screens list them too, as 'held' (returnable, never an installed replacement).
    jsonb_build_object('fn','app_private.techcheck_ticketfree_context_v1()', 'mark','truck_held_v1',
      'old', $o$  from app_private.truck_extra_units x where x.service_tech_id=p.user_id and x.removed_at is null),'[]'::jsonb);$o$,
      'new', $n$  from app_private.truck_extra_units x where x.service_tech_id=p.user_id and x.removed_at is null),'[]'::jsonb);
 t:=t||coalesce((select jsonb_agg(jsonb_build_object('family',h->>'type','unit_tag',h->>'tag','status','held','place','held','equipment_key',h->>'equipment_key'))
  from jsonb_array_elements(app_private.truck_held_v1(p.user_id)) h),'[]'::jsonb);$n$)
  );
  e jsonb; v_fn regprocedure; v_old text; v_new text;
begin
  for e in select * from jsonb_array_elements(edits) loop
    v_fn := (e->>'fn')::regprocedure; v_old := e->>'old'; v_new := e->>'new';
    d := pg_get_functiondef(v_fn);
    if position(e->>'mark' in d) > 0 then continue; end if;          -- already applied
    n := (length(d) - length(replace(d, v_old, ''))) / length(v_old);
    if n <> 1 then raise exception 'Anchor for % found % times. Nothing changed.', e->>'fn', n; end if;
    insert into app_private.truck_accept_backup_v1(fn, definition) values (e->>'fn', d) on conflict do nothing;
    execute replace(d, v_old, v_new);
  end loop;
end
$edits$;
