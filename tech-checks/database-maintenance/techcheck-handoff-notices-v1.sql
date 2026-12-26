-- Tech Check: tell the tech when a unit is sent to them (James Martin, 26 Dec 2026: "C" =
-- a notification in the app at once, and a text from the office line if nobody opens it in 15 minutes).
--
-- What starts a notice (a trigger on each table; a failure in here never stops the handoff itself):
--   handoff  app_private.techcheck_transfers           state becomes awaiting_service -> the Service tech it names
--   return   app_private.techcheck_ticketfree_returns_v1 state becomes waiting_it / identity_review -> every active IT tech
--   move     app_private.truck_moves                   state becomes waiting -> the tech receiving it
-- A notice closes as soon as that row leaves the waiting state (signed, checked in, refused or cancelled).
-- "Opened" = the tech opened Tech Check's home on their account while the notice was open
-- (public.techcheck_notice_seen_v1, called by start-here/host.js). Opened or closed = no text.
-- Texts: only 6:00 AM to 8:59 PM Central, only within 12 hours of the notice, one per notice, to the number the tech
-- saved for themselves (More tools > Phone alerts), or the one the Owner saved for them.
-- The sending is done by edge function techcheck-handoff-notify (cron job techcheck-handoff-notify, every minute, and
-- only when public.techcheck_notices_pending_v1() says something is due).
-- Safe to run twice. No existing table, function, cron job or audit action is changed; only new triggers are added.

create table if not exists app_private.techcheck_tech_phones(
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone text not null check (phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  set_by uuid,
  set_at timestamptz not null default now());
alter table app_private.techcheck_tech_phones enable row level security;

create table if not exists app_private.techcheck_notices(
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('handoff', 'return', 'move')),
  ref_id uuid not null,
  recipient uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  pushed_at timestamptz,
  push_sent integer not null default 0,
  seen_at timestamptz,
  texted_at timestamptz,
  text_status text,
  closed_at timestamptz,
  unique (kind, ref_id, recipient));
alter table app_private.techcheck_notices enable row level security;
create index if not exists techcheck_notices_open on app_private.techcheck_notices(created_at) where closed_at is null;

-- "Sniper 001": the family and the number the way the tiles print them.
create or replace function app_private.techcheck_unit_label_v1(p_family text, p_tag text) returns text
language sql immutable set search_path = '' as $$
  select btrim(coalesce(nullif(btrim(p_family), ''), 'Unit') || ' ' ||
    case when btrim(coalesce(p_tag, '')) ~ '^[0-9]{1,2}$' then lpad(btrim(p_tag), 3, '0') else btrim(coalesce(p_tag, '')) end)
$$;

