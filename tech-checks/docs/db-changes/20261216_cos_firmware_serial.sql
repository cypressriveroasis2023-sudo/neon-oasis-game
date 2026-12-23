-- One COS firmware update across the fleet. Every field unit shares its
-- cellular connection with footage. Waiting requests do not own a camera.
-- Rollback only with a drained queue. See 20261215_firmware.md.
create unique index fw_one_active on app_private.firmware_jobs ((true))
  where finished_at is null and state <> 'queued';

-- Select the head BEFORE testing the lease or next poll time. The active
-- camera keeps its place between ticks, across retries and after a lost ACK.
create function app_private.fw_head_v1() returns uuid
language sql stable set search_path='' as $$
 select j.id from app_private.firmware_jobs j where j.finished_at is null
 order by (j.state='queued'),j.created_at,j.batch,j.position,j.id limit 1
$$;
revoke all on function app_private.fw_head_v1 from public,anon,authenticated;

create or replace function public.cos_fw_claim_v1()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 head uuid;
 picked app_private.firmware_jobs;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('cos:firmware:single-camera',0)) then
   return '[]'::jsonb;
 end if;
 head := app_private.fw_head_v1();
 if head is null then return '[]'::jsonb; end if;
 -- Only this ID can be claimed. A locked head returns no work.
 perform 1 from app_private.firmware_jobs j where j.id=head and j.finished_at is null
   and j.due_at<=now() and (j.lease_until is null or j.lease_until<=now())
   for update skip locked;
 if not found then return '[]'::jsonb; end if;
 update app_private.firmware_jobs j set
   lease=gen_random_uuid(), lease_until=now()+interval '110 seconds',
   state=case when j.state='queued' then 'checking' else j.state end,
   updated_at=case when j.state='queued' then now() else j.updated_at end
 where j.id=head returning j.* into picked;
 return jsonb_build_array(to_jsonb(picked));
end $$;

-- Long cellular reconnects should reduce polling, never cause a second launch.
create function app_private.fw_slow_poll_v1() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.finished_at is null and new.started_at<=now()-interval '30 minutes'
    and new.lease_until is null then
   new.due_at := greatest(new.due_at, now()+interval '60 seconds');
 end if;
 return new;
end $$;
revoke all on function app_private.fw_slow_poll_v1 from public,anon,authenticated;
create trigger fw_slow_poll before update of due_at on app_private.firmware_jobs
 for each row execute function app_private.fw_slow_poll_v1();

-- Rank waiting cameras in the same order as the dispatcher. Keep history intact.
create or replace function public.cos_fw_list_v1()
returns jsonb language sql security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(r) order by (r.finished_at is not null),
          (r.state='queued'),r.queue_position,r.created_at desc,r.position),'[]'::jsonb)
 from (
   select j.*,case when j.state='queued' then
      row_number() over(partition by j.state order by j.created_at,j.batch,j.position,j.id) end as queue_position
     from app_private.firmware_jobs j where j.finished_at is null
   union all
   (select j.*,null::bigint from app_private.firmware_jobs j
    where j.finished_at>=now()-interval '7 days' order by j.updated_at desc limit 100)
 ) r
$$;
revoke all on function public.cos_fw_claim_v1,public.cos_fw_list_v1 from public,anon,authenticated;
grant execute on function public.cos_fw_claim_v1,public.cos_fw_list_v1 to service_role;

-- Keep the existing schedule, endpoint and vault lookup. A waiting camera
-- must not wake a worker while the head is leased or in its polling delay.
do $dispatch$
declare
  old_filter constant text := $old$where exists(select from app_private.firmware_jobs j where j.finished_at is null and j.due_at<=now()
    and (j.lease_until is null or j.lease_until<=now()) and not exists(
      select from app_private.firmware_jobs x where x.unit=j.unit and x.position<j.position and x.finished_at is null));$old$;
  new_filter constant text := $new$where exists(select from app_private.firmware_jobs j
    where j.id=app_private.fw_head_v1() and j.finished_at is null and j.due_at<=now()
      and (j.lease_until is null or j.lease_until<=now()));$new$;
  task record;
begin
  if to_regnamespace('cron') is null then return; end if;
  select jobid,command into strict task from cron.job where jobname='cos-firmware-pending';
  if position(old_filter in task.command)=0 then raise exception 'Firmware dispatch has changed'; end if;
  perform cron.alter_job(task.jobid,command:=replace(task.command,old_filter,new_filter));
end
$dispatch$;
