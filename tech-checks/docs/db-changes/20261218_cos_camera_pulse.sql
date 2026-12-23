-- Tech Check. Private evidence only. Install disabled, then bind a verified pilot and
-- widen the scope only after checking the results. No changes to alert sources.
create table app_private.cos_pulse_scope (
  singleton boolean primary key default true check(singleton),
  pilot text, fleet boolean not null default false, held text[] not null default '{}'
);
insert into app_private.cos_pulse_scope default values;
create table app_private.cos_pulse_latest (
  id bigint primary key, binding text not null, observed timestamptz not null,
  star text not null check (star in ('online','offline','unknown')), direct boolean,
  misses smallint not null, frame_at timestamptz
);
create table app_private.cos_pulse_locks (
  scope text primary key, last_start timestamptz not null
);
revoke all on app_private.cos_pulse_scope,app_private.cos_pulse_latest,app_private.cos_pulse_locks from public,anon,authenticated;
-- Fingerprint changes invalidate all the evidence, including the failure streak.
create view app_private.cos_pulse_targets as
with devices as (
  select d.*,count(*) over(partition by lower(trim(device_serial))) serials,
    count(*) over(partition by public_ip,source_metadata->>'localIp') sockets,
    count(*) over(partition by unit_key,source_metadata->>'localIp') ports
  from public.camera_devices d where d.source='vigilant_control_center' and d.activation_state='active'
), links as (
  select l.*,count(*) over(partition by mhelp_product_id) claims,
    count(*) over(partition by unit_key) units from app_private.cos_mhelp_unit_link l
)
select d.id,d.unit_key as unit,l.mhelp_product_id as pid,host(d.public_ip) ip,
  d.device_serial as serial, right(d.source_metadata->>'localIp',2)::int*100 as port,
  md5(concat_ws('|',d.id,d.unit_key,l.mhelp_product_id,d.device_serial,d.public_ip,
    d.source_metadata->>'localIp',d.connection_revision)) binding
from devices d join links l on d.unit_key=l.unit_key
join app_private.cos_mhelp_field_list f on f.mhelp_product_id=l.mhelp_product_id
cross join app_private.cos_pulse_scope s
where (s.fleet or s.pilot=l.mhelp_product_id) and not(l.mhelp_product_id=any(s.held))
 and f.placement='FIELD' and f.lifecycle='UNFLAGGED' and f.hold_reason is null
 and f.refreshed_at>now()-interval '24 hours'
 and l.claims=1 and l.units=1 and d.ports=1 and d.sockets=1 and d.serials=1
 and (d.mhelp_product_id is null or d.mhelp_product_id=l.mhelp_product_id)
 and d.monitoring_enabled and not coalesce(d.do_not_use,false)
 and d.source_metadata->>'identityStatus'='verified'
 and d.source_metadata->>'matchedBy'='device_serial'
 and trim(d.device_serial)<>'' and d.device_serial=d.source_metadata->>'resourceSerial'
 and family(d.public_ip)=4 and host(d.public_ip)=replace(d.source_metadata->>'publicIp','/32','')
 and d.source_metadata->>'localIp' ~ '^192[.]168[.]10[.]1[4-79]$';
revoke all on app_private.cos_pulse_targets from public,anon,authenticated;

create function public.cos_pulse_targets_v1(p_pid text, p_unit text)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('prior',case when x.direct and x.frame_at>now()-interval '5 minutes'
   and x.observed>now()-interval '150 seconds' then x.frame_at end) order by t.port,t.id),'[]'::jsonb)
 from app_private.cos_pulse_targets t left join app_private.cos_pulse_latest x on x.id=t.id and x.binding=t.binding
 where p_pid is null or (t.pid=p_pid and t.unit=p_unit)
$$;

create function public.cos_pulse_claim_v1(p_scope text,p_seconds integer)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 insert into app_private.cos_pulse_locks as l values(p_scope,clock_timestamp())
 on conflict(scope) do update set last_start=excluded.last_start
 where l.last_start<excluded.last_start-make_interval(secs=>p_seconds);
 return found;
end $$;

create function public.cos_pulse_save_v1(p_rows jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 insert into app_private.cos_pulse_latest as old(id,binding,observed,star,direct,misses,frame_at)
 select t.id,t.binding,r.at,r.star,r.direct,
   case when r.direct is false and r.star='offline' and proof.at is null then 1 else 0 end, proof.at
 from jsonb_to_recordset(p_rows) as r(id bigint,binding text,at timestamptz,star text,direct boolean,captured boolean)
 join app_private.cos_pulse_targets t on t.id=r.id and t.binding=r.binding
 left join app_private.camera_wall w on w.camera_device_id=t.id and w.ok and w.bytes>0
 left join app_private.cos_pulse_latest x on x.id=t.id and x.binding=t.binding
 cross join lateral (select case
    when w.taken_at between r.at and now() then w.taken_at
    when not r.captured and r.direct and x.direct and x.observed>r.at-interval '150 seconds'
      and x.frame_at=w.taken_at and x.frame_at>r.at-interval '5 minutes' then x.frame_at
    end as at) proof
 where r.at between now()-interval '120 seconds' and now()+interval '5 seconds'
 on conflict(id) do update set binding=excluded.binding,observed=excluded.observed,
 star=excluded.star,direct=excluded.direct,frame_at=excluded.frame_at,
 misses=case when old.binding=excluded.binding and excluded.misses=1 and old.misses>=1
   and excluded.observed-old.observed between interval '5 seconds' and interval '150 seconds'
   then 2 else excluded.misses end
 where excluded.observed>old.observed;
 get diagnostics n=row_count;
 return n;
end $$;

create function public.cos_pulse_read_v1(p_pid text)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'unit',t.unit,'pid',t.pid,'ip',t.ip,'port',t.port,
    'at',x.observed,'star',x.star,'direct',x.direct,'misses',x.misses,
    'frameAt',case when w.ok and w.bytes>0 and w.taken_at>=x.observed and w.taken_at<=now()
      then w.taken_at when w.ok and x.frame_at=w.taken_at then x.frame_at end)),'[]'::jsonb)
 from app_private.cos_pulse_targets t join app_private.cos_pulse_latest x on x.id=t.id and x.binding=t.binding
 left join app_private.camera_wall w on w.camera_device_id=t.id
 where x.observed>now()-interval '150 seconds' and (p_pid is null or t.pid=p_pid)