create or replace function app_private.techcheck_notice_open_v1(p_kind text, p_ref uuid, p_recipient uuid, p_title text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_recipient is null then return; end if;
  insert into app_private.techcheck_notices(kind, ref_id, recipient, title, body)
  values (p_kind, p_ref, p_recipient, left(p_title, 120), left(p_body, 400))
  on conflict (kind, ref_id, recipient) do nothing;
  -- the in-app inbox too (the bell), with the kinds the person's own notification settings already know
  begin
    perform public.enqueue_app_notification(p_recipient, case when p_kind = 'return' then 'returned_unit' else 'equipment_ready_service' end,
      left(p_title, 120), left(p_body, 400), null, null, null);
  exception when others then null;
  end;
end $$;

create or replace function app_private.techcheck_notice_close_v1(p_kind text, p_ref uuid) returns void
language sql security definer set search_path = '' as $$
  update app_private.techcheck_notices set closed_at = now() where kind = p_kind and ref_id = p_ref and closed_at is null
$$;

create or replace function app_private.techcheck_notice_transfer_v1() returns trigger
language plpgsql security definer set search_path = '' as $$
declare units text;
begin
  begin
    if new.state = 'awaiting_service' and (tg_op = 'INSERT' or old.state is distinct from new.state) then
      select string_agg(app_private.techcheck_unit_label_v1(u->>'family', u->>'unit_tag'), ', ')
        into units from jsonb_array_elements(case when jsonb_typeof(new.manifest) = 'array' then new.manifest else '[]'::jsonb end) u;
      perform app_private.techcheck_notice_open_v1('handoff', new.id, new.service_actor,
        'IT sent you ' || coalesce(units, 'a unit'),
        coalesce(nullif(split_part(btrim(new.it_name), ' ', 1), ''), 'IT') || ' sent you ' || coalesce(units, 'a unit') ||
        '. Open Tech Check and tap Receive a unit to check it and sign.');
    elsif tg_op = 'UPDATE' and old.state = 'awaiting_service' and new.state is distinct from 'awaiting_service' then
      perform app_private.techcheck_notice_close_v1('handoff', new.id);
    end if;
  exception when others then
    raise warning 'techcheck notice (handoff %) skipped: %', new.id, sqlerrm;
  end;
  return null;
end $$;

create or replace function app_private.techcheck_notice_return_v1() returns trigger
language plpgsql security definer set search_path = '' as $$
declare it record; unit text;
begin
  begin
    if new.state in ('waiting_it', 'identity_review') and (tg_op = 'INSERT' or old.state not in ('waiting_it', 'identity_review')) then
      unit := app_private.techcheck_unit_label_v1(new.family, new.unit_tag);
      for it in select user_id from public.profiles where role::text = 'it' and active and archived_at is null loop
        perform app_private.techcheck_notice_open_v1('return', new.id, it.user_id,
          'Service sent back ' || unit,
          coalesce(nullif(split_part(btrim(new.service_tech_name), ' ', 1), ''), 'Service') || ' sent back ' || unit ||
          '. Open Tech Check and tap Check in a return.');
      end loop;
    elsif tg_op = 'UPDATE' and old.state in ('waiting_it', 'identity_review') and new.state not in ('waiting_it', 'identity_review') then
      perform app_private.techcheck_notice_close_v1('return', new.id);
    end if;
  exception when others then
    raise warning 'techcheck notice (return %) skipped: %', new.id, sqlerrm;
  end;
  return null;
end $$;

create or replace function app_private.techcheck_notice_move_v1() returns trigger
language plpgsql security definer set search_path = '' as $$
declare unit text;
begin
  begin
    if new.state = 'waiting' and (tg_op = 'INSERT' or old.state is distinct from new.state) then
      unit := app_private.techcheck_unit_label_v1(new.equipment_type, new.unit_tag);
      perform app_private.techcheck_notice_open_v1('move', new.id, new.to_tech,
        coalesce(nullif(split_part(btrim(new.from_name), ' ', 1), ''), 'A tech') || ' is giving you ' || unit,
        coalesce(nullif(split_part(btrim(new.from_name), ' ', 1), ''), 'A tech') || ' is giving you ' || unit ||
        '. Open Tech Check and tap Move or return a unit, then My truck, to check it and sign.');
    elsif tg_op = 'UPDATE' and old.state = 'waiting' and new.state is distinct from 'waiting' then
      perform app_private.techcheck_notice_close_v1('move', new.id);
    end if;
  exception when others then
    raise warning 'techcheck notice (move %) skipped: %', new.id, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists techcheck_notice_transfer_v1 on app_private.techcheck_transfers;
create trigger techcheck_notice_transfer_v1 after insert or update of state on app_private.techcheck_transfers
  for each row execute function app_private.techcheck_notice_transfer_v1();
drop trigger if exists techcheck_notice_return_v1 on app_private.techcheck_ticketfree_returns_v1;
create trigger techcheck_notice_return_v1 after insert or update of state on app_private.techcheck_ticketfree_returns_v1
  for each row execute function app_private.techcheck_notice_return_v1();
drop trigger if exists techcheck_notice_move_v1 on app_private.truck_moves;
create trigger techcheck_notice_move_v1 after insert or update of state on app_private.truck_moves
  for each row execute function app_private.techcheck_notice_move_v1();

-- The tech opened Tech Check: every open notice of theirs counts as seen, so no text follows.
create or replace function public.techcheck_notice_seen_v1() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null then return 0; end if;
  with mine as (
    update app_private.techcheck_notices set seen_at = now()
     where recipient = auth.uid() and seen_at is null and closed_at is null
    returning kind, ref_id)
  -- a return goes to every IT tech: once one of them has it on screen, the others are not texted about it
  update app_private.techcheck_notices o set seen_at = now()
    from mine where mine.kind = 'return' and o.kind = 'return' and o.ref_id = mine.ref_id and o.recipient <> auth.uid()
     and o.seen_at is null and o.closed_at is null;
  select count(*) into n from app_private.techcheck_notices where recipient = auth.uid() and closed_at is null and seen_at > now() - interval '2 seconds';
  return n;
end $$;

-- A tech's own cell number for the text that follows an unopened notice. Only the last four digits ever come back.
create or replace function app_private.techcheck_phone_actor_v1() returns public.profiles
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles%rowtype;
begin
  select * into p from public.profiles where user_id = auth.uid() and active and archived_at is null and role::text in ('service', 'it', 'owner');
  if not found then raise exception 'Sign in with an active Service, IT or Owner account.' using errcode = '42501'; end if;
  return p;
end $$;

create or replace function app_private.techcheck_phone_clean_v1(p_phone text) returns text
language plpgsql immutable set search_path = '' as $$
declare d text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if length(d) = 11 and left(d, 1) = '1' then d := substr(d, 2); end if;
  if d !~ '^[2-9][0-9]{2}[2-9][0-9]{6}$' then return null; end if;
  return '+1' || d;
end $$;

create or replace function public.techcheck_my_phone_v1() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.profiles; ph text;
begin
  me := app_private.techcheck_phone_actor_v1();
  select phone into ph from app_private.techcheck_tech_phones where user_id = me.user_id;
  return jsonb_build_object('saved', ph is not null, 'last4', right(ph, 4));
end $$;

create or replace function public.techcheck_my_phone_set_v1(p_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.profiles; ph text;
begin
  me := app_private.techcheck_phone_actor_v1();
  if nullif(btrim(coalesce(p_phone, '')), '') is null then
    delete from app_private.techcheck_tech_phones where user_id = me.user_id;
    return jsonb_build_object('saved', false, 'last4', null);
  end if;
  ph := app_private.techcheck_phone_clean_v1(p_phone);
  if ph is null then raise exception 'Type a 10-digit US cell number.' using errcode = '22023'; end if;
  insert into app_private.techcheck_tech_phones(user_id, phone, set_by, set_at) values (me.user_id, ph, me.user_id, now())
  on conflict (user_id) do update set phone = excluded.phone, set_by = excluded.set_by, set_at = now();
  return jsonb_build_object('saved', true, 'last4', right(ph, 4));
end $$;

-- The Owner can save a tech's number for them (James has them on file).
create or replace function public.techcheck_tech_phone_set_v1(p_user uuid, p_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.profiles; ph text;
begin
  me := app_private.techcheck_phone_actor_v1();
  if me.role::text <> 'owner' then raise exception 'Only the Owner can save a number for someone else.' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where user_id = p_user and active and archived_at is null and role::text in ('service', 'it')) then
    raise exception 'That person is not an active Service or IT tech.' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_phone, '')), '') is null then
    delete from app_private.techcheck_tech_phones where user_id = p_user;
    return jsonb_build_object('saved', false, 'last4', null);
  end if;
  ph := app_private.techcheck_phone_clean_v1(p_phone);
  if ph is null then raise exception 'Type a 10-digit US cell number.' using errcode = '22023'; end if;
  insert into app_private.techcheck_tech_phones(user_id, phone, set_by, set_at) values (p_user, ph, me.user_id, now())
  on conflict (user_id) do update set phone = excluded.phone, set_by = excluded.set_by, set_at = now();
  return jsonb_build_object('saved', true, 'last4', right(ph, 4));
