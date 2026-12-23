-- Work desk: IT jobs on the phone and PO requests (James Martin, 23 Dec 2026, "Okay let's do all upgrades", 2 and 3).
-- Project: Tech Check (goqrnolcvqnirjmzaeyk).
-- STATUS: APPLIED 23 Dec 2026 ~14:15 UTC as migration `cos_work_desk_v1` (James: "Yes a", 6:46 AM CT), counter at 11310
-- (PO Tracker and his sent mail re-read that morning: 11309 still the last one used). Then the function `cos-work-desk`
-- v1 was deployed (a loader pinned to 9cf4fb3; verify_jwt off; it checks the person's own sign-in), then the screens merged.
-- Do not run this file again.
--
-- What it adds: four tables and one function. Nothing existing is changed: no cron job, no audit action, no
-- camera_devices / equipment_master row, no other function. RLS is on with no policy, so only the service key
-- (the cos-work-desk function) reads or writes them; a signed-in browser cannot.
--
-- BEFORE APPLYING: set the first PO number below to the first unused number in the Drive PO Tracker (tab 01.2026,
-- column C). Read 23 Dec 2026: 11309 is the last one used (21 Dec), so 11310 is next; a PO James has emailed since and
-- not yet logged moves it up, so read the tracker and his sent PO emails again on the day. The tracker's pre-numbered
-- rows list 11314 twice; COS never issues a number twice, so one of those two rows will stay empty.

create table public.cos_it_jobs (
  id uuid primary key default gen_random_uuid(),
  tech_id uuid not null references public.profiles(user_id),
  title text not null check (char_length(title) between 3 and 120),
  problem text not null default '' check (char_length(problem) <= 1000),
  do_today text not null check (char_length(do_today) between 3 and 1000),
  unit text not null default '' check (char_length(unit) <= 80),
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  created_by uuid not null references public.profiles(user_id),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references public.profiles(user_id)
);
create index cos_it_jobs_open on public.cos_it_jobs (tech_id) where status = 'open';

-- One report per job per Central day. The three writing boxes take 1000 characters (James, 4 Dec 2026).
create table public.cos_it_job_reports (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.cos_it_jobs(id) on delete cascade,
  day date not null,
  by_id uuid not null references public.profiles(user_id),
  result text not null check (result in ('done', 'not_done')),
  did text not null check (char_length(did) between 3 and 1000),
  left_text text not null default '' check (char_length(left_text) <= 1000),
  need_manager boolean not null default false,
  need_text text not null default '' check (char_length(need_text) <= 1000),
  help_answered_at timestamptz,
  help_answered_by uuid references public.profiles(user_id),
  help_answer text check (help_answer is null or char_length(help_answer) <= 1000),
  created_at timestamptz not null default now(),
  unique (job_id, day)
);

create table public.cos_po_requests (
  id uuid primary key default gen_random_uuid(),
  asked_by uuid not null references public.profiles(user_id),
  vendor text not null check (char_length(vendor) between 2 and 80),
  what text not null check (char_length(what) between 3 and 1000),
  amount_limit numeric(10, 2) not null check (amount_limit > 0 and amount_limit <= 25000),
  unit text not null default '' check (char_length(unit) <= 80),
  status text not null default 'asked' check (status in ('asked', 'approved', 'declined', 'cancelled')),
  po_number integer unique,
  decided_by uuid references public.profiles(user_id),
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  created_at timestamptz not null default now(),
  check ((status = 'approved') = (po_number is not null))
);
create index cos_po_requests_waiting on public.cos_po_requests (created_at) where status = 'asked';

create table public.cos_po_counter (
  one boolean primary key default true check (one),
  next_number integer not null check (next_number > 0)
);
insert into public.cos_po_counter (next_number) values (11310);   -- SET THIS: first unused number in the PO Tracker

alter table public.cos_it_jobs enable row level security;
alter table public.cos_it_job_reports enable row level security;
alter table public.cos_po_requests enable row level security;
alter table public.cos_po_counter enable row level security;
revoke all on public.cos_it_jobs, public.cos_it_job_reports, public.cos_po_requests, public.cos_po_counter from anon, authenticated;

-- Approve or decline one waiting request. The row is locked, so two taps (or two people) answer it once, and an
-- approval takes the next number from the counter in the same transaction: no number is skipped or given twice.
create function public.cos_po_decide_v1(p_id uuid, p_by uuid, p_approve boolean, p_note text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.cos_po_requests; n integer;
begin
  if not exists (select 1 from public.profiles where user_id = p_by and role = 'owner' and active and archived_at is null) then
    return jsonb_build_object('ok', false, 'error', 'not_owner');
  end if;
  select * into r from public.cos_po_requests where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if r.status <> 'asked' then return jsonb_build_object('ok', false, 'error', 'not_waiting'); end if;
  if p_approve then
    update public.cos_po_counter set next_number = next_number + 1 where one returning next_number - 1 into n;
    update public.cos_po_requests set status = 'approved', po_number = n, decided_by = p_by, decided_at = now(), decision_note = nullif(left(coalesce(p_note, ''), 300), '') where id = p_id;
    return jsonb_build_object('ok', true, 'status', 'approved', 'po_number', n);
  end if;
  update public.cos_po_requests set status = 'declined', decided_by = p_by, decided_at = now(), decision_note = left(coalesce(p_note, ''), 300) where id = p_id;
  return jsonb_build_object('ok', true, 'status', 'declined');
end $$;
revoke all on function public.cos_po_decide_v1(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.cos_po_decide_v1(uuid, uuid, boolean, text) to service_role;

-- ROLLBACK (after putting back the screens and deleting the cos-work-desk function; this removes the jobs, reports
-- and PO requests kept there, so export them first if any are real):
--   drop function public.cos_po_decide_v1(uuid, uuid, boolean, text);
--   drop table public.cos_po_counter, public.cos_po_requests, public.cos_it_job_reports, public.cos_it_jobs;
