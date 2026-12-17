-- SD cards: COS finds why a camera recorded only part of the day (James, 17 Dec 2026, 2:24 PM CT:
-- "that would be something that COS should figure out on its own and report the solutions back").
-- Tech Check (goqrnolcvqnirjmzaeyk). Read only at every source; nothing is written to a camera, router or unit.
--
-- 1. app_private.sd_check_results.gaps (jsonb): each missing stretch of the day, [begin, end] epoch seconds,
--    [begin, end, channel] for a recorder. Saved by cos-sd-check v14 (nightly run) and by its action 'gaps'.
-- 2. public.cos_sd_save_v1 (anchored edit) keeps gaps.
-- 3. public.cos_sd_gaps_save_v1 / cos_sd_gap_targets_v1 (service_role): fill gaps for a day already checked.
-- 4. public.cos_sd_why_v1(day) (service_role): for each field camera that recorded part of the day, matches every gap
--    against what else COS saw at that time and gives a cause, what it found, and the fix:
--      cos      COS restarted or updated this camera during the gap (camera settings log)
--      power    the unit's router was off for at least half the gap (InHand, every 30 min) -> the whole unit lost power
--      battery  same, on a solar unit, mostly at night -> the battery ran down
--      unitcams every other camera on the unit stopped at the same time while the router stayed on -> camera power
--      somecams some of the unit's cameras stopped together while the router stayed on -> their cable / power
--      camera   only this camera stopped; router (and other cameras) kept going -> the card (swap if it repeats)
--    A camera with no router reading and no other camera to compare gets no answer (the old line stays).
-- 5. public.cos_sd_report_v1 (anchored edit): each camera carries 'cause' and 'found'; an amber camera's 'todo' is
--    COS's fix when it found one. The email (cos-sd-check v14) prints the found line too.
-- A later replace of cos_sd_report_v1 or cos_sd_save_v1 must keep these lines.

alter table app_private.sd_check_results add column if not exists gaps jsonb;

-- the two functions as they were, for rollback
create table if not exists app_private.sd_why_backup_20261217 as
  select p.proname::text as name, pg_get_functiondef(p.oid) as def, md5(p.prosrc) as md5, now() as saved_at
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('cos_sd_report_v1', 'cos_sd_save_v1');
revoke all on app_private.sd_why_backup_20261217 from public, anon, authenticated;

-- 2. cos_sd_save_v1 keeps gaps (anchored on the live text, md5 f96019e3744d58fa6154f2bc49e25fd4)
do $$
declare src text := pg_get_functiondef('public.cos_sd_save_v1'::regproc);
begin
  if md5((select prosrc from pg_proc where oid = 'public.cos_sd_save_v1'::regproc)) <> 'f96019e3744d58fa6154f2bc49e25fd4' then
    raise exception 'cos_sd_save_v1 changed since this record was written';
  end if;
  src := replace(src, 'verdict, reason, days_held, oldest_at)', 'verdict, reason, days_held, oldest_at, gaps)');
  src := replace(src, '(r->>''oldest_at'')::timestamptz' || chr(10) || '  from jsonb_array_elements',
                      '(r->>''oldest_at'')::timestamptz,' || chr(10) || '         case when jsonb_typeof(r->''gaps'') = ''array'' then r->''gaps'' end' || chr(10) || '  from jsonb_array_elements');
  src := replace(src, 'oldest_at = coalesce(excluded.oldest_at, case when excluded.reached then null else t.oldest_at end);',
                      'oldest_at = coalesce(excluded.oldest_at, case when excluded.reached then null else t.oldest_at end),' || chr(10) ||
                      '    gaps = coalesce(excluded.gaps, case when excluded.reached then null else t.gaps end);');
  if src !~ 'gaps = coalesce' or src !~ 'r->''gaps''' then raise exception 'cos_sd_save_v1 anchors not found'; end if;
  execute src;
end $$;

