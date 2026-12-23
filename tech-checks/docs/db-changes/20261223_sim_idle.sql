-- Idle SIMs (More > Idle SIMs). James Martin, 23 Dec 2026: "Okay let's do all upgrades"; the seventh of eight:
-- the SIM cards COS is likely still paying for on routers that have gone dark.
--
-- STATUS: APPLIED 23 Dec 2026 ~18:45 UTC to Tech Check (goqrnolcvqnirjmzaeyk) as migration `cos_sim_idle_v1`, on James's
-- "A" (12:43 PM CT). Read back after: RLS on, 0 policies, anon and authenticated can neither read the table nor run
-- either function, service_role can; the read answered 61 dark routers on units and 32 on no unit. Then the new
-- function cos-sim-idle v1 was deployed (verify_jwt off; record tech-checks/docs/cos-sim-idle-v1-entry/index.ts).
--
-- One new table and two new functions. No cron job, audit action or existing object changes.
--
--   app_private.sim_idle_keeps  (RLS on, no policy: only the server reads it)
--     "Keep this SIM": the Owner's decision that a dark router's SIM stays on (a spare going back out).
--     It hides the router from the to-decide count for 90 days, then it comes back. One row per router serial.
--
--   public.cos_sim_idle_keep_v1(serial, keep, unit, actor, name)  (service_role only)
--     Saves or removes that decision. Only for a serial COS knows (a linked router or one on the InHand account).
--
--   public.cos_sim_idle_v1()  (service_role only)
--     Every InHand router COS knows that has been offline in every half-hour pull for 14 days or more, with
--     where mHelp places its unit, the last connection InHand recorded, and whether a SIM cancellation was
--     already emailed from COS. Also the routers on the InHand account that sit on no COS unit and are dark,
--     and the spare SIMs in the drawer.
--
--     "Dark since" comes from inhand_private.router_watch, which COS fills from each pull (first run 26 Nov
--     2026). A router that has been online at least once since then carries the exact pull it went dark at.
--     One that has never been online since the watch began carries the earliest time COS can vouch for (the
--     watch's start, or the day the router was linked if that is later) and `atLeast: true`. A connection
--     InHand itself recorded after either of those always wins, so a brief connection between pulls resets it.
--
--     COS cannot see the carrier's bill. This function never says a SIM is active; the screen says so.
--
-- Rollback:
--   drop function if exists public.cos_sim_idle_v1();
--   drop function if exists public.cos_sim_idle_keep_v1(text, boolean, text, uuid, text);
--   drop table if exists app_private.sim_idle_keeps;

create table if not exists app_private.sim_idle_keeps (
  serial text primary key check (serial ~ '^[A-Z0-9-]{6,40}$'),
  unit_name text check (unit_name is null or length(unit_name) <= 120),
  kept_by uuid not null,
  kept_by_name text not null check (length(kept_by_name) <= 80),
  kept_at timestamptz not null default now(),
  until timestamptz not null
);
alter table app_private.sim_idle_keeps enable row level security;
revoke all on app_private.sim_idle_keeps from public, anon, authenticated;

create or replace function public.cos_sim_idle_keep_v1(p_serial text, p_keep boolean, p_unit text, p_actor uuid, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_serial text := upper(btrim(coalesce(p_serial, ''))); v_until timestamptz;
begin
  if p_actor is null or p_keep is null or v_serial !~ '^[A-Z0-9-]{6,40}$' then return jsonb_build_object('ok', false, 'error', 'bad_request'); end if;
  if not exists (select 1 from public.camera_unit_routers where upper(btrim(inhand_serial)) = v_serial)
     and not exists (select 1 from inhand_private.unmatched_routers where upper(btrim(serial)) = v_serial) then
    return jsonb_build_object('ok', false, 'error', 'unknown_router');
  end if;
  if p_keep then
    v_until := now() + interval '90 days';
    insert into app_private.sim_idle_keeps (serial, unit_name, kept_by, kept_by_name, kept_at, until)
    values (v_serial, nullif(left(btrim(coalesce(p_unit, '')), 120), ''), p_actor, left(coalesce(nullif(btrim(p_name), ''), 'COS Owner'), 80), now(), v_until)
    on conflict (serial) do update set unit_name = excluded.unit_name, kept_by = excluded.kept_by, kept_by_name = excluded.kept_by_name,
      kept_at = excluded.kept_at, until = excluded.until;
    return jsonb_build_object('ok', true, 'serial', v_serial, 'kept', true, 'until', v_until);
  end if;
  delete from app_private.sim_idle_keeps where serial = v_serial;
  return jsonb_build_object('ok', true, 'serial', v_serial, 'kept', false);
end $$;
revoke all on function public.cos_sim_idle_keep_v1(text, boolean, text, uuid, text) from public, anon, authenticated;
grant execute on function public.cos_sim_idle_keep_v1(text, boolean, text, uuid, text) to service_role;

create or replace function public.cos_sim_idle_v1()
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
with pull as (
    select max(started_at) filter (where ok) as last_ok from inhand_private.pull_runs
  ), started as (
    select coalesce(min(since), now()) as at from inhand_private.router_watch
  ), pairs as materialized (
    select unit_key, mhelp_product_id::text pid from app_private.cos_mhelp_unit_link
    union
    select unit_key, mhelp_product_id from public.camera_devices
     where nullif(btrim(mhelp_product_id), '') is not null and nullif(btrim(unit_key), '') is not null
  ), candidates as (
    select *, count(*) over(partition by pid) per_id, count(*) over(partition by unit_key) per_unit from pairs
  ), bound as (
    -- The same rule the router screen uses: a Product ID counts only when it names one unit and the unit one ID.
    select unit_key, pid from candidates where per_id = 1 and per_unit = 1
  ), listed as materialized (
    select mhelp_product_id pid, unit_number, placement, lifecycle, hold_reason, customer,
           upper(regexp_replace(unit_number, '[^A-Za-z0-9]', '', 'g')) as name_key,
           count(*) over(partition by upper(regexp_replace(unit_number, '[^A-Za-z0-9]', '', 'g'))) as same_name
    from app_private.cos_mhelp_field_list
    where placement_observed_at between now() - interval '24 hours' and now()
  ), linked as (
    select unit_key, max(created_at) as at from public.camera_inventory_audit
    where action = 'ADD_ROUTER_LINK' and unit_key is not null group by unit_key
  ), asked as (
    select upper(regexp_replace(unit_name, '[^A-Za-z0-9]', '', 'g')) as name_key, max(sent_at) as at
    from app_private.vendor_requests
    where kind in ('sim_cancel_vendera', 'sim_cancel_simetry') and state = 'sent' and sent_at is not null
    group by 1
  ), keeps as (
    select serial, kept_at, kept_by_name, until from app_private.sim_idle_keeps where until > now()
  ), cams as (
    select upper(regexp_replace(unit_key, '[^A-Za-z0-9]', '', 'g')) as name_key, count(*) as n
    from public.camera_devices where activation_state = 'active' group by 1
  ), dark as (
    select r.unit_key, upper(btrim(r.inhand_serial)) as serial, r.router_model, r.inhand_carrier, r.last_online_at,
           upper(regexp_replace(r.unit_key, '[^A-Za-z0-9]', '', 'g')) as name_key,
           -- InHand's own last connection can be newer than anything a half-hour pull caught; it always wins.
           greatest(coalesce(r.last_online_at, '-infinity'),
             case when w.seen_online and w.since is not null then w.since
                  else greatest((select at from started), r.created_at, coalesce(l.at, '-infinity')) end) as since,
           not (w.seen_online and w.since is not null) as at_least
    from public.camera_unit_routers r
    join inhand_private.router_watch w on upper(btrim(w.serial)) = upper(btrim(r.inhand_serial))
    left join linked l on l.unit_key = r.unit_key
    where nullif(btrim(r.inhand_serial), '') is not null
      and w.status = 'offline' and r.current_status = 'offline'
      and r.status_source = 'InHand live pull'
      and r.status_observed_at between now() - interval '75 minutes' and now()
      and not exists (select 1 from inhand_private.signal_history h
                       where upper(btrim(h.serial)) = upper(btrim(r.inhand_serial)) and h.online)
  ), rows as (
    select d.*, coalesce(m.placement, n.placement) as placement,
           coalesce(m.unit_number, n.unit_number) as mhelp_name,
           coalesce(m.customer, n.customer) as site,
           -- Two mHelp records under one name, with no Product ID to tell them apart, is a record to check, not a retired unit.
           coalesce(m.hold_reason, n.hold_reason) is not null
             or coalesce(m.lifecycle, n.lifecycle, 'UNFLAGGED') <> 'UNFLAGGED'
             or (m.pid is null and (select count(*) from listed x where x.name_key = d.name_key) > 1) as held,
           m.pid is not null or exists (select 1 from listed x where x.name_key = d.name_key) as on_mhelp,
           coalesce(c.n, 0) as cameras, a.at as asked_at, k.kept_at, k.kept_by_name, k.until as kept_until
    from dark d
    left join keeps k on k.serial = d.serial
    left join bound b on b.unit_key = d.unit_key
    left join listed m on m.pid = b.pid
    left join listed n on m.pid is null and n.name_key = d.name_key and n.same_name = 1
    left join cams c on c.name_key = d.name_key
    left join asked a on a.name_key = d.name_key
    where d.since <= now() - interval '14 days'
  )
select jsonb_build_object(
  'at', now(),
  'pullAt', (select last_ok from pull),
  'watchSince', (select at from started),
  -- When mHelp's list itself is old, "not on mHelp" proves nothing: the screen then offers no unit as retired.
  'mhelpAt', (select max(placement_observed_at) from app_private.cos_mhelp_field_list where placement_observed_at <= now()),
  'routers', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'unit', unit_key, 'serial', serial, 'model', nullif(btrim(router_model), ''), 'carrier', nullif(btrim(inhand_carrier), ''),
      'since', since, 'atLeast', at_least, 'inhandLast', last_online_at,
      'placement', case when held then null else placement end, 'held', held, 'onMhelp', on_mhelp,
      'mhelpName', mhelp_name, 'site', nullif(btrim(site), ''), 'cameras', cameras, 'askedAt', asked_at,
      'keptAt', kept_at, 'keptBy', kept_by_name, 'keptUntil', kept_until
    )) order by since, unit_key) from rows), '[]'::jsonb),
  'unlinked', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'serial', upper(btrim(u.serial)), 'name', nullif(btrim(u.name), ''), 'model', nullif(btrim(u.model), ''), 'lastSeen', u.last_seen,
      'keptAt', k.kept_at, 'keptBy', k.kept_by_name, 'keptUntil', k.until
    )) order by u.last_seen nulls first, u.serial)
    from inhand_private.unmatched_routers u left join keeps k on k.serial = upper(btrim(u.serial))
    where not u.online and u.observed_at between now() - interval '75 minutes' and now()
      and (u.last_seen is null or u.last_seen <= now() - interval '14 days')), '[]'::jsonb),
  'other', (select jsonb_build_object(
      'mofi', count(*) filter (where lower(coalesce(router_type, '')) in ('mofi', 'cradlepoint') or coalesce(router_model, '') ~* '(mofi|cradlepoint)'),
      'noSerial', count(*) filter (where nullif(btrim(inhand_serial), '') is null
        and not (lower(coalesce(router_type, '')) in ('mofi', 'cradlepoint') or coalesce(router_model, '') ~* '(mofi|cradlepoint)')),
      'watched', count(*) filter (where nullif(btrim(inhand_serial), '') is not null),
      'online', count(*) filter (where nullif(btrim(inhand_serial), '') is not null and current_status = 'online'))
    from public.camera_unit_routers),
  'drawer', (select jsonb_build_object(
      'inDrawer', count(*) filter (where status = 'in_drawer'),
      'onTruck', count(*) filter (where status = 'on_truck'),
      'total', count(*),
      'oldest', min(added_at) filter (where status = 'in_drawer'),
      'carriers', coalesce((select jsonb_object_agg(c, n) from (
          select coalesce(nullif(btrim(carrier), ''), 'Not named') c, count(*) n
          from app_private.sim_drawer where status = 'in_drawer' group by 1) x), '{}'::jsonb))
    from app_private.sim_drawer)
);
$function$;

revoke all on function public.cos_sim_idle_v1() from public, anon, authenticated;
grant execute on function public.cos_sim_idle_v1() to service_role;
