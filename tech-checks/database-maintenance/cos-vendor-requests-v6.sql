-- Current assignment only. Historical numbers belong to a read-only note.
-- They must never be used as the sender's chosen account or prefill any action.
create table if not exists app_private.vendor_assignment_notes (
  unit_key text not null, product text not null, customer text not null, address text not null,
  note text not null check(length(trim(note)) between 1 and 240),
  evidence_ref text not null check(trim(evidence_ref) <> ''),
  reviewed_at timestamptz not null default now(),
  primary key(unit_key, product, customer, address)
);
revoke all on app_private.vendor_assignment_notes from public, anon, authenticated;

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
  if candidate is null then
    select details || coalesce((
        select jsonb_build_object('review',r.note)
          from app_private.vendor_assignment_notes r
         where r.unit_key=k and r.product=binding->>'product'
           and r.customer=binding->>'customer' and r.address=binding->>'address'
           and not exists(select 1 from app_private.vendor_unit_account_log l
                           where l.unit_key=k and l.at>=r.reviewed_at)
      ),'{}'::jsonb) into details;
  end if;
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

revoke all on function public.cos_vendor_details_v1(text,text) from public,anon,authenticated;
grant execute on function public.cos_vendor_details_v1(text,text) to service_role;
