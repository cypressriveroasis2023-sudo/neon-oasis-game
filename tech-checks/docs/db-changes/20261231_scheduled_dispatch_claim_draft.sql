-- DRAFT / NOT APPLIED. Tech Check only; requires released cos-tech-text Owner SQL.
-- The private, verified mHelp dispatch source and exact team/Owner-approved staff binding do not yet exist.
-- This is an executable isolated claim/receipt prototype, NOT an activation migration. No scheduler, source
-- publisher, credentials, membership change or SMS transport is installed. The release_ready latch starts
-- false and has no RPC to change it. A future separately reviewed native adapter must verify the source,
-- canonical manifest, signed-in Owner review, cron authentication and office-line transport/receipts.
-- No raw message or phone is stored here. Claims count in the existing tech_texts budget and audit.

create table app_private.cos_dispatch_config_v1(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 release_ready boolean not null default false,
 revision text not null default 'unconfigured' check(revision ~ '^[A-Za-z0-9_.:-]{1,120}$'),
 sender_id uuid, sender_name text,
 time_ct time not null default '07:00' check(extract(second from time_ct)=0),
 current_plan_id uuid,
 approved_by uuid, approved_at timestamptz,
 check(not enabled or (release_ready and sender_id is not null and sender_name is not null and current_plan_id is not null and approved_by=sender_id and approved_at is not null))
);
insert into app_private.cos_dispatch_config_v1(singleton) values(true);

-- A separately verified binding is a trusted private input, not an arbitrary SMS recipient list.
-- No client or claim-worker DML on this registry. A shop-only IT binding has no mHelp team ID.
create table app_private.cos_dispatch_staff_v1(
 recipient_id uuid primary key,
 config_revision text not null,
 kind text not null check(kind in ('service','shop')),
 team_id text not null default '',
 verified_at timestamptz not null,
 check((kind='service' and team_id ~ '^[1-9][0-9]{0,14}$') or (kind='shop' and team_id=''))
);
create unique index cos_dispatch_staff_team_v1 on app_private.cos_dispatch_staff_v1(team_id) where team_id<>'';

-- Trusted source ingestion remains intentionally absent. Stage only hashes/IDs made from the complete
-- private appointment source in the future, and atomically mark the latest read current. Invalidation
-- of a source revision must clear is_current immediately (never let an old route remain sendable).
create table app_private.cos_dispatch_plans_v1(
 id uuid primary key default gen_random_uuid(),
 dispatch_day date not null,
 version text not null check(version ~ '^[A-Za-z0-9_.:-]{1,120}$'),
 config_revision text not null,
 source_revision text not null check(source_revision ~ '^[A-Za-z0-9_.:-]{1,120}$'),
 source_read_at timestamptz not null,
 source_complete boolean not null default false,
 source_verified boolean not null default false,
 holiday text not null check(holiday in ('working','closed','unknown')),
 manifest_hash text not null check(manifest_hash ~ '^[a-f0-9]{64}$'),
 is_current boolean not null default false,
 approved_by uuid, approved_at timestamptz, reviewed_read_at timestamptz,
 unique(dispatch_day,version),
 check((approved_by is null)=(approved_at is null) and (approved_at is null)=(reviewed_read_at is null)),
 check(reviewed_read_at is null or reviewed_read_at<=approved_at)
);
create unique index cos_dispatch_current_day_v1 on app_private.cos_dispatch_plans_v1(dispatch_day) where is_current;
alter table app_private.cos_dispatch_config_v1 add foreign key(current_plan_id) references app_private.cos_dispatch_plans_v1(id);

