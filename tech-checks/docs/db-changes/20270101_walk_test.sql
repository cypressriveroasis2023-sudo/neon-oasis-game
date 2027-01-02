-- The camera walk test, watched by COS (James Martin, 1 Jan 2027, 7:52 PM and 8:57 PM CT: "A").
-- Project: Tech Check (goqrnolcvqnirjmzaeyk).
-- STATUS: NOT APPLIED. It waits for James's go after he has seen the real screens.
-- Adds one table and one read-only function. No cron job, trigger, audit action or existing object changes.
-- Rollback: drop function public.cos_walk_site_v1(text); drop table public.cos_walk_tests;

create table public.cos_walk_tests (
  id uuid primary key default gen_random_uuid(),
  unit_key text not null check (char_length(unit_key) between 1 and 80),
  customer text not null default '',
  tech_id uuid not null references public.profiles(user_id),
  tech_name text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'open' check (status in ('open', 'sent', 'looked')),
  cams jsonb not null check (jsonb_typeof(cams) = 'array'),
  site jsonb,
  note text not null default '' check (char_length(note) <= 500),
  drive_folder text,
  rev integer not null default 0
);
create index cos_walk_tests_tech on public.cos_walk_tests (tech_id, started_at desc);
alter table public.cos_walk_tests enable row level security;
revoke all on public.cos_walk_tests from public, anon, authenticated;
grant select, insert, update, delete on public.cos_walk_tests to service_role;

-- A unit's Watchful site and its regular armed week (app_private.sched_watchful, read every night). The site is the one set
-- by hand on the unit card, else the one whose name is mHelp's site, else the newest holiday list's confirmed match.
create function public.cos_walk_site_v1(p_unit text) returns jsonb
language sql stable security definer set search_path to ''
as $$
  with pick as (
    select coalesce(
      public.cos_unit_watchful_link_v1(p_unit)->>'id',
      (select s.watchful_project_id from public.holiday_site_units u
         join public.holiday_watchful_sites s on s.site_label = u.site_label and s.watchful_project_id is not null and s.confirmed
        where app_private.cos_unit_norm_v1(u.unit_key) = app_private.cos_unit_norm_v1(p_unit)
        order by u.created_at desc, s.matched_at desc limit 1)) id)
  select jsonb_build_object('id', w.watchful_project_id, 'name', w.watchful_name, 'zone', coalesce(w.time_zone, 'America/Chicago'), 'armed', coalesce(w.armed_by_day, '{}'::jsonb))
    from pick join app_private.sched_watchful w on w.watchful_project_id = pick.id
   limit 1
$$;
revoke all on function public.cos_walk_site_v1(text) from public, anon, authenticated;
grant execute on function public.cos_walk_site_v1(text) to service_role;
