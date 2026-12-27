-- Owner-authorized staff paper trail. Private; raw ask/reply words retained at most 30 days, minimal reviewed
-- disposition and technical receipt metadata persist. No operational or financial writes from a reply.
alter table app_private.staff_text_sends add column if not exists asked_body text check(asked_body is null or length(asked_body)<=700);
alter table app_private.staff_text_sends add column if not exists provider_http integer check(provider_http is null or provider_http between 100 and 599);
alter table app_private.staff_text_sends add column if not exists provider_message_id text check(provider_message_id is null or provider_message_id ~ '^[A-Za-z0-9_-]{1,80}$');
create table if not exists app_private.staff_text_case_reviews(
 id bigint generated always as identity primary key,
 review_request uuid not null unique,
 event_id text not null references app_private.staff_text_replies(event_id),
 actor uuid not null, created_at timestamptz not null default now(),
 status text not null check(status in ('needs_review','verified_action','blocked','not_actionable')),
 record_kind text check(record_kind in ('service','swap','equipment','po','receipt')),
 record_ref text check(record_ref ~ '^[A-Z0-9#._-]{1,32}$'),
 note text not null check(length(note) between 5 and 300),
 check((record_kind is null)=(record_ref is null)),
 check(status<>'verified_action' or record_ref is not null)
);
alter table app_private.staff_text_case_reviews enable row level security;
revoke all on app_private.staff_text_case_reviews from public,anon,authenticated;

-- Store exact server-constructed ask when claim is admitted, not an arbitrary browser-supplied message.
create or replace function public.cos_staff_text_claim_v4(p_actor uuid,p_request uuid,p_staff text,p_kind text,p_reference text,p_phone text,p_hash text,p_message text)
returns text language plpgsql security definer set search_path='' as $$
declare result text; code text:=upper(left(replace(p_request::text,'-',''),12));
begin
 if not public.cos_staff_text_owner_v1(p_actor) then return 'forbidden'; end if;
 if coalesce(length(p_message),0) not between 10 and 700 or p_message not like 'Cameras Onsite Support Contact:%'
    or strpos(p_message,'COS-R-'||code)=0 then return 'invalid'; end if;
 result:=public.cos_staff_text_claim_v3(p_actor,p_request,p_staff,p_kind,p_reference,p_phone,p_hash);
 if result='new' then update app_private.staff_text_sends set asked_body=p_message where request_id=p_request; end if;
 return result;
end $$;
create or replace function public.cos_staff_text_finish_v2(p_actor uuid,p_request uuid,p_state text,p_http integer,p_provider_id text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if (p_http is not null and p_http not between 100 and 599) or (p_provider_id is not null and p_provider_id !~ '^[A-Za-z0-9_-]{1,80}$')
 or (p_state='sent' and (p_http is null or p_http not between 200 and 299)) then return false; end if;
 if not public.cos_staff_text_finish_v1(p_actor,p_request,p_state) then return false; end if;
 update app_private.staff_text_sends set provider_http=p_http,provider_message_id=p_provider_id where request_id=p_request and actor=p_actor;
 return found;
end $$;
create or replace function public.cos_staff_text_setup_v3(p_actor uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select case when not public.cos_staff_text_owner_v1(p_actor) then null else
 public.cos_staff_text_setup_v2(p_actor)||jsonb_build_object('recent',coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from (
 select request_id as id,staff_name as name,last4,kind,reference,state,created_at as at,actor,finished_at,reply_ref,provider_http,provider_message_id,
 case when created_at>now()-interval '30 days' then asked_body end as asked_body
 from app_private.staff_text_sends order by created_at desc limit 100) x),'[]'::jsonb)) end