create table app_private.cos_dispatch_people_v1(
 plan_id uuid not null references app_private.cos_dispatch_plans_v1(id),
 recipient_id uuid not null,
 kind text not null check(kind in ('service','shop')),
 team_id text not null default '',
 availability text not null check(availability in ('working','off','unknown')),
 primary key(plan_id,recipient_id),
 check((kind='service' and team_id ~ '^[1-9][0-9]{0,14}$') or (kind='shop' and team_id=''))
);
create table app_private.cos_dispatch_appointments_v1(
 plan_id uuid not null,
 appointment_id text not null check(appointment_id ~ '^[1-9][0-9]{0,14}$'),
 job_id text not null check(job_id ~ '^[1-9][0-9]{0,14}$'),
 recipient_id uuid not null,
 starts_at timestamptz not null,
 primary key(plan_id,appointment_id),
 unique(plan_id,recipient_id,job_id),
 foreign key(plan_id,recipient_id) references app_private.cos_dispatch_people_v1(plan_id,recipient_id)
);
-- Ordinal 0 = route summary or separate shop plan; ordinal >=1 = actual verified appointment card.
-- Store the exact final COS-prefixed, signed SMS SHA-256 from runner. Never message words.
create table app_private.cos_dispatch_messages_v1(
 plan_id uuid not null,
 recipient_id uuid not null,
 ordinal integer not null check(ordinal between 0 and 9),
 kind text not null check(kind in ('summary','job','shop_plan')),
 job_id text not null default '',
 appointment_id text not null default '',
 version text not null check(version ~ '^[A-Za-z0-9_.:-]{1,120}$'),
 body_hash text not null check(body_hash ~ '^[a-f0-9]{64}$'),
 chars integer not null check(chars between 1 and 1500),
 segments integer not null check(segments between 1 and 10),
 primary key(plan_id,recipient_id,ordinal),
 unique(plan_id,recipient_id,kind,job_id,appointment_id),
 foreign key(plan_id,recipient_id) references app_private.cos_dispatch_people_v1(plan_id,recipient_id),
 check((kind='job' and ordinal>0 and job_id ~ '^[1-9][0-9]{0,14}$' and appointment_id ~ '^[1-9][0-9]{0,14}$') or
       (kind in ('summary','shop_plan') and ordinal=0 and job_id='' and appointment_id=''))
);

-- Attempts and receipts are append-only separate rows. Receipt missing = pending, never retry.
create table app_private.cos_dispatch_attempts_v1(
 id uuid primary key default gen_random_uuid(),
 tech_text_id uuid not null unique references app_private.tech_texts(id),
 plan_id uuid not null references app_private.cos_dispatch_plans_v1(id),
 dispatch_day date not null,
 sender_id uuid not null,
 recipient_id uuid not null,
 kind text not null, job_id text not null, appointment_id text not null,
 message_version text not null, body_hash text not null,
 manifest_hash text not null, config_revision text not null, source_revision text not null,
 idempotency_key text not null unique,
 claimed_at timestamptz not null,
 unique(dispatch_day,recipient_id,kind,job_id,appointment_id,body_hash)
);
create index cos_dispatch_attempt_daily_v1 on app_private.cos_dispatch_attempts_v1(dispatch_day,recipient_id);
create table app_private.cos_dispatch_receipts_v1(
 attempt_id uuid primary key references app_private.cos_dispatch_attempts_v1(id),
 outcome text not null check(outcome in ('accepted','rejected','unknown')),
 provider_receipt_id text unique,
 provider_code integer,
 recorded_at timestamptz not null default now(),
 check((outcome='accepted' and provider_receipt_id is not null and provider_receipt_id ~ '^[A-Za-z0-9_.:-]{1,120}$' and provider_code is null) or
       (outcome='rejected' and provider_receipt_id is null and provider_code is not null and provider_code between 400 and 499 and provider_code not in (408,409,425,429)) or
       (outcome='unknown' and provider_receipt_id is null and provider_code is null))
);
create function app_private.cos_dispatch_append_only_v1() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Dispatch attempt/receipt ledger is append-only.' using errcode='42501'; end $$;
create trigger cos_dispatch_attempt_immutable_v1 before update or delete on app_private.cos_dispatch_attempts_v1 for each row execute function app_private.cos_dispatch_append_only_v1();
create trigger cos_dispatch_receipt_immutable_v1 before update or delete on app_private.cos_dispatch_receipts_v1 for each row execute function app_private.cos_dispatch_append_only_v1();

