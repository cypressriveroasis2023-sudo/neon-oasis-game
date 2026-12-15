-- Recons on the COS Fix list (James, 15 Dec 2026: "Yes" to adding the Recon problems, so the Fix list says what to do
-- for each one). Replaces public.cos_fix_tracker_units_v1() from 20261215_cos_owner_tracker_links.sql with the same
-- items plus a 'recons' list: every Field Recon the latest saved board shows Unknown or Down, with each Reconeyez
-- detector of its site (name, reported status, when it last reported, battery). Read only; writes nothing.
-- cos_fix_tracker_link_v1() reads only 'items', so linking is unchanged.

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
  ), recon as materialized (
    -- Field Recons the saved board shows Unknown or Down, with each Reconeyez detector of their site (15 Dec 2026).
    select x, st.status,
      (select roster.unit_id from roster where roster.pid = x->>'productId' and roster.kind = 'unit' limit 1) unit_id
    from run, jsonb_array_elements(run.p->'fleet'->'fieldMap'->'uploadInventory'->'records') x, status st
    where st.pid = x->>'productId' and x->>'placement' = 'FIELD' and x->>'uploadLifecycle' = 'UNFLAGGED'
      and st.status in ('unverified','offline')
      and (coalesce(x->>'category','') || ' ' || coalesce(x->>'unitNumber','')) ~* 'recon'
  ), recon_area as materialized (
    select recon.x, recon.status,
      (select i from run, jsonb_array_elements(coalesce(run.p->'fleet'->'health'->'reconProviderUnitIdentities','[]')) i
        where i->>'unitId' = recon.unit_id limit 1) area
    from recon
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
        else null end) order by x->>'unitNumber'), '[]'::jsonb),
    'recons', (select coalesce(jsonb_agg(jsonb_build_object(
      'productId', ra.x->>'productId', 'unitNumber', ra.x->>'unitNumber', 'status', ra.status,
      'site', ra.area->'unitKeys'->>0,
      'detectors', (select coalesce(jsonb_agg(jsonb_build_object('name', h->>'name', 'status', h->'evidence'->>'status',
          'observedAt', h->'evidence'->>'observedAt', 'battery', h->'batteryEvidence'->'percent') order by h->>'name'), '[]'::jsonb)
        from run, jsonb_array_elements(run.p->'fleet'->'health'->'rows') h
        where ra.area is not null and h->>'type' = 'Reconeyez detector' and ra.area->'deviceIds' ? (h->>'id'))
    ) order by ra.x->>'unitNumber'), '[]'::jsonb) from recon_area ra))
  from judged
$$;
revoke all on function public.cos_fix_tracker_units_v1() from public, anon, authenticated;
grant execute on function public.cos_fix_tracker_units_v1() to service_role;

-- Rollback: run the cos_fix_tracker_units_v1() definition from 20261215_cos_owner_tracker_links.sql again.
