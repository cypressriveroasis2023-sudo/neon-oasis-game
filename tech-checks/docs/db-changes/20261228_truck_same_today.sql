-- One-tap morning truck check (James, 28 Dec 2026: "every day they shouldn't have to take pics of the equipment they keep on
-- the truck daily ... only if they have to swap a unit out"; "all he should have to do is acknowledge that he has the same units").
-- Tech Check goqrnolcvqnirjmzaeyk. Additive, plus one line in truck_count_state_v1 (a signed daily check made after the
-- restart already lists the truck, so that tech is not asked for the one-time count).
-- Rollback: drop function public.truck_same_today_v1(uuid,jsonb,jsonb,jsonb); drop function public.truck_same_state_v1();
--   and create or replace truck_count_state_v1 with 'needed', w.counted_at is null (20261223_techcheck_truck_restart.md).

create or replace function public.truck_same_state_v1() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare p public.profiles%rowtype;
begin
  p := app_private.truck_me_v1();
  return jsonb_build_object(
    'units', (select jsonb_agg(jsonb_build_object('type', k.t, 'tag', coalesce(
        (select btrim(u.unit_tag) from public.service_truck_units u where u.service_tech_id = p.user_id and u.equipment_type = k.t and u.status = 'assigned' and btrim(coalesce(u.unit_tag, '')) <> ''),
        (select x.unit_tag from app_private.truck_extra_units x where x.service_tech_id = p.user_id and x.equipment_type = k.t and x.removed_at is null order by x.id limit 1))) order by k.n)
      from unnest(array['Sniper','Ranger','Spotter','Solar Spotter']) with ordinality k(t, n)),
    'sims', (select jsonb_agg(coalesce((select s.sim_number from public.service_truck_sims s where s.service_tech_id = p.user_id and s.slot_no = n and s.status = 'assigned'), '') order by n) from generate_series(1, 3) n),
    'stock', coalesce((select jsonb_build_object('recon_battery_qty', s.recon_battery_qty, 'agm_12v_110ah_qty', s.agm_12v_110ah_qty, 'litime_12v_100ah_qty', s.litime_12v_100ah_qty, 'battery_12v_35ah_qty', s.battery_12v_35ah_qty)
      from public.service_truck_stock s where s.service_tech_id = p.user_id), '{}'::jsonb),
    'done', exists(select 1 from app_private.service_daily_reports r where r.service_tech_id = p.user_id and r.check_date = timezone('America/Chicago', now())::date));
end $$;

create or replace function public.truck_same_today_v1(p_report uuid, p_units jsonb, p_sims jsonb, p_stock jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare p public.profiles%rowtype; v_name text; v_day date := timezone('America/Chicago', now())::date; v_mc public.morning_checks%rowtype;
  v_now jsonb; u jsonb; v_uc jsonb := '{}'; v_sc jsonb := '{}'; v_sims text[] := '{}'; v_sim text; v_other text; i integer; k text;
  r app_private.service_daily_reports%rowtype; v_ready jsonb; v_req jsonb := jsonb_build_object('same', true, 'units', p_units, 'sims', p_sims, 'stock', p_stock);
begin
  p := app_private.truck_me_v1(); v_name := coalesce(nullif(btrim(p.full_name), ''), p.username);
  if p_report is null then raise exception 'Tap again.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p.user_id::text, 0));
  -- today's check is in already (a second tap, or a reply lost on a weak signal): the same answer, nothing written twice
  select * into r from app_private.service_daily_reports where service_tech_id = p.user_id and check_date = v_day order by submitted_at desc limit 1;
  if found then return jsonb_build_object('id', r.id, 'inventory_ready', true, 'delivery_status', r.delivery_status); end if;
  if jsonb_typeof(p_units) is distinct from 'array' or jsonb_typeof(p_sims) is distinct from 'array' or jsonb_typeof(p_stock) is distinct from 'object' then raise exception 'That did not arrive whole. Tap again.'; end if;
  select * into v_mc from public.morning_checks where service_tech_id = p.user_id and timezone('America/Chicago', submitted_at)::date = v_day order by submitted_at desc limit 1;
  if not found or v_mc.is_test is true or v_mc.taking_trailer is null then raise exception 'Do your truck and trailer inspection first.'; end if;
  v_now := public.truck_same_state_v1();
  if v_now->'units' is distinct from p_units then raise exception 'Your truck list just changed. Look at it again, then tap Yes.'; end if;
  for u in select value from jsonb_array_elements(v_now->'units') loop
    if u->>'tag' is null then raise exception 'There is no % on your truck. NEXT STEP: Ask IT to send you one, then tap Receive a unit.', u->>'type'; end if;
    -- after a swap the new unit may still be listed as an extra: it takes the empty place
    update public.service_truck_units set unit_tag = u->>'tag', status = 'assigned', last_used_ticket_no = null, last_used_at = null, assigned_by = p.user_id, assigned_by_name = v_name, assigned_at = now(), updated_at = now()
     where service_tech_id = p.user_id and equipment_type = u->>'type' and (status <> 'assigned' or btrim(coalesce(unit_tag, '')) = '');
    v_uc := v_uc || jsonb_build_object(u->>'type', jsonb_build_object('unit_tag', u->>'tag', 'confirmed', true));
  end loop;
  for v_sim in select app_private.sim_clean_v1(value) from jsonb_array_elements_text(p_sims) loop
    if v_sim is null or v_sim !~ '^[0-9A-Z]{8,24}$' then raise exception 'Type all three SIM numbers.'; end if;
    if v_sim = any(v_sims) then raise exception 'SIM ending % is there twice.', right(v_sim, 4); end if;
    select coalesce(nullif(o.full_name, ''), o.username) into v_other from public.service_truck_sims x join public.profiles o on o.user_id = x.service_tech_id
     where x.service_tech_id <> p.user_id and app_private.sim_clean_v1(x.sim_number) = v_sim limit 1;
    if found then raise exception 'SIM ending % is on %''s truck. Read the card again.', right(v_sim, 4), v_other; end if;
    v_sims := v_sims || v_sim;
  end loop;
  if cardinality(v_sims) <> 3 then raise exception 'Type all three SIM numbers.'; end if;
  for i in 1..3 loop
    update public.service_truck_sims set sim_number = v_sims[i], status = 'assigned', last_used_ticket_no = null, last_used_at = null, assigned_by = p.user_id, assigned_by_name = v_name, assigned_at = now(), updated_at = now()
     where service_tech_id = p.user_id and slot_no = i and (app_private.sim_clean_v1(sim_number) is distinct from v_sims[i] or status <> 'assigned');
    v_sc := v_sc || jsonb_build_object(i::text, jsonb_build_object('sim_number', v_sims[i], 'confirmed', true));
  end loop;
  foreach k in array array['recon_battery_qty','agm_12v_110ah_qty','litime_12v_100ah_qty','battery_12v_35ah_qty'] loop
    if jsonb_typeof(p_stock->k) is distinct from 'number' or (p_stock->>k) !~ '^[0-9]{1,3}$' then raise exception 'Enter every battery count.'; end if;
  end loop;
  v_ready := public.submit_my_service_truck_inventory_check_v3(v_uc, v_sc, (p_stock->>'recon_battery_qty')::integer, (p_stock->>'agm_12v_110ah_qty')::integer, (p_stock->>'litime_12v_100ah_qty')::integer, (p_stock->>'battery_12v_35ah_qty')::integer);
  if (v_ready->>'inspection_ready')::boolean is distinct from true then raise exception 'Do your truck and trailer inspection first.'; end if;
  if (v_ready->>'departure_ready')::boolean is distinct from true then raise exception 'Your truck is short on batteries. You need 25 Recon, 4 AGM 110Ah, 2 LiTime 100Ah and 4 of the 35Ah. Get them from IT, fix the count, then tap Yes.'; end if;
  insert into app_private.service_daily_reports(id, service_tech_id, check_date, actor_name, request, snapshot, photos)
  values (p_report, p.user_id, v_day, v_name, v_req, jsonb_build_object('inspection_id', v_mc.id, 'inspection_submitted_at', v_mc.submitted_at, 'truck_checks', v_mc.truck_checks,
    'taking_trailer', v_mc.taking_trailer, 'trailer_checks', v_mc.trailer_checks, 'inventory', v_ready, 'signature', jsonb_build_object('method', 'one tap', 'name', v_name, 'signed_by', p.user_id,
    'username', p.username, 'signed_at', now(), 'timezone', 'America/Chicago', 'statement_version', 1, 'statement', 'I checked my truck today. The units, SIM cards and battery counts on this list are on it.')), '[]'::jsonb);
  return jsonb_build_object('id', p_report, 'inventory_ready', true, 'delivery_status', 'queued');
end $$;

revoke all on function public.truck_same_state_v1() from public, anon;
revoke all on function public.truck_same_today_v1(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.truck_same_state_v1() to authenticated;
grant execute on function public.truck_same_today_v1(uuid, jsonb, jsonb, jsonb) to authenticated;

do $$ declare d text := pg_get_functiondef('public.truck_count_state_v1()'::regprocedure); a text := '''needed'', w.counted_at is null,';
begin
  if position('service_daily_reports' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception 'truck_count_state_v1 changed'; end if;
  execute replace(d, a, '''needed'', w.counted_at is null and not exists(select 1 from app_private.service_daily_reports q where q.service_tech_id = p.user_id and q.submitted_at > r.opened_at),');
end $$;
