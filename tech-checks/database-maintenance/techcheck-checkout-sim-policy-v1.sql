-- Review candidate only. Deploy with Tech Check UI after staging transaction and
-- phone browser tests. Existing custody purpose, permissions and receipts stay intact.
begin;

create or replace function app_private.techcheck_checkout_skip_sim_checks_v1(
 p_purpose text,p_checks jsonb,p_key text,p_sims jsonb
) returns boolean language plpgsql immutable set search_path='' as $$
declare
 intent text:=coalesce(p_checks->>'_checkout_intent',p_purpose);
 included jsonb:=p_checks->p_key->'sim_included';
 real_count integer;
begin
 if (intent='swap' and p_purpose='installation') is not true
 and (intent=p_purpose and p_purpose in ('truck_replenishment','installation')) is not true then
  raise exception 'Choose Service truck stock, New install or Swap a unit.';
 end if;
 select count(*) into real_count from jsonb_array_elements_text(p_sims) s(value)
 where upper(regexp_replace(s.value,'[^A-Za-z0-9]','','g')) not in ('','NA','NONE','N','NOSIM','UNKNOWN','TBD');
 if intent='swap' and jsonb_typeof(included) is distinct from 'boolean' then
  raise exception 'Choose Yes or No for the swap SIM.';
 end if;
 if intent='swap' and included='false'::jsonb then
  if jsonb_array_length(p_sims)>0 then raise exception 'Remove SIM entries or choose Yes for the swap SIM.';end if;
  return true;
 end if;
 if intent in ('installation','swap') and real_count=0 then
  raise exception 'Enter the actual SIM number before sending this unit.';
 end if;
 if intent='truck_replenishment' and real_count=0 then return true;end if;
 return false;
end $$;
revoke all on function app_private.techcheck_checkout_skip_sim_checks_v1(text,jsonb,text,jsonb) from public,anon,authenticated,service_role;

-- A receipt uses the signed checkout decision, not a client-supplied exemption.
create or replace function app_private.techcheck_receipt_without_sim_v1(
 p_transfer uuid,p_purpose text,p_key text,p_sims jsonb
) returns boolean language sql stable set search_path='' as $$
 select not exists (
   select 1 from jsonb_array_elements_text(p_sims) s(value)
   where upper(regexp_replace(s.value,'[^A-Za-z0-9]','','g')) not in ('','NA','NONE','N','NOSIM','UNKNOWN','TBD')
 ) and (p_purpose='truck_replenishment' or (
   p_purpose='installation' and exists (
     select 1 from app_private.techcheck_transfer_events e
     where e.transfer_id=p_transfer and e.kind='checkout'
      and e.request->'checks'->>'_checkout_intent'='swap'
      and e.request->'checks'->p_key->'sim_included'='false'::jsonb
   )
 ));
$$;
revoke all on function app_private.techcheck_receipt_without_sim_v1(uuid,text,text,jsonb) from public,anon,authenticated,service_role;

create table if not exists app_private.techcheck_checkout_sim_policy_backup_v1(
 id text primary key,definition text not null, saved_at timestamptz not null default now()
);
revoke all on app_private.techcheck_checkout_sim_policy_backup_v1 from public,anon,authenticated,service_role;

do $migration$
declare
 target constant regprocedure:='app_private.submit_techcheck_transfer_v2(uuid,uuid,text,integer,uuid,jsonb,jsonb,jsonb,jsonb,text,text)'::regprocedure;
 def text:=pg_get_functiondef(target);
 anchor constant text:=$anchor$   for field in select jsonb_array_elements_text(rules.bool_fields) loop
    if p_purpose='truck_replenishment' and field in ('delivery_batteries_charged_ok','helios_battery_box_installed_ok','helios_battery_120v_charged_ok') then continue;end if;
$anchor$;
 replacement constant text:=$new$   -- TC_CHECKOUT_SIM_POLICY_V1: check saved intent even if a family has no SIM bool field.
   perform app_private.techcheck_checkout_skip_sim_checks_v1(p_purpose,p_checks,equipment.equipment_key,item->'sims');
   for field in select jsonb_array_elements_text(rules.bool_fields) loop
    if p_purpose='truck_replenishment' and field in ('delivery_batteries_charged_ok','helios_battery_box_installed_ok','helios_battery_120v_charged_ok') then continue;end if;
    if field in ('delivery_sim_ok','helios_router_sim_ok') and app_private.techcheck_checkout_skip_sim_checks_v1(p_purpose,p_checks,equipment.equipment_key,item->'sims') then continue;end if;
$new$;
 receipt_anchor constant text:=$r$     if t.purpose='truck_replenishment' and field in ('delivery_batteries_charged_ok','helios_battery_box_installed_ok','helios_battery_120v_charged_ok') then continue;end if;
$r$;
 receipt_added constant text:=$r$     if field in ('delivery_sim_ok','helios_router_sim_ok') and app_private.techcheck_receipt_without_sim_v1(t.id,t.purpose,item->>'equipment_key',item->'sims') then continue;end if;
$r$;
begin
 if position('TC_CHECKOUT_SIM_POLICY_V1' in def)>0 then return;end if;
 if position('if p_kind=''checkout'' then' in def)=0
 or position('previous.request is distinct from request' in def)=0
 or (length(def)-length(replace(def,anchor,'')))/length(anchor)<>1
 or (length(def)-length(replace(def,receipt_anchor,'')))/length(receipt_anchor)<>1 then
  raise exception 'The checkout function no longer matches the reviewed SIM insertion point. Nothing was changed.';
 end if;
 insert into app_private.techcheck_checkout_sim_policy_backup_v1(id,definition) values('submit',def) on conflict do nothing;
 execute replace(replace(def,anchor,replacement),receipt_anchor,receipt_anchor||receipt_added);
end $migration$;

-- Client enables the updated workflow only after the server implementation is active.
create or replace function public.techcheck_checkout_sim_policy_v1() returns integer
 language sql stable set search_path='' as $$select 1$$;
revoke all on function public.techcheck_checkout_sim_policy_v1() from public,anon,service_role;
grant execute on function public.techcheck_checkout_sim_policy_v1() to authenticated;

commit;
