-- Service morning check: the Hino truck (James Martin, 10 Dec 2026: "sometimes the service tech will take the
-- Hino truck. That is its own trailer. It would still need an inspection." Then "Yes" to: the Hino checklist
-- REPLACES the 8 truck checks that day, and the trailer question is skipped because the Hino truck is its own trailer).
-- 11 Dec: James identified it as the truck with the green Donkey forklift on the back (a flatbed with a
-- truck-mounted forklift), so the list covers the truck, its flatbed load, and the forklift: 14 items.
-- Tech Check goqrnolcvqnirjmzaeyk. Every replace is anchored on the live md5 and on an exact text match, or it aborts.

begin;

alter table public.morning_checks
  add column if not exists taking_hino boolean not null default false,
  add column if not exists hino_checks jsonb;

-- One rule for "the vehicle inspection passed": the Hino truck's 14 items when taking it, else the truck's 8.
create or replace function public.morning_check_vehicle_ok_v1(p_truck jsonb, p_taking_hino boolean, p_hino jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(case when coalesce(p_taking_hino,false) then
      jsonb_typeof(p_hino)='object'
      and (select count(*) from jsonb_each(p_hino))=14
      and not exists(select 1 from jsonb_each(p_hino) x where x.value<>'true'::jsonb)
    else
      jsonb_typeof(p_truck)='object'
      and (select count(*) from jsonb_each(p_truck))=8
      and not exists(select 1 from jsonb_each(p_truck) x where x.value<>'true'::jsonb)
    end, false)
$$;
grant execute on function public.morning_check_vehicle_ok_v1(jsonb, boolean, jsonb) to authenticated, service_role;

-- Submit. Without the Hino truck this is exactly submit_morning_check (unchanged).
create or replace function public.submit_morning_check_v3(
  p_mhelp_reviewed boolean, p_truck_checks jsonb, p_taking_trailer boolean, p_trailer_checks jsonb,
  p_closed_ticket_nos text[], p_taking_hino boolean, p_hino_checks jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
  v_failed boolean;
  v_failed_items text;
  v_text text;
begin
  if not coalesce(p_taking_hino,false) then
    return public.submit_morning_check(p_mhelp_reviewed,p_truck_checks,p_taking_trailer,p_trailer_checks,p_closed_ticket_nos);
  end if;
  perform public.require_role(array['service'::public.app_role,'owner'::public.app_role]);
  if coalesce(p_mhelp_reviewed,false) is not true then raise exception 'MHelpDesk review is required'; end if;
  if jsonb_typeof(p_hino_checks) <> 'object'
     or (select count(*) from jsonb_each(p_hino_checks)) <> 14
     or exists(select 1 from jsonb_each(p_hino_checks) where jsonb_typeof(value) <> 'boolean')
     or exists(select 1 from jsonb_each(p_hino_checks) where key !~ '^hino_([1-9]|1[0-4])$')
  then raise exception 'Mark all 14 Hino truck inspection items PASS or FAIL'; end if;

  v_failed := exists(select 1 from jsonb_each(p_hino_checks) where value='false'::jsonb);
  if v_failed then
    select string_agg(label, '; ' order by ord) into v_failed_items from (
      select case key
        when 'hino_1' then 'Hino truck: tires'
        when 'hino_2' then 'Hino truck: headlights/signals/brake lights'
        when 'hino_3' then 'Hino truck: windshield/mirrors'
        when 'hino_4' then 'Hino truck: visible fluid leaks'
        when 'hino_5' then 'Hino truck: fuel level'
        when 'hino_6' then 'Hino truck: flatbed load strapped/chained down'
        when 'hino_7' then 'Hino truck: load balanced, nothing loose'
        when 'hino_8' then 'Hino truck: body/flatbed condition'
        when 'hino_9' then 'Donkey forklift: locked on its mount for travel'
        when 'hino_10' then 'Donkey forklift: tires'
        when 'hino_11' then 'Donkey forklift: forks/mast/chains'
        when 'hino_12' then 'Donkey forklift: leaks/fluid levels'
        when 'hino_13' then 'Donkey forklift: horn/lights/backup alarm'
        when 'hino_14' then 'Donkey forklift: brakes/steering/lift and tilt controls'
        else key end as label, replace(key,'hino_','')::int as ord
      from jsonb_each(p_hino_checks) where value='false'::jsonb) x;
  end if;

  -- The Hino truck is its own trailer: no separate trailer is taken with it.
  insert into public.morning_checks(service_tech_id,mhelp_reviewed,truck_checks,taking_trailer,trailer_checks,closed_ticket_nos,taking_hino,hino_checks)
  values(auth.uid(),true,'{}'::jsonb,false,null,coalesce(p_closed_ticket_nos,'{}'),true,p_hino_checks)
  returning id into v_id;

  v_text := 'Morning readiness inspection submitted. Vehicle: Hino truck with Donkey forklift (its own trailer). Hino truck: '
    || case when v_failed then 'FAILED' else 'PASS' end || '.';
  v_text := v_text || case when v_failed
    then ' Failed items: ' || coalesce(v_failed_items,'Unknown failed item') || '. STOP and call the Operations Manager before proceeding.'
    else ' All required inspection items passed.' end;
  insert into public.reports(kind,actor_id,actor_name,text)
  values(case when v_failed then 'SERVICE MORNING CHECK - FAILED ITEM' else 'SERVICE MORNING CHECK' end,
         auth.uid(), public.actor_display_name(), v_text);
  return v_id;
end $$;
revoke all on function public.submit_morning_check_v3(boolean,jsonb,boolean,jsonb,text[],boolean,jsonb) from public, anon;
grant execute on function public.submit_morning_check_v3(boolean,jsonb,boolean,jsonb,text[],boolean,jsonb) to authenticated, service_role;

-- Anchored edits: the three readers of "truck passed" use the shared rule.
do $$
declare
  f record; d text; n int;
begin
  for f in select * from (values
    ('public.service_departure_readiness_v1(uuid)', 'a36f7b17dd7bb4f7c98d5784174eadf5',
     E'      and jsonb_typeof(mc.truck_checks)=''object''\n      and (select count(*) from jsonb_each(mc.truck_checks))=8\n      and not exists(select 1 from jsonb_each(mc.truck_checks) x where x.value<>''true''::jsonb)\n',
     E'      and public.morning_check_vehicle_ok_v1(mc.truck_checks, mc.taking_hino, mc.hino_checks)\n'),
    ('public.owner_tech_command_board_v1(date)', 'f45c8905582af1475c647be66e636968',
     E'      v_truck_ok :=\n        jsonb_typeof(v_inspection.truck_checks)=''object''\n        and (select count(*) from jsonb_each(v_inspection.truck_checks))=8\n        and not exists(select 1 from jsonb_each(v_inspection.truck_checks) x where x.value<>''true''::jsonb);\n',
     E'      v_truck_ok := public.morning_check_vehicle_ok_v1(v_inspection.truck_checks, v_inspection.taking_hino, v_inspection.hino_checks);\n'),
    ('public.owner_tech_command_board_v1(date)', null,
     E'        ''truck_complete'',coalesce(v_truck_ok,false),\n',
     E'        ''truck_complete'',coalesce(v_truck_ok,false),\n        ''taking_hino'',coalesce(v_inspection.taking_hino,false),\n'),
    ('app_private.complete_service_daily_report_v4(uuid,jsonb,jsonb,jsonb,jsonb,jsonb)', 'd09442f9cfea55380b82a5d792d950d9',
     E'(select count(*) from jsonb_each(v_mc.truck_checks))<>8 or exists(select 1 from jsonb_each(v_mc.truck_checks) where value<>''true''::jsonb)',
     E'not public.morning_check_vehicle_ok_v1(v_mc.truck_checks, v_mc.taking_hino, v_mc.hino_checks)')
  ) as t(sig, md, old, new) loop
    if f.md is not null and (select md5(prosrc) from pg_proc where oid=f.sig::regprocedure) <> f.md then
      raise exception '% changed since this file was written; not applying', f.sig; end if;
    d := pg_get_functiondef(f.sig::regprocedure);
    n := (length(d) - length(replace(d, f.old, ''))) / length(f.old);
    if n <> 1 then raise exception '% anchor found % times', f.sig, n; end if;
    execute replace(d, f.old, f.new);
  end loop;
end $$;

commit;

-- Rollback: tech-checks/docs/db-changes/20261211_service_hino_truck_rollback.sql (puts the three readers back
-- word for word, then drops the two new functions and the two columns).
