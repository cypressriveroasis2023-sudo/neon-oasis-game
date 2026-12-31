-- Recorder-confirmed addresses for Avigilon WEP (James, 31 Dec 2026 2:01 PM CT: "yes" to option A).
-- 11 Snipers / CAM V on MoFi routers have no InHand reading, so cos_av_wep_target_v1 never confirmed their address.
-- James signed in to each recorder's admin page at the COS address (31 Dec ~1:34 PM CT) and its own site name
-- matched the unit. That reading stands in for the InHand proof, ONLY while COS's own fresh 443 check still
-- reaches the recorder at the same address, with the same product, device and connection revision.
-- TLS validation is unchanged; no camera setting or monitoring change.
-- Live md5 of cos_av_wep_target_v1 before: 35121cee61a674c2ea3a8c1bd2aef2ee.

create table if not exists app_private.wep_recorder_confirms (
  unit_key text primary key,
  product_id text not null,
  camera_device_id bigint not null,
  connection_revision bigint not null,
  ip text not null,
  site_name text not null,
  confirmed_by text not null,
  confirmed_at timestamptz not null default now(),
  how text not null default 'recorder''s own site name on its admin page, signed in at the COS address'
);
alter table app_private.wep_recorder_confirms enable row level security;
revoke all on app_private.wep_recorder_confirms from public, anon, authenticated;

insert into app_private.wep_recorder_confirms (unit_key,product_id,camera_device_id,connection_revision,ip,site_name,confirmed_by,confirmed_at) values
 ('CAMV 013','1732576',645,0,'166.203.204.168','CAMV 013 - Visionworks','James Martin','2026-12-31 19:34:00+00'),
 ('SNIPER 179','1714097',553,0,'166.203.204.156','Charles Rd 2','James Martin','2026-12-31 19:34:00+00'),
 ('SNIPER 190','1287651',559,0,'166.203.204.118','Vauthier 1','James Martin','2026-12-31 19:34:00+00'),
 ('SNIPER 228','1714019',579,0,'166.203.204.123','Rosenburg 2','James Martin','2026-12-31 19:34:00+00'),
 ('SNIPER 304','1808477',596,0,'166.204.52.76','New Caney 2','James Martin','2026-12-31 19:34:00+00'),
 ('SNIPER 308','1812841',600,0,'166.204.52.84','New Caney 1','James Martin','2026-12-31 19:34:00+00'),
 ('SNIPER 320','1825633',611,0,'166.203.205.28','Fonmeadow 1','James Martin','2026-12-31 19:34:00+00'),
 ('SNIPER 324','1836653',615,0,'166.204.52.73','Presidio 1','James Martin','2026-12-31 19:34:00+00'),
 ('SNIPER 331','1859866',622,0,'166.203.204.81','7TH ST ROSENBURG 2','James Martin','2026-12-31 19:34:00+00'),
 ('SNIPER 334','1898834',625,0,'166.203.205.126','Nederland','James Martin','2026-12-31 19:34:00+00'),
 ('SNIPER 335','1896244',626,0,'166.193.42.21','Fonmeadow 2','James Martin','2026-12-31 19:34:00+00')
on conflict (unit_key) do nothing;

do $$ begin
  if (select md5(p.prosrc) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname='cos_av_wep_target_v1') <> '35121cee61a674c2ea3a8c1bd2aef2ee'
  then raise exception 'cos_av_wep_target_v1 changed since this record was written'; end if;
end $$;

-- Same signature and columns. Branch 1 is the old InHand rule word for word. Branch 2: a recorder-confirmed
-- address; inhand_checked_at then carries the COS check's own time (the code requires it fresh).
create or replace function public.cos_av_wep_target_v1(p_product_id text, p_camera_device_id bigint, p_connection_revision bigint)
 returns table(product_id text, device_id bigint, revision bigint, unit_key text, host_ip text, endpoint_port integer, endpoint_checked_at timestamp with time zone, inhand_checked_at timestamp with time zone)
 language sql stable security definer set search_path to ''
as $function$
 with base as (
  select f.product_id,f.id,f.revision,f.unit_key,f.ip,h.checked_at
  from app_private.cos_av_watch_field_v1 f
  join public.camera_health_current h on h.camera_device_id=f.id
  where p_product_id ~ '^[0-9]+$' and p_camera_device_id>0 and p_connection_revision>=0
   and f.product_id=p_product_id and f.id=p_camera_device_id and f.revision=p_connection_revision
   and f.identity_since is not null and h.checked_at>=f.identity_since
   and h.checked_at between now()-interval '35 minutes' and now()
   and h.overall_status='online' and h.port_status->'_connection'->>'status'='online'
   and h.port_status->'_connection'->>'revision'=f.revision::text
   and h.port_status->'_connection'->>'ip'=f.ip
   and h.port_status->'443'->>'online'='true'
   and (select count(*) from public.camera_devices dd where dd.activation_state='active' and host(dd.public_ip)=f.ip)=1)
 select b.product_id,b.id,b.revision,b.unit_key,b.ip,443,b.checked_at,r.inhand_details_at
 from base b join public.camera_unit_routers r on r.unit_key=b.unit_key
 where r.status_source='InHand live pull' and r.inhand_public_ip=b.ip
  and r.inhand_details_at between now()-interval '35 minutes' and now()
  and nullif(trim(r.inhand_serial),'') is not null
  and (select count(*) from public.camera_unit_routers rr where rr.unit_key=b.unit_key)=1
  and (select count(*) from public.camera_unit_routers rr where rr.inhand_serial=r.inhand_serial)=1
 union all
 select b.product_id,b.id,b.revision,b.unit_key,b.ip,443,b.checked_at,b.checked_at
 from base b join app_private.wep_recorder_confirms c
   on c.unit_key=b.unit_key and c.product_id=b.product_id and c.camera_device_id=b.id
  and c.connection_revision=b.revision and c.ip=b.ip
 where not exists (select 1 from public.camera_unit_routers r where r.unit_key=b.unit_key
   and r.status_source='InHand live pull' and r.inhand_public_ip=b.ip
   and r.inhand_details_at between now()-interval '35 minutes' and now()
   and nullif(trim(r.inhand_serial),'') is not null);
$function$;
revoke all on function public.cos_av_wep_target_v1(text,bigint,bigint) from public, anon, authenticated;
grant execute on function public.cos_av_wep_target_v1(text,bigint,bigint) to service_role;

-- Rollback: put back the function text with md5 35121cee61a674c2ea3a8c1bd2aef2ee (git history of this file's
-- neighbour 20261230_cos_av_wep_target_v1.sql), then: drop table app_private.wep_recorder_confirms;
