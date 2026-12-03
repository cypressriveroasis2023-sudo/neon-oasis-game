-- Operations (tughscoxralhofrckvxy): today's mHelpDesk schedule for the COS wall board (James, 3 Dec 2026).
-- Read-only at mHelpDesk. The edge function cos-mhelp-schedule saves a projected day here; the board reads it.
-- No existing object changes. Migration name: cos_mhelp_schedule_v1.
create schema if not exists cos_mhelp_schedule_private;
revoke all on schema cos_mhelp_schedule_private from public, anon, authenticated;

create table if not exists cos_mhelp_schedule_private.days(
  day date primary key,
  read_at timestamptz not null,
  jobs jsonb not null check (jsonb_typeof(jobs)='array' and jsonb_array_length(jobs)<=200)
);
create table if not exists cos_mhelp_schedule_private.state(
  singleton boolean primary key default true check (singleton),
  last_attempt_at timestamptz, last_ok_at timestamptz, last_reason text check (last_reason is null or last_reason ~ '^[a-z_]{1,40}$')
);
insert into cos_mhelp_schedule_private.state(singleton) values(true) on conflict do nothing;
-- Names that rarely change, so a run does not ask mHelpDesk for them every 15 minutes.
create table if not exists cos_mhelp_schedule_private.names(
  kind text not null check (kind in ('team','customer')),
  id bigint not null check (id>0),
  name text not null check (length(name) between 1 and 200),
  read_at timestamptz not null default now(),
  primary key(kind,id)
);
alter table cos_mhelp_schedule_private.days enable row level security;
alter table cos_mhelp_schedule_private.state enable row level security;
alter table cos_mhelp_schedule_private.names enable row level security;
revoke all on all tables in schema cos_mhelp_schedule_private from public, anon, authenticated;

-- Saved names younger than 7 days: {"team":{"id":"name"},"customer":{...}}.
create or replace function public.cos_mhelp_schedule_names() returns jsonb
language plpgsql security definer set search_path to '' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  return jsonb_build_object(
    'team', coalesce((select jsonb_object_agg(id::text,name) from cos_mhelp_schedule_private.names where kind='team' and read_at>now()-interval '7 days'),'{}'::jsonb),
    'customer', coalesce((select jsonb_object_agg(id::text,name) from cos_mhelp_schedule_private.names where kind='customer' and read_at>now()-interval '7 days'),'{}'::jsonb));
end$$;

-- One completed read of a day. Names read this run are kept. Days older than 14 are dropped.
create or replace function public.cos_mhelp_schedule_save(p_day date, p_jobs jsonb, p_names jsonb default '[]'::jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare n jsonb;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  if p_day is null or p_day<current_date-2 or p_day>current_date+2 or jsonb_typeof(p_jobs)<>'array' or jsonb_array_length(p_jobs)>200
     or jsonb_typeof(p_names)<>'array' or jsonb_array_length(p_names)>200 then raise exception 'Invalid schedule'; end if;
  for n in select * from jsonb_array_elements(p_names) loop
    insert into cos_mhelp_schedule_private.names(kind,id,name,read_at) values(n->>'kind',(n->>'id')::bigint,n->>'name',now())
    on conflict(kind,id) do update set name=excluded.name, read_at=excluded.read_at;
  end loop;
  insert into cos_mhelp_schedule_private.days(day,read_at,jobs) values(p_day,now(),p_jobs)
  on conflict(day) do update set read_at=excluded.read_at, jobs=excluded.jobs;
  update cos_mhelp_schedule_private.state set last_attempt_at=now(), last_ok_at=now(), last_reason=null where singleton;
  delete from cos_mhelp_schedule_private.days where day<current_date-14;
  return jsonb_build_object('saved',true,'jobs',jsonb_array_length(p_jobs));
end$$;

create or replace function public.cos_mhelp_schedule_fail(p_reason text) returns jsonb
language plpgsql security definer set search_path to '' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  if p_reason is null or p_reason !~ '^[a-z_]{1,40}$' then raise exception 'Invalid reason'; end if;
  update cos_mhelp_schedule_private.state set last_attempt_at=now(), last_reason=p_reason where singleton;
  return jsonb_build_object('recorded',true);
end$$;

-- The board's read: one Chicago day as last saved, and how the latest attempt went.
create or replace function public.cos_mhelp_schedule_read(p_day date) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare d cos_mhelp_schedule_private.days; s cos_mhelp_schedule_private.state;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  select * into d from cos_mhelp_schedule_private.days where day=p_day;
  select * into s from cos_mhelp_schedule_private.state where singleton;
  return jsonb_build_object('day',p_day,'readAt',d.read_at,'jobs',coalesce(d.jobs,'[]'::jsonb),'saved',d.day is not null,
    'lastAttemptAt',s.last_attempt_at,'lastOkAt',s.last_ok_at,'lastReason',s.last_reason);
end$$;

revoke all on function public.cos_mhelp_schedule_names() from public, anon, authenticated;
revoke all on function public.cos_mhelp_schedule_save(date,jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.cos_mhelp_schedule_fail(text) from public, anon, authenticated;
revoke all on function public.cos_mhelp_schedule_read(date) from public, anon, authenticated;
grant execute on function public.cos_mhelp_schedule_names() to service_role;
grant execute on function public.cos_mhelp_schedule_save(date,jsonb,jsonb) to service_role;
grant execute on function public.cos_mhelp_schedule_fail(text) to service_role;
grant execute on function public.cos_mhelp_schedule_read(date) to service_role;

-- Tech Check cron job 20 (applied 3 Dec 2026 ~16:40 UTC):
-- select cron.schedule('cos-mhelp-schedule-refresh', '23,31,53,59 10-23,0-1 * * *', $$select net.http_post(url := 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-mhelp-schedule', headers := jsonb_build_object('Content-Type','application/json','x-camera-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')), body := '{"action":"refresh"}'::jsonb, timeout_milliseconds := 75000);$$);

-- 3 Dec 2026 ~21:45 UTC (James: "yes" to every 10 minutes):
-- select cron.alter_job((select jobid from cron.job where jobname='cos-mhelp-schedule-refresh'), schedule := '3,13,23,33,43,53 12-23,0 * * *');
-- Back to the first schedule: schedule := '23,31,53,59 10-23,0-1 * * *'

-- Rollback:
-- select cron.unschedule('cos-mhelp-schedule-refresh');   -- on Tech Check, first
-- drop function if exists public.cos_mhelp_schedule_read(date), public.cos_mhelp_schedule_fail(text),
--   public.cos_mhelp_schedule_save(date,jsonb,jsonb), public.cos_mhelp_schedule_names();
-- drop schema if exists cos_mhelp_schedule_private cascade;
