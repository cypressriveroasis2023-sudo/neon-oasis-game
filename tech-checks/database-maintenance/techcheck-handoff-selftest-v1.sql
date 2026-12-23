-- Tech Check handoff self-test (James, 3 Dec 2026: "This needs to be working all the time").
-- Runs the IT -> Service -> IT handoff end to end as the Test IT / Test Service accounts on a free shop Spotter,
-- inside a block that is always rolled back, then keeps only the pass/fail result in app_private.techcheck_selftest_log.
-- Nothing else is kept: no handoff, return, truck move, photo record or notification survives a run.
-- NOT SCHEDULED by this file. Run by hand:  select app_private.techcheck_selftest_run_v1();
-- Only postgres can run it (it switches the request role, which a security-definer function may not do).

create table if not exists app_private.techcheck_selftest_log (
  id bigserial primary key,
  ran_at timestamptz not null default now(),
  passed integer not null,
  failed integer not null,
  unit text,
  steps jsonb not null
);
alter table app_private.techcheck_selftest_log enable row level security;
revoke all on app_private.techcheck_selftest_log from public, anon, authenticated;

create or replace function app_private.techcheck_selftest_as_v1(who uuid, q text) returns jsonb
language plpgsql set search_path = public, app_private, pg_temp as $f$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute q into r;
  execute 'reset role';
  return r;
exception when others then
  execute 'reset role';
  raise;
end $f$;

create or replace function app_private.techcheck_selftest_photo_v1(bucket text, who uuid, req uuid) returns text
language plpgsql set search_path = public, app_private, pg_temp as $f$
declare p text := who::text || '/' || req::text || '/' || md5(random()::text) || md5(random()::text) || '.jpg';
begin
  insert into storage.objects(bucket_id, name, metadata) values (bucket, p, '{"mimetype":"image/jpeg","size":1234}');
  return p;
end $f$;

-- One step: run q as who; expect 'ok:<state>' (r->>'state' must equal it), 'ok' (no error), or a refusal text fragment.
create or replace function app_private.techcheck_selftest_step_v1(label text, who uuid, q text, expect text) returns jsonb
language plpgsql set search_path = public, app_private, pg_temp as $f$
declare r jsonb;
begin
  r := app_private.techcheck_selftest_as_v1(who, q);
  if expect = 'ok' then return jsonb_build_object('step', label, 'pass', true, 'got', 'ok'); end if;
  if expect like 'ok:%' then return jsonb_build_object('step', label, 'pass', r->>'state' = substr(expect, 4), 'got', coalesce(r->>'state', left(r::text, 120))); end if;
  return jsonb_build_object('step', label, 'pass', false, 'got', 'ACCEPTED (should have been refused)');
exception when others then
  return jsonb_build_object('step', label, 'pass', expect not like 'ok%' and position(lower(expect) in lower(sqlerrm)) > 0, 'got', left(sqlerrm, 160));
end $f$;

create or replace function app_private.techcheck_selftest_body_v1() returns jsonb
language plpgsql set search_path = public, app_private, pg_temp as $f$
declare
  it uuid; svc uuid; other uuid; ownr uuid;
  k text; fam text := 'Spotter'; tag text;
  chk jsonb; intake jsonb := '{"physical_condition_ok":true,"accessories_ok":true,"batteries_ok":true,"sd_cards_ok":true,"electronics_ok":true,"power_functions_ok":true}';
  item jsonb; out jsonb := '[]'; sig_it text := '{"method":"typed","name":"Test IT","confirmed":true}';
  sig_s text := '{"method":"typed","name":"Test Service","confirmed":true}'; other_name text;
  tid uuid; rid uuid; mv uuid; ph text; q text; dnu jsonb; ctx jsonb;
  co text := 'select public.submit_techcheck_transfer_v2(%L,%L,''checkout'',0,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,%L,''truck_replenishment'')';
  rc text := 'select public.submit_techcheck_transfer_v2(%L,%L,''receipt'',1,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,%L,''truck_replenishment'')';
