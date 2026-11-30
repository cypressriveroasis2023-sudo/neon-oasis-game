-- Helios battery health: a gap in the night is not wear. NOT APPLIED. Needs James's go.
-- Operations project tughscoxralhofrckvxy. Replaces cos_vrm_private.battery_health_refresh only.
-- The 2026-11-28 function used max(soc) - min(soc2) while energy summed only the intervals that
-- passed the filters, so a sync gap made a healthy battery look worn. soc_drop is now the sum of
-- (soc - soc2) over those same intervals. A night with any gap over 1 hour between readings in the
-- 19:00-06:00 window, or under 80% coverage of that 11-hour window, is not saved. A night this run
-- can see and rejects is removed, so an old bad row does not stay. The cron is unchanged.
-- power_history keeps only 8 days. A one-time refresh between about 7 PM and 6 AM Central can see
-- only the tail of a night whose start has aged out, and that tail looks like a bad night. The
-- cleanup does not remove a saved night unless history still reaches that night's 19:00. Run the
-- refresh at midday.
--
-- Before apply, md5(prosrc) of the live function must be 9fe3ccd9a20f505f6769970cc7229e3a
-- (the 2026-11-28 function) or already 15bbd99a11621551b849491b469a665e (this version).
-- APPLY raises otherwise, inside the same transaction, and rolls back.
-- Readback is the second DO block, still inside that transaction. md5(prosrc) after apply
-- is 15bbd99a11621551b849491b469a665e
-- (the body before the aged-out guard was ef471c82ece55e32eb246affb5f59b4b).
--   select md5(prosrc) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'cos_vrm_private' and p.proname = 'battery_health_refresh';
-- The cron is not changed. It stays '17 18 * * *' (12:17 PM CT). The next time it fires
-- it runs this new function. APPLY does not call the refresh.
-- After the midday refresh James approves:
--   select installation_id, night, energy_wh, soc_drop, capacity_wh
--   from cos_vrm_private.battery_health_nights order by night desc limit 20;
--
-- Rollback: replace the function with the block marked ROLLBACK (the 2026-11-28 definition).
-- Do not unschedule the cron; this change does not touch it.

-- ===== APPLY =====
begin;
do $$
declare live text := (select md5(p.prosrc) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'cos_vrm_private' and p.proname = 'battery_health_refresh');
begin
  if live is distinct from '9fe3ccd9a20f505f6769970cc7229e3a'
     and live is distinct from '15bbd99a11621551b849491b469a665e' then
    raise exception 'battery_health_refresh live md5 % is not the 28 Nov function (9fe3ccd9a20f505f6769970cc7229e3a) or this version (15bbd99a11621551b849491b469a665e)', live;
  end if;
end $$;
create or replace function cos_vrm_private.battery_health_refresh()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with p as (
    select h.installation_id, h.observed_at t, h.soc, h.battery_w bw, h.solar_w sw,
      lead(h.observed_at) over w t2, lead(h.soc) over w soc2, lead(h.battery_w) over w bw2, lead(h.solar_w) over w sw2,
      ((h.observed_at at time zone 'America/Chicago') - interval '12 hours')::date night
    from cos_vrm_private.power_history h
    window w as (partition by h.installation_id order by h.observed_at)),
  span as (
    select *,
      (t2 - t <= interval '1 hour' and bw < 0 and bw2 < 0
        and coalesce(sw, 0) < 5 and coalesce(sw2, 0) < 5
        and soc is not null and soc2 is not null) as counted
    from p
    where t2 > t
      and (extract(hour from t at time zone 'America/Chicago') >= 19
        or extract(hour from t at time zone 'America/Chicago') < 6)
      and night < ((now() at time zone 'America/Chicago') - interval '12 hours')::date),
  oldest as (
    select installation_id, min(observed_at) as first_at
    from cos_vrm_private.power_history
    group by 1),
  nights as (
    select installation_id, night,
      bool_or(t2 - t > interval '1 hour') as has_gap,
      coalesce(sum(extract(epoch from t2 - t)) filter (where counted), 0) as covered,
      coalesce(sum(-(bw + bw2) / 2 * extract(epoch from t2 - t) / 3600) filter (where counted), 0) as wh,
      coalesce(sum(soc - soc2) filter (where counted), 0) as soc_drop,
      count(*) filter (where counted) as k
    from span
    group by 1, 2),
  good as (
    select installation_id, night, wh, soc_drop
    from nights
    where not has_gap
      and covered >= 0.8 * 11 * 3600
      and k >= 8 and soc_drop >= 8 and wh > 0 and wh / soc_drop * 100 between 200 and 20000),
  removed as (
    delete from cos_vrm_private.battery_health_nights b
    using nights n
    join oldest o on o.installation_id = n.installation_id
    where b.installation_id = n.installation_id and b.night = n.night
      and o.first_at <= ((n.night + time '19:00') at time zone 'America/Chicago')
      and not exists (select 1 from good g where g.installation_id = n.installation_id and g.night = n.night)
    returning 1),
  saved as (
    insert into cos_vrm_private.battery_health_nights (installation_id, night, energy_wh, soc_drop, capacity_wh)
    select installation_id, night, round(wh::numeric, 1), round(soc_drop::numeric, 2), round(wh / soc_drop * 100)::int
    from good
    on conflict (installation_id, night) do update
      set energy_wh = excluded.energy_wh, soc_drop = excluded.soc_drop, capacity_wh = excluded.capacity_wh, saved_at = now()
    returning 1)
  select count(*) into n from saved
  where (select count(*) from removed) >= 0;
  delete from cos_vrm_private.battery_health_nights where night < current_date - 400;
  return n;
