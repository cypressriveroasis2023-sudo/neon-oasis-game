-- Tech Check. Only service-role wall callers may claim automated pictures.
-- The private scope starts disabled. A pilot may be bound to one verified A#.
create table app_private.cos_picture_scope (
 singleton boolean primary key default true check(singleton),
 pilot text, enabled boolean not null default false
);
insert into app_private.cos_picture_scope default values;
create table app_private.cos_picture_lease (
 device bigint not null, port integer not null, requested timestamptz not null,
 primary key(device,port)
);
alter table app_private.cos_picture_scope enable row level security;
alter table app_private.cos_picture_lease enable row level security;
revoke all on app_private.cos_picture_scope,app_private.cos_picture_lease from public,anon,authenticated;

create view app_private.cos_picture_av_field as
with active as (
 select d.*,count(*) over(partition by d.public_ip) as owners,
 count(*) over(partition by d.unit_key) as devices
 from public.camera_devices d where d.activation_state='active'
 and (d.device_model='Sniper' or d.device_type='CAMV')
), links as (
 select l.*,count(*) over(partition by l.unit_key) as units,count(*) over(partition by l.mhelp_product_id) as claims
 from app_private.cos_mhelp_unit_link l
)
select d.id,d.unit_key,host(d.public_ip) as public_ip,l.mhelp_product_id as pid
from active d join links l on l.unit_key=d.unit_key
join app_private.cos_mhelp_field_list f on f.mhelp_product_id=l.mhelp_product_id
cross join app_private.cos_pulse_scope s
where d.owners=1 and d.devices=1 and l.units=1 and l.claims=1
 and d.monitoring_enabled and not coalesce(d.do_not_use,false)
 and d.last_probe_online_at>now()-interval '2 hours'
 and family(d.public_ip)=4 and d.source='2026_unit_tracker'
 and (d.mhelp_product_id is null or d.mhelp_product_id=l.mhelp_product_id)
 and f.placement='FIELD' and f.lifecycle='UNFLAGGED' and f.hold_reason is null
 and f.refreshed_at>now()-interval '24 hours' and not (l.mhelp_product_id=any(s.held));
revoke all on app_private.cos_picture_av_field from public,anon,authenticated;

create function public.cos_wall_av_field_v1()
returns table(id bigint,unit_key text,public_ip text)
language sql stable security definer set search_path='' as $$
 select a.id,a.unit_key,a.public_ip from app_private.cos_picture_av_field a
 order by a.id
$$;

-- An automatic card read only requests an individually selected Field camera.
-- A second viewer can reuse an image already taken in this interval.
create function public.cos_wall_card_claim_v1(p_device bigint,p_port integer,p_pid text)
returns text language plpgsql security definer set search_path='' as $$
declare last_pic timestamptz; last_try timestamptz; failure text;
begin
 if p_pid is null or p_pid !~ '^[0-9]+$' or not exists (
   select from app_private.cos_picture_scope where enabled or pilot=p_pid
 ) then return 'denied'; end if;
 if p_port=0 then
  if not exists(select from app_private.cos_pulse_targets t where t.id=p_device and t.pid=p_pid)
   then return 'denied'; end if;
  select w.taken_at,w.tried_at,w.error into last_pic,last_try,failure
  from app_private.camera_wall w where w.camera_device_id=p_device;
  if failure ilike '%password%' and last_try>now()-interval '6 hours' then return 'paused'; end if;
 elsif p_port in (1400,1500,1600,1700,1800,1900) then
  if not exists(select from app_private.cos_picture_av_field a where a.id=p_device and a.pid=p_pid)
   then return 'denied'; end if;
  select o.updated_at into last_pic from storage.objects o
   where o.bucket_id='camera-wall' and o.name='avigilon/'||p_device||'-'||p_port||'.jpg';
  if last_pic is null then return 'denied'; end if;
 else return 'denied'; end if;
 if last_pic>now()-interval '45 seconds' then return 'saved'; end if;
 insert into app_private.cos_picture_lease as l values(p_device,p_port,clock_timestamp())
 on conflict (device,port) do update set requested=excluded.requested
 where l.requested<excluded.requested-interval '45 seconds';
 return case when found then 'capture' else 'busy' end;
end $$;

