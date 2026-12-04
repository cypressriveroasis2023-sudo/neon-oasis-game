-- STATUS 4 Dec 2026: APPLIED (live since 3 Dec; gate md5 97b3ea265937ab546da9b0474423c093). Do not re-run.
-- NOT APPLIED. Do not run this on Operations until the owner says so.
-- Operations project tughscoxralhofrckvxy only. This file does not deploy a function and does not change a cron.
--
-- Replaces public.cos_mhelp_auto_reconnect_gate (live since #672, md5 61226382140893c003810df5fd9fe30b).
-- That gate counts only outcome sign_in_refused, and only on the current token revision, so a sign-in
-- that is unavailable, a reconnect that fails or does not commit, a row left at started, or a new token
-- revision can open a sign-in on every 15-minute run.
--
-- This gate counts every row it inserts, whatever outcome the row later gets, including a row left at started:
--   at most 3 in any rolling 24 hours
--   at most 3 on one America/Chicago calendar day
--   at most 3 on one token revision inside that same rolling 24 hours
--     (a new revision does not get its own budget; the next day can open again)
--   10 minutes, then 1 hour, then 4 hours between attempts
--   6 hours after a sign_in_refused on this same token revision (the wait that is already live)
--   and, before that wait: 3 sign_in_refused on one token revision stops for good (refused_too_often).
--   That stop does not reset the next day. Unavailable, failed, and unconfirmed attempts still do.
--
-- Adds public.cos_mhelp_auto_reconnect_still_current(bigint). True only while that attempt is the newest
-- row, still started, and under 3 minutes old. service_role only.
--
-- The attempts table and both #672 functions are already live. This file does not rebuild the table,
-- does not replace cos_mhelp_auto_reconnect_result, and does not delete rows.
-- It refuses to run when the gate is missing, or when the gate md5 is neither #672 nor this replacement,
-- or when the result function md5 is not ee20806e5b0b4bb5bd0b7cd34a0216e4.
-- Rollback is a separate file, and only after the v1 loader is deployed again:
-- tech-checks/docs/db-changes/20261203_mhelp_auto_reconnect_limits_rollback_NOT_APPLIED.sql.

-- ===== APPLY =====
begin;

do $guard$
declare
  gate text;
  result text;
begin
  select md5(p.prosrc) into gate from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'cos_mhelp_auto_reconnect_gate';
  select md5(p.prosrc) into result from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'cos_mhelp_auto_reconnect_result';
  if gate is null then
    raise exception 'cos_mhelp_auto_reconnect_gate is missing; refusing to apply';
  end if;
  if gate is distinct from '61226382140893c003810df5fd9fe30b'
     and gate is distinct from '97b3ea265937ab546da9b0474423c093' then
    raise exception 'cos_mhelp_auto_reconnect_gate live md5 % is not the #672 function or this replacement', gate;
  end if;
  if result is distinct from 'ee20806e5b0b4bb5bd0b7cd34a0216e4' then
    raise exception 'cos_mhelp_auto_reconnect_result md5 % is not the #672 function', result;
  end if;
end
$guard$;

create schema if not exists cos_mhelp_placement_private;

create table if not exists cos_mhelp_placement_private.auto_reconnect_attempts(
  id bigint generated always as identity primary key,
  token_revision bigint not null,
  started_at timestamptz not null default now(),
  outcome text not null default 'started',
  finished_at timestamptz);
alter table cos_mhelp_placement_private.auto_reconnect_attempts enable row level security;

create or replace function public.cos_mhelp_auto_reconnect_gate(p_revision bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_id bigint;
  v_rolling bigint;
  v_day bigint;
  v_revision bigint;
  v_recent timestamptz;
  v_last_refused timestamptz;
  v_gap interval;
begin
  perform pg_advisory_xact_lock(hashtext('cos_mhelp_auto_reconnect'));
  if p_revision is null or p_revision < 1 then
    return jsonb_build_object('allowed', false, 'reason', 'bad_revision');
  end if;
  select
    count(*) filter (where started_at > now() - interval '24 hours'),
    count(*) filter (where (started_at at time zone 'America/Chicago')::date = (now() at time zone 'America/Chicago')::date),
    count(*) filter (where token_revision = p_revision and started_at > now() - interval '24 hours'),
    max(started_at),
    max(started_at) filter (where outcome = 'sign_in_refused' and token_revision = p_revision)
  into v_rolling, v_day, v_revision, v_recent, v_last_refused
  from cos_mhelp_placement_private.auto_reconnect_attempts;
  if (select count(*) from cos_mhelp_placement_private.auto_reconnect_attempts where token_revision = p_revision and outcome = 'sign_in_refused') >= 3 then return jsonb_build_object('allowed', false, 'reason', 'refused_too_often'); end if;
  if v_last_refused is not null and v_last_refused > now() - interval '6 hours' then
    return jsonb_build_object('allowed', false, 'reason', 'refused_recently');
  end if;
  v_gap := case
    when v_rolling >= 3 then interval '4 hours'
    when v_rolling = 2 then interval '1 hour'
    when v_rolling = 1 then interval '10 minutes'
    else interval '0'
  end;
  if v_recent is not null and v_gap > interval '0' and v_recent > now() - v_gap then
    return jsonb_build_object('allowed', false, 'reason', 'attempted_recently');
  end if;
  if v_rolling >= 3 then
    return jsonb_build_object('allowed', false, 'reason', 'rolling_limit');
  end if;
  if v_day >= 3 then
    return jsonb_build_object('allowed', false, 'reason', 'day_limit');
  end if;
  if v_revision >= 3 then
    return jsonb_build_object('allowed', false, 'reason', 'revision_limit');
  end if;
  insert into cos_mhelp_placement_private.auto_reconnect_attempts (token_revision)
  values (p_revision)
  returning id into v_id;
  return jsonb_build_object('allowed', true, 'attempt', v_id);
end
$fn$;

create or replace function public.cos_mhelp_auto_reconnect_still_current(p_attempt bigint)
returns boolean
language plpgsql
security definer
set search_path to ''
as $fn$
begin
  if p_attempt is null or p_attempt < 1 then
    return false;
  end if;
  return exists (
    select 1
    from cos_mhelp_placement_private.auto_reconnect_attempts attempt
    where attempt.id = p_attempt
      and attempt.outcome = 'started'
      and attempt.started_at > now() - interval '3 minutes'
      and not exists (
        select 1
        from cos_mhelp_placement_private.auto_reconnect_attempts newer
        where newer.id > attempt.id
      )
  );
end
$fn$;

revoke all on function public.cos_mhelp_auto_reconnect_gate(bigint) from public, anon, authenticated;
revoke all on function public.cos_mhelp_auto_reconnect_still_current(bigint) from public, anon, authenticated;
grant execute on function public.cos_mhelp_auto_reconnect_gate(bigint) to service_role;
grant execute on function public.cos_mhelp_auto_reconnect_still_current(bigint) to service_role;

do $check$
declare gate text; current text;
begin
  select md5(p.prosrc) into gate from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'cos_mhelp_auto_reconnect_gate';
  select md5(p.prosrc) into current from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'cos_mhelp_auto_reconnect_still_current';
  if gate is distinct from '97b3ea265937ab546da9b0474423c093' then
    raise exception 'cos_mhelp_auto_reconnect_gate md5 % is not this replacement', gate;
  end if;
  if current is distinct from '2463bdce458f38891a5aab16588c5868' then
    raise exception 'cos_mhelp_auto_reconnect_still_current md5 % is not this replacement', current;
  end if;
end
$check$;

commit;
