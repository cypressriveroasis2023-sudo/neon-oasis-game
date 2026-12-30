-- Exact single-recorder WEP target lookup (and unit-name helper). No recorder traffic or data mutations. Read only.
-- Apply only after review and before the gated preflight action is released.
create or replace function public.cos_av_wep_target_v1(p_product_id text,p_camera_device_id bigint,p_connection_revision bigint)
returns table(product_id text,device_id bigint,revision bigint,unit_key text,host_ip text,endpoint_port integer,endpoint_checked_at timestamptz,inhand_checked_at timestamptz)
language sql stable security definer set search_path='' as $$
 select f.product_id,f.id,f.revision,f.unit_key,f.ip,443,h.checked_at,r.inhand_details_at
 from app_private.cos_av_watch_field_v1 f
 join public.camera_health_current h on h.camera_device_id=f.id
 join public.camera_unit_routers r on r.unit_key=f.unit_key
 where p_product_id ~ '^[0-9]+$' and p_camera_device_id>0 and p_connection_revision>=0
  and f.product_id=p_product_id and f.id=p_camera_device_id and f.revision=p_connection_revision
  and f.identity_since is not null and h.checked_at>=f.identity_since
  and h.checked_at between now()-interval '35 minutes' and now()
  and h.overall_status='online' and h.port_status->'_connection'->>'status'='online'
  and h.port_status->'_connection'->>'revision'=f.revision::text
  and h.port_status->'_connection'->>'ip'=f.ip
  and h.port_status->'443'->>'online'='true'
  and r.status_source='InHand live pull' and r.inhand_public_ip=f.ip
  and r.inhand_details_at between now()-interval '35 minutes' and now()
  and nullif(trim(r.inhand_serial),'') is not null
  and (select count(*) from public.camera_unit_routers rr where rr.unit_key=f.unit_key)=1
  and (select count(*) from public.camera_unit_routers rr where rr.inhand_serial=r.inhand_serial)=1
  and (select count(*) from public.camera_devices dd where dd.activation_state='active' and host(dd.public_ip)=f.ip)=1;
$$;
revoke all on function public.cos_av_wep_target_v1(text,bigint,bigint) from public,anon,authenticated;
grant execute on function public.cos_av_wep_target_v1(text,bigint,bigint) to service_role;

-- The card asks by unit name; this gives the exact key the target lookup above needs, or nothing.
-- Exactly one current Field Avigilon row for the unit (letters and digits compared), never a guess.
create or replace function public.cos_av_wep_unit_v1(p_unit text)
returns table(product_id text,camera_device_id bigint,connection_revision bigint)
language sql stable security definer set search_path='' as $$
 with m as (
  select f.product_id,f.id,f.revision from app_private.cos_av_watch_field_v1 f
  where length(coalesce(p_unit,''))between 3 and 40
    and upper(regexp_replace(f.unit_key,'[^A-Za-z0-9]','','g'))=upper(regexp_replace(p_unit,'[^A-Za-z0-9]','','g')))
 select product_id,id,revision from m where (select count(*) from m)=1;
$$;
revoke all on function public.cos_av_wep_unit_v1(text) from public,anon,authenticated;
grant execute on function public.cos_av_wep_unit_v1(text) to service_role;
-- Rollback: drop function if exists public.cos_av_wep_unit_v1(text); drop function if exists public.cos_av_wep_target_v1(text,bigint,bigint);
