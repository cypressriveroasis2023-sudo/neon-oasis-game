-- Draft only: exact legacy Tech Check fixes found while rehearsing Helios 012.
-- Preserve the existing production logic. No data cleanup or asset placement writes.
-- 1. Saved Alibi visibility is carried into the BEFORE INSERT candidate row and remains
-- independently gated by the existing trigger on INSERT and UPDATE.
CREATE OR REPLACE FUNCTION public.save_my_service_solar_check_v4(p_prep_id uuid, p_stand_tag text, p_battery_configuration text, p_mppt_updated_ok boolean, p_mppt_tested_ok boolean, p_solar_panel_count integer, p_solar_panels_verified boolean, p_batteries_charged_ok boolean, p_solar_charging_ok boolean, p_cerbo_updated_ok boolean DEFAULT false, p_cerbo_online_ok boolean DEFAULT false, p_helios_battery_box_charging_ok boolean DEFAULT false, p_helios_yard_pv_connected_ok boolean DEFAULT false, p_helios_yard_switch_pv_ok boolean DEFAULT false, p_helios_yard_victron_bluetooth_ok boolean DEFAULT false, p_helios_yard_updates_status_ok boolean DEFAULT false, p_helios_yard_solar_charging_ok boolean DEFAULT false, p_helios_yard_ptz_wrapped_ok boolean DEFAULT false)
 RETURNS service_solar_checks
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_role public.app_role; v_name text; v_status public.prep_status; v_ticket text;
  v_spotters int:=0; v_rangers int:=0; v_helios int:=0; v_expected_panels int:=0; v_owner_panels int:=0; v_prep_panels int:=0;
  v_assignment uuid; v_alibi_visible boolean; v_complete boolean; v_row public.service_solar_checks%rowtype; v_batt_count int:=0; v_desc text:=''; v_spot_batt int:=0;