-- Private preflight: full working recipient plan, exact team binding, complete appointment card set.
-- This is not a substitute for the private mHelp source/manifest verification, which is unimplemented.
create function app_private.cos_dispatch_plan_ok_v1(p_plan uuid,p_revision text,p_now timestamptz,p_review boolean) returns boolean
language sql stable set search_path='' as $$
 select exists(select 1 from app_private.cos_dispatch_plans_v1 p where p.id=p_plan and p.config_revision=p_revision
   and p.is_current and p.source_complete and p.source_verified and p.holiday='working'
   and p.source_read_at between p_now-interval '15 minutes' and p_now
   and ((p_review and p.dispatch_day between (p_now at time zone 'America/Chicago')::date and (p_now at time zone 'America/Chicago')::date+7)
     or (not p_review and p.dispatch_day=(p_now at time zone 'America/Chicago')::date
       and (p.source_read_at at time zone 'America/Chicago') >= p.dispatch_day+(select time_ct from app_private.cos_dispatch_config_v1 where singleton))))
 and (select count(*) from app_private.cos_dispatch_staff_v1 where config_revision=p_revision) between 1 and 3
 and not exists(select 1 from app_private.cos_dispatch_staff_v1 b where b.config_revision=p_revision
   and not exists(select 1 from app_private.cos_dispatch_people_v1 r where r.plan_id=p_plan and r.recipient_id=b.recipient_id and r.kind=b.kind and r.team_id=b.team_id))
 and not exists(select 1 from app_private.cos_dispatch_people_v1 r where r.plan_id=p_plan and not exists(
   select 1 from app_private.cos_dispatch_staff_v1 b where b.recipient_id=r.recipient_id and b.config_revision=p_revision and b.kind=r.kind and b.team_id=r.team_id and b.verified_at<=p_now))
 and not exists(select 1 from app_private.cos_dispatch_messages_v1 m join app_private.cos_dispatch_people_v1 r using(plan_id,recipient_id)
   where m.plan_id=p_plan and (r.availability<>'working' or (r.kind='shop' and m.kind<>'shop_plan') or (r.kind='service' and m.kind='shop_plan') or
     (m.kind='job' and not exists(select 1 from app_private.cos_dispatch_appointments_v1 a where a.plan_id=m.plan_id and a.recipient_id=m.recipient_id and a.appointment_id=m.appointment_id and a.job_id=m.job_id))))
 and not exists(select 1 from app_private.cos_dispatch_appointments_v1 a join app_private.cos_dispatch_people_v1 r using(plan_id,recipient_id)
   join app_private.cos_dispatch_plans_v1 p on p.id=a.plan_id where a.plan_id=p_plan and (r.kind<>'service' or r.availability<>'working' or (a.starts_at at time zone 'America/Chicago')::date<>p.dispatch_day or
     not exists(select 1 from app_private.cos_dispatch_messages_v1 m where m.plan_id=a.plan_id and m.recipient_id=a.recipient_id and m.kind='job' and m.appointment_id=a.appointment_id and m.job_id=a.job_id)))
 and not exists(select 1 from app_private.cos_dispatch_people_v1 r where r.plan_id=p_plan and r.availability='working' and
   ((r.kind='shop' and not exists(select 1 from app_private.cos_dispatch_messages_v1 m where m.plan_id=r.plan_id and m.recipient_id=r.recipient_id and m.kind='shop_plan')) or
    (r.kind='service' and exists(select 1 from app_private.cos_dispatch_appointments_v1 a where a.plan_id=r.plan_id and a.recipient_id=r.recipient_id)
       and not exists(select 1 from app_private.cos_dispatch_messages_v1 m where m.plan_id=r.plan_id and m.recipient_id=r.recipient_id and m.kind='summary'))))
$$;

