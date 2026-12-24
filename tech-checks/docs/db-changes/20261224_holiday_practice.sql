-- Holiday calendar: a practice run. STATUS: APPLIED 24 Dec 2026 ~14:08 UTC (8:08 AM CT) on James's "yes" (8:07 AM CT), migration `holiday_practice_v1`.
-- Tech Check project (goqrnolcvqnirjmzaeyk).
--
-- James Martin, 24 Dec 2026 (asked which trial he wanted): "1" = "Trial on you only ... one test site, your phone,
-- the lab unit. You run the whole loop, including the cameras switching and coming back, and no customer hears
-- anything."
--
-- A practice is an ordinary calendar holiday marked `practice`. Its list is one site, the lab unit's own Watchful
-- test site; its texts go to the Owner's own test number only; its emails go to James only; its clock is minutes.
-- The Watchful and camera writers are not changed: they are given the practice's label like any holiday's.
--
-- Apply this BEFORE deploying holiday-cal (its reads name the new column).
-- No cron job, audit action or existing function changes.

alter table public.holiday_calendar add column if not exists practice boolean not null default false;
comment on column public.holiday_calendar.practice is
  'A practice run: one test site, the Owner''s phone, the lab unit. Never copied into a real holiday''s list.';

-- The one site a practice may use: the lab unit and its own test site in Watchful, found by its exact name in the
-- site list cron job 45 saves each morning. To practise on another lab unit, change the two names here.
create or replace function public.holiday_practice_site_v1() returns jsonb
language sql stable security definer set search_path = public, app_private as $$
  select jsonb_build_object(
    'site', 'Helios 012 - COS Shop Test',
    'unit', 'HELIOS 012',
    'watchful_project_id', (select w.watchful_project_id from app_private.sched_watchful w where w.watchful_name = 'Helios 012 - COS Shop Test' limit 1),
    'watchful_name', 'Helios 012 - COS Shop Test',
    'time_zone', (select w.time_zone from app_private.sched_watchful w where w.watchful_name = 'Helios 012 - COS Shop Test' limit 1));
$$;
revoke all on function public.holiday_practice_site_v1() from public, anon, authenticated;
grant execute on function public.holiday_practice_site_v1() to service_role;

-- Check after applying:
--   select practice, count(*) from public.holiday_calendar group by 1;      -- every existing holiday: false
--   select public.holiday_practice_site_v1() ->> 'watchful_project_id' is not null;   -- true
--   select has_function_privilege('anon', 'public.holiday_practice_site_v1()', 'execute');   -- false

-- Rollback (after redeploying the holiday-cal loader pinned to 3034aec, and cos-text-blast v5):
--   update public.holiday_calendar set status = 'cancelled' where practice and status not in ('done','cancelled');
--   drop function if exists public.holiday_practice_site_v1();
--   alter table public.holiday_calendar drop column if exists practice;
-- A practice's rows in holiday_form_sends / holiday_site_units / holiday_watchful_sites / holiday_schedule_baselines
-- are keyed by its own label and can stay.
