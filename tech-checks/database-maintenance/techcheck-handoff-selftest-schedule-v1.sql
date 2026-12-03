-- Tech Check handoff self-test: nightly run, alert, Manager-tab read (James, 3 Dec 2026: "merge 708 and schedule it").
-- Needs techcheck-handoff-selftest-v1.sql first.

-- 1. The Manager tab's read: the newest run, Owner or IT only. Read only.
create or replace function public.techcheck_selftest_latest_v1() returns jsonb
language plpgsql stable security definer set search_path = public, app_private, pg_temp as $f$
declare l app_private.techcheck_selftest_log;
begin
  if not exists (select 1 from public.profiles where user_id = auth.uid() and active and archived_at is null and role::text in ('owner','it')) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select * into l from app_private.techcheck_selftest_log order by ran_at desc, id desc limit 1;
  if l.id is null then return null; end if;
  return jsonb_build_object('ran_at', l.ran_at, 'passed', l.passed, 'failed', l.failed, 'unit', l.unit,
    'fails', coalesce((select jsonb_agg(jsonb_build_object('step', s->>'step', 'got', s->>'got')) from
      (select s from jsonb_array_elements(l.steps) s where (s->>'pass')::boolean is not true limit 5) x), '[]'::jsonb));
end $f$;
revoke all on function public.techcheck_selftest_latest_v1() from public, anon;
grant execute on function public.techcheck_selftest_latest_v1() to authenticated;

-- 2. Alerts: once per failed run, and once when it passes again. Pushed by job 16 with the other COS alerts.
create table if not exists app_private.techcheck_selftest_alert_watch (
  singleton boolean primary key default true check (singleton),
  state text not null default 'ok' check (state in ('ok','failing')),
  last_run_id bigint, alerted_at timestamptz, updated_at timestamptz not null default now()
);
alter table app_private.techcheck_selftest_alert_watch enable row level security;
revoke all on app_private.techcheck_selftest_alert_watch from public, anon, authenticated;

create or replace function public.techcheck_selftest_alerts_v1() returns jsonb
language plpgsql security definer set search_path = public, app_private, pg_temp as $f$
declare l app_private.techcheck_selftest_log; w app_private.techcheck_selftest_alert_watch; v_out jsonb := '[]'; v_first text; v_recipients uuid[];
begin
  select * into l from app_private.techcheck_selftest_log order by ran_at desc, id desc limit 1;
  if l.id is null then return v_out; end if;
  select * into w from app_private.techcheck_selftest_alert_watch where singleton for update;
  if not found then insert into app_private.techcheck_selftest_alert_watch (state) values ('ok') returning * into w; end if;
  if w.last_run_id is not distinct from l.id then return v_out; end if;
  if l.failed > 0 then
    select (s->>'step') || ' (' || left(coalesce(s->>'got', ''), 120) || ')' into v_first
      from jsonb_array_elements(l.steps) s where (s->>'pass')::boolean is not true limit 1;
    v_out := jsonb_build_array(jsonb_build_object('kind', 'down', 'unit', null,
      'title', 'Tech Check handoff self-test failed',
      'body', 'Last night''s IT / Service handoff test failed ' || l.failed || ' of ' || (l.passed + l.failed) || ' steps. First: ' || coalesce(v_first, '?')
              || '. Techs may be blocked from handing off equipment. See Manager > Handoff check.'));
    update app_private.techcheck_selftest_alert_watch set state = 'failing', last_run_id = l.id, alerted_at = now(), updated_at = now() where singleton;
  elsif w.state = 'failing' then
    v_out := jsonb_build_array(jsonb_build_object('kind', 'back', 'unit', null, 'title', 'Tech Check handoff self-test passes again',
      'body', 'The IT / Service handoff test passed all ' || l.passed || ' steps.'));
    update app_private.techcheck_selftest_alert_watch set state = 'ok', last_run_id = l.id, alerted_at = now(), updated_at = now() where singleton;
  else
    update app_private.techcheck_selftest_alert_watch set last_run_id = l.id, updated_at = now() where singleton;
  end if;
  if jsonb_array_length(v_out) > 0 then
    select array_agg(user_id) into v_recipients from public.profiles where active and archived_at is null and role in ('owner', 'it');
    if coalesce(array_length(v_recipients, 1), 0) > 0 then
      insert into public.app_notifications (recipient_user_id, kind, title, body, unit_tag)
      select u, case when a->>'kind' = 'back' then 'camera_recovered' else 'camera_health' end, a->>'title', a->>'body', null
        from unnest(v_recipients) u cross join jsonb_array_elements(v_out) a;
    end if;
  end if;
  return v_out;
end $f$;

create or replace function public.techcheck_selftest_alerts_safe_v1() returns jsonb
language plpgsql security definer set search_path = public, app_private, pg_temp as $f$
begin
  return coalesce(public.techcheck_selftest_alerts_v1(), '[]'::jsonb);
exception when others then
  return '[]'::jsonb;
end $f$;
revoke all on function public.techcheck_selftest_alerts_v1(), public.techcheck_selftest_alerts_safe_v1() from public, anon, authenticated;
grant execute on function public.techcheck_selftest_alerts_v1(), public.techcheck_selftest_alerts_safe_v1() to service_role;

-- 3. Job 16's alert list carries it (anchored edit; both return lines; refuses any other live text).
do $edit$
declare def text; n int;
begin
  select pg_get_functiondef(oid) into strict def from pg_proc where proname = 'cos_router_down_alerts_v1' and pronamespace = 'public'::regnamespace;
  if (select md5(prosrc) from pg_proc where proname = 'cos_router_down_alerts_v1' and pronamespace = 'public'::regnamespace) <> 'bc72d684dfd599c08ea61f425e972d4f' then
    raise exception 'cos_router_down_alerts_v1 changed since this file was written; not editing it';
  end if;
  n := (length(def) - length(replace(def, 'public.ws_morning_alerts_safe_v1())', ''))) / length('public.ws_morning_alerts_safe_v1())');
  if n <> 2 then raise exception 'expected 2 anchors, found %', n; end if;
  execute replace(def, 'public.ws_morning_alerts_safe_v1())', 'public.ws_morning_alerts_safe_v1() || public.techcheck_selftest_alerts_safe_v1())');
end $edit$;

-- 4. Nightly at 2:29 AM Central (08:29 UTC; minute 29 is free).
select cron.schedule('techcheck-handoff-selftest', '29 8 * * *', 'select app_private.techcheck_selftest_run_v1()');

-- Rollback:
-- select cron.unschedule('techcheck-handoff-selftest');
-- re-create cos_router_down_alerts_v1 with the two "|| public.techcheck_selftest_alerts_safe_v1()" removed (md5 back to bc72d684dfd599c08ea61f425e972d4f);
-- drop function public.techcheck_selftest_alerts_safe_v1(), public.techcheck_selftest_alerts_v1(), public.techcheck_selftest_latest_v1();
-- drop table app_private.techcheck_selftest_alert_watch;
