-- Current exact field roster safety net; independent of the disabled legacy customer mailer.
-- Read only. Does not change camera health, inventory, schedules, or send external notices.
-- Security: owner/IT Edge route calls service_role only. Technical misses remain coverage exceptions.
create or replace function public.cos_field_coverage_v1()
returns jsonb language sql stable security definer set search_path='' as $$
with f as (
 select f.*, count(*) over(partition by mhelp_product_id) pc from app_private.cos_mhelp_field_list f
 where placement='FIELD' and lifecycle='UNFLAGGED' and category not in ('Solar Stand 72','Stand','Solar Pole 72','Solar Skid 144','Wall-E') and mhelp_product_id not in ('1713914','2036036')
), l as (select l.*,count(*) over(partition by mhelp_product_id) pc,count(*) over(partition by unit_key) uc from app_private.cos_mhelp_unit_link l),
d as (select f.mhelp_product_id,f.unit_number,f.customer,f.category,f.hold_reason,f.refreshed_at, l.unit_key, f.pc as roster_claims,l.pc as link_claims,l.uc as unit_claims, d.id,d.device_name,d.source,d.activation_state,d.monitoring_enabled,d.do_not_use,d.source_status,d.source_last_seen_at,d.last_online_at,d.source_metadata->>'identityStatus' as identity_status,
 c.overall_status,c.checked_at,c.confirmed_outage,p.observed,p.direct,p.star,p.misses,w.taken_at,w.tried_at,w.ok,
 r.reported_status as router_status,r.status_observed_at as router_at
 from f left join l on f.mhelp_product_id=l.mhelp_product_id left join public.camera_devices d on d.unit_key=l.unit_key and (d.mhelp_product_id is null or d.mhelp_product_id=f.mhelp_product_id)
 left join public.camera_health_current c on c.camera_device_id=d.id left join app_private.cos_pulse_targets t on t.id=d.id and t.pid=f.mhelp_product_id left join app_private.cos_pulse_latest p on p.id=t.id and p.binding=t.binding
 left join app_private.camera_wall w on w.camera_device_id=d.id left join public.camera_unit_routers r on r.unit_key=l.unit_key),
a as (select mhelp_product_id,unit_number,customer,category,hold_reason,refreshed_at,unit_key,roster_claims,link_claims,unit_claims,
 count(distinct id) as rows,count(distinct id) filter(where activation_state='active' and monitoring_enabled and not coalesce(do_not_use,false)) as active,
 count(distinct id) filter(where activation_state='active' and monitoring_enabled and not coalesce(do_not_use,false) and source='vigilant_control_center' and identity_status='verified' and source_status='offline' and source_last_seen_at>now()-interval '20 min' and (last_online_at is null or last_online_at<now()-interval '30 min') and not(coalesce(taken_at>now()-interval '15 min' and ok,false))) as provider_without_recent_frame,
 count(distinct id) filter(where activation_state='active' and monitoring_enabled and not coalesce(do_not_use,false) and source='vigilant_control_center' and observed>now()-interval '5 min' and direct=false and star='offline' and misses>=2) as pulse_confirmed,
 count(distinct id) filter(where activation_state='active' and monitoring_enabled and not coalesce(do_not_use,false) and source='vigilant_control_center' and identity_status='verified' and source_status='offline' and source_last_seen_at>now()-interval '20 min' and taken_at>now()-interval '15 min' and ok) as provider_conflict,
 count(distinct id) filter(where activation_state='active' and monitoring_enabled and not coalesce(do_not_use,false) and source='vigilant_control_center' and (source_last_seen_at is null or source_last_seen_at<now()-interval '20 min') and (observed is null or observed<now()-interval '5 min') and (taken_at is null or taken_at<now()-interval '30 min')) as stale,
 count(distinct id) filter(where activation_state='active' and monitoring_enabled and not coalesce(do_not_use,false) and source='reconeyez' and overall_status='offline' and confirmed_outage) as recon_offline,
 count(distinct id) filter(where activation_state='active' and monitoring_enabled and not coalesce(do_not_use,false) and source='reconeyez' and (checked_at is null or checked_at<now()-interval '3 hours')) as recon_stale,
 count(distinct id) filter(where activation_state='active' and monitoring_enabled and not coalesce(do_not_use,false) and source='vigilant_control_center' and (source_status is null or source_status='unknown') and (observed is null or observed<now()-interval '5 minutes' or direct is null) and (taken_at is null or taken_at<now()-interval '30 minutes')) as source_unknown,
 coalesce(jsonb_agg(distinct jsonb_build_object('id',id,'name',device_name,'source',source,'provider',source_status,
   'provider_at',source_last_seen_at,'last_provider_online',last_online_at,'pulse_at',observed,'direct',direct,
   'misses',misses,'picture_at',taken_at,'picture_ok',ok,'health_at',checked_at,'health',overall_status))
   filter(where id is not null and activation_state='active' and monitoring_enabled and not coalesce(do_not_use,false)
      and ((source='vigilant_control_center' and (source_status is distinct from 'online' or (observed is null or observed<now()-interval '5 min')))
      or (source='reconeyez' and (overall_status is distinct from 'online' or checked_at<now()-interval '3 hours')))),'[]'::jsonb) as affected_details,
 max(source_last_seen_at) latest_provider,max(last_online_at) latest_provider_online,max(observed) latest_pulse,max(taken_at) latest_picture,max(router_at) latest_router, max(router_status) router_status
 from d group by 1,2,3,4,5,6,7,8,9,10
), states as(select *,case when (refreshed_at is null or refreshed_at<now()-interval '24 hours' or refreshed_at>now()+interval '1 minute') then 'roster_stale' when hold_reason is not null or roster_claims<>1 or coalesce(link_claims,0)<>1 or coalesce(unit_claims,0)<>1 then 'identity_or_link_hold' when active=0 then 'no_active_camera_feed' when pulse_confirmed=active then 'confirmed_all_repeated_miss' when pulse_confirmed>0 then 'confirmed_partial_repeated_miss' when provider_without_recent_frame>0 then 'provider_offline_no_recent_picture' when recon_offline>0 then 'recon_provider_offline' when recon_stale>0 then 'recon_evidence_stale' when stale>0 or source_unknown>0 then 'evidence_stale' when provider_conflict>0 then 'provider_disagreement_picture_available' else 'no_exception_from_this_guard' end as state from a)
select jsonb_build_object('contract','COS_FIELD_COVERAGE_V1','at',now(),'total',count(*),'counts', (select jsonb_object_agg(state,n) from (select state,count(*) n from states group by 1)x),'exceptions',coalesce(jsonb_agg(to_jsonb(states) order by state,unit_number) filter(where state<>'no_exception_from_this_guard'),'[]'::jsonb)) from states;
$$;
revoke all on function public.cos_field_coverage_v1() from public,anon,authenticated;
grant execute on function public.cos_field_coverage_v1() to service_role;


