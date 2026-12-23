-- Private pilot ledger. Does not change existing SD collection, mail, recording or schedules.
-- Only service role may claim/complete; only yesterday Central, six named pilot units.
create table app_private.sd_playback_pilot (
 id bigint generated always as identity primary key,
 day date not null, camera_device_id bigint not null, channel integer not null,
 unit_key text not null, camera text not null, serial text, product text, host text,
 index_checked_at timestamptz, started_at timestamptz not null default now(),
 completed_at timestamptz, state text not null, evidence jsonb not null default '{}',
 constraint sd_playback_pilot_state check (state in ('claimed','verified','unverified','no_index'))
);
create index sd_playback_pilot_lookup on app_private.sd_playback_pilot(day,camera_device_id,channel,started_at desc);
alter table app_private.sd_playback_pilot enable row level security;
revoke all on app_private.sd_playback_pilot from public,anon,authenticated;
revoke all on sequence app_private.sd_playback_pilot_id_seq from public,anon,authenticated;
create function public.cos_sd_playback_pilot_claim_v1(p_day date,p_id bigint,p_channel integer)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare t record; r app_private.sd_check_results%rowtype; c bigint; prior int; latest timestamptz;
 state text:='claimed'; why text; rec_s integer;
begin
 if p_day is distinct from (now() at time zone 'America/Chicago')::date-1 or p_channel is null or p_channel<0 or p_channel>32 then
  return jsonb_build_object('state','held','reason','not_current_pilot_day');
 end if;
 perform pg_advisory_xact_lock(421950,1);
 if exists(select from app_private.sd_playback_pilot a where a.state='claimed' and a.started_at>now()-interval '4 minutes') then
  return jsonb_build_object('state','busy','reason','pilot_in_flight');
 end if;
 select * into t from public.cos_sd_roster_v3(p_day) x where x.camera_device_id=p_id and x.placement='FIELD'
  and x.unit_key in ('HELIOS 007','HELIOS 020','RANGER 022','SPOTTER 204','SPOTTER 221','SPOTTER 268');
 if not found then return jsonb_build_object('state','held','reason','not_pilot_target'); end if;
 if exists(select from app_private.sd_followup_attempts f where f.host=t.host and f.completed_at is null and f.started_at>now()-interval '4 minutes') then
  return jsonb_build_object('state','busy','reason','sd_followup_in_flight');
 end if;
 select count(*),max(started_at) into prior,latest from app_private.sd_playback_pilot
 where day=p_day and camera_device_id=p_id and channel=p_channel;
 if prior>=2 or latest>now()-interval '60 minutes' or exists(
   select from app_private.sd_playback_pilot a where a.day=p_day and a.camera_device_id=p_id and a.channel=p_channel
   and (a.state in ('verified','no_index') or evidence->>'reason' in ('access_refused','live_identity_unverified'))) then
  return jsonb_build_object('state','held','reason','pilot_retry_limit');
 end if;
 select * into r from app_private.sd_check_results where day=p_day and camera_device_id=p_id;
 if t.hold is not null or t.serial is null or t.product is null then state:='unverified'; why:='identity_hold';
 elsif t.kind='camera' and p_channel<>0 then return jsonb_build_object('state','held','reason','invalid_channel');
 elsif not coalesce(r.reached and r.audit->>'serial'=t.serial and r.audit->>'product'=t.product,false) then
  state:='unverified'; why:='recording_index_unverified';
 elsif t.kind='recorder' then
  select (x->>'rec')::integer into rec_s from jsonb_array_elements(case when jsonb_typeof(r.audit->'channels')='array' then r.audit->'channels' else '[]'::jsonb end) x
    where (x->>'n')::integer=p_channel;
  if rec_s is null then state:='unverified'; why:='channel_index_unverified'; end if;
 else
  rec_s:=r.recorded_s;
 end if;
 if state='claimed' then
  if rec_s is null then state:='unverified';why:='recording_index_unverified';
  elsif rec_s=0 then state:='no_index';why:='verified_empty_recording_index';
  elsif t.provider is distinct from 'online' or t.seen_at is null or t.seen_at<now()-interval '30 minutes' then state:='unverified';why:='provider_unverified';
  end if;
 end if;
 insert into app_private.sd_playback_pilot(day,camera_device_id,channel,unit_key,camera,serial,product,host,index_checked_at,state,completed_at,evidence)
 values(p_day,p_id,p_channel,t.unit_key,t.camera,t.serial,t.product,t.host,r.checked_at,state,
 case when state<>'claimed' then now() end,case when why is not null then jsonb_build_object('reason',why) else '{}'::jsonb end) returning id into c;
 if state<>'claimed' then return jsonb_build_object('state',state,'reason',why); end if;
 return jsonb_build_object('state',state,'claim',c,'attempt',prior+1,'target',to_jsonb(t));
end $fn$;
create function public.cos_sd_playback_pilot_finish_v1(p_claim bigint,p_evidence jsonb)
returns text language plpgsql security definer set search_path='' as $fn$
declare a app_private.sd_playback_pilot%rowtype; t record; r app_private.sd_check_results%rowtype; s text;
begin
 select * into a from app_private.sd_playback_pilot where id=p_claim for update;
 if not found then return 'unverified'; end if;
 if a.state<>'claimed' then return a.state; end if;
 select * into t from public.cos_sd_roster_v3(a.day) where camera_device_id=a.camera_device_id;
 select * into r from app_private.sd_check_results where day=a.day and camera_device_id=a.camera_device_id;
 s:='unverified';
 if a.started_at<now()-interval '4 minutes' or t.placement is distinct from 'FIELD' or t.hold is not null or
 t.serial is distinct from a.serial or t.product is distinct from a.product or t.host is distinct from a.host
 or r.checked_at is distinct from a.index_checked_at then p_evidence:='{"reason":"claim_or_assignment_changed"}';
 elsif p_evidence->>'state'='verified' and (p_evidence->>'seconds')::numeric between 4.5 and 5.75
 and (p_evidence->>'frames')::integer>=6 and (p_evidence->>'decoded')::integer=(p_evidence->>'frames')::integer
 and p_evidence->>'strict'='true' and (p_evidence->>'bytes')::integer between 1 and 6291456 and p_evidence->>'reason'='all_sample_frames_decoded' then s:='verified';
 end if;
 update app_private.sd_playback_pilot set state=s,completed_at=now(),evidence=p_evidence where id=p_claim;
 return s;
end $fn$;
revoke all on function public.cos_sd_playback_pilot_claim_v1(date,bigint,integer),public.cos_sd_playback_pilot_finish_v1(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.cos_sd_playback_pilot_claim_v1(date,bigint,integer),public.cos_sd_playback_pilot_finish_v1(bigint,jsonb) to service_role;
