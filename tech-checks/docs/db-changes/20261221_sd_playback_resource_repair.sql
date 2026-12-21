-- Keep pilot progress even if the edge worker is terminated. No camera or schedule changes.
create function public.cos_sd_playback_pilot_progress_v1(p_claim bigint,p_stage text,p_evidence jsonb)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare clean jsonb;
begin
 if p_stage is null or p_stage not in ('transfer','decode') then return false; end if;
 clean:=jsonb_build_object('stage',p_stage);
 if p_stage='decode' then
   if coalesce(p_evidence->>'codec','') not in ('H.264','H.265') or
      coalesce(p_evidence->>'bytes','') !~ '^[0-9]{1,7}$' or (p_evidence->>'bytes')::int not between 1 and 6291456 or
      coalesce(p_evidence->>'width','') !~ '^[0-9]{1,4}$' or (p_evidence->>'width')::int not between 1 and 4096 or
      coalesce(p_evidence->>'height','') !~ '^[0-9]{1,4}$' or (p_evidence->>'height')::int not between 1 and 4096 or
      coalesce(p_evidence->>'frames','') !~ '^[0-9]{1,4}$' or (p_evidence->>'frames')::int not between 1 and 1000 or
      coalesce(p_evidence->>'seconds','') !~ '^[0-9]{1,8}(\.[0-9]{1,3})?$' or
      coalesce(p_evidence->>'transfer_ms','') !~ '^[0-9]{1,6}$'
   then return false; end if;
   clean:=clean||jsonb_build_object('codec',p_evidence->>'codec','bytes',(p_evidence->>'bytes')::int,
   'width',(p_evidence->>'width')::int,'height',(p_evidence->>'height')::int,'frames',(p_evidence->>'frames')::int,
   'seconds',(p_evidence->>'seconds')::numeric,'transfer_ms',(p_evidence->>'transfer_ms')::int);
 end if;
 update app_private.sd_playback_pilot set evidence=clean where id=p_claim and state='claimed' and started_at>now()-interval '4 minutes';
 return found;
end $fn$;
revoke all on function public.cos_sd_playback_pilot_progress_v1(bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.cos_sd_playback_pilot_progress_v1(bigint,text,jsonb) to service_role;
create or replace function public.cos_sd_playback_pilot_next_v1()
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare d date := (now() at time zone 'America/Chicago')::date-1; selected jsonb;
begin
 if d not between date '2026-12-20' and date '2026-12-21' then return null; end if;
 perform pg_advisory_xact_lock(421950,1);
 update app_private.sd_playback_pilot set state='unverified',completed_at=now(),evidence=coalesce(evidence,'{}'::jsonb)||jsonb_build_object('reason','worker_did_not_finish')
 where state='claimed' and started_at<=now()-interval '4 minutes';
 if exists(select from app_private.sd_playback_pilot where state='claimed') then return null; end if;
 with eligible as (
  select t.camera_device_id,t.kind,t.host,r.audit
  from public.cos_sd_roster_v3(d) t
  left join app_private.sd_check_results r on r.day=d and r.camera_device_id=t.camera_device_id
  where t.placement='FIELD' and t.unit_key in ('HELIOS 007','HELIOS 020','RANGER 022','SPOTTER 204','SPOTTER 221','SPOTTER 268')
 ), targets as (
  select e.camera_device_id,e.host,c.channel
  from eligible e
  cross join lateral (
   select distinct (j->>'n')::integer as channel from jsonb_array_elements(
    case when jsonb_typeof(e.audit->'channels')='array' then e.audit->'channels' else '[]'::jsonb end ||
    case when jsonb_typeof(e.audit->'unknown')='array' then e.audit->'unknown' else '[]'::jsonb end
   ) j where e.kind='recorder' and j->>'n' ~ '^[0-9]{1,2}$' and (j->>'n')::integer between 1 and 32
   union select 0 where e.kind<>'recorder' or (
     not exists(select from jsonb_array_elements(case when jsonb_typeof(e.audit->'channels')='array' then e.audit->'channels' else '[]'::jsonb end))
     and not exists(select from jsonb_array_elements(case when jsonb_typeof(e.audit->'unknown')='array' then e.audit->'unknown' else '[]'::jsonb end)))
  ) c
 )
 select jsonb_build_object('action','probe','day',d,'id',t.camera_device_id,'channel',t.channel)
 into selected from targets t
 left join lateral(
  select count(*) n,max(started_at) last_start,
   bool_or(state in ('verified','no_index') or evidence->>'reason' in ('access_refused','live_identity_unverified')) terminal
  from app_private.sd_playback_pilot a where a.day=d and a.camera_device_id=t.camera_device_id and a.channel=t.channel
 ) a on true
 where a.n<2 and not coalesce(a.terminal,false) and (a.last_start is null or a.last_start<=now()-interval '60 minutes')
 and not exists(select from app_private.sd_followup_attempts f where f.host=t.host and f.completed_at is null and f.started_at>now()-interval '4 minutes')
 order by a.n,a.last_start nulls first,t.camera_device_id,t.channel limit 1;
 return selected;
end $fn$;
revoke all on function public.cos_sd_playback_pilot_next_v1() from public,anon,authenticated;
grant execute on function public.cos_sd_playback_pilot_next_v1() to service_role;
