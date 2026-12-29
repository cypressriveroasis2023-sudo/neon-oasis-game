-- COS morning summary (James Martin, 29 Dec 2026: "phone notifications and a email"). Sent to the Owner only.
-- Off: update public.cos_ai_switch set enabled=false where feature='morning_summary';
-- Rollback: select cron.unschedule('cos-morning-summary'); drop function public.cos_morning_summary_v1();
--   drop function public.cos_morning_summary_claim_v1(date); drop function public.cos_morning_summary_finish_v1(date,text,integer);
--   drop table app_private.morning_summary_sends;
create table if not exists app_private.morning_summary_sends(
  day date primary key, claimed_at timestamptz not null default now(), email_state text, pushed integer);
alter table app_private.morning_summary_sends enable row level security;

create or replace function public.cos_morning_summary_v1() returns jsonb
language sql stable security definer set search_path='' as $$
  with over as (select x from jsonb_array_elements(app_private.cos_overnight_compute(24)->'items') x),
  open_now as (
    select o.unit_key, count(*) n, min(o.down_at) since, bool_or(o.before_record) before
      from app_private.camera_outages o where o.up_at is null and o.closed_how is null group by o.unit_key),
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
create or replace function public.cos_morning_summary_claim_v1(p_day date) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  insert into app_private.morning_summary_sends(day) values (p_day) on conflict do nothing;
  return found;
end $$;
create or replace function public.cos_morning_summary_finish_v1(p_day date, p_email text, p_pushed integer) returns void
language sql security definer set search_path='' as $$
  update app_private.morning_summary_sends set email_state=p_email, pushed=p_pushed where day=p_day;
$$;
revoke all on function public.cos_morning_summary_v1() from public, anon, authenticated;
revoke all on function public.cos_morning_summary_claim_v1(date) from public, anon, authenticated;
revoke all on function public.cos_morning_summary_finish_v1(date,text,integer) from public, anon, authenticated;
grant execute on function public.cos_morning_summary_v1() to service_role;
grant execute on function public.cos_morning_summary_claim_v1(date) to service_role;
grant execute on function public.cos_morning_summary_finish_v1(date,text,integer) to service_role;
