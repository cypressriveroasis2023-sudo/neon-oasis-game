-- Customer-requested Alibi mobile-camera access intake. Draft; NOT applied.
-- No credentials, grants, equipment changes, emails, or SMS. Service-only RPCs.
-- Every real invitation is bound to a currently verified exact mHelp Product ID and its site snapshot.
create table app_private.cos_camera_access_requests(
 id uuid primary key default gen_random_uuid(),
 token_hash text not null unique check(token_hash ~ '^[a-f0-9]{64}$'),
 kind text not null check(kind in ('field','test')),
 product_id text,
 customer text,
 address text,
 issued_by uuid not null,
 issued_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '72 hours'),
 revoked_at timestamptz,
 revoked_by uuid,
 submitted_at timestamptz,
 full_name text,
 claimed_company text,
 claimed_site text,
 email text,
 mobile text,
 alibi_status text check(alibi_status is null or alibi_status in ('yes','no','unsure')),
 alibi_email text,
 reviewed_at timestamptz,
 reviewed_by uuid,
 review_outcome text check(review_outcome is null or review_outcome in ('reviewed','follow_up')),
 check((kind='test' and product_id is null and customer is null and address is null)
  or (kind='field' and product_id is not null and customer is not null and address is not null))
);
alter table app_private.cos_camera_access_requests enable row level security;
revoke all on app_private.cos_camera_access_requests from public, anon, authenticated;
create index cos_camera_access_created_idx on app_private.cos_camera_access_requests(issued_at desc);
create index cos_camera_access_actor_idx on app_private.cos_camera_access_requests(issued_by,issued_at desc);

create or replace function app_private.cos_camera_access_actor_v1(p_actor uuid) returns text
 language sql stable security definer set search_path='' as $$
 select p.role::text from public.profiles p join auth.users u on u.id=p.user_id
 where p.user_id=p_actor and p.active and p.archived_at is null and not p.must_change_password
 and p.role::text in ('owner','it') and u.email_confirmed_at is not null and u.deleted_at is null
 and coalesce(u.is_anonymous,false)=false and (u.banned_until is null or u.banned_until<=now())
 limit 1
 $$;
revoke all on function app_private.cos_camera_access_actor_v1(uuid) from public,anon,authenticated;

create or replace function public.cos_camera_access_prepare_v1(p_actor uuid,p_product text) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
 declare r record;
 begin
 if app_private.cos_camera_access_actor_v1(p_actor) is distinct from 'owner' then return null; end if;
 if p_product is null or p_product !~ '^[0-9]{3,12}$' then return null; end if;
 -- Exact source, not fuzzy label or placeholder. Stale, disqualified, and held records fail closed.
 select f.mhelp_product_id,f.unit_number,f.customer,f.source_address into r
 from app_private.cos_mhelp_field_list f
 where f.mhelp_product_id=p_product and lower(f.placement)='field' and lower(f.lifecycle)='unflagged'
 and nullif(btrim(f.hold_reason),'') is null and f.refreshed_at>now()-interval '24 hours'
 and nullif(btrim(f.customer),'') is not null and nullif(btrim(f.source_address),'') is not null
 and length(f.customer)<=250 and length(f.source_address)<=500
 and (select count(*) from app_private.cos_mhelp_field_list a where a.mhelp_product_id=p_product)=1;
 if not found then return null; end if;
 return jsonb_build_object('productId',r.mhelp_product_id,'unit',r.unit_number,'customer',r.customer,'address',r.source_address);
 end $$;

create or replace function public.cos_camera_access_create_v1(p_actor uuid,p_hash text,p_kind text,p_product text,p_customer text,p_address text) returns jsonb
 language plpgsql security definer set search_path='' as $$
 declare scope jsonb; r app_private.cos_camera_access_requests;
 begin
 if app_private.cos_camera_access_actor_v1(p_actor) is distinct from 'owner' then return null; end if;
 if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_kind not in ('test','field') then return null; end if;
 if p_kind='field' then
   scope:=public.cos_camera_access_prepare_v1(p_actor,p_product);
   if scope is null or scope->>'customer' is distinct from p_customer or scope->>'address' is distinct from p_address then return null; end if;
 elsif p_product is not null or p_customer is not null or p_address is not null then return null;
 end if;
 perform pg_advisory_xact_lock(hashtext('cos-camera-access:'||p_actor::text)::bigint);
 if (select count(*) from app_private.cos_camera_access_requests where issued_by=p_actor and issued_at>now()-interval '1 hour')>=10 then return null; end if;
 insert into app_private.cos_camera_access_requests(token_hash,kind,product_id,customer,address,issued_by)
 values(p_hash,p_kind,p_product,p_customer,p_address,p_actor) returning * into r;
 return jsonb_build_object('id',r.id,'expiresAt',r.expires_at,'kind',r.kind);
 end $$;

create or replace function public.cos_camera_access_check_v1(p_hash text) returns boolean
 language sql stable security definer set search_path='' as $$
 select exists(select 1 from app_private.cos_camera_access_requests r
 where p_hash ~ '^[a-f0-9]{64}$' and r.token_hash=p_hash and r.expires_at>now() and r.revoked_at is null and r.submitted_at is null)
 $$;

