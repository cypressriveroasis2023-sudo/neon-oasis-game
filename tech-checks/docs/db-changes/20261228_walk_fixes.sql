-- The whole-day walk (James, 28 Dec 2026: "do the walk through extensively so we can stop these issues up front ... truck
-- inspections, trailer inspections, inventory inspections and replenishment ... they cannot just leave if the issues persist").
-- Tech Check goqrnolcvqnirjmzaeyk. APPLIED 28 Dec 2026 18:54 UTC as migration techcheck_walk_fixes_v1 (James: "Yes"); self-test 82 of 82.
-- 1. service_departure_readiness_v1: the NEWEST inspection of the day decides. Before, one pass in the morning still cleared
--    a tech whose later inspection (a trailer added, the Hino truck) failed. A later replace must keep that line.
-- 2. close_stale_service_truck_restock_requests_v1: a restock request still waiting for the old unit's check-in closes too
--    once the truck has its new unit. The return itself is tracked on its own and is not touched.
-- 3. The nightly handoff self-test (job 25, always rolled back) also walks a Service tech's whole day.
-- Rollback: run the same two replaces with the texts swapped; create or replace app_private.techcheck_selftest_run_v1() from
--   database-maintenance/techcheck-handoff-selftest-v1.sql; drop function app_private.techcheck_selftest_day_v1();

do $$ declare d text; a text; b text; begin
  d := pg_get_functiondef('public.service_departure_readiness_v1(uuid)'::regprocedure);
  a := 'and timezone(''America/Chicago'',mc.submitted_at)::date=v_today';
  b := a || E'\n      and not exists(select 1 from public.morning_checks nx where nx.service_tech_id=mc.service_tech_id and nx.submitted_at>mc.submitted_at)';
  if position('nx.submitted_at>mc.submitted_at' in d) = 0 then
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'service_departure_readiness_v1 changed; review first'; end if;
    execute replace(d, a, b);
  end if;
  d := pg_get_functiondef('public.close_stale_service_truck_restock_requests_v1()'::regprocedure);
  a := 'where r.status in (''requested'',''preparing'',''ready'',''issued'')';
  b := 'where (r.status in (''requested'',''preparing'',''ready'',''issued'') or (r.status=''awaiting_return'' and r.item_kind=''unit''))';
  if position('r.status=''awaiting_return'' and r.item_kind' in d) = 0 then
    if position(a in d) = 0 then raise exception 'close_stale_service_truck_restock_requests_v1 changed; review first'; end if;
    execute replace(d, a, b);
  end if;
end $$;

-- A Service tech's whole day as Test Service, from an empty truck: sign, count, inspect (truck, trailer, Hino; passed, failed
-- and left blank), the daily check, a swap, the restock and the next morning. Only ever called inside the rolled-back run.
create or replace function app_private.techcheck_selftest_day_v1() returns jsonb
language plpgsql set search_path = public, app_private, pg_temp as $f$
declare
  it uuid; svc uuid; nm text; itn text; o jsonb := '[]'; r jsonb; u record; ph text; lines jsonb; manifest_ jsonb; rid uuid; tid uuid; fld text; sn2 text; i int;
  tags jsonb := '{}'; keys jsonb := '{}'; sg jsonb; isg jsonb; chk jsonb; c record; h14 jsonb; today date := timezone('America/Chicago', now())::date;
  sims jsonb := '["89000000000000001","89000000000000002","89000000000000003"]'; full_ jsonb := '{"recon_battery_qty":25,"agm_12v_110ah_qty":4,"litime_12v_100ah_qty":2,"battery_12v_35ah_qty":4}';
  t8 jsonb; r7 jsonb; q_same text := 'select public.truck_same_today_v1(gen_random_uuid(),%L::jsonb,%L::jsonb,%L::jsonb)';
  q_mc text := 'select to_jsonb(public.submit_morning_check_v3(true,%L::jsonb,%L,%L::jsonb,''{}''::text[],%L,%L::jsonb))';
  q_out text := 'select public.submit_techcheck_transfer_v2(%L,%L,''checkout'',0,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,'''',''truck_replenishment'')';
  q_in text := 'select public.submit_techcheck_transfer_v2(%L,%L,''receipt'',1,%L,%L::jsonb,%L::jsonb,%L::jsonb,''[]''::jsonb,'''',''truck_replenishment'')';
