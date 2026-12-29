-- Customer approval for a 110 V service call, recorded against the exact mHelp work order
-- (James Martin, 28 Dec 2026 7:51 PM CT: "The customer approval button should record the contact, date, and supporting
-- email or call note against the exact work order. That will let me manage dispatch without guessing").
-- Company rule (Vision, 7:09 PM CT): a 110 V unit is serviced only with the customer's authorization; solar units are not.
-- Tech Check project goqrnolcvqnirjmzaeyk. Additive only: one new table, three service_role functions. No cron, no audit
-- action, no existing object changes. Written by Tech Check function cos-down-alerts (Owner and IT, checked sign-in).
-- James, 8:15 PM CT: "The approval record must be tied to the exact work order and current outage, not a prior customer
-- approval." So each approval keeps the outage it was given for (outage_since = when the unit last answered before going
-- down) and its date may not be before that outage began. The board counts it only for that same outage.
-- NOT APPLIED until James's go. Migration name: cos_customer_approvals_v1.

create table if not exists app_private.customer_approvals (
  id              bigint generated always as identity primary key,
  work_order      text not null check (work_order ~ '^[0-9]{3,10}$'),
  unit            text check (unit is null or length(unit) between 1 and 80),
  contact_name    text not null check (length(btrim(contact_name)) between 2 and 120),
  approved_on     date not null,
  outage_since    timestamptz,
  how             text not null check (how in ('email', 'call', 'text', 'in_person')),
  note            text not null check (length(btrim(note)) between 5 and 1000),
  recorded_by     uuid not null,
  recorded_name   text,
  recorded_at     timestamptz not null default now(),
  withdrawn_at    timestamptz,
  withdrawn_by    uuid,
  withdrawn_name  text,
  withdraw_reason text check (withdraw_reason is null or length(btrim(withdraw_reason)) between 3 and 300)
);
alter table app_private.customer_approvals enable row level security;
create index if not exists customer_approvals_wo on app_private.customer_approvals (work_order) where withdrawn_at is null;
revoke all on app_private.customer_approvals from public, anon, authenticated;

-- Record one approval. The date cannot be in the future or more than 30 days back (Central time).
create or replace function public.cos_customer_approval_save_v1(
  p_work_order text, p_unit text, p_contact text, p_on date, p_how text, p_note text, p_actor uuid, p_actor_name text,
  p_outage_since timestamptz default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r app_private.customer_approvals; today date := (now() at time zone 'America/Chicago')::date;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  if p_on is null or p_on > today or p_on < today - 30 then raise exception 'The approval date must be today or in the last 30 days.' using errcode = '22023'; end if;
  if p_outage_since is not null and (p_outage_since > now() + interval '5 minutes') then
    raise exception 'The outage start is in the future.' using errcode = '22023'; end if;
  if p_outage_since is not null and p_on < (p_outage_since at time zone 'America/Chicago')::date then
    raise exception 'The approval date is before this outage started. Get the customer''s approval for this outage.' using errcode = '22023'; end if;
  insert into app_private.customer_approvals (work_order, unit, contact_name, approved_on, outage_since, how, note, recorded_by, recorded_name)
  values (btrim(p_work_order), nullif(btrim(coalesce(p_unit, '')), ''), btrim(p_contact), p_on, p_outage_since, p_how, btrim(p_note), p_actor,
          left(nullif(btrim(coalesce(p_actor_name, '')), ''), 120))
  returning * into r;
  return jsonb_build_object('id', r.id, 'workOrder', r.work_order, 'unit', r.unit, 'contact', r.contact_name, 'on', r.approved_on,
    'since', r.outage_since, 'how', r.how, 'note', r.note, 'by', r.recorded_name, 'at', r.recorded_at);
end $$;

-- Approvals still standing that were recorded in the last p_days days (1 to 90).
create or replace function public.cos_customer_approvals_v1(p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'workOrder', a.work_order, 'unit', a.unit, 'contact', a.contact_name,
      'on', a.approved_on, 'since', a.outage_since, 'how', a.how, 'note', a.note, 'by', a.recorded_name, 'at', a.recorded_at) order by a.recorded_at desc)
    from app_private.customer_approvals a
    where a.withdrawn_at is null and a.recorded_at > now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 90))), '[]'::jsonb);
end $$;

-- Take one back (recorded by mistake, or the customer changed their mind). Kept, never deleted.
create or replace function public.cos_customer_approval_withdraw_v1(p_id bigint, p_actor uuid, p_actor_name text, p_reason text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  update app_private.customer_approvals set withdrawn_at = now(), withdrawn_by = p_actor,
    withdrawn_name = left(nullif(btrim(coalesce(p_actor_name, '')), ''), 120), withdraw_reason = btrim(p_reason)
  where id = p_id and withdrawn_at is null;
  return found;
end $$;

revoke all on function public.cos_customer_approval_save_v1(text, text, text, date, text, text, uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.cos_customer_approvals_v1(integer) from public, anon, authenticated;
revoke all on function public.cos_customer_approval_withdraw_v1(bigint, uuid, text, text) from public, anon, authenticated;
grant execute on function public.cos_customer_approval_save_v1(text, text, text, date, text, text, uuid, text, timestamptz) to service_role;
grant execute on function public.cos_customer_approvals_v1(integer) to service_role;
grant execute on function public.cos_customer_approval_withdraw_v1(bigint, uuid, text, text) to service_role;

-- Rollback (copy the rows out first if any were recorded):
-- drop function if exists public.cos_customer_approval_withdraw_v1(bigint, uuid, text, text);
-- drop function if exists public.cos_customer_approvals_v1(integer);
-- drop function if exists public.cos_customer_approval_save_v1(text, text, text, date, text, text, uuid, text, timestamptz);
-- drop table if exists app_private.customer_approvals;
