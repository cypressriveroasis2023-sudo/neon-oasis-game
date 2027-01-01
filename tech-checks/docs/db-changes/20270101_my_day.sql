-- My day for a Service tech, and asks on a job (James Martin, 1 Jan 2027, 11:26-11:29 AM CT: the techs "can see what
-- they need to do, what they need to send back and take in and things they haven't done to close jobs out ... what
-- they can ask for on the ticket, like a po option and other things"; "A yes DO IT").
-- Project: Tech Check (goqrnolcvqnirjmzaeyk).
-- STATUS: APPLIED 1 Jan 2027 ~19:30 UTC (1:30 PM CT) as migration cos_my_day_v1, on James's "Put it live when you are
-- done" (12:26 PM CT). Checked after: RLS on, 0 policies, anon and signed-in users can neither read the table nor run
-- the function, the service key can; 0 asks; the function answers for the test login; sweep watchdog ok.
-- Then cos-field-jobs v2 (a loader pinned to a3de62e, record tech-checks/docs/cos-field-jobs-v2-entry/index.ts).
--
-- What it adds: one table and one read-only function. Nothing existing is changed: no cron job, no audit action, no
-- trigger, no existing function. Both are for the service key only (the cos-field-jobs function).
-- Rollback: drop function public.cos_my_day_v1(uuid, date); drop table public.cos_field_job_asks;

-- Something a tech asks for on a job: help from the manager, or equipment from the shop. (A PO request goes through
-- the work desk's own cos_po_requests, with the ticket in its unit box.)
create table public.cos_field_job_asks (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.cos_field_jobs(id) on delete cascade,
  kind text not null check (kind in ('help', 'equipment')),
  text text not null check (char_length(text) between 5 and 1000),
  by_id uuid not null references public.profiles(user_id),
  at timestamptz not null default now(),
  answer text check (answer is null or char_length(answer) between 2 and 1000),
  answered_at timestamptz,
  answered_by uuid references public.profiles(user_id),
  check ((answer is null) = (answered_at is null))
);
create index cos_field_job_asks_job on public.cos_field_job_asks (job_id);
alter table public.cos_field_job_asks enable row level security;
revoke all on public.cos_field_job_asks from public, anon, authenticated;
grant select, insert, update, delete on public.cos_field_job_asks to service_role;

-- What Tech Check already knows about one Service tech's day. Read only. The same two tables the reminder texts read
-- for the morning checks (cos_tech_reminders_due_v1), the handoffs and truck moves waiting for his signature, and the
-- units he sent back in the last 10 days with whether IT has checked them in.
create function public.cos_my_day_v1(p_tech uuid, p_day date) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'inspection', (select max(m.submitted_at) from public.morning_checks m where m.service_tech_id = p_tech and (m.submitted_at at time zone 'America/Chicago')::date = p_day),
    'stock', (select max(d.submitted_at) from app_private.service_daily_reports d where d.service_tech_id = p_tech and d.check_date = p_day),
    'take_in', coalesce((select jsonb_agg(s.x order by s.x->>'at') from (
        select jsonb_build_object('what', (select string_agg(concat_ws(' ', u->>'family', u->>'unit_tag'), ', ') from jsonb_array_elements(t.manifest) u),
          'from', t.it_name, 'at', t.updated_at, 'why', t.purpose) x
        from app_private.techcheck_transfers t where t.service_actor = p_tech and t.state = 'awaiting_service' and jsonb_typeof(t.manifest) = 'array'
        union all
        select jsonb_build_object('what', concat_ws(' ', m.equipment_type, m.unit_tag), 'from', m.from_name, 'at', m.created_at, 'why', 'truck_to_truck')
        from app_private.truck_moves m where m.to_tech = p_tech and m.state = 'waiting') s), '[]'::jsonb),
    'returned', coalesce((select jsonb_agg(jsonb_build_object('family', r.family, 'tag', r.unit_tag, 'at', r.submitted_at, 'state', r.state) order by r.submitted_at)
      from app_private.techcheck_ticketfree_returns_v1 r where r.service_tech_id = p_tech and r.submitted_at > now() - interval '10 days'), '[]'::jsonb));
$$;
revoke all on function public.cos_my_day_v1(uuid, date) from public, anon, authenticated;
grant execute on function public.cos_my_day_v1(uuid, date) to service_role;
