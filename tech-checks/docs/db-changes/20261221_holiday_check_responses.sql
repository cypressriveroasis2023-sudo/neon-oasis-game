-- Holiday calendar Check now reads each camera check's full answer (Tech Check goqrnolcvqnirjmzaeyk), 21 Dec 2026.
-- Why: the first live Check now (James, 10:33 PM CT) read "43 good". The recorder (NVR) writer and the "own times" units only
-- report in the HTTP answer, not in holiday_schedule_events, so a closed site could read good on Watchful alone. Check now
-- now keeps its request ids and reads every unit's result from those answers; a closed site's unit with no reading is shown.
-- Migration name: holiday_check_responses_v1.

alter table public.holiday_calendar add column if not exists check_requests bigint[];

create or replace function public.holiday_check_responses_v1(p_ids bigint[])
returns table(id bigint, status_code integer, content jsonb, error_msg text)
language sql security definer set search_path = pg_catalog, public as $$
  select r.id, r.status_code,
         case when r.content is not null and left(ltrim(r.content), 1) = '{' then r.content::jsonb end,
         r.error_msg
    from net._http_response r
   where r.id = any (p_ids);
$$;
revoke all on function public.holiday_check_responses_v1(bigint[]) from public, anon, authenticated;
grant execute on function public.holiday_check_responses_v1(bigint[]) to service_role;

-- Rollback:
--   drop function if exists public.holiday_check_responses_v1(bigint[]);
--   alter table public.holiday_calendar drop column if exists check_requests;
