-- Integration test for an empty, disposable Postgres 17 database ONLY.
-- Run from this directory with psql -X -v ON_ERROR_STOP=1 -f roster_test.sql
begin;
create role anon;
create role authenticated;
create role service_role;
create schema app_private;
create table app_private.sd_check_results(
day date, camera_device_id bigint, unit_key text, camera text, placement text, customer text, checked_at timestamp with time zone,
attempts integer default 1, reached boolean, error text, sd_num integer, sd_status integer, total_mb bigint, free_mb bigint,
recorded_s integer, segments integer, motion_events integer, week_old boolean, verdict text, reason text, days_held numeric,
oldest_at timestamp with time zone, gaps jsonb, primary key (day,camera_device_id));
create table public.camera_devices(id bigint, unit_key text,device_name text,device_serial text,source_metadata jsonb,public_ip inet,
device_model text,source_status text,source_last_seen_at timestamptz,mhelp_product_id text,activation_state text);
create table app_private.cos_mhelp_unit_link(unit_key text,mhelp_product_id text);
create table app_private.cos_mhelp_field_list(mhelp_product_id text,placement text,customer text);
create table public.holiday_schedule_baselines(id bigint,camera_device_id bigint,port int,host text,baseline_captured_at timestamptz,baseline_verified boolean);

CREATE OR REPLACE FUNCTION public.cos_sd_save_v1(p_day date, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app_private'
AS $function$
declare n int;
begin
  insert into app_private.sd_check_results as t (day, camera_device_id, unit_key, camera, placement, customer, checked_at, reached, error,
      sd_num, sd_status, total_mb, free_mb, recorded_s, segments, motion_events, week_old, verdict, reason, days_held, oldest_at, gaps)
  select p_day, (r->>'camera_device_id')::bigint, r->>'unit_key', r->>'camera', r->>'placement', r->>'customer', now(),
         (r->>'reached')::boolean, r->>'error', (r->>'sd_num')::int, (r->>'sd_status')::int, (r->>'total_mb')::bigint, (r->>'free_mb')::bigint,
         (r->>'recorded_s')::int, (r->>'segments')::int, (r->>'motion_events')::int, (r->>'week_old')::boolean, r->>'verdict', r->>'reason',
         (r->>'days_held')::numeric, (r->>'oldest_at')::timestamptz,
         case when jsonb_typeof(r->'gaps') = 'array' then r->'gaps' end
  from jsonb_array_elements(p_rows) r
  on conflict (day, camera_device_id) do update set
    checked_at = excluded.checked_at, attempts = t.attempts + 1, reached = excluded.reached, error = excluded.error,
    sd_num = excluded.sd_num, sd_status = excluded.sd_status, total_mb = excluded.total_mb, free_mb = excluded.free_mb,
    recorded_s = excluded.recorded_s, segments = excluded.segments, motion_events = excluded.motion_events,
    week_old = excluded.week_old, verdict = excluded.verdict, reason = excluded.reason, placement = excluded.placement, customer = excluded.customer,
    days_held = coalesce(excluded.days_held, case when excluded.reached then null else t.days_held end),
    oldest_at = coalesce(excluded.oldest_at, case when excluded.reached then null else t.oldest_at end),
    gaps = coalesce(excluded.gaps, case when excluded.reached then null else t.gaps end);
  get diagnostics n = row_count;
  return n;
end $function$
;

\ir ../../../docs/db-changes/20261220_sd_verified_roster.sql
insert into app_private.cos_mhelp_field_list values('A1','FIELD','Test');
insert into public.camera_devices(id,unit_key,device_name,device_serial,source_metadata,public_ip,device_model,mhelp_product_id)
 values (1,'Unit','Test camera','ABC','{"localIp":"192.168.1.14"}','192.0.2.2','ALI-PB','A1'),
        (2,'Recorder','Test NVR','DEF','{"localIp":"192.168.1.24"}','192.0.2.3','ALI-NR','A1'),
        (3,'Unlinked','Hold','GHI','{}','192.0.2.4','ALI-TEST',null);
insert into public.holiday_schedule_baselines values(1,2,81,'192.0.2.3',now(),true);
do $test$
begin
 assert not has_function_privilege('anon','public.cos_sd_roster_v3(date)','EXECUTE');
 assert not has_function_privilege('authenticated','public.cos_sd_roster_v3(date)','EXECUTE');
 assert has_function_privilege('service_role','public.cos_sd_roster_v3(date)','EXECUTE');
 assert (select count(*)=2 from public.cos_sd_roster_v3(current_date) where retry and hold is null);
 assert (select kind='recorder' and port=81 from public.cos_sd_roster_v3(current_date) where camera_device_id=2);
 assert (select hold is not null from public.cos_sd_roster_v3(current_date) where camera_device_id=3);
 perform public.cos_sd_save_v1(current_date, '[{"camera_device_id":1,"unit_key":"Unit","camera":"Test","placement":"FIELD","reached":false,"error":"Request timed out","verdict":"amber","audit":{"serial":"ABC","product":"A1"}}]');
 assert (select not retry and audit->>'serial'='ABC' from public.cos_sd_roster_v3(current_date) where camera_device_id=1);
 update app_private.sd_check_results set checked_at=now()-interval '21 minutes';
 assert (select retry from public.cos_sd_roster_v3(current_date) where camera_device_id=1);
 update app_private.sd_check_results set error='login refused; not retried';
 assert (select not retry from public.cos_sd_roster_v3(current_date) where camera_device_id=1);
 perform public.cos_sd_save_v1(current_date, '[{"camera_device_id":1,"unit_key":"Unit","camera":"Test","placement":"FIELD","reached":true,"recorded_s":86394,"verdict":"green","audit":{"serial":"ABC","product":"A1","channels":[]}}]');
 assert (select attempts=2 and not retry and audit->>'product'='A1' from public.cos_sd_roster_v3(current_date) where camera_device_id=1);
end $test$;
\ir followup_test.sql
rollback;