-- Exact Owner review of an already staged candidate; no source data, staff binding or phone writes.
-- No impersonation: public function uses real authenticated caller auth.uid(). Private timed helper
-- has no caller grants (local fixture tests inject time as database owner only).
create function app_private.cos_dispatch_review_at_v1(p_actor uuid,p_config_revision text,p_plan uuid,p_manifest_hash text,p_enabled boolean,p_now timestamptz) returns jsonb
language plpgsql set search_path='' as $$
declare c app_private.cos_dispatch_config_v1; p app_private.cos_dispatch_plans_v1;
begin
 select * into c from app_private.cos_dispatch_config_v1 where singleton for update;
 if p_actor is null or not app_private.cos_tech_text_active_owner_v1(p_actor) or c.sender_id is distinct from p_actor then raise exception 'Only the configured active Owner may review dispatch.' using errcode='42501'; end if;
 if c.revision is distinct from p_config_revision then return jsonb_build_object('ok',false,'why','config_changed'); end if;
 if p_enabled is false then update app_private.cos_dispatch_config_v1 set enabled=false where singleton; return jsonb_build_object('ok',true,'enabled',false); end if;
 if p_enabled is not true or not c.release_ready then return jsonb_build_object('ok',false,'why','release_not_ready'); end if;
 select * into p from app_private.cos_dispatch_plans_v1 where id=p_plan for share;
 if p.id is null or p.manifest_hash is distinct from p_manifest_hash or not app_private.cos_dispatch_plan_ok_v1(p_plan,c.revision,p_now,true) then return jsonb_build_object('ok',false,'why','source_or_manifest_unverified'); end if;
 if p.approved_by is not null and (p.approved_by<>p_actor or p.approved_at>p_now) then return jsonb_build_object('ok',false,'why','approval_changed'); end if;
 update app_private.cos_dispatch_plans_v1 set approved_by=p_actor,approved_at=p_now,reviewed_read_at=p.source_read_at where id=p_plan;
 update app_private.cos_dispatch_config_v1 set enabled=true,current_plan_id=p_plan,approved_by=p_actor,approved_at=p_now where singleton;
 return jsonb_build_object('ok',true,'enabled',true,'planVersion',p.version,'manifestHash',p.manifest_hash);
end $$;
create function public.cos_scheduled_dispatch_review_v1(p_config_revision text,p_plan uuid,p_manifest_hash text,p_enabled boolean) returns jsonb
language sql security definer set search_path='' as $$
 select app_private.cos_dispatch_review_at_v1(auth.uid(),p_config_revision,p_plan,p_manifest_hash,p_enabled,now())
$$;

-- Private timed helper: service caller cannot supply arbitrary clock. Uses SAME advisory lock and
-- audit table as current manual sender. No call to a human-session-only RPC or synthetic JWT.
-- Future adapter must keep the claim+transport path server-only, and hash the exact body again;
-- source ingestion and cron secret authentication are independent, still-unimplemented gates.
create function app_private.cos_dispatch_claim_at_v1(p_key text,p_day date,p_recipient uuid,p_kind text,p_job text,p_appointment text,p_message_version text,p_body_hash text,p_plan_version text,p_manifest_hash text,p_config_revision text,p_source_revision text,p_sender uuid,p_chars integer,p_segments integer,p_now timestamptz) returns jsonb
language plpgsql set search_path='' as $$
declare c app_private.cos_dispatch_config_v1; p app_private.cos_dispatch_plans_v1; m app_private.cos_dispatch_messages_v1; person app_private.cos_dispatch_people_v1; prior record; who record; sender_name text; expected_key text; aid uuid; tid uuid; at_ct timestamp;
 j text:=coalesce(p_job,''); a text:=coalesce(p_appointment,'');
