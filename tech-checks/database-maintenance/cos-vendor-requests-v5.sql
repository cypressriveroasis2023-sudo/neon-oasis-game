-- Resolve the short Recon II label shown by nameOf() to one specific inventory key.
-- Preserve long keys in evidence, requests and audit records. Ambiguity returns
-- no key. The caller must still verify the product and field assignment in v4.
create or replace function app_private.vendor_unit_key_v1(p text) returns text
language plpgsql stable security invoker set search_path='' as $$
declare
  k text := regexp_replace(upper(coalesce(p,'')), '[^A-Z0-9]', '', 'g');
  n int; hit text;
begin
  if k !~ '^RII[0-9]{3}$' then return k; end if;
  select count(*), min(key) into n, hit from (
    select distinct regexp_replace(upper(unit_key),'[^A-Z0-9]','','g') as key from (
      select unit_key from app_private.cos_mhelp_unit_link
      union all
      select unit_key from public.camera_devices
       where activation_state='active' and not coalesce(do_not_use,false)
    ) x
    where regexp_replace(upper(unit_key),'[^A-Z0-9]','','g') ~ ('^'||k||'([^0-9]|$)')
  ) keys;
  return case when n=0 then k when n=1 then hit else '' end;
end $$;
revoke all on function app_private.vendor_unit_key_v1(text) from public,anon,authenticated;

create or replace function public.cos_vendor_unit_cameras_v1(p_unit text) returns jsonb
language sql stable security definer set search_path='' as $$
  with u as (select app_private.vendor_unit_key_v1(p_unit) k),
  c as (
    select d.device_name, d.device_serial, d.device_model, d.device_type, host(d.public_ip) ip,
           nullif(substring(d.source_metadata->>'localIp' from '^192\.168\.10\.(\d{1,3})$'), '')::int oct
    from public.camera_devices d, u
    where u.k <> '' and regexp_replace(upper(coalesce(d.unit_key,'')), '[^A-Z0-9]', '', 'g') = u.k
      and coalesce(d.activation_state,'active') <> 'deactivated' and coalesce(d.do_not_use,false) = false)
  select coalesce(jsonb_agg(jsonb_build_object(
      'name', device_name,
      'type', case when upper(device_type) = 'NVR' then 'NVR' when device_model ilike '%-PZ%' then 'PTZ Camera' else 'IP Camera' end,
      'ip', coalesce(ip, ''),
      'port', case when oct between 10 and 99 then (oct*100)::text || ' web, ' || (oct*100+54)::text || ' RTSP' else '' end,
      'serial', coalesce(device_serial, '')) order by device_name), '[]'::jsonb)
  from (select * from c order by device_name limit 16) x
$$;

create or replace function public.cos_vendor_details_v1(p_unit text, p_product text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  k text := app_private.vendor_unit_key_v1(p_unit);
  binding jsonb := app_private.vendor_assignment_v1(p_unit, p_product);
  a app_private.vendor_unit_accounts%rowtype;
  v app_private.vendor_verified_accounts%rowtype;
  details jsonb; n int; candidate text;
begin
  -- There is no authoritative current job number or ICCID on the mHelp field row.
  details := jsonb_build_object('product',null,'customer',null,'address',null,'site',null,
    'job',null,'sim',null,'shared',null,'issue',null,'eye',null,'how',null,'by',null,'at',null) || binding;
  if binding ? 'issue' then return details; end if;
  -- Keep source strings intact for the exact private comparison. Remove appended
  -- access instructions before returning the fields that prefill outbound forms.
  details := details || jsonb_build_object(
    'customer',regexp_replace(binding->>'customer','[[:space:]]*-[[:space:]]*gate([[:space:]]+code)?[[:space:]:#]*[0-9*#]+[[:space:]]*', '', 'ig'),
    'address',regexp_replace(binding->>'address','[[:space:]]*-[[:space:]]*gate([[:space:]]+code)?[[:space:]:#]*[0-9*#]+[[:space:]]*$', '', 'i'));

  select count(*) into n from app_private.cos_mhelp_field_list f
   where f.placement = 'FIELD' and f.lifecycle = 'UNFLAGGED' and f.customer = binding->>'customer'
     and f.source_address = binding->>'address';
  select * into v from app_private.vendor_verified_accounts
   where unit_key = k and product = binding->>'product' and customer = binding->>'customer'
     and address = binding->>'address' and retired_at is null;
  select * into a from app_private.vendor_unit_accounts where unit_key = k and assignment = binding;
  details := details || jsonb_build_object('shared',n,'site',nullif(btrim(v.site),''));
  candidate := coalesce(a.eye,v.eye);
  -- A camera ID alone has no site proof. Only a current, confirmed camera can
  -- contradict an assignment. Pending IDs must never populate the field.
  if (a.eye is not null and v.eye is not null and a.eye <> v.eye)
     or exists (select 1 from public.camera_devices d
                 where d.activation_state = 'active' and not coalesce(d.do_not_use,false)
                   and app_private.vendor_unit_key_v1(d.unit_key) = k
                   and d.eyeforce_link_status = 'confirmed' and nullif(btrim(d.eyeforce_id),'') is not null
                   and upper(btrim(d.eyeforce_id)) <> candidate) then
    return details || jsonb_build_object('issue','Conflicting Eyeforce numbers. Verify this assignment before sending.');
  end if;
  return details || jsonb_build_object('eye',candidate,'by',a.set_by_name,'at',coalesce(a.set_at,v.verified_at),
    'how',coalesce(a.how,case when v.eye is not null then 'verified_site' end));
end $$;

revoke all on function public.cos_vendor_details_v1(text,text),public.cos_vendor_unit_cameras_v1(text) from public,anon,authenticated;
grant execute on function public.cos_vendor_details_v1(text,text),public.cos_vendor_unit_cameras_v1(text) to service_role;
