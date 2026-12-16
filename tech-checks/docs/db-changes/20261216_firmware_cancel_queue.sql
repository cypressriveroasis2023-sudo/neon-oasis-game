-- Additive: cancel only genuinely waiting COS jobs; do not touch the device.
-- Finishes into the existing non-launched held state, retaining the audit row.
alter table app_private.firmware_jobs add column cancelled_by uuid;
create function public.cos_fw_cancel_queued_v1(p_id uuid,p_unit text,p_camera bigint,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare picked app_private.firmware_jobs;
begin
 update app_private.firmware_jobs j
   set state='held', finished_at=now(), updated_at=now(),
       note='Cancelled before start. No firmware command was sent.', cancelled_by=p_actor
 where j.id=p_id and j.unit=p_unit and j.camera_id=p_camera
   and j.state='queued' and j.started_at is null and j.finished_at is null
   and j.lease is null and j.lease_until is null
   and exists(select from public.profiles p where p.user_id=p_actor and p.active is true
     and p.archived_at is null and (p.role='owner' or (p.role='it' and j.by_user=p_actor)))
 returning j.* into picked;
 if not found then return null; end if;
 return to_jsonb(picked);
end $$;
revoke all on function public.cos_fw_cancel_queued_v1(uuid,text,bigint,uuid) from public,anon,authenticated;
grant execute on function public.cos_fw_cancel_queued_v1(uuid,text,bigint,uuid) to service_role;
