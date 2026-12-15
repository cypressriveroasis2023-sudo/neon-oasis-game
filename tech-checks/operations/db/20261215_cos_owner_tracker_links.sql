-- Owner-confirmed tracker links, Operations side (James, 15 Dec 2026: "i have tons of "unknown" snipers and
-- recons on cos. Fix it now. there should be a button where i can push it and it fixes what the issues are and if
-- its not fixed it will tell me what i need to do.").
--
-- Snipers and CAMVs are 2027-tracker units (app_private.vision_tracker_locations). Their only device is the tracker
-- row, which no provider, placement or owner identity can link, so their completed service-port check never sets
-- their health and they read Unknown. The Fix list shows each one; the Owner confirms it; the saved Fleet board
-- then lets that one check count, for that exact A#, unit and checked device only.
--
-- app_private.cos_owner_tracker_links            one active link per A# and per device; revoked rows are kept.
-- public.cos_fix_tracker_units_v1()              every Unknown Field Sniper/CAMV from the latest saved board: what is
--                                                missing, and whether it can be linked now.
-- public.cos_fix_tracker_link_v1(links, by)      the Owner's confirmation. A link is saved only if it is still offered
--                                                by cos_fix_tracker_units_v1() right now, unchanged; any other comes
--                                                back refused with what it needs.
-- public.cos_fix_tracker_unlink_v1(a#, by)       takes one link off (kept as revoked).
-- public.cos_owner_tracker_links_read_v1()       the active links, read by the saved Fleet board batch.
-- All service_role only. Called by the cos-fix-holds edge function (only Tech Check's cos-fix-list calls it, after
-- it has checked the person's own sign-in) and by the Fleet board producer.
-- Nothing is written to mHelpDesk, the 2027 tracker, VCC, InHand or Reconeyez.

create table if not exists app_private.cos_owner_tracker_links (
  id bigint generated always as identity primary key,
  product_id text not null check (product_id ~ '^[1-9][0-9]{0,14}$'),
  unit_id uuid not null references app_private.vision_tracker_locations(id),
  device_id text not null check (device_id ~ '^[1-9][0-9]{0,18}$'),
  unit_number text not null check (length(unit_number) between 1 and 250),
  check_status text not null check (check_status in ('online','offline')),
  checked_at timestamptz not null,
  confirmed_by text not null check (length(btrim(confirmed_by)) between 1 and 160),
  confirmed_at timestamptz not null default now(),
  note text not null default 'Confirmed on the COS Fix list' check (length(note) <= 300),
  revoked_by text check (revoked_by is null or length(btrim(revoked_by)) between 1 and 160),
  revoked_at timestamptz,
  check ((revoked_by is null) = (revoked_at is null))
);
create unique index if not exists cos_owner_tracker_links_one_per_product on app_private.cos_owner_tracker_links (product_id) where revoked_at is null;
create unique index if not exists cos_owner_tracker_links_one_per_device on app_private.cos_owner_tracker_links (device_id) where revoked_at is null;
create unique index if not exists cos_owner_tracker_links_one_per_unit on app_private.cos_owner_tracker_links (unit_id) where revoked_at is null;
alter table app_private.cos_owner_tracker_links enable row level security;
revoke all on app_private.cos_owner_tracker_links from public, anon, authenticated;
grant select, insert, update on app_private.cos_owner_tracker_links to service_role;
drop policy if exists cos_owner_tracker_links_server_only on app_private.cos_owner_tracker_links;
create policy cos_owner_tracker_links_server_only on app_private.cos_owner_tracker_links for all to service_role using (true) with check (true);
comment on table app_private.cos_owner_tracker_links is
  'Owner-confirmed link of one mHelp A# to one 2027-tracker COS unit and the one tracker device its saved service-port check used (James, 15 Dec 2026). Read by the saved Fleet board; never by a name or IP alone.';

-- Every Unknown Field Sniper / CAMV on the latest completed saved board, with what is missing.
-- verdict 'link': it can be linked now (tracker unit, reviewed A# binding, no other identity, a completed check on
-- one device, no active link yet). verdict 'needs': the reason says what a person has to fix first.
create or replace function public.cos_fix_tracker_units_v1()
returns jsonb language sql stable security definer set search_path to '' as $$
  with run as materialized (
    select r.id, r.finished_at, r.payload p, r.units from cos_fleet_board_private.runs r
    where r.state = 'completed' and r.payload is not null order by r.finished_at desc limit 1
  ), ident as materialized (
    select distinct i->>'unitId' u from run, jsonb_array_elements(
      coalesce(p->'fleet'->'health'->'unitIdentities','[]') || coalesce(p->'fleet'->'health'->'reconProviderUnitIdentities','[]')
      || coalesce(p->'fleet'->'health'->'ownerConfirmedUnitIdentities','[]')) i
  ), status as materialized (
    select u->>'productId' pid, u->>'status' status from run, jsonb_array_elements(run.units) u
  ), rec as materialized (
    select x from run, jsonb_array_elements(p->'fleet'->'fieldMap'->'uploadInventory'->'records') x
    where x->>'placement' = 'FIELD' and x->>'uploadLifecycle' = 'UNFLAGGED'
      and (coalesce(x->>'category','') || ' ' || coalesce(x->>'unitNumber','')) ~* '(sniper|cam[ -]?v)'
  ), roster as materialized (
    select pid.value pid, i->>'kind' kind, i->>'unitId' unit_id
    from run, jsonb_array_elements(p->'fleet'->'fieldMap'->'fleetRoster'->'items') i, jsonb_array_elements_text(i->'productIds') pid
  ), conn as materialized (
    select c->>'productId' pid, c from run, jsonb_array_elements(p->'fleet'->'fieldMap'->'productConnections'->'items') c
  ), rows as (
    select rec.x, st.status,
      (select count(*) from roster where roster.pid = rec.x->>'productId') reps,
      (select roster.unit_id from roster where roster.pid = rec.x->>'productId' and roster.kind = 'unit' limit 1) unit_id,
      (select conn.c from conn where conn.pid = rec.x->>'productId') c
    from rec join status st on st.pid = rec.x->>'productId'
    where st.status = 'unverified'
  ), judged as (
    select rows.*, t.unit_number tracker_name,
      (select tt.unit_number from app_private.vision_tracker_locations tt
        where tt.unit_key = regexp_replace(lower(regexp_replace(rows.x->>'unitNumber', '\s+(es)$', '', 'i')), '[^a-z0-9]', '', 'g') limit 1) tracker_by_name,
      exists (select 1 from ident where ident.u = rows.unit_id) has_identity,
      exists (select 1 from app_private.cos_owner_tracker_links l where l.revoked_at is null and l.product_id = rows.x->>'productId') linked,
      exists (select 1 from app_private.cos_owner_tracker_links l where l.revoked_at is null and l.device_id = rows.c->>'resourceId'
        and l.product_id <> rows.x->>'productId') device_taken
    from rows left join app_private.vision_tracker_locations t on t.id::text = rows.unit_id
  )
  select jsonb_build_object('contract', 'COS_FIX_TRACKER_UNITS_V1',
    'boardAt', (select finished_at from run),
    'items', coalesce(jsonb_agg(jsonb_build_object(
      'productId', x->>'productId', 'unitNumber', x->>'unitNumber', 'category', x->>'category', 'customer', x->>'customer',
      'unitId', unit_id, 'trackerName', coalesce(tracker_name, tracker_by_name),
      'deviceId', c->>'resourceId', 'checkStatus', c->>'status', 'checkedAt', c->>'checkedAt', 'checkReason', c->>'reason',
      'verdict', case when linked or has_identity or tracker_name is null or reps <> 1 or x->'binding'->>'state' <> 'linked'
          or c->>'status' not in ('online','offline') or c->>'resourceId' is null or device_taken then 'needs' else 'link' end,
      'need', case
        when linked then 'already_linked'
        when x->'binding'->>'state' = 'held' or coalesce((x->'binding'->>'placementHeld')::boolean, false) then 'placement_held'
        when x->'binding'->>'state' <> 'linked' and tracker_by_name is not null then 'name_differs'
        when x->'binding'->>'state' <> 'linked' then 'no_cos_unit'
        when reps <> 1 or unit_id is null then 'many_units'
        when tracker_name is null then 'not_tracker_unit'
        when has_identity then 'has_identity'
        when c->>'status' = 'unknown' and c->>'reason' ilike '%disagree%' then 'tracker_mhelp_disagree'
        when c->>'status' = 'unknown' and c->>'reason' ilike '%no verified public tracker ip%' then 'no_tracker_ip'
        when c->>'status' = 'unknown' then 'no_check'
        when device_taken then 'device_taken'
        else null end) order by x->>'unitNumber'), '[]'::jsonb))
  from judged
$$;
revoke all on function public.cos_fix_tracker_units_v1() from public, anon, authenticated;
grant execute on function public.cos_fix_tracker_units_v1() to service_role;

-- The Owner's confirmation. p_links: [{productId, unitId, deviceId}] exactly as the Fix list showed them.
-- Each one is saved only if cos_fix_tracker_units_v1() still offers it as 'link' with the same unit and device
-- right now; any other is not saved and comes back under refused with what it needs.
create or replace function public.cos_fix_tracker_link_v1(p_links jsonb, p_approved_by text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_now jsonb; v_link jsonb; v_item jsonb; v_saved jsonb := '[]'::jsonb; v_bad jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_links) is distinct from 'array' or jsonb_array_length(p_links) not between 1 and 200
     or coalesce(btrim(p_approved_by), '') = '' or length(p_approved_by) > 160 then
    raise exception 'The request is incomplete' using errcode = 'PT400';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cos_fix_tracker_link', 0));
  v_now := public.cos_fix_tracker_units_v1();
  for v_link in select * from jsonb_array_elements(p_links) loop
    v_item := null;
    select i into v_item from jsonb_array_elements(v_now->'items') i where i->>'productId' = v_link->>'productId';
    if v_item is null or v_item->>'verdict' <> 'link' or v_item->>'unitId' is distinct from v_link->>'unitId'
       or v_item->>'deviceId' is distinct from v_link->>'deviceId' or v_saved @> jsonb_build_array(v_link->>'productId') then
      v_bad := v_bad || jsonb_build_array(jsonb_build_object('productId', v_link->>'productId',
        'unitNumber', coalesce(v_item->>'unitNumber', v_link->>'productId'),
        'need', coalesce(v_item->>'need', case when v_item is null then 'not_unknown_now' else 'changed' end)));
    else
      insert into app_private.cos_owner_tracker_links (product_id, unit_id, device_id, unit_number, check_status, checked_at, confirmed_by)
      values (v_item->>'productId', (v_item->>'unitId')::uuid, v_item->>'deviceId', v_item->>'unitNumber', v_item->>'checkStatus',
        (v_item->>'checkedAt')::timestamptz, left(btrim(p_approved_by), 160));
      v_saved := v_saved || jsonb_build_array(v_link->>'productId');
    end if;
  end loop;
  return jsonb_build_object('contract', 'COS_FIX_TRACKER_LINKED_V1', 'saved', jsonb_array_length(v_saved), 'savedProductIds', v_saved, 'refused', v_bad);
end $$;
revoke all on function public.cos_fix_tracker_link_v1(jsonb, text) from public, anon, authenticated;
grant execute on function public.cos_fix_tracker_link_v1(jsonb, text) to service_role;

create or replace function public.cos_fix_tracker_unlink_v1(p_product_id text, p_by text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_n int;
begin
  if coalesce(p_product_id, '') !~ '^[1-9][0-9]{0,14}$' or coalesce(btrim(p_by), '') = '' or length(p_by) > 160 then
    raise exception 'The request is incomplete' using errcode = 'PT400';
  end if;
  update app_private.cos_owner_tracker_links set revoked_by = left(btrim(p_by), 160), revoked_at = now()
  where product_id = p_product_id and revoked_at is null;
  get diagnostics v_n = row_count;
  return jsonb_build_object('contract', 'COS_FIX_TRACKER_UNLINKED_V1', 'productId', p_product_id, 'removed', v_n);
end $$;
revoke all on function public.cos_fix_tracker_unlink_v1(text, text) from public, anon, authenticated;
grant execute on function public.cos_fix_tracker_unlink_v1(text, text) to service_role;

create or replace function public.cos_owner_tracker_links_read_v1()
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('contract', 'COS_OWNER_TRACKER_LINKS_V1', 'links', coalesce(jsonb_agg(jsonb_build_object(
    'productId', product_id, 'unitId', unit_id, 'deviceId', device_id, 'confirmedAt', confirmed_at, 'confirmedBy', confirmed_by)
    order by product_id), '[]'::jsonb))
  from app_private.cos_owner_tracker_links where revoked_at is null
$$;
revoke all on function public.cos_owner_tracker_links_read_v1() from public, anon, authenticated;
grant execute on function public.cos_owner_tracker_links_read_v1() to service_role;

-- Rollback (links already saved stop counting at the next saved board once the read function is gone):
-- drop function public.cos_owner_tracker_links_read_v1(); drop function public.cos_fix_tracker_unlink_v1(text,text);
-- drop function public.cos_fix_tracker_link_v1(jsonb,text); drop function public.cos_fix_tracker_units_v1();
-- drop table app_private.cos_owner_tracker_links;
