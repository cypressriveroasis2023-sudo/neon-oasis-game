-- Run after 20261215_firmware_queue.sql. No device commands or health writes.
-- An observation is keyed by the physical camera, never by a display name.
create table app_private.firmware_inventory (
 camera_id bigint primary key references public.camera_devices(id) on delete cascade,
 model text not null, serial text not null, version text, verified_at timestamptz,
 retry_at timestamptz, job_id uuid,
 check ((version is null) = (verified_at is null))
);
alter table app_private.firmware_inventory enable row level security;
revoke all on app_private.firmware_inventory from public, anon, authenticated;

create function app_private.fw_identity_v1(p_camera bigint,p_unit text,p_model text,p_serial text)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.camera_devices d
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
revoke all on function app_private.fw_identity_v1 from public,anon,authenticated;

-- Called inside the same transaction as completion. Re-check identity under
-- the camera row lock, and ignore late card replies and superseded readings.
create function app_private.fw_store_v1(p_camera bigint,p_unit text,p_model text,p_serial text,
 p_version text,p_read_at timestamptz,p_job uuid)
returns boolean language plpgsql set search_path='' as $$
begin
 if p_read_at is null or p_version is null or length(p_version) not between 8 and 80
    or p_version !~ '^[A-Z]IPC[-A-Za-z0-9._]+$' then return false; end if;
 perform 1 from public.camera_devices where id=p_camera for update;
 if not found or not app_private.fw_identity_v1(p_camera,p_unit,p_model,p_serial) then return false; end if;
 if p_job is null and exists(select from app_private.firmware_jobs j where j.camera_id=p_camera
   and (j.finished_at is null or j.finished_at>=p_read_at)) then return false; end if;
 insert into app_private.firmware_inventory as i(camera_id,model,serial,version,verified_at,job_id)
   values(p_camera,p_model,p_serial,p_version,p_read_at,p_job)
 on conflict (camera_id) do update set model=excluded.model,serial=excluded.serial,
   version=excluded.version,verified_at=excluded.verified_at,retry_at=null,job_id=excluded.job_id
   where i.verified_at is null or i.verified_at<excluded.verified_at;
 if not found then return false; end if;
 update public.camera_devices set device_version=p_version
   where id=p_camera and device_version is distinct from p_version;
 return true;
end $$;
revoke all on function app_private.fw_store_v1 from public,anon,authenticated;

create function public.cos_fw_observe_v1(p_camera bigint,p_unit text,p_model text,p_serial text,
 p_version text,p_read_at timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_read_at is null or p_read_at<clock_timestamp()-interval '2 minutes'
   or p_read_at>clock_timestamp()+interval '5 seconds' then return false; end if;
 return app_private.fw_store_v1(p_camera,p_unit,p_model,p_serial,p_version,p_read_at,null);
end $$;
revoke all on function public.cos_fw_observe_v1 from public,anon,authenticated;
grant execute on function public.cos_fw_observe_v1 to service_role;

-- A CSV upload's import time is not the time the firmware was read.
create function app_private.fw_keep_verified_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare v text;
begin
 select version into v from app_private.firmware_inventory i
   where i.camera_id=old.id and i.serial=new.device_serial and i.model=new.device_model and verified_at is not null;
 if found then new.device_version:=v; end if;
 return new;
end $$;
revoke all on function app_private.fw_keep_verified_v1 from public,anon,authenticated;
create trigger fw_keep_verified_v1 before update of device_version,source_imported_at on public.camera_devices
 for each row when (new.source_imported_at is distinct from old.source_imported_at)
 execute function app_private.fw_keep_verified_v1();

create or replace function public.cos_fw_progress_v1(p_id uuid,p_lease uuid,p_state text,p_note text,p_observed text,p_percent integer)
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
 elsif p_state='done' then
   -- A second leased read must independently confirm the target build.
   if p_observed is distinct from j.latest or j.state<>'verifying' or j.observed is distinct from j.latest then
     return false;
   end if;
   if not app_private.fw_store_v1(j.camera_id,j.unit,j.model,j.serial,p_observed,now(),j.id) then
     p_state:='held';
     p_note:='Inventory identity changed during verification. Check the unit before continuing.';
   end if;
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

-- Backfill only the latest completed, verified job for an unchanged binding.
-- Older pre-queue receipts lack a serial. They require a fresh device read.
do $$
declare j app_private.firmware_jobs;
begin
 for j in select distinct on (camera_id) * from app_private.firmware_jobs
          order by camera_id,created_at desc loop
   if j.state='done' and j.observed=j.latest and exists (
     select from public.camera_devices d where d.id=j.camera_id and
       (d.device_version is null or d.device_version in (j.version,j.latest))) then
     perform app_private.fw_store_v1(j.camera_id,j.unit,j.model,j.serial,j.observed,j.finished_at,j.id);
   end if;
 end loop;
end $$;

-- Online, missing inventory only. No recording, upgrade or scheduling controls.
-- Jobs take priority. Retrying bad/missing information is limited per serial.
create view app_private.fw_missing_v1 with (security_invoker=true) as
 select d.id,d.unit_key,d.device_serial,d.device_model
 from public.camera_devices d
 left join app_private.firmware_inventory i on i.camera_id=d.id and i.serial=d.device_serial and i.model=d.device_model
 where d.device_type='IPC' and d.activation_state='active'
   and d.source_status='online' and d.source_last_seen_at>=now()-interval '45 minutes'
   and i.verified_at is null and (i.retry_at is null or i.retry_at<=now())
   and (nullif(trim(d.device_version),'') is null or exists(
      select from app_private.camera_setting_changes l where l.camera_device_id=d.id and l.unit_key=d.unit_key
      and l.setting='Firmware update' and l.ok and l.after->>'result'='done' and l.sent->>'job' is null
      and l.after->>'version'=l.sent->>'target' and d.device_version is distinct from l.after->>'version'))
   and not exists (select from app_private.firmware_jobs j where j.unit=d.unit_key and j.finished_at is null)
   and app_private.fw_identity_v1(d.id,d.unit_key,d.device_model,d.device_serial);
revoke all on app_private.fw_missing_v1 from public,anon,authenticated;

create function public.cos_fw_inventory_batch_v1()
returns jsonb language plpgsql security definer set search_path='' as $$
declare claimed jsonb;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('cos_fw_inventory_batch_v1',0)) then return '[]'::jsonb; end if;
 with batch as (
    select * from app_private.fw_missing_v1 order by id limit 3
 ), picked as (
    insert into app_private.firmware_inventory as i(camera_id,serial,model,retry_at)
    select id,device_serial,device_model,now()+interval '6 hours' from batch
    on conflict (camera_id) do update set retry_at=excluded.retry_at,model=excluded.model,
      serial=excluded.serial,verified_at=null,version=null,job_id=null
    where (i.verified_at is null and (i.retry_at is null or i.retry_at<=now()))
       or (i.serial,i.model) is distinct from (excluded.serial,excluded.model)
    returning camera_id,model,serial
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'unit',b.unit_key,'model',p.model,'serial',p.serial)),'[]'::jsonb)
 into claimed from picked p join batch b on b.id=p.camera_id;
 return claimed;
end $$;
revoke all on function public.cos_fw_inventory_batch_v1 from public,anon,authenticated;
grant execute on function public.cos_fw_inventory_batch_v1 to service_role;