-- Durable, independent monitoring ledger. Store only status metadata; no credentials or pictures.
-- Do not turn on the legacy customer mailer. Activate approved pg_cron scan only after release review.
create table app_private.cos_field_coverage_scan_state (
  singleton boolean primary key default true check(singleton),
  checked_at timestamptz, good_at timestamptz, last_total integer,
  state text not null default 'not_started' check(state in ('not_started','ok','degraded')),
  counts jsonb not null default '{}'::jsonb
);
insert into app_private.cos_field_coverage_scan_state default values;
create table app_private.cos_field_coverage_incidents (
  id bigint generated always as identity primary key,
  product_id text not null check(product_id ~ '^[1-9][0-9]{0,14}$'),
  state text not null,
  opened_at timestamptz not null,
  last_seen_at timestamptz not null,
  cleared_at timestamptz
);
create unique index cos_field_coverage_incidents_open on app_private.cos_field_coverage_incidents(product_id,state) where cleared_at is null;
alter table app_private.cos_field_coverage_scan_state enable row level security;
alter table app_private.cos_field_coverage_incidents enable row level security;
revoke all on app_private.cos_field_coverage_scan_state,app_private.cos_field_coverage_incidents from public,anon,authenticated,service_role;

create function public.cos_field_coverage_scan_v1()
returns jsonb language plpgsql security definer set search_path='' as $$
declare j jsonb; at_ timestamptz; n integer; prior integer; changed integer; clear_ integer;
begin
 if not pg_try_advisory_xact_lock(1530262712) then return jsonb_build_object('ok',false,'busy',true); end if;
 j:=public.cos_field_coverage_v1();
 at_:=clock_timestamp(); n:=coalesce((j->>'total')::integer,0);
 select last_total into prior from app_private.cos_field_coverage_scan_state where singleton;
 -- No mass resolution from a partial or stale fleet read. Preserve the existing open incidents.
 if n=0 or (prior is not null and n<prior*0.8) or coalesce((j->'counts'->>'roster_stale')::integer,0)>0 then
   update app_private.cos_field_coverage_scan_state set checked_at=at_,state='degraded',counts=coalesce(j->'counts','{}'::jsonb) where singleton;
   return jsonb_build_object('ok',false,'degraded',true,'total',n);
 end if;
 insert into app_private.cos_field_coverage_incidents(product_id,state,opened_at,last_seen_at)
 select distinct v->>'mhelp_product_id',v->>'state',at_,at_
 from jsonb_array_elements(j->'exceptions') v
 on conflict(product_id,state) where cleared_at is null do update set last_seen_at=excluded.last_seen_at;
 get diagnostics changed=row_count;
 -- Cleared means no longer classified as that exception, not verified recovery or video proof.
 update app_private.cos_field_coverage_incidents i set cleared_at=at_
 where cleared_at is null and not exists(select 1 from jsonb_array_elements(j->'exceptions') v
    where v->>'mhelp_product_id'=i.product_id and v->>'state'=i.state);
 get diagnostics clear_=row_count;
 update app_private.cos_field_coverage_scan_state set checked_at=at_,good_at=at_,last_total=n,state='ok',counts=j->'counts' where singleton;
 delete from app_private.cos_field_coverage_incidents where cleared_at<at_-interval '90 days';
 return jsonb_build_object('ok',true,'total',n,'retained',changed,'cleared',clear_);
end $$;
revoke all on function public.cos_field_coverage_scan_v1() from public,anon,authenticated;
grant execute on function public.cos_field_coverage_scan_v1() to service_role;
create function public.cos_field_coverage_scan_status_v1()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('state',s.state,'checked_at',s.checked_at,'good_at',s.good_at,'last_total',s.last_total,
   'open',coalesce((select jsonb_agg(jsonb_build_object('pid',i.product_id,'state',i.state,'first_seen',i.opened_at,'last_seen',i.last_seen_at)) from app_private.cos_field_coverage_incidents i where cleared_at is null),'[]'::jsonb))
 from app_private.cos_field_coverage_scan_state s where singleton
$$;
revoke all on function public.cos_field_coverage_scan_status_v1() from public,anon,authenticated;
grant execute on function public.cos_field_coverage_scan_status_v1() to service_role;
-- Review: then schedule one scan every five minutes via authorized pg_cron in COS production.
-- select cron.schedule('cos-field-coverage-5min','*/5 * * * *','select public.cos_field_coverage_scan_v1()');
-- Rollback: unschedule that exact job; keep read-only evidence and legacy mailer unchanged.
