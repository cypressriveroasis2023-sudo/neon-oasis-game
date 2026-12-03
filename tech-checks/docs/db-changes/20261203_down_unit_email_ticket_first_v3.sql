-- APPLIED 2026-12-03 on James's word "always need to check mhelp tickets before it has an issue" (17:03 CT),
-- migration cos_down_email_ticket_first_v3 (Operations tughscoxralhofrckvxy).
--
-- The mHelp ticket census (cos-mhelp-ticket-census, Tech Check cron job 24 at 25,55, read-only GETs, unchanged code and
-- budget) asks public.cos_mhelp_census_ticket_equipment for the next 2 units whose own ticket lists it reads. Before:
-- 2 at a time through cos_mhelp_placement_private.links (434 ids, 91 field units missing, ~4.5 days a pass).
-- Now: a queue.
--   1. Units cos-down-unit-email is about to email (wanted after their last read) first, oldest request first.
--   2. Then every field unit of the 9 down-email kinds in the active mHelp upload, least recently read first.
-- The census still moves its own equipmentOrdinal by 1 per unit read; the trigger below turns each step into
-- checked_at for the unit it read. The offset argument is ignored (the queue decides the order).
-- The roster returns ticket_checked; a customer email waits for a read of that unit made after it went down.
--
-- Rollback (in this order): drop trigger census_cursor_marks_checked on cos_mhelp_placement_private.census_mhelp_ticket_cursor;
--   re-create public.cos_mhelp_census_ticket_equipment from its previous body (md5 d35a0b55655d96d936258321fa7c6d4f, kept
--   below as a comment); re-apply 20261203_down_unit_email_operations_v2.sql; drop function public.cos_down_email_want_v1(text[]);
--   drop function cos_mhelp_placement_private.census_cursor_marks_checked(); drop table cos_mhelp_placement_private.census_equipment_queue.
--
-- Previous body of public.cos_mhelp_census_ticket_equipment(p_offset integer) (md5 d35a0b55…):
--   ids := the next 2 equipment_id from cos_mhelp_placement_private.links where equipment_id ~ '^[1-9][0-9]{0,14}$'
--          order by equipment_id offset p_offset limit 2; returns jsonb_build_object('equipmentIds', ids);
--   service_role only (auth.role() check), search_path '', lock_timeout 2s.

create table if not exists cos_mhelp_placement_private.census_equipment_queue (
  equipment_id text primary key check (equipment_id ~ '^[1-9][0-9]{0,14}$'),
  wanted_at timestamptz,        -- cos-down-unit-email asked for a fresh read (unit about to be emailed)
  handed_at timestamptz,        -- given to the census in its current run
  handed_pos integer,           -- 1 or 2: the order the census reads them in
  checked_at timestamptz        -- the census finished reading this unit's own ticket list
);
revoke all on table cos_mhelp_placement_private.census_equipment_queue from public, anon, authenticated;

create or replace function public.cos_mhelp_census_ticket_equipment(p_offset integer)
 returns jsonb language plpgsql security definer
 set search_path to '' set lock_timeout to '2s'
as $function$
declare ids text[]; recs jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid equipment page' using errcode = '22023'; end if;
  select ub.records into recs from cos_mhelp_placement_private.live_inventory_control c
    join cos_mhelp_placement_private.upload_batches ub on ub.source_sha256 = c.active_source_sha256 where c.singleton;
  -- Every field unit of the down-email kinds is in the queue.
  insert into cos_mhelp_placement_private.census_equipment_queue (equipment_id)
  select distinct r->>'productId' from jsonb_array_elements(coalesce(recs, '[]'::jsonb)) r
   where r->>'placement' = 'FIELD' and r->>'lifecycle' = 'UNFLAGGED' and (r->>'productId') ~ '^[1-9][0-9]{0,14}$'
     and r->>'category' in ('Sniper 2', 'Sniper 4', 'Sniper ES', 'CAM-V', 'Spotter', 'Spotter HD', 'Spotter HDC2', 'Spotter HDC4', 'Solar Spotter')
  on conflict do nothing;
  -- A unit wanted by the down emails first; then the field units, least recently read first. Units no longer in the field
  -- are skipped unless wanted.
  select array_agg(equipment_id order by k1, k2, k3, equipment_id) into ids from (
    select q.equipment_id,
           case when q.wanted_at is not null and q.wanted_at > coalesce(q.checked_at, '-infinity') then 0 else 1 end as k1,
           case when q.wanted_at is not null and q.wanted_at > coalesce(q.checked_at, '-infinity') then q.wanted_at end as k2,
           coalesce(q.checked_at, '-infinity') as k3
      from cos_mhelp_placement_private.census_equipment_queue q
     where (q.wanted_at is not null and q.wanted_at > coalesce(q.checked_at, '-infinity'))
        or q.equipment_id in (select r->>'productId' from jsonb_array_elements(coalesce(recs, '[]'::jsonb)) r
                               where r->>'placement' = 'FIELD' and r->>'lifecycle' = 'UNFLAGGED')
     order by 2, 3, 4, 1 limit 2) pick;
  update cos_mhelp_placement_private.census_equipment_queue set handed_at = null, handed_pos = null where handed_at is not null;
  update cos_mhelp_placement_private.census_equipment_queue q set handed_at = now(), handed_pos = array_position(ids, q.equipment_id)
   where q.equipment_id = any(coalesce(ids, '{}'));
  return jsonb_build_object('equipmentIds', coalesce(to_jsonb(ids), '[]'::jsonb));
