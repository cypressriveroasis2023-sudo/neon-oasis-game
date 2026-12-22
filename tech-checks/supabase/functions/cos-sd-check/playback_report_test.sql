begin;
create schema if not exists app_private;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create table app_private.sd_check_results(day date,camera_device_id bigint,audit jsonb);
create table app_private.sd_playback_pilot(id bigint,day date,camera_device_id bigint,channel int,unit_key text,camera text,serial text,product text,host text,index_checked_at timestamptz,started_at timestamptz,completed_at timestamptz,state text,evidence jsonb);
create function public.cos_sd_roster_v3(p_day date) returns table(camera_device_id bigint,unit_key text,camera text,kind text,serial text,product text,host text,hold text,placement text) language sql as $$
 select * from (values (1::bigint,'SPOTTER 221','Recorder','recorder','privateSerial','privateProduct','privateHost',null::text,'FIELD'),(2,'HELIOS 020','Cam 2','camera','privateSerial','privateProduct','privateHost',null,'FIELD'),(3,'HELIOS 007','Shop camera','camera','privateSerial','privateProduct','privateHost',null,'SHOP')) t;
$$;
insert into app_private.sd_check_results values ('2026-12-20',1,'{"channels":[{"n":1},{"n":2}],"unknown":[{"n":3}]}');
insert into app_private.sd_playback_pilot values
 (1,'2026-12-20',1,1,'SPOTTER 221','Recorder','privateSerial','privateProduct','privateHost',now(),now()-interval '2 hours',now(),'unverified','{"reason":"decoder_failed"}'),
 (2,'2026-12-20',1,1,'SPOTTER 221','Recorder','privateSerial','privateProduct','privateHost',now(),now()-interval '1 hour',now(),'verified','{"reason":"all_sample_frames_decoded","frames":150,"decoded":150,"seconds":4.967,"raw":"privateRaw"}'),
 (3,'2026-12-20',1,2,'SPOTTER 221','Recorder','differentSerial','privateProduct','privateHost',now(),now()-interval '1 hour',now(),'verified','{"reason":"all_sample_frames_decoded","frames":150,"decoded":150,"seconds":4.967}'),
 (4,'2026-12-20',2,0,'HELIOS 020','Cam 2','privateSerial','privateProduct','privateHost',now(),now()-interval '1 hour',now(),'no_index','{"reason":"verified_empty_recording_index"}');
\ir ../../../docs/db-changes/20261221_sd_playback_report.sql
do $$ declare r jsonb; begin
 -- Test runner clock may predate this fixed pilot. Date gate is exercised in
 -- production against the actual completed recording day, not faked in SQL.
 if (now() at time zone 'America/Chicago')::date>date '2026-12-20' then
  r:=public.cos_sd_playback_report_v1('2026-12-20');
  if jsonb_array_length(r->'rows')<>4 or r::text like '%private%' or r::text like '%differentSerial%' or r::text like '%Shop camera%' then raise exception 'scope or sensitive output error'; end if;
  if (select count(*) from jsonb_array_elements(r->'rows') j where j->>'state'='verified')<>1 or
     (select count(*) from jsonb_array_elements(r->'rows') j where j->>'reason'='assignment_changed')<>1 or
     (select count(*) from jsonb_array_elements(r->'rows') j where j->>'state'='not_tested')<>1 then raise exception 'incorrect report classification'; end if;
 end if;
 if has_function_privilege('anon','public.cos_sd_playback_report_v1(date)','execute') or has_function_privilege('authenticated','public.cos_sd_playback_report_v1(date)','execute') or not has_function_privilege('service_role','public.cos_sd_playback_report_v1(date)','execute') then raise exception 'RPC privilege error';end if;
 if public.cos_sd_playback_report_v1('2026-12-19')->>'scope'<>'not_scheduled' then raise exception 'unexpected pilot day';end if;
end $$;
rollback;
