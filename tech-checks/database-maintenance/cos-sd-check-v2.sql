-- COS SD check v2 + Wall placement (James Martin, 11 Dec 2026: "if it says offline then it shouldnt be in the could not check
-- tab ... some say its in the shop and other say field").
-- 1. One place answer for the SD check and the Wall, in the board's own order: the unit's COS A# link
--    (cos_mhelp_unit_link), then the camera's own A#, then the unit's name in mHelp's list. The name alone missed 93 cameras
--    whose mHelp name carries extra words ("Spotter 265 (Solar Compatible)"), so they read neither shop nor field.
-- 2. A camera COS could not reach that is not in the shop is "offline" (Offline in the field), its own result, not grey.
--    Grey is now only a camera in the shop.
-- Display and read changes only; nothing at the cameras.

create or replace function app_private.cos_camera_place_v1(p_camera bigint)
returns table (placement text, customer text) language sql stable security definer set search_path = public, app_private as $$
  select coalesce(f0.placement, f1.placement, f2.placement), coalesce(f0.customer, f1.customer, f2.customer)
  from public.camera_devices d
  left join app_private.cos_mhelp_unit_link l on upper(l.unit_key) = upper(d.unit_key)
  left join app_private.cos_mhelp_field_list f0 on f0.mhelp_product_id = l.mhelp_product_id::text
  left join app_private.cos_mhelp_field_list f1 on f1.mhelp_product_id = d.mhelp_product_id
  left join lateral (select f.placement, f.customer from app_private.cos_mhelp_field_list f
                     where upper(regexp_replace(f.unit_number, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(d.unit_key, '[^A-Za-z0-9]', '', 'g'))
                     order by f.refreshed_at desc nulls last limit 1) f2 on true
  where d.id = p_camera
  limit 1;
$$;

create or replace function public.cos_sd_targets_v1(p_day date, p_limit integer default 40)
returns table (camera_device_id bigint, unit_key text, camera text, serial text, host text, port integer, placement text, customer text)
language sql security definer set search_path = public, app_private as $$
  with cams as (
    select d.id, d.unit_key, d.device_name, d.device_serial,
           replace(coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)), '/32', '') as host,
           (split_part(d.source_metadata->>'localIp', '.', 4))::int * 100 as port
    from public.camera_devices d
    where d.device_model ilike 'ALI-%' and d.activation_state is distinct from 'deactivated'
      and d.unit_key is not null and d.source_metadata->>'localIp' ~ '\.(14|15|16|17)$'
  ), placed as (
    select c.*, pl.placement, pl.customer from cams c left join lateral app_private.cos_camera_place_v1(c.id) pl on true
  )
  select p.id, p.unit_key, p.device_name, p.device_serial, p.host, p.port, p.placement, p.customer
  from placed p
  left join app_private.sd_check_results r on r.day = p_day and r.camera_device_id = p.id
  where p.host ~ '^\d{1,3}(\.\d{1,3}){3}$'
    and (r.camera_device_id is null or (not r.reached and r.attempts < 2 and r.checked_at < now() - interval '20 minutes'))
  order by (p.placement = 'FIELD') desc nulls last, r.camera_device_id nulls first, p.unit_key, p.port
  limit greatest(1, least(p_limit, 2000));
$$;

create or replace function public.cos_wall_read_v1()
returns table (camera_device_id bigint, unit_key text, camera text, placement text, customer text, taken_at timestamptz, tried_at timestamptz, ok boolean, error text)
language sql security definer set search_path = public, app_private as $$
  select d.id, d.unit_key, d.device_name, pl.placement, pl.customer, w.taken_at, w.tried_at, coalesce(w.ok, false), w.error
  from public.camera_devices d
  left join app_private.camera_wall w on w.camera_device_id = d.id
  left join lateral app_private.cos_camera_place_v1(d.id) pl on true
  where d.device_model ilike 'ALI-%' and d.activation_state is distinct from 'deactivated' and d.unit_key is not null
  order by d.unit_key, d.source_metadata->>'localIp', d.id;
$$;

alter table app_private.sd_check_results drop constraint if exists sd_check_results_verdict_check;
alter table app_private.sd_check_results add constraint sd_check_results_verdict_check check (verdict in ('red','amber','green','grey','offline'));

create or replace function public.cos_sd_report_v1(p_day date default null)
returns jsonb language sql security definer set search_path = public, app_private as $$
  with d as (select coalesce(p_day, (select max(day) from app_private.sd_check_results)) as day),
  rows as (
    select r.* from app_private.sd_check_results r, d where r.day = d.day
  )
  select jsonb_build_object(
    'day', (select day from d),
    'checkedAt', (select max(checked_at) from rows),
    'counts', jsonb_build_object(
      'red', (select count(*) from rows where verdict = 'red'),
      'amber', (select count(*) from rows where verdict = 'amber'),
      'offline', (select count(*) from rows where verdict = 'offline'),
      'green', (select count(*) from rows where verdict = 'green'),
      'grey', (select count(*) from rows where verdict = 'grey'),
      -- never tried yet (a camera waiting for its second try already has its first result)
      'notChecked', (select count(*) from public.cos_sd_targets_v1((select day from d), 2000) t where not exists (select 1 from rows x where x.camera_device_id = t.camera_device_id)) ),
    'mailed', (select to_jsonb(m) - 'counts' from app_private.sd_check_mail m, d where m.day = d.day),
    'cameras', coalesce((select jsonb_agg(jsonb_build_object(
        'id', camera_device_id, 'unit', unit_key, 'camera', camera, 'placement', placement, 'customer', customer,
        'verdict', verdict, 'reason', reason, 'reached', reached, 'error', error, 'recordedS', recorded_s, 'segments', segments,
        'motion', motion_events, 'weekOld', week_old, 'sdNum', sd_num, 'sdStatus', sd_status, 'totalMb', total_mb, 'freeMb', free_mb,
        'at', checked_at)
      order by array_position(array['red','offline','amber','grey','green'], verdict), (placement = 'FIELD') desc nulls last, unit_key, camera) from rows), '[]'::jsonb)
  );
$$;

-- The saved results of the last week take the new place answer, and their unreached cameras the new result.
with pl as (select r.day, r.camera_device_id, p.placement, p.customer from app_private.sd_check_results r
            cross join lateral app_private.cos_camera_place_v1(r.camera_device_id) p where r.day > current_date - 8)
update app_private.sd_check_results r set placement = pl.placement, customer = coalesce(pl.customer, r.customer)
from pl where pl.day = r.day and pl.camera_device_id = r.camera_device_id and pl.placement is not null and pl.placement is distinct from r.placement;
update app_private.sd_check_results set verdict = 'offline',
  reason = 'Offline' || case when placement = 'FIELD' then ' in the field' else '' end || ': COS could not reach the camera' || case when error ~* 'refused' then ' (sign-in refused)' else ' (camera or router down)' end
where day > current_date - 8 and not reached and placement is distinct from 'SHOP';
update app_private.sd_check_results set verdict = 'grey', reason = 'In the shop · could not reach the camera'
where day > current_date - 8 and not reached and placement = 'SHOP';

-- Rollback: re-apply cos-sd-check-v1.sql's three functions and the camera-wall v1 read, then
--   update app_private.sd_check_results set verdict = 'grey' where verdict = 'offline';
--   alter table ... restore the check (red, amber, green, grey); drop function app_private.cos_camera_place_v1(bigint);
