-- REVIEW CANDIDATE ONLY. Do not apply to production without integration review.
-- One deliberate Owner click queues one exact field unit. No automatic outages,
-- no customer mail, no appointments, no unauthenticated writes. The mail event is
-- only a wake-up hint, never authority to do work.
create table app_private.cos_service_request (
 id uuid primary key, product text not null check(product ~ '^[1-9][0-9]{0,14}$'),
 owner_id uuid not null, unit text not null, customer text not null, address text not null,
 requested_at timestamptz not null default now(),
 state text not null default 'queued' check(state in ('queued','claimed','copying','copied','created','existing','recovered','held','review')),
 claim_token uuid, claimed_at timestamptz, source_ticket text, new_ticket text,
 notification text not null default 'pending' check(notification in ('pending','sending','sent','failed','review')),
 notification_ref text, result_code text, updated_at timestamptz not null default now(),
 constraint receipt_format check((source_ticket is null or source_ticket ~ '^[1-9][0-9]{0,14}$') and (new_ticket is null or new_ticket ~ '^[1-9][0-9]{0,14}$'))
);
create unique index cos_service_one_active on app_private.cos_service_request(product)
 where state in ('queued','claimed','copying','copied','review');
alter table app_private.cos_service_request enable row level security;
revoke all on app_private.cos_service_request from public,anon,authenticated,service_role;

-- Fresh field roster matching is mandatory. The browser worker must additionally
-- verify live exact site/equipment, current COS health and open Jobs board before copying.
create function public.cos_service_request_enqueue_v1(p_actor uuid, p_id uuid, p_product text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare f record; r app_private.cos_service_request%rowtype;
begin
 if not exists(select 1 from public.profiles where user_id=p_actor and role::text='owner' and active and archived_at is null) then raise exception 'owner_required'; end if;
 if p_id is null or p_product is null or p_product !~ '^[1-9][0-9]{0,14}$' then raise exception 'invalid_request'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_product,5432));
 select * into r from app_private.cos_service_request where id=p_id;
 if found then
   if r.owner_id<>p_actor or r.product<>p_product then raise exception 'request_identity_mismatch'; end if;
   return jsonb_build_object('id',r.id,'state',r.state,'number',r.new_ticket,'created',false);
 end if;
 select unit_number,customer,source_address,placement_observed_at into f
 from app_private.cos_mhelp_field_list where mhelp_product_id=p_product and placement='FIELD' and lifecycle='UNFLAGGED';
 if not found or f.placement_observed_at is null or f.placement_observed_at<now()-interval '1 hour' or f.placement_observed_at>now() or nullif(btrim(f.unit_number),'') is null or nullif(btrim(f.customer),'') is null or nullif(btrim(f.source_address),'') is null
 or (select count(*) from app_private.cos_mhelp_field_list where mhelp_product_id=p_product)<>1 then raise exception 'field_identity_unverified'; end if;
 select * into r from app_private.cos_service_request where product=p_product and state in ('queued','claimed','copying','copied','review');
 if found then
   if r.owner_id<>p_actor then raise exception 'request_owner_mismatch'; end if;
   return jsonb_build_object('id',r.id,'state',r.state,'number',r.new_ticket,'created',false);
 end if;
 insert into app_private.cos_service_request(id,product,owner_id,unit,customer,address)
 values(p_id,p_product,p_actor,f.unit_number,f.customer,f.source_address);
 return jsonb_build_object('id',p_id,'state','queued','created',true);
end $$;

-- Only the authenticated Owner endpoint calls these service-only RPCs.
create function public.cos_service_request_status_v1(p_actor uuid,p_product text) returns jsonb
language sql stable security definer set search_path='' as $$
select coalesce((select jsonb_build_object('id',id,'state',state,'number',new_ticket,'notification',notification,'result',result_code,'updatedAt',updated_at)
 from app_private.cos_service_request where owner_id=p_actor and product=p_product
 and exists(select 1 from public.profiles where user_id=p_actor and role::text='owner' and active and archived_at is null)
 order by requested_at desc limit 1),'{}'::jsonb)
