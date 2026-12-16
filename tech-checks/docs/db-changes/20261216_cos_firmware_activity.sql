-- COS Firmware activity. Resolve only the account authenticated by the server.
-- Snapshot its display name on enqueue, so later renames do not rewrite receipts.
create function app_private.fw_requester_v1(p_user uuid) returns text
language sql stable set search_path='' as $$
 select left(coalesce(
   case when full_name not like '%@%' then nullif(btrim(full_name),'') end,
   case when username not like '%@%' then nullif(btrim(username),'') end),120)
 from public.profiles where user_id=p_user
$$;
revoke all on function app_private.fw_requester_v1 from public,anon,authenticated;

alter table app_private.firmware_jobs add column requested_by text;
update app_private.firmware_jobs set requested_by=app_private.fw_requester_v1(by_user);

create function app_private.fw_snapshot_requester_v1() returns trigger
language plpgsql set search_path='' as $$
begin
 new.requested_by := app_private.fw_requester_v1(new.by_user);
 return new;
end
$$;
revoke all on function app_private.fw_snapshot_requester_v1 from public,anon,authenticated;
create trigger fw_snapshot_requester before insert on app_private.firmware_jobs
 for each row execute function app_private.fw_snapshot_requester_v1();

-- All retained outcomes. Audit entries with a job ID mirror the queue.
-- The earlier workflow did not record the physical serial or a linked start time.
-- Use the full timestamp + key for paging, including simultaneous batch results.
create function public.cos_fw_history_v1(p_before timestamptz default null,p_key text default null)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(r) order by r.at desc,r.key desc),'[]'::jsonb)
 from (
   select * from (
     select 'job:'||j.id as key,j.finished_at as at,j.requested_by,j.state,j.unit,j.camera,j.camera_id,
            j.model,j.serial,j.version,j.latest,j.observed,j.created_at,j.started_at,j.note
     from app_private.firmware_jobs j where j.finished_at is not null
     union all
     select 'log:'||l.id,l.at,
            case when l.by_user is null and l.by_email='lab test (Firmware)' then 'Lab test'
                 else app_private.fw_requester_v1(l.by_user) end,
            case when l.after->>'result'='failed' then 'failed'
                 when l.ok and l.after->>'version'=l.sent->>'target'
                  and l.before->>'version'<>l.sent->>'target' then 'done' else 'timeout' end,
            l.unit_key,l.camera,l.camera_device_id,null,null,l.before->>'version',l.sent->>'target',
            l.after->>'version',null,null,null
     from app_private.camera_setting_changes l
     where l.setting='Firmware update' and l.sent->>'job' is null and l.after->>'result' in ('done','failed')
   ) h where (p_before is null and p_key is null) or (h.at,h.key)<(p_before,p_key)
   order by h.at desc,h.key desc limit 51
 ) r
$$;

-- Last result for each physical camera, even when it falls outside the live list.
-- A new occupant of the same slot must not inherit a prior camera's update.
create function public.cos_fw_last_v1(p_unit text)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from (
   select distinct on (j.camera_id) j.camera_id,j.serial,j.model,j.finished_at as at,
     j.requested_by,j.version,j.observed,j.state
   from app_private.firmware_jobs j
   join public.camera_devices d on d.id=j.camera_id and d.unit_key=j.unit
      and d.device_model=j.model and d.device_serial=j.serial
   where j.unit=p_unit and j.finished_at is not null
   order by j.camera_id,j.finished_at desc,j.id desc
 ) r
$$;
revoke all on function public.cos_fw_history_v1,public.cos_fw_last_v1 from public,anon,authenticated;
grant execute on function public.cos_fw_history_v1,public.cos_fw_last_v1 to service_role;