begin
  select user_id into it from public.profiles where username = 'ittech' and role::text = 'it' and active;
  select user_id into svc from public.profiles where username = 'service' and role::text = 'service' and active;
  select user_id, coalesce(nullif(full_name, ''), username) into other, other_name from public.profiles
   where role::text = 'service' and active and archived_at is null and user_id <> svc order by full_name limit 1;
  select user_id into ownr from public.profiles where role::text = 'owner' and active order by created_at limit 1;
  if it is null or svc is null then
    return jsonb_build_object('unit', null, 'steps', jsonb_build_array(jsonb_build_object('step', 'Test IT and Test Service accounts are there', 'pass', false, 'got', 'missing')));
  end if;

  -- A shop Spotter that IT's Check Out list offers right now.
  ctx := app_private.techcheck_selftest_as_v1(it, 'select public.techcheck_transfer_context_v1()');
  select e->>'equipment_key', e->>'unit_tag' into k, tag from jsonb_array_elements(ctx->'equipment') e
   where e->>'family' = fam and e->>'tracker_state' = 'shop' and not coalesce((e->>'reserved')::boolean, false)
     and coalesce((e->>'supported')::boolean, true) and e->>'hold_reason' is null
     and not exists (select 1 from app_private.truck_unit_places_v1(fam, e->>'unit_tag'))
   order by e->>'unit_tag' limit 1;
  if k is null then
    return jsonb_build_object('unit', null, 'steps', jsonb_build_array(jsonb_build_object('step', 'a free shop Spotter is on the Check Out list', 'pass', false, 'got', 'none free')));
  end if;
  out := out || jsonb_build_object('step', 'Check Out list offers a free shop unit', 'pass', true, 'got', fam || ' ' || tag);

  select jsonb_object_agg(f, true) into chk from app_private.techcheck_transfer_rules ru, jsonb_array_elements_text(ru.bool_fields) f
   where ru.workflow_type = fam and f not in ('delivery_batteries_charged_ok','helios_battery_box_installed_ok','helios_battery_120v_charged_ok');
  item := jsonb_build_array(jsonb_build_object('equipment_key', k, 'family', fam, 'unit_tag', tag, 'sims', '[]'::jsonb, 'battery_count', null, 'parts', '[]'::jsonb));

  -- 1. IT check-out refusals
  tid := gen_random_uuid(); ph := app_private.techcheck_selftest_photo_v1('techcheck-transfer-evidence', it, tid);
  out := out || app_private.techcheck_selftest_step_v1('IT check-out refused for a Service account', svc,
    format(co, tid, tid, svc, item, jsonb_build_object(k, chk), sig_s, jsonb_build_array(jsonb_build_object('equipment_key', k, 'kind', 'unit', 'path', ph)), 'self-test'), 'not allowed for your role');
  out := out || app_private.techcheck_selftest_step_v1('IT check-out refused with a blank check', it,
    format(co, tid, tid, svc, item, jsonb_build_object(k, chk - (select min(x) from jsonb_object_keys(chk) x)), sig_it, jsonb_build_array(jsonb_build_object('equipment_key', k, 'kind', 'unit', 'path', ph)), 'self-test'), 'Pass every required IT equipment check');
  out := out || app_private.techcheck_selftest_step_v1('IT check-out refused with no photo', it,
    format(co, tid, tid, svc, item, jsonb_build_object(k, chk), sig_it, '[]', 'self-test'), 'Photograph each equipment item');
  out := out || app_private.techcheck_selftest_step_v1('IT check-out refused with a "needs" note', it,
    format(co, tid, tid, svc, item, jsonb_build_object(k, chk), sig_it, jsonb_build_array(jsonb_build_object('equipment_key', k, 'kind', 'unit', 'path', ph)), 'needs a new SIM'), 'still needed');
  out := out || app_private.techcheck_selftest_step_v1('IT check-out refused under another name', it,
    format(co, tid, tid, svc, item, jsonb_build_object(k, chk), '{"method":"typed","name":"Someone Else","confirmed":true}', jsonb_build_array(jsonb_build_object('equipment_key', k, 'kind', 'unit', 'path', ph)), 'self-test'), 'own technician account name');
  select jsonb_build_array(jsonb_build_object('equipment_key', em.equipment_key, 'family', em.canonical_family, 'unit_tag', em.unit_tag, 'sims', '[]'::jsonb, 'battery_count', null, 'parts', '[]'::jsonb))
    into dnu from public.equipment_master em join app_private.techcheck_equipment_mhelp m on m.equipment_key = em.equipment_key
   where em.tracker_state = 'shop' and em.canonical_family = fam and app_private.techcheck_transfer_custody_hold_v1(em.equipment_key) ilike '%DO NOT USE%' limit 1;
  if dnu is not null then
    out := out || app_private.techcheck_selftest_step_v1('IT check-out refused for a DO NOT USE unit', it,
      format(co, tid, tid, svc, dnu, '{}', sig_it, '[]', 'self-test'), 'DO NOT USE');
  end if;

  -- Installation handoff needs its install checks (while the unit is still free)
  rid := gen_random_uuid(); ph := app_private.techcheck_selftest_photo_v1('techcheck-transfer-evidence', it, rid);
  out := out || app_private.techcheck_selftest_step_v1('install handoff refused without install checks', it,
    format('select public.submit_techcheck_transfer_v2(%L,%L,''checkout'',0,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,''self-test'',''installation'')',
      rid, rid, svc, jsonb_build_array(jsonb_build_object('equipment_key', k, 'family', fam, 'unit_tag', tag, 'sims', '[]'::jsonb, 'battery_count', 0, 'battery_configuration', 'none', 'parts', '[]'::jsonb)),
      jsonb_build_object(k, chk), sig_it, jsonb_build_array(jsonb_build_object('equipment_key', k, 'kind', 'unit', 'path', ph))), 'installation readiness');

  ph := app_private.techcheck_selftest_photo_v1('techcheck-transfer-evidence', it, tid);

  -- 2. IT hands it to Test Service
  q := format(co, tid, tid, svc, item, jsonb_build_object(k, chk), sig_it, jsonb_build_array(jsonb_build_object('equipment_key', k, 'kind', 'unit', 'path', ph)), 'self-test');
  out := out || app_private.techcheck_selftest_step_v1('IT hands the unit to Test Service', it, q, 'ok:awaiting_service');
  out := out || app_private.techcheck_selftest_step_v1('same unit cannot be handed out twice', it, replace(q, tid::text, gen_random_uuid()::text), 'unresolved handoff');
  out := out || app_private.techcheck_selftest_step_v1('truck refuses it before Service signs', svc, format('select public.truck_put_from_it_v1(%L,%L)', fam, tag), 'NEXT STEP');

  -- 3. Service receipt
  out := out || app_private.techcheck_selftest_step_v1('IT cannot sign Service''s receipt', it,
    format(rc, gen_random_uuid(), tid, svc, item, jsonb_build_object(k, chk), sig_it, '[]', ''), 'not allowed for your role');
  out := out || app_private.techcheck_selftest_step_v1('receipt refused with blank checks', svc,
    format(rc, gen_random_uuid(), tid, svc, item, '{}', sig_s, '[]', ''), 'Answer every check');
  out := out || app_private.techcheck_selftest_step_v1('receipt refused: Problem with no note', svc,
    format(rc, gen_random_uuid(), tid, svc, item, jsonb_build_object(k, chk || '{"power_ok":false}'), sig_s, '[]', ''), 'Write in Notes');
  q := format(rc, gen_random_uuid(), tid, svc, item, jsonb_build_object(k, chk), sig_s, '[]', '');
  out := out || app_private.techcheck_selftest_step_v1('Test Service checks and signs', svc, q, 'ok:accepted');
  out := out || jsonb_build_object('step', 'tapping Sign twice does not double it', 'pass',
    coalesce((app_private.techcheck_selftest_as_v1(svc, q)->>'replayed')::boolean, false), 'got', 'replayed');
  out := out || app_private.techcheck_selftest_step_v1('Put on my truck', svc, format('select public.truck_put_from_it_v1(%L,%L)', fam, tag), 'ok');
  out := out || jsonb_build_object('step', 'unit is on Test Service''s truck', 'pass',
    exists (select 1 from app_private.truck_unit_places_v1(fam, tag) w where w.service_tech_id = svc), 'got', '');
  if ownr is not null then
    ctx := app_private.techcheck_selftest_as_v1(ownr, 'select to_jsonb(public.techcheck_handoff_gaps_v1(now()-interval ''7 days''))');
    out := out || jsonb_build_object('step', 'Manager handoff check stays clear', 'pass',
      coalesce(jsonb_array_length(ctx->'on_truck_without_handoff'), 0) = 0, 'got', coalesce(ctx->'on_truck_without_handoff', '[]'::jsonb)::text);
  end if;

  -- 4. Service brings it back; IT checks it in
  rid := gen_random_uuid();
  out := out || app_private.techcheck_selftest_step_v1('return refused with no photo', svc,
    format('select public.submit_techcheck_ticketfree_return_v1(%L,%L,null,''self-test'',''{}''::text[])', rid, k), 'photo');
  ph := app_private.techcheck_selftest_photo_v1('techcheck-ticketfree-evidence', svc, rid);
  out := out || app_private.techcheck_selftest_step_v1('Service brings it back to IT', svc,
    format('select public.submit_techcheck_ticketfree_return_v1(%L,%L,null,''self-test'',%L::text[])', rid, k, array[ph]), 'ok:waiting_it');
  out := out || app_private.techcheck_selftest_step_v1('brought-back unit cannot go straight back on the truck', svc,
    format('select public.truck_put_from_it_v1(%L,%L)', fam, tag), 'NEXT STEP');
  out := out || app_private.techcheck_selftest_step_v1('IT check-in refused: failed check marked Ready', it,
    format('select public.receive_techcheck_ticketfree_return_v1(%L,%L,1,true,''ready'',%L::jsonb,'''',%L::text[])', gen_random_uuid(), rid, intake || '{"batteries_ok":false}', array[ph]), 'must pass');
  out := out || app_private.techcheck_selftest_step_v1('IT check-in refused with no photo', it,
    format('select public.receive_techcheck_ticketfree_return_v1(%L,%L,1,true,''ready'',%L::jsonb,'''',''{}''::text[])', gen_random_uuid(), rid, intake), 'photo');
  mv := gen_random_uuid(); ph := app_private.techcheck_selftest_photo_v1('techcheck-ticketfree-evidence', it, mv);
  out := out || app_private.techcheck_selftest_step_v1('IT checks it in as Ready', it,
    format('select public.receive_techcheck_ticketfree_return_v1(%L,%L,1,true,''ready'',%L::jsonb,'''',%L::text[])', mv, rid, intake, array[ph]), 'ok:checked_in');
  ctx := app_private.techcheck_selftest_as_v1(it, 'select public.techcheck_transfer_context_v1()');
  out := out || jsonb_build_object('step', 'unit is back on the Check Out list', 'pass',
    coalesce((select not (e->>'reserved')::boolean from jsonb_array_elements(ctx->'equipment') e where e->>'equipment_key' = k), false), 'got', '');
  -- In real use the return comes minutes after the handoff; in one transaction every time is the same, so move them back.
  update app_private.techcheck_transfers set updated_at = now() - interval '2 hours' where id = tid;
  update app_private.techcheck_ticketfree_returns_v1 set submitted_at = now() - interval '1 hour' where id = rid;

  -- 5. Problem receipt, IT cancel
  tid := gen_random_uuid(); ph := app_private.techcheck_selftest_photo_v1('techcheck-transfer-evidence', it, tid);
  out := out || app_private.techcheck_selftest_step_v1('same unit handed out again after check-in', it,
    format(co, tid, tid, svc, item, jsonb_build_object(k, chk), sig_it, jsonb_build_array(jsonb_build_object('equipment_key', k, 'kind', 'unit', 'path', ph)), 'self-test'), 'ok:awaiting_service');
  rid := gen_random_uuid(); ph := app_private.techcheck_selftest_photo_v1('techcheck-transfer-evidence', svc, rid);
  out := out || app_private.techcheck_selftest_step_v1('Service marks a Problem with a note', svc,
    format(rc, rid, tid, svc, item, jsonb_build_object(k, chk || '{"power_ok":false}'), sig_s, jsonb_build_array(jsonb_build_object('equipment_key', k, 'kind', 'unit', 'path', ph)), 'Power light does not come on'), 'ok:discrepancy');
  out := out || app_private.techcheck_selftest_step_v1('truck refuses a unit with a Problem', svc, format('select public.truck_put_from_it_v1(%L,%L)', fam, tag), 'NEXT STEP');
  q := 'select public.submit_techcheck_transfer_v2(%L,%L,''cancel'',2,%L,''[]''::jsonb,''{}''::jsonb,%L::jsonb,''[]''::jsonb,%L,''truck_replenishment'')';
  out := out || app_private.techcheck_selftest_step_v1('IT cancel refused with no reason', it, format(q, gen_random_uuid(), tid, svc, sig_it, ''), 'with a reason');
  out := out || app_private.techcheck_selftest_step_v1('IT cancels with a reason', it, format(q, gen_random_uuid(), tid, svc, sig_it, 'self-test: keeping it in the shop'), 'ok:cancelled');
  out := out || jsonb_build_object('step', 'cancelled unit is free again', 'pass', not exists (select 1 from app_private.techcheck_transfer_reservations where equipment_key = k), 'got', '');
  update app_private.techcheck_transfers set updated_at = now() - interval '90 minutes' where id = tid;

  -- 6. IT "Check in this handoff" frees the unit and takes it off the truck
  tid := gen_random_uuid(); ph := app_private.techcheck_selftest_photo_v1('techcheck-transfer-evidence', it, tid);
  perform app_private.techcheck_selftest_as_v1(it, format(co, tid, tid, svc, item, jsonb_build_object(k, chk), sig_it, jsonb_build_array(jsonb_build_object('equipment_key', k, 'kind', 'unit', 'path', ph)), 'self-test'));
  perform app_private.techcheck_selftest_as_v1(svc, format(rc, gen_random_uuid(), tid, svc, item, jsonb_build_object(k, chk), sig_s, '[]', ''));
  rid := gen_random_uuid(); ph := app_private.techcheck_selftest_photo_v1('techcheck-transfer-evidence', it, rid);
  out := out || app_private.techcheck_selftest_step_v1('IT "Check in this handoff" passes', it,
    format('select public.submit_techcheck_transfer_v2(%L,%L,''return'',2,%L,%L::jsonb,%L::jsonb,%L::jsonb,%L::jsonb,'''',''truck_replenishment'')',
      rid, tid, svc, item, jsonb_build_object(k, intake - 'batteries_ok'), sig_it, jsonb_build_array(jsonb_build_object('equipment_key', k, 'kind', 'unit', 'path', ph))), 'ok:returned_review');
  out := out || jsonb_build_object('step', 'passed check-in frees the unit', 'pass', not exists (select 1 from app_private.techcheck_transfer_reservations where equipment_key = k), 'got', '');
  out := out || jsonb_build_object('step', 'checked-in unit is off Test Service''s truck', 'pass',
    not exists (select 1 from app_private.truck_unit_places_v1(fam, tag)), 'got', '');
  out := out || jsonb_build_object('step', 'checked-in unit is back in Shop stock', 'pass',
    app_private.techcheck_transfer_custody_hold_v1(k) is null, 'got', coalesce(app_private.techcheck_transfer_custody_hold_v1(k), ''));
  update app_private.techcheck_transfers set updated_at = now() - interval '80 minutes' where id = tid;

  -- 7. Tech to tech (another Service tech receives it; rolled back, nothing reaches them)
  tid := gen_random_uuid(); ph := app_private.techcheck_selftest_photo_v1('techcheck-transfer-evidence', it, tid);
  out := out || app_private.techcheck_selftest_step_v1('same unit handed out again after "Check in this handoff"', it,
    format(co, tid, tid, svc, item, jsonb_build_object(k, chk), sig_it, jsonb_build_array(jsonb_build_object('equipment_key', k, 'kind', 'unit', 'path', ph)), 'self-test'), 'ok:awaiting_service');
  perform app_private.techcheck_selftest_as_v1(svc, format(rc, gen_random_uuid(), tid, svc, item, jsonb_build_object(k, chk), sig_s, '[]', ''));
  out := out || app_private.techcheck_selftest_step_v1('new handoff goes back on the truck', svc, format('select public.truck_put_from_it_v1(%L,%L)', fam, tag), 'ok');
  if other is not null then
    mv := gen_random_uuid();
    out := out || app_private.techcheck_selftest_step_v1('give refused with no photo', svc,
      format('select public.truck_give_v1(%L,%L,%L,%L,''{}''::text[],'''')', mv, other, fam, tag), 'photo');
    ph := app_private.techcheck_selftest_photo_v1('techcheck-truck-moves', svc, mv);
    out := out || app_private.techcheck_selftest_step_v1('Test Service gives it to another tech', svc,
      format('select public.truck_give_v1(%L,%L,%L,%L,%L::text[],''self-test'')', mv, other, fam, tag, array[ph]), 'ok');
    ph := app_private.techcheck_selftest_photo_v1('techcheck-truck-moves', other, mv);
    out := out || app_private.techcheck_selftest_step_v1('take refused with blank checks', other,
      format('select public.truck_take_v1(%L,true,''{}''::jsonb,%L::text[],%L::jsonb,'''')', mv, array[ph], jsonb_build_object('method', 'typed', 'name', other_name)), 'Answer every check');
    out := out || app_private.techcheck_selftest_step_v1('take refused under another name', other,
      format('select public.truck_take_v1(%L,true,''{"number_matches":"pass","no_damage":"pass","all_parts":"pass"}''::jsonb,%L::text[],''{"method":"typed","name":"Someone Else"}''::jsonb,'''')', mv, array[ph]), 'full name');
    out := out || app_private.techcheck_selftest_step_v1('other tech checks and signs', other,
      format('select public.truck_take_v1(%L,true,''{"number_matches":"pass","no_damage":"pass","all_parts":"pass"}''::jsonb,%L::text[],%L::jsonb,'''')', mv, array[ph], jsonb_build_object('method', 'typed', 'name', other_name)), 'ok');
    out := out || jsonb_build_object('step', 'unit moved to the other truck', 'pass',
      exists (select 1 from app_private.truck_unit_places_v1(fam, tag) w where w.service_tech_id = other)
      and not exists (select 1 from app_private.truck_unit_places_v1(fam, tag) w where w.service_tech_id = svc), 'got', '');
    rid := gen_random_uuid(); ph := app_private.techcheck_selftest_photo_v1('techcheck-ticketfree-evidence', other, rid);
    out := out || app_private.techcheck_selftest_step_v1('other tech can bring it back to IT', other,
      format('select public.submit_techcheck_ticketfree_return_v1(%L,%L,null,''self-test'',%L::text[])', rid, k, array[ph]), 'ok:waiting_it');
  end if;

  return jsonb_build_object('unit', fam || ' ' || tag, 'steps', out);