begin
 if p_now is null or p_day is null or p_recipient is null or p_sender is null or p_chars is null or p_chars not between 1 and 1500 or p_segments is null or p_segments not between 1 and 10 or p_kind is null or p_kind not in ('summary','job','shop_plan') or p_body_hash is null or p_body_hash !~ '^[a-f0-9]{64}$' then return jsonb_build_object('status','blocked','why','invalid_claim'); end if;
 expected_key:=p_day::text||'|'||p_recipient::text||'|'||p_kind||'|'||j||'|'||a||'|'||p_body_hash;
 if p_key is distinct from expected_key then return jsonb_build_object('status','blocked','why','key_mismatch'); end if;
 select * into c from app_private.cos_dispatch_config_v1 where singleton for share;
 if not c.enabled or not c.release_ready or c.revision is distinct from p_config_revision or c.sender_id is distinct from p_sender or c.approved_by is distinct from p_sender or not app_private.cos_tech_text_active_owner_v1(p_sender) then return jsonb_build_object('status','blocked','why','disabled_or_sender_unverified'); end if;
 at_ct:=p_now at time zone 'America/Chicago';
 if at_ct::date<>p_day or extract(isodow from at_ct)>5 or at_ct < p_day+c.time_ct or at_ct >= p_day+c.time_ct+interval '15 minutes' then return jsonb_build_object('status','blocked','why','outside_weekday_slot'); end if;
 select * into p from app_private.cos_dispatch_plans_v1 where dispatch_day=p_day and is_current for share;
 if p.id is null or p.version is distinct from p_plan_version or p.manifest_hash is distinct from p_manifest_hash or p.source_revision is distinct from p_source_revision or p.dispatch_day<>p_day or p.approved_by is distinct from p_sender or p.approved_at is null or p.reviewed_read_at is null or p.reviewed_read_at>p.approved_at or p.reviewed_read_at>p.source_read_at or p.approved_at-p.reviewed_read_at>interval '15 minutes' or p.approved_at<p_now-interval '8 days' or p.approved_at>p_now or not app_private.cos_dispatch_plan_ok_v1(p.id,c.revision,p_now,false) then return jsonb_build_object('status','blocked','why','source_or_approval_changed'); end if;
 select * into m from app_private.cos_dispatch_messages_v1 where plan_id=p.id and recipient_id=p_recipient and kind=p_kind and job_id=j and appointment_id=a for share;
 if m.plan_id is null or m.version is distinct from p_message_version or m.body_hash is distinct from p_body_hash or m.chars is distinct from p_chars or m.segments is distinct from p_segments then return jsonb_build_object('status','blocked','why','message_not_approved'); end if;
 select * into person from app_private.cos_dispatch_people_v1 where plan_id=p.id and recipient_id=p_recipient for share;
 if person.plan_id is null or person.availability<>'working' or p_recipient=p_sender then return jsonb_build_object('status','blocked','why','recipient_unavailable'); end if;
 -- Existing owner profile name is exact manifest metadata; never accept a caller-provided signature.
 select coalesce(nullif(btrim(x.full_name),''),x.username) into sender_name from public.profiles x where x.user_id=p_sender;
 if sender_name is distinct from c.sender_name then return jsonb_build_object('status','blocked','why','sender_changed'); end if;
 select x.user_id,coalesce(nullif(btrim(x.full_name),''),x.username) as name,t.phone into who
   from public.profiles x join auth.users u on u.id=x.user_id join app_private.techcheck_tech_phones t on t.user_id=x.user_id
   join app_private.cos_dispatch_staff_v1 b on b.recipient_id=x.user_id and b.config_revision=c.revision and b.kind=person.kind and b.team_id=person.team_id and b.verified_at<=p_now
   where x.user_id=p_recipient and x.active and x.archived_at is null and coalesce(nullif(x.full_name,''),x.username) !~* '^test'
   and ((person.kind='service' and x.role::text='service') or (person.kind='shop' and x.role::text='it'))
   and u.email_confirmed_at is not null and u.deleted_at is null and coalesce(u.is_anonymous,false)=false and (u.banned_until is null or u.banned_until<=p_now)
   and t.phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'
   and not exists(select 1 from app_private.techcheck_tech_phones d where d.user_id<>x.user_id and d.phone=t.phone)
   for share of x,u,t,b;
 if who.user_id is null then return jsonb_build_object('status','blocked','why','recipient_not_eligible'); end if;
 perform pg_advisory_xact_lock(hashtextextended('cos-tech-text-sender:'||p_sender::text,0));
 perform pg_advisory_xact_lock(hashtextextended('cos-dispatch-recipient-day:'||p_recipient::text||':'||p_day::text,0));
 select x.id,coalesce(r.outcome,'pending') as outcome into prior from app_private.cos_dispatch_attempts_v1 x left join app_private.cos_dispatch_receipts_v1 r on r.attempt_id=x.id
   where x.idempotency_key=expected_key;
 if prior.id is not null then return jsonb_build_object('status','duplicate','previous',prior.outcome); end if;
 -- A newly approved changed version is not a retry for a prior uncertain send. Reconcile it first.
 if exists(select 1 from app_private.cos_dispatch_attempts_v1 x left join app_private.cos_dispatch_receipts_v1 r on r.attempt_id=x.id
   where x.dispatch_day=p_day and x.recipient_id=p_recipient and x.kind=p_kind and x.job_id=j and x.appointment_id=a and coalesce(r.outcome,'pending')<>'accepted') then return jsonb_build_object('status','blocked','why','prior_attempt_unconfirmed'); end if;
 -- Current manifest order must have confirmed prior cards (including its current summary).
 if exists(select 1 from app_private.cos_dispatch_messages_v1 before_m where before_m.plan_id=p.id and before_m.recipient_id=p_recipient and before_m.ordinal<m.ordinal and not exists(
   select 1 from app_private.cos_dispatch_attempts_v1 x join app_private.cos_dispatch_receipts_v1 r on r.attempt_id=x.id and r.outcome='accepted'
   where x.dispatch_day=p_day and x.recipient_id=p_recipient and x.kind=before_m.kind and x.job_id=before_m.job_id and x.appointment_id=before_m.appointment_id and x.body_hash=before_m.body_hash)) then return jsonb_build_object('status','blocked','why','prior_message_unconfirmed'); end if;
 if (select count(*) from app_private.tech_texts where sent_by=p_sender and at>p_now-interval '1 hour')>=40 then return jsonb_build_object('status','blocked','why','shared_hourly_budget'); end if;
 if (select count(*) from app_private.cos_dispatch_attempts_v1 where dispatch_day=p_day and recipient_id=p_recipient)>=10 then return jsonb_build_object('status','blocked','why','daily_recipient_budget'); end if;
 insert into app_private.tech_texts(sent_by,sent_by_name,to_user,to_name,last4,chars,at,owner_recipient) values(p_sender,sender_name,p_recipient,who.name,right(who.phone,4),p_chars,p_now,false) returning id into tid;
 insert into app_private.cos_dispatch_attempts_v1(tech_text_id,plan_id,dispatch_day,sender_id,recipient_id,kind,job_id,appointment_id,message_version,body_hash,manifest_hash,config_revision,source_revision,idempotency_key,claimed_at)
   values(tid,p.id,p_day,p_sender,p_recipient,p_kind,j,a,p_message_version,p_body_hash,p_manifest_hash,p_config_revision,p_source_revision,expected_key,p_now) returning id into aid;
 -- Only this claimed response contains phone, server-side transport only. Duplicate never returns it.
 return jsonb_build_object('status','claimed','claimId',aid,'recipientId',p_recipient,'senderId',p_sender,'senderName',sender_name,'phone',who.phone);