begin
  v_role:=public.current_app_role();
  if v_role not in ('service'::public.app_role,'owner'::public.app_role) then raise exception 'Service or Owner access required'; end if;
  select status,ticket_no,coalesce(solar_panel_qty,0) into v_status,v_ticket,v_prep_panels from public.prep_tickets where id=p_prep_id;
  if not found or v_status<>'released' then raise exception 'Equipment must be waiting for Service'; end if;
  -- Preserve the separately saved Alibi verification when the UPSERT first runs its BEFORE INSERT trigger.
  -- Lock the existing check row: no concurrent change or deletion can be mistaken for a current confirmation.
  select coalesce(helios_yard_alibi_visible_ok,false) into v_alibi_visible
  from public.service_solar_checks where prep_ticket_id=p_prep_id for update;
  select
    count(*) filter(where equipment_type='Solar Spotter' and purpose='DELIVERY'),
    count(*) filter(where equipment_type='Ranger' and purpose='DELIVERY'),
    count(*) filter(where equipment_type='Helios' and purpose in ('DELIVERY','SWAP','BACKUP'))
  into v_spotters,v_rangers,v_helios from public.prep_items where prep_ticket_id=p_prep_id;
  select id,coalesce(solar_panel_qty,0) into v_assignment,v_owner_panels from public.job_assignments
  where assigned_role='service' and (prep_ticket_id=p_prep_id or ticket_no=v_ticket)
    and (v_role='owner' or assignee_user_id=auth.uid()) order by assigned_at desc limit 1;
  v_expected_panels:=greatest(v_rangers,v_owner_panels,v_prep_panels);
  if v_spotters>0 then
    if p_battery_configuration='agm_4x_12v_110ah' then v_spot_batt:=v_spotters*4; v_desc:=v_spotters||' Solar Stand(s): 4 x AGM 12V 110Ah each';
    elsif p_battery_configuration='single_12v_350ah' then v_spot_batt:=v_spotters; v_desc:=v_spotters||' Solar Stand(s): 1 x 12V 350Ah each';
    else raise exception 'Choose the Solar Spotter battery setup: 4 x AGM 12V 110Ah OR 1 x 12V 350Ah per stand.'; end if;
  end if;
  v_batt_count:=v_spot_batt+v_rangers+v_helios;
  if v_rangers>0 then v_desc:=trim(both ' · ' from v_desc||' · '||v_rangers||' x LiTime 12V 110Ah'); end if;
  if v_helios>0 then v_desc:=trim(both ' · ' from v_desc||' · '||v_helios||' Helios battery box(es)'); end if;
  if v_desc='' then v_desc:='Battery system used for charging verification'; end if;
  if v_spotters=0 then
    if v_rangers>0 and v_helios=0 then p_battery_configuration:='litime_1x_12v_110ah';
    elsif v_helios>0 and v_rangers=0 then p_battery_configuration:='helios_battery_box';
    else p_battery_configuration:='mixed'; end if;
  end if;
  if v_spotters>0 and nullif(trim(coalesce(p_stand_tag,'')),'') is null then raise exception 'Enter the Solar Stand tag(s).'; end if;
  if v_expected_panels>0 and coalesce(p_solar_panel_count,0)<>v_expected_panels then raise exception 'This ticket requires % removable solar panel(s).',v_expected_panels; end if;
  v_complete:=coalesce(p_mppt_updated_ok,false) and coalesce(p_mppt_tested_ok,false)
    and coalesce(p_batteries_charged_ok,false) and coalesce(p_solar_charging_ok,false)
    and (v_expected_panels=0 or (p_solar_panel_count=v_expected_panels and coalesce(p_solar_panels_verified,false)))
    and (v_helios=0 or (
      coalesce(p_cerbo_updated_ok,false) and coalesce(p_cerbo_online_ok,false)
      and coalesce(p_helios_battery_box_charging_ok,false)
      and coalesce(p_helios_yard_pv_connected_ok,false) and coalesce(p_helios_yard_switch_pv_ok,false)
      and coalesce(p_helios_yard_victron_bluetooth_ok,false) and coalesce(p_helios_yard_updates_status_ok,false)
      and coalesce(p_helios_yard_solar_charging_ok,false) and coalesce(p_helios_yard_ptz_wrapped_ok,false)
    ));
  v_name:=public.actor_display_name();
  insert into public.service_solar_checks(
    prep_ticket_id,assignment_id,service_tech_id,service_tech_name,stand_tag,stand_verified,
    mppt_updated_ok,mppt_tested_ok,cerbo_updated_ok,cerbo_online_ok,solar_panel_count,solar_panels_verified,
    battery_count,batteries_charged_ok,solar_charging_ok,battery_configuration,battery_description,
    helios_battery_box_charging_ok,helios_yard_pv_connected_ok,helios_yard_switch_pv_ok,
    helios_yard_victron_bluetooth_ok,helios_yard_updates_status_ok,helios_yard_solar_charging_ok,helios_yard_ptz_wrapped_ok,
    helios_yard_alibi_visible_ok,completed_at,updated_at
  ) values(
    p_prep_id,v_assignment,auth.uid(),v_name,nullif(trim(coalesce(p_stand_tag,'')),''),v_spotters=0 or nullif(trim(coalesce(p_stand_tag,'')),'') is not null,
    p_mppt_updated_ok,p_mppt_tested_ok,case when v_helios>0 then p_cerbo_updated_ok else null end,
    case when v_helios>0 then p_cerbo_online_ok else null end,coalesce(p_solar_panel_count,0),
    case when v_expected_panels>0 then p_solar_panels_verified else true end,v_batt_count,p_batteries_charged_ok,p_solar_charging_ok,
    p_battery_configuration,v_desc,case when v_helios>0 then p_helios_battery_box_charging_ok else null end,
    case when v_helios>0 then p_helios_yard_pv_connected_ok else false end,
    case when v_helios>0 then p_helios_yard_switch_pv_ok else false end,
    case when v_helios>0 then p_helios_yard_victron_bluetooth_ok else false end,
    case when v_helios>0 then p_helios_yard_updates_status_ok else false end,
    case when v_helios>0 then p_helios_yard_solar_charging_ok else false end,
    case when v_helios>0 then p_helios_yard_ptz_wrapped_ok else false end,
    coalesce(v_alibi_visible,false),case when v_complete then now() else null end,now()
  )
  on conflict(prep_ticket_id) do update set
    assignment_id=excluded.assignment_id,service_tech_id=excluded.service_tech_id,service_tech_name=excluded.service_tech_name,
    stand_tag=excluded.stand_tag,stand_verified=excluded.stand_verified,mppt_updated_ok=excluded.mppt_updated_ok,mppt_tested_ok=excluded.mppt_tested_ok,
    cerbo_updated_ok=excluded.cerbo_updated_ok,cerbo_online_ok=excluded.cerbo_online_ok,solar_panel_count=excluded.solar_panel_count,
    solar_panels_verified=excluded.solar_panels_verified,battery_count=excluded.battery_count,batteries_charged_ok=excluded.batteries_charged_ok,
    solar_charging_ok=excluded.solar_charging_ok,battery_configuration=excluded.battery_configuration,battery_description=excluded.battery_description,
    helios_battery_box_charging_ok=excluded.helios_battery_box_charging_ok,
    helios_yard_pv_connected_ok=excluded.helios_yard_pv_connected_ok,helios_yard_switch_pv_ok=excluded.helios_yard_switch_pv_ok,
    helios_yard_victron_bluetooth_ok=excluded.helios_yard_victron_bluetooth_ok,helios_yard_updates_status_ok=excluded.helios_yard_updates_status_ok,
    helios_yard_solar_charging_ok=excluded.helios_yard_solar_charging_ok,helios_yard_ptz_wrapped_ok=excluded.helios_yard_ptz_wrapped_ok,
    completed_at=excluded.completed_at,updated_at=now()
  returning * into v_row;
  return v_row;