-- 3. fill gaps for a day already checked
create or replace function public.cos_sd_gap_targets_v1(p_day date, p_limit integer default 40)
returns table(camera_device_id bigint, unit_key text, camera text, serial text, host text, port integer, placement text, customer text, kind text)
language sql security definer set search_path to 'public', 'app_private' as $$
  select d.id, d.unit_key, d.device_name, d.device_serial,
         replace(coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)), '/32', ''),
         app_private.cos_camera_port_v1(d.id, d.source_metadata->>'localIp'),
         r.placement, r.customer,
         case when d.source_metadata->>'localIp' ~ '\.19$' then 'recorder' else 'camera' end
  from app_private.sd_check_results r
  join public.camera_devices d on d.id = r.camera_device_id
  where r.day = p_day and r.reached and r.gaps is null
    and r.verdict in ('amber', 'red') and coalesce(r.recorded_s, 0) > 0 and r.recorded_s < 71712
    and coalesce(r.placement, '') <> 'SHOP'
    and replace(coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)), '/32', '') ~ '^\d{1,3}(\.\d{1,3}){3}$'
  order by r.unit_key, r.camera
  limit greatest(1, least(p_limit, 200));
$$;

create or replace function public.cos_sd_gaps_save_v1(p_day date, p_rows jsonb)
returns integer language plpgsql security definer set search_path to 'public', 'app_private' as $$
declare n int;
begin
  update app_private.sd_check_results t set gaps = r->'gaps'
  from jsonb_array_elements(p_rows) r
  where t.day = p_day and t.camera_device_id = (r->>'camera_device_id')::bigint and t.reached
    and jsonb_typeof(r->'gaps') = 'array';
  get diagnostics n = row_count;
  return n;
end $$;

