-- 2026-12-14 Match Watchful button on the unit card (James: "Make a thing where all I have to do is press a button on cos
-- in the camera to fix the schedule to match with watchful including the lights and sounds").
-- Tech Check. One row per press: the Watchful times used, and per camera the schedule it had before (saved before the
-- camera is written), what was sent, and what it read back after. Undo writes "before" back. service_role only.
create table if not exists app_private.match_watchful_runs (
  id bigserial primary key,
  at timestamptz not null default now(),
  unit_key text not null,
  watchful_project_id text,
  watchful_name text,
  armed jsonb,
  by_user uuid,
  by_email text,
  status text not null default 'running',
  cameras jsonb not null default '[]'::jsonb,
  summary jsonb,
  undone_at timestamptz,
  undone_by text,
  undo_summary jsonb
);
create index if not exists match_watchful_runs_unit on app_private.match_watchful_runs (unit_key, at desc);
revoke all on app_private.match_watchful_runs from public, anon, authenticated;

create or replace function public.cos_match_watchful_save_v1(p jsonb)
returns bigint language plpgsql security definer set search_path = app_private, public as $$
declare v_id bigint := nullif(p->>'id','')::bigint;
begin
  if v_id is null then
    insert into app_private.match_watchful_runs (unit_key, watchful_project_id, watchful_name, armed, by_user, by_email, status, cameras, summary)
    values (left(p->>'unit_key', 80), left(p->>'watchful_project_id', 60), left(p->>'watchful_name', 200), p->'armed',
            nullif(p->>'by_user','')::uuid, left(p->>'by_email', 200), coalesce(left(p->>'status', 30), 'running'),
            coalesce(p->'cameras', '[]'::jsonb), p->'summary')
    returning id into v_id;
  else
    update app_private.match_watchful_runs
       set cameras = coalesce(p->'cameras', cameras), status = coalesce(left(p->>'status', 30), status), summary = coalesce(p->'summary', summary)
     where id = v_id and undone_at is null;
  end if;
  return v_id;
end $$;

create or replace function public.cos_match_watchful_get_v1(p_id bigint)
returns jsonb language sql stable security definer set search_path = app_private, public as $$
  select to_jsonb(r) from app_private.match_watchful_runs r where r.id = p_id
$$;

create or replace function public.cos_match_watchful_last_v1(p_unit text)
returns jsonb language sql stable security definer set search_path = app_private, public as $$
  select jsonb_build_object('id', id, 'at', at, 'site', watchful_name, 'status', status, 'by', by_email, 'summary', summary,
                            'undone_at', undone_at, 'undone_by', undone_by, 'undo_summary', undo_summary)
  from app_private.match_watchful_runs where unit_key = upper(p_unit) order by at desc limit 1
$$;

create or replace function public.cos_match_watchful_undone_v1(p_id bigint, p_by text, p_summary jsonb)
returns void language sql security definer set search_path = app_private, public as $$
  update app_private.match_watchful_runs set undone_at = now(), undone_by = left(p_by, 200), undo_summary = p_summary
   where id = p_id and undone_at is null
$$;

revoke all on function public.cos_match_watchful_save_v1(jsonb) from public, anon, authenticated;
revoke all on function public.cos_match_watchful_get_v1(bigint) from public, anon, authenticated;
revoke all on function public.cos_match_watchful_last_v1(text) from public, anon, authenticated;
revoke all on function public.cos_match_watchful_undone_v1(bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.cos_match_watchful_save_v1(jsonb) to service_role;
grant execute on function public.cos_match_watchful_get_v1(bigint) to service_role;
grant execute on function public.cos_match_watchful_last_v1(text) to service_role;
grant execute on function public.cos_match_watchful_undone_v1(bigint, text, jsonb) to service_role;

-- Rollback:
-- drop function if exists public.cos_match_watchful_undone_v1(bigint, text, jsonb);
-- drop function if exists public.cos_match_watchful_last_v1(text);
-- drop function if exists public.cos_match_watchful_get_v1(bigint);
-- drop function if exists public.cos_match_watchful_save_v1(jsonb);
-- drop table if exists app_private.match_watchful_runs;
