-- Full install rehearsal on live Tech Check (goqrnolcvqnirjmzaeyk), as the test accounts, then ROLLED BACK.
-- Test IT checks SNIPER 058 out to Test Service for an install -> Test Service checks it and signs for it ->
-- Test Service does the Watchful setup check on it (every step, photos, walk test) -> Test IT signs off the count
-- -> the 7 AM message would mention it. Same server functions and rules the app calls. Nothing is kept: no handoff,
-- no email in the outbox, no photo record, no audit row, no notification. The last select shows PASS/FAIL per step.
begin;
create temp table _r (n serial, step text, ok boolean, detail text) on commit drop;
grant all on _r, _r_n_seq to authenticated;

do $r$
declare
  svc constant uuid := 'b9465a4e-c003-4205-8154-56792c9cfed9';   -- Test Service
  itx constant uuid := '05bf20fe-19f7-4db7-ac05-5b2a5f681fdf';   -- Test IT
  req uuid := gen_random_uuid(); rcp uuid := gen_random_uuid(); res jsonb; ctx jsonb; t jsonb; p text;
  item jsonb := '{"equipment_key":"sniper:058","family":"Sniper","unit_tag":"058","sims":["00123456789012345670"],"battery_count":2,"parts":[{"name":"SD card","quantity":1}],"battery_configuration":"sniper_2x_12v_35ah"}';
  checks jsonb := '{"sniper:058":{"power_ok":true,"delivery_sim_ok":true,"delivery_camera_app_ok":true,"delivery_recording_ok":true,"delivery_batteries_charged_ok":true,"delivery_sd_formatted_ok":true,"delivery_monitoring_ok":true,"delivery_ticket_count_ok":true,"delivery_customer_email_app_ok":true,"functions_ok":true,"safe_ok":true}}';
  opt jsonb; pick jsonb; chk jsonb; it jsonb; c jsonb; n_items int; outbox_before int; outbox_after int;
