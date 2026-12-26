-- Staff-only Dialpad reminders. No real recipient number in source.
-- Applies separately from customer texting; no existing objects, cron, or monitoring changes.
-- The owner-provided roster is populated privately after verification. A missing roster fails closed.
create table if not exists app_private.staff_text_recipients (
  staff_key text primary key check (staff_key ~ '^[a-z][a-z0-9_-]{1,39}$'),
  name text not null check (length(btrim(name)) between 1 and 80),
  phone text not null unique check (phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  active boolean not null default false,
  verified_at timestamptz not null default now()
);
create table if not exists app_private.staff_text_sends (
  request_id uuid primary key,
  staff_key text not null references app_private.staff_text_recipients(staff_key),
  staff_name text not null,
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  kind text not null check (kind in ('service','swap','equipment','po','receipt')),
  reference text not null check (reference ~ '^[A-Z0-9#._-]{1,32}$'),
  central_day date not null,
  state text not null default 'sending' check (state in ('sending','sent','failed','unknown')),
  actor uuid not null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (staff_key, kind, reference, central_day)
);
alter table app_private.staff_text_recipients enable row level security;
alter table app_private.staff_text_sends enable row level security;
revoke all on app_private.staff_text_recipients, app_private.staff_text_sends from public, anon, authenticated;
-- Only service role calls these. Actor is additionally checked against the current live owner profile.
create or replace function public.cos_staff_text_owner_v1(p_actor uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles p where p.user_id=p_actor and p.role='owner' and p.active is true and p.archived_at is null)
$$;
create or replace function public.cos_staff_text_setup_v1(p_actor uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when not public.cos_staff_text_owner_v1(p_actor) then null else jsonb_build_object(
    'recipients', coalesce((select jsonb_agg(jsonb_build_object('key',staff_key,'name',name,'last4',right(phone,4)) order by name)
      from app_private.staff_text_recipients where active), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(to_jsonb(s) order by s.at desc) from
      (select request_id as id, staff_name as name,last4,kind,reference,state,created_at as at from app_private.staff_text_sends
       order by created_at desc limit 30) s), '[]'::jsonb)) end
$$;
-- Full phone never leaves the server-side worker. The UI setup only contains last four digits.
create or replace function public.cos_staff_text_target_v1(p_actor uuid,p_staff text)
returns text language sql stable security definer set search_path = '' as $$
  select r.phone from app_private.staff_text_recipients r
  where public.cos_staff_text_owner_v1(p_actor) and r.staff_key=p_staff and r.active
$$;
create or replace function public.cos_staff_text_claim_v1(p_actor uuid,p_request uuid,p_staff text,p_kind text,p_reference text,p_phone text,p_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare r app_private.staff_text_recipients%rowtype;
  d date := (now() at time zone 'America/Chicago')::date;
  h integer := extract(hour from now() at time zone 'America/Chicago')::int;
begin
  if not public.cos_staff_text_owner_v1(p_actor) then return 'forbidden'; end if;
  if p_request is null or coalesce(p_kind,'') not in ('service','swap','equipment','po','receipt')
     or coalesce(p_reference,'') !~ '^[A-Z0-9#._-]{1,32}$'
     or coalesce(p_hash,'') !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  if h < 8 or h >= 21 then return 'quiet'; end if;
  perform pg_advisory_xact_lock(hashtextextended('cos-staff-text:day', 31));
  select * into r from app_private.staff_text_recipients where staff_key=p_staff and active and phone=p_phone for share;
  if not found then return 'unverified_recipient'; end if;
  if exists(select 1 from app_private.text_optouts where phone_hash=p_hash) then return 'off'; end if;
  if exists(select 1 from app_private.staff_text_sends where request_id=p_request or
     (staff_key=p_staff and kind=p_kind and reference=p_reference and central_day=d)) then return 'already'; end if;
  if (select count(*) from app_private.staff_text_sends where central_day=d) >= 32 or
     (select count(*) from app_private.staff_text_sends where central_day=d and staff_key=p_staff) >= 8 then return 'cap'; end if;
  insert into app_private.staff_text_sends(request_id,staff_key,staff_name,last4,kind,reference,central_day,actor)
    values(p_request,r.staff_key,r.name,right(r.phone,4),p_kind,p_reference,d,p_actor);
  return 'new';
end $$;
create or replace function public.cos_staff_text_finish_v1(p_actor uuid,p_request uuid,p_state text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.cos_staff_text_owner_v1(p_actor) or coalesce(p_state,'') not in ('sent','failed','unknown') then return false; end if;
  update app_private.staff_text_sends set state=p_state,finished_at=now()
  where request_id=p_request and actor=p_actor and state='sending';
  return found;
end $$;
do $$
declare f text;
begin
  foreach f in array array['public.cos_staff_text_owner_v1(uuid)','public.cos_staff_text_setup_v1(uuid)','public.cos_staff_text_target_v1(uuid,text)','public.cos_staff_text_claim_v1(uuid,uuid,text,text,text,text,text)','public.cos_staff_text_finish_v1(uuid,uuid,text)'] loop
    execute 'revoke all on function '||f||' from public, anon, authenticated';
    execute 'grant execute on function '||f||' to service_role';
  end loop;
end $$;
