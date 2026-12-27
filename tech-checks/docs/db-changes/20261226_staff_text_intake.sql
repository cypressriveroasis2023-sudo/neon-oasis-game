-- New unsolicited staff intake. Apply after staff send and reply migrations. No real roster details in source.
-- Current active verified staff only; a keyed sender identity must be enrolled privately before intake is enabled.
alter table app_private.staff_text_recipients add column if not exists sender_hash text check(sender_hash is null or sender_hash ~ '^[0-9a-f]{64}$');
alter table app_private.staff_text_recipients add column if not exists enrolled_at timestamptz;
alter table app_private.staff_text_recipients add column if not exists enrolled_by uuid;
-- If the private roster number changes, previous enrollment is no longer valid.
create or replace function app_private.cos_staff_clear_enrollment()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.phone is distinct from old.phone then new.sender_hash:=null;new.enrolled_at:=null;new.enrolled_by:=null;end if;
 return new;
end $$;
revoke all on function app_private.cos_staff_clear_enrollment() from public,anon,authenticated;
drop trigger if exists staff_text_clear_enrollment on app_private.staff_text_recipients;
create trigger staff_text_clear_enrollment before update of phone on app_private.staff_text_recipients for each row execute function app_private.cos_staff_clear_enrollment();
create unique index if not exists staff_text_enrolled_hash_unique on app_private.staff_text_recipients(sender_hash) where sender_hash is not null;
alter table app_private.staff_text_replies drop constraint if exists staff_text_replies_state_check;
alter table app_private.staff_text_replies add constraint staff_text_replies_state_check check(state in ('threaded','unthreaded','ambiguous','wordless','stop_requested','new_request','dual_role'));

