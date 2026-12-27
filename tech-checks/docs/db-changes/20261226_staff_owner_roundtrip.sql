-- Owner-only commissioning fixture route, not activation. Real test requires separate owner approval and
-- private independently verified owner test number, enrolled owner_test row, all other staff inactive.
create or replace function public.cos_staff_owner_test_ready_v1(p_actor uuid,p_phone text,p_hash text)
returns boolean language sql stable security definer set search_path='' as $$
 select public.cos_staff_text_owner_v1(p_actor) and coalesce(public.cos_text_test_number_v1()=p_phone,false)
 and exists(select 1 from app_private.staff_text_recipients where staff_key='owner_test' and active and phone=p_phone and sender_hash=p_hash and enrolled_at is not null)
 and (select count(*) from app_private.staff_text_recipients where active)=1
 and not exists(select 1 from app_private.text_optouts where phone_hash=p_hash)
 and not exists(select 1 from app_private.staff_text_replies where staff_key='owner_test' and state='stop_requested')
$$;
create or replace function public.cos_staff_owner_test_claim_v1(p_actor uuid,p_request uuid,p_phone text,p_hash text,p_message text)
returns text language plpgsql security definer set search_path='' as $$
begin
 if not public.cos_staff_text_owner_v1(p_actor) then return 'forbidden'; end if;
 if not public.cos_staff_owner_test_ready_v1(p_actor,p_phone,p_hash) then return 'unverified_recipient'; end if;
 if p_message not like 'Cameras Onsite Support Contact: TEST ONLY.%' then return 'invalid'; end if;
 -- Synthetic private audit record only; no real ticket/PO or external record action.
 return public.cos_staff_text_claim_v4(p_actor,p_request,'owner_test','service','TEST-ONLY',p_phone,p_hash,p_message);
end $$;
do $$ declare f text; begin
 foreach f in array array['public.cos_staff_owner_test_ready_v1(uuid,text,text)','public.cos_staff_owner_test_claim_v1(uuid,uuid,text,text,text)'] loop
  execute 'revoke all on function '||f||' from public,anon,authenticated';
  execute 'grant execute on function '||f||' to service_role';
 end loop;
end $$;
