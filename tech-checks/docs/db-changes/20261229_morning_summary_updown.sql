-- COS morning summary reads the kept up/down record (James Martin, 29 Dec 2026, 7:13 PM CT: "A").
-- Why: cron job 69 cos-outage-history was unscheduled at 3:35 PM CT when James kept #1093's record, so
-- app_private.camera_outages stopped at 3:34 PM and the summary would have listed units already back (Spotter 247, 305).
-- One function; only the open_now part changed. Same output keys. A down camera not read for 24 h is left out, as before.
-- `before` = COS never saw it up since the record began, so the start time comes from cos_overnight_compute, as before.
-- Rollback: run the cos_morning_summary_v1 definition in 20261229_morning_summary.sql
--   (that one needs cos_outage_tick_v1 running every minute again).
create or replace function public.cos_morning_summary_v1() returns jsonb
language sql stable security definer set search_path='' as $$
  with over as (select x from jsonb_array_elements(app_private.cos_overnight_compute(24)->'items') x),
  open_now as (
    select d.unit_key, count(*) n, min(l.at) since,
           bool_or(not exists (select 1 from app_private.camera_updown u where u.camera_device_id=l.camera_device_id and u.state='up')) before
      from app_private.camera_updown_last l
      join public.camera_devices d on d.id=l.camera_device_id
      left join app_private.cos_pulse_latest p on p.id=d.id
      left join public.camera_health_current h on h.camera_device_id=d.id
     where l.state='down' and d.unit_key is not null and d.activation_state='active' and coalesce(d.organization,'')<>'root'
       and greatest(p.observed, h.checked_at) > now() - interval '24 hours'
     group by d.unit_key),
  every as (
    select n.unit_key, n.n, case when n.before then coalesce((select (x->>'downSince')::timestamptz from over where x->>'unitKey'=n.unit_key limit 1), n.since) else n.since end since
      from open_now n
    union all
    select x->>'unitKey', (x->>'down')::int, (x->>'downSince')::timestamptz from over
     where x->>'unitKey' not in (select unit_key from open_now)),
  placed as (
    select e.*, f.placement, f.customer, f.source_address address,
      (select count(*) from public.camera_devices d where d.unit_key=e.unit_key and d.activation_state='active' and coalesce(d.organization,'')<>'root') total,
      (select r.current_status from public.camera_unit_routers r where r.unit_key=e.unit_key order by r.updated_at desc limit 1) router
    from every e
    left join lateral (
      select f.* from app_private.cos_mhelp_unit_link l
        join app_private.cos_mhelp_field_list f on f.mhelp_product_id::text=l.mhelp_product_id::text
       where regexp_replace(upper(l.unit_key),'[^A-Z0-9]','','g')=regexp_replace(upper(e.unit_key),'[^A-Z0-9]','','g') limit 1) f on true),
  field as (select * from placed where coalesce(placement,'')<>'SHOP' and unit_key not ilike '% - shop')
  select jsonb_build_object(
    'enabled', coalesce((select enabled from public.cos_ai_switch where feature='morning_summary'), false),
    'units', coalesce((select jsonb_agg(jsonb_build_object('unit',unit_key,'cameras',n,'total',total,'since',since,'router',router,'customer',customer,'address',address) order by since desc nulls last) from field), '[]'::jsonb),
    'shop', (select count(*) from placed) - (select count(*) from field),
    'targets', coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth))
      from public.push_subscriptions s where s.enabled and s.user_id='e4abc521-1ef3-45a6-9829-b87faff78210'), '[]'::jsonb));
$$;
