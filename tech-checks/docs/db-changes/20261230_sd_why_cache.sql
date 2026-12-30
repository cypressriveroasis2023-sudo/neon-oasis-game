-- SD report: keep COS's "why" per day instead of working it out on every open (30 Dec 2026, James: "Proceed with your recommendations").
-- Why: cos_sd_report_v1 called cos_sd_why_v1 on every read. It is ~0.6 s on a quiet database, but when the database is busy the
-- report hit the 8 s limit (18 failures 29-30 Dec, in bursts of three at once).
-- The cache is keyed by a fingerprint of that day's results (camera, verdict, checked time, gaps), so any new check, follow-up or
-- gaps save makes the next read work it out again once. Nothing else in the report changes.
-- APPLIED 30 Dec 2026 ~14:36 UTC as migration sd_why_cache_v1 (James 8:35 AM CT: "try again"). Checked: cached and live why identical for 28 and 29 Dec; report 1.2 s first read, 0.1 s after. Rollback at the bottom.

create table if not exists app_private.sd_why_cache (
  day date primary key,
  fp text not null,
  rows jsonb not null,
  computed_at timestamptz not null default now()
);
alter table app_private.sd_why_cache enable row level security;
revoke all on app_private.sd_why_cache from public, anon, authenticated;

create or replace function app_private.cos_sd_why_cached_v1(p_day date)
returns table(camera_device_id bigint, cause text, found text, fix text)
language plpgsql security definer set search_path to ''
as $$
declare v_fp text; v_rows jsonb;
begin
  select md5(coalesce(string_agg(r.camera_device_id::text || '|' || coalesce(r.verdict,'') || '|' || coalesce(r.checked_at::text,'')
           || '|' || coalesce(md5(r.gaps::text),''), ',' order by r.camera_device_id), ''))
    into v_fp from app_private.sd_check_results r where r.day = p_day;
  select c.rows into v_rows from app_private.sd_why_cache c where c.day = p_day and c.fp = v_fp;
  if v_rows is null then
    select coalesce(jsonb_agg(jsonb_build_object('id', w.camera_device_id, 'cause', w.cause, 'found', w.found, 'fix', w.fix)), '[]'::jsonb)
      into v_rows from public.cos_sd_why_v1(p_day) w;
    insert into app_private.sd_why_cache(day, fp, rows, computed_at) values (p_day, v_fp, v_rows, now())
      on conflict (day) do update set fp = excluded.fp, rows = excluded.rows, computed_at = excluded.computed_at;
    delete from app_private.sd_why_cache where day < current_date - 40;
  end if;
  return query select (e->>'id')::bigint, e->>'cause', e->>'found', e->>'fix' from jsonb_array_elements(v_rows) e;
end $$;
revoke all on function app_private.cos_sd_why_cached_v1(date) from public, anon, authenticated;

-- cos_sd_report_v1: one anchored edit, the why call now reads the cache.
do $$
declare v_src text; v_new text;
begin
  select pg_get_functiondef('public.cos_sd_report_v1(date)'::regprocedure) into v_src;
  if position('public.cos_sd_why_v1((select day from d))' in v_src) = 0 then
    raise exception 'cos_sd_report_v1 no longer has the expected why call; not changed';
  end if;
  v_new := replace(v_src, 'public.cos_sd_why_v1((select day from d))', 'app_private.cos_sd_why_cached_v1((select day from d))');
  execute v_new;
end $$;

-- Rollback:
-- do $$ declare s text; begin select pg_get_functiondef('public.cos_sd_report_v1(date)'::regprocedure) into s;
--   execute replace(s, 'app_private.cos_sd_why_cached_v1((select day from d))', 'public.cos_sd_why_v1((select day from d))'); end $$;
-- drop function app_private.cos_sd_why_cached_v1(date); drop table app_private.sd_why_cache;