-- 4. the cause finder
create or replace function public.cos_sd_why_v1(p_day date)
returns table(camera_device_id bigint, cause text, found text, fix text)
language sql stable security definer set search_path to 'public', 'app_private' as $$
  with base as (
    select r.camera_device_id, r.unit_key, r.camera, r.recorded_s, r.gaps,
           upper(regexp_replace(r.unit_key, '[^A-Za-z0-9]', '', 'g')) nk,
           (r.unit_key ~* '(helios|solar|^ss|hybrid)') solar
    from app_private.sd_check_results r
    where r.day = p_day and r.reached and r.verdict = 'amber' and coalesce(r.recorded_s, 0) > 0
      and coalesce(r.placement, '') <> 'SHOP' and jsonb_typeof(r.gaps) = 'array' and jsonb_array_length(r.gaps) > 0
  ),
  g as (
    select b.*, (x->>0)::bigint gb, (x->>1)::bigint ge, nullif(x->>2, '')::int ch, nullif(x->>3, '')::int nch
    from base b, jsonb_array_elements(b.gaps) x
    where jsonb_typeof(x) = 'array' and (x->>1)::bigint > (x->>0)::bigint
  ),
  -- the unit's other checked cameras that day, with their gaps
  sib as (
    select r.camera_device_id, upper(regexp_replace(r.unit_key, '[^A-Za-z0-9]', '', 'g')) nk, r.gaps
    from app_private.sd_check_results r where r.day = p_day and r.reached
  ),
  gx as (
    select g.*,
      (select count(*) from inhand_private.signal_history s where upper(regexp_replace(s.unit_key, '[^A-Za-z0-9]', '', 'g')) = g.nk
         and s.at >= to_timestamp(g.gb) and s.at < to_timestamp(g.ge)) n_sig,
      (select count(*) from inhand_private.signal_history s where upper(regexp_replace(s.unit_key, '[^A-Za-z0-9]', '', 'g')) = g.nk
         and s.at >= to_timestamp(g.gb) and s.at < to_timestamp(g.ge) and not s.online) n_off,
      -- the other cameras: a recorder's other channels, else the unit's other checked cameras
      case when g.ch is not null then greatest(0, coalesce(g.nch, 1) - 1)
           else (select count(*) from sib o where o.nk = g.nk and o.camera_device_id <> g.camera_device_id) end sib_n,
      case when g.ch is not null then
        (select count(distinct (y->>2)) from jsonb_array_elements(g.gaps) y where (y->>2) <> g.ch::text
           and least((y->>1)::bigint, g.ge) - greatest((y->>0)::bigint, g.gb) >= (g.ge - g.gb) / 2)
      else
        (select count(*) from sib o where o.nk = g.nk and o.camera_device_id <> g.camera_device_id and jsonb_typeof(o.gaps) = 'array'
           and exists (select 1 from jsonb_array_elements(o.gaps) y
                       where least((y->>1)::bigint, g.ge) - greatest((y->>0)::bigint, g.gb) >= (g.ge - g.gb) / 2)) end sib_same,
      (select min(c.at) from app_private.camera_setting_changes c where c.camera_device_id = g.camera_device_id
         and c.setting in ('reboot', 'Firmware update') and c.at >= to_timestamp(g.gb) - interval '20 minutes' and c.at < to_timestamp(g.ge)) cos_at,
      -- share of the gap between 6 PM and 8 AM Central
      (select count(*) from generate_series(g.gb, g.ge - 1, 900) t
        where extract(hour from to_timestamp(t) at time zone 'America/Chicago') >= 18
           or extract(hour from to_timestamp(t) at time zone 'America/Chicago') < 8)::numeric
        / greatest(1, ceil((g.ge - g.gb) / 900.0)) night
    from g
  ),
  kind as (
    select gx.*,
      case
        when cos_at is not null then 'cos'
        when n_sig > 0 and n_off * 2 >= n_sig then case when solar and night >= 0.5 then 'battery' else 'power' end
        when sib_n > 0 and sib_same = sib_n then 'unitcams'
        when sib_n > 0 and sib_same > 0 then 'somecams'
        when n_sig > 0 or sib_n > 0 then 'camera'
        else null end k,
      to_char(to_timestamp(gb) at time zone 'America/Chicago', 'FMHH12:MI AM') || ' to ' ||
        case when ge >= extract(epoch from ((p_day + 1)::timestamp at time zone 'America/Chicago'))::bigint then 'midnight'
             else to_char(to_timestamp(ge) at time zone 'America/Chicago', 'FMHH12:MI AM') end span_t
    from gx
  ),
  pick as (  -- per camera, the cause that explains the most missing time
    select distinct on (camera_device_id) camera_device_id, k, sum(ge - gb) over (partition by camera_device_id, k) secs,
           sib_n, sib_same, cos_at, ch is not null rec
    from kind where k is not null
    order by camera_device_id, sum(ge - gb) over (partition by camera_device_id, k) desc, k
  ),
  spans as (
    select p.camera_device_id, p.k, p.secs, p.sib_n, p.cos_at, p.rec,
           -- up to 3 stretches, longest first, shown in time order; a recorder camera is named unless the whole unit stopped
           (select string_agg(t, ', ' order by gb0) from (
              select x.span_t || case when x.ch is not null and p.k not in ('unitcams', 'power', 'battery', 'cos') then ' on Cam ' || x.ch else '' end t,
                     min(x.gb) gb0, max(x.ge - x.gb) len
              from kind x where x.camera_device_id = p.camera_device_id and x.k = p.k group by 1 order by 3 desc limit 3) z) when_,
           (select max(sib_same) from kind x where x.camera_device_id = p.camera_device_id and x.k = p.k) same,
           (select count(*) from app_private.sd_check_results h where h.camera_device_id = p.camera_device_id
              and h.day between p_day - 3 and p_day - 1 and h.reached and h.verdict = 'amber' and h.recorded_s < 71712) before_
    from pick p
  )
  select s.camera_device_id, case when s.k = 'camera' and s.before_ >= 2 and not s.rec then 'card' else s.k end,
    case s.k
      when 'cos' then 'COS restarted or updated this camera at ' || to_char(s.cos_at at time zone 'America/Chicago', 'FMHH12:MI AM') || '; it did not record while it was restarting (' || s.when_ || ').'
      when 'power' then 'The unit''s router was off too (' || s.when_ || '), so the whole unit lost power, not just the camera' || case when s.rec then 's' else '' end || '.'
      when 'battery' then 'The whole unit went dark overnight (' || s.when_ || '): its router was off too. The battery ran down.'
      when 'unitcams' then 'Every camera on this ' || case when s.rec then 'recorder' else 'unit' end || ' stopped at the same time (' || s.when_ || ') while the router stayed on.'
      when 'somecams' then case when s.rec then 'Some of the recorder''s cameras stopped together (' || s.when_ || ') while the router stayed on.'
                                else 'This camera and ' || s.same || ' other camera' || case when s.same = 1 then '' else 's' end || ' on the unit stopped together (' || s.when_ || ') while the router stayed on.' end
      else case when s.rec then 'Only one camera stopped (' || s.when_ || '). The router and the recorder''s other cameras kept going.'
                else 'Only this camera stopped (' || s.when_ || '). The router' || case when s.sib_n > 0 then ' and the unit''s other cameras' else '' end || ' kept going.' end
        || case when s.before_ >= 2 then ' It also lost recording on ' || s.before_ || ' of the 3 days before.' else '' end
    end,
    case
      when s.k = 'cos' then 'Nothing to do.'
      when s.k = 'power' then 'Check the power at the site: the outlet, breaker or generator the unit is plugged into, and its power cord. The ' || case when s.rec then 'recorder''s drive' else 'SD card' end || ' is fine.'
      when s.k = 'battery' then 'Check the battery and solar panel (the Victron page for a Helios): clear the panel and point it at the sun; swap the battery if it keeps running down. The ' || case when s.rec then 'recorder''s drive' else 'SD card' end || ' is fine.'
      when s.k = 'unitcams' and s.rec then 'Check the recorder''s power and the power to its cameras at the unit. The recorder''s drive is fine.'
      when s.k = 'unitcams' then 'Check the power to the cameras at the unit (the switch or power supply that feeds them). The SD cards are fine.'
      when s.k = 'somecams' and s.rec then 'Check the cables and power to those cameras where they plug into the recorder.'
      when s.k = 'somecams' then 'Check the cables and power to these cameras at the unit.'
      when s.rec then 'Check that camera''s cable and power where it plugs into the recorder.' || case when s.before_ >= 2 then ' It keeps dropping out.' else '' end
      when s.before_ >= 2 then 'Swap the SD card: it keeps dropping out.'
      else 'Format the SD card from the camera''s web page. If it happens again, swap the card.'
    end
  from spans s;
