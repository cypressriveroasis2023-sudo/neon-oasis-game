-- Rollback for 20261231_unit_watchful_link.sql: the Schedules report as it was before (read live 31 Dec), then drop the new objects.
begin;
create or replace function public.cos_sched_report_v1()
 returns jsonb language sql stable security definer set search_path to 'public', 'app_private'
as $function$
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
$function$;

drop function if exists public.cos_unit_watchful_link_set_v1(text, text, text);
drop function if exists public.cos_unit_watchful_options_v1(text);
drop function if exists public.cos_unit_watchful_link_v1(text);
drop function if exists app_private.cos_unit_mhelp_site_v1(text);
drop function if exists app_private.cos_unit_norm_v1(text);
drop table if exists app_private.unit_watchful_links;
commit;
