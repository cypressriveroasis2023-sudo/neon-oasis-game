-- COS Health (More > COS Health). 31 Dec 2026, James Martin's go-ahead on the COS cleanup ("Yes" to option A).
-- Project: Tech Check goqrnolcvqnirjmzaeyk. READ ONLY: it reads the scheduler's own tables and returns one JSON answer.
-- It changes no job, no schedule and no row. Only the service role may run it; the cos-health function checks the
-- caller's sign-in (active Owner or IT) before calling it.
--
-- What it returns
--   jobs     one entry per row of cron.job: name, schedule, on/off, the function it calls (if any), and from the last
--            48 hours of cron.job_run_details: last start, last status, runs and failed starts in 24 hours, and the
--            longest gap between two runs (the screen uses that gap to tell "late" from "on time").
--   replies  what came back from the calls pg_net made (net._http_response keeps about 6 hours): how many answered,
--            how many answered with an error, and the error answers grouped by what they said.
-- The 48-hour window is read through the runid primary key (newest 90,000 runs), so the read stays quick however
-- long the log is.
create or replace function public.cos_job_health_v1()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $fn$
  with win as (
    select d.jobid, d.runid, d.status, d.start_time, d.return_message
    from cron.job_run_details d
    -- The newest run id is read as a plain sub-select so the planner walks the runid index. Joined in as a row
    -- (the first version) it scanned the whole 540 MB table: 10 s, over the 8 s limit the API allows.
    where d.runid > (select coalesce(max(x.runid), 0) from cron.job_run_details x) - 90000
      and d.start_time > now() - interval '48 hours'
  ),
  gaps as (
    select jobid, start_time - lag(start_time) over (partition by jobid order by start_time) as gap from win
  ),
  mg as (select jobid, extract(epoch from max(gap))::int as max_gap from gaps group by jobid),
  agg as (
    select jobid,
      count(*) filter (where start_time > now() - interval '24 hours') as runs24,
      count(*) filter (where start_time > now() - interval '24 hours' and status = 'failed') as failed24,
      max(start_time) as last_start,
      count(*) as runs_window
    from win group by jobid
  ),
  lastrun as (
    select distinct on (jobid) jobid, status, left(coalesce(return_message, ''), 160) as msg
    from win order by jobid, runid desc
  ),
  jobs as (
    select jsonb_agg(jsonb_build_object(
      'id', j.jobid, 'name', j.jobname, 'schedule', j.schedule, 'active', j.active,
      'target', substring(j.command from 'functions/v1/([a-z0-9-]+)'),
      'lastStart', a.last_start, 'lastStatus', l.status,
      'lastMessage', case when l.status = 'failed' then l.msg else null end,
      'runs24', coalesce(a.runs24, 0), 'failed24', coalesce(a.failed24, 0),
      'maxGapSec', m.max_gap, 'runsWindow', coalesce(a.runs_window, 0)
    ) order by j.jobname) as v
    from cron.job j
    left join agg a on a.jobid = j.jobid
    left join mg m on m.jobid = j.jobid
    left join lastrun l on l.jobid = j.jobid
  ),
  rep as (
    select count(*) as total,
      count(*) filter (where status_code between 200 and 399) as ok,
      count(*) filter (where status_code >= 400 or status_code is null) as bad,
      min(created) as since
    from net._http_response
  ),
  grp as (
    select coalesce(status_code::text, 'none') as code,
      left(regexp_replace(coalesce(nullif(content, ''), error_msg, ''), '\s+', ' ', 'g'), 120) as say,
      count(*) as n, max(created) as last
    from net._http_response
    where status_code >= 400 or status_code is null
    group by 1, 2
    order by count(*) desc, max(created) desc
    limit 12
  )
  select jsonb_build_object(
    'generatedAt', now(),
    'windowHours', 48,
    'jobs', coalesce((select v from jobs), '[]'::jsonb),
    'replies', (select jsonb_build_object('since', r.since, 'total', r.total, 'ok', r.ok, 'bad', r.bad,
      'groups', coalesce((select jsonb_agg(jsonb_build_object('code', g.code, 'say', g.say, 'count', g.n, 'last', g.last)) from grp g), '[]'::jsonb))
      from rep r)
  );
$fn$;

revoke all on function public.cos_job_health_v1() from public, anon, authenticated;
grant execute on function public.cos_job_health_v1() to service_role;
comment on function public.cos_job_health_v1() is
  'COS Health (More > COS Health): read-only scheduler health for the cos-health function. Service role only. 31 Dec 2026.';

-- Rollback
--   drop function if exists public.cos_job_health_v1();
