-- Daily schedule for Victor and Teddy (James Martin, 1 Jan 2027, 7:53 PM CT: "I want Victor every day to make sure he
-- follows the main what needs him today and make sure the schedule is set for his day to day in cos ... I want Teddy to
-- have the same thing but he can have work that we give him to do and he can use tech check to cross it out. Since he is
-- a shop tech now").
-- Project: Tech Check (goqrnolcvqnirjmzaeyk).
-- STATUS: APPLIED 1 Jan 2027, ~8:30 PM CT, migration cos_day_schedule_v1, on James's "Yes" (8:25 PM CT). Data put in the
-- same minute, as shown to him: Teddy Hopper = shop; Victor Garcia's eight workday lines (created_at Sat 2 Jan, 12:00 AM
-- Central, so the first day is Mon 4 Jan). They are changed in Jobs and POs > Daily schedule from now on.
--
-- What it adds: three tables. Nothing existing is changed: no cron job, trigger, function or audit action. RLS is on
-- with no policy and browsers have no grant, so only the cos-work-desk function (service key) reads or writes them.
-- Rollback: drop table public.cos_day_checks, public.cos_day_tasks, public.cos_day_people;

-- Who has the shop-tech My day (his own list only, not IT's returns, shelf and cameras). Nobody listed = ordinary IT.
create table public.cos_day_people (
  tech_id uuid primary key references public.profiles(user_id),
  kind text not null check (kind in ('it', 'shop'))
);

-- One line on a person's schedule. days = weekdays it repeats on (1 Monday .. 7 Sunday); on_day = a one-time line, which
-- stays on the list after that day until it is crossed off. Exactly one of the two.
create table public.cos_day_tasks (
  id uuid primary key default gen_random_uuid(),
  tech_id uuid not null references public.profiles(user_id),
  title text not null check (char_length(title) between 3 and 120),
  detail text not null default '' check (char_length(detail) <= 500),
  at_time text not null default '' check (at_time = '' or at_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  days smallint[] check (days is null or (cardinality(days) between 1 and 7 and days <@ array[1,2,3,4,5,6,7]::smallint[])),
  on_day date,
  created_by uuid not null references public.profiles(user_id),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  check ((days is null) <> (on_day is null))
);
create index cos_day_tasks_open on public.cos_day_tasks (tech_id) where removed_at is null;

-- A line crossed off on one Central day. Taking the cross off deletes the row.
create table public.cos_day_checks (
  task_id uuid not null references public.cos_day_tasks(id) on delete cascade,
  day date not null,
  by_id uuid not null references public.profiles(user_id),
  done_at timestamptz not null default now(),
  primary key (task_id, day)
);

alter table public.cos_day_people enable row level security;
alter table public.cos_day_tasks enable row level security;
alter table public.cos_day_checks enable row level security;
revoke all on public.cos_day_people, public.cos_day_tasks, public.cos_day_checks from public, anon, authenticated;
grant select, insert, update, delete on public.cos_day_people, public.cos_day_tasks, public.cos_day_checks to service_role;
