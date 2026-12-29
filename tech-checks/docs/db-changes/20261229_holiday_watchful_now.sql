-- 2026-12-29, James: "A" (put cameras back to Watchful's normal schedule as it is today, once a holiday is over).
--
-- Tech Check. Read only. For each site of one holiday: the Watchful schedule COS read this morning (cron job 45 saves
-- every Watchful site's regular week in app_private.sched_watchful), and whether that site's holiday is over (its own
-- end time or the holiday's, the later, in Central). The two holiday writers (holiday-schedule-window v15,
-- holiday-nvr-window v13, wfsource.ts) use it on a restore or put-back only for a site whose holiday is over; while
-- it runs they keep the copy saved before it (holiday_watchful_schedules). A morning read over 36 hours old, or in
-- another time zone than the saved copy, is left out, so the saved copy stays.
-- Safe in any order with the writers: the old writers never call it, and the new ones keep the saved copy without it.
-- Rollback: drop function if exists public.holiday_watchful_now_v1(text);

create or replace function public.holiday_watchful_now_v1(p_label text)
returns table (site_label text, armed_by_day jsonb, read_at timestamptz, holiday_over boolean)
language sql stable security definer set search_path = public, app_private as $$
  select h.site_label, s.armed_by_day, s.read_at,
         now() >= ((greatest(nullif(c.end_local::text, '')::timestamp,
                     (select max(greatest(nullif(w.christmas_end_local, '')::timestamp, nullif(w.newyear_end_local, '')::timestamp))
                        from public.holiday_site_windows w
                       where w.holiday_label = h.holiday_label and w.site_label = h.site_label)))
                   at time zone 'America/Chicago') as holiday_over
    from public.holiday_watchful_schedules h
    join app_private.sched_watchful s on s.watchful_project_id = h.watchful_project_id
    left join public.holiday_calendar c on c.label = h.holiday_label
   where h.holiday_label = p_label
     and s.armed_by_day is not null
     and s.read_at > now() - interval '36 hours'
     and s.time_zone is not distinct from h.time_zone;
$$;

revoke all on function public.holiday_watchful_now_v1(text) from public, anon, authenticated;
grant execute on function public.holiday_watchful_now_v1(text) to service_role;
