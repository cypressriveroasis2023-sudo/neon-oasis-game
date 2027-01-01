-- DRAFT / HOLD: native single-authority PO allocator (isolated migration rehearsal).
-- Not registered in migrations, never apply to production until reviewed cutover, adapters and tests pass.
-- No real user IDs, workbook IDs, numbers, secrets, or activation are seeded.
create schema if not exists app_private;

create table app_private.po_allocator_control_v2 (
  one boolean primary key default true check(one),
  enabled boolean not null default false,
  auto_enabled boolean not null default false,
  auto_first_day date,
  auto_last_day date,
  tracker_year integer,
  cutover_receipt text,
  mail_reconciliation_receipt text,
  budget_reconciliation_receipt text,
  check(not auto_enabled or (enabled and auto_first_day is not null and auto_last_day >= auto_first_day)),
  check(not enabled or (tracker_year is not null and cutover_receipt is not null and
    mail_reconciliation_receipt is not null and budget_reconciliation_receipt is not null))
);
insert into app_private.po_allocator_control_v2(one) values(true);

-- Exact authorized staff identity. Accounting receives ONLY scoped PO issuing access,
-- not an Owner profile, broad finance privileges, or arbitrary recipient/amount capability.
create table app_private.po_issuer_acl_v2 (
  staff_id uuid primary key references public.profiles(user_id),
  owner_or_accounting text not null check(owner_or_accounting in ('owner','accounting')),
  enabled boolean not null default false,
  admitted_by uuid not null references public.profiles(user_id),
  admitted_at timestamptz not null default now()
);
create table app_private.po_staff_v2 (
  staff_id uuid primary key references public.profiles(user_id),
  enabled boolean not null default false,
  is_test boolean not null default true,
  auto_eligible boolean not null default false,
  sms_recipient_id text,
  check(not auto_eligible or (enabled and not is_test and sms_recipient_id is not null))
);
-- Trusted admission service materializes exact canonical verified evidence, not submitted frontend JSON.
-- Revalidation and admission insertion must happen in server-only workflow; no browsers may insert.
create table app_private.po_admission_v2 (
  request_id uuid primary key references public.cos_po_requests(id),
  staff_id uuid not null references public.profiles(user_id),
  request_vendor text not null,
  request_what text not null,
  request_unit text not null,
  job_key text not null check(length(job_key)>0),
  site_key text not null check(length(site_key)>0),
  vendor_key text not null check(length(vendor_key)>0),
  material_keys text[] not null check(cardinality(material_keys)>0 and array_position(material_keys,null) is null),
  fingerprint text not null check(length(fingerprint)>0),
  total_cents bigint not null check(total_cents>0),
  auto_eligible boolean not null default false,
  routine_category boolean not null default false,
  verified_at timestamptz not null default now(),
  evidence_receipt text not null check(length(evidence_receipt)>0),
  -- Tracker row values excluding PO number, year and coordinate assigned under lock.
  -- Includes explicit estimated-ceiling label and blank actual cost/invoice until receipt.
  issuance_fields jsonb not null check(jsonb_typeof(issuance_fields)='object' and
    issuance_fields ?& array['staff_initials','vendor','quantity','description','payment_type','issuance_state'] and
    (issuance_fields - array['staff_initials','vendor','quantity','description','payment_type','issuance_state'])='{}'::jsonb and
    issuance_fields->>'issuance_state'='estimated')
);
-- Each exact blank row (or legacy pre-numbered blank row) admitted from current server read.
-- Unique number AND coordinate. No guessed rollover, duplicate rows, or free-form append.
create table app_private.po_tracker_rows_v2 (
  po_number integer primary key check(po_number>0),
  tracker_year integer not null,
  sheet_id integer not null check(sheet_id>=0),
  row_index integer not null check(row_index>0),
  row_snapshot jsonb not null check(jsonb_typeof(row_snapshot)='object'),
  reviewed_receipt text not null check(length(reviewed_receipt)>0),
  unique(sheet_id,row_index)
);
-- Reservation never deleted/reused on unknown outcome. Manual and auto share one counter.
create table app_private.po_ledger_v2 (
  request_id uuid primary key references public.cos_po_requests(id),
  po_number integer unique not null references app_private.po_tracker_rows_v2(po_number),
  staff_id uuid not null references public.profiles(user_id),
  mode text not null check(mode in ('manual','auto')),
  actor_id uuid references public.profiles(user_id),
  check((mode='manual')=(actor_id is not null)),
  budget_day date not null,
  amount_cents bigint not null check(amount_cents>0),
  job_key text not null,
  site_key text not null,
  vendor_key text not null,
  material_keys text[] not null,
  fingerprint text not null,
  tracker_year integer not null,
  sheet_id integer not null,
  row_index integer not null,
  prior_row jsonb not null,
  expected_row jsonb not null,
  state text not null default 'reserved' check(state in ('reserved','publishing','tracker_unknown','issued')),
  reserved_at timestamptz not null default now(),
  issued_at timestamptz,
  publication_receipt text unique,
  check((state='issued')=(issued_at is not null and publication_receipt is not null)),
  -- After an ambiguous external operation, never automatically reassign the claim.
  publication_claim uuid unique,
  check((state='reserved')=(publication_claim is null))
);
create index po_ledger_v2_daily on app_private.po_ledger_v2(staff_id,budget_day);
create index po_ledger_v2_duplicate on app_private.po_ledger_v2(staff_id,job_key,vendor_key,budget_day);
-- During cutover, account for same-day historical PO consumption that was issued outside COS.
-- Unknown/incomplete daily history = no current budget reconciliation receipt = allocator disabled.
create table app_private.po_historical_budget_v2 (
  staff_id uuid not null references public.profiles(user_id),
  budget_day date not null,
  amount_cents bigint not null check(amount_cents>=0),
  receipt text not null,
  primary key(staff_id,budget_day)
);
-- Durable private notification intent, not a sender. Only verified issued records create one row.
create table app_private.po_sms_outbox_v2 (
  request_id uuid primary key references app_private.po_ledger_v2(request_id),
  staff_id uuid not null references public.profiles(user_id),
  recipient_id text not null,
  tracker_receipt text not null,
  state text not null default 'awaiting_sender' check(state in ('awaiting_sender','sending','unknown','sent')),
  created_at timestamptz not null default now(),
  provider_message_id text unique,
  check((state='sent')=(provider_message_id is not null))
);
alter table app_private.po_allocator_control_v2 enable row level security;
alter table app_private.po_issuer_acl_v2 enable row level security;
alter table app_private.po_staff_v2 enable row level security;
alter table app_private.po_admission_v2 enable row level security;
alter table app_private.po_tracker_rows_v2 enable row level security;
alter table app_private.po_ledger_v2 enable row level security;
alter table app_private.po_historical_budget_v2 enable row level security;
alter table app_private.po_sms_outbox_v2 enable row level security;
revoke all on app_private.po_allocator_control_v2,app_private.po_issuer_acl_v2,app_private.po_staff_v2,
  app_private.po_admission_v2,app_private.po_tracker_rows_v2,app_private.po_ledger_v2,
  app_private.po_historical_budget_v2,app_private.po_sms_outbox_v2 from public,anon,authenticated;

