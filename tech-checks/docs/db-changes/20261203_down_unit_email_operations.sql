-- APPLIED 2026-12-03 ~22:48 UTC on James's go, migration cos_down_email_roster_v1. Edge function cos-down-unit-roster v1
-- (verify_jwt off) is a loader pinned to commit 78d27cf.
--
-- Operations (tughscoxralhofrckvxy). Read-only roster for the down-unit emails, called by edge function
-- cos-down-unit-roster (Operations), which is called by cos-down-unit-email (Tech Check) with the camera cron secret.
-- Reads: cos_mhelp_placement_private.live_inventory_control + upload_batches (the active mHelp upload),
--        public.customers + public.customer_contacts (the contact cards), cos_mhelp_placement_private.census_mhelp_ticket.
-- Writes nothing. Calls mHelp never. Rollback: drop function public.cos_down_email_roster_v1().
--
-- Tickets: census_mhelp_ticket has 0 rows today (3 Dec). The census worker (cos-mhelp-ticket-census, read-only mHelp
-- GETs, equipment -> tickets) exists but is not scheduled. Until it has run within 2 hours, tickets_known is false and
-- cos-down-unit-email HOLDS every customer email and tells IT and James instead (ticket_unknown_policy 'hold').
-- Turning the census on is its own go (runbook step 3).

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
    'tickets_known', coalesce((select max(fetched_at) > now() - interval '2 hours' from cos_mhelp_placement_private.census_mhelp_ticket), false));
end $function$;

revoke all on function public.cos_down_email_roster_v1() from public, anon, authenticated;
grant execute on function public.cos_down_email_roster_v1() to service_role;
