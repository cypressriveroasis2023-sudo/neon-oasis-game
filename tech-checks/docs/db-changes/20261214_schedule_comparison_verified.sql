-- Forward repair; the release evidence records its deployment status.
-- COS Schedule vs Watchful: exact per-camera freshness and complete comparison details.
-- Based on the deployed Tech Check definitions read on 14 Dec 2026. The existing
-- SECURITY DEFINER/search_path and ACLs are preserved by CREATE OR REPLACE.
-- No camera, Watchful, schedule cache, table, cron or permission change is made.
-- Rollback: restore sched_min_v1 and cos_sched_report_v1 from
-- tech-checks/database-maintenance/cos-schedule-check-v1.sql at 6d3af99983b0436124c5068bfd77e4c423bb42c7.
-- Restore cos_cam_setting_recent_v1 from 20261213_camera_settings.sql and
-- cos_match_watchful_last_v1 from 20261214_match_watchful.sql at the same commit.
begin;

do $$
begin
  if to_regprocedure('app_private.sched_min_v1(text,boolean)') is null
     or to_regprocedure('public.cos_sched_report_v1()') is null
     or to_regprocedure('public.cos_cam_setting_recent_v1(bigint,integer)') is null
     or to_regprocedure('public.cos_match_watchful_last_v1(text)') is null then
    raise exception 'Existing COS schedule comparison and camera history functions are required';
  end if;
end;
$$;

-- PostgreSQL numeric-to-integer casts round. Floor first so 23:59:59 ends at
-- minute 1440, never 1441, while retaining the existing inclusive :59 rule.
create or replace function app_private.sched_min_v1(t text, endish boolean) returns integer
language sql immutable as $$
  select floor(extract(epoch from t::time) / 60)::int + case when endish and t like '%:59' then 1 else 0 end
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
      and coalesce(lower(p.plan->>'Enabled'), '1') not in ('0', 'false')
      and coalesce(lower(d->>'Enabled'), '1') not in ('0', 'false')
      and coalesce(lower(s->>'Enabled'), '1') not in ('0', 'false')
    group by 1, 2, 3, 4),
  camall as (select p.camera_device_id, p.unit_key, p.camera, p.read_at, coalesce(c.r, '{}'::int4multirange) r
    from sched_camera_plans p left join cam c using (camera_device_id) where p.read_at > now() - interval '3 days'),
  wf as (
    select w.watchful_project_id, w.watchful_name, w.read_at,
      coalesce(range_agg(int4range(k.key::int * 1440 + sched_min_v1(split_part(x, '-', 1), false), k.key::int * 1440 + sched_min_v1(split_part(x, '-', 2), true))) filter (where x is not null), '{}'::int4multirange) r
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
      'cameraAt', cam_read, 'watchfulAt', wf_read,
      'gapMin', gap_min, 'extraMin', extra_min,
      'gaps', (select coalesce(jsonb_agg(sched_span_v1(lower(g), upper(g)) order by lower(g)), '[]'::jsonb) from (select g from unnest(gaps) g order by lower(g) limit 56) q),
      'extras', (select coalesce(jsonb_agg(sched_span_v1(lower(g), upper(g)) order by lower(g)), '[]'::jsonb) from (select g from unnest(extras) g order by lower(g) limit 56) q)
    ) order by case verdict when 'gap' then 0 when 'extra' then 1 when 'match' then 2 else 3 end, gap_min desc, unit_key, camera), '[]'::jsonb))
  from judged;
$$;

-- Preserve existing history fields and expose the actual audit identity/status.
-- A saved pending baseline is not an observed failure or a verified change.
create or replace function public.cos_cam_setting_recent_v1(p_camera bigint, p_limit int default 10)
returns jsonb language sql stable security definer set search_path = app_private, public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', at, 'setting', setting, 'before', before, 'after', after,
    'ok', ok, 'by', by_email, 'answer', answer) order by at desc, id desc), '[]'::jsonb)
  from (select * from app_private.camera_setting_changes where camera_device_id = p_camera order by at desc, id desc limit least(greatest(p_limit,1),50)) x
$$;

-- A later no-op press must not hide the latest recoverable change on reload.
-- The undo endpoint still proves the current values and rejects conflicts.
create or replace function public.cos_match_watchful_last_v1(p_unit text)
returns jsonb language sql stable security definer set search_path = app_private, public as $$
  with last_run as (
    select * from app_private.match_watchful_runs where unit_key = upper(p_unit) order by id desc limit 1
  ), undoable as (
    select r.id, r.at from app_private.match_watchful_runs r
    where r.unit_key = upper(p_unit) and r.undone_at is null
      and exists (
        select 1 from jsonb_array_elements(case when jsonb_typeof(r.cameras) = 'array' then r.cameras else '[]'::jsonb end) c,
          lateral jsonb_each(case when jsonb_typeof(c->'pages') = 'object' then c->'pages' else '{}'::jsonb end) p
        where p.value->'written' = 'true'::jsonb or p.value->'attempted' = 'true'::jsonb
      )
    order by r.id desc limit 1
  )
  select jsonb_build_object('id', r.id, 'at', r.at, 'site', r.watchful_name, 'status', r.status, 'by', r.by_email, 'summary', r.summary,
    'undone_at', r.undone_at, 'undone_by', r.undone_by, 'undo_summary', r.undo_summary, 'undo_id', u.id, 'undo_at', u.at)
  from last_run r left join undoable u on true
$$;

commit;