end $function$;
revoke all on function public.cos_mhelp_census_ticket_equipment(integer) from public, anon, authenticated;
grant execute on function public.cos_mhelp_census_ticket_equipment(integer) to service_role;

-- Each step of the census's equipmentOrdinal is one unit's ticket list read in full, in the order handed out.
create or replace function cos_mhelp_placement_private.census_cursor_marks_checked()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare o integer := coalesce((old.cursor->>'equipmentOrdinal')::int, 0); n integer := coalesce((new.cursor->>'equipmentOrdinal')::int, 0);
        so integer := coalesce((old.cursor->>'equipmentSweepCount')::int, 0); sn integer := coalesce((new.cursor->>'equipmentSweepCount')::int, 0);
        d integer;
begin
  d := case when n > o then n - o when sn > so then 2 else 0 end;
  if d > 0 then
    update cos_mhelp_placement_private.census_equipment_queue set checked_at = now(), handed_at = null, handed_pos = null
     where handed_at is not null and handed_pos <= d;
    update cos_mhelp_placement_private.census_equipment_queue set handed_pos = handed_pos - d where handed_at is not null;
  end if;
  return new;
end $function$;
drop trigger if exists census_cursor_marks_checked on cos_mhelp_placement_private.census_mhelp_ticket_cursor;
create trigger census_cursor_marks_checked after update on cos_mhelp_placement_private.census_mhelp_ticket_cursor
  for each row execute function cos_mhelp_placement_private.census_cursor_marks_checked();

-- cos-down-unit-email (through cos-down-unit-roster): read these units' tickets first. At most 20 a call.
create or replace function public.cos_down_email_want_v1(p_ids text[])
 returns integer language plpgsql security definer set search_path to ''
as $function$
declare n integer;
begin
  if p_ids is null or cardinality(p_ids) > 20 then raise exception 'bad ids'; end if;
  insert into cos_mhelp_placement_private.census_equipment_queue as q (equipment_id, wanted_at)
  select distinct x, now() from unnest(p_ids) x where x ~ '^[1-9][0-9]{0,14}$'
  on conflict (equipment_id) do update set wanted_at = now()
   where q.wanted_at is null or q.wanted_at <= coalesce(q.checked_at, '-infinity');
  get diagnostics n = row_count;
  return n;
end $function$;
revoke all on function public.cos_down_email_want_v1(text[]) from public, anon, authenticated;
grant execute on function public.cos_down_email_want_v1(text[]) to service_role;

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
    -- When each unit's own mHelp ticket list was last read (census_equipment_queue, stamped from the census cursor).
    'ticket_checked', coalesce((select jsonb_object_agg(q.equipment_id, q.checked_at) from cos_mhelp_placement_private.census_equipment_queue q
                                 where q.equipment_id = any(ids) and q.checked_at is not null), '{}'::jsonb),
    -- Known only while the census keeps running (its cursor saved in the last 2 hours).
    'tickets_known', coalesce((select updated_at > now() - interval '2 hours' from cos_mhelp_placement_private.census_mhelp_ticket_cursor where singleton), false));
end $function$;

revoke all on function public.cos_down_email_roster_v1() from public, anon, authenticated;
grant execute on function public.cos_down_email_roster_v1() to service_role;
