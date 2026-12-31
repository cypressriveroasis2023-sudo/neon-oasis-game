-- Unit to Watchful site link that does not depend on the holiday site lists (Tech Check goqrnolcvqnirjmzaeyk).
-- James 31 Dec 2026, 7:52 AM CT (Victor's card on Solar Spotter 009: "Says I can't look at the schedule"), 7:59 AM: "A yes".
-- Match Watchful and the Schedules tab learned a unit's Watchful site only from the holiday site lists, so a unit or site
-- added after the Christmas list (Duke Construction - Rock Creek Phase II: Solar Spotter 009 and 010) could not be matched
-- or compared. 16 field units (60 cameras) read "unlinked".
--
-- Order used everywhere: 1. the holiday site lists (unchanged, they also drive the holiday hold), 2. a link a person picked
-- on the unit card, 3. the unit's mHelp site name when it equals exactly one Watchful site name (letters and digits only).
-- Read 31 Dec: (3) links 36 units; where a holiday link exists too, 29 of 33 agree (4 units moved site since that list).
-- No camera, Watchful, cron, audit or holiday-list change. Additive except cos_sched_report_v1 (adds the fallback join).

create table if not exists app_private.unit_watchful_links (
  unit_norm text primary key,
  unit_key text not null,
  watchful_project_id text not null,
  watchful_name text,
  set_by text,
  set_at timestamptz not null default now()
);
alter table app_private.unit_watchful_links enable row level security;
revoke all on app_private.unit_watchful_links from public, anon, authenticated;

create or replace function app_private.cos_unit_norm_v1(p text) returns text language sql immutable
as $$ select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')) $$;

-- The unit's mHelp field record: by Product ID on any of its cameras, else family letters + number.
create or replace function app_private.cos_unit_mhelp_site_v1(p_unit text) returns text
language sql stable security definer set search_path to 'public', 'app_private'
as $$
  with u as (select array_agg(distinct mhelp_product_id::text) filter (where mhelp_product_id is not null) pids
               from public.camera_devices where unit_key = p_unit and coalesce(activation_state, '') <> 'deactivated'),
  mh as (select m.*, upper(regexp_replace(regexp_replace(m.unit_number, '\(.*?\)|HDC2|\mHD\M', '', 'gi'), '[^A-Za-z]', '', 'g')) fam,
                nullif(substring(m.unit_number from '(\d+)'), '')::int num
           from app_private.cos_mhelp_field_list m where m.placement = 'FIELD')
  select coalesce(
    (select mh.customer from mh, u where mh.mhelp_product_id::text = any(u.pids) order by mh.refreshed_at desc limit 1),
    (select mh.customer from mh where mh.fam = upper(regexp_replace(p_unit, '[^A-Za-z]', '', 'g'))
        and mh.num = nullif(substring(p_unit from '(\d+)'), '')::int order by mh.refreshed_at desc limit 1))
$$;

-- The link Match Watchful and the Schedules tab fall back to when no holiday list links the unit.
create or replace function public.cos_unit_watchful_link_v1(p_unit text) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'app_private'
as $$
declare h record; site text; n int; w record;
begin
  select * into h from app_private.unit_watchful_links where unit_norm = app_private.cos_unit_norm_v1(p_unit);
  if found and exists (select 1 from app_private.sched_watchful s where s.watchful_project_id = h.watchful_project_id) then
    return jsonb_build_object('id', h.watchful_project_id, 'name', h.watchful_name, 'source', 'hand', 'by', h.set_by, 'at', h.set_at);
  end if;
  site := app_private.cos_unit_mhelp_site_v1(p_unit);
  if site is null then return null; end if;
  select count(*) into n from app_private.sched_watchful s where app_private.cos_unit_norm_v1(s.watchful_name) = app_private.cos_unit_norm_v1(site);
  if n <> 1 then return null; end if;
  select s.watchful_project_id, s.watchful_name into w from app_private.sched_watchful s where app_private.cos_unit_norm_v1(s.watchful_name) = app_private.cos_unit_norm_v1(site);
  return jsonb_build_object('id', w.watchful_project_id, 'name', w.watchful_name, 'source', 'mhelp', 'mhelpSite', site);
end $$;

-- For the card's picker: the current link and every Watchful site, the likely ones first.
create or replace function public.cos_unit_watchful_options_v1(p_unit text) returns jsonb
language sql stable security definer set search_path to 'public', 'app_private'
as $$
  with site as (select app_private.cos_unit_mhelp_site_v1(p_unit) s),
  words as (select w from site, regexp_split_to_table(lower(coalesce(site.s, '')), '[^a-z0-9]+') w where length(w) >= 4
              and w not in ('construction', 'const', 'company', 'companies', 'group', 'services', 'svcs', 'building', 'builders',
                            'southwest', 'texas', 'storage', 'self', 'phase', 'apts', 'apartments', 'project', 'inc', 'corp', 'corporation')),
  ranked as (select s.watchful_project_id id, s.watchful_name name,
                    (select count(*) from words where position(words.w in lower(s.watchful_name)) > 0) score
               from app_private.sched_watchful s)
  select jsonb_build_object(
    'unit', p_unit, 'link', public.cos_unit_watchful_link_v1(p_unit), 'mhelpSite', (select s from site),
    'sites', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'likely', score > 0) order by score desc, name) from ranked), '[]'::jsonb))
