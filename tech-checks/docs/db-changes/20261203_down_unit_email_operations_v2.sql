-- APPLIED 2026-12-03 ~23:10 UTC on James's "ticket go", migration cos_down_email_roster_v2. Replaces v1's body
-- (20261203_down_unit_email_operations.sql): adds ticket_covered and makes tickets_known follow the census cursor.
-- Same day: Tech Check cron job 24 `cos-mhelp-ticket-census` at 25,55 (read-only mHelp GETs, <= 24 per run).
-- Rollback: re-apply 20261203_down_unit_email_operations.sql (v1 body); select cron.unschedule('cos-mhelp-ticket-census'); on Tech Check.

create or replace function public.cos_down_email_roster_v1()
 returns jsonb language plpgsql stable security definer
 set search_path to 'public', 'cos_mhelp_placement_private', 'pg_temp'
as $function$
declare ctl cos_mhelp_placement_private.live_inventory_control; recs jsonb; items jsonb; ids text[]; customers text[];
begin
  select * into ctl from cos_mhelp_placement_private.live_inventory_control where singleton;
  if not found or not ctl.enabled or ctl.last_success_at is null then return jsonb_build_object('fresh', false, 'reason', 'inventory_not_ready'); end if;
  if ctl.last_success_at < now() - interval '45 minutes' then return jsonb_build_object('fresh', false, 'reason', 'inventory_source_stale'); end if;
  select ub.records into recs from cos_mhelp_placement_private.upload_batches ub where ub.source_sha256 = ctl.active_source_sha256;
  if recs is null or jsonb_typeof(recs) <> 'array' then return jsonb_build_object('fresh', false, 'reason', 'no_active_upload'); end if;

  -- Units in scope plus the stands that decide 110 or solar. Both placements, so a move out of the shop is seen.
  select coalesce(jsonb_agg(jsonb_build_object(
           'productId', r->>'productId', 'label', r->>'unitNumber', 'category', r->>'category', 'placement', r->>'placement',
           'lifecycle', r->>'lifecycle', 'customerId', r->>'customerId', 'customer', r->>'customer',
           'street', r->'sourceAddress'->>'street', 'city', r->'sourceAddress'->>'city', 'zip', r->'sourceAddress'->>'zip')), '[]'::jsonb),
         array_agg(r->>'productId'), array_agg(distinct r->>'customerId')
    into items, ids, customers
    from jsonb_array_elements(recs) r
   where r->>'category' in ('Sniper 2', 'Sniper 4', 'Sniper ES', 'CAM-V', 'Spotter', 'Spotter HD', 'Spotter HDC2', 'Spotter HDC4',
                            'Solar Spotter', 'Stand', 'Solar Stand 72', 'Solar Pole 72', 'Solar Skid 144')
     and nullif(r->>'productId', '') is not null;

  return jsonb_build_object(
    'fresh', true,
    'as_of', ctl.last_success_at,
    'items', items,
    -- Contact cards: customers.customer_number = 'MHD-' || mHelp customerId. Only cards with an email; a customer with
    -- none simply has no entry (never a guessed address). AT&T is replaced in cos-down-unit-email by the one named person.
    'contacts', coalesce((select jsonb_agg(jsonb_build_object('customerId', substr(c.customer_number, 5), 'name', cc.name, 'email', btrim(cc.email)))
                            from public.customers c join public.customer_contacts cc on cc.customer_id = c.id
                           where c.customer_number like 'MHD-%' and substr(c.customer_number, 5) = any(customers)
                             and nullif(btrim(cc.email), '') is not null and coalesce(cc.is_primary, true)), '[]'::jsonb),
    'tickets', coalesce((select jsonb_agg(jsonb_build_object('equipmentId', t.equipment_id, 'number', t.ticket_number, 'status', t.status_label,
                            'type', t.type_label, 'created', t.created_at, 'scheduled', t.scheduled_at))
                           from cos_mhelp_placement_private.census_mhelp_ticket t
                          where t.equipment_id = any(ids) and t.created_at > now() - interval '120 days'), '[]'::jsonb),
    -- The census reads each unit's own ticket list 2 units per run, in equipment_id order (cos_mhelp_census_ticket_equipment).
    -- A unit is covered once its list has been read: all of them after one full sweep, else those before the cursor.
    'ticket_covered', coalesce((select jsonb_agg(l.equipment_id) from (
        select equipment_id, row_number() over (order by equipment_id) as n from cos_mhelp_placement_private.links
         where equipment_id ~ '^[1-9][0-9]{0,14}$') l, cos_mhelp_placement_private.census_mhelp_ticket_cursor k
       where k.singleton and l.equipment_id = any(ids)
         and (coalesce((k.cursor->>'equipmentSweepCount')::int, 0) >= 1 or l.n <= coalesce((k.cursor->>'equipmentOrdinal')::int, 0))), '[]'::jsonb),
    -- Known only while the census keeps running (its cursor saved in the last 2 hours).
    'tickets_known', coalesce((select updated_at > now() - interval '2 hours' from cos_mhelp_placement_private.census_mhelp_ticket_cursor where singleton), false));
end $function$;

revoke all on function public.cos_down_email_roster_v1() from public, anon, authenticated;
grant execute on function public.cos_down_email_roster_v1() to service_role;
