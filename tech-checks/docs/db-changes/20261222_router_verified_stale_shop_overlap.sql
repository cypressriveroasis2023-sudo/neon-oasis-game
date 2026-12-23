-- Tech Check live 2026-12-22 11:56 CT (owner approved).
-- Preserve exact Product ID bindings, real shared addresses, identity and router holds.
-- Ignore a stale shared camera address only on the confirmed FIELD side:
-- both exact, unheld inventory placements observed in the last 24h;
-- current non-root VCC camera readings agree with a unique online InHand router
-- (35 min), while all active cameras on the SHOP unit are root, offline and
-- agree on a different provider address. Their saved old address originated in
-- the router export more than 24h ago. Shop router must not report online.
-- All other conflicts and all saved equipment remain unchanged. Restart remains
-- disabled on the cleared field side; no change to shop-only restart policy.
-- Read-only preview and eight fail-closed evidence scenarios all passed.
-- Live verification: 14 -> 13 needs verification, 156 -> 157 linked online,
-- 7 linked offline and 17 external provider records unchanged.
-- Only Solar Spotter 014 (2233381) was cleared; 016 and 222/224 stayed held.
-- Rollback: run tech-checks/docs/db-changes/20261222_router_verified_stale_shop_overlap_rollback.sql only if current function body hash matches.
-- James approved this tested live lookup change on 2026-12-22.
-- Fail closed if another COS release has edited this function.
do $guard$
begin
  if (select md5(prosrc) from pg_proc where oid='public.cos_router_details_v1()'::regprocedure) is distinct from '6e9b5154bee2440cc1ab8bee07f4fa30' then
    raise exception 'cos_router_details_v1 changed since review; rebase before applying';
  end if;
end
$guard$;

CREATE OR REPLACE FUNCTION public.cos_router_details_v1()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with pairs as materialized (
    select unit_key, mhelp_product_id::text pid from app_private.cos_mhelp_unit_link
    union
    select unit_key, mhelp_product_id from public.camera_devices
     where nullif(btrim(mhelp_product_id), '') is not null and nullif(btrim(unit_key), '') is not null
  ), candidates as (
    select *, count(*) over(partition by pid) per_id, count(*) over(partition by unit_key) per_unit
    from pairs
  ), bindings as (
    select pid, max(unit_key) filter(where per_id = 1 and per_unit = 1) unit_key from candidates group by pid
  ), cameras as materialized (
    select distinct unit_key, host(public_ip) ip from public.camera_devices
    where activation_state = 'active' and public_ip is not null
  ), live as materialized (
    select unit_key, inhand_public_ip ip from public.camera_unit_routers
     where status_source = 'InHand live pull' and reported_status = 'online' and inhand_public_ip is not null
       and status_observed_at between now() - interval '75 minutes' and now()
  ), conflicts as (
    select c.unit_key, string_agg(distinct o.unit_key, ', ' order by o.unit_key) other
    from cameras c join live o using(ip) where c.unit_key <> o.unit_key group by c.unit_key
  ), camera_proof as materialized (
    select d.unit_key,host(d.public_ip) ip,count(*) over(partition by d.unit_key) as address_groups,
      bool_and(coalesce(d.source='vigilant_control_center' and d.source_last_seen_at between now()-interval '20 min' and now() and d.vigilant_status='Online'
        and nullif(lower(trim(d.organization)),'') <> 'root'
        and d.source_metadata->>'publicIp'=host(d.public_ip),false)) field_agrees,
      bool_and(coalesce(d.source='vigilant_control_center' and d.source_last_seen_at between now()-interval '20 min' and now() and d.vigilant_status='Offline' and lower(trim(d.organization))='root'
        and d.public_ip_source='router_export_high_confidence'
        and d.public_ip_mapped_at < now()-interval '24 hours'
        and d.source_metadata->>'publicIp' ~ '^([1-9][0-9]?|1[0-9][0-9]|2[01][0-9]|22[0-3])([.](0|[1-9][0-9]?|1[0-9][0-9]|2[0-4][0-9]|25[0-5])){3}$'
        and d.source_metadata->>'publicIp' <>host(d.public_ip),false))
        and count(distinct d.source_metadata->>'publicIp')=1 as shop_differs
    from public.camera_devices d where d.activation_state='active' group by d.unit_key,host(d.public_ip)
  ), placed as materialized (
    select b.unit_key, f.placement, b.pid from bindings b join app_private.cos_mhelp_field_list f on f.mhelp_product_id=b.pid
    where b.unit_key is not null and f.hold_reason is null and f.lifecycle='UNFLAGGED' and f.placement_observed_at between now()-interval '24 hours' and now()
  ), stale_shop_overlap as (
    select p.unit_key,shop.unit_key as other,p.ip from placed pf join camera_proof p on pf.unit_key=p.unit_key
    join live l on l.unit_key=p.unit_key and l.ip=p.ip join public.camera_unit_routers r on r.unit_key=p.unit_key
    join camera_proof shop on shop.ip=p.ip and shop.unit_key<>p.unit_key join placed ps on ps.unit_key=shop.unit_key
    where pf.placement='FIELD' and ps.placement='SHOP' and p.address_groups=1 and shop.address_groups=1
      and p.field_agrees and shop.shop_differs
      and not exists (select 1 from public.camera_unit_routers u
        where u.unit_key=shop.unit_key and u.reported_status='online')
      and r.status_observed_at between now() - interval '35 minutes' and now()
       and r.inhand_device_id is not null and nullif(trim(r.inhand_serial),'') is not null and lower(coalesce(r.router_type,'')) not in ('mofi','cradlepoint') and coalesce(r.router_model,'') !~* '(mofi|cradlepoint)'
      and not exists(select from live z where z.unit_key=shop.unit_key or (z.unit_key<>p.unit_key and z.ip=p.ip))
      and not exists(select from public.camera_unit_routers z where z.unit_key<>r.unit_key and (upper(trim(z.inhand_serial))=upper(trim(r.inhand_serial)) or z.inhand_device_id=r.inhand_device_id))
  )
