-- Tech Check. Read-only projections for the investigation worker. No credentials,
-- login metadata, contact data, IP addresses, signed media URLs or raw payloads.
-- Roll back with DROP FUNCTION public.cos_investigation_roster_v1(bigint,bigint),
-- public.cos_investigation_records_v1(bigint[],bigint,bigint).
create or replace function public.cos_investigation_roster_v1(p_begin bigint,p_end bigint)
returns jsonb language sql stable security definer set search_path='' as $roster$
with win as (
  select to_timestamp(p_begin) b, to_timestamp(p_end) e
  where p_begin>1700000000 and p_end>p_begin and p_end-p_begin<=259200 and p_end<=extract(epoch from now())+60
), pairs as materialized (
  -- A# identity is exact in both directions, including conflicting links to Shop.
  select unit_key, mhelp_product_id pid from app_private.cos_mhelp_unit_link
  union
  select unit_key, mhelp_product_id from public.camera_devices
  where nullif(btrim(mhelp_product_id),'') is not null and nullif(btrim(unit_key),'') is not null
), bindings as (
  select *, count(*) over(partition by pid) per_id, count(*) over(partition by unit_key) per_unit
  from pairs
), roster as (
  select f.customer, f.source_address address, b.unit_key unit,
    h.site_label label, h.created_at assigned, w.watchful_name alias,
    case when w.confirmed and w.matched_at<=win.b then w.watchful_project_id end project,
    -- placement_observed_at in the refreshed mHelp list is a poll time, not a move.
    -- Require a dated site roster, an explicit tracked move to this field assignment
    -- or a dated outage on this exact customer and street. Reject intervening moves.
    case
      when f.hold_reason is not null or f.lifecycle is distinct from 'UNFLAGGED'
        or b.per_id<>1 or b.per_unit<>1 then 'Unresolved product identity'
      when f.refreshed_at is null or f.refreshed_at<now()-interval '24 hours'
        or nullif(btrim(f.customer),'') is null or nullif(btrim(f.source_address),'') is null then 'No current site confirmation'
      when l.linked_at is null or l.linked_at>win.b then 'No dated product link'
      when u.site_since>win.b or u.placement<>'FIELD' or exists (
        select 1 from public.camera_inventory_audit a where a.unit_key=b.unit_key and a.created_at>=win.b
          and a.action in ('MOVE_TO_ROOT','MOVE_TO_FIELD')) then 'Assignment changed'
      when h.id is null and u.site_since is null and not exists (
        select 1 from app_private.down_email_outages o where o.product_id=b.pid and o.started_at<=win.b
          and o.facts->>'customer'=f.customer and length(btrim(o.facts->>'site'))>=6
          and starts_with(lower(f.source_address),lower(o.facts->>'site'))
      ) then 'No dated site assignment'
      when d.id is null or d.activation_state is distinct from 'active' or d.do_not_use is true
        or d.created_at is null or d.created_at>win.b
        or (d.source='vigilant_control_center' and d.source_metadata->>'identityStatus' is distinct from 'verified')
        or exists (select 1 from app_private.cos_camera_identity_events e
          where e.camera_device_id=d.id and e.created_at>=win.b) then 'Camera identity unverified'
    end issue,
    d.id, d.device_name camera, d.source
  from win cross join app_private.cos_mhelp_field_list f
  join bindings b on b.pid=f.mhelp_product_id
  left join app_private.cos_mhelp_unit_link l on l.unit_key=b.unit_key and l.mhelp_product_id=b.pid
  left join app_private.down_email_units u on u.product_id=b.pid
  left join public.holiday_site_units h on h.unit_key=b.unit_key and h.created_at<=win.b
    and (u.site_since is null or u.site_since<=h.created_at)
  left join public.holiday_watchful_sites w on w.holiday_label=h.holiday_label and w.site_label=h.site_label
    and w.confirmed and w.matched_at<=win.b
  left join public.camera_devices d on d.unit_key=b.unit_key
  where f.placement='FIELD'
)
select coalesce(jsonb_agg(to_jsonb(r) order by r.unit,r.id),'[]'::jsonb) from roster r
$roster$;
revoke all on function public.cos_investigation_roster_v1(bigint,bigint) from public,anon,authenticated;
grant execute on function public.cos_investigation_roster_v1(bigint,bigint) to service_role;

create or replace function public.cos_investigation_records_v1(p_ids bigint[],p_begin bigint,p_end bigint)
returns jsonb language sql stable security definer set search_path='' as $records$
with win as (
  select to_timestamp(p_begin) b,to_timestamp(p_end) e
  where cardinality(p_ids) between 1 and 128 and p_begin>1700000000
    and p_end>p_begin and p_end-p_begin<=259200 and p_end<=extract(epoch from now())+60
), cameras as (
  select d.id,d.unit_key from public.camera_devices d,win where d.id=any(p_ids) and d.do_not_use is not true
), motion as (
  select d.id,greatest(p_begin,m.begin_unix) as "begin",least(p_end,m.end_unix) as "end"
  from cameras d join app_private.camera_motion m on d.id=m.camera_device_id and d.unit_key=m.unit_key
  where m.begin_unix<p_end and m.end_unix>p_begin and m.end_unix>m.begin_unix
  order by m.begin_unix,d.id limit 501
), clips as (
  -- Includes videos saved automatically before a disconnect by Camera Wall.
  select d.id,c.begin_unix as "begin",c.seconds,c.path from public.incident_review_clips c
  join cameras d on d.id=c.camera_device_id
  where c.begin_unix>=p_begin and c.begin_unix+c.seconds<=p_end and c.seconds>0 and c.bytes>0
  order by c.begin_unix,d.id limit 201
), health as (
  select d.id,h.observed_at as at,'camera '||h.status as status
  from cameras d join public.camera_health_history h on h.camera_device_id=d.id,win
  where h.observed_at>=win.b and h.observed_at<win.e
  union all
  select d.id,s.at,s.status from cameras d join app_private.camera_drop_clips c
    on d.id=c.camera_device_id and d.unit_key=c.unit_key
  cross join lateral (values (c.dropped_at,'camera drop recorded'),(c.back_at,'camera return recorded')) s(at,status),win
  where s.at>=win.b and s.at<win.e
), connectivity as (
  select d.unit_key as unit,h.at,h.online,lag(h.online) over(partition by d.unit_key order by h.at) previous
  from (select distinct unit_key from cameras) d
  join public.camera_unit_routers r using(unit_key)
  join inhand_private.signal_history h on h.serial=r.inhand_serial and h.unit_key=d.unit_key,win
  where h.at>=win.b and h.at<win.e and h.online is not null
)
select jsonb_build_object(
  'motion',coalesce((select jsonb_agg(m order by m."begin",m.id) from motion m),'[]'),
  'clips',coalesce((select jsonb_agg(c order by c."begin",c.id) from clips c),'[]'),
  'health',coalesce((select jsonb_agg(h order by h.at,h.id) from (select * from health order by at,id limit 501) h),'[]'),
  'routers',coalesce((select jsonb_agg(r order by r.at,r.unit) from
    (select unit,at,online from connectivity where previous is distinct from online order by at,unit limit 201) r),'[]')
) from win
$records$;
revoke all on function public.cos_investigation_records_v1(bigint[],bigint,bigint) from public,anon,authenticated;
grant execute on function public.cos_investigation_records_v1(bigint[],bigint,bigint) to service_role;