begin
  select user_id, coalesce(nullif(full_name,''),username) into it, itn from public.profiles where username='ittech' and role::text='it' and active;
  select user_id, coalesce(nullif(full_name,''),username) into svc, nm from public.profiles where username='service' and role::text='service' and active;
  if it is null or svc is null then return jsonb_build_array(jsonb_build_object('step','day: test accounts are there','pass',false,'got','missing')); end if;
  sg := jsonb_build_object('method','typed','name',nm,'confirmed',true); isg := jsonb_build_object('method','typed','name',itn,'confirmed',true);
  select jsonb_object_agg('truck_'||g,true) into t8 from generate_series(1,8) g; select jsonb_object_agg('trailer_'||g,true) into r7 from generate_series(1,7) g;
  select jsonb_object_agg('hino_'||g,true) into h14 from generate_series(1,14) g;
  -- An empty truck with nothing done today.
  delete from app_private.service_daily_reports where service_tech_id=svc; delete from app_private.truck_restart_trucks where service_tech_id=svc;
  delete from public.morning_checks where service_tech_id=svc and timezone('America/Chicago',submitted_at)::date=today;
  update app_private.truck_extra_units set removed_at=now(), removed_why='returned_to_it' where service_tech_id=svc and removed_at is null;
  perform app_private.techcheck_selftest_as_v1(svc,'select public.service_departure_readiness_v1()');
  update public.service_truck_units set unit_tag=null,status='unassigned' where service_tech_id=svc; update public.service_truck_sims set sim_number=null,status='unassigned' where service_tech_id=svc;
  -- One free shop unit of each kind, and a second Sniper for the restock.
  for u in select f, (select jsonb_agg(jsonb_build_array(x.equipment_key,x.unit_tag)) from (select e.equipment_key,e.unit_tag from public.equipment_master e where e.canonical_family=f and e.tracker_state='shop'
      and app_private.techcheck_transfer_custody_hold_v1(e.equipment_key) is null and not exists(select 1 from app_private.truck_unit_places_v1(f,e.unit_tag))
      and not exists(select 1 from app_private.techcheck_transfer_reservations h where h.equipment_key=e.equipment_key) order by e.unit_tag desc limit 2) x) p from unnest(array['Sniper','Ranger','Spotter','Solar Spotter']) f loop
    if u.p is null or (u.f='Sniper' and jsonb_array_length(u.p)<2) then return jsonb_build_array(jsonb_build_object('step','day: free shop units to test with','pass',false,'got','none free: '||u.f)); end if;
    keys := keys||jsonb_build_object(u.f,u.p->0->>0); tags := tags||jsonb_build_object(u.f,u.p->0->>1);
    if u.f='Sniper' then sn2 := u.p->1->>0; tags := tags||jsonb_build_object('next',u.p->1->>1); end if;
  end loop;
  select jsonb_object_agg(f,true) into chk from app_private.techcheck_transfer_rules ru, jsonb_array_elements_text(ru.bool_fields) f where ru.workflow_type='Sniper' and f not in ('delivery_batteries_charged_ok','helios_battery_box_installed_ok','helios_battery_120v_charged_ok');
  -- IT sent a Sniper; it is not signed for yet.
  tid := gen_random_uuid(); ph := app_private.techcheck_selftest_photo_v1('techcheck-transfer-evidence',it,tid);
  manifest_ := jsonb_build_array(jsonb_build_object('equipment_key',keys->>'Sniper','family','Sniper','unit_tag',tags->>'Sniper','sims','[]'::jsonb,'battery_count',null,'parts','[]'::jsonb));
  o := o||app_private.techcheck_selftest_step_v1('day: IT sends a Sniper',it,format(q_out,tid,tid,svc,manifest_,jsonb_build_object(keys->>'Sniper',chk),isg,jsonb_build_array(jsonb_build_object('equipment_key',keys->>'Sniper','kind','unit','path',ph))),'ok:awaiting_service');
  o := o||app_private.techcheck_selftest_step_v1('day: daily check refused before the inspection',svc,format(q_same,app_private.techcheck_selftest_as_v1(svc,'select public.truck_same_state_v1()')->'units',sims,full_),'inspection first');
  r := app_private.techcheck_selftest_as_v1(svc,format('select public.truck_count_check_v1(''Sniper'',%L)',tags->>'Sniper'));
  o := o||jsonb_build_object('step','day: the count says an unsigned unit needs a signature','pass',coalesce(r->>'blocked','') like '%waiting for your signature%','got',coalesce(r->>'blocked',''));
  select t.manifest into manifest_ from app_private.techcheck_transfers t where t.id=tid;
  o := o||app_private.techcheck_selftest_step_v1('day: tech signs for it',svc,format(q_in,gen_random_uuid(),tid,svc,manifest_,jsonb_build_object(keys->>'Sniper','{"number_matches":true,"no_damage":true}'::jsonb),sg),'ok:accepted');
  -- The one-time count, with the signed unit in it.
  lines := '[]';
  for u in select f from unnest(array['Sniper','Ranger','Spotter','Solar Spotter']) f loop rid := gen_random_uuid();
    lines := lines||jsonb_build_object('line',rid,'type',u.f,'tag',tags->>u.f,'photo',app_private.techcheck_selftest_photo_v1('techcheck-truck-moves',svc,rid)); end loop;
  o := o||app_private.techcheck_selftest_step_v1('day: truck count, four units',svc,format('select public.truck_count_submit_v1(%L,%L::jsonb,%L::jsonb,%L::jsonb,'''',%L::jsonb)',gen_random_uuid(),lines,sims,full_,sg),'ok');
  o := o||jsonb_build_object('step','day: the count is not asked again','pass',(app_private.techcheck_selftest_as_v1(svc,'select public.truck_count_state_v1()')->>'needed')='false','got','');
  r := app_private.techcheck_selftest_as_v1(svc,'select public.truck_same_state_v1()');
  o := o||jsonb_build_object('step','day: all four units are on the truck list','pass',not exists(select 1 from jsonb_array_elements(r->'units') e where e->>'tag' is distinct from tags->>(e->>'type')),'got',(r->'units')::text);
  -- Inspections: what each one allows. An inspection the server refused leaves none; a failed one blocks the daily check.
  for c in select * from (values (1,'truck passed',t8,false,null::jsonb,false,null::jsonb,'ok','ok'),(2,'truck, one item failed',t8||'{"truck_2":false}',false,null,false,null,'ok','inspection first'),
      (3,'truck, one item blank',t8-'truck_8',false,null,false,null,'all 8','inspection first'),(4,'trailer passed',t8,true,r7,false,null,'ok','ok'),(5,'trailer, one item failed',t8,true,r7||'{"trailer_3":false}',false,null,'ok','inspection first'),
      (6,'trailer, one item blank',t8,true,r7-'trailer_7',false,null,'all 7','inspection first'),(7,'Hino passed','{}'::jsonb,false,null,true,h14,'ok','ok'),(8,'Hino, one item failed','{}'::jsonb,false,null,true,h14||'{"hino_9":false}','ok','inspection first')) v(n,label,truck,tr,trc,hi,hic,want,then_) loop
    begin
      o := o||app_private.techcheck_selftest_step_v1('day: inspection, '||c.label,svc,format(q_mc,c.truck,c.tr,c.trc,c.hi,c.hic),c.want);
      o := o||app_private.techcheck_selftest_step_v1('day: daily check after that '||case when c.then_='ok' then 'goes through' else 'is refused' end,svc,format(q_same,r->'units',sims,full_),c.then_);
      raise exception 'UNDO_ONE';
    exception when others then if sqlerrm<>'UNDO_ONE' then o := o||jsonb_build_object('step','day: inspection, '||c.label,'pass',false,'got',left(sqlerrm,160)); end if; end;
  end loop;
  perform app_private.techcheck_selftest_as_v1(svc,format(q_mc,t8,false,null,false,null));
  update public.morning_checks set submitted_at=now()-interval '5 minutes' where service_tech_id=svc and submitted_at=now();
  begin
    perform app_private.techcheck_selftest_as_v1(svc,format(q_mc,t8,true,r7||'{"trailer_1":false}','false',null));
    o := o||app_private.techcheck_selftest_step_v1('day: passed earlier, trailer FAILED later: refused',svc,format(q_same,r->'units',sims,full_),'inspection first');
    raise exception 'UNDO_ONE';
  exception when others then if sqlerrm<>'UNDO_ONE' then o := o||jsonb_build_object('step','day: passed then failed','pass',false,'got',left(sqlerrm,160)); end if; end;
  o := o||app_private.techcheck_selftest_step_v1('day: refused short on batteries',svc,format(q_same,r->'units',sims,full_||'{"recon_battery_qty":20}'),'short on batteries');
  o := o||app_private.techcheck_selftest_step_v1('day: refused with the same SIM twice',svc,format(q_same,r->'units','["89000000000000001","89000000000000001","89000000000000003"]'::jsonb,full_),'twice');
  o := o||app_private.techcheck_selftest_step_v1('day: Yes, same truck',svc,format(q_same,r->'units',sims,full_),'ok');
  o := o||app_private.techcheck_selftest_step_v1('day: tapping it twice is fine',svc,format(q_same,r->'units',sims,full_),'ok');
  select count(*) into i from app_private.service_daily_reports where service_tech_id=svc and check_date=today;
  o := o||jsonb_build_object('step','day: one report, waiting to be emailed','pass',i=1,'got',i);
  -- A swap on a job, then the restock and the next morning.
  select e.equipment_key into fld from public.equipment_master e where e.canonical_family='Sniper' and e.tracker_state not in ('shop','retired') and not exists(select 1 from app_private.truck_unit_places_v1('Sniper',e.unit_tag))
    and not exists(select 1 from app_private.techcheck_transfer_reservations h where h.equipment_key=e.equipment_key) and not exists(select 1 from public.unit_returns z where z.equipment_type='Sniper' and z.unit_tag=e.unit_tag and z.status<>'completed')
    and not exists(select 1 from public.unit_registry g where g.equipment_type='Sniper' and g.unit_tag=e.unit_tag and g.lifecycle_status::text not in ('deployed')) and not exists(select 1 from app_private.techcheck_ticketfree_returns_v1 g where g.returned_key=e.equipment_key and g.state='waiting_it') order by e.unit_tag limit 1;
  rid := gen_random_uuid(); ph := app_private.techcheck_selftest_photo_v1('techcheck-ticketfree-evidence',svc,rid);
  o := o||app_private.techcheck_selftest_step_v1('day: Sniper used in a swap',svc,format('select public.submit_techcheck_ticketfree_return_v1(%L,%L,%L,''self-test'',%L::text[])',rid,fld,keys->>'Sniper',array[ph]),'ok:waiting_it');
  delete from app_private.service_daily_reports where service_tech_id=svc;
  r := app_private.techcheck_selftest_as_v1(svc,'select public.truck_same_state_v1()');
  o := o||app_private.techcheck_selftest_step_v1('day: next morning refused until the Sniper is replaced',svc,format(q_same,r->'units',sims,full_),'There is no Sniper');
  o := o||jsonb_build_object('step','day: IT''s restock list shows it','pass',exists(select 1 from jsonb_array_elements(app_private.techcheck_selftest_as_v1(it,'select public.get_it_service_truck_restock_queue_v1()')) e where e->>'service_tech_id'=svc::text and e->>'item_type'='Sniper'),'got','');
  tid := gen_random_uuid(); ph := app_private.techcheck_selftest_photo_v1('techcheck-transfer-evidence',it,tid);
  manifest_ := jsonb_build_array(jsonb_build_object('equipment_key',sn2,'family','Sniper','unit_tag',tags->>'next','sims','[]'::jsonb,'battery_count',null,'parts','[]'::jsonb));
  o := o||app_private.techcheck_selftest_step_v1('day: IT sends the replacement',it,format(q_out,tid,tid,svc,manifest_,jsonb_build_object(sn2,chk),isg,jsonb_build_array(jsonb_build_object('equipment_key',sn2,'kind','unit','path',ph))),'ok:awaiting_service');
  select t.manifest into manifest_ from app_private.techcheck_transfers t where t.id=tid;
  o := o||app_private.techcheck_selftest_step_v1('day: tech signs for the replacement',svc,format(q_in,gen_random_uuid(),tid,svc,manifest_,jsonb_build_object(sn2,'{"number_matches":true,"no_damage":true}'::jsonb),sg),'ok:accepted');
  r := app_private.techcheck_selftest_as_v1(svc,'select public.truck_same_state_v1()');
  o := o||jsonb_build_object('step','day: the replacement is on the truck list','pass',r->'units'->0->>'tag'=tags->>'next','got',(r->'units')::text);
  o := o||app_private.techcheck_selftest_step_v1('day: next morning goes through, nothing typed again',svc,format(q_same,r->'units',r->'sims',r->'stock'),'ok');
  o := o||jsonb_build_object('step','day: IT''s restock list is clear again','pass',not exists(select 1 from jsonb_array_elements(app_private.techcheck_selftest_as_v1(it,'select public.get_it_service_truck_restock_queue_v1()')) e where e->>'service_tech_id'=svc::text and e->>'item_type'='Sniper'),'got','');
  return o;
end $f$;
revoke all on function app_private.techcheck_selftest_day_v1() from public, anon, authenticated;

do $$ declare d text := pg_get_functiondef('app_private.techcheck_selftest_run_v1()'::regprocedure); a text := 'raise exception ''TECHCHECK_SELFTEST_ROLLBACK'' using detail'; begin
  if position('techcheck_selftest_day_v1' in d) = 0 then
    if position(a in d) = 0 then raise exception 'techcheck_selftest_run_v1 changed; review first'; end if;
    -- The day clears Test Service's truck itself; if it breaks, the handoff steps are still reported.
    execute replace(d,
      a, E'begin\n      res := jsonb_set(res, ''{steps}'', res->''steps'' || app_private.techcheck_selftest_day_v1());\n    exception when others then res := jsonb_set(res, ''{steps}'', res->''steps'' || jsonb_build_array(jsonb_build_object(''step'', ''day: the walk itself ran'', ''pass'', false, ''got'', left(sqlerrm, 200))));\n    end;\n    ' || a);
  end if;
end $$;
