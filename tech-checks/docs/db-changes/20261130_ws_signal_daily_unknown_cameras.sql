-- Daily Signal Check: cameras on an A or D unit are Unknown, not "not reaching".
-- NOT APPLIED. Needs James's go. Tech Check goqrnolcvqnirjmzaeyk.
-- The assembled source of truth is watchful-setup/sql-v2/50_daily_check.sql
-- (rebuilt into database-maintenance/watchful-signal-check-v2.sql). This file is the
-- live step: it replaces only ws_signal_daily_check, then checks the body fingerprint.
-- The 7 AM cron stays off. Do not re-apply the whole v2 file.
--
-- Readback is the DO block at the end of APPLY, still inside the transaction.
-- It raises unless the body md5 is 850f617d255f32b7bddbc3b473349806 and both camera notes are present.
-- Before apply, md5(prosrc) of the live function must be 5b0fe2eeba562ef24b4f35f188b7ee8f
-- or already 850f617d255f32b7bddbc3b473349806. APPLY raises otherwise and rolls back.
-- 5b0fe2eeba562ef24b4f35f188b7ee8f is the fingerprint the ROLLBACK function restores.
--
-- A manual ws_signal_daily_check is a WRITE, not part of APPLY, and needs its own go.
-- It inserts a row in ws_daily_check_runs and clears signal acknowledgements
-- (the update of ws_signal_acks). The 7 AM cron stays off. Do not run it with APPLY.
--   select app_private.ws_signal_daily_check(now(), '<actor uuid>') as run_id;
-- Then, for that returned id only (not every run ever saved):
--   select count(*) from app_private.ws_daily_check_cameras c
--   join app_private.ws_daily_check_units u on u.run_id = c.run_id and u.unit_key = c.unit_key
--   where c.run_id = '<run_id>'
--     and u.bucket in ('A','D') and c.state in ('not_reaching','never_sent');
--   -- expect 0.
--
-- Rollback: run the ROLLBACK function below (the definition that is live today).
-- It does not drop the camera rows this version keeps.