$$;
revoke all on function public.cos_pulse_targets_v1(text,text),public.cos_pulse_save_v1(jsonb),public.cos_pulse_claim_v1(text,integer),public.cos_pulse_read_v1(text) from public,anon,authenticated;
grant execute on function public.cos_pulse_targets_v1(text,text),public.cos_pulse_save_v1(jsonb),public.cos_pulse_claim_v1(text,integer),public.cos_pulse_read_v1(text) to service_role;
-- Rollback: unschedule cos-camera-pulse-60s, set fleet=false,pilot=null in the private scope,
-- restore previous client artifacts. Read and check then return no camera evidence.

-- Use the verified Camera Desk web port. The board still uses the camera's local slot.
create or replace view app_private.cos_pulse_targets as
with mapped as (
 select d.*, case when d.unit_key like 'RANGER %' and d.device_model like 'ALI-PT%'
    and count(*) over(partition by d.public_ip)=1 then 80
    else app_private.cos_camera_port_v1(d.id,d.source_metadata->>'localIp') end as endpoint
 from public.camera_devices d where d.source='vigilant_control_center' and d.activation_state='active'
 and d.source_metadata->>'localIp' ~ '^192[.]168[.]10[.][0-9]{1,3}$'
), devices as (
  select d.*,count(*) over(partition by lower(trim(device_serial))) serials,
    count(*) over(partition by public_ip,endpoint) sockets,
    count(*) over(partition by unit_key,source_metadata->>'localIp') ports
  from mapped d
), links as (
  select l.*,count(*) over(partition by mhelp_product_id) claims,
    count(*) over(partition by unit_key) units from app_private.cos_mhelp_unit_link l
)
select d.id,d.unit_key as unit,l.mhelp_product_id as pid,host(d.public_ip) ip,
  d.device_serial as serial, case when d.source_metadata->>'localIp' ~ '^192[.]168[.]10[.]1[4-79]$' then right(d.source_metadata->>'localIp',2)::int*100 else d.endpoint end as port,
  md5(concat_ws('|',d.id,d.unit_key,l.mhelp_product_id,d.device_serial,d.public_ip,
    d.source_metadata->>'localIp',d.connection_revision,d.endpoint)) binding,d.endpoint as socket,d.device_name as name
from devices d join links l on d.unit_key=l.unit_key
join app_private.cos_mhelp_field_list f on f.mhelp_product_id=l.mhelp_product_id
cross join app_private.cos_pulse_scope s
where (s.fleet or s.pilot=l.mhelp_product_id) and not(l.mhelp_product_id=any(s.held))
 and f.placement='FIELD' and f.lifecycle='UNFLAGGED' and f.hold_reason is null
 and f.refreshed_at>now()-interval '24 hours'
 and l.claims=1 and l.units=1 and d.ports=1 and d.sockets=1 and d.serials=1
 and (d.mhelp_product_id is null or d.mhelp_product_id=l.mhelp_product_id)
 and d.monitoring_enabled and not coalesce(d.do_not_use,false)
 and d.source_metadata->>'identityStatus'='verified'
 and d.source_metadata->>'matchedBy'='device_serial'
 and trim(d.device_serial)<>'' and d.device_serial=d.source_metadata->>'resourceSerial'
 and family(d.public_ip)=4 and host(d.public_ip)=replace(d.source_metadata->>'publicIp','/32','')
 and d.endpoint in (80,81,1400,1500,1600,1700,1900);
create or replace function public.cos_pulse_read_v1(p_pid text)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'socket',t.socket,'unit',t.unit,'pid',t.pid,'ip',t.ip,'port',t.port,
    'at',x.observed,'star',x.star,'direct',x.direct,'misses',x.misses,
    'frameAt',case when w.ok and w.bytes>0 and w.taken_at>=x.observed and w.taken_at<=now()
      then w.taken_at when w.ok and x.frame_at=w.taken_at then x.frame_at end)),'[]'::jsonb)
 from app_private.cos_pulse_targets t join app_private.cos_pulse_latest x on x.id=t.id and x.binding=t.binding
 left join app_private.camera_wall w on w.camera_device_id=t.id
 where x.observed>now()-interval '150 seconds' and (p_pid is null or t.pid=p_pid)
$$;

-- Enable after the exact-A# pilot succeeds. The existing worker checks the scheduler credential.
select cron.schedule('cos-camera-pulse-60s','* * * * *',$job$
select net.http_post(url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-pulse?forceFunctionRegion=us-east-1',
 headers:=jsonb_build_object('Content-Type','application/json','x-region','us-east-1',
 'x-camera-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')),
 body:='{"action":"run"}'::jsonb,timeout_milliseconds:=55000)
 where exists (select 1 from app_private.cos_pulse_scope where fleet);
$job$);
