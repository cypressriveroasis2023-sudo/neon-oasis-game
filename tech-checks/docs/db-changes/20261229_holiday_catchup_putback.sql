-- 2026-12-29, James: "I like b" (a "put back when it comes online" rule, so COS fixes any camera or recorder that missed
-- its put-back, whenever it returns, even after the last retry job, 6 Jan).
--
-- Tech Check. Nothing here writes a camera by itself: once an hour public.holiday_catchup_tick_v1() looks for units whose
-- holiday 24-hour plan was written and never put back (holiday_schedule_baselines, plan rows only), whose holiday is
-- over, which Star4Live shows online, and asks both writers to "put back" just those units (the existing putback
-- action, the same one the Holiday calendar's "Put back to normal now" button uses). Each writer then restores a camera
-- only if it still holds the 24/7 plan; one already on its normal plan reads "already in place".
--
-- Never acts on a unit that:
--   * is no longer on that holiday's site list (taken off by hand: its saved original may itself be 24 hours),
--   * belongs to a holiday window that is still running, or ended under an hour ago (the 30-minute jobs handle those),
--   * is on another approved holiday whose window is open now (that holiday may have it on 24 hours on purpose),
--   * is offline in Star4Live, or was asked in the last 2 hours.
-- At most 6 units a run. Every ask is logged in app_private.holiday_catchup_log.
--
-- Not a migration file (tech-checks/supabase/migrations is pinned). Safe to run twice.
-- Cron (applied separately, after this file):
--   select cron.schedule('holiday-catchup-putback', '1 * * * *', $$select public.holiday_catchup_tick_v1()$$);
-- Rollback:
--   select cron.unschedule('holiday-catchup-putback');
--   drop function if exists public.holiday_catchup_tick_v1();
--   drop function if exists public.holiday_catchup_units_v1(timestamptz);
--   drop function if exists app_private.holiday_catchup_post(text, jsonb);
--   drop table if exists app_private.holiday_catchup_log;

create table if not exists app_private.holiday_catchup_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  holiday_label text not null,
  unit_key text not null,
  action text not null,          -- 'putback_sent'
  detail jsonb
);
alter table app_private.holiday_catchup_log enable row level security;
revoke all on app_private.holiday_catchup_log from public;

-- Which units still hold a holiday plan COS never put back, and whether the catch-up may ask for them now.
create or replace function public.holiday_catchup_units_v1(p_now timestamptz default now())
returns table (holiday_label text, unit_key text, site_label text, ended_at timestamptz, online boolean, tried_at timestamptz, why text)
language sql stable security definer set search_path = public, app_private as $$
  with open_rows as (
    select distinct b.holiday_label, upper(b.unit_key) as unit_key
      from public.holiday_schedule_baselines b
     where b.applied_at is not null
       and (b.restored_at is null or b.restored_at < b.applied_at)
       and (b.rule_path = '/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone'
            or b.rule_path like '/LAPI/V1.0/Channels/%/Smart/IntrusionDetection/WeekPlan')
  ), placed as (
    select o.holiday_label, o.unit_key, su.site_label,
           (select max(greatest(nullif(w.christmas_end_local, '')::timestamp, nullif(w.newyear_end_local, '')::timestamp))
              from public.holiday_site_windows w
             where w.holiday_label = o.holiday_label and w.site_label = su.site_label) as own_end,
           c.end_local::timestamp as cal_end
      from open_rows o
      left join lateral (
        select s.site_label from public.holiday_site_units s
         where s.holiday_label = o.holiday_label
           and upper(regexp_replace(s.unit_key, '[^A-Za-z0-9]', '', 'g')) = regexp_replace(o.unit_key, '[^A-Z0-9]', '', 'g')
         order by s.id limit 1) su on true
      left join public.holiday_calendar c on c.label = o.holiday_label
  ), judged as (
    select p.*,
           (greatest(p.own_end, p.cal_end) at time zone 'America/Chicago') as ends,
           exists (select 1 from public.camera_devices d
                    where upper(regexp_replace(d.unit_key, '[^A-Za-z0-9]', '', 'g')) = regexp_replace(p.unit_key, '[^A-Z0-9]', '', 'g')
                      and d.source_status = 'online') as is_online,
           (select max(l.at) from app_private.holiday_catchup_log l
             where l.holiday_label = p.holiday_label and l.unit_key = p.unit_key and l.action = 'putback_sent') as last_try,
           exists (select 1 from public.holiday_calendar o
                     join public.holiday_site_units ou on ou.holiday_label = o.label
                    where o.label <> p.holiday_label and o.status = 'approved' and coalesce(o.practice, false) = false
                      and upper(regexp_replace(ou.unit_key, '[^A-Za-z0-9]', '', 'g')) = regexp_replace(p.unit_key, '[^A-Z0-9]', '', 'g')
                      and p_now >= ((o.start_local::timestamp - interval '2 hours') at time zone 'America/Chicago')
                      and p_now <= ((greatest(o.end_local::timestamp,
                                       (select max(greatest(nullif(w.christmas_end_local, '')::timestamp, nullif(w.newyear_end_local, '')::timestamp))
                                          from public.holiday_site_windows w where w.holiday_label = o.label and w.site_label = ou.site_label))
                                     + interval '1 hour') at time zone 'America/Chicago')) as other_open
      from placed p
  )
  select j.holiday_label, j.unit_key, j.site_label, j.ends, j.is_online, j.last_try,
         case
           when j.site_label is null then 'not_on_list'
           when j.ends is null then 'no_end_known'
           when p_now < j.ends + interval '1 hour' then 'window_running'
           when j.other_open then 'other_holiday'
           when not j.is_online then 'offline'
           when j.last_try is not null and j.last_try > p_now - interval '2 hours' then 'tried_recently'
           else 'due'
         end
    from judged j
   order by j.holiday_label, j.unit_key;