begin
  select count(*) into outbox_before from app_private.techcheck_transfer_outbox;
  execute 'set local role authenticated';

  -- 1. IT: Check a unit OUT for an install
  perform set_config('request.jwt.claims', json_build_object('sub', itx, 'role', 'authenticated')::text, true);
  ctx := public.techcheck_transfer_context_v1();
  insert into _r(step, ok, detail) select 'IT sees Sniper 058 free in the shop', (e->>'reserved')::boolean = false and e->>'tracker_state' = 'shop', e->>'unit_name'
    from jsonb_array_elements(ctx->'equipment') e where e->>'equipment_key' = 'sniper:058';
  p := itx || '/' || req || '/' || encode(sha256(convert_to('it-photo', 'UTF8')), 'hex') || '.jpg';
  insert into storage.objects(bucket_id, name, metadata) values ('techcheck-transfer-evidence', p, '{"size": 52000, "mimetype": "image/jpeg"}');
  res := public.submit_techcheck_transfer_v2(p_request_id => req, p_transfer_id => req, p_kind => 'checkout', p_expected_revision => 0,
    p_service_actor => svc, p_items => jsonb_build_array(item), p_checks => checks,
    p_signature => '{"method":"typed","name":"Test IT","confirmed":true}', p_photos => jsonb_build_array(jsonb_build_object('equipment_key','sniper:058','kind','unit','path',p)),
    p_notes => 'Rehearsal (rolled back)', p_purpose => 'installation');
  insert into _r(step, ok, detail) values ('IT signs and sends the handoff', res->>'transfer_id' = req::text, res::text);

  -- 2. Service: Sign for a unit IT gave me
  perform set_config('request.jwt.claims', json_build_object('sub', svc, 'role', 'authenticated')::text, true);
  ctx := public.techcheck_transfer_context_v1();
  select x into t from jsonb_array_elements(ctx->'transfers') x where x->>'id' = req::text;
  insert into _r(step, ok, detail) values ('Service sees it waiting for them', t->>'state' = 'awaiting_service', (t->>'state') || ', ' || (t->>'purpose'));
  p := svc || '/' || rcp || '/' || encode(sha256(convert_to('svc-photo', 'UTF8')), 'hex') || '.jpg';
  insert into storage.objects(bucket_id, name, metadata) values ('techcheck-transfer-evidence', p, '{"size": 52000, "mimetype": "image/jpeg"}');
  res := public.submit_techcheck_transfer_v2(p_request_id => rcp, p_transfer_id => req, p_kind => 'receipt', p_expected_revision => (t->>'revision')::int,
    p_service_actor => svc, p_items => jsonb_build_array(item), p_checks => checks,
    p_signature => '{"method":"typed","name":"Test Service","confirmed":true}', p_photos => jsonb_build_array(jsonb_build_object('equipment_key','sniper:058','kind','unit','path',p)),
    p_notes => '', p_purpose => 'installation');
  ctx := public.techcheck_transfer_context_v1();
  select x into t from jsonb_array_elements(ctx->'transfers') x where x->>'id' = req::text;
  insert into _r(step, ok, detail) values ('Service checks it and signs: received', t->>'state' = 'accepted', t->>'state');
  reset role;
  select count(*) into outbox_after from app_private.techcheck_transfer_outbox;
  execute 'set local role authenticated';
  insert into _r(step, ok, detail) values ('the signed copies are queued (undone at the end)', outbox_after > outbox_before, (outbox_after - outbox_before) || ' queued');

  -- 3. Service at the site: Set up SNIPER 058 (Watchful setup check), as typed from the handoff card
  opt := public.ws_options_v1('Sniper');
  select m into pick from jsonb_array_elements(opt->'choices'->'closed') m limit 1;   -- Sniper = Avigilon, a closed system
  chk := public.ws_start_v1('SNIPER 058', 'Sniper 058', 'Rehearsal site', 'Sniper', 'new');
  chk := public.ws_save_selection_v1((chk->>'id')::uuid, true, null, null, null, null,
    jsonb_build_array(jsonb_build_object('position', 1, 'role', 'closed_system', 'model_id', pick->>'id', 'name', 'Sniper 058')));
  select count(*) into n_items from jsonb_array_elements(chk->'sections') s, jsonb_array_elements(s->'items') x;
  insert into _r(step, ok, detail) values ('Watchful checklist built for Sniper 058', n_items > 0 and chk->>'status' = 'in_progress', n_items || ' steps, model ' || (pick->>'model'));
  for it in select x from jsonb_array_elements(chk->'sections') s, jsonb_array_elements(s->'items') x loop
    continue when it->>'standardStatus' = 'PLACEHOLDER';
    chk := public.ws_set_item_v1((it->>'id')::uuid, 'done', it->'options'->>0, null, 'rehearsal');
    if it->>'evidence' = 'required' then
      p := svc || '/' || (chk->>'id') || '/' || encode(sha256(convert_to(it->>'id', 'UTF8')), 'hex') || '.jpg';
      insert into storage.objects(bucket_id, name, metadata) values ('techcheck-watchful-setup', p, '{"size": 52000}');
      chk := public.ws_add_photo_v1((it->>'id')::uuid, p);
    end if;
  end loop;
  p := svc || '/' || (chk->>'id') || '/' || encode(sha256(convert_to('tm-on', 'UTF8')), 'hex') || '.jpg';
  insert into storage.objects(bucket_id, name, metadata) values ('techcheck-watchful-setup', p, '{"size": 52000}');
  chk := public.ws_test_mode_v1((chk->>'id')::uuid, true, p);
  for c in select x from jsonb_array_elements(chk->'selection'->'cameras') x loop
    p := svc || '/' || (chk->>'id') || '/' || encode(sha256(convert_to('walk' || (c->>'id'), 'UTF8')), 'hex') || '.jpg';
    insert into storage.objects(bucket_id, name, metadata) values ('techcheck-watchful-setup', p, '{"size": 52000}');
    chk := public.ws_walk_v1((c->>'id')::uuid, true, now(), p);
  end loop;
  p := svc || '/' || (chk->>'id') || '/' || encode(sha256(convert_to('tm-off', 'UTF8')), 'hex') || '.jpg';
  insert into storage.objects(bucket_id, name, metadata) values ('techcheck-watchful-setup', p, '{"size": 52000}');
  chk := public.ws_test_mode_v1((chk->>'id')::uuid, false, p);
  insert into _r(step, ok, detail) values ('every step done and walk-tested', jsonb_array_length(chk->'blockers') = 0, chk->>'blockers');
  chk := public.ws_submit_v1((chk->>'id')::uuid);
  insert into _r(step, ok, detail) values ('Service sends it to the office', chk->>'status' = 'awaiting_office', chk->>'techSignedBy');

  -- 4. Office: Test IT signs off the count
  perform set_config('request.jwt.claims', json_build_object('sub', itx, 'role', 'authenticated')::text, true);
  p := itx || '/' || (chk->>'id') || '/' || encode(sha256(convert_to('count', 'UTF8')), 'hex') || '.jpg';
  insert into storage.objects(bucket_id, name, metadata) values ('techcheck-watchful-setup', p, '{"size": 52000}');
  begin
    perform public.ws_sign_off_v1((chk->>'id')::uuid, 2, 1, p, null);
    insert into _r(step, ok, detail) values ('a wrong count is refused', false, 'was accepted');
  exception when others then insert into _r(step, ok, detail) values ('a wrong count is refused', true, sqlerrm);
  end;
  chk := public.ws_sign_off_v1((chk->>'id')::uuid, 1, 1, p, null);
  insert into _r(step, ok, detail) values ('IT signs off 1 of 1: live', chk->>'status' = 'live', chk->>'officeSignedBy');
  insert into _r(step, ok, detail) select 'Sniper 058 now watched (unknown until a Watchful list)', count(*) = 1 and bool_and(x->>'status' = 'unknown'), count(*) || ' camera'
    from jsonb_array_elements(public.ws_quiet_v1()->'cameras') x where x->>'unitKey' = 'SNIPER 058';
exception when others then
  insert into _r(step, ok, detail) values ('stopped with an error', false, sqlerrm);
end $r$;

reset role;
-- 5. Tomorrow at 7:11 AM the morning message would say so (the real 7 AM state is untouched: this is undone too)
delete from app_private.ws_morning_watch where true;
insert into _r(step, ok, detail) select '7 AM message mentions it', v::text ~ 'cannot be judged', v->0->>'title' || ' | ' || (v->0->>'body')
  from (select public.ws_morning_alerts_v1((((now() at time zone 'America/Chicago')::date + 1) + time '07:11') at time zone 'America/Chicago') v) x;
select n, case when ok then 'PASS' else 'FAIL' end result, step, detail from _r order by n;
rollback;
