-- COS schedule check v1 (James Martin, 11 Dec 2026: "Schedules mismatch - watchful and the camera itself not matching what
-- watchful schedule says"; chose option A: part of the nightly SD check, in the 6:59 AM email and on the SD cards tab).
-- Read only everywhere: the SD check reads each Alibi camera's intrusion week plan while it is signed in for the SD card,
-- and a nightly step reads each Watchful site's arming schedule. Nothing is written to a camera or to Watchful.
-- A GAP is time Watchful is armed but the camera is not detecting (alarms missed). EXTRA is the camera detecting while
-- Watchful is not armed (extra daytime events only). Pieces under 10 minutes are ignored (05:59:59 vs 06:00 and the like).
-- Site <-> unit links come from the holiday lists (holiday_site_units, holiday_watchful_sites) until a full map exists.

create table if not exists app_private.sched_camera_plans (
  camera_device_id bigint primary key,
  unit_key text not null,
  camera text,
  plan jsonb not null,
  read_at timestamptz not null default now()
);
create table if not exists app_private.sched_watchful (
  watchful_project_id text primary key,
  watchful_name text,
  time_zone text,
  armed_by_day jsonb not null,
  read_at timestamptz not null default now()
);
revoke all on app_private.sched_camera_plans, app_private.sched_watchful from public, anon, authenticated;

create or replace function public.cos_sched_plan_save_v1(p_rows jsonb) returns integer
language sql security definer set search_path = public, app_private as $$
  with r as (
    select (x->>'camera_device_id')::bigint id, x->>'unit_key' unit_key, x->>'camera' camera, x->'plan' plan
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x
    where jsonb_typeof(x->'plan'->'Day') = 'array'
  ), up as (
    insert into app_private.sched_camera_plans as t (camera_device_id, unit_key, camera, plan, read_at)
    select id, unit_key, camera, plan, now() from r
    on conflict (camera_device_id) do update set unit_key = excluded.unit_key, camera = excluded.camera, plan = excluded.plan, read_at = now()
    returning 1)
  select count(*)::int from up;
$$;

create or replace function public.cos_sched_watchful_save_v1(p_rows jsonb) returns integer
language sql security definer set search_path = public, app_private as $$
  with r as (
    select x->>'id' id, x->>'name' name, x->>'tz' tz, x->'armed' armed
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x
    where x->>'id' is not null and jsonb_typeof(x->'armed') = 'object'
  ), up as (
    insert into app_private.sched_watchful as t (watchful_project_id, watchful_name, time_zone, armed_by_day, read_at)
    select id, name, tz, armed, now() from r
    on conflict (watchful_project_id) do update set watchful_name = excluded.watchful_name, time_zone = excluded.time_zone, armed_by_day = excluded.armed_by_day, read_at = now()
    returning 1)
  select count(*)::int from up;
$$;

-- minutes from midnight; an end of hh:mm:59 counts as the next whole minute
create or replace function app_private.sched_min_v1(t text, endish boolean) returns integer
language sql immutable as $$
  select (extract(epoch from t::time) / 60)::int + case when endish and t like '%:59' then 1 else 0 end
$$;
create or replace function app_private.sched_hm_v1(m integer) returns text
language sql immutable as $$
  select (array['Sun','Mon','Tue','Wed','Thu','Fri','Sat'])[(m / 1440) % 7 + 1] || ' ' ||
    ltrim(to_char(make_time(((m % 1440) / 60) % 24, m % 60, 0), 'HH12:MI AM'), '0')
$$;

-- "Mon 5:00 AM to 7:30 PM": the day is named once when the span stays in one day
create or replace function app_private.sched_span_v1(lo integer, hi integer) returns text
language sql immutable as $$
  select case when lo / 1440 = (hi - 1) / 1440 and hi % 1440 <> 0
    then sched_hm_v1(lo) || ' to ' || substr(sched_hm_v1(hi), 5)
    else sched_hm_v1(lo) || ' to ' || sched_hm_v1(hi) end
$$;

create or replace function public.cos_sched_report_v1() returns jsonb
language sql stable security definer set search_path = public, app_private as $$
  with site as (select distinct on (unit_key) unit_key, site_label from holiday_site_units order by unit_key, created_at desc),
  wsite as (select distinct on (site_label) site_label, watchful_project_id from holiday_watchful_sites where watchful_project_id is not null order by site_label, matched_at desc),
  cam as (
    select p.camera_device_id, p.unit_key, p.camera, p.read_at,
      range_agg(int4range((d->>'ID')::int * 1440 + sched_min_v1(s->>'Begin', false), (d->>'ID')::int * 1440 + sched_min_v1(s->>'End', true))) r
    from sched_camera_plans p, jsonb_array_elements(p.plan->'Day') d, jsonb_array_elements(d->'TimeSection') s
    where p.read_at > now() - interval '3 days' and s->>'Begin' <> '24:00:00' and s->>'Begin' < s->>'End'
    group by 1, 2, 3, 4),
  camall as (select p.camera_device_id, p.unit_key, p.camera, p.read_at, coalesce(c.r, '{}'::int4multirange) r
    from sched_camera_plans p left join cam c using (camera_device_id) where p.read_at > now() - interval '3 days'),
  wf as (
    select w.watchful_project_id, w.watchful_name, w.read_at,
      coalesce(range_agg(int4range(k.key::int * 1440 + sched_min_v1(split_part(x, '-', 1), false), k.key::int * 1440 + sched_min_v1(split_part(x, '-', 2), true))), '{}'::int4multirange) r
    from sched_watchful w left join lateral jsonb_each(w.armed_by_day) k on true left join lateral jsonb_array_elements_text(k.value) x on true
    where w.read_at > now() - interval '3 days'
    group by 1, 2, 3),
  joined as (
    select c.camera_device_id, c.unit_key, c.camera, s.site_label, w.watchful_name, c.read_at cam_read, w.read_at wf_read,
      case when w.watchful_project_id is null then null else array(select g from unnest(w.r - c.r) g where upper(g) - lower(g) >= 10 order by lower(g)) end gaps,
      case when w.watchful_project_id is null then null else array(select g from unnest(c.r - w.r) g where upper(g) - lower(g) >= 10 order by lower(g)) end extras
    from camall c left join site s on s.unit_key = c.unit_key left join wsite ws on ws.site_label = s.site_label
    left join wf w on w.watchful_project_id = ws.watchful_project_id),
  rows as (
    select j.*, (select coalesce(sum(upper(g) - lower(g)), 0) from unnest(gaps) g)::int gap_min,
      (select coalesce(sum(upper(g) - lower(g)), 0) from unnest(extras) g)::int extra_min
    from joined j),
  judged as (
    select r.*, case when watchful_name is null then 'unlinked' when gap_min >= 15 then 'gap' when extra_min >= 15 then 'extra' else 'match' end verdict
    from rows r)
  select jsonb_build_object(
    'checkedAt', (select max(read_at) from sched_camera_plans),
    'watchfulAt', (select max(read_at) from sched_watchful),
    'counts', jsonb_build_object(
      'gap', count(*) filter (where verdict = 'gap'), 'extra', count(*) filter (where verdict = 'extra'),
      'match', count(*) filter (where verdict = 'match'), 'unlinked', count(*) filter (where verdict = 'unlinked')),
    'cameras', coalesce(jsonb_agg(jsonb_build_object(
      'id', camera_device_id, 'unit', unit_key, 'camera', camera, 'site', site_label, 'watchful', watchful_name, 'verdict', verdict,
      'gapMin', gap_min, 'extraMin', extra_min,
      'gaps', (select coalesce(jsonb_agg(sched_span_v1(lower(g), upper(g)) order by lower(g)), '[]'::jsonb) from (select g from unnest(gaps) g limit 4) q),
      'extras', (select coalesce(jsonb_agg(sched_span_v1(lower(g), upper(g)) order by lower(g)), '[]'::jsonb) from (select g from unnest(extras) g limit 2) q)
    ) order by case verdict when 'gap' then 0 when 'extra' then 1 when 'match' then 2 else 3 end, gap_min desc, unit_key, camera) filter (where verdict in ('gap', 'extra')), '[]'::jsonb))
  from judged;
$$;

revoke all on function public.cos_sched_plan_save_v1(jsonb), public.cos_sched_watchful_save_v1(jsonb), public.cos_sched_report_v1() from public, anon, authenticated;
grant execute on function public.cos_sched_plan_save_v1(jsonb), public.cos_sched_watchful_save_v1(jsonb), public.cos_sched_report_v1() to service_role;