$$;
-- Append-only review: exact source record reference + verified result or blocker. It does not change that record.
create or replace function public.cos_staff_case_review_v1(p_actor uuid,p_request uuid,p_event text,p_status text,p_kind text,p_ref text,p_note text)
returns boolean language plpgsql security definer set search_path='' as $$
declare r app_private.staff_text_replies%rowtype;
begin
 if not public.cos_staff_text_owner_v1(p_actor) or p_request is null or coalesce(p_status,'') not in ('needs_review','verified_action','blocked','not_actionable') or
    coalesce(length(btrim(p_note)),0) not between 5 and 300 or p_note~*'(https?://|www\.|password|passcode|credit card|bank account)' then return false; end if;
 if (p_kind is null)<>(p_ref is null) or (p_kind is not null and p_kind not in ('service','swap','equipment','po','receipt')) or
    (p_ref is not null and p_ref !~ '^[A-Z0-9#._-]{1,32}$') or (p_status='verified_action' and p_ref is null) then return false; end if;
 select * into r from app_private.staff_text_replies where event_id=p_event for share;
 if not found then return false; end if;
 if r.request_id is not null and p_ref is not null and (p_ref is distinct from r.reference or p_kind is distinct from r.kind) then return false; end if;
 insert into app_private.staff_text_case_reviews(review_request,event_id,actor,status,record_kind,record_ref,note)
 values(p_request,p_event,p_actor,p_status,p_kind,p_ref,btrim(p_note)) on conflict(review_request) do nothing;
 return exists(select 1 from app_private.staff_text_case_reviews where review_request=p_request and event_id=p_event and actor=p_actor and status=p_status and record_kind is not distinct from p_kind and record_ref is not distinct from p_ref and note=btrim(p_note));
end $$;
create or replace function public.cos_staff_reply_handled_v2(p_actor uuid,p_event text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not public.cos_staff_text_owner_v1(p_actor) or not exists(select 1 from app_private.staff_text_case_reviews where event_id=p_event) then return false; end if;
 return public.cos_staff_reply_handled_v1(p_actor,p_event);
end $$;
create or replace function public.cos_staff_reply_inbox_v2(p_actor uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select case when not public.cos_staff_text_owner_v1(p_actor) then null else jsonb_build_object('replies',coalesce((
 select jsonb_agg(to_jsonb(x) order by x.received_at desc) from (
 select r.event_id as id,r.staff_name as name,r.last4,r.request_id,r.kind,r.reference,r.state,
 case when r.received_at>now()-interval '30 days' then r.body end as body,r.received_at,r.handled_at,r.handled_by,
 coalesce((select jsonb_agg(to_jsonb(z) order by z.created_at desc,z.id desc) from (
  select c.id,c.actor,c.created_at,c.status,c.record_kind,c.record_ref,c.note from app_private.staff_text_case_reviews c where c.event_id=r.event_id order by c.created_at desc,c.id desc limit 20) z),'[]'::jsonb) as reviews,
 case when s.request_id is not null then jsonb_build_object('id',s.request_id,'kind',s.kind,'reference',s.reference,'state',s.state,'actor',s.actor,'at',s.created_at,'finished_at',s.finished_at,
 'asked_body',case when s.created_at>now()-interval '30 days' then s.asked_body end,'provider_http',s.provider_http,'provider_message_id',s.provider_message_id) end as ask
 from app_private.staff_text_replies r left join app_private.staff_text_sends s on s.request_id=r.request_id
 order by r.received_at desc limit 100) x),'[]'::jsonb)) end
$$;
-- Keep existing explicit daily job contract; purge both raw bodies while preserving reviewed outcome and receipt metadata.
create or replace function public.cos_staff_reply_purge_v1()
returns integer language plpgsql security definer set search_path='' as $$
declare n integer; m integer;
begin
 update app_private.staff_text_replies set body=null where received_at<now()-interval '30 days' and body is not null;
 get diagnostics n=row_count;
 update app_private.staff_text_sends set asked_body=null where created_at<now()-interval '30 days' and asked_body is not null;
 get diagnostics m=row_count;
 return n+m;
end $$;
do $$ declare f text; begin
 foreach f in array array['public.cos_staff_text_claim_v4(uuid,uuid,text,text,text,text,text,text)','public.cos_staff_text_finish_v2(uuid,uuid,text,integer,text)','public.cos_staff_text_setup_v3(uuid)','public.cos_staff_case_review_v1(uuid,uuid,text,text,text,text,text)','public.cos_staff_reply_handled_v2(uuid,text)','public.cos_staff_reply_inbox_v2(uuid)','public.cos_staff_reply_purge_v1()'] loop
  execute 'revoke all on function '||f||' from public,anon,authenticated';
  execute 'grant execute on function '||f||' to service_role';
 end loop;
end $$;