$$;

revoke all on function public.cos_sd_gap_targets_v1(date, integer), public.cos_sd_gaps_save_v1(date, jsonb), public.cos_sd_why_v1(date) from public, anon, authenticated;
grant execute on function public.cos_sd_gap_targets_v1(date, integer), public.cos_sd_gaps_save_v1(date, jsonb), public.cos_sd_why_v1(date) to service_role;

-- 5. cos_sd_report_v1 carries the finding (anchored on the live text, md5 cfca88d781c3c4851fba0c0d4dacbc10)
do $$
declare src text := pg_get_functiondef('public.cos_sd_report_v1'::regproc);
begin
  if md5((select prosrc from pg_proc where oid = 'public.cos_sd_report_v1'::regproc)) <> 'cfca88d781c3c4851fba0c0d4dacbc10' then
    raise exception 'cos_sd_report_v1 changed since this record was written';
  end if;
  src := replace(src, '  rows as (' || chr(10) || '    select j.*,', '  rows as (' || chr(10) || '    select j.*, w.cause w_cause, w.found w_found,');
  src := replace(src, '        -- recorders' || chr(10), '        -- COS found why (17 Dec 2026)' || chr(10) || '        when j.v = ''amber'' and w.fix is not null then w.fix' || chr(10) || '        -- recorders' || chr(10));
  src := replace(src, '    from judged j' || chr(10) || '  )', '    from judged j left join public.cos_sd_why_v1((select day from d)) w on w.camera_device_id = j.camera_device_id' || chr(10) || '  )');
  src := replace(src, '''at'', checked_at)', '''at'', checked_at, ''cause'', case when v = ''amber'' then w_cause end, ''found'', case when v = ''amber'' then w_found end)');
  if src !~ 'w_found' or src !~ 'cos_sd_why_v1' or src !~ 'w.fix is not null' or src !~ '''found''' then raise exception 'cos_sd_report_v1 anchors not found'; end if;
  execute src;
end $$;

-- Rollback (in this order):
--   do $$ declare d text; begin for d in select def from app_private.sd_why_backup_20261217 loop execute d; end loop; end $$;
--   drop function public.cos_sd_why_v1(date), public.cos_sd_gaps_save_v1(date, jsonb), public.cos_sd_gap_targets_v1(date, integer);
--   alter table app_private.sd_check_results drop column gaps;
