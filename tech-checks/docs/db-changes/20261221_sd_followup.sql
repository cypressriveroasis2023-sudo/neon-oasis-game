-- Automated SD rechecks: private evidence ledger and bounded claims.
-- Apply before deploying worker; enable schedule only after worker smoke test.
-- Rollback: unschedule cos-sd-followup, deploy previous worker. Keep audit history.
create table app_private.sd_followup_attempts (
 id bigint generated always as identity primary key,
 day date not null, camera_device_id bigint not null,
 host text not null, serial text not null, product text not null,
 started_at timestamptz not null default now(), completed_at timestamptz,
 prior_result jsonb, result jsonb, outcome text
);
create index sd_followup_day_device on app_private.sd_followup_attempts(day,camera_device_id,started_at desc);
alter table app_private.sd_followup_attempts enable row level security;
revoke all on app_private.sd_followup_attempts from public,anon,authenticated;
revoke all on sequence app_private.sd_followup_attempts_id_seq from public,anon,authenticated;

create function public.cos_sd_followup_claim_v1(p_day date,p_limit integer default 6)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare picked jsonb;
begin
 if p_day is distinct from (now() at time zone 'America/Chicago')::date-1 then return '[]'::jsonb; end if;
 perform pg_advisory_xact_lock(421950,1);
 -- No more than one batch at a time, one camera per cellular link.
 if exists (select 1 from app_private.sd_followup_attempts where day=p_day
   and completed_at is null and started_at>now()-interval '4 minutes') then return '[]'::jsonb; end if;
 with candidates as (
  select t.*,to_jsonb(r) prior_result,
   case when r.recorded_s=0 then 0 when r.camera_device_id is null or not r.reached then 1
     when r.sd_num>0 and r.sd_status is distinct from 3 then 2
     when r.sd_num=0 then 4 else 3 end priority
  from public.cos_sd_roster_v3(p_day) t
  left join app_private.sd_check_results r on r.day=p_day and r.camera_device_id=t.camera_device_id
  left join lateral (
    select count(*) n,max(started_at) last_start,
     bool_or(outcome in ('saved','preserved','superseded','assignment_changed')
        or coalesce(result->>'error','') ~* 'login refused|serial mismatch|HTTP 40[13]|invalid connection') terminal
     from app_private.sd_followup_attempts f where f.day=p_day and f.camera_device_id=t.camera_device_id
  ) f on true
  where t.placement='FIELD' and t.hold is null and t.provider='online'
    and t.seen_at between now()-interval '30 minutes' and now()+interval '1 minute'
    and (r.checked_at is null or r.checked_at<now()-interval '20 minutes')
    and coalesce(r.error,'') !~* 'login refused|serial mismatch|HTTP 40[13]|invalid connection'
    and (r.camera_device_id is null or not r.reached or r.recorded_s is null
       or r.audit is null and r.verdict in ('red','amber')
       or r.sd_num is null or r.sd_num=0 or r.sd_status is distinct from 3
       or extract(epoch from ((p_day+1)::timestamp at time zone 'America/Chicago')-(p_day::timestamp at time zone 'America/Chicago'))-r.recorded_s>=600
       or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(r.gaps)='array' then r.gaps else '[]'::jsonb end) g
          where case when jsonb_typeof(g)='array' and jsonb_typeof(g->0)='number' and jsonb_typeof(g->1)='number'
          then (g->>1)::numeric-(g->>0)::numeric>=600 else false end))
    and f.n<2 and not coalesce(f.terminal,false)
    and (f.last_start is null or f.last_start<now()-interval '60 minutes')
 ), one_per_host as (
  select distinct on (host) * from candidates order by host,priority,attempted_at nulls first,camera_device_id
 ), batch as (
  select * from one_per_host order by priority,attempted_at nulls first,camera_device_id limit greatest(0,least(coalesce(p_limit,6),6))
 ), claimed as (
  insert into app_private.sd_followup_attempts(day,camera_device_id,host,serial,product,prior_result)
  select p_day,camera_device_id,host,serial,product,prior_result from batch returning id,camera_device_id
 )
 select coalesce(jsonb_agg((to_jsonb(b)-'prior_result'-'priority')||jsonb_build_object('followup_id',c.id)),'[]'::jsonb)
 into picked from batch b join claimed c using(camera_device_id);
 return picked;
end $fn$;

create function public.cos_sd_followup_save_v1(p_id bigint,p_row jsonb)
returns text language plpgsql security definer set search_path='' as $fn$
declare a app_private.sd_followup_attempts%rowtype; t record; r app_private.sd_check_results%rowtype; state text;
 verified boolean; complete boolean;
begin
 select * into a from app_private.sd_followup_attempts where id=p_id for update;
 if not found then raise exception 'Invalid SD claim'; end if;
 if a.completed_at is not null then return a.outcome; end if;
 if a.started_at<now()-interval '4 minutes' then return 'expired'; end if;
 select * into t from public.cos_sd_roster_v3(a.day) where camera_device_id=a.camera_device_id;
 if t.camera_device_id is null or t.hold is not null or t.placement is distinct from 'FIELD'
    or t.serial is distinct from a.serial or t.product is distinct from a.product or t.host is distinct from a.host
    or (p_row->>'camera_device_id')::bigint is distinct from a.camera_device_id
    or p_row#>>'{audit,serial}' is distinct from a.serial or p_row#>>'{audit,product}' is distinct from a.product then
  state:='assignment_changed';
 else
  select * into r from app_private.sd_check_results where day=a.day and camera_device_id=a.camera_device_id for update;
  verified:=coalesce(r.reached and r.recorded_s is not null and r.audit->>'serial'=a.serial and r.audit->>'product'=a.product,false);
  complete:=coalesce((p_row->>'reached')::boolean and p_row->>'recorded_s' is not null,false);
  if r.checked_at>a.started_at then state:='superseded';
  elsif verified and (not complete or (p_row->>'recorded_s')::integer<r.recorded_s
    or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(r.audit->'channels')='array' then r.audit->'channels' else '[]'::jsonb end) old_ch
      where not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(p_row#>'{audit,channels}')='array' then p_row#>'{audit,channels}' else '[]'::jsonb end) new_ch
        where new_ch->>'n'=old_ch->>'n' and (new_ch->>'rec')::integer >= (old_ch->>'rec')::integer))) then
   -- An index can shrink due to retention or an incomplete later response. Keep earlier verified evidence, retain new audit.
   state:=case when complete then 'preserved' else 'retry_failed' end;
   update app_private.sd_check_results set audit=audit||jsonb_build_object('followup',jsonb_build_object('state',state,'at',now()))
    where day=a.day and camera_device_id=a.camera_device_id;
  else
   state:=case when complete then 'saved' else 'retry_failed' end;
   p_row:=jsonb_set(p_row,'{audit,followup}',jsonb_build_object('state',state,'at',now()),true);
   perform public.cos_sd_save_v1(a.day,jsonb_build_array(p_row));
  end if;
 end if;
 update app_private.sd_followup_attempts set completed_at=now(),result=p_row,outcome=state where id=a.id;
 return state;
end $fn$;
revoke all on function public.cos_sd_followup_claim_v1(date,integer),public.cos_sd_followup_save_v1(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.cos_sd_followup_claim_v1(date,integer),public.cos_sd_followup_save_v1(bigint,jsonb) to service_role;
