-- Holiday calendar: "Put back to normal now" for one site (Tech Check, goqrnolcvqnirjmzaeyk).
-- James Martin, 21 Dec 2026 8:56 AM CT: "yes" to a per-site button for a customer who calls during the holiday and is open after all.
--
-- What it records (holiday-cal action "putback", Owner or IT, two taps on the screen):
--   1. The site's answer becomes No change: a new holiday_form_answers row (negative sheet_row, like the COS answer page),
--      older recorded answers superseded, every unit's holiday_schedule_choices row set to 'normal', the site's own times cleared.
--      So no apply, retry or own-times run reaches the site again.
--   2. A holiday_putbacks row (who, when, what the answer was before, which units), which holds the request ids of the
--      three live calls holiday-cal makes right after: holiday-schedule-window phase "putback", holiday-nvr-window mode
--      "putback" (only units switched to 24/7 this holiday; each camera only if it still holds the 24/7 plan) and
--      holiday-watchful holiday_sync with putback (its own event at this site is removed even if it has started).
-- Nothing here touches a camera or Watchful by itself.
-- APPLIED 21 Dec 2026 ~15:15 UTC as migration holiday_putback_v1 (James: "yes"), with deadline_at (NOT NULL on holiday_schedule_choices).
-- Checked in a rolled-back block on Golf Carts of Houston - Kingwood: ok, units SNIPER 311 / 337; nothing kept.

create table if not exists public.holiday_putbacks (
  id bigserial primary key,
  holiday_label text not null,
  site_label text not null,
  units text[] not null default '{}',
  previous_choice text,
  previous_text text,
  by_email text not null,
  at timestamptz not null default now(),
  requests bigint[] not null default '{}'
);
create index if not exists holiday_putbacks_label_site on public.holiday_putbacks (holiday_label, site_label, at desc);
alter table public.holiday_putbacks enable row level security;
revoke all on public.holiday_putbacks from public, anon, authenticated;
grant select, insert, update on public.holiday_putbacks to service_role;
grant usage on sequence public.holiday_putbacks_id_seq to service_role;

create or replace function public.holiday_putback_record_v1(p_label text, p_site text, p_by text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare s record; a record; units text[]; st text; row_no int; pid bigint; u text;
begin
  if p_label is null or p_site is null or coalesce(trim(p_by), '') = '' then return jsonb_build_object('ok', false, 'error', 'missing holiday, site or person'); end if;
  perform pg_advisory_xact_lock(hashtext('holiday_cal_answer:' || p_label));
  select * into s from holiday_form_sends where holiday_label = p_label and site_label = p_site and status <> 'test' order by id desc limit 1;
  if not found then return jsonb_build_object('ok', false, 'error', 'That site is not on this holiday''s list.'); end if;
  if s.status = 'removed' then return jsonb_build_object('ok', false, 'error', 'That site was left out, so it already keeps its normal schedule.'); end if;
  select * into a from holiday_form_answers where holiday_label = p_label and site_label = p_site and status in ('recorded', 'recorded_watchful_only')
    order by submitted_at desc nulls last limit 1;
  if not found then return jsonb_build_object('ok', false, 'error', 'That site never answered, so it already keeps its normal schedule.'); end if;
  if a.choice = 'normal' then return jsonb_build_object('ok', false, 'error', 'That site already keeps its normal schedule.'); end if;
  select coalesce(array_agg(distinct unit_key) filter (where unit_key is not null), '{}') into units
    from holiday_site_units where holiday_label = p_label and site_label = p_site and coalesce(send_status, '') !~* '^removed$';
  st := case when cardinality(units) = 0 then 'recorded_watchful_only' else 'recorded' end;
  select least(-1, coalesce(min(sheet_row), 0) - 1) into row_no from holiday_form_answers where holiday_label = p_label;
  update holiday_form_answers set status = 'superseded', detail = 'replaced: put back to normal in COS by ' || left(p_by, 160)
    where holiday_label = p_label and site_label = p_site and status in ('recorded', 'recorded_watchful_only');
  insert into holiday_form_answers (holiday_label, sheet_row, submitted_at, site_label, raw_choice, choice, responder_name, responder_email, status, units, detail, notified_at)
  values (p_label, row_no, now(), p_site, 'Put back to normal in COS (was: ' || left(coalesce(a.raw_choice, a.choice), 200) || ')', 'normal',
    'COS put back', left(p_by, 160), st, units, 'Put back to normal now, pressed in COS', now());
  foreach u in array units loop
    insert into holiday_schedule_choices (holiday_label, unit_key, site_label, customer, choice, requested_at, responded_at, response_source, response_actor, deadline_at, approved_by, approved_at, notes)
    values (p_label, u, p_site, p_site, 'normal', now(), now(), 'cos_putback', left(p_by, 200), now(), left(p_by, 200), now(), 'Put back to normal now, pressed in COS')
    on conflict (holiday_label, unit_key) do update set choice = 'normal', site_label = excluded.site_label, responded_at = excluded.responded_at,
      response_source = excluded.response_source, response_actor = excluded.response_actor, approved_by = excluded.approved_by, approved_at = excluded.approved_at, notes = excluded.notes;
  end loop;
  update holiday_site_windows set christmas_start_local = null, christmas_end_local = null, newyear_start_local = null, newyear_end_local = null,
    note = left(coalesce(note, '') || ' | put back to normal in COS by ' || p_by, 1000)
    where holiday_label = p_label and site_label = p_site;
  insert into holiday_putbacks (holiday_label, site_label, units, previous_choice, previous_text, by_email)
    values (p_label, p_site, units, a.choice, left(a.raw_choice, 300), left(p_by, 200)) returning id into pid;
  return jsonb_build_object('ok', true, 'id', pid, 'units', to_jsonb(units), 'previous', a.choice);
end $function$;
revoke all on function public.holiday_putback_record_v1(text, text, text) from public, anon, authenticated;
grant execute on function public.holiday_putback_record_v1(text, text, text) to service_role;

-- Rollback (the writers' putback phases are then unused; the answers stay as recorded):
--   drop function if exists public.holiday_putback_record_v1(text, text, text);
--   drop table if exists public.holiday_putbacks;