end;
$function$;

-- 2. Prevent disposable test prep from changing operational registry or broadcasting notices.
CREATE OR REPLACE FUNCTION public.sync_unit_registry_from_prep_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_key text;
  v_old_key text;
  v_ticket record;
  v_existing public.unit_registry%rowtype;
  v_status text;
  v_event text;
  v_unlinked boolean := false;
begin
  -- TEST prep must never reserve, move, or erase an actual equipment registry record.
  if exists(select 1 from public.prep_tickets where id=new.prep_ticket_id and is_test=true) then return new; end if;
  if tg_op='UPDATE' then
    v_old_key := public.normalize_unit_key(old.unit_tag);
    v_key := public.normalize_unit_key(new.unit_tag);
    if v_old_key<>'' and v_old_key is distinct from v_key then
      delete from public.unit_registry
      where unit_key=v_old_key
        and prep_item_id=old.id
        and lifecycle_status='it_prep';
    end if;
  else
    v_key := public.normalize_unit_key(new.unit_tag);
  end if;

  if v_key='' then return new; end if;

  select id,ticket_no,status,closed_by,closed_by_name
  into v_ticket
  from public.prep_tickets
  where id=new.prep_ticket_id;

  if not found then return new; end if;

  v_status := case v_ticket.status::text
    when 'draft' then 'it_prep'
    when 'released' then 'ready_for_service'
    else 'deployed'
  end;

  v_event := case v_status
    when 'it_prep' then 'IT prep assigned'
    when 'ready_for_service' then 'IT released to Service'
    else 'Service deployed to field'
  end;

  select * into v_existing
  from public.unit_registry
  where unit_key=v_key
  for update;

  if found and v_existing.prep_item_id is distinct from new.id then
    v_unlinked :=
      v_existing.prep_item_id is null
      and v_existing.prep_ticket_id is null
      and v_existing.ticket_no is null
      and v_existing.current_holder_id is null
      and nullif(btrim(coalesce(v_existing.current_site,'')),'') is null;

    if not v_unlinked then
      if v_existing.lifecycle_status='assigned_to_tech'
         and v_existing.current_holder_id is distinct from auth.uid() then
        raise exception 'That unit is already checked out to another technician. Use a different available unit.';
      end if;

      if v_existing.lifecycle_status not in ('shop_inventory','assigned_to_tech') then
        raise exception 'That unit is already being used on another active job. Use a different available unit.';
      end if;
    end if;
  end if;

  insert into public.unit_registry(
    unit_key,unit_tag,equipment_type,lifecycle_status,ticket_no,
    prep_ticket_id,prep_item_id,current_holder_id,current_holder_name,last_event,updated_at
  )
  values(
    v_key,btrim(new.unit_tag),new.equipment_type,v_status,v_ticket.ticket_no,
    new.prep_ticket_id,new.id,
    case when v_status='deployed' then v_ticket.closed_by else null end,
    case when v_status='deployed' then v_ticket.closed_by_name else null end,
    v_event,now()
  )
  on conflict (unit_key) do update set
    unit_tag=excluded.unit_tag,
    equipment_type=excluded.equipment_type,
    lifecycle_status=excluded.lifecycle_status,
    ticket_no=excluded.ticket_no,
    prep_ticket_id=excluded.prep_ticket_id,
    prep_item_id=excluded.prep_item_id,
    current_holder_id=excluded.current_holder_id,
    current_holder_name=excluded.current_holder_name,
    last_event=excluded.last_event,
    updated_at=now();

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sync_unit_registry_from_prep_ticket()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_status text;
  v_event text;
