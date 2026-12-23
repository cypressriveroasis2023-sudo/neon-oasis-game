-- Tech Check. The card confirms a specific camera and offer. Only the server
-- can reserve the one permitted Cloud Upgrade request or record a result.
-- Rollback after draining jobs: see 20261215_firmware.md.
create table app_private.firmware_jobs (
  id uuid primary key default gen_random_uuid(),
  batch uuid not null, position integer not null, unit text not null,
  camera_id bigint not null, camera text not null, model text not null, serial text not null,
  version text not null, latest text not null, observed text,
  by_user uuid not null, by_email text not null,
  state text not null default 'queued' check (state in
    ('queued','checking','starting','downloading','installing','restarting','verifying','done','failed','held','timeout')),
  percent integer check (percent between 0 and 100), note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  started_at timestamptz, finished_at timestamptz,
  lease uuid, lease_until timestamptz, due_at timestamptz not null default now(),
  unique(batch,position),
  check (state <> 'done' or (started_at is not null and observed is not null and observed=latest and latest<>version)),
  check ((finished_at is not null) = (state in ('done','failed','held','timeout')))
);
alter table app_private.firmware_jobs enable row level security;
revoke all on app_private.firmware_jobs from public,anon,authenticated;
create unique index fw_active_camera on app_private.firmware_jobs(camera_id) where finished_at is null;
create unique index fw_active_serial on app_private.firmware_jobs(serial) where finished_at is null;
create unique index fw_running_unit on app_private.firmware_jobs(unit) where finished_at is null and state <> 'queued';
create index fw_pending on app_private.firmware_jobs(unit,position,due_at) where finished_at is null;
create index fw_recent on app_private.firmware_jobs(updated_at desc);

-- Only trust an active physical IPC, with a unique, exact serial binding.
create function app_private.fw_ready_v1(p_camera bigint,p_unit text,p_model text,p_serial text,p_user uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.profiles where user_id=p_user and active and archived_at is null and role in ('owner','it'))
   and exists(select 1 from public.camera_devices d
     where d.id=p_camera and d.unit_key=p_unit and d.device_type='IPC'
       and d.activation_state='active' and d.do_not_use is not true
       and d.device_serial=p_serial and d.device_model=p_model and length(trim(p_serial))>=6
       and p_model like 'ALI-%' and p_model !~ '^ALI-(NR|HR)'
       and d.source_metadata->>'identityStatus'='verified'
       and d.source_metadata->>'matchedBy'='device_serial'
       and d.source_metadata->>'resourceSerial'=p_serial
       and d.source_metadata->>'deviceModel'=p_model
       and not exists(select from public.camera_devices x where x.id<>p_camera and x.activation_state='active' and x.device_serial=p_serial))
$$;
revoke all on function app_private.fw_ready_v1 from public,anon,authenticated;

create function public.cos_fw_enqueue_v1(p_unit text,p_cameras jsonb,p_user uuid,p_email text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 b uuid:=gen_random_uuid(); c jsonb; n integer:=0;
begin
 if nullif(trim(p_unit),'') is null or jsonb_typeof(p_cameras) is distinct from 'array'
   or jsonb_array_length(p_cameras) not between 1 and 8 then raise exception 'invalid batch'; end if;
 perform pg_advisory_xact_lock(hashtextextended('fw:'||p_unit,0));
 if exists(select from app_private.firmware_jobs where unit=p_unit and finished_at is null)
   then raise exception 'unit busy'; end if;
 for c in select value from jsonb_array_elements(p_cameras) loop
   n:=n+1;
   if not app_private.fw_ready_v1((c->>'id')::bigint,p_unit,c->>'model',c->>'serial',p_user)
     or nullif(c->>'version','') is null or nullif(c->>'latest','') is null
     or c->>'version'=c->>'latest' then raise exception 'identity or offer changed'; end if;
   insert into app_private.firmware_jobs(batch,position,unit,camera_id,camera,model,serial,version,latest,by_user,by_email)
     select b,n,p_unit,d.id,d.device_name,d.device_model,d.device_serial,c->>'version',c->>'latest',p_user,left(coalesce(p_email,''),200)
     from public.camera_devices d where d.id=(c->>'id')::bigint and d.unit_key=p_unit
       and d.device_serial=c->>'serial' and d.device_model=c->>'model';
   if not found then raise exception 'identity changed'; end if;
 end loop;
 return (select jsonb_agg(to_jsonb(j) order by position) from app_private.firmware_jobs j where batch=b);
end $$;

create function public.cos_fw_list_v1()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(j) order by (j.finished_at is null) desc,j.created_at desc,j.position),'[]'::jsonb)
 from (
   select * from app_private.firmware_jobs where finished_at is null
   union all
   (select * from app_private.firmware_jobs where finished_at>=now()-interval '7 days' order by updated_at desc limit 100)
 ) j
