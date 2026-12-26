-- Additive, staff-only inbound evidence. Apply only after verified staff-text migration.
-- No customer tables or holiday logic changed. No real staff names or numbers in source.
alter table app_private.staff_text_sends add column if not exists sender_hash text check (sender_hash is null or sender_hash ~ '^[0-9a-f]{64}$');
alter table app_private.staff_text_sends add column if not exists reply_ref text check (reply_ref is null or reply_ref ~ '^[A-F0-9]{12}$');
create unique index if not exists staff_text_reply_ref_unique on app_private.staff_text_sends(reply_ref) where reply_ref is not null;
create table if not exists app_private.staff_text_replies(
 event_id text primary key check(event_id ~ '^[A-Za-z0-9_-]{1,40}$'),
 staff_key text not null references app_private.staff_text_recipients(staff_key),
 staff_name text not null, last4 text not null check(last4 ~ '^[0-9]{4}$'),
 sender_hash text not null check(sender_hash ~ '^[0-9a-f]{64}$'),
 request_id uuid references app_private.staff_text_sends(request_id),
 kind text check(kind in ('service','swap','equipment','po','receipt')),
 reference text check(reference ~ '^[A-Z0-9#._-]{1,32}$'),
 body text check(body is null or length(body) <= 600),
 state text not null check(state in ('threaded','unthreaded','ambiguous','wordless','stop_requested')),
 received_at timestamptz not null default now(), handled_at timestamptz, handled_by uuid
);
alter table app_private.staff_text_replies enable row level security;
revoke all on app_private.staff_text_replies from public,anon,authenticated;

-- Wrap the existing audited claim: same owner, exact number, optout, cap and daily dedup; only add a reply thread.
create or replace function public.cos_staff_text_claim_v2(p_actor uuid,p_request uuid,p_staff text,p_kind text,p_reference text,p_phone text,p_hash text)
returns text language plpgsql security definer set search_path='' as $$
declare result text; code text := upper(left(replace(p_request::text,'-',''),12));
begin
 if not public.cos_staff_text_owner_v1(p_actor) then return 'forbidden'; end if;
 if coalesce(p_hash,'') !~ '^[0-9a-f]{64}$' or p_request is null then return 'invalid'; end if;
 perform pg_advisory_xact_lock(hashtextextended('cos-staff-text:day',31));
 if exists(select 1 from app_private.staff_text_replies where staff_key=p_staff and sender_hash=p_hash and state='stop_requested') then return 'off'; end if;
 if exists(select 1 from app_private.staff_text_sends where reply_ref=code and request_id<>p_request) then return 'invalid'; end if;
 result:=public.cos_staff_text_claim_v1(p_actor,p_request,p_staff,p_kind,p_reference,p_phone,p_hash);
 if result='new' then
  update app_private.staff_text_sends set sender_hash=p_hash,reply_ref=code where request_id=p_request;
 end if;
 return result;
end $$;

-- Verified webhook supplies exact normalized source, keyed hash, and signed event ID.
-- Only current active roster + a previous send for that exact sender hash is admitted.
-- Explicit references are scoped to the exact recipient/hash; no guessing from body.
create or replace function public.cos_staff_reply_claim_v1(p_event text,p_phone text,p_hash text,p_body text,p_refs text[],p_stop boolean)
returns text language plpgsql security definer set search_path='' as $$
declare r app_private.staff_text_recipients%rowtype; s app_private.staff_text_sends%rowtype; outcome text;
begin
 if coalesce(p_event,'') !~ '^[A-Za-z0-9_-]{1,40}$' or coalesce(p_hash,'') !~ '^[0-9a-f]{64}$' or
    coalesce(p_phone,'') !~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$' or coalesce(array_length(p_refs,1),0)>20 then return 'invalid'; end if;
 select * into r from app_private.staff_text_recipients where phone=p_phone and active for share;
 if not found then return 'not_staff'; end if;
 -- The send-time hash prevents assigning replies to a new occupant of a changed roster number.
 if not exists(select 1 from app_private.staff_text_sends where staff_key=r.staff_key and sender_hash=p_hash and created_at>now()-interval '30 days') then return 'not_staff'; end if;
 perform pg_advisory_xact_lock(hashtextextended('cos-staff-reply:day',31));
 perform pg_advisory_xact_lock(hashtextextended('cos-staff-reply:'||p_hash,31));
 if exists(select 1 from app_private.staff_text_replies where event_id=p_event) or exists(select 1 from app_private.text_replies where event_id=p_event) then return 'duplicate'; end if;
 if coalesce(p_stop,false) and exists(select 1 from app_private.staff_text_replies where staff_key=r.staff_key and sender_hash=p_hash and state='stop_requested') then return 'duplicate'; end if;
 if not coalesce(p_stop,false) and ((select count(*) from app_private.staff_text_replies where sender_hash=p_hash and received_at>now()-interval '1 day')>=20 or
    (select count(*) from app_private.staff_text_replies where received_at>now()-interval '1 day')>=160) then return 'cap'; end if;
 if coalesce(p_stop,false) then outcome:='stop_requested';
 elsif p_body is null then outcome:='wordless';
 elsif coalesce(array_length(p_refs,1),0)=0 then outcome:='unthreaded';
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
 -- Remove old message words, retaining metadata/event dedup and STOP holds. No unrelated record writes.
 update app_private.staff_text_replies set body=null where received_at<now()-interval '30 days' and body is not null;
 return outcome;
end $$;

create or replace function public.cos_staff_reply_inbox_v1(p_actor uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select case when not public.cos_staff_text_owner_v1(p_actor) then null else jsonb_build_object(
 'replies',coalesce((select jsonb_agg(to_jsonb(x) order by x.received_at desc) from (
  select event_id as id,staff_name as name,last4,kind,reference,state,body,received_at,handled_at
  from app_private.staff_text_replies where received_at>now()-interval '30 days' order by received_at desc limit 100) x),'[]'::jsonb)) end
$$;
create or replace function public.cos_staff_reply_handled_v1(p_actor uuid,p_event text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not public.cos_staff_text_owner_v1(p_actor) then return false; end if;
 update app_private.staff_text_replies set handled_at=now(),handled_by=p_actor where event_id=p_event and handled_at is null;
 return found;
end $$;
-- Private provider-content health and an explicit bounded message-body retention job.
create or replace function public.cos_staff_reply_status_v1()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('proven_at',max(received_at) filter(where body is not null and state<>'wordless'),
 'wordless_at',max(received_at) filter(where state='wordless')) from app_private.staff_text_replies
$$;
create or replace function public.cos_staff_reply_purge_v1()
returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 update app_private.staff_text_replies set body=null where received_at<now()-interval '30 days' and body is not null;
 get diagnostics n=row_count;
 return n;
end $$;
do $$ declare f text; begin
 foreach f in array array['public.cos_staff_text_claim_v2(uuid,uuid,text,text,text,text,text)','public.cos_staff_reply_claim_v1(text,text,text,text,text[],boolean)','public.cos_staff_reply_inbox_v1(uuid)','public.cos_staff_reply_handled_v1(uuid,text)','public.cos_staff_reply_status_v1()','public.cos_staff_reply_purge_v1()'] loop
  execute 'revoke all on function '||f||' from public,anon,authenticated';
  execute 'grant execute on function '||f||' to service_role';
 end loop;
end $$;
