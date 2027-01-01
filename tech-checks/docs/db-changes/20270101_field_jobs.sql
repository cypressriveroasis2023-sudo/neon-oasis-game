-- Field jobs in COS: a tech's job step by step, every piece of equipment documented, the Owner approves.
-- (James Martin, 1 Jan 2027: "I would love the techs to use cos instead of MHelp"; "Yes, A" = build it for Alonzo and
-- pick-ups only, show him before it goes live; "I need all equipment documented.")
-- Project: Tech Check (goqrnolcvqnirjmzaeyk).
-- STATUS: APPLIED 1 Jan 2027 ~16:05 UTC (10:05 AM CT) as migration `cos_field_jobs_v1`, on James's "Yes" (10:01 AM CT) to
-- installing it with no tech switched on plus one practice pick-up for the Service test login. Checked after: four
-- tables, RLS on, 0 policies, anon / authenticated cannot read, service_role can. Then `cos-field-jobs` v1 was deployed
-- (a loader pinned to 545bac8; no sign-in answers 401, a bad token 403). Do not run this file again.
-- Practice data (not in this file): `cos_field_job_techs` has ONE row, the test login "Test Service" (no real tech), and
-- `cos_field_jobs` has three rows with ticket PRACTICE for that login, days 1 to 3 Jan 2027. To remove the practice:
--   delete from public.cos_field_jobs where ticket = 'PRACTICE'; delete from public.cos_field_job_techs where tech_id = 'b9465a4e-c003-4205-8154-56792c9cfed9';
-- Photos taken in a practice are in Google Drive, folder "COS Job Photos".
--
-- What it adds: four tables. Nothing existing is changed: no cron job, no audit action, no camera_devices /
-- equipment_master row, no function. RLS is on with no policy, so only the service key (the cos-field-jobs function)
-- reads or writes them; a signed-in browser cannot.
--
-- Turning a tech on (only after James's go; nobody is on by this file):
--   insert into public.cos_field_job_techs (tech_id) select user_id from public.profiles where role = 'service' and full_name = '<name>' and active;
-- Turning everyone off at once:  update public.cos_field_job_techs set enabled = false;
--
-- Rollback (jobs and their step records are deleted; the photos stay in Google Drive, folder "COS Job Photos"):
--   drop table public.cos_field_job_steps; drop table public.cos_field_jobs; drop table public.cos_field_job_sync; drop table public.cos_field_job_techs;

create table public.cos_field_job_techs (
  tech_id uuid primary key references public.profiles(user_id),
  enabled boolean not null default true,
  added_at timestamptz not null default now()
);

-- One row per stop: a day, a mHelp ticket and a tech. `plan` is the step list the job was given (rules.ts planFor),
-- kept on the job so a later change to the steps never rewrites a job already out.
create table public.cos_field_jobs (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  ticket text not null check (char_length(ticket) between 1 and 20),
  tech_id uuid not null references public.profiles(user_id),
  tech_name text not null check (char_length(tech_name) <= 80),
  kind text not null check (kind in ('pickup')),
  site text not null check (char_length(site) <= 120),
  customer text not null default '' check (char_length(customer) <= 120),
  address text not null default '' check (char_length(address) <= 200),
  start_at timestamptz,
  position int not null check (position between 1 and 30),
  of_stops int not null check (of_stops between 1 and 30),
  said text not null default '' check (char_length(said) <= 400),
  units jsonb not null default '[]'::jsonb check (jsonb_typeof(units) = 'array'),
  plan jsonb not null check (jsonb_typeof(plan) = 'array' and jsonb_array_length(plan) between 1 and 20),
  status text not null default 'assigned' check (status in ('assigned', 'on_site', 'review', 'approved', 'sent_back')),
  arrived_at timestamptz,
  finished_at timestamptz,
  tech_note text not null default '' check (char_length(tech_note) <= 1000),
  back_note text not null default '' check (char_length(back_note) <= 300),
  decided_at timestamptz,
  decided_by uuid references public.profiles(user_id),
  drive_folder text check (drive_folder is null or drive_folder ~ '^[A-Za-z0-9_-]{10,80}$'),
  created_at timestamptz not null default now(),
  unique (day, ticket, tech_id),
  -- An approved job keeps who approved it and when.
  check (status <> 'approved' or (decided_at is not null and decided_by is not null))
);
create index cos_field_jobs_open on public.cos_field_jobs (tech_id, day);
create index cos_field_jobs_review on public.cos_field_jobs (status) where status in ('on_site', 'review', 'sent_back');

-- One row per step of a job. A skipped step always carries its reason and the tech's words.
create table public.cos_field_job_steps (
  job_id uuid not null references public.cos_field_jobs(id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9]{1,20}$'),
  state text not null check (state in ('open', 'done', 'skipped')),
  at timestamptz,
  reason text check (reason is null or reason in ('signal', 'victor', 'customer', 'other')),
  note text check (note is null or char_length(note) <= 1000),
  value jsonb,
  photos jsonb not null default '[]'::jsonb check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 12),
  primary key (job_id, key),
  check (state <> 'skipped' or (reason is not null and char_length(coalesce(note, '')) >= 5))
);

-- When COS last read the day's mHelp schedule for a tech, and that day's other stops (which stay in mHelp).
create table public.cos_field_job_sync (
  tech_id uuid not null references public.profiles(user_id),
  day date not null,
  at timestamptz not null,
  ok boolean not null,
  other jsonb not null default '[]'::jsonb,
  primary key (tech_id, day)
);

alter table public.cos_field_job_techs enable row level security;
alter table public.cos_field_jobs enable row level security;
alter table public.cos_field_job_steps enable row level security;
alter table public.cos_field_job_sync enable row level security;
revoke all on public.cos_field_job_techs, public.cos_field_jobs, public.cos_field_job_steps, public.cos_field_job_sync from public, anon, authenticated;
grant select, insert, update, delete on public.cos_field_job_techs, public.cos_field_jobs, public.cos_field_job_steps, public.cos_field_job_sync to service_role;
