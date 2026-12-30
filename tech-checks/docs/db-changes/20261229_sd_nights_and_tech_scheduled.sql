-- SD cards tab: nights in a row, and "Tech scheduled" (James, 29 Dec 2026 7:15 PM CT: "the sd card tab needs to be better.
-- It's showing issues all the time"; 7:44 PM "Yes" to option A).
-- Tech Check (goqrnolcvqnirjmzaeyk). Additive: one new table and two functions, service_role only. cos_sd_report_v1,
-- cos_sd_save_v1, the collector's tables, cron and the camera reads are unchanged.
--
-- cos_sd_followups_v1(day): for every camera that did not pass on that day, how many nights in a row it has not passed
--   (a night with no row, or a pass, breaks the run; "estimated retention under a week" counts as a pass, as on the tab),
--   and every unit marked Tech scheduled whose date has not gone by.
-- cos_sd_schedule_set_v1(unit, until, note, by, name): marks a unit Tech scheduled until a Central date (today to 60 days
--   out), or clears it (until null). The tab and the morning email leave such a unit out of the count until that date.

create table if not exists app_private.sd_tech_scheduled (
  unit_key text primary key check (length(unit_key) between 1 and 80),
  until_day date not null,
  note text check (note is null or length(note) <= 300),
  set_by uuid,
  set_by_name text check (set_by_name is null or length(set_by_name) <= 120),
  set_at timestamptz not null default now()
);
alter table app_private.sd_tech_scheduled enable row level security;
revoke all on app_private.sd_tech_scheduled from public, anon, authenticated;

create or replace function public.cos_sd_followups_v1(p_day date)
returns jsonb language sql stable security definer set search_path = app_private, public, pg_temp as $$
  with bad as (
    select camera_device_id, day from app_private.sd_check_results
    where day between p_day - 61 and p_day
      and verdict not in ('green', 'grey')
      and coalesce(reason, '') !~* 'under a week|week ago'
  ), today as (
    select camera_device_id from bad where day = p_day
  ), nights as (
    select t.camera_device_id,
      (p_day - (select max(g)::date from generate_series(p_day - 61, p_day, interval '1 day') g
                where not exists (select 1 from bad b where b.camera_device_id = t.camera_device_id and b.day = g::date)))::int as n
    from today t
  )
  select jsonb_build_object(
    'day', p_day,
    'nights', coalesce((select jsonb_object_agg(camera_device_id::text, least(n, 61)) from nights), '{}'::jsonb),
    'scheduled', coalesce((select jsonb_agg(jsonb_build_object('unit', unit_key, 'until', until_day, 'note', note,
        'by', set_by_name, 'at', set_at) order by unit_key)
      from app_private.sd_tech_scheduled
      where until_day >= (now() at time zone 'America/Chicago')::date), '[]'::jsonb));
$$;

create or replace function public.cos_sd_schedule_set_v1(p_unit text, p_until date, p_note text, p_by uuid, p_name text)
returns jsonb language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare today date := (now() at time zone 'America/Chicago')::date; unit text := btrim(coalesce(p_unit, ''));
begin
  if unit = '' or length(unit) > 80 then raise exception 'unit is required'; end if;
  if p_until is null then
    delete from app_private.sd_tech_scheduled where unit_key = unit;
    return jsonb_build_object('ok', true, 'unit', unit, 'cleared', true);
  end if;
  if p_until < today or p_until > today + 60 then raise exception 'pick a date from today to 60 days out'; end if;
  insert into app_private.sd_tech_scheduled (unit_key, until_day, note, set_by, set_by_name, set_at)
  values (unit, p_until, nullif(left(btrim(coalesce(p_note, '')), 300), ''), p_by, left(p_name, 120), now())
  on conflict (unit_key) do update set until_day = excluded.until_day, note = excluded.note,
    set_by = excluded.set_by, set_by_name = excluded.set_by_name, set_at = now();
  return jsonb_build_object('ok', true, 'unit', unit, 'until', p_until);
end $$;

revoke all on function public.cos_sd_followups_v1(date) from public, anon, authenticated;
revoke all on function public.cos_sd_schedule_set_v1(text, date, text, uuid, text) from public, anon, authenticated;
grant execute on function public.cos_sd_followups_v1(date) to service_role;
grant execute on function public.cos_sd_schedule_set_v1(text, date, text, uuid, text) to service_role;

-- Rollback (after redeploying the previous cos-sd-check, which never calls these):
--   drop function if exists public.cos_sd_schedule_set_v1(text, date, text, uuid, text);
--   drop function if exists public.cos_sd_followups_v1(date);
--   drop table if exists app_private.sd_tech_scheduled;
