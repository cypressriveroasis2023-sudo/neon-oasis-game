-- Tech Check. 17 Dec 2026 (James, 7:54 AM CT: "Yes proceed" to narrowing the firmware hold).
-- Use after 20261215225343_cos_firmware_offer_review.sql and with the matching Edge release
-- (worker.ts assess() no longer refuses a reviewed offer that changes the firmware branch).
--
-- Why: three file rejections on one unit (SS029 Cam 1 twice, Cam 4 once, 14 Dec) put two cloud
-- builds on hold for every camera in the fleet for 90 days, about 160 of 368 cameras, while
-- SS031's four cameras and Solar Spotter 009 Cam 3 already run those exact builds. Every
-- rejection so far left the camera working on its earlier build.
--
-- What changes, in public.cos_fw_offer_v1 only (same signature, same answers, same grants):
--   * Rejections are counted per camera model. Another model's rejection holds nothing.
--   * The camera that rejected a file stays on hold, as before.
--   * Another camera of that model gets "review": one camera at a time, also when it is on
--     the same starting build and when the offer changes the firmware branch.
--   * A verified update of the same model from the same starting build clears that path.
--   * Cameras of the model on two different units rejecting the build from the same starting
--     build, with no verified update on that path, hold the path. Rejections on one unit
--     alone never do: all three so far came from one site.
--   * A reviewed update that started and ended without a verified build and without the
--     camera's own file rejection (timeout, hold) still holds the build for that model.
-- cos_fw_enqueue_v1 and cos_fw_progress_v1 are not changed: they call this function at
-- submission and again inside the start reservation.
--
-- Rollback: run the "create function public.cos_fw_offer_v1" statement from
-- 20261215225343_cos_firmware_offer_review.sql as CREATE OR REPLACE (live md5 before this
-- change: 10370e492f958e9b59b50272f778084c), and restore the previous worker.ts. Drain
-- pending firmware jobs first. No table, index, cron job or audit action is touched.
create or replace function public.cos_fw_offer_v1(p_camera bigint,p_unit text,p_model text,p_serial text,
  p_version text,p_target text,p_job uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  f record; prefix text; same_path integer;
  build constant text := '^[A-Z]IPC-B[0-9]+[.][0-9]+[.][0-9]+[.]C[0-9]+([.][A-Z0-9]+)*[.][0-9]{6}$';
  rejected constant text := 'The update file failed the camera''s check%';
  clear_result constant jsonb := '{"decision":"clear"}';
  held constant jsonb := '{"decision":"hold"}';
begin
  if not app_private.fw_identity_v1(p_camera,p_unit,p_model,p_serial)
     or nullif(trim(p_version),'') is null or nullif(trim(p_target),'') is null then
    return held || jsonb_build_object('note','Check the camera identity and versions again.');
  end if;

  -- An unknown outcome is not a rejection. A camera that did not come back keeps the build on hold.
  if exists (select from app_private.firmware_jobs j where j.latest=p_target and j.model=p_model
       and j.review_key is not null and j.started_at is not null and j.finished_at is not null
       and j.state<>'done' and not (j.state='failed' and coalesce(j.note,'') like rejected)) then
    return held || jsonb_build_object('note','A previous single-camera update did not verify. Check Firmware activity and confirm this build with Alibi.');
  end if;
  if exists (select from app_private.firmware_jobs j where j.latest=p_target and j.model=p_model
       and j.review_key is not null and j.finished_at is null and j.id is distinct from p_job) then
    return held || jsonb_build_object('note','One camera is already checking this build. Wait for verification in Firmware activity, then check again.');
  end if;

  -- File rejections of this build by this camera model in the last 90 days, newest first.
  -- A receipt whose camera record is gone counts for every model.
  select l.id,l.unit_key,l.camera_device_id,l.camera,l.before->>'version' as previous into f
    from app_private.camera_setting_changes l
    left join public.camera_devices d on d.id=l.camera_device_id
   where l.setting='Firmware update' and not l.ok and l.after->>'result'='failed'
     and l.answer like rejected and l.sent->>'target'=p_target and l.at>now()-interval '90 days'
     and (d.id is null or d.device_model is null or d.device_model=p_model)
   order by (l.camera_device_id=p_camera) desc,l.at desc,l.id desc limit 1;
  if not found then return clear_result; end if;
  if f.camera_device_id=p_camera then
    return held || jsonb_build_object('note','This camera rejected the offered file. Wait for a different cloud build or ask Alibi to verify the file.');
  end if;

  -- Two fresh reads already verified this build on this model from this starting build.
  if exists(select from app_private.firmware_jobs j where j.latest=p_target and j.model=p_model
       and j.state='done' and j.observed=p_target and j.version=p_version
       and j.finished_at is not null and j.started_at is not null) then
    return clear_result;
  end if;

  -- One site can have its own cause. A second unit makes it the upgrade path.
  select count(distinct coalesce(nullif(l.unit_key,''),'camera '||l.camera_device_id)) into same_path
    from app_private.camera_setting_changes l
    left join public.camera_devices d on d.id=l.camera_device_id
   where l.setting='Firmware update' and not l.ok and l.after->>'result'='failed'
     and l.answer like rejected and l.sent->>'target'=p_target and l.at>now()-interval '90 days'
     and (d.id is null or d.device_model is null or d.device_model=p_model)
     and l.before->>'version'=p_version;
  if same_path>1 then
    return held || jsonb_build_object('note','Cameras of this model on '||same_path||' units rejected this build from this installed version. Ask Alibi to verify the upgrade path.');
  end if;

  prefix:=coalesce(nullif(f.unit_key,''),'Another unit')||' · '||
    case when f.camera ~ '_[0-9]+$' then 'Cam '||substring(f.camera from '_([0-9]+)$')
         else coalesce(nullif(f.camera,''),'camera') end;
  -- A single-camera review still needs a newer build of the same platform and an exact receipt.
  if p_target !~ build or p_version !~ build or p_version=p_target
      or split_part(p_version,'.',1)<>split_part(p_target,'.',1)
      or right(p_version,6)>=right(p_target,6) or f.id is null or f.id<=0 then
    return held || jsonb_build_object('note',prefix||' rejected this file. COS cannot verify a newer build of the same platform for this camera. Ask Alibi to check the build.');
  end if;
  if exists(select from app_private.firmware_jobs j where j.latest=p_target and j.model=p_model
       and j.finished_at is null and j.id is distinct from p_job) then
    return held || jsonb_build_object('note','This build has another pending request for this camera model. Review Firmware activity before continuing.');
  end if;
  return jsonb_build_object('decision','review','reviewKey',f.id,
    'note',prefix||' rejected this build'||
      case when f.previous=p_version then ' from the same installed version'
           when f.previous is null then ''
           else ' from a different installed version ('||f.previous||')' end||
      '. One camera of this model can try it. COS clears this path once that camera verifies.');
end $$;
revoke all on function public.cos_fw_offer_v1 from public,anon,authenticated;
grant execute on function public.cos_fw_offer_v1 to service_role;