end $f$;

create or replace function app_private.techcheck_selftest_run_v1() returns jsonb
language plpgsql set search_path = public, app_private, pg_temp as $f$
declare res jsonb; d text; p integer; f integer;
begin
  begin
    res := app_private.techcheck_selftest_body_v1();
    raise exception 'TECHCHECK_SELFTEST_ROLLBACK' using detail = res::text;
  exception when others then
    get stacked diagnostics d = pg_exception_detail;
    if sqlerrm = 'TECHCHECK_SELFTEST_ROLLBACK' then res := d::jsonb;
    else res := jsonb_build_object('unit', null, 'steps', jsonb_build_array(jsonb_build_object('step', 'the test itself ran', 'pass', false, 'got', left(sqlerrm, 200))));
    end if;
  end;
  select count(*) filter (where (s->>'pass')::boolean), count(*) filter (where (s->>'pass')::boolean is not true)
    into p, f from jsonb_array_elements(res->'steps') s;
  insert into app_private.techcheck_selftest_log(passed, failed, unit, steps) values (p, f, res->>'unit', res->'steps');
  return jsonb_build_object('passed', p, 'failed', f) || res;
end $f$;

revoke all on function app_private.techcheck_selftest_as_v1(uuid, text), app_private.techcheck_selftest_photo_v1(text, uuid, uuid),
  app_private.techcheck_selftest_step_v1(text, uuid, text, text), app_private.techcheck_selftest_body_v1(),
  app_private.techcheck_selftest_run_v1() from public, anon, authenticated, service_role;

-- Rollback:
-- drop function app_private.techcheck_selftest_run_v1(), app_private.techcheck_selftest_body_v1(),
--   app_private.techcheck_selftest_step_v1(text,uuid,text,text), app_private.techcheck_selftest_photo_v1(text,uuid,uuid),
--   app_private.techcheck_selftest_as_v1(uuid,text);
-- drop table app_private.techcheck_selftest_log;
