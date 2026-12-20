-- 2026-12-19, Tech Check (goqrnolcvqnirjmzaeyk). James 6:17 PM CT: "When cameras go down, there needs to be a way for me
-- to click it and send the email to the customer we have on file, with the standard email we send when it goes down."
-- Log of the unit card's "Email the customer" sends (edge function cos-customer-down-mail). One row per request id, so a
-- retry never sends twice. Service role only; no camera_inventory_audit row, no cron job.
create table if not exists app_private.customer_down_mails (
  id uuid primary key,
  product text not null check (product ~ '^[1-9][0-9]{0,14}$'),
  unit text not null,
  mail jsonb not null,
  actor uuid not null,
  state text not null default 'sending' check (state in ('sending','sent','failed','review')),
  gmail text,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists customer_down_mails_product on app_private.customer_down_mails (product, created_at desc);
alter table app_private.customer_down_mails enable row level security;

create or replace function public.cos_customer_down_claim_v1(p_id uuid, p_product text, p_unit text, p_mail jsonb, p_actor uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare r app_private.customer_down_mails;
begin
  insert into app_private.customer_down_mails(id, product, unit, mail, actor) values (p_id, p_product, left(p_unit, 120), p_mail, p_actor)
  on conflict (id) do nothing;
  if found then return jsonb_build_object('state', 'new'); end if;
  select * into r from app_private.customer_down_mails where id = p_id;
  return jsonb_build_object('state', r.state, 'sent_at', r.sent_at, 'error', r.error);
end $$;

create or replace function public.cos_customer_down_finish_v1(p_id uuid, p_state text, p_gmail text, p_error text)
returns void language sql security definer set search_path to '' as $$
  update app_private.customer_down_mails set state = p_state, gmail = p_gmail, error = left(p_error, 300),
    sent_at = case when p_state = 'sent' then now() else sent_at end
  where id = p_id and state = 'sending' and p_state in ('sent','failed','review');
$$;

create or replace function public.cos_customer_down_recent_v1(p_product text)
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('state', m.state, 'sent_at', m.sent_at, 'at', m.created_at,
    'to', m.mail->'to', 'by', coalesce(nullif(p.full_name, ''), p.username, 'COS')) order by m.created_at desc), '[]'::jsonb)
  from (select * from app_private.customer_down_mails where product = p_product order by created_at desc limit 10) m
  left join public.profiles p on p.user_id = m.actor;
$$;

revoke all on function public.cos_customer_down_claim_v1(uuid, text, text, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.cos_customer_down_finish_v1(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.cos_customer_down_recent_v1(text) from public, anon, authenticated;
grant execute on function public.cos_customer_down_claim_v1(uuid, text, text, jsonb, uuid) to service_role;
grant execute on function public.cos_customer_down_finish_v1(uuid, text, text, text) to service_role;
grant execute on function public.cos_customer_down_recent_v1(text) to service_role;

-- Rollback:
-- drop function if exists public.cos_customer_down_recent_v1(text);
-- drop function if exists public.cos_customer_down_finish_v1(uuid, text, text, text);
-- drop function if exists public.cos_customer_down_claim_v1(uuid, text, text, jsonb, uuid);
-- drop table if exists app_private.customer_down_mails;
