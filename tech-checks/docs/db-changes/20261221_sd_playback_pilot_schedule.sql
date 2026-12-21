-- LIMITED pilot only; stop automatically after Dec 22 Central calendar date.
-- No fleet rollout, reporting change, email, or camera writes. Schedule four small
-- pilot slots/hour away from the SD followup at :27/:57. Claim controls identity,
-- one in flight, maximum two attempts/channel/day and one-hour cooldown.
create function public.cos_sd_playback_pilot_next_v1()
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare d date := (now() at time zone 'America/Chicago')::date-1; selected jsonb;
begin
 if d not between date '2026-12-20' and date '2026-12-21' then return null; end if;
 perform pg_advisory_xact_lock(421950,1);
 update app_private.sd_playback_pilot set state='unverified',completed_at=now(),evidence=jsonb_build_object('reason','worker_did_not_finish')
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
-- Add cron only after self-test and selection dry run; don't run the fleet.
