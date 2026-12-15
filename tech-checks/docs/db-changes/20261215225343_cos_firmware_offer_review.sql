-- Use after 20261215202218_cos_firmware_inventory.sql. The previous Edge release
-- continues to deny any historically rejected target during a rolling upgrade.
alter table app_private.firmware_jobs add column review_key bigint check (review_key>0);
create unique index fw_review_target on app_private.firmware_jobs(latest)
  where review_key is not null and finished_at is null;

-- Service-only. Preserve the 90-day rejection history and the exact receipt.
-- A legacy failure has no immutable serial. Never infer a positive result from it.
create function public.cos_fw_offer_v1(p_camera bigint,p_unit text,p_model text,p_serial text,
  p_version text,p_target text,p_job uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  f record; prefix text; family text; rejected_from text;
  clear_result constant jsonb := '{"decision":"clear"}';
  held constant jsonb := '{"decision":"hold"}';
begin
  if not app_private.fw_identity_v1(p_camera,p_unit,p_model,p_serial)
     or nullif(trim(p_version),'') is null or nullif(trim(p_target),'') is null then
    return held || jsonb_build_object('note','Check the camera identity and versions again.');
  end if;

  if exists (select from app_private.firmware_jobs j where j.latest=p_target and j.review_key is not null
       and j.started_at is not null and j.finished_at is not null and j.state<>'done') then
    return held || jsonb_build_object('note','A previous single-camera update did not verify. Check Firmware activity and confirm this build with Alibi.');
  end if;
  if exists (select from app_private.firmware_jobs j where j.latest=p_target and j.review_key is not null
       and j.finished_at is null and j.id is distinct from p_job) then
    return held || jsonb_build_object('note','One camera is already checking this build. Wait for verification in Firmware activity, then check again.');
  end if;

  select l.id,l.unit_key,l.camera_device_id,l.camera,l.before->>'version' as previous,
         count(*) over() as failures into f
    from app_private.camera_setting_changes l
   where l.setting='Firmware update' and not l.ok and l.after->>'result'='failed'
     and l.answer like 'The update file failed the camera''s check%'
     and l.sent->>'target'=p_target and l.at>now()-interval '90 days'
   order by l.at desc,l.id desc limit 1;
  if not found then return clear_result; end if;
  if f.failures>1 then
    return held || jsonb_build_object('note','This build failed '||f.failures||' file checks. Wait for a different cloud build or ask Alibi to verify the file.');
  end if;
  prefix:=coalesce(nullif(f.unit_key,''),'Another unit')||' · '||
    case when f.camera ~ '_[0-9]+$' then 'Cam '||substring(f.camera from '_([0-9]+)$')
         else coalesce(nullif(f.camera,''),'camera') end;
  rejected_from:=f.previous;
  if f.camera_device_id=p_camera then
    return held || jsonb_build_object('note','This camera rejected the offered file. Wait for a different cloud build or ask Alibi to verify the file.');
  end if;
  if rejected_from=p_version then
    return held || jsonb_build_object('note',prefix||' rejected this update from the same installed version. Wait for a different build or confirm the file with Alibi.');
  end if;

  -- An isolated review is limited to a different camera of the same model,
  -- already on the offered major/minor branch. Do not offer a branch jump,
  -- a second try on the failed path, or a trial based on incomplete history.
  family:=substring(p_target from '^([A-Z]IPC-B[0-9]+[.][0-9]+[.][0-9]+)[.]C[0-9]+([.][A-Z0-9]+)*[.][0-9]{6}$');
  if family is null or p_version is not distinct from p_target
      or substring(p_version from '^([A-Z]IPC-B[0-9]+[.][0-9]+[.][0-9]+)[.]C[0-9]+([.][A-Z0-9]+)*[.][0-9]{6}$') is distinct from family
      or right(p_version,6)>=right(p_target,6)
      or rejected_from is null or rejected_from !~ '^[A-Z]IPC-B[0-9]+[.][0-9]+[.][0-9]+[.]C[0-9]+([.][A-Z0-9]+)*[.][0-9]{6}$'
      or split_part(rejected_from,'.',1)<>split_part(family,'.',1)
      or f.id is null or f.id<=0
      or not exists(select from public.camera_devices d where d.id=f.camera_device_id and d.unit_key=f.unit_key
        and d.device_model=p_model and d.device_serial<>p_serial
        and app_private.fw_identity_v1(d.id,d.unit_key,d.device_model,d.device_serial)) then
    return held || jsonb_build_object('note',prefix||' rejected this file. COS cannot verify a different supported upgrade path. Ask Alibi to check the build.');
  end if;
  if exists(select from app_private.firmware_jobs j where j.latest=p_target and j.review_key=f.id
       and j.state='done' and j.observed=p_target and j.version=p_version and j.model=p_model
       and j.finished_at is not null and j.started_at is not null) then
    return clear_result;
  end if;
  if exists(select from app_private.firmware_jobs j where j.latest=p_target and j.id is distinct from p_job
       and (j.finished_at is null or (j.review_key=f.id and j.started_at is not null))) then
    return held || jsonb_build_object('note','This build has another pending request or was checked on a different version. Review Firmware activity before continuing.');
  end if;
  return jsonb_build_object('decision','review','reviewKey',f.id,
    'note',prefix||' rejected this build once from a different installed version ('||rejected_from||'). Only one camera can be updated until COS verifies the result.');
end $$;
revoke all on function public.cos_fw_offer_v1 from public,anon,authenticated;
grant execute on function public.cos_fw_offer_v1 to service_role;

-- Bind the acknowledgement to the exact file check and allow only one selected
-- camera. An old client cannot turn an old "Update all" into a file review.
create function app_private.fw_offer_matches_v1(g jsonb,review_key bigint) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(case when review_key is null then g->>'decision'='clear'
    else g->>'decision'='review' and (g->>'reviewKey')::bigint=review_key end,false)
$$;
revoke all on function app_private.fw_offer_matches_v1 from public,anon,authenticated;

create or replace function public.cos_fw_enqueue_v1(p_unit text,p_cameras jsonb,p_user uuid,p_email text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 b uuid:=gen_random_uuid(); c jsonb; n integer:=0; k bigint; target text;
begin
 if nullif(trim(p_unit),'') is null or jsonb_typeof(p_cameras) is distinct from 'array'
   or jsonb_array_length(p_cameras) not between 1 and 8 then raise exception 'invalid batch'; end if;
 perform pg_advisory_xact_lock(hashtextextended('fw:'||p_unit,0));
 if exists(select from app_private.firmware_jobs where unit=p_unit and finished_at is null)
   then raise exception 'unit busy'; end if;
 -- Acquire locks in one order for multi-camera batches. An interrupted launch
 -- retains its job, so no second reviewed camera can start while it is ambiguous.
 for target in select distinct value->>'latest' from jsonb_array_elements(p_cameras) order by 1 loop
   perform pg_advisory_xact_lock(hashtextextended('fw-file:'||target,0));
 end loop;
 for c in select value from jsonb_array_elements(p_cameras) loop
   n:=n+1;
   if not app_private.fw_ready_v1((c->>'id')::bigint,p_unit,c->>'model',c->>'serial',p_user)
     or nullif(c->>'version','') is null or nullif(c->>'latest','') is null
     or c->>'version'=c->>'latest' then raise exception 'identity or offer changed'; end if;
   if c ? 'reviewKey' and (jsonb_array_length(p_cameras)<>1
       or jsonb_typeof(c->'reviewKey') is distinct from 'number' or (c->>'reviewKey') !~ '^[1-9][0-9]{0,15}$')
     then raise exception 'firmware review changed'; end if;
   k:=(c->>'reviewKey')::bigint;
   if not app_private.fw_offer_matches_v1(public.cos_fw_offer_v1(
      (c->>'id')::bigint,p_unit,c->>'model',c->>'serial',c->>'version',c->>'latest'),k)
     then raise exception 'firmware review changed'; end if;
   insert into app_private.firmware_jobs(batch,position,unit,camera_id,camera,model,serial,version,latest,by_user,by_email,review_key)
     select b,n,p_unit,d.id,d.device_name,d.device_model,d.device_serial,c->>'version',c->>'latest',p_user,left(coalesce(p_email,''),200),k
     from public.camera_devices d where d.id=(c->>'id')::bigint and d.unit_key=p_unit
       and d.device_serial=c->>'serial' and d.device_model=c->>'model';
   if not found then raise exception 'identity changed'; end if;
 end loop;
 return (select jsonb_agg(to_jsonb(j) order by position) from app_private.firmware_jobs j where batch=b);
end $$;

create or replace function public.cos_fw_progress_v1(p_id uuid,p_lease uuid,p_state text,p_note text,p_observed text,p_percent integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare
 j app_private.firmware_jobs; launching boolean:=p_state='starting';
 terminal boolean:=p_state in ('done','failed','held','timeout');
begin
 select * into j from app_private.firmware_jobs where id=p_id and lease=p_lease
   and finished_at is null and lease_until>clock_timestamp() for update;
 if not found or p_state in ('queued','checking') then return false; end if;
 -- Serialize rejection receipts, final verification and the one start reservation
 -- for this target. Never wait behind another launch past the lease deadline.
 if launching or (terminal and j.started_at is not null) then
   perform pg_advisory_xact_lock(hashtextextended('fw-file:'||j.latest,0));
   if j.lease_until<=clock_timestamp() then return false; end if;
 end if;
 if launching then
   if j.started_at is not null or j.state<>'checking' or j.created_at<now()-interval '2 hours'
      or j.lease_until<clock_timestamp()+interval '25 seconds'
      or not app_private.fw_ready_v1(j.camera_id,j.unit,j.model,j.serial,j.by_user)
      or not app_private.fw_offer_matches_v1(public.cos_fw_offer_v1(
           j.camera_id,j.unit,j.model,j.serial,j.version,j.latest,j.id),j.review_key)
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