-- InHand's public IP is trusted only while the router is online in a fresh pull and no other online router
  -- reports the same address. An offline router keeps its last address in InHand, and carriers hand that address
  -- to another router (25 Nov: up to 5 routers shared one), so for those the COS record is used instead.
  select jsonb_build_object(
    'inventory', (
  -- Product IDs are attached to a camera or to its parent unit. Repeated camera
  -- IDs for the same unit collapse to one pair. A conflict in either direction
  -- never supplies a match, even if one of the products has since left the field.
  with shared_camera_ips as (
    select c.unit_key, string_agg(distinct o.unit_key, ', ' order by o.unit_key) other
    from cameras c join cameras o using(ip) where c.unit_key <> o.unit_key
    and not exists (select 1 from stale_shop_overlap so where so.unit_key=c.unit_key and so.other=o.unit_key and so.ip=c.ip)
    group by c.unit_key
  ), active as materialized (
    select d.unit_key, count(*) as n, min(d.id) as camera_id, min(d.mhelp_product_id) as stamped,
      bool_and(d.source is not distinct from 'reconeyez' and d.device_type is not distinct from 'Reconeyez detector') as recon,
      bool_and(d.public_ip is not null and host(d.public_ip) = live.ip) as agrees
    from public.camera_devices d left join live using(unit_key)
    where d.activation_state = 'active'
    group by d.unit_key
  ), records as (
    select f.mhelp_product_id pid, f.unit_number label, f.placement, b.unit_key,
      case when f.placement = 'FIELD' then jsonb_strip_nulls(jsonb_build_object(
        'hold', case
          when f.hold_reason = 'api_equipment_label_changed' then 'name'
          when f.hold_reason like 'Product ID identity label changed%' then 'identity'
          when f.hold_reason like 'Prior reviewed scoped identity%' then 'owner'
          when f.hold_reason like 'Native identity or location%' then 'installation'
          when f.hold_reason is not null then 'review'
          when r.status_source like 'Held: stale InHand link%' then 'oldSerial'
          when r.status_source like 'Held:%' then 'it' end,
        'priorLabel', case when f.hold_reason is not null and l.mhelp_label is distinct from f.unit_number then l.mhelp_label end,
        'site', case when f.hold_reason is not null then nullif(btrim(f.customer), '') end,
        'allowProduct', f.hold_reason is null and b.pid is null and f.category not in ('Wall-E','Recon II','Recon')
          and f.mhelp_product_id not in ('1713914','2036036'),
        -- Same no-feed rules as the Fleet board. An explicit link or a hold always wins.
        'provider', case
          when f.hold_reason is null and b.pid is null and f.category='Wall-E' then 'Stand'
          when f.hold_reason is null and b.pid is null and f.mhelp_product_id in ('1713914','2036036') then 'Witness'
          when f.hold_reason is null and b.unit_key is not null
           and coalesce(r.status_source,'') not like 'Held:%' and nullif(btrim(r.inhand_serial),'') is null
           and x.other is null and shared.other is null then
             case when f.category in ('Recon II','Recon') and r.id is null and a.recon then 'Reconeyez'
                  when r.router_type = 'mofi' or r.router_model ~* 'mofi' then 'MoFi'
                  when r.router_type = 'cradlepoint' or r.router_model ~* 'cradlepoint' then 'Cradlepoint' end end,
        'cameras', coalesce(a.n,0),
        'cameraId', case when a.n=1 and a.stamped=f.mhelp_product_id then a.camera_id::text end,
        'ipAgrees', a.agrees is true,
        'reportedBy', x.other, 'sharedWith', shared.other,
        'category', f.category,
        'serialEntry', f.hold_reason is null and b.unit_key is not null and a.n > 0 and x.other is null and shared.other is null
          and r.id is null and f.category not in ('Recon II','Recon') and not a.recon
      )) end as checks,
      case
        when f.hold_reason is not null then 'mHelp identity on hold. Check the Product ID and assignment.'
        when b.pid is null then 'No camera unit linked to this Product ID.'
        when b.unit_key is null then 'Conflicting Product ID links. Check the unit record.'
        when r.status_source like 'Held:%' then 'Router link on hold. Verify the installed serial before relinking.'
        when r.router_type in ('mofi','cradlepoint') or r.router_model ~* '(mofi|cradlepoint)' then 'Other router provider. Check its own status.'
        when f.category in ('Recon II','Recon') and r.inhand_serial is null then 'No InHand link. Check connectivity in Reconeyez.'
        when nullif(btrim(r.inhand_serial), '') is null then 'No InHand serial linked. Confirm the router provider and serial.'
        when x.other is not null then 'Camera address also reported by the router on ' || x.other || '. Verify the assignment.'
        when shared.other is not null then 'Camera address also saved on ' || shared.other || '. Confirm the current camera address.'
        when exists (select 1 from live a join live o using(ip) where a.unit_key=b.unit_key and a.unit_key<>o.unit_key) then 'Two online routers share an address. Verify the serial.'
        when f.placement='FIELD' and exists (select 1 from live a join cameras c using(unit_key) where a.unit_key=b.unit_key and c.ip<>a.ip)
          then 'Live InHand address differs from the active camera record. Check the serial and address.'
      end issue
    from app_private.cos_mhelp_field_list f
    left join bindings b on b.pid=f.mhelp_product_id
    left join public.camera_unit_routers r on r.unit_key=b.unit_key
    left join active a on a.unit_key=b.unit_key
    left join app_private.cos_mhelp_unit_link l on l.unit_key=b.unit_key and l.mhelp_product_id=f.mhelp_product_id
    left join conflicts x on x.unit_key=b.unit_key
    left join shared_camera_ips shared on shared.unit_key=b.unit_key
    where (f.placement='FIELD' or (f.placement='SHOP' and b.unit_key is not null))
      and f.lifecycle='UNFLAGGED' and f.category !~* '(stand|pole|skid|^RSU$)'
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'productId', pid, 'label', label, 'placement', placement, 'unit', unit_key, 'issue', issue, 'checks', case when issue is not null then checks end
  )) order by placement, label, pid), '[]'::jsonb) from records
    ),
    'routers', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'unit', r.unit_key,
        'serial', r.inhand_serial,
        -- This only permits the user to confirm a physically read serial. Never supplies a Product ID.
        'productEntry', nullif(t.ok and r.status_observed_at <= now() and r.inhand_device_id is not null
          and coalesce(r.router_type,'') not in ('mofi','cradlepoint') and coalesce(r.router_model,'') !~* '(mofi|cradlepoint)'
          and not exists (select 1 from app_private.cos_mhelp_unit_link l where l.unit_key=r.unit_key)
          and not exists (select 1 from public.camera_devices d where d.unit_key=r.unit_key and nullif(btrim(d.mhelp_product_id),'') is not null)
          and (select bool_and(d.public_ip is not null and host(d.public_ip)=r.inhand_public_ip)
               from public.camera_devices d where d.unit_key=r.unit_key and d.activation_state='active') is true
          and not exists (select 1 from public.camera_devices d where d.unit_key<>r.unit_key and host(d.public_ip)=r.inhand_public_ip),false),
        'model', nullif(r.router_model, ''),
        'status', case when r.status_source = 'InHand live pull' then r.reported_status end,
        'at', case when r.status_source = 'InHand live pull' then r.status_observed_at end,
        'ip', case when t.ok then r.inhand_public_ip else host(r.router_public_ip) end,
        'ipFrom', case when t.ok then 'inhand' when r.router_public_ip is not null then 'cos' end,
        'cosDiffers', t.ok and r.router_public_ip is not null and r.inhand_public_ip <> host(r.router_public_ip),
        'port', 8080,
        'sig', r.inhand_signal, 'carrier', r.inhand_carrier, 'fw', r.inhand_firmware, 'gps', r.inhand_gps,
        'detailsAt', r.inhand_details_at,
        -- The same test the restart uses: this router's live address is on record for another unit's cameras and not this
        -- unit's. Unit names are compared on letters and digits only, so a different spelling of one unit is not "another".
        'linkDoubt', case when t.ok and not exists (select 1 from public.camera_devices d
              where regexp_replace(upper(d.unit_key), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(r.unit_key), '[^A-Z0-9]', '', 'g')
                and d.public_ip is not null and split_part(d.public_ip::text, '/', 1) = r.inhand_public_ip)
          then (select string_agg(distinct d.unit_key, ', ') from public.camera_devices d
                 where d.public_ip is not null and split_part(d.public_ip::text, '/', 1) = r.inhand_public_ip
                   and regexp_replace(upper(d.unit_key), '[^A-Z0-9]', '', 'g') <> regexp_replace(upper(r.unit_key), '[^A-Z0-9]', '', 'g')) end,
        'canRestart', nullif(r.inhand_device_id is not null
            and not exists (select 1 from stale_shop_overlap so where so.unit_key=r.unit_key) and coalesce(r.status_source, '') not like 'Held:%'
            and lower(coalesce(r.router_type, '')) not in ('mofi', 'cradlepoint') and coalesce(r.router_model, '') !~* '(mofi|cradlepoint)', false),
        'restartAt', (select x.asked_at from inhand_private.router_restarts x where x.serial = upper(btrim(r.inhand_serial)) and x.state = 'sent' order by x.asked_at desc limit 1),
        'restartBy', (select x.asked_by_name from inhand_private.router_restarts x where x.serial = upper(btrim(r.inhand_serial)) and x.state = 'sent' order by x.asked_at desc limit 1),
        'nightDrops', nullif((select nd.night_days from inhand_private.router_night_drops nd where nd.unit_key = r.unit_key), 0))) order by r.unit_key)
      from public.camera_unit_routers r
      cross join lateral (select r.inhand_public_ip is not null
          and r.status_source = 'InHand live pull' and r.reported_status = 'online'
          and r.status_observed_at > now() - interval '75 minutes'
          and not exists (select 1 from public.camera_unit_routers o
                           where o.id <> r.id and o.inhand_public_ip = r.inhand_public_ip
                             and o.status_source = 'InHand live pull' and o.reported_status = 'online'
                             and o.status_observed_at > now() - interval '75 minutes') as ok) t
      where nullif(btrim(r.inhand_serial), '') is not null), '[]'::jsonb),
    'restartShopOnly', coalesce((select s.shop_only from inhand_private.restart_settings s where s.singleton), true),
    'unmatched', coalesce((select jsonb_agg(jsonb_build_object('serial', u.serial, 'name', u.name, 'model', u.model,
        'online', u.online, 'lastSeen', u.last_seen, 'at', u.observed_at) order by u.online desc, u.name)
      from inhand_private.unmatched_routers u), '[]'::jsonb),
    'units', coalesce((select jsonb_agg(k order by k) from (
        select distinct d.unit_key k from public.camera_devices d
         where nullif(btrim(d.unit_key), '') is not null
           and not exists (select 1 from public.camera_unit_routers r where r.unit_key = d.unit_key and nullif(btrim(r.inhand_serial), '') is not null)) x), '[]'::jsonb));
$function$;