end $$;

-- Is a push or a text due? The cron job only calls the sender when this says yes.
create or replace function public.techcheck_notices_pending_v1() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app_private.techcheck_notices n
     where n.closed_at is null and (
       (n.pushed_at is null and n.created_at > now() - interval '2 hours')
       or (n.texted_at is null and n.seen_at is null and n.created_at <= now() - interval '15 minutes'
           and n.created_at > now() - interval '12 hours'
           and extract(hour from (now() at time zone 'America/Chicago')) between 6 and 20
           and exists (select 1 from app_private.techcheck_tech_phones p where p.user_id = n.recipient))))
$$;

-- Takes what is due and marks it taken in the same step, so two runs never send the same thing twice.
create or replace function public.techcheck_notices_take_v1() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pushes jsonb; texts jsonb;
begin
  with due as (
    update app_private.techcheck_notices n set pushed_at = now()
     where n.closed_at is null and n.pushed_at is null and n.created_at > now() - interval '2 hours'
    returning n.id, n.kind, n.recipient, n.title, n.body)
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'recipient', d.recipient, 'title', d.title, 'body', d.body,
    'allowed', public.notification_enabled(d.recipient, case when d.kind = 'return' then 'returned_unit' else 'equipment_ready_service' end)
      and coalesce((select np.browser_notifications from public.notification_preferences np where np.user_id = d.recipient), true),
    'targets', coalesce((select jsonb_agg(jsonb_build_object('sub_id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
                           from public.push_subscriptions s where s.user_id = d.recipient and s.enabled), '[]'::jsonb))), '[]'::jsonb)
    into pushes from due d;

  with due as (
    update app_private.techcheck_notices n set texted_at = now(), text_status = 'sending'
     where n.closed_at is null and n.texted_at is null and n.seen_at is null
       and n.created_at <= now() - interval '15 minutes' and n.created_at > now() - interval '12 hours'
       and extract(hour from (now() at time zone 'America/Chicago')) between 6 and 20
       and exists (select 1 from app_private.techcheck_tech_phones p where p.user_id = n.recipient)
    returning n.id, n.kind, n.recipient, n.body)
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'recipient', d.recipient, 'body', d.body,
    'first', split_part(btrim(coalesce((select p.full_name from public.profiles p where p.user_id = d.recipient), '')), ' ', 1),
    'phone', (select t.phone from app_private.techcheck_tech_phones t where t.user_id = d.recipient))), '[]'::jsonb)
    into texts from due d;
  return jsonb_build_object('pushes', pushes, 'texts', texts);