create or replace function public.cos_camera_access_submit_v1(p_hash text,p_name text,p_company text,p_site text,p_email text,p_mobile text,p_alibi_status text,p_alibi_email text) returns boolean
 language plpgsql security definer set search_path='' as $$
 begin
 -- Double validation independent of browser and Edge Function.
 if p_hash is null or p_hash !~ '^[a-f0-9]{64}$'
 or p_name is null or length(btrim(p_name)) not between 2 and 120 or p_name ~ '[[:cntrl:]]'
 or p_company is null or length(btrim(p_company)) not between 2 and 160 or p_company ~ '[[:cntrl:]]'
 or p_site is null or length(btrim(p_site)) not between 2 and 200 or p_site ~ '[[:cntrl:]]'
 or p_email is null or length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 or p_mobile is null or p_mobile !~ '^\+[1-9][0-9]{7,14}$'
 or p_alibi_status is null or p_alibi_status not in ('yes','no','unsure')
 or (p_alibi_status='yes' and (p_alibi_email is null or length(p_alibi_email)>254 or p_alibi_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))
 or (p_alibi_status<>'yes' and p_alibi_email is not null) then return false; end if;
 -- Atomic conditional update consumes the invitation exactly once. Expired/revoked/replayed links all fail generically.
 update app_private.cos_camera_access_requests
 set submitted_at=now(),full_name=btrim(p_name),claimed_company=btrim(p_company),claimed_site=btrim(p_site),
 email=lower(p_email),mobile=p_mobile,alibi_status=p_alibi_status,alibi_email=lower(p_alibi_email)
 where token_hash=p_hash and expires_at>now() and revoked_at is null and submitted_at is null;
 return found;
 end $$;

create or replace function public.cos_camera_access_list_v1(p_actor uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
 begin
 if app_private.cos_camera_access_actor_v1(p_actor) is null then return null; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'productId',r.product_id,
 'customer',r.customer,'address',r.address,'issuedAt',r.issued_at,'expiresAt',r.expires_at,
 'revokedAt',r.revoked_at,'submittedAt',r.submitted_at,'fullName',r.full_name,'company',r.claimed_company,
 'site',r.claimed_site,'email',r.email,'mobile',r.mobile,'alibiStatus',r.alibi_status,'alibiEmail',r.alibi_email,
 'reviewedAt',r.reviewed_at,'outcome',r.review_outcome,'scopeCurrent',case when r.kind='test' then false else exists(
 select 1 from app_private.cos_mhelp_field_list f where f.mhelp_product_id=r.product_id and lower(f.placement)='field'
 and lower(f.lifecycle)='unflagged' and nullif(btrim(f.hold_reason),'') is null and f.refreshed_at>now()-interval '24 hours'
 and f.customer=r.customer and f.source_address=r.address and
 (select count(*) from app_private.cos_mhelp_field_list f2 where f2.mhelp_product_id=r.product_id)=1) end)
 order by (r.submitted_at is not null and r.reviewed_at is null) desc,r.issued_at desc)
 from (select * from app_private.cos_camera_access_requests
 order by (submitted_at is not null and reviewed_at is null) desc,issued_at desc limit 100) r),'[]'::jsonb);
 end $$;

create or replace function public.cos_camera_access_revoke_v1(p_actor uuid,p_id uuid) returns boolean
 language plpgsql security definer set search_path='' as $$
 begin
 if app_private.cos_camera_access_actor_v1(p_actor) is distinct from 'owner' then return false; end if;
 update app_private.cos_camera_access_requests set revoked_at=now(),revoked_by=p_actor
 where id=p_id and revoked_at is null and submitted_at is null and expires_at>now();
 return found;
 end $$;

create or replace function public.cos_camera_access_review_v1(p_actor uuid,p_id uuid,p_outcome text) returns boolean
 language plpgsql security definer set search_path='' as $$
 begin
 if app_private.cos_camera_access_actor_v1(p_actor) is null or p_outcome is null or p_outcome not in ('reviewed','follow_up') then return false; end if;
 -- Review means "paperwork seen" only; this never asserts site authorization or changes camera access.
 update app_private.cos_camera_access_requests set reviewed_at=now(),reviewed_by=p_actor,review_outcome=p_outcome
 where id=p_id and submitted_at is not null and reviewed_at is null;
 return found;
 end $$;

-- Explicit role-only RPC grants. Anonymous callers use the edge's opaque invitation check/submit actions,
-- never PostgREST, and no credential or customer directory is accessible to an invite holder.
revoke all on function public.cos_camera_access_prepare_v1(uuid,text), public.cos_camera_access_create_v1(uuid,text,text,text,text,text),
 public.cos_camera_access_check_v1(text), public.cos_camera_access_submit_v1(text,text,text,text,text,text,text,text),
 public.cos_camera_access_list_v1(uuid), public.cos_camera_access_revoke_v1(uuid,uuid),
 public.cos_camera_access_review_v1(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.cos_camera_access_prepare_v1(uuid,text), public.cos_camera_access_create_v1(uuid,text,text,text,text,text),
 public.cos_camera_access_check_v1(text), public.cos_camera_access_submit_v1(text,text,text,text,text,text,text,text),
 public.cos_camera_access_list_v1(uuid), public.cos_camera_access_revoke_v1(uuid,uuid),
 public.cos_camera_access_review_v1(uuid,uuid,text) to service_role;

-- Owner must approve actual retention/deletion before operations runs a cleanup. Proposed:
-- delete from app_private.cos_camera_access_requests where submitted_at is null and expires_at<now()-interval '7 days';
-- delete from app_private.cos_camera_access_requests where reviewed_at is not null and reviewed_at<now()-interval '90 days';
-- Keep unreviewed submitted paperwork for review; no automatic or live deletion in this migration.
