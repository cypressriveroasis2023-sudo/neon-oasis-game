create table app_private.checkout_exception_release (
 singleton boolean primary key check(singleton), manifest jsonb not null, original_guard text not null,
 installed_guard text not null, activated_at timestamptz not null default clock_timestamp(),
 activated_by name not null default session_user, rolled_back_at timestamptz, rolled_back_by name
);
create table app_private.checkout_exception_keys (
 equipment_key text primary key, product_id text unique not null, family text not null, unit_tag text not null,
 reason text not null check(reason in ('FIELD','DO_NOT_USE','SOURCE_HOLD'))
);
revoke all on app_private.checkout_exception_release,app_private.checkout_exception_keys from public,anon,authenticated,service_role;
do $install$
declare original text := pg_get_functiondef('app_private.techcheck_transfer_custody_hold_v1(text)'::regprocedure);
 anchor text := ' end from public.equipment_master e where e.equipment_key=p_key';
 amended text;
begin
 if strpos(original,'app_private.truck_extra_units')=0 or array_length(string_to_array(original,anchor),1)<>2 then
  raise exception 'Custody guard drift';
 end if;
 amended:=replace(original,anchor,$body$
 else (select case x.reason when 'FIELD' then 'COS inventory lists this unit in the field'
  when 'DO_NOT_USE' then 'COS inventory marks this unit Do Not Use' else 'COS inventory has a hold on this unit' end
  from app_private.checkout_exception_keys x where x.equipment_key=e.equipment_key and x.family=e.canonical_family and x.unit_tag=e.unit_tag)
$body$||anchor);
 execute amended;
 insert into app_private.checkout_exception_release(singleton,manifest,original_guard,installed_guard)
 values(true,current_setting('review.manifest')::jsonb,original,pg_get_functiondef('app_private.techcheck_transfer_custody_hold_v1(text)'::regprocedure));
end$install$;