end $$;

-- What the sender got back. A failed text is not tried again (it says so in text_status).
create or replace function public.techcheck_notice_result_v1(p_id uuid, p_what text, p_sent integer, p_status text) returns void
language sql security definer set search_path = '' as $$
  update app_private.techcheck_notices
     set push_sent = case when p_what = 'push' then greatest(coalesce(p_sent, 0), 0) else push_sent end,
         text_status = case when p_what = 'text' then left(coalesce(p_status, ''), 60) else text_status end
   where id = p_id
$$;

revoke all on function public.techcheck_notice_seen_v1() from public, anon;
revoke all on function public.techcheck_my_phone_v1() from public, anon;
revoke all on function public.techcheck_my_phone_set_v1(text) from public, anon;
revoke all on function public.techcheck_tech_phone_set_v1(uuid, text) from public, anon;
revoke all on function public.techcheck_notices_pending_v1() from public, anon, authenticated;
revoke all on function public.techcheck_notices_take_v1() from public, anon, authenticated;
revoke all on function public.techcheck_notice_result_v1(uuid, text, integer, text) from public, anon, authenticated;
revoke all on function app_private.techcheck_notice_open_v1(text, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function app_private.techcheck_notice_close_v1(text, uuid) from public, anon, authenticated;
grant execute on function public.techcheck_notice_seen_v1() to authenticated;
grant execute on function public.techcheck_my_phone_v1() to authenticated;
grant execute on function public.techcheck_my_phone_set_v1(text) to authenticated;
grant execute on function public.techcheck_tech_phone_set_v1(uuid, text) to authenticated;
grant execute on function public.techcheck_notices_pending_v1() to service_role;
grant execute on function public.techcheck_notices_take_v1() to service_role;
grant execute on function public.techcheck_notice_result_v1(uuid, text, integer, text) to service_role;

-- Rollback (in this order): select cron.unschedule('techcheck-handoff-notify');
--   drop trigger techcheck_notice_transfer_v1 on app_private.techcheck_transfers;
--   drop trigger techcheck_notice_return_v1 on app_private.techcheck_ticketfree_returns_v1;
--   drop trigger techcheck_notice_move_v1 on app_private.truck_moves;
--   drop function public.techcheck_notice_seen_v1(), public.techcheck_my_phone_v1(), public.techcheck_my_phone_set_v1(text),
--     public.techcheck_tech_phone_set_v1(uuid, text), public.techcheck_notices_pending_v1(), public.techcheck_notices_take_v1(),
--     public.techcheck_notice_result_v1(uuid, text, integer, text), app_private.techcheck_notice_transfer_v1(),
--     app_private.techcheck_notice_return_v1(), app_private.techcheck_notice_move_v1(), app_private.techcheck_notice_open_v1(text, uuid, uuid, text, text),
--     app_private.techcheck_notice_close_v1(text, uuid), app_private.techcheck_phone_actor_v1(), app_private.techcheck_phone_clean_v1(text),
--     app_private.techcheck_unit_label_v1(text, text);
--   drop table app_private.techcheck_notices; drop table app_private.techcheck_tech_phones;  -- this deletes the saved numbers