-- Legacy approval path must not circumvent the shared allocator at any point.
-- Deployment choreography must update the authenticated caller/UI BEFORE applying migration;
-- pending requests remain readable, Owner declines still allowed.
create or replace function public.cos_po_decide_v1(p_id uuid,p_by uuid,p_approve boolean,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.cos_po_requests%rowtype;
begin
  if not exists(select 1 from public.profiles where user_id=p_by and role='owner' and active and archived_at is null)
    then return jsonb_build_object('ok',false,'error','not_owner'); end if;
  if p_approve is distinct from false then
    return jsonb_build_object('ok',false,'error','use_shared_allocator'); end if;
  -- Lock the same singleton as reserve/confirm, then request row.
  perform 1 from app_private.po_allocator_control_v2 where one for update;
  select * into r from public.cos_po_requests where id=p_id for update;
  if not found then return jsonb_build_object('ok',false,'error','not_found'); end if;
  if r.status<>'asked' or exists(select 1 from app_private.po_ledger_v2 where request_id=p_id) then
    return jsonb_build_object('ok',false,'error','not_waiting'); end if;
  update public.cos_po_requests set status='declined', decided_by=p_by, decided_at=now(),decision_note=left(coalesce(p_note,''),300)
   where id=p_id;
  return jsonb_build_object('ok',true,'status','declined');
end $$;

-- Old direct po_cancel UPDATE also cannot modify a reserved request or assign a PO number.
create function app_private.po_request_guard_v2() returns trigger language plpgsql security definer set search_path='' as $$
declare l app_private.po_ledger_v2%rowtype;
begin
  if tg_op='DELETE' then
    if exists(select 1 from app_private.po_ledger_v2 where request_id=old.id) then
      raise exception 'reserved PO request may not be deleted'; end if;
    return old;
  end if;
  if tg_op='INSERT' then
    if new.status='approved' or new.po_number is not null then raise exception 'use shared PO allocator'; end if;
    return new;
  end if;
  select * into l from app_private.po_ledger_v2 where request_id=old.id;
  if found then
    if old.status='approved' and (new.decided_by,new.decided_at,new.decision_note) is distinct from (old.decided_by,old.decided_at,old.decision_note) then
      raise exception 'issued PO decision audit is immutable'; end if;
    if (new.asked_by,new.vendor,new.what,new.amount_limit,new.unit) is distinct from (old.asked_by,old.vendor,old.what,old.amount_limit,old.unit) then
      raise exception 'reserved PO source may not be changed'; end if;
    if new.status is distinct from old.status or new.po_number is distinct from old.po_number then
      if not (old.status='asked' and new.status='approved' and l.state='issued' and new.po_number=l.po_number) then
        raise exception 'reserved PO state may only advance after confirmed tracker receipt'; end if;
    end if;
  elsif (new.status='approved' or new.po_number is not null) and
    (new.status is distinct from old.status or new.po_number is distinct from old.po_number) then
    raise exception 'use shared PO allocator';
  end if;
  return new;
end $$;
create trigger po_request_guard_v2 before insert or update or delete on public.cos_po_requests
for each row execute function app_private.po_request_guard_v2();

-- This RPC MUST be called only by a trusted server entry point after current actor authentication,
-- never with an actor supplied by client body. No live entry point is created by this draft.
create function public.cos_po_reserve_v2(p_request uuid,p_mode text,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c app_private.po_allocator_control_v2%rowtype; r public.cos_po_requests%rowtype;
 a app_private.po_admission_v2%rowtype; s app_private.po_staff_v2%rowtype;
 t app_private.po_tracker_rows_v2%rowtype; l app_private.po_ledger_v2%rowtype;
 d date := (now() at time zone 'America/Chicago')::date; n integer; used_cents bigint;
begin
  select * into c from app_private.po_allocator_control_v2 where one for update;
  if not found or not c.enabled then return jsonb_build_object('ok',false,'error','disabled'); end if;
  if p_mode='manual' then
    if not exists(select 1 from app_private.po_issuer_acl_v2 a0 join public.profiles p on p.user_id=a0.staff_id
      where a0.staff_id=p_actor and a0.enabled and p.active and p.archived_at is null
       and (a0.owner_or_accounting='accounting' or p.role='owner')) then
      return jsonb_build_object('ok',false,'error','issuer_unverified'); end if;
  elsif p_mode='auto' then
    if p_actor is not null or not c.auto_enabled or c.auto_first_day is null or c.auto_last_day is null
      or d<c.auto_first_day or d>c.auto_last_day or extract(isodow from d)>5 then
      return jsonb_build_object('ok',false,'error','auto_disabled'); end if;
  else return jsonb_build_object('ok',false,'error','mode_unverified'); end if;
  select * into l from app_private.po_ledger_v2 where request_id=p_request;
  if found then return jsonb_build_object('ok',true,'state',l.state,'po_number',case when l.state='issued' then l.po_number else null end,'idempotent',true); end if;
  select * into r from public.cos_po_requests where id=p_request for update;
  if not found or r.status<>'asked' then return jsonb_build_object('ok',false,'error','not_waiting'); end if;
  select * into a from app_private.po_admission_v2 where request_id=p_request for update;
  if not found or a.staff_id<>r.asked_by or a.request_vendor<>r.vendor or a.request_what<>r.what or a.request_unit<>r.unit
    or a.total_cents<>r.amount_limit*100 or a.verified_at<now()-interval '5 minutes' or a.verified_at>now() then
    return jsonb_build_object('ok',false,'error','admission_unverified'); end if;
  select * into s from app_private.po_staff_v2 where staff_id=r.asked_by;
  if not found or not s.enabled or s.is_test or not exists(select 1 from public.profiles p
    where p.user_id=r.asked_by and p.active and p.archived_at is null) then
    return jsonb_build_object('ok',false,'error','staff_unverified'); end if;
  if exists(select 1 from app_private.po_ledger_v2 q where q.fingerprint=a.fingerprint
    and q.staff_id=a.staff_id and q.job_key=a.job_key and q.vendor_key=a.vendor_key and q.budget_day=d) then
    return jsonb_build_object('ok',false,'error','duplicate_review'); end if;
  if p_mode='auto' then
    if not s.auto_eligible or not a.auto_eligible or not a.routine_category or s.sms_recipient_id is null
      or a.total_cents>25000 then return jsonb_build_object('ok',false,'error','manual_review'); end if;
    if exists(select 1 from app_private.po_ledger_v2 q where q.staff_id=a.staff_id and q.job_key=a.job_key
      and q.vendor_key=a.vendor_key and q.budget_day=d and q.material_keys&&a.material_keys) then
      return jsonb_build_object('ok',false,'error','split_review'); end if;
    select coalesce(sum(amount_cents),0) into used_cents from app_private.po_ledger_v2 where staff_id=a.staff_id and budget_day=d;
    used_cents:=used_cents+coalesce((select amount_cents from app_private.po_historical_budget_v2 where staff_id=a.staff_id and budget_day=d),0);
    if used_cents+a.total_cents>50000 then return jsonb_build_object('ok',false,'error','daily_limit'); end if;
  end if;
  if c.tracker_year<>extract(year from d)::integer then return jsonb_build_object('ok',false,'error','tracker_year_unverified'); end if;
  -- The same existing counter row is locked by every manual and auto reservation.
  select next_number into n from public.cos_po_counter where one for update;
  if not found then return jsonb_build_object('ok',false,'error','counter_unverified'); end if;
  select * into t from app_private.po_tracker_rows_v2 where po_number=n and tracker_year=c.tracker_year for update;
  if not found or exists(select 1 from public.cos_po_requests where po_number=n)
    or exists(select 1 from app_private.po_ledger_v2 where po_number=n) then
    return jsonb_build_object('ok',false,'error','tracker_row_unavailable'); end if;
  -- Explicit owner-approved row layout required in adapter; only trusted admission creates issuance_fields.
  insert into app_private.po_ledger_v2(request_id,po_number,staff_id,mode,actor_id,budget_day,amount_cents,
   job_key,site_key,vendor_key,material_keys,fingerprint,tracker_year,sheet_id,row_index,prior_row,expected_row)
  values(p_request,n,a.staff_id,p_mode,p_actor,d,a.total_cents,a.job_key,a.site_key,a.vendor_key,a.material_keys,
   a.fingerprint,t.tracker_year,t.sheet_id,t.row_index,t.row_snapshot,
   a.issuance_fields||jsonb_build_object('po_number',n,'budget_day',d,'estimated_cents',a.total_cents));
  update public.cos_po_counter set next_number=n+1 where one;
  return jsonb_build_object('ok',true,'state','reserved','po_number',null);
end $$;

-- One claim before external POST. No expiring lease/reclaim: a worker crash leaves a held receipt for reconciliation.
create function public.cos_po_claim_tracker_v2(p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare l app_private.po_ledger_v2%rowtype; c app_private.po_allocator_control_v2%rowtype; token uuid:=gen_random_uuid();
begin
 select * into c from app_private.po_allocator_control_v2 where one for update;
 if not found or not c.enabled then return jsonb_build_object('ok',false,'error','disabled'); end if;
 select * into l from app_private.po_ledger_v2 where request_id=p_request for update;
 if not found or l.state<>'reserved' then return jsonb_build_object('ok',false,'error','not_claimable'); end if;
 -- Serialization includes claims for all numbers, not just one row; do not let unknown outcomes leapfrog.
 if exists(select 1 from app_private.po_ledger_v2 q where q.request_id<>p_request and
   (q.state in ('publishing','tracker_unknown') or (q.po_number<l.po_number and q.state='reserved'))) then
   return jsonb_build_object('ok',false,'error','prior_intent_unresolved'); end if;
 update app_private.po_ledger_v2 set state='publishing',publication_claim=token where request_id=p_request;
 return jsonb_build_object('ok',true,'state','publishing','claim',token,'number',l.po_number,
   'sheet_id',l.sheet_id,'row_index',l.row_index,'year',l.tracker_year,'prior_row',l.prior_row,'expected_row',l.expected_row);
end $$;
create function public.cos_po_tracker_unknown_v2(p_request uuid,p_claim uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform 1 from app_private.po_allocator_control_v2 where one for update;
 update app_private.po_ledger_v2 set state='tracker_unknown' where request_id=p_request and publication_claim=p_claim and state='publishing';
 return found;
end $$;

-- Adapter must obtain actual fresh readback from the exact protected workbook/row before calling.
-- No browser receives this RPC. Match entire expected row and durable receipt, not a success flag alone.
-- Unknown outcomes can only be resolved by exact original readback, not retrying a write.
create function public.cos_po_confirm_tracker_v2(p_request uuid,p_claim uuid,p_year integer,p_sheet integer,p_row integer,
 p_readback jsonb,p_receipt text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare l app_private.po_ledger_v2%rowtype; s app_private.po_staff_v2%rowtype;
begin
 perform 1 from app_private.po_allocator_control_v2 where one for update;
 select * into l from app_private.po_ledger_v2 where request_id=p_request for update;
 if not found or l.publication_claim is distinct from p_claim or l.tracker_year is distinct from p_year
   or l.sheet_id is distinct from p_sheet or l.row_index is distinct from p_row or l.expected_row is distinct from p_readback
   or p_receipt is null or length(p_receipt)<3 then return jsonb_build_object('ok',false,'error','readback_mismatch'); end if;
 if l.state='issued' then
   if l.publication_receipt is distinct from p_receipt then return jsonb_build_object('ok',false,'error','receipt_mismatch'); end if;
   return jsonb_build_object('ok',true,'state','issued','po_number',l.po_number,'idempotent',true);
 end if;
 if l.state not in ('publishing','tracker_unknown') then return jsonb_build_object('ok',false,'error','not_claimed'); end if;
 update app_private.po_ledger_v2 set state='issued',issued_at=now(),publication_receipt=p_receipt where request_id=p_request;
 update public.cos_po_requests set status='approved',po_number=l.po_number,decided_by=l.actor_id,
   decided_at=now(),decision_note=case when l.mode='auto' then 'Automated routine materials under approved COS limits' else 'COS manual allocator' end
   where id=p_request and status='asked';
 if not found then raise exception 'request state changed; tracker receipt requires review'; end if;
 select * into s from app_private.po_staff_v2 where staff_id=l.staff_id and enabled and not is_test;
 if found and s.sms_recipient_id is not null and exists(select 1 from public.profiles p
    where p.user_id=l.staff_id and p.active and p.archived_at is null) then
   insert into app_private.po_sms_outbox_v2(request_id,staff_id,recipient_id,tracker_receipt)
    values(p_request,l.staff_id,s.sms_recipient_id,p_receipt) on conflict(request_id) do nothing;
 end if;
 return jsonb_build_object('ok',true,'state','issued','po_number',l.po_number);
end $$;

revoke all on function app_private.po_request_guard_v2() from public,anon,authenticated;
revoke all on function public.cos_po_reserve_v2(uuid,text,uuid),public.cos_po_claim_tracker_v2(uuid),
 public.cos_po_tracker_unknown_v2(uuid,uuid),public.cos_po_confirm_tracker_v2(uuid,uuid,integer,integer,integer,jsonb,text)
 from public,anon,authenticated;
grant execute on function public.cos_po_reserve_v2(uuid,text,uuid),public.cos_po_claim_tracker_v2(uuid),
 public.cos_po_tracker_unknown_v2(uuid,uuid),public.cos_po_confirm_tracker_v2(uuid,uuid,integer,integer,integer,jsonb,text)
 to service_role;
-- No grants to end users, no network, no cron, no seed or cutover, no production-number mutation.