-- Stagger the fleet. Limit each small batch to one camera per router.
-- Order by oldest attempt, including failed attempts, to avoid starving other sites.
create function public.cos_wall_batch_v1(p_limit integer default 8)
returns table(camera_device_id bigint,unit_key text,camera text,host text,port integer,snap_path text)
language plpgsql security definer set search_path='' as $$
begin
 if not pg_try_advisory_xact_lock(923206041) then return; end if;
 return query
 with available as materialized (
  select t.id,t.unit,t.name,t.ip,t.socket,
   coalesce(w.snap_path,case when d.device_model ilike 'ALI-NR%' then '/unicast/c1/s1/live' end) as path,
   w.tried_at, row_number() over(partition by t.ip order by w.tried_at nulls first,t.id) as pick
  from app_private.cos_pulse_targets t join public.camera_devices d on d.id=t.id
  cross join app_private.cos_picture_scope s
  left join app_private.camera_wall w on w.camera_device_id=t.id
  left join app_private.cos_pulse_latest x on x.id=t.id and x.binding=t.binding
  left join app_private.cos_picture_lease l on l.device=t.id and l.port=0
  where (s.enabled or t.pid=s.pilot) and d.device_model ilike 'ALI-%'
   and not coalesce(x.observed>now()-interval '150 seconds' and x.direct is false
     and x.star='offline' and x.misses=2,false)
   and (w.tried_at is null or w.tried_at<=now()-
    case when w.error ilike '%password%' then interval '6 hours' else interval '14 minutes 50 seconds' end)
   and (l.requested is null or l.requested<now()-interval '90 seconds')
 ), chosen as materialized (
  select a.* from available a where a.pick=1 order by a.tried_at nulls first,a.id
  limit least(8,greatest(1,p_limit))
 ), claimed as (
  insert into app_private.cos_picture_lease as b(device,port,requested)
  select c.id,0,clock_timestamp() from chosen c
  on conflict on constraint cos_picture_lease_pkey do update set requested=excluded.requested
  where b.requested<excluded.requested-interval '90 seconds'
  returning b.device
 )
 select c.id,c.unit,c.name,c.ip,c.socket,c.path from chosen c join claimed l on l.device=c.id;
end $$;
revoke all on function public.cos_wall_batch_v1(integer),public.cos_wall_av_field_v1(),public.cos_wall_card_claim_v1(bigint,integer,text) from public,anon,authenticated;
grant execute on function public.cos_wall_batch_v1(integer),public.cos_wall_av_field_v1(),public.cos_wall_card_claim_v1(bigint,integer,text) to service_role;
-- Rollback by disabling both scope values, removing the new timer and restoring the
-- original wall entry point and cron commands. Existing photos and incident clips remain.

-- Apply after deploying cos-camera-wall with rotate and the card claim checks.
-- Only change the picture tasks. Retain the existing pre-outage clip checks.
do $activate$
declare x record; av bigint;
begin
 select * into strict x from cron.job where jobname='cos-camera-wall-run' and active
   and schedule='26,31,56 0-6,11-23 * * *' and position('{"action":"run"}' in command)>0;
 select jobid into strict av from cron.job where jobname='cos-camera-wall-avigilon' and active
   and schedule='11,41 0-6,11-23 * * *';
 if exists(select 1 from cron.job where jobname='cos-camera-field-pictures') then
   raise exception 'Picture scheduler already exists';
 end if;
 perform cron.alter_job(x.jobid, command:=replace(x.command,'{"action":"run"}','{"action":"drops"}'));
 perform cron.alter_job(av,schedule:='2,17,32,47 * * * *');
 perform cron.schedule('cos-camera-field-pictures','12 seconds',$job$
  select net.http_post(
    url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-wall?forceFunctionRegion=us-east-1',
    headers:=jsonb_build_object('Content-Type','application/json','x-region','us-east-1',
      'x-camera-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')),
    body:='{"action":"rotate"}'::jsonb,timeout_milliseconds:=60000)
  where exists(select 1 from app_private.cos_picture_scope where enabled);
 $job$);
 update app_private.cos_picture_scope set enabled=true,pilot=null where singleton;
 if not found then raise exception 'Missing picture scope'; end if;
end $activate$;

-- Rollback schedule before restoring the prior wall loader pinned at afec4b1b161235084b4b42ea914a2b31cdb7a4ca.
-- update app_private.cos_picture_scope set enabled=false,pilot=null;
-- select cron.unschedule('cos-camera-field-pictures');
-- select cron.alter_job(jobid,command:=replace(command,'{"action":"drops"}','{"action":"run"}')) from cron.job where jobname='cos-camera-wall-run';
-- select cron.alter_job(jobid,schedule:='11,41 0-6,11-23 * * *') from cron.job where jobname='cos-camera-wall-avigilon';
-- After retiring all dependent code, remove the three RPCs, the new private view and the two new private tables.