$$;

-- A person picks (or clears, with p_project null) the unit's Watchful site.
create or replace function public.cos_unit_watchful_link_set_v1(p_unit text, p_project text, p_by text) returns jsonb
language plpgsql security definer set search_path to 'public', 'app_private'
as $$
declare nm text;
begin
  if coalesce(trim(p_unit), '') = '' or length(p_unit) > 60 then raise exception 'pick a unit'; end if;
  if p_project is null then
    delete from app_private.unit_watchful_links where unit_norm = app_private.cos_unit_norm_v1(p_unit);
    return public.cos_unit_watchful_link_v1(p_unit);
  end if;
  select watchful_name into nm from app_private.sched_watchful where watchful_project_id = p_project;
  if nm is null then raise exception 'that Watchful site is not on COS''s list'; end if;
  insert into app_private.unit_watchful_links (unit_norm, unit_key, watchful_project_id, watchful_name, set_by, set_at)
  values (app_private.cos_unit_norm_v1(p_unit), upper(trim(p_unit)), p_project, nm, left(coalesce(p_by, ''), 200), now())
  on conflict (unit_norm) do update set unit_key = excluded.unit_key, watchful_project_id = excluded.watchful_project_id,
    watchful_name = excluded.watchful_name, set_by = excluded.set_by, set_at = now();
  return public.cos_unit_watchful_link_v1(p_unit);
end $$;

revoke all on function app_private.cos_unit_norm_v1(text), app_private.cos_unit_mhelp_site_v1(text),
  public.cos_unit_watchful_link_v1(text), public.cos_unit_watchful_options_v1(text), public.cos_unit_watchful_link_set_v1(text, text, text)
  from public, anon, authenticated;
grant execute on function public.cos_unit_watchful_link_v1(text), public.cos_unit_watchful_options_v1(text),
  public.cos_unit_watchful_link_set_v1(text, text, text) to service_role;

-- Schedules tab: same report, plus the fallback link when no holiday list links the unit.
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
  fb as (select u.unit_key, public.cos_unit_watchful_link_v1(u.unit_key) l from (select distinct unit_key from camall) u),
  wf as (
    select w.watchful_project_id, w.watchful_name, w.read_at,
      coalesce(range_agg(int4range(k.key::int * 1440 + sched_min_v1(split_part(x, '-', 1), false), k.key::int * 1440 + sched_min_v1(split_part(x, '-', 2), true))) filter (where x is not null), '{}'::int4multirange) r
    from sched_watchful w left join lateral jsonb_each(w.armed_by_day) k on true left join lateral jsonb_array_elements_text(k.value) x on true
    where w.read_at > now() - interval '3 days'
    group by 1, 2, 3),
  joined as (
    select c.camera_device_id, c.unit_key, c.camera, coalesce(case when ws.watchful_project_id is not null then s.site_label end, fb.l->>'name', s.site_label) site_label,
      w.watchful_name, c.read_at cam_read, w.read_at wf_read,
      case when w.watchful_project_id is null then null else array(select g from unnest(w.r - c.r) g where upper(g) - lower(g) >= 10 order by lower(g)) end gaps,
      case when w.watchful_project_id is null then null else array(select g from unnest(c.r - w.r) g where upper(g) - lower(g) >= 10 order by lower(g)) end extras
    from camall c left join site s on s.unit_key = c.unit_key left join wsite ws on ws.site_label = s.site_label
    left join fb on fb.unit_key = c.unit_key
    left join wf w on w.watchful_project_id = coalesce(ws.watchful_project_id, fb.l->>'id')),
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

-- Rollback:
--   run 20261231_unit_watchful_link_rollback.sql (the Schedules report as it was, then the drops below).
--   drop function public.cos_unit_watchful_link_set_v1(text, text, text), public.cos_unit_watchful_options_v1(text),
--     public.cos_unit_watchful_link_v1(text), app_private.cos_unit_mhelp_site_v1(text), app_private.cos_unit_norm_v1(text);
--   drop table app_private.unit_watchful_links;