$$;

-- A lost checking lease can check again. With started_at set, all later
-- workers can only read the camera, even if the PUT response was lost.
create function public.cos_fw_claim_v1()
returns jsonb language sql security definer set search_path='' as $$
 with due as (
   select j.id from app_private.firmware_jobs j
   where j.finished_at is null and j.due_at<=now() and (j.lease_until is null or j.lease_until<=now())
     and not exists(select 1 from app_private.firmware_jobs earlier
       where earlier.unit=j.unit and earlier.finished_at is null and earlier.position<j.position)
   order by j.due_at,j.created_at limit 4 for update of j skip locked
 ), picked as (
   update app_private.firmware_jobs j set
     lease=gen_random_uuid(),lease_until=now()+interval '110 seconds',
     state=case when j.state='queued' then 'checking' else j.state end,
     updated_at=case when j.state='queued' then now() else j.updated_at end
   from due where j.id=due.id returning j.*
 )
 select coalesce(jsonb_agg(to_jsonb(picked)),'[]'::jsonb) from picked
$$;

create function public.cos_fw_progress_v1(p_id uuid,p_lease uuid,p_state text,p_note text,p_observed text,p_percent integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare
 j app_private.firmware_jobs; launching boolean:=p_state='starting';
 terminal boolean:=p_state in ('done','failed','held','timeout');
begin
 select * into j from app_private.firmware_jobs where id=p_id and lease=p_lease
   and finished_at is null and lease_until>clock_timestamp() for update;
 if not found or p_state in ('queued','checking') then return false; end if;
 if launching then
   if j.started_at is not null or j.state<>'checking' or j.created_at<now()-interval '2 hours'
      or j.lease_until<clock_timestamp()+interval '25 seconds'
      or not app_private.fw_ready_v1(j.camera_id,j.unit,j.model,j.serial,j.by_user)
      or p_observed is distinct from j.version then return false; end if;
 elsif j.started_at is null and p_state<>'held' then return false;
 elsif p_state='done' and p_observed is distinct from j.latest then return false;
 end if;
 update app_private.firmware_jobs set
   state=p_state,note=left(p_note,300),percent=case when p_state='downloading' then p_percent end,
   observed=coalesce(p_observed,observed),updated_at=now(),
   started_at=case when launching then now() else started_at end,
   finished_at=case when terminal then now() end,
   lease=case when launching then lease end,lease_until=case when launching then lease_until end,
   due_at=now()+interval '10 seconds'
 where id=p_id;
 if launching or (terminal and j.started_at is not null) then
   perform public.cos_cam_setting_log_v1(jsonb_build_object(
     'camera_device_id',j.camera_id,'unit_key',j.unit,'camera',j.camera,'setting','Firmware update',
     'before',jsonb_build_object('version',j.version),'sent',jsonb_build_object('cloud',true,'target',j.latest,'job',j.id),
     'after',case when terminal then jsonb_build_object('version',p_observed,'result',p_state) end,
     'ok',launching or p_state='done','answer',coalesce(p_note,p_state),'by_user',j.by_user,'by_email',j.by_email));
 end if;
 -- Require a verified success before another camera on this unit goes offline.
 if terminal and p_state<>'done' then
   update app_private.firmware_jobs set state='held',finished_at=now(),updated_at=now(),
     note='Not started. Check the previous camera on this unit before updating the others.'
   where batch=j.batch and state='queued';
 end if;
 return true;
end $$;
revoke all on function public.cos_fw_enqueue_v1, public.cos_fw_list_v1, public.cos_fw_claim_v1, public.cos_fw_progress_v1 from public,anon,authenticated;
grant execute on function public.cos_fw_enqueue_v1, public.cos_fw_list_v1, public.cos_fw_claim_v1, public.cos_fw_progress_v1 to service_role;
