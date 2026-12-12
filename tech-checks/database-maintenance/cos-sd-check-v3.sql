-- SD card check v3 (James, 11 Dec 2026 5:32 PM CT: "44 offline in the field offline? Is that right? ... descriptions ...
-- easy to understand so my tech can do it"). Applied as migration cos_sd_check_v3_plain.
-- A camera COS could not reach is judged when the report is read, against Star4Live's state now:
--   in the shop -> grey "In the shop"; not in mHelp and quiet for 30+ days -> grey "Not in mHelp";
--   Star4Live says online -> 'login' ("Online, COS can't get in"); otherwise 'offline' with since-when.
-- Every camera gets a plain "todo" line. The stored rows are not changed.
create or replace function public.cos_sd_report_v1(p_day date default null)
returns jsonb language sql security definer set search_path = public, app_private as $$
  with d as (select coalesce(p_day, (select max(day) from app_private.sd_check_results)) as day),
  raw as (
    select r.*, cd.source_status s4l,
      case when cd.source_metadata->>'latestOnline' ~ '^\d+$' and (cd.source_metadata->>'latestOnline')::bigint < extract(epoch from now()) + 86400
           then to_timestamp((cd.source_metadata->>'latestOnline')::bigint) end last_on
    from app_private.sd_check_results r join d on r.day = d.day
    left join public.camera_devices cd on cd.id = r.camera_device_id
  ),
  judged as (
    select x.*,
      case
        when x.reached then x.verdict
        when x.placement = 'SHOP' then 'grey'
        when x.placement is null and (x.last_on is null or x.last_on < now() - interval '30 days') then 'grey'
        when x.s4l = 'online' then 'login'
        else 'offline' end v,
      to_char(x.last_on at time zone 'America/Chicago', 'Mon FMDD, FMHH12:MI AM') since
    from raw x
  ),
  rows as (
    select j.*,
      case
        when j.reached then j.reason
        when j.v = 'grey' and j.placement = 'SHOP' then 'In the shop. Not checked.'
        when j.v = 'grey' then 'Not in mHelp' || coalesce(' and offline since ' || j.since, '') || '. Probably no longer in use.'
        when j.v = 'login' and j.error ~* 'login refused' then 'Online, but the camera did not take any of COS''s saved passwords.'
        when j.v = 'login' then 'Online now in Star4Live, but COS could not reach it at the time of the check.'
        else 'Offline' || coalesce(' since ' || j.since, '') || '. Star4Live shows it offline too.' end why,
      case
        when j.v = 'red' and j.reason ~* 'no sd card' then 'Go to the unit: put an SD card in this camera, then make sure it is recording.'
        when j.v = 'red' then 'Go to the unit: check the SD card is in and seated. Swap it for a new card if it still shows nothing.'
        when j.v = 'offline' then 'Check power and the router at the site. Once it is back online it is checked again that night.'
        when j.v = 'login' and j.error ~* 'login refused' then 'IT: the camera''s password is not one COS has. Set it back to the company camera password, or give James the new one.'
        when j.v = 'login' then 'Nothing yet: COS tries again tonight. If it shows here again tomorrow, IT checks the camera''s web page port (1400 to 1700) on the router.'
        when j.v = 'amber' and j.reason ~* 'status' then 'Swap in a new SD card: this card reports a problem.'
        when j.v = 'amber' and j.reason ~* 'week ago' then 'Put in a bigger SD card: this one only holds a few days of video.'
        when j.v = 'amber' and j.reason ~* 'unit recorder' then 'Check the unit recorder is recording this camera all day.'
        when j.v = 'amber' then 'Check the card: it may be failing or the camera lost power part of the day. Swap the card if it happens again.'
        else null end todo
    from judged j
  )
  select jsonb_build_object(
    'day', (select day from d),
    'checkedAt', (select max(checked_at) from rows),
    'counts', jsonb_build_object(
      'red', (select count(*) from rows where v = 'red'),
      'offline', (select count(*) from rows where v = 'offline'),
      'login', (select count(*) from rows where v = 'login'),
      'amber', (select count(*) from rows where v = 'amber'),
      'green', (select count(*) from rows where v = 'green'),
      'grey', (select count(*) from rows where v = 'grey'),
      'notChecked', (select count(*) from public.cos_sd_targets_v1((select day from d), 2000) t where not exists (select 1 from rows x where x.camera_device_id = t.camera_device_id)) ),
    'mailed', (select to_jsonb(m) - 'counts' from app_private.sd_check_mail m, d where m.day = d.day),
    'cameras', coalesce((select jsonb_agg(jsonb_build_object(
        'id', camera_device_id, 'unit', unit_key, 'camera', camera, 'placement', placement, 'customer', customer,
        'verdict', v, 'reason', why, 'todo', todo, 'reached', reached, 'error', error, 'recordedS', recorded_s, 'segments', segments,
        'motion', motion_events, 'weekOld', week_old, 'sdNum', sd_num, 'sdStatus', sd_status, 'totalMb', total_mb, 'freeMb', free_mb,
        'at', checked_at)
      order by array_position(array['red','offline','login','amber','grey','green'], v), (placement = 'FIELD') desc nulls last, unit_key, camera) from rows), '[]'::jsonb)
  );
$$;
revoke all on function public.cos_sd_report_v1(date) from public, anon, authenticated;
grant execute on function public.cos_sd_report_v1(date) to service_role;
-- Rollback: re-apply cos_sd_report_v1 from tech-checks/database-maintenance/cos-sd-check-v2.sql.
