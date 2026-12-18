-- Additional guard for a verified Field camera when a stale Shop record
-- still has the same historical socket. Evidence contains no raw credentials.
alter table app_private.cos_pulse_scope add column proven text[] not null default '{}';
create or replace view app_private.cos_pulse_targets as
with mapped as (
 select d.*, case when d.unit_key like 'RANGER %' and d.device_model like 'ALI-PT%'
    and count(*) over(partition by d.public_ip)=1 then 80
    else app_private.cos_camera_port_v1(d.id,d.source_metadata->>'localIp') end as endpoint
 from public.camera_devices d where d.source='vigilant_control_center' and d.activation_state='active'
 and d.source_metadata->>'localIp' ~ '^192[.]168[.]10[.][0-9]{1,3}$'
), devices as (
  select d.*,count(*) over(partition by lower(trim(device_serial))) serials,
    count(*) over(partition by public_ip,endpoint) sockets,
    count(*) over(partition by unit_key,source_metadata->>'localIp') ports
  from mapped d
), links as (
  select l.*,count(*) over(partition by mhelp_product_id) claims,
    count(*) over(partition by unit_key) units from app_private.cos_mhelp_unit_link l
)
select d.id,d.unit_key as unit,l.mhelp_product_id as pid,host(d.public_ip) ip,
  d.device_serial as serial, case when d.source_metadata->>'localIp' ~ '^192[.]168[.]10[.]1[4-79]$' then right(d.source_metadata->>'localIp',2)::int*100 else d.endpoint end as port,
  md5(concat_ws('|',d.id,d.unit_key,l.mhelp_product_id,d.device_serial,d.public_ip,
    d.source_metadata->>'localIp',d.connection_revision,d.endpoint)) binding,d.endpoint as socket,d.device_name as name
from devices d join links l on d.unit_key=l.unit_key
join app_private.cos_mhelp_field_list f on f.mhelp_product_id=l.mhelp_product_id
cross join app_private.cos_pulse_scope s
where (s.fleet or s.pilot=l.mhelp_product_id) and not(l.mhelp_product_id=any(s.held))
 and f.placement='FIELD' and f.lifecycle='UNFLAGGED' and f.hold_reason is null
 and f.refreshed_at>now()-interval '24 hours'
 and l.claims=1 and l.units=1 and d.ports=1 and d.serials=1
 and (d.sockets=1 or (
   d.sockets=2 and md5(concat_ws('|',d.id,d.unit_key,l.mhelp_product_id,d.device_serial,d.public_ip,
    d.source_metadata->>'localIp',d.connection_revision,d.endpoint))=any(s.proven)
   and exists (select 1 from mapped stale
     join links sl on sl.unit_key=stale.unit_key
     join app_private.cos_mhelp_field_list sf on sf.mhelp_product_id=sl.mhelp_product_id
     where stale.public_ip=d.public_ip and stale.endpoint=d.endpoint and stale.unit_key<>d.unit_key
      and sl.claims=1 and sl.units=1 and sf.placement='SHOP' and sf.refreshed_at>now()-interval '24 hours'
      and stale.source_status='offline' and stale.last_online_at is null
      and replace(stale.source_metadata->>'publicIp','/32','') is distinct from host(stale.public_ip))
 ))
 and (d.mhelp_product_id is null or d.mhelp_product_id=l.mhelp_product_id)
 and d.monitoring_enabled and not coalesce(d.do_not_use,false)
 and d.source_metadata->>'identityStatus'='verified'
 and d.source_metadata->>'matchedBy'='device_serial'
 and trim(d.device_serial)<>'' and d.device_serial=d.source_metadata->>'resourceSerial'
 and family(d.public_ip)=4 and host(d.public_ip)=replace(d.source_metadata->>'publicIp','/32','')
 and d.endpoint in (80,81,1400,1500,1600,1700,1900);

-- Seed only from a successful DeviceInfo read at this exact address and port,
-- matching both the physical serial and the verified provider serial to the A#.
-- To revoke this exception set proven='{}' in app_private.cos_pulse_scope.
