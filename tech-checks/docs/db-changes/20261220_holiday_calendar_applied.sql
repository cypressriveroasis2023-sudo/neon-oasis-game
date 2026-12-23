-- Year-round holiday calendar (James Martin, 20 Dec 2026: "I want to build an area with a calendar where we can set
-- holidays throughout the year"; chose: in the COS calendar, the full Christmas process, form 3 weeks before with a
-- reminder 1 week before, and customer emails wait for his OK each time).
-- Tech Check project goqrnolcvqnirjmzaeyk. Service role only (RLS on, no policies); the COS app reaches it through
-- the holiday-cal edge function, which checks the Owner / IT sign-in.

create table if not exists public.holiday_calendar (
  label text primary key check (label ~ '^[a-z0-9_]{3,60}$'),
  name text not null check (length(name) between 2 and 60),
  holiday_date date not null,
  start_local text not null check (start_local ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00$'),   -- site-local wall time (Central)
  end_local text not null check (end_local ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00$'),
  send_on date not null,
  reminder_on date not null,
  answer_by date not null,
  status text not null default 'planned' check (status in ('planned','ready','approved','done','cancelled')),
  legacy boolean not null default false,          -- true = run by its own older jobs (Christmas / New Year 2026); the tick leaves it alone
  cameras_on boolean not null default true,
  copied_from text,
  prepared_at timestamptz, notified_ready_at timestamptz,
  approved_by text, approved_at timestamptz,
  sent_at timestamptz, reminded_at timestamptz,
  snapshot_at timestamptz, apply_report_at timestamptz, restore_report_at timestamptz,
  last_tick_at timestamptz, last_tick_note text,
  notes text, created_by text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (start_local < end_local), check (reminder_on >= send_on), check (answer_by >= reminder_on)
);
alter table public.holiday_calendar enable row level security;
revoke all on public.holiday_calendar from anon, authenticated;

-- One private answer link per site and holiday.
alter table public.holiday_form_sends add column if not exists answer_token text;
create unique index if not exists holiday_form_sends_answer_token_key on public.holiday_form_sends (answer_token) where answer_token is not null;

-- Christmas / New Year 2026 shows on the calendar; its own jobs keep running it.
insert into public.holiday_calendar (label, name, holiday_date, start_local, end_local, send_on, reminder_on, answer_by, status, legacy, notes, created_by)
values ('christmas_newyear_2026', 'Christmas and New Year', '2026-12-25', '2026-12-24T18:00:00', '2027-01-02T07:00:00',
        '2026-12-10', '2026-12-18', '2026-12-18', 'approved', true,
        'Run by the Christmas/New Year jobs set up on 10 Dec 2026 (two windows: Christmas and New Year).', 'Claude (calendar setup)')
on conflict (label) do nothing;

-- The tick asks the holiday functions to do their part without waiting for them (net.http_post is queued).
create or replace function public.holiday_cal_call_v1(p_fn text, p_body jsonb) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare k text; id bigint;
begin
  if p_fn not in ('holiday-watchful','holiday-schedule-window','holiday-nvr-window','holiday-cal') then
    raise exception 'holiday_cal_call_v1: % is not a holiday function', p_fn;
  end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'camera_health_cron_secret' limit 1;
  select net.http_post(url := 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/' || p_fn,
    headers := jsonb_build_object('Content-Type','application/json','x-region','us-east-1','x-camera-cron-secret',k),
    body := p_body, timeout_milliseconds := 150000) into id;
  return id;
end $$;
revoke all on function public.holiday_cal_call_v1(text, jsonb) from public, anon, authenticated;
grant execute on function public.holiday_cal_call_v1(text, jsonb) to service_role;

-- A customer's answer from the COS answer page, saved in one step: the answer, each unit's choice and the site's own
-- times. choice: normal (no change), closed (the holiday's window), custom (closed, their own start and end).
create or replace function public.holiday_cal_answer_v1(p_token text, p_choice text, p_start text, p_end text,
  p_name text, p_email text, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s record; c record; row_no int; units text[]; st text; u text; v_choice text; v_start text; v_end text;
begin
  if p_token is null or length(p_token) < 20 then return jsonb_build_object('ok', false, 'error', 'This link is not valid.'); end if;
  select * into s from holiday_form_sends where answer_token = p_token;
  if not found then return jsonb_build_object('ok', false, 'error', 'This link is not valid.'); end if;
  select * into c from holiday_calendar where label = s.holiday_label;
  if not found or c.status = 'cancelled' then return jsonb_build_object('ok', false, 'error', 'This holiday is no longer scheduled.'); end if;
  if s.status = 'removed' then return jsonb_build_object('ok', false, 'error', 'This site is no longer on the holiday list. Please call us.'); end if;
  if p_choice not in ('normal','closed','custom') then return jsonb_build_object('ok', false, 'error', 'Pick one option.'); end if;
  if p_choice = 'custom' then
    if p_start !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$' or p_end !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$' then
      return jsonb_build_object('ok', false, 'error', 'Pick the day and time you close and the day and time you are back.'); end if;
    v_start := p_start || ':00'; v_end := p_end || ':00';
    if v_end <= v_start then return jsonb_build_object('ok', false, 'error', 'The back-to-work time must be after the closing time.'); end if;
    if v_start::timestamp < c.holiday_date - 21 or v_end::timestamp > c.holiday_date + 21 then
      return jsonb_build_object('ok', false, 'error', 'Those times are more than three weeks from the holiday. Please check the dates.'); end if;
  end if;
  v_choice := case p_choice when 'normal' then 'normal' else 'closed' end;
  perform pg_advisory_xact_lock(hashtext('holiday_cal_answer:' || s.holiday_label));
  select least(-1, coalesce(min(sheet_row), 0) - 1) into row_no from holiday_form_answers where holiday_label = s.holiday_label;
  select coalesce(array_agg(distinct unit_key) filter (where unit_key is not null), '{}') into units
    from holiday_site_units where holiday_label = s.holiday_label and site_label = s.site_label and coalesce(send_status, '') !~* '^removed$';
  st := case when cardinality(units) = 0 then 'recorded_watchful_only' else 'recorded' end;
  update holiday_form_answers set status = 'superseded', detail = 'replaced by a newer answer'
    where holiday_label = s.holiday_label and site_label = s.site_label and status in ('recorded','recorded_watchful_only');
  insert into holiday_form_answers (holiday_label, sheet_row, submitted_at, site_label, raw_choice, choice, responder_name, responder_email, status, units, detail)
  values (s.holiday_label, row_no, now(), s.site_label,
    left(case p_choice when 'normal' then 'No change' when 'closed' then 'Closed for the holiday window'
      else 'Own times: closed ' || p_start || ' to ' || p_end end || coalesce(' | note: ' || nullif(trim(p_note), ''), ''), 600),
    v_choice, left(coalesce(trim(p_name), ''), 120), left(coalesce(trim(p_email), ''), 160), st, units,
    'COS answer page' || case when p_choice = 'custom' then '; own times set automatically' else '' end);
  foreach u in array units loop
    insert into holiday_schedule_choices (holiday_label, unit_key, site_label, customer, choice, requested_at, responded_at, response_source,
      response_actor, deadline_at, approved_by, approved_at, notes)
    values (s.holiday_label, u, s.site_label, s.site_label, v_choice, coalesce(s.sent_at, now()), now(), 'cos_answer_page',
      left(coalesce(trim(p_name), '') || ' <' || coalesce(trim(p_email), '') || '>', 200),
      (c.answer_by + 1)::timestamp at time zone 'America/Chicago', 'James Martin (holiday calendar, full process)', now(), 'COS answer page')
    on conflict (holiday_label, unit_key) do update set choice = excluded.choice, site_label = excluded.site_label, customer = excluded.customer,
      responded_at = excluded.responded_at, response_source = excluded.response_source, response_actor = excluded.response_actor,
      approved_by = excluded.approved_by, approved_at = excluded.approved_at, notes = excluded.notes;
  end loop;
  -- Own times live in holiday_site_windows (christmas_* columns = the holiday's one window for calendar holidays).
  if p_choice = 'custom' then
    insert into holiday_site_windows (holiday_label, site_label, christmas_start_local, christmas_end_local, note, set_by)
    values (s.holiday_label, s.site_label, v_start, v_end, left('COS answer page: ' || coalesce(trim(p_name), '') || coalesce(' | ' || nullif(trim(p_note), ''), ''), 500), 'customer (COS answer page)')
    on conflict (holiday_label, site_label) do update set christmas_start_local = excluded.christmas_start_local,
      christmas_end_local = excluded.christmas_end_local, note = excluded.note, set_by = excluded.set_by;
  else
    update holiday_site_windows set christmas_start_local = null, christmas_end_local = null,
      note = left(coalesce(note, '') || ' | customer now chose ' || p_choice, 1000)
    where holiday_label = s.holiday_label and site_label = s.site_label;
  end if;
  return jsonb_build_object('ok', true, 'choice', p_choice, 'units', cardinality(units));
end $$;
revoke all on function public.holiday_cal_answer_v1(text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.holiday_cal_answer_v1(text, text, text, text, text, text, text) to service_role;

-- migration holiday_calendar_unit_places_v1
create or replace function public.holiday_cal_unit_places_v1(p_units text[]) returns table(unit_key text, placement text, customer text)
language sql security definer set search_path = public, app_private as $$
  with one as (
    select distinct on (upper(d.unit_key)) upper(d.unit_key) as unit_key, d.id
    from camera_devices d where upper(d.unit_key) = any (select upper(x) from unnest(p_units) x) and d.activation_state = 'active'
    order by upper(d.unit_key), d.id)
  select one.unit_key, p.placement, p.customer from one, lateral app_private.cos_camera_place_v1(one.id) p
$$;
revoke all on function public.holiday_cal_unit_places_v1(text[]) from public, anon, authenticated;
grant execute on function public.holiday_cal_unit_places_v1(text[]) to service_role;

-- migration holiday_cal_answer_requested_at_fix (same day, found in the lab test): holiday_schedule_choices.requested_at is
-- NOT NULL, so an answer before the site's email went out failed. The one change: requested_at = coalesce(s.sent_at, now()).

-- migration holiday_schedule_choices_allow_closed (same day): calendar holidays use the choice 'closed'.
alter table public.holiday_schedule_choices drop constraint holiday_schedule_choices_choice_check;
alter table public.holiday_schedule_choices add constraint holiday_schedule_choices_choice_check
  check (choice = any (array['24h_day1','24h_day2','24h_both','normal','no_response','closed_christmas','closed_both_holidays','closed_whole_break','closed']));
-- rollback of this one: the same without 'closed' (only once no row uses it).

-- 20 Dec 2026 ~00:45 UTC 21 Dec (James: "the snipers will get changed in watchful and I can have the IT guys change the camera time"),
-- migration holiday_calendar_it_list_at. COS cannot change Sniper / CAM V schedules, so the day after answers are due
-- holiday-cal emails IT@ (cc James, Jacob) the Snipers / CAM Vs at sites that chose closed, with each site's window;
-- the apply / restore reports repeat the list ("set if not done yet" / "put back now").
alter table public.holiday_calendar add column if not exists it_list_at timestamptz;
-- Rollback: alter table public.holiday_calendar drop column it_list_at;  (redeploy the holiday-cal loader pinned to 6f90dc2 first)

-- 21 Dec 2026 03:05 UTC: James pressed SEND on the MLK test email's link, which was ACE Spring's real link, so it saved a real
-- answer (holiday_form_answers id 51, "Closed") and a holiday_schedule_choices row (SPOTTER 232, closed). The holiday was not
-- approved, so nothing reached Watchful or the cameras. Undone on James's "Yes": answer 51 marked superseded (kept, with a TEST note);
-- the SPOTTER 232 choice row deleted. Fix: test emails now link "test-" + the token; holiday-cal shows the page and never saves.
-- update public.holiday_form_answers set status='superseded', detail=... where id=51;
-- delete from public.holiday_schedule_choices where holiday_label='martin_luther_king_jr_day_2027' and site_label='ACE Spring' and response_source='cos_answer_page';
