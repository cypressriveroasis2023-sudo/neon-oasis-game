-- Alarm report (More > Alarm report). James Martin, 23 Dec 2026, upgrade 5 of eight.
-- STATUS: APPLIED 23 Dec 2026 ~18:00 UTC on James's "yes" (11:53 AM CT), Tech Check (goqrnolcvqnirjmzaeyk), migration cos_alarm_report_v1.
-- Checked after: row level security on, 0 policies, anon and authenticated cannot read the table or run any of the four
-- functions, service_role can; cos_alarm_schedules_v1() returned 101 sites. Safe to run again (create if not exists / or replace).
--
-- What it adds, all new, nothing existing changes (no cron job, no audit action, no edit to another function):
--   app_private.alarm_report_sends   who sent Mike's copy, for which window, when. No email text and no file are kept.
--   public.cos_alarm_schedules_v1()  reads the Watchful armed hours COS already saves each morning
--                                    (app_private.sched_watchful, written by cron job 45). Read only.
--   public.cos_alarm_send_claim_v1 / _finish_v1 / cos_alarm_sends_recent_v1   one send per window unless asked again.
-- Every function is security definer for the service role only; the table has row level security on and no policy.
--
-- Rollback:
--   drop function if exists public.cos_alarm_schedules_v1(), public.cos_alarm_send_claim_v1(uuid, timestamptz, timestamptz, text, text, uuid, text, boolean),
--     public.cos_alarm_send_finish_v1(uuid, text, text, text), public.cos_alarm_sends_recent_v1();
--   drop table if exists app_private.alarm_report_sends;

create table if not exists app_private.alarm_report_sends (
  id uuid primary key,
  window_begin timestamptz not null,
  window_end timestamptz not null check (window_end > window_begin),
  state text not null default 'sending' check (state in ('sending', 'sent', 'failed', 'unknown')),
  to_addr text not null check (length(to_addr) between 5 and 120),
  subject text not null check (length(subject) between 1 and 160),
  by_id uuid not null,
  by_name text not null default '' check (length(by_name) <= 80),
  gmail_id text,
  error text check (error is null or length(error) <= 300),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists alarm_report_sends_window on app_private.alarm_report_sends (window_end, created_at desc);
alter table app_private.alarm_report_sends enable row level security;
revoke all on app_private.alarm_report_sends from public, anon, authenticated;

create or replace function public.cos_alarm_schedules_v1() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'read_at', (select max(read_at) from app_private.sched_watchful),
    'sites', coalesce((select jsonb_agg(jsonb_build_object('id', watchful_project_id, 'name', watchful_name, 'armed', armed_by_day) order by watchful_name)
                       from app_private.sched_watchful), '[]'::jsonb));
$$;

create or replace function public.cos_alarm_send_claim_v1(p_id uuid, p_begin timestamptz, p_end timestamptz, p_to text, p_subject text, p_actor uuid, p_name text, p_again boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r app_private.alarm_report_sends; prior app_private.alarm_report_sends;
begin
  if p_id is null or p_begin is null or p_end is null or p_actor is null or p_end <= p_begin then return jsonb_build_object('state', 'failed'); end if;
  perform pg_advisory_xact_lock(hashtext('cos_alarm_report_send'));
  select * into r from app_private.alarm_report_sends where id = p_id;
  if found then return jsonb_build_object('state', r.state, 'sent_at', r.sent_at); end if;
  -- A send for this window that went, may have gone, or started under three minutes ago stops a second one.
  select * into prior from app_private.alarm_report_sends
   where window_end = p_end and (state in ('sent', 'unknown') or (state = 'sending' and created_at > now() - interval '3 minutes'))
   order by created_at desc limit 1;
  if found and not coalesce(p_again, false) then
    return jsonb_build_object('state', 'already', 'prior', prior.state, 'sent_at', coalesce(prior.sent_at, prior.created_at), 'by', prior.by_name);
  end if;
  insert into app_private.alarm_report_sends (id, window_begin, window_end, to_addr, subject, by_id, by_name)
  values (p_id, p_begin, p_end, left(p_to, 120), left(p_subject, 160), p_actor, left(coalesce(p_name, ''), 80));
  return jsonb_build_object('state', 'new');
end $$;

create or replace function public.cos_alarm_send_finish_v1(p_id uuid, p_state text, p_gmail text, p_error text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_state not in ('sent', 'failed', 'unknown') then return jsonb_build_object('ok', false); end if;
  update app_private.alarm_report_sends
     set state = p_state, gmail_id = left(p_gmail, 80), error = left(p_error, 300), sent_at = case when p_state = 'sent' then now() end
   where id = p_id and state = 'sending';
  return jsonb_build_object('ok', found);
end $$;

create or replace function public.cos_alarm_sends_recent_v1() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('window_begin', window_begin, 'window_end', window_end, 'state', state, 'to', to_addr, 'by', by_name,
           'at', coalesce(sent_at, created_at)) order by created_at desc), '[]'::jsonb)
    from (select * from app_private.alarm_report_sends order by created_at desc limit 12) s;
$$;

revoke all on function public.cos_alarm_schedules_v1() from public, anon, authenticated;
revoke all on function public.cos_alarm_send_claim_v1(uuid, timestamptz, timestamptz, text, text, uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.cos_alarm_send_finish_v1(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.cos_alarm_sends_recent_v1() from public, anon, authenticated;
grant execute on function public.cos_alarm_schedules_v1() to service_role;
grant execute on function public.cos_alarm_send_claim_v1(uuid, timestamptz, timestamptz, text, text, uuid, text, boolean) to service_role;
grant execute on function public.cos_alarm_send_finish_v1(uuid, text, text, text) to service_role;
grant execute on function public.cos_alarm_sends_recent_v1() to service_role;