-- ===== APPLY =====
begin;
do $$
declare live text := (select md5(p.prosrc) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app_private' and p.proname = 'ws_signal_daily_check');
begin
  if live is distinct from '5b0fe2eeba562ef24b4f35f188b7ee8f'
     and live is distinct from '850f617d255f32b7bddbc3b473349806' then
    raise exception 'ws_signal_daily_check live md5 % is not the function live today (5b0fe2eeba562ef24b4f35f188b7ee8f) or this version (850f617d255f32b7bddbc3b473349806)', live;
  end if;
end $$;
create or replace function app_private.ws_signal_daily_check(p_now timestamptz, p_actor uuid)
returns uuid language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare run uuid; prev uuid; u record; c record; n int; sh int; bk text; why text; placement text; place_at timestamptz;
        rt record; ref timestamptz; ref_imp uuid; lr record; walk timestamptz; last_ timestamptz; src text; st text; note_ text; live numeric;
        tot int; silent int; unk int; pend int; failing int; prev_bucket text; prev_state text; site text; soon boolean;
        ih timestamptz; wf timestamptz; mh timestamptz; sh_g int := app_private.ws_setting_for(null, null, 'stale_read_hours');
begin
  select id into prev from app_private.ws_daily_check_runs where run_at < p_now order by run_at desc limit 1;
  select max(read_at) into ih from app_private.ws_signal_imports where kind = 'inhand' and read_at <= p_now;
  select max(read_at) into mh from app_private.ws_signal_imports where kind = 'placement' and read_at <= p_now;
  select max(read_at) into wf from app_private.ws_event_imports where read_at <= p_now;
  insert into app_private.ws_daily_check_runs(run_at, started_by, inhand_read_at, watchful_read_at, mhelp_read_at, status)
  values (p_now, p_actor, ih, wf, mh,
    case when ih is null and wf is null and mh is null then 'failed'
         when ih >= p_now - make_interval(hours => sh_g) and wf >= p_now - make_interval(hours => sh_g) and mh >= p_now - make_interval(hours => sh_g) then 'ok'
         else 'partial' end)
  returning id into run;

  for u in
    select k.unit_key,
           coalesce(us.unit_label, (select max(unit_label) from app_private.ws_unit_cameras x where x.unit_key = k.unit_key), k.unit_key) as unit_name,
           coalesce(us.site_name, (select max(site_name) from app_private.ws_unit_cameras x where x.unit_key = k.unit_key and not x.retired)) as site
    from (select unit_key from app_private.ws_unit_placement union select unit_key from app_private.ws_unit_cameras where not retired
          union select unit_key from app_private.ws_router_unit_map) k
    left join app_private.ws_unit_setup us on us.unit_key = k.unit_key
  loop
    site := u.site;
    n := app_private.ws_setting_for(u.unit_key, site, 'quiet_days');
    sh := app_private.ws_setting_for(u.unit_key, site, 'stale_read_hours');
    select p.placement, coalesce(greatest(p.read_at, p.set_at), p.set_at) into placement, place_at from app_private.ws_unit_placement p where p.unit_key = u.unit_key;
    placement := coalesce(placement, 'unknown');
    bk := null; why := null;
    -- 1. Excluded
    if placement in ('shop','test','burn_in','archived') then
      bk := 'X'; why := 'In the ' || replace(placement, '_', '-') || ': never an outage';
    -- 2. Unknown, unit-level data
    elsif placement = 'unknown' then bk := 'D'; why := 'Placement unknown: no mHelp placement for this unit';
    elsif place_at < p_now - make_interval(hours => sh) then bk := 'D'; why := 'The mHelp placement read is older than ' || sh || ' hours';
    end if;
    -- the unit's router: by the router map, or by the unit name InHand carried
    select r.connection_state, r.read_at into rt from app_private.ws_inhand_rows r
     where r.read_at <= p_now and (r.unit_key = u.unit_key or r.router_name in (select router_name from app_private.ws_router_unit_map where unit_key = u.unit_key))
     order by r.read_at desc, r.id desc limit 1;
    if bk is null then
      if not exists (select 1 from app_private.ws_router_unit_map where unit_key = u.unit_key)
         and not exists (select 1 from app_private.ws_inhand_rows r where r.unit_key = u.unit_key) then
        bk := 'D'; why := 'No InHand router linked to this unit';
      elsif rt.read_at is null then bk := 'D'; why := 'No InHand reading for this unit''s router';
      elsif rt.read_at < p_now - make_interval(hours => sh) then bk := 'D'; why := 'The InHand reading is older than ' || sh || ' hours';
      elsif rt.connection_state = 'unknown' then bk := 'D'; why := 'InHand gave no connection state';
      -- 3. Router not reporting in InHand
      elsif rt.connection_state = 'not_connected' then bk := 'A'; why := 'Router not reporting in InHand at the last reading';
      end if;
    end if;

    -- cameras: quiet days are measured from the site's latest Watchful read, not from now
    -- the latest Watchful export that covered this site: a camera with no row in it is "missing from the export"
    select e.read_at, e.import_id into ref, ref_imp from app_private.ws_camera_last_events e
     where e.read_at <= p_now and (lower(e.raw_site) = lower(coalesce(site, '#none#'))
       or e.unit_camera_id in (select x.id from app_private.ws_unit_cameras x left join app_private.ws_unit_setup y on y.unit_key = x.unit_key
                               where lower(coalesce(y.site_name, x.site_name, x.unit_key)) = lower(coalesce(site, u.unit_key))))
     order by e.read_at desc, e.id desc limit 1;
    live := app_private.ws_unit_live_days(u.unit_key, p_now);
    tot := 0; silent := 0; unk := 0; pend := 0; failing := 0;
    for c in select * from app_private.ws_unit_cameras where unit_key = u.unit_key and not retired and not is_speaker and monitored order by position loop
      tot := tot + 1;
      select e.last_event_at, e.read_at, e.health_probe into lr from app_private.ws_camera_last_events e
       where e.unit_camera_id = c.id and e.read_at <= p_now order by e.read_at desc, e.id desc limit 1;
      walk := app_private.ws_walk_alert_time(c.id, p_now);
      last_ := greatest(lr.last_event_at, walk);
      src := case when last_ is null then null when walk is not null and (lr.last_event_at is null or walk > lr.last_event_at) then 'walk_test' else 'watchful' end;
      note_ := null; soon := false;
      if bk = 'X' then st := 'excluded';
      -- A unit already unknown (no router report, or the unit's own data is missing or stale) does not
      -- judge its cameras. A quiet camera here is not "not reaching Watchful".
      elsif bk in ('A', 'D') then
        st := 'unknown';
        note_ := case when bk = 'A' then 'Router not reporting in InHand: camera not judged'
                      else 'Unit data missing or stale: camera not judged' end;
      elsif ref is null then st := 'unknown'; note_ := 'No Watchful reading for this site yet';
      elsif ref < p_now - make_interval(hours => sh) then st := 'unknown'; note_ := 'The last Watchful reading for this site is older than ' || sh || ' hours';
      elsif lr.read_at is null then st := 'unknown'; note_ := 'Not in the Watchful export, or its name is not matched yet';
      elsif not exists (select 1 from app_private.ws_camera_last_events e where e.import_id = ref_imp and e.unit_camera_id = c.id) then
        st := 'unknown'; note_ := 'Missing from the latest Watchful export';
      elsif last_ is null and live > n then st := 'never_sent'; note_ := 'No event on record';
      elsif last_ is null then st := 'pending'; note_ := 'Pending first event (live ' || floor(live) || ' of ' || n || ' days)';
      elsif ref - last_ > make_interval(days => n) then st := 'not_reaching';
      else st := 'ok'; soon := last_ + make_interval(days => n) <= ref + interval '24 hours';
      end if;
      if st in ('not_reaching','never_sent') then silent := silent + 1; end if;
      if st = 'unknown' then unk := unk + 1; end if;
      if st = 'pending' then pend := pend + 1; end if;
      if st <> 'excluded' and coalesce(lr.health_probe, 'unknown') = 'failing' then failing := failing + 1; end if;
      select x.state into prev_state from app_private.ws_daily_check_cameras x where x.run_id = prev and x.unit_camera_id = c.id;
      insert into app_private.ws_daily_check_cameras(run_id, unit_camera_id, unit_key, camera_name, last_event_at, last_event_source, days_quiet,
             health_probe, state, state_note, going_quiet_soon, changed_since_prev)
      values (run, c.id, u.unit_key, c.camera_name, last_, src,
              case when last_ is not null and ref is not null then round(extract(epoch from ref - last_) / 86400.0, 1) end,
              coalesce(lr.health_probe, 'unknown'), st, note_, soon,
              -- camera-level 'same' isn't a real diff: an A or D camera was not judged
              case when bk in ('A', 'D') then 'same'
                   when st in ('not_reaching','never_sent','unknown') and prev_state is distinct from st then 'new'
                   when st in ('ok','pending','excluded') and prev_state in ('not_reaching','never_sent','unknown') then 'cleared' else 'same' end);
    end loop;
    if bk is null then
      -- 4. B / 5. D (camera-level) / 6. C / 7. E
      if silent > 0 then bk := 'B'; why := silent || ' camera' || case when silent = 1 then '' else 's' end || ' not reaching Watchful';
      elsif tot = 0 then bk := 'D'; why := 'No monitored cameras on file for this unit';
      elsif unk > 0 then bk := 'D'; why := unk || ' camera' || case when unk = 1 then '' else 's' end || ' unknown: no fresh Watchful reading, missing from the export, or not matched';
      elsif failing > 0 then bk := 'C'; why := 'Events arrive, but Watchful''s health probe cannot check ' || failing || ' camera' || case when failing = 1 then '' else 's' end;
      else bk := 'E'; why := case when pend > 0 then 'OK; ' || pend || ' camera' || case when pend = 1 then '' else 's' end || ' pending first event' else 'OK' end;
      end if;
    end if;
    select x.bucket into prev_bucket from app_private.ws_daily_check_units x where x.run_id = prev and x.unit_key = u.unit_key;
    insert into app_private.ws_daily_check_units(run_id, unit_key, unit_name, site_name, placement, bucket, reason, router_state, router_read_at,
           cameras_total, cameras_silent, cameras_unknown, cameras_pending, changed_since_prev)
    values (run, u.unit_key, u.unit_name, site, placement, bk, why, rt.connection_state, rt.read_at, tot, silent, unk, pend,
            case when bk in ('A','B','C','D') and prev_bucket is distinct from bk then 'new'
                 when bk in ('E','X') and prev_bucket in ('A','B','C','D') then 'cleared' else 'same' end);
    rt := null;
  end loop;

  -- an acknowledgement clears with its item; it never hides one
  update app_private.ws_signal_acks a set cleared_at = p_now, cleared_run = run
   where a.cleared_at is null and (
     (a.unit_camera_id is null and exists (select 1 from app_private.ws_daily_check_units x where x.run_id = run and x.unit_key = a.unit_key and x.bucket in ('E','X')))
     or (a.unit_camera_id is not null and exists (select 1 from app_private.ws_daily_check_cameras x where x.run_id = run and x.unit_camera_id = a.unit_camera_id and x.state in ('ok','excluded','pending'))));

  update app_private.ws_daily_check_runs set summary = (
    select jsonb_build_object(
      'E', count(*) filter (where bucket = 'E'), 'A', count(*) filter (where bucket = 'A'), 'B', count(*) filter (where bucket = 'B'),
      'C', count(*) filter (where bucket = 'C'), 'D', count(*) filter (where bucket = 'D'), 'X', count(*) filter (where bucket = 'X'),
      'cameras', (select jsonb_build_object('ok', count(*) filter (where state = 'ok'), 'pending', count(*) filter (where state = 'pending'),
                    'notReaching', count(*) filter (where state in ('not_reaching','never_sent')), 'unknown', count(*) filter (where state = 'unknown'),
                    'excluded', count(*) filter (where state = 'excluded'))
                  from app_private.ws_daily_check_cameras where run_id = run))
    from app_private.ws_daily_check_units where run_id = run)
  where id = run;
  return run;
end $$;

-- The body above is the reviewed one. Applying this file checks that, and fails if a later edit
-- changed the function without changing this fingerprint.
do $$
declare src text := (select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app_private' and p.proname = 'ws_signal_daily_check');
begin
  if src is null or src not like '%Router not reporting in InHand: camera not judged%'
     or src not like '%Unit data missing or stale: camera not judged%' then
    raise exception 'ws_signal_daily_check is missing the A/D unknown-camera branch';
  end if;
  if md5(src) is distinct from '850f617d255f32b7bddbc3b473349806' then
    raise exception 'ws_signal_daily_check md5 % is not the reviewed body', md5(src);
  end if;
end $$;
commit;

-- ===== ROLLBACK (previous definition; do not run with APPLY) =====
-- create or replace function app_private.ws_signal_daily_check(p_now timestamptz, p_actor uuid)
-- returns uuid language plpgsql security definer set search_path = app_private, public, pg_temp as $$
-- declare run uuid; prev uuid; u record; c record; n int; sh int; bk text; why text; placement text; place_at timestamptz;
--         rt record; ref timestamptz; ref_imp uuid; lr record; walk timestamptz; last_ timestamptz; src text; st text; note_ text; live numeric;
--         tot int; silent int; unk int; pend int; failing int; prev_bucket text; prev_state text; site text; soon boolean;
--         ih timestamptz; wf timestamptz; mh timestamptz; sh_g int := app_private.ws_setting_for(null, null, 'stale_read_hours');
-- begin
--   select id into prev from app_private.ws_daily_check_runs where run_at < p_now order by run_at desc limit 1;
--   select max(read_at) into ih from app_private.ws_signal_imports where kind = 'inhand' and read_at <= p_now;
--   select max(read_at) into mh from app_private.ws_signal_imports where kind = 'placement' and read_at <= p_now;
--   select max(read_at) into wf from app_private.ws_event_imports where read_at <= p_now;
--   insert into app_private.ws_daily_check_runs(run_at, started_by, inhand_read_at, watchful_read_at, mhelp_read_at, status)
--   values (p_now, p_actor, ih, wf, mh,
--     case when ih is null and wf is null and mh is null then 'failed'
--          when ih >= p_now - make_interval(hours => sh_g) and wf >= p_now - make_interval(hours => sh_g) and mh >= p_now - make_interval(hours => sh_g) then 'ok'
--          else 'partial' end)
--   returning id into run;
--
--   for u in
--     select k.unit_key,
--            coalesce(us.unit_label, (select max(unit_label) from app_private.ws_unit_cameras x where x.unit_key = k.unit_key), k.unit_key) as unit_name,
--            coalesce(us.site_name, (select max(site_name) from app_private.ws_unit_cameras x where x.unit_key = k.unit_key and not x.retired)) as site
--     from (select unit_key from app_private.ws_unit_placement union select unit_key from app_private.ws_unit_cameras where not retired
--           union select unit_key from app_private.ws_router_unit_map) k
--     left join app_private.ws_unit_setup us on us.unit_key = k.unit_key
--   loop
--     site := u.site;
--     n := app_private.ws_setting_for(u.unit_key, site, 'quiet_days');
--     sh := app_private.ws_setting_for(u.unit_key, site, 'stale_read_hours');
--     select p.placement, coalesce(greatest(p.read_at, p.set_at), p.set_at) into placement, place_at from app_private.ws_unit_placement p where p.unit_key = u.unit_key;
--     placement := coalesce(placement, 'unknown');
--     bk := null; why := null;
--     -- 1. Excluded
--     if placement in ('shop','test','burn_in','archived') then
--       bk := 'X'; why := 'In the ' || replace(placement, '_', '-') || ': never an outage';
--     -- 2. Unknown, unit-level data
--     elsif placement = 'unknown' then bk := 'D'; why := 'Placement unknown: no mHelp placement for this unit';
--     elsif place_at < p_now - make_interval(hours => sh) then bk := 'D'; why := 'The mHelp placement read is older than ' || sh || ' hours';
--     end if;
--     -- the unit's router: by the router map, or by the unit name InHand carried
--     select r.connection_state, r.read_at into rt from app_private.ws_inhand_rows r
--      where r.read_at <= p_now and (r.unit_key = u.unit_key or r.router_name in (select router_name from app_private.ws_router_unit_map where unit_key = u.unit_key))
--      order by r.read_at desc, r.id desc limit 1;
--     if bk is null then
--       if not exists (select 1 from app_private.ws_router_unit_map where unit_key = u.unit_key)
--          and not exists (select 1 from app_private.ws_inhand_rows r where r.unit_key = u.unit_key) then
--         bk := 'D'; why := 'No InHand router linked to this unit';
--       elsif rt.read_at is null then bk := 'D'; why := 'No InHand reading for this unit''s router';
--       elsif rt.read_at < p_now - make_interval(hours => sh) then bk := 'D'; why := 'The InHand reading is older than ' || sh || ' hours';
--       elsif rt.connection_state = 'unknown' then bk := 'D'; why := 'InHand gave no connection state';
--       -- 3. Router not reporting in InHand
--       elsif rt.connection_state = 'not_connected' then bk := 'A'; why := 'Router not reporting in InHand at the last reading';
--       end if;
--     end if;
--
--     -- cameras: quiet days are measured from the site's latest Watchful read, not from now
--     -- the latest Watchful export that covered this site: a camera with no row in it is "missing from the export"
--     select e.read_at, e.import_id into ref, ref_imp from app_private.ws_camera_last_events e
--      where e.read_at <= p_now and (lower(e.raw_site) = lower(coalesce(site, '#none#'))
--        or e.unit_camera_id in (select x.id from app_private.ws_unit_cameras x left join app_private.ws_unit_setup y on y.unit_key = x.unit_key
--                                where lower(coalesce(y.site_name, x.site_name, x.unit_key)) = lower(coalesce(site, u.unit_key))))
--      order by e.read_at desc, e.id desc limit 1;
--     live := app_private.ws_unit_live_days(u.unit_key, p_now);
--     tot := 0; silent := 0; unk := 0; pend := 0; failing := 0;
--     for c in select * from app_private.ws_unit_cameras where unit_key = u.unit_key and not retired and not is_speaker and monitored order by position loop
--       tot := tot + 1;
--       select e.last_event_at, e.read_at, e.health_probe into lr from app_private.ws_camera_last_events e
--        where e.unit_camera_id = c.id and e.read_at <= p_now order by e.read_at desc, e.id desc limit 1;
--       walk := app_private.ws_walk_alert_time(c.id, p_now);
--       last_ := greatest(lr.last_event_at, walk);
--       src := case when last_ is null then null when walk is not null and (lr.last_event_at is null or walk > lr.last_event_at) then 'walk_test' else 'watchful' end;
--       note_ := null; soon := false;
--       if bk = 'X' then st := 'excluded';
--       elsif ref is null then st := 'unknown'; note_ := 'No Watchful reading for this site yet';
--       elsif ref < p_now - make_interval(hours => sh) then st := 'unknown'; note_ := 'The last Watchful reading for this site is older than ' || sh || ' hours';
--       elsif lr.read_at is null then st := 'unknown'; note_ := 'Not in the Watchful export, or its name is not matched yet';
--       elsif not exists (select 1 from app_private.ws_camera_last_events e where e.import_id = ref_imp and e.unit_camera_id = c.id) then
--         st := 'unknown'; note_ := 'Missing from the latest Watchful export';
--       elsif last_ is null and live > n then st := 'never_sent'; note_ := 'No event on record';
--       elsif last_ is null then st := 'pending'; note_ := 'Pending first event (live ' || floor(live) || ' of ' || n || ' days)';
--       elsif ref - last_ > make_interval(days => n) then st := 'not_reaching';
--       else st := 'ok'; soon := last_ + make_interval(days => n) <= ref + interval '24 hours';
--       end if;
--       if st in ('not_reaching','never_sent') then silent := silent + 1; end if;
--       if st = 'unknown' then unk := unk + 1; end if;
--       if st = 'pending' then pend := pend + 1; end if;
--       if st <> 'excluded' and coalesce(lr.health_probe, 'unknown') = 'failing' then failing := failing + 1; end if;
--       select x.state into prev_state from app_private.ws_daily_check_cameras x where x.run_id = prev and x.unit_camera_id = c.id;
--       insert into app_private.ws_daily_check_cameras(run_id, unit_camera_id, unit_key, camera_name, last_event_at, last_event_source, days_quiet,
--              health_probe, state, state_note, going_quiet_soon, changed_since_prev)
--       values (run, c.id, u.unit_key, c.camera_name, last_, src,
--               case when last_ is not null and ref is not null then round(extract(epoch from ref - last_) / 86400.0, 1) end,
--               coalesce(lr.health_probe, 'unknown'), st, note_, soon,
--               case when st in ('not_reaching','never_sent','unknown') and prev_state is distinct from st then 'new'
--                    when st in ('ok','pending','excluded') and prev_state in ('not_reaching','never_sent','unknown') then 'cleared' else 'same' end);
--     end loop;
--     if bk is null then
--       -- 4. B / 5. D (camera-level) / 6. C / 7. E
--       if silent > 0 then bk := 'B'; why := silent || ' camera' || case when silent = 1 then '' else 's' end || ' not reaching Watchful';
--       elsif tot = 0 then bk := 'D'; why := 'No monitored cameras on file for this unit';
--       elsif unk > 0 then bk := 'D'; why := unk || ' camera' || case when unk = 1 then '' else 's' end || ' unknown: no fresh Watchful reading, missing from the export, or not matched';
--       elsif failing > 0 then bk := 'C'; why := 'Events arrive, but Watchful''s health probe cannot check ' || failing || ' camera' || case when failing = 1 then '' else 's' end;
--       else bk := 'E'; why := case when pend > 0 then 'OK; ' || pend || ' camera' || case when pend = 1 then '' else 's' end || ' pending first event' else 'OK' end;
--       end if;
--     end if;
--     select x.bucket into prev_bucket from app_private.ws_daily_check_units x where x.run_id = prev and x.unit_key = u.unit_key;
--     insert into app_private.ws_daily_check_units(run_id, unit_key, unit_name, site_name, placement, bucket, reason, router_state, router_read_at,
--            cameras_total, cameras_silent, cameras_unknown, cameras_pending, changed_since_prev)
--     values (run, u.unit_key, u.unit_name, site, placement, bk, why, rt.connection_state, rt.read_at, tot, silent, unk, pend,
--             case when bk in ('A','B','C','D') and prev_bucket is distinct from bk then 'new'
--                  when bk in ('E','X') and prev_bucket in ('A','B','C','D') then 'cleared' else 'same' end);
--     rt := null;
--   end loop;
--
--   -- an acknowledgement clears with its item; it never hides one
--   update app_private.ws_signal_acks a set cleared_at = p_now, cleared_run = run
--    where a.cleared_at is null and (
--      (a.unit_camera_id is null and exists (select 1 from app_private.ws_daily_check_units x where x.run_id = run and x.unit_key = a.unit_key and x.bucket in ('E','X')))
--      or (a.unit_camera_id is not null and exists (select 1 from app_private.ws_daily_check_cameras x where x.run_id = run and x.unit_camera_id = a.unit_camera_id and x.state in ('ok','excluded','pending'))));
--
--   update app_private.ws_daily_check_runs set summary = (
--     select jsonb_build_object(
--       'E', count(*) filter (where bucket = 'E'), 'A', count(*) filter (where bucket = 'A'), 'B', count(*) filter (where bucket = 'B'),
--       'C', count(*) filter (where bucket = 'C'), 'D', count(*) filter (where bucket = 'D'), 'X', count(*) filter (where bucket = 'X'),
--       'cameras', (select jsonb_build_object('ok', count(*) filter (where state = 'ok'), 'pending', count(*) filter (where state = 'pending'),
--                     'notReaching', count(*) filter (where state in ('not_reaching','never_sent')), 'unknown', count(*) filter (where state = 'unknown'),
--                     'excluded', count(*) filter (where state = 'excluded'))
--                   from app_private.ws_daily_check_cameras where run_id = run))
--     from app_private.ws_daily_check_units where run_id = run)
--   where id = run;
--   return run;
-- end $$;
