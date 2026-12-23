-- APPLIED to Tech Check (goqrnolcvqnirjmzaeyk) on 23 Dec 2026 09:16 UTC as migration
-- `techcheck_truck_restart_v1_snapshot_and_clear` (James: "start over ... Clear it but give me an inventory page that
-- shows what was on there"). Kept here as the record. DO NOT RUN AGAIN: it refuses when a restart already exists.
-- The text below the line is the migration exactly as applied (md5 16ef6f90cf05dfe80040b3b67bb9ca3f).
-- Record and rollback: tech-checks/docs/db-changes/20261223_techcheck_truck_restart.md
-- ---------------------------------------------------------------------------------------------------------------
-- Tech Check truck restart (James, 23 Dec 2026): save what the app had on every Service truck, then clear the trucks.
create table if not exists app_private.truck_restarts(
  id uuid primary key default gen_random_uuid(),
  opened_at timestamptz not null default now(),
  opened_by_name text not null,
  note text not null default ''
);
create table if not exists app_private.truck_restart_trucks(
  restart_id uuid not null references app_private.truck_restarts(id),
  service_tech_id uuid not null references public.profiles(user_id),
  tech_name text not null,
  tech_active boolean not null,
  was jsonb not null,
  cleared_at timestamptz,
  count_id uuid,
  counted_at timestamptz,
  count jsonb,
  signature jsonb,
  primary key (restart_id, service_tech_id)
);
revoke all on app_private.truck_restarts, app_private.truck_restart_trucks from public, anon, authenticated;

do $$
declare v_restart uuid; t record; v_was jsonb; d record;
begin
  if exists(select 1 from app_private.truck_restarts) then raise exception 'a truck restart already exists'; end if;
  insert into app_private.truck_restarts(opened_by_name, note)
  values ('James Martin', 'Start over: every Service truck cleared in the app; each tech counts their own truck (units with a photo, SIM cards, batteries).')
  returning id into v_restart;

  for t in select p.user_id, coalesce(nullif(p.full_name,''), p.username) as name, (p.active and p.archived_at is null) as is_active
             from public.profiles p
            where p.role::text = 'service' and coalesce(nullif(p.full_name,''), p.username) !~* '^test'
              and (exists(select 1 from public.service_truck_units u where u.service_tech_id = p.user_id and u.status <> 'unassigned')
                or exists(select 1 from public.service_truck_sims s where s.service_tech_id = p.user_id and s.sim_number is not null)
                or exists(select 1 from app_private.truck_extra_units x where x.service_tech_id = p.user_id and x.removed_at is null)
                or (p.active and p.archived_at is null))
            order by 2 loop
    v_was := jsonb_build_object(
      'units', coalesce((select jsonb_agg(jsonb_build_object('type', q.equipment_type, 'tag', q.unit_tag, 'place', q.place, 'since', q.since,
                    'mhelp', (select m.placement from public.equipment_master e join app_private.techcheck_equipment_mhelp m on m.equipment_key = e.equipment_key
                               where e.canonical_family = q.equipment_type and lower(btrim(e.unit_tag)) = lower(btrim(q.unit_tag)) limit 1))
                  order by array_position(array['Sniper','Ranger','Spotter','Solar Spotter'], q.equipment_type), q.unit_tag)
                from (select u.equipment_type, u.unit_tag, 'slot' as place, u.assigned_at as since from public.service_truck_units u
                       where u.service_tech_id = t.user_id and u.status = 'assigned' and nullif(btrim(u.unit_tag),'') is not null
                      union all
                      select x.equipment_type, x.unit_tag, 'extra', x.added_at from app_private.truck_extra_units x
                       where x.service_tech_id = t.user_id and x.removed_at is null) q), '[]'::jsonb),
      'sims', coalesce((select jsonb_agg(jsonb_build_object('slot', s.slot_no, 'sim_number', s.sim_number, 'status', s.status) order by s.slot_no)
                from public.service_truck_sims s where s.service_tech_id = t.user_id and s.sim_number is not null), '[]'::jsonb),
      'stock', coalesce((select jsonb_build_object('recon_battery_qty', k.recon_battery_qty, 'agm_12v_110ah_qty', k.agm_12v_110ah_qty,
                    'litime_12v_100ah_qty', k.litime_12v_100ah_qty, 'battery_12v_35ah_qty', k.battery_12v_35ah_qty, 'updated_at', k.updated_at)
                from public.service_truck_stock k where k.service_tech_id = t.user_id), '{}'::jsonb),
      'last_truck_check', (select max(c.check_date) from public.service_truck_inventory_checks c where c.service_tech_id = t.user_id));
    insert into app_private.truck_restart_trucks(restart_id, service_tech_id, tech_name, tech_active, was) values (v_restart, t.user_id, t.name, t.is_active, v_was);

    update public.service_truck_units set old_unit_tag = unit_tag, unit_tag = null, status = 'unassigned', updated_at = now()
     where service_tech_id = t.user_id and status <> 'unassigned';
    update app_private.truck_extra_units set removed_at = now(), removed_why = 'owner_removed', removed_ref = v_restart, removed_by_name = 'Truck restart 23 Dec 2026 (James Martin)'
     where service_tech_id = t.user_id and removed_at is null;
    update public.service_truck_sims set sim_number = null, status = 'unassigned', updated_at = now()
     where service_tech_id = t.user_id and (sim_number is not null or status <> 'unassigned');
    update public.service_truck_stock set recon_battery_qty = 0, agm_12v_110ah_qty = 0, litime_12v_100ah_qty = 0, battery_12v_35ah_qty = 0,
           updated_by = null, updated_by_name = 'Truck restart 23 Dec 2026', updated_at = now()
     where service_tech_id = t.user_id;
    update app_private.truck_restart_trucks set cleared_at = now() where restart_id = v_restart and service_tech_id = t.user_id;
  end loop;

  -- SIM drawer: the truck trigger files a SIM taken off a truck as "in a unit". At a restart nobody used it;
  -- it is simply not counted yet. Say so, and keep it findable.
  for d in select w.tech_name, s->>'sim_number' as sim from app_private.truck_restart_trucks w, jsonb_array_elements(w.was->'sims') s where w.restart_id = v_restart loop
    update app_private.sim_drawer set status = 'on_truck', location = 'Was on ' || d.tech_name || '''s truck before the 23 Dec restart; not counted yet',
           updated_by = null, updated_by_name = 'Truck restart', updated_at = now()
     where sim_number = app_private.sim_clean_v1(d.sim) and status in ('in_unit','on_truck');
    if found then
      insert into app_private.sim_drawer_history(sim_number, event, status_after, detail, actor_id, actor_name)
      values (app_private.sim_clean_v1(d.sim), 'marked', 'on_truck', 'Truck restart 23 Dec 2026: was on ' || d.tech_name || '''s truck, waiting for the tech''s count', null, 'Truck restart');
    end if;
  end loop;
end $$;