end $$;
create function public.cos_scheduled_dispatch_claim_v1(p_key text,p_day date,p_recipient uuid,p_kind text,p_job text,p_appointment text,p_message_version text,p_body_hash text,p_plan_version text,p_manifest_hash text,p_config_revision text,p_source_revision text,p_sender uuid,p_chars integer,p_segments integer) returns jsonb
language sql security definer set search_path='' as $$
 select app_private.cos_dispatch_claim_at_v1(p_key,p_day,p_recipient,p_kind,p_job,p_appointment,p_message_version,p_body_hash,p_plan_version,p_manifest_hash,p_config_revision,p_source_revision,p_sender,p_chars,p_segments,now())
$$;

create function public.cos_scheduled_dispatch_finish_v1(p_claim uuid,p_outcome text,p_provider_receipt_id text,p_provider_code integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior app_private.cos_dispatch_attempts_v1; got app_private.cos_dispatch_receipts_v1; updated integer;
begin
 select * into prior from app_private.cos_dispatch_attempts_v1 where id=p_claim for share;
 if prior.id is null then return jsonb_build_object('ok',false,'why','claim_missing'); end if;
 perform pg_advisory_xact_lock(hashtextextended('cos-dispatch-receipt:'||p_claim::text,0));
 select * into got from app_private.cos_dispatch_receipts_v1 where attempt_id=p_claim;
 if got.attempt_id is not null then return jsonb_build_object('ok',got.outcome is not distinct from p_outcome and got.provider_receipt_id is not distinct from p_provider_receipt_id and got.provider_code is not distinct from p_provider_code,'outcome',got.outcome); end if;
 if not coalesce((p_outcome='accepted' and p_provider_receipt_id ~ '^[A-Za-z0-9_.:-]{1,120}$' and p_provider_code is null) or
             (p_outcome='rejected' and p_provider_receipt_id is null and p_provider_code between 400 and 499 and p_provider_code not in (408,409,425,429)) or
             (p_outcome='unknown' and p_provider_receipt_id is null and p_provider_code is null),false) then return jsonb_build_object('ok',false,'why','invalid_receipt'); end if;
 update app_private.tech_texts set status=case p_outcome when 'accepted' then 'sent' when 'rejected' then 'refused_'||p_provider_code::text else 'unknown' end where id=prior.tech_text_id and status='sending';
 get diagnostics updated=row_count;
 if updated<>1 then return jsonb_build_object('ok',false,'why','shared_audit_changed'); end if;
 insert into app_private.cos_dispatch_receipts_v1(attempt_id,outcome,provider_receipt_id,provider_code) values(p_claim,p_outcome,p_provider_receipt_id,p_provider_code);
 return jsonb_build_object('ok',true,'outcome',p_outcome);
end $$;

-- Deny raw table access including service_role (RLS plus no policies/grants); service only gets
-- narrow claim/finish, authenticated only gets Owner-checked review. No anon grants or browser claim.
alter table app_private.cos_dispatch_config_v1 enable row level security;
alter table app_private.cos_dispatch_staff_v1 enable row level security;
alter table app_private.cos_dispatch_plans_v1 enable row level security;
alter table app_private.cos_dispatch_people_v1 enable row level security;
alter table app_private.cos_dispatch_appointments_v1 enable row level security;
alter table app_private.cos_dispatch_messages_v1 enable row level security;
alter table app_private.cos_dispatch_attempts_v1 enable row level security;
alter table app_private.cos_dispatch_receipts_v1 enable row level security;
revoke all on app_private.cos_dispatch_config_v1,app_private.cos_dispatch_staff_v1,app_private.cos_dispatch_plans_v1,app_private.cos_dispatch_people_v1,app_private.cos_dispatch_appointments_v1,app_private.cos_dispatch_messages_v1,app_private.cos_dispatch_attempts_v1,app_private.cos_dispatch_receipts_v1 from public,anon,authenticated,service_role;
revoke all on function app_private.cos_dispatch_append_only_v1(),app_private.cos_dispatch_plan_ok_v1(uuid,text,timestamptz,boolean),app_private.cos_dispatch_review_at_v1(uuid,text,uuid,text,boolean,timestamptz),app_private.cos_dispatch_claim_at_v1(text,date,uuid,text,text,text,text,text,text,text,text,text,uuid,integer,integer,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.cos_scheduled_dispatch_review_v1(text,uuid,text,boolean),public.cos_scheduled_dispatch_claim_v1(text,date,uuid,text,text,text,text,text,text,text,text,text,uuid,integer,integer),public.cos_scheduled_dispatch_finish_v1(uuid,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.cos_scheduled_dispatch_review_v1(text,uuid,text,boolean) to authenticated;
grant execute on function public.cos_scheduled_dispatch_claim_v1(text,date,uuid,text,text,text,text,text,text,text,text,text,uuid,integer,integer),public.cos_scheduled_dispatch_finish_v1(uuid,text,text,integer) to service_role;
-- No cron, no source ingest RPC, no release_ready setter, no provider calls. Rollback: disable config,
-- revoke new function execution, preserve attempts/receipts and shared tech_texts audit; never delete history.