-- Called only by owner-authenticated staff Edge function. Phone is retrieved from existing private roster and
-- HMAC derived server-side, never from browser input. Exact current active row must match.
create or replace function public.cos_staff_enroll_v1(p_actor uuid,p_staff text,p_phone text,p_hash text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not public.cos_staff_text_owner_v1(p_actor) or coalesce(p_hash,'') !~ '^[0-9a-f]{64}$' then return false; end if;
 -- Neither re-enrollment nor a changed number bypasses an explicit contact hold.
 if exists(select 1 from app_private.text_optouts where phone_hash=p_hash) or exists(select 1 from app_private.staff_text_replies where staff_key=p_staff and state='stop_requested') then return false; end if;
 update app_private.staff_text_recipients set sender_hash=p_hash,enrolled_at=now(),enrolled_by=p_actor
 where staff_key=p_staff and phone=p_phone and active;
 return found;
end $$;
create or replace function public.cos_staff_text_setup_v2(p_actor uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select case when not public.cos_staff_text_owner_v1(p_actor) then null else
 public.cos_staff_text_setup_v1(p_actor)||jsonb_build_object('recipients',coalesce((
 select jsonb_agg(jsonb_build_object('key',staff_key,'name',name,'last4',right(phone,4),'enrolled',sender_hash is not null and enrolled_at is not null) order by name)
 from app_private.staff_text_recipients where active),'[]'::jsonb)) end
$$;
-- All new outgoing staff sends require a matching send-time HMAC and exact current enrollment.
create or replace function public.cos_staff_text_claim_v3(p_actor uuid,p_request uuid,p_staff text,p_kind text,p_reference text,p_phone text,p_hash text)
returns text language plpgsql security definer set search_path='' as $$
begin
 if not public.cos_staff_text_owner_v1(p_actor) then return 'forbidden'; end if;
 perform 1 from app_private.staff_text_recipients where staff_key=p_staff and active and phone=p_phone and sender_hash=p_hash and enrolled_at is not null for share;
 if not found then return 'unverified_recipient'; end if;
 return public.cos_staff_text_claim_v2(p_actor,p_request,p_staff,p_kind,p_reference,p_phone,p_hash);
end $$;

-- Signed single-office inbound caller admits exact current staff enrollment even without any previous send.
-- A staff reply remains linked only if its explicit code, recipient and send-time HMAC match. New/no-code requests
-- stay unlinked, dual-role possible customer issues held separately, no ticket/PO or customer schedule actions.
create or replace function public.cos_staff_reply_claim_v2(p_event text,p_phone text,p_hash text,p_body text,p_refs text[],p_stop boolean)
returns text language plpgsql security definer set search_path='' as $$
declare r app_private.staff_text_recipients%rowtype; s app_private.staff_text_sends%rowtype; outcome text; dual boolean;
begin
 if coalesce(p_event,'') !~ '^[A-Za-z0-9_-]{1,40}$' or coalesce(p_hash,'') !~ '^[0-9a-f]{64}$' or
    coalesce(p_phone,'') !~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$' or coalesce(array_length(p_refs,1),0)>20 then return 'invalid'; end if;
 select * into r from app_private.staff_text_recipients where phone=p_phone and active for share;
 if not found then return 'not_staff'; end if;
 -- Known staff but incomplete/mismatched enrollment is held, never sent down the customer interpretation path.
 if r.sender_hash is distinct from p_hash or r.enrolled_at is null then return 'unavailable'; end if;
 perform pg_advisory_xact_lock(hashtextextended('cos-staff-reply:day',31));
 perform pg_advisory_xact_lock(hashtextextended('cos-staff-reply:'||p_hash,31));
 if exists(select 1 from app_private.staff_text_replies where event_id=p_event) or exists(select 1 from app_private.text_replies where event_id=p_event) then return 'duplicate'; end if;
 if coalesce(p_stop,false) and exists(select 1 from app_private.staff_text_replies where staff_key=r.staff_key and sender_hash=p_hash and state='stop_requested') then return 'duplicate'; end if;
 if not coalesce(p_stop,false) and ((select count(*) from app_private.staff_text_replies where sender_hash=p_hash and received_at>now()-interval '1 day')>=20 or
    (select count(*) from app_private.staff_text_replies where received_at>now()-interval '1 day')>=160) then return 'cap'; end if;
 dual:=exists(select 1 from app_private.text_reply_asks where phone_hash=p_hash and asked_at>now()-interval '30 days') or
       exists(select 1 from app_private.text_sends where phone_hash=p_hash and created_at>now()-interval '30 days');
 if coalesce(p_stop,false) then outcome:='stop_requested';
 elsif p_body is null then outcome:='wordless';
 elsif coalesce(array_length(p_refs,1),0)=0 then outcome:=case when dual then 'dual_role' else 'new_request' end;
 elsif array_length(p_refs,1)<>1 then outcome:='ambiguous';
 else
  select * into s from app_private.staff_text_sends where staff_key=r.staff_key and sender_hash=p_hash and reply_ref=p_refs[1] and created_at>now()-interval '30 days'
    and state in ('sent','unknown','sending');
  if found then outcome:='threaded'; else outcome:='ambiguous'; end if;
 end if;
 insert into app_private.staff_text_replies(event_id,staff_key,staff_name,last4,sender_hash,request_id,kind,reference,body,state)
 values(p_event,r.staff_key,r.name,right(r.phone,4),p_hash,s.request_id,s.kind,s.reference,left(p_body,600),outcome)
 on conflict(event_id) do nothing;
 if not found then return 'duplicate'; end if;
 -- A clear STOP from the exact enrolled sender is common contact suppression, including dual-role numbers.
 -- No customer holiday, job, PO or equipment processing is invoked.
 if outcome='stop_requested' then
  if (public.cos_text_optout_set_v1(p_hash,right(r.phone,4),left(r.name,120),'Staff replied STOP',true,'00000000-0000-4000-8000-0000000c05cb'::uuid,'Staff text reply')->>'ok') is distinct from 'true' then
   raise exception 'Shared optout unavailable';
  end if;
 end if;
 update app_private.staff_text_replies set body=null where received_at<now()-interval '30 days' and body is not null;
 return outcome;
end $$;
do $$ declare f text; begin
 foreach f in array array['public.cos_staff_enroll_v1(uuid,text,text,text)','public.cos_staff_text_setup_v2(uuid)','public.cos_staff_text_claim_v3(uuid,uuid,text,text,text,text,text)','public.cos_staff_reply_claim_v2(text,text,text,text,text[],boolean)'] loop
  execute 'revoke all on function '||f||' from public,anon,authenticated';
  execute 'grant execute on function '||f||' to service_role';
 end loop;
end $$;
