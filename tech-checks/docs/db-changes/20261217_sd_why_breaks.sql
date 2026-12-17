-- SD cards: the cause finder also reads the short breaks (17 Dec 2026, after the first live answers).
-- Tech Check. Replaces public.cos_sd_why_v1 only (same signature and grants); nothing else changes.
-- Why: on 16 Dec most short cameras did not have one long outage but hundreds of breaks of a few minutes (Helios 010
-- lost 7 h, 24 min of it in breaks of 10 min or more). cos-sd-check v15 saves them in the same gaps array as an object
-- {n, s} (a recorder channel {n, s, ch, chs}); this version turns them into a cause:
--   flicker      this camera (or recorder channel) kept stopping and starting; the router and the other cameras did not
--                -> the card stalls or the camera keeps restarting: swap the card first, then check its power
--   flickerunit  the unit's other cameras did it too -> the power at the unit keeps dropping for a few minutes
-- when short breaks hold at least 30 min and more missing time than the long gaps. Otherwise as before.
-- Also: for a whole-unit cause (power, battery, every camera) only one recorder channel's times are listed (no repeats).
-- Rollback: re-run the cos_sd_why_v1 block of 20261217_sd_why.sql.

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
  -- the unit's other checked cameras that day, with their gaps and their short breaks
  sib as (
    select r.camera_device_id, upper(regexp_replace(r.unit_key, '[^A-Za-z0-9]', '', 'g')) nk, r.gaps,
           (select coalesce(sum((y->>'s')::int), 0) from jsonb_array_elements(case when jsonb_typeof(r.gaps) = 'array' then r.gaps else '[]'::jsonb end) y
             where jsonb_typeof(y) = 'object') hole_s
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
        (select count(distinct (y->>2)) from jsonb_array_elements(g.gaps) y where jsonb_typeof(y) = 'array' and (y->>2) <> g.ch::text
           and least((y->>1)::bigint, g.ge) - greatest((y->>0)::bigint, g.gb) >= (g.ge - g.gb) / 2)
      else
        (select count(*) from sib o where o.nk = g.nk and o.camera_device_id <> g.camera_device_id and jsonb_typeof(o.gaps) = 'array'
           and exists (select 1 from jsonb_array_elements(o.gaps) y where jsonb_typeof(y) = 'array'
                       and least((y->>1)::bigint, g.ge) - greatest((y->>0)::bigint, g.gb) >= (g.ge - g.gb) / 2)) end sib_same,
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
  pick as (  -- per camera, the cause that explains the most missing time in long gaps
    select distinct on (camera_device_id) camera_device_id, k, sum(ge - gb) over (partition by camera_device_id, k) secs,
           sib_n, sib_same, cos_at, ch is not null rec
    from kind where k is not null
    order by camera_device_id, sum(ge - gb) over (partition by camera_device_id, k) desc, k
  ),
  spans as (
    select p.camera_device_id, p.k, p.secs, p.sib_n, p.cos_at, p.rec,
           -- up to 3 stretches, longest first, shown in time order; for a whole-unit cause one recorder channel's times only
           (select string_agg(t, ', ' order by gb0) from (
              select x.span_t || case when x.ch is not null and p.k not in ('unitcams', 'power', 'battery', 'cos') then ' on Cam ' || x.ch else '' end t,
                     min(x.gb) gb0, max(x.ge - x.gb) len
              from kind x where x.camera_device_id = p.camera_device_id and x.k = p.k
                and (p.k not in ('unitcams', 'power', 'battery', 'cos') or x.ch is null
                     or x.ch = (select y.ch from kind y where y.camera_device_id = p.camera_device_id and y.k = p.k group by y.ch order by sum(y.ge - y.gb) desc, y.ch limit 1))
              group by 1 order by 3 desc limit 3) z) when_,
           (select max(sib_same) from kind x where x.camera_device_id = p.camera_device_id and x.k = p.k) same,
           (select count(*) from app_private.sd_check_results h where h.camera_device_id = p.camera_device_id
              and h.day between p_day - 3 and p_day - 1 and h.reached and h.verdict = 'amber' and h.recorded_s < 71712) before_
    from pick p
  ),
  -- the short breaks: a camera (or recorder channel) that kept stopping and starting
  holes as (
    select b.camera_device_id, b.nk, b.solar,
           -- a recorder: its worst camera (channels are not added up); a camera: its own breaks
           case when bool_or(x ? 'ch') then max((x->>'n')::int) else sum((x->>'n')::int) end hole_n,
           case when bool_or(x ? 'ch') then max((x->>'s')::int) else sum((x->>'s')::int) end hole_s,
           max(nullif(x->>'chs', '')::int) nch, bool_or(x ? 'ch') rec,
           count(*) filter (where (x->>'s')::int >= 1800) flick_ch,
           (select coalesce(max(t), 0) from (select sum(ge - gb) t from g where g.camera_device_id = b.camera_device_id group by g.ch) z) gap_s
    from base b, jsonb_array_elements(b.gaps) x
    where jsonb_typeof(x) = 'object' and (x->>'n') ~ '^\d+$' and (x->>'s') ~ '^\d+$'
    group by b.camera_device_id, b.nk, b.solar
  ),
  flick as (
    select h.*,
      case when h.rec then greatest(0, coalesce(h.nch, 1) - 1)
           else (select count(*) from sib o where o.nk = h.nk and o.camera_device_id <> h.camera_device_id) end sib_n,
      case when h.rec then greatest(0, h.flick_ch - 1)
           else (select count(*) from sib o where o.nk = h.nk and o.camera_device_id <> h.camera_device_id and o.hole_s >= 1800) end sib_flick,
      (select count(*) from app_private.sd_check_results x where x.camera_device_id = h.camera_device_id
         and x.day between p_day - 3 and p_day - 1 and x.reached and x.verdict = 'amber' and x.recorded_s < 71712) before_
    from holes h
    where h.hole_s >= 1800 and h.hole_s >= h.gap_s
  )
  select f.camera_device_id, case when f.sib_flick > 0 then 'flickerunit' else 'flicker' end,
    'It kept stopping and starting: ' || f.hole_n || ' short breaks of a few minutes, ' || to_char(f.hole_s / 3600.0, 'FM990.0') || ' h in all, while the router stayed on.'
      || case when f.sib_flick > 0 and f.sib_flick >= f.sib_n then ' The ' || case when f.rec then 'recorder''s' else 'unit''s' end || ' other cameras did the same.'
              when f.sib_flick > 0 then ' ' || f.sib_flick || ' other camera' || case when f.sib_flick = 1 then '' else 's' end || ' on the ' || case when f.rec then 'recorder' else 'unit' end || ' did the same.'
              when f.sib_n > 0 then ' The ' || case when f.rec then 'recorder''s' else 'unit''s' end || ' other cameras did not.'
              else '' end
      || case when f.before_ >= 2 then ' It also lost recording on ' || f.before_ || ' of the 3 days before.' else '' end,
    case
      when f.sib_flick > 0 and f.solar then 'The cameras keep losing power for a few minutes at a time. Check the battery and the power connections at the unit (the Victron page for a Helios).'
      when f.sib_flick > 0 and f.rec then 'The cameras keep losing power for a few minutes at a time. Check the recorder''s power and the connections at the unit.'
      when f.sib_flick > 0 then 'The cameras keep losing power for a few minutes at a time. Check the power supply and its connections at the unit.'
      when f.rec then 'Check that camera''s cable and power where it plugs into the recorder.'
      else 'Swap the SD card: a card that keeps stalling does this. If a new card does the same, the camera is restarting: check its power cable.'
    end
  from flick f
  union all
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
  from spans s
  where not exists (select 1 from flick f where f.camera_device_id = s.camera_device_id);
$$;
