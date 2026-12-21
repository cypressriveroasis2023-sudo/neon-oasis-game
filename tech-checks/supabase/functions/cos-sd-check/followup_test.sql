-- Appended to the disposable roster integration test before its rollback.
\ir ../../../docs/db-changes/20261221_sd_followup.sql
do $test$
declare d date := (now() at time zone 'America/Chicago')::date-1; claimed jsonb; id bigint; status text;
begin
 assert not has_function_privilege('anon','public.cos_sd_followup_claim_v1(date,integer)','EXECUTE');
 assert not has_function_privilege('authenticated','public.cos_sd_followup_save_v1(bigint,jsonb)','EXECUTE');
 assert has_function_privilege('service_role','public.cos_sd_followup_claim_v1(date,integer)','EXECUTE');
 update public.camera_devices set source_status='online',source_last_seen_at=now();
 perform public.cos_sd_save_v1(d,'[{"camera_device_id":1,"unit_key":"Unit","camera":"Test","placement":"FIELD","reached":true,"recorded_s":0,"sd_num":1,"sd_status":3,"total_mb":10000,"verdict":"red","audit":{"serial":"ABC","product":"A1"}},{"camera_device_id":2,"unit_key":"Recorder","camera":"NVR","placement":"FIELD","reached":false,"error":"login refused","verdict":"amber","audit":{"serial":"DEF","product":"A1"}}]');
 update app_private.sd_check_results set checked_at=now()-interval '21 minutes' where day=d;
 assert public.cos_sd_followup_claim_v1(d-1,6)='[]'::jsonb;
 claimed:=public.cos_sd_followup_claim_v1(d,6);
 assert jsonb_array_length(claimed)=1;
 assert claimed->0->>'camera_device_id'='1';
 id:=(claimed->0->>'followup_id')::bigint;
 assert public.cos_sd_followup_claim_v1(d,6)='[]'::jsonb;
 status:=public.cos_sd_followup_save_v1(id,'{"camera_device_id":1,"unit_key":"Unit","camera":"Test","placement":"FIELD","reached":false,"error":"Request timed out","verdict":"amber","audit":{"serial":"ABC","product":"A1"}}');
 assert status='retry_failed';
 assert (select reached and recorded_s=0 and audit#>>'{followup,state}'='retry_failed' from app_private.sd_check_results where day=d and camera_device_id=1);
 assert public.cos_sd_followup_claim_v1(d,6)='[]'::jsonb;
 update app_private.sd_followup_attempts set started_at=now()-interval '61 minutes' where day=d;
 claimed:=public.cos_sd_followup_claim_v1(d,6);
 assert jsonb_array_length(claimed)=1;
 id:=(claimed->0->>'followup_id')::bigint;
 status:=public.cos_sd_followup_save_v1(id,'{"camera_device_id":1,"unit_key":"Unit","camera":"Test","placement":"FIELD","reached":true,"recorded_s":86400,"sd_num":1,"sd_status":3,"total_mb":10000,"verdict":"green","audit":{"serial":"ABC","product":"A1"}}');
 assert status='saved';
 assert (select reached and recorded_s=86400 and audit#>>'{followup,state}'='saved' from app_private.sd_check_results where day=d and camera_device_id=1);
 assert public.cos_sd_followup_claim_v1(d,6)='[]'::jsonb;
 assert (select count(*)=2 from app_private.sd_followup_attempts where day=d and camera_device_id=1);
end $test$;