end $$;
revoke all on function cos_vrm_private.battery_health_refresh() from public, anon, authenticated;
do $$
declare live text := (select md5(p.prosrc) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'cos_vrm_private' and p.proname = 'battery_health_refresh');
begin
  if live is distinct from '15bbd99a11621551b849491b469a665e' then
    raise exception 'battery_health_refresh md5 % is not the reviewed body', live;
  end if;
end $$;
commit;

-- The refresh itself is not run here. James runs it at midday after he approves the function:
--   select cos_vrm_private.battery_health_refresh();

-- ===== ROLLBACK (2026-11-28 definition; do not run with APPLY) =====
-- create or replace function cos_vrm_private.battery_health_refresh()
-- returns integer language plpgsql security definer set search_path = '' as $$
-- declare n integer;
-- begin
--   with p as (
--     select h.installation_id, h.observed_at t, h.soc, h.battery_w bw, h.solar_w sw,
--       lead(h.observed_at) over w t2, lead(h.soc) over w soc2, lead(h.battery_w) over w bw2, lead(h.solar_w) over w sw2,
--       ((h.observed_at at time zone 'America/Chicago') - interval '12 hours')::date night
--     from cos_vrm_private.power_history h
--     window w as (partition by h.installation_id order by h.observed_at)),
--   nights as (
--     select installation_id, night, sum(-(bw + bw2) / 2 * extract(epoch from t2 - t) / 3600) wh, max(soc) - min(soc2) soc_drop, count(*) k
--     from p
--     where t2 - t <= interval '1 hour' and t2 > t and bw < 0 and bw2 < 0 and coalesce(sw, 0) < 5 and coalesce(sw2, 0) < 5
--       and soc is not null and soc2 is not null
--       and (extract(hour from t at time zone 'America/Chicago') >= 19 or extract(hour from t at time zone 'America/Chicago') < 6)
--       and night < ((now() at time zone 'America/Chicago') - interval '12 hours')::date   -- completed nights only
--     group by 1, 2)
--   insert into cos_vrm_private.battery_health_nights (installation_id, night, energy_wh, soc_drop, capacity_wh)
--   select installation_id, night, round(wh::numeric, 1), soc_drop, round(wh / soc_drop * 100)::int
--   from nights where k >= 8 and soc_drop >= 8 and wh > 0 and wh / soc_drop * 100 between 200 and 20000
--   on conflict (installation_id, night) do update
--     set energy_wh = excluded.energy_wh, soc_drop = excluded.soc_drop, capacity_wh = excluded.capacity_wh, saved_at = now();
--   get diagnostics n = row_count;
--   delete from cos_vrm_private.battery_health_nights where night < current_date - 400;
--   return n;
-- end $$;
