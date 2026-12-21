-- Holiday calendar controls (Tech Check goqrnolcvqnirjmzaeyk), 21 Dec 2026.
-- James Martin, 20 Dec 10:12 PM CT: "I want to be able to go to schedule and do it all from there. Needs to be easy to do
-- and use and verify", then "Yes" to step one: Christmas / New Year on the calendar page with an on/off switch for the
-- camera changes, Check now, and (next) put back to normal.
--
-- 1. holiday_calendar.checked_at / checked_by: when someone last pressed Check now (read-only camera and Watchful check).
-- 2. public.holiday_legacy_jobs_v1(p_set): reads, and with p_set turns on or off, exactly the 14 Christmas / New Year
--    camera jobs (26-37, 40, 41 by name). service_role only; called by holiday-cal for the Owner's two-tap switch.
--    It never touches any other cron job (the Watchful sync job 39 and the form watcher 38 stay as they are).
-- Migrations: holiday_calendar_controls_v1, holiday_legacy_jobs_readback_v1 (reads cron back after a switch).

alter table public.holiday_calendar add column if not exists checked_at timestamptz, add column if not exists checked_by text;

create or replace function public.holiday_legacy_jobs_v1(p_set boolean default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare j record; out jsonb := '[]'::jsonb;
begin
  for j in select jobid, jobname, schedule, active from cron.job
    where jobname = any (array['holiday-apply-christmas','holiday-retry-apply-christmas','holiday-report-apply-christmas',
      'holiday-restore-christmas','holiday-retry-restore-christmas','holiday-report-restore-christmas',
      'holiday-apply-newyear','holiday-retry-apply-newyear','holiday-report-apply-newyear',
      'holiday-restore-newyear','holiday-retry-restore-newyear','holiday-report-restore-newyear',
      'holiday-restore-christmas-extended','holiday-restore-newyear-extended'])
    order by jobid
  loop
    if p_set is not null and j.active is distinct from p_set then
      perform cron.alter_job(job_id := j.jobid, active := p_set);
    end if;
  end loop;
  -- Read back what cron really holds now, so the screen never shows a switch that did not happen.
  select coalesce(jsonb_agg(jsonb_build_object('id', jobid, 'name', jobname, 'schedule', schedule, 'active', active) order by jobid), '[]'::jsonb) into out
    from cron.job where jobname = any (array['holiday-apply-christmas','holiday-retry-apply-christmas','holiday-report-apply-christmas',
      'holiday-restore-christmas','holiday-retry-restore-christmas','holiday-report-restore-christmas',
      'holiday-apply-newyear','holiday-retry-apply-newyear','holiday-report-apply-newyear',
      'holiday-restore-newyear','holiday-retry-restore-newyear','holiday-report-restore-newyear',
      'holiday-restore-christmas-extended','holiday-restore-newyear-extended']);
  return out;
end $$;
revoke all on function public.holiday_legacy_jobs_v1(boolean) from public, anon, authenticated;
grant execute on function public.holiday_legacy_jobs_v1(boolean) to service_role;

-- Rollback:
--   drop function if exists public.holiday_legacy_jobs_v1(boolean);
--   alter table public.holiday_calendar drop column if exists checked_at, drop column if exists checked_by;
-- (Turning the jobs off again by hand: select cron.alter_job(jobid, active := false) from cron.job where jobid in (26,27,28,29,30,31,32,33,34,35,36,37,40,41);)