$$;

-- The one place the catch-up talks to the writers (kept apart so it can be replaced in a test).
create or replace function app_private.holiday_catchup_post(p_fn text, p_body jsonb)
returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare k text := (select decrypted_secret from vault.decrypted_secrets where name = 'camera_health_cron_secret' limit 1);
begin
  if k is null then raise exception 'camera_health_cron_secret is not set'; end if;
  return net.http_post(url := 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/' || p_fn,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-region', 'us-east-1', 'x-camera-cron-secret', k),
    body := p_body, timeout_milliseconds := 145000);
end $$;

-- Hourly: ask both writers to put back the due units (at most 6), one call per writer per holiday.
create or replace function public.holiday_catchup_tick_v1()
returns jsonb language plpgsql security definer set search_path = public, app_private as $$
declare
  lab text; legacy boolean; us text[]; asked jsonb := '[]'::jsonb; cam bigint; nvr bigint; n int := 0;
begin
  for lab, us in
    select d.holiday_label, array_agg(d.unit_key order by d.unit_key)
      from (select u.holiday_label, u.unit_key from public.holiday_catchup_units_v1(now()) u
             where u.why = 'due' order by u.ended_at, u.unit_key limit 6) d
     group by d.holiday_label
  loop
    select coalesce(c.legacy, lab = 'christmas_newyear_2026') into legacy from (select lab as l) x
      left join public.holiday_calendar c on c.label = lab;
    legacy := coalesce(legacy, lab = 'christmas_newyear_2026');
    cam := app_private.holiday_catchup_post('holiday-schedule-window',
      jsonb_build_object('phase', 'putback', 'units', to_jsonb(us), 'live', true,
        'confirm', case when legacy then 'HOLIDAY PUTBACK' else 'HOLIDAY PUTBACK ' || lab end,
        'requested_by', 'COS catch-up put-back')
      || case when legacy then '{}'::jsonb else jsonb_build_object('holiday_label', lab) end);
    nvr := app_private.holiday_catchup_post('holiday-nvr-window',
      jsonb_build_object('mode', 'putback', 'units', to_jsonb(us), 'live', true,
        'confirm', case when legacy then 'NVR HOLIDAY PUTBACK' else 'NVR HOLIDAY PUTBACK ' || lab end,
        'requested_by', 'COS catch-up put-back')
      || case when legacy then '{}'::jsonb else jsonb_build_object('label', lab) end);
    insert into app_private.holiday_catchup_log (holiday_label, unit_key, action, detail)
      select lab, u, 'putback_sent', jsonb_build_object('camera_request', cam, 'recorder_request', nvr) from unnest(us) u;
    asked := asked || jsonb_build_object('holiday', lab, 'units', to_jsonb(us), 'camera_request', cam, 'recorder_request', nvr);
    n := n + coalesce(array_length(us, 1), 0);
  end loop;
  return jsonb_build_object('asked', n, 'calls', asked);
end $$;

revoke all on function public.holiday_catchup_units_v1(timestamptz) from public, anon, authenticated;
revoke all on function public.holiday_catchup_tick_v1() from public, anon, authenticated;
revoke all on function app_private.holiday_catchup_post(text, jsonb) from public, anon, authenticated;
grant execute on function public.holiday_catchup_units_v1(timestamptz) to service_role;
grant execute on function public.holiday_catchup_tick_v1() to service_role;
