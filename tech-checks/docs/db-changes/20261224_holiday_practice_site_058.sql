-- Holiday calendar practice run: the practice site is Solar Spotter 058. APPLIED 24 Dec 2026 ~16:30 UTC (10:30 AM CT), migration `holiday_practice_site_058_v1`. Tech Check project (goqrnolcvqnirjmzaeyk).
--
-- James Martin, 24 Dec 2026, 10:23 AM CT: "we use 058 as it has the test site right now".
--
-- The practice used HELIOS 012 and "Helios 012 - COS Shop Test" (20261224_holiday_practice.sql). It now uses
-- SOLARSPOTTER 058 (4 cameras, in the shop) and its own Watchful test site "Solar Spotter 058 Test", whose saved
-- schedule (weeknights 9 PM to 5 AM, all weekend) is what three of its four cameras hold. Watchful also lists a
-- "Solar Spotter Test " site (other hours); to use that one, change the name below.
-- Only this function changes. holiday-cal reads it at every practice start, so no function is redeployed.

create or replace function public.holiday_practice_site_v1() returns jsonb
language sql stable security definer set search_path = public, app_private as $$
  select jsonb_build_object(
    'site', 'Solar Spotter 058 Test',
    'unit', 'SOLARSPOTTER 058',
    'watchful_project_id', (select w.watchful_project_id from app_private.sched_watchful w where w.watchful_name = 'Solar Spotter 058 Test' limit 1),
    'watchful_name', 'Solar Spotter 058 Test',
    'time_zone', (select w.time_zone from app_private.sched_watchful w where w.watchful_name = 'Solar Spotter 058 Test' limit 1));
$$;
revoke all on function public.holiday_practice_site_v1() from public, anon, authenticated;
grant execute on function public.holiday_practice_site_v1() to service_role;

-- Check after applying:
--   select public.holiday_practice_site_v1();   -- site Solar Spotter 058 Test, unit SOLARSPOTTER 058, an id, America/Chicago
--   select has_function_privilege('anon', 'public.holiday_practice_site_v1()', 'execute');   -- false

-- Rollback (back to the lab Helios): run the function block of 20261224_holiday_practice.sql again.