begin
  if coalesce(new.is_test,false) then return new; end if;
  if new.status is not distinct from old.status then return new; end if;

  v_status := case new.status::text
    when 'draft' then 'it_prep'
    when 'released' then 'ready_for_service'
    else 'deployed'
  end;
  v_event := case v_status
    when 'it_prep' then 'IT prep active'
    when 'ready_for_service' then 'IT released to Service'
    else 'Service deployed to field'
  end;

  update public.unit_registry
  set lifecycle_status=v_status,
      ticket_no=new.ticket_no,
      current_holder_id=case when v_status='deployed' then new.closed_by else null end,
      current_holder_name=case when v_status='deployed' then new.closed_by_name else null end,
      last_event=v_event,
      updated_at=now()
  where prep_ticket_id=new.id
    and lifecycle_status in ('it_prep','ready_for_service','deployed');

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.notify_prep_status_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record;
begin
  -- Owner Test Center has its own test assignments; never enqueue a broadcast to real Service technicians.
  if coalesce(new.is_test,false) then return new; end if;
  if old.status is distinct from new.status and new.status = 'released' then
    update job_assignments
    set status='completed', completed_at=coalesce(completed_at,now()), prep_ticket_id=new.id, updated_at=now()
    where ticket_no=new.ticket_no
      and assigned_role='it'
      and assignee_user_id=new.released_by
      and status in ('assigned','started');

    for r in select user_id from profiles where active=true and role='service' loop
      perform public.enqueue_app_notification(
        r.user_id,'equipment_ready_service','Equipment ready for Service',
        'MHelpDesk #' || new.ticket_no || ' is released by IT and ready for Service checkout.',
        null,new.ticket_no,null
      );
    end loop;
  end if;

  if old.status is distinct from new.status and new.status = 'closed' then
    update job_assignments
    set status='completed', completed_at=coalesce(completed_at,now()), prep_ticket_id=new.id, updated_at=now()
    where ticket_no=new.ticket_no
      and assigned_role='service'
      and assignee_user_id=new.closed_by
      and status in ('assigned','started');
  end if;

  return new;
end;
$function$;