$$;
create function public.cos_service_request_signal_v1(p_actor uuid,p_id uuid,p_action text,p_reference text default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare n int;
begin
 if not exists(select 1 from public.profiles where user_id=p_actor and role::text='owner' and active and archived_at is null) then return false; end if;
 if p_action='claim' then
  update app_private.cos_service_request set notification='sending',updated_at=now()
  where id=p_id and owner_id=p_actor and state='queued' and notification in ('pending','failed');
 elsif p_action in ('sent','failed','review') then
  update app_private.cos_service_request set notification=p_action,notification_ref=case when p_action='sent' then left(p_reference,128) else null end,updated_at=now()
  where id=p_id and owner_id=p_actor and notification='sending';
 else return false; end if;
 get diagnostics n=row_count;return n=1;
end $$;
revoke all on function public.cos_service_request_enqueue_v1(uuid,uuid,text),public.cos_service_request_status_v1(uuid,text),public.cos_service_request_signal_v1(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.cos_service_request_enqueue_v1(uuid,uuid,text),public.cos_service_request_status_v1(uuid,text),public.cos_service_request_signal_v1(uuid,uuid,text,text) to service_role;

-- Dedicated restricted worker RPC: only the existing database administrative
-- automation identity can invoke it; not exposed to browser/no service_role grant.
-- A worker must record 'copying' BEFORE clicking Copy. A timeout thereafter is
-- review, not a second attempt. An existing job is never overwritten by this flow.
create function app_private.cos_service_work_v1(p_op text,p_id uuid,p_claim uuid,p_ticket text default null,p_source text default null,p_code text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r app_private.cos_service_request%rowtype;
begin
 select * into r from app_private.cos_service_request where id=p_id for update;
 if not found then return jsonb_build_object('ok',false,'code','missing'); end if;
 if p_op='claim' then
  if p_claim is null or r.state<>'queued' or r.requested_at<now()-interval '24 hours' then return jsonb_build_object('ok',false,'code','not_eligible'); end if;
  if not exists(select 1 from public.profiles where user_id=r.owner_id and role::text='owner' and active and archived_at is null) then return jsonb_build_object('ok',false,'code','owner_inactive'); end if;
  if not exists(select 1 from app_private.cos_mhelp_field_list where mhelp_product_id=r.product and placement='FIELD' and lifecycle='UNFLAGGED' and unit_number=r.unit and customer=r.customer and source_address=r.address and placement_observed_at>=now()-interval '1 hour' and placement_observed_at<=now()) then
   update app_private.cos_service_request set state='held',result_code='field_assignment_changed',updated_at=now() where id=p_id;
   return jsonb_build_object('ok',false,'code','field_assignment_changed');
  end if;
  update app_private.cos_service_request set state='claimed',claim_token=p_claim,claimed_at=now(),updated_at=now() where id=p_id;
  return jsonb_build_object('ok',true,'id',r.id,'product',r.product,'unit',r.unit,'customer',r.customer,'address',r.address,'requestedAt',r.requested_at);
 end if;
 if p_claim is null or r.claim_token is distinct from p_claim then return jsonb_build_object('ok',false,'code','stale_claim'); end if;
 if p_op='copying' and r.state='claimed' and p_source ~ '^[1-9][0-9]{0,14}$' then
  update app_private.cos_service_request set state='copying',source_ticket=p_source,updated_at=now() where id=p_id;
 elsif p_op='copied' and r.state='copying' and p_ticket ~ '^[1-9][0-9]{0,14}$' and p_ticket<>r.source_ticket then
  update app_private.cos_service_request set state='copied',new_ticket=p_ticket,updated_at=now() where id=p_id;
 elsif p_op='created' and r.state='copied' and p_ticket=r.new_ticket and p_code='verified_readback' then
  update app_private.cos_service_request set state='created',result_code=p_code,updated_at=now() where id=p_id;
 elsif p_op='existing' and r.state='claimed' and p_ticket ~ '^[1-9][0-9]{0,14}$' and p_code='verified_open_ticket' then
  update app_private.cos_service_request set state='existing',new_ticket=p_ticket,result_code=p_code,updated_at=now() where id=p_id;
 elsif p_op='recovered' and r.state='claimed' and p_code='verified_recovery' then
  update app_private.cos_service_request set state='recovered',result_code=p_code,updated_at=now() where id=p_id;
 elsif p_op='held' and r.state='claimed' and p_code in ('mhelp_unavailable','site_unverified','duplicate_unclear','photo_manifest_unverified','cos_health_unverified','no_completed_source') then
  update app_private.cos_service_request set state='held',result_code=p_code,updated_at=now() where id=p_id;
 elsif p_op='review' and r.state in ('claimed','copying','copied') and p_code in ('copy_uncertain','readback_missing','save_uncertain','worker_interrupted') then
  update app_private.cos_service_request set state='review',result_code=p_code,updated_at=now() where id=p_id;
 else return jsonb_build_object('ok',false,'code','invalid_transition'); end if;
 select * into r from app_private.cos_service_request where id=p_id;
 return jsonb_build_object('ok',true,'state',r.state,'number',r.new_ticket);
end $$;
revoke all on function app_private.cos_service_work_v1(text,uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
