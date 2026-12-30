-- SD cards: COS fixes what it can by itself (James, 30 Dec 2026 6:42 AM CT: "instead of a fixed button ... you trigger it
-- to fix all that stuff ... and then if it can't fix ... put on there: Somebody needs to physically look at this unit.
-- And A"). Tech Check (goqrnolcvqnirjmzaeyk). NOT APPLIED until James's go.
--
-- After the nightly SD check, cos-sd-check action `autofix` (cron, 5:00 to 10:59 AM Central; one look at 5:00 that restarts nothing) takes each card or recording
-- problem of the last completed day and:
--   1. reads the device's recording list for the last 30 minutes (recording now?)
--   2. if it is not recording, restarts that camera or recorder ONCE through cos-camera-restart (from 7:00 AM Central,
--      every guard of the Reset button applies: identity, firmware, ten / thirty minutes, one recorder sign-in)
--   3. reads again after the restart (camera 6 min, recorder 10 min)
--   4. writes what happened in plain words: fixed by COS, or "Somebody needs to physically look at this unit" and why.
-- Nothing is formatted, no setting is changed, no footage is touched.
--
-- One table and five functions, service_role only. cos_sd_report_v1, cos_sd_save_v1, the roster and cron are unchanged
-- here (the cron job and the email time are a separate step, at the end of this file, also on his go).

create table if not exists app_private.sd_autofix (
  id bigserial primary key,
  day date not null,
  unit_key text not null check (length(unit_key) between 1 and 80),
  camera_device_id bigint not null,
  kind text not null check (kind in ('camera', 'recorder')),
  problem text not null check (problem in ('none', 'partial', 'access')),
  nights int,
  state text not null default 'new' check (state in ('new', 'restart_due', 'restarting', 'fixed', 'physical', 'skipped')),
  restarted_at timestamptz,
  restart_answer text check (restart_answer is null or length(restart_answer) <= 300),
  note text check (note is null or length(note) <= 400),
  why text check (why is null or length(why) <= 400),
  tries int not null default 0,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (day, camera_device_id)
);
alter table app_private.sd_autofix enable row level security;
revoke all on app_private.sd_autofix from public, anon, authenticated;
create index if not exists sd_autofix_open on app_private.sd_autofix (day) where state not in ('fixed', 'physical', 'skipped');

-- The engine hands over the problems it found in the report; a camera already on the list for that day is left alone.
create or replace function public.cos_sd_autofix_seed_v1(p_day date, p_rows jsonb)
returns int language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare n int;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 400 then raise exception 'rows must be an array of at most 400'; end if;
  insert into app_private.sd_autofix (day, unit_key, camera_device_id, kind, problem, nights)
  select p_day, left(r->>'unit', 80), (r->>'id')::bigint, r->>'kind', r->>'problem', nullif(r->>'nights', '')::int
  from jsonb_array_elements(p_rows) r
  where coalesce(r->>'unit', '') <> '' and (r->>'id') ~ '^[0-9]{1,9}$'
  on conflict (day, camera_device_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- What is still open for that day, oldest first.
create or replace function public.cos_sd_autofix_open_v1(p_day date, p_limit int)
returns setof app_private.sd_autofix language sql stable security definer set search_path = app_private, public, pg_temp as $$
  select * from app_private.sd_autofix
  where day = p_day and state not in ('fixed', 'physical', 'skipped')
  order by id limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;

create or replace function public.cos_sd_autofix_set_v1(p_id bigint, p_state text, p_note text, p_why text, p_restarted boolean, p_answer text)
returns boolean language plpgsql security definer set search_path = app_private, public, pg_temp as $$
begin
  if p_state not in ('new', 'restart_due', 'restarting', 'fixed', 'physical', 'skipped') then raise exception 'bad state'; end if;
  update app_private.sd_autofix set
    state = p_state,
    note = coalesce(left(p_note, 400), note),
    why = coalesce(left(p_why, 400), why),
    restarted_at = case when p_restarted then now() else restarted_at end,
    restart_answer = coalesce(left(p_answer, 300), restart_answer),
    tries = tries + 1,
    checked_at = now(),
    updated_at = now()
  where id = p_id;
  return found;
end $$;

-- cos-camera-restart asks this before an automatic restart: only a device COS has just marked restart_due, never twice
-- for one day's problem, and never older than a day.
create or replace function public.cos_sd_autofix_may_restart_v1(p_camera bigint)
returns boolean language sql stable security definer set search_path = app_private, public, pg_temp as $$
  select exists (select 1 from app_private.sd_autofix
    where camera_device_id = p_camera and state = 'restart_due' and restarted_at is null and created_at > now() - interval '1 day');
$$;

-- For the tab and the email: what COS did for each camera of that day.
create or replace function public.cos_sd_autofix_read_v1(p_day date)
returns jsonb language sql stable security definer set search_path = app_private, public, pg_temp as $$
  select coalesce(jsonb_object_agg(camera_device_id::text, jsonb_build_object('state', state, 'note', note, 'why', why,
    'restartedAt', restarted_at, 'at', coalesce(checked_at, created_at))), '{}'::jsonb)
  from app_private.sd_autofix where day = p_day;
$$;

revoke all on function public.cos_sd_autofix_seed_v1(date, jsonb) from public, anon, authenticated;
revoke all on function public.cos_sd_autofix_open_v1(date, int) from public, anon, authenticated;
revoke all on function public.cos_sd_autofix_set_v1(bigint, text, text, text, boolean, text) from public, anon, authenticated;
revoke all on function public.cos_sd_autofix_may_restart_v1(bigint) from public, anon, authenticated;
revoke all on function public.cos_sd_autofix_read_v1(date) from public, anon, authenticated;
grant execute on function public.cos_sd_autofix_seed_v1(date, jsonb) to service_role;
grant execute on function public.cos_sd_autofix_open_v1(date, int) to service_role;
grant execute on function public.cos_sd_autofix_set_v1(bigint, text, text, text, boolean, text) to service_role;
grant execute on function public.cos_sd_autofix_may_restart_v1(bigint) to service_role;
grant execute on function public.cos_sd_autofix_read_v1(date) to service_role;

-- ---------- Cron, after the SQL and both functions are live (also on his go) ----------
-- The fix runs every 10 minutes from 5:00 to 10:59 AM Central (10-16 UTC covers both CST and CDT) (the function checks the Central hour itself; restarts
-- only from 7:00). Minutes 1, 11, 21, 41, 51 share only light jobs (10, 16, 71); no minute is free.
--   select cron.schedule('cos-sd-autofix', '1,11,21,41,51 10-16 * * *', $cmd$
--     select net.http_post(url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-sd-check',
--       headers:=jsonb_build_object('Content-Type','application/json','x-region','us-east-1','x-camera-cron-secret',
--         (select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')),
--       body:='{"action":"autofix"}'::jsonb, timeout_milliseconds:=150000)
--     where extract(hour from now() at time zone 'America/Chicago') between 5 and 10
--       and (now() at time zone 'America/Chicago')::date >= date '2026-12-31';$cmd$);
-- APPLIED 30 Dec 2026 ~15:00 UTC: SQL as migration cos_sd_autofix_v1, cron as job 74 with the date line above (release day was skipped), job 43 altered.
-- The morning email moves from 6:59 to 7:50 AM Central, so it carries what COS fixed (job 43):
--   select cron.alter_job(43, schedule := '50 12,13 * * *', command := $cmd$
--     select net.http_post(url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-sd-check',
--       headers:=jsonb_build_object('Content-Type','application/json','x-region','us-east-1','x-camera-cron-secret',
--         (select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')),
--       body:='{"action":"email"}'::jsonb, timeout_milliseconds:=60000) WHERE extract(hour from now() at time zone 'America/Chicago') = 7;$cmd$);
--
-- Rollback (in this order):
--   select cron.unschedule('cos-sd-autofix');
--   select cron.alter_job(43, schedule := '59 11,12 * * *', command := <the same command with "= 6">);
--   redeploy the previous cos-sd-check and cos-camera-restart loaders, then:
--   drop function if exists public.cos_sd_autofix_read_v1(date);
--   drop function if exists public.cos_sd_autofix_may_restart_v1(bigint);
--   drop function if exists public.cos_sd_autofix_set_v1(bigint, text, text, text, boolean, text);
--   drop function if exists public.cos_sd_autofix_open_v1(date, int);
--   drop function if exists public.cos_sd_autofix_seed_v1(date, jsonb);
--   drop table if exists app_private.sd_autofix;
