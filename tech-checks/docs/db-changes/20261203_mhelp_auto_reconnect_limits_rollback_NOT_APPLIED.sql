-- NOT APPLIED. Do not run this until the owner says so.
-- Operations project tughscoxralhofrckvxy only. This file does not deploy a function and does not change a cron.
--
-- Order, and only this order:
--   (a) FIRST redeploy the v1 loader. That is commit c26fea512eafd60741430289f751df549421c3e4,
--       or the v1 archive cad0d021d575b596645566cbee55f252cfbd84d42217063748f0b78cb3093200.
--   (b) THEN run this file.
-- Dropping still_current while the replacement function is still deployed lets every 15-minute run
-- sign in and save nothing. Put the v1 loader back first.
--
-- Go-live step 1 cannot be re-run: it uses create function, which fails once the gate exists, and it
-- has no guard and no transaction. This file is create or replace, guarded, and one transaction.
-- The restored gate body is the live #672 text. Its md5 is 61226382140893c003810df5fd9fe30b.
-- The gate this undoes is md5 97b3ea265937ab546da9b0474423c093.

-- ===== APPLY =====
begin;

do $guard$
declare g text := (
  select md5(p.prosrc) from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'cos_mhelp_auto_reconnect_gate'
);
begin
  if g is distinct from '97b3ea265937ab546da9b0474423c093'
     and g is distinct from '61226382140893c003810df5fd9fe30b' then
    raise exception 'gate md5 % is neither the replacement nor #672; stop', g;
  end if;
end
$guard$;

create or replace function public.cos_mhelp_auto_reconnect_gate(p_revision bigint) returns jsonb
language plpgsql security definer set search_path to '' as $fn$
declare v_id bigint; v_refused integer; v_last_refused timestamptz; v_recent timestamptz;
begin
  perform pg_advisory_xact_lock(hashtext('cos_mhelp_auto_reconnect'));
  if p_revision is null or p_revision < 1 then return jsonb_build_object('allowed', false, 'reason', 'bad_revision'); end if;
  select count(*) filter (where outcome = 'sign_in_refused'), max(started_at) filter (where outcome = 'sign_in_refused'), max(started_at)
    into v_refused, v_last_refused, v_recent
    from cos_mhelp_placement_private.auto_reconnect_attempts where token_revision = p_revision;
  if v_refused >= 3 then return jsonb_build_object('allowed', false, 'reason', 'refused_too_often'); end if;
  if v_last_refused > now() - interval '6 hours' then return jsonb_build_object('allowed', false, 'reason', 'refused_recently'); end if;
  if v_recent > now() - interval '10 minutes' then return jsonb_build_object('allowed', false, 'reason', 'attempted_recently'); end if;
  insert into cos_mhelp_placement_private.auto_reconnect_attempts (token_revision) values (p_revision) returning id into v_id;
  return jsonb_build_object('allowed', true, 'attempt', v_id);
end $fn$;

revoke all on function public.cos_mhelp_auto_reconnect_gate(bigint) from public, anon, authenticated;
grant execute on function public.cos_mhelp_auto_reconnect_gate(bigint) to service_role;
drop function if exists public.cos_mhelp_auto_reconnect_still_current(bigint);

do $check$
begin
  if (
    select md5(p.prosrc) from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'cos_mhelp_auto_reconnect_gate'
  ) is distinct from '61226382140893c003810df5fd9fe30b' then
    raise exception 'rollback gate md5 mismatch';
  end if;
end
$check$;

commit;