-- 3. Owner test may use only explicitly dedicated test technician accounts.
CREATE OR REPLACE FUNCTION public.owner_test_ensure_assignment_v1(p_ticket_no text, p_role text, p_test_tech_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_owner public.profiles%rowtype;
  v_tech public.profiles%rowtype;
  v_prep public.prep_tickets%rowtype;
  v_assignment public.job_assignments%rowtype;
  v_manifest jsonb := '[]'::jsonb;
  v_count int := 0;
  v_work_type text;
begin
  select * into v_owner
  from public.profiles
  where user_id=auth.uid()
    and active=true
    and archived_at is null
    and role::text='owner';
  if not found then raise exception 'Owner/Admin access required.'; end if;

  if p_role not in ('it','service') then
    raise exception 'IT or Service test role required.';
  end if;

  select * into v_tech
  from public.profiles
  where user_id=p_test_tech_id
    and active=true
    and archived_at is null
    and role::text=p_role
    and username=case p_role when 'it' then 'ittech' else 'service' end
    and full_name=case p_role when 'it' then 'Test IT' else 'Test Service' end;
  if not found then
    raise exception 'Active % test technician required.', upper(p_role);
  end if;

  select * into v_prep
  from public.prep_tickets
  where trim(ticket_no)=trim(p_ticket_no)
    and is_test=true
  order by created_at desc
  limit 1;
  if not found then raise exception 'Owner Test Center ticket not found.'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'equipment_type',x.equipment_type,
      'purpose',x.purpose,
      'qty',x.qty
    ) order by x.equipment_type,x.purpose),'[]'::jsonb),
    coalesce(sum(x.qty),0)
  into v_manifest,v_count
  from (
    select equipment_type,purpose::text,count(*)::int qty
    from public.prep_items
    where prep_ticket_id=v_prep.id
    group by equipment_type,purpose::text
  ) x;

  v_work_type:=coalesce(nullif(v_prep.work_type,''),'service');

  select * into v_assignment
  from public.job_assignments
  where trim(ticket_no)=trim(p_ticket_no)
    and assigned_role=p_role
    and created_from='owner_test_center'
    and status in ('assigned','started')
  order by assigned_at desc
  limit 1
  for update;

  if found then
    update public.job_assignments
    set assignee_user_id=v_tech.user_id,
        assignee_name=coalesce(v_tech.full_name,v_tech.username,'Test Technician'),
        assignment_scope='technician',
        prep_ticket_id=v_prep.id,
        requires_it_handoff=(p_role='service'),
        equipment_manifest=v_manifest,
        requested_unit_count=v_count,
        site=v_prep.site,
        work_type=v_work_type,
        notes='OWNER TEST MODE · Disposable workflow test',
        created_from='owner_test_center',
        updated_at=now()
    where id=v_assignment.id
    returning * into v_assignment;
  else
    insert into public.job_assignments(
      ticket_no,site,assigned_role,assignee_user_id,assignee_name,notes,status,
      prep_ticket_id,assigned_by,assigned_by_name,unit_summary,job_description,
      assignment_scope,requires_it_handoff,equipment_manifest,requested_unit_count,
      scheduled_for,work_type,created_from
    ) values(
      v_prep.ticket_no,v_prep.site,p_role,v_tech.user_id,
      coalesce(v_tech.full_name,v_tech.username,'Test Technician'),
      'OWNER TEST MODE · Disposable workflow test','assigned',
      v_prep.id,auth.uid(),coalesce(v_owner.full_name,v_owner.username,'Owner'),
      'Owner Test Center equipment',
      'Disposable Owner Test Center workflow',
      'technician',(p_role='service'),v_manifest,v_count,
      timezone('America/Chicago',now())::date,v_work_type,'owner_test_center'
    )
    returning * into v_assignment;
  end if;

  insert into public.reports(kind,actor_id,actor_name,ticket_no,text,is_test)
  values(
    'OWNER TEST ROLE OPENED',
    auth.uid(),
    coalesce(v_owner.full_name,v_owner.username,'Owner'),
    v_prep.ticket_no,
    'Owner Test Mode opened the '||upper(p_role)||' workflow using test technician '||
      coalesce(v_tech.full_name,v_tech.username,'Test Technician')||'.',
    true
  );

  return jsonb_build_object(
    'ok',true,
    'assignment',to_jsonb(v_assignment),
    'test_tech',jsonb_build_object(
      'user_id',v_tech.user_id,
      'username',v_tech.username,
      'full_name',v_tech.full_name,
      'role',v_tech.role::text
    )
  );
end
$function$;
