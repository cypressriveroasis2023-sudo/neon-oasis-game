-- Text a tech from COS (James Martin, 30 Dec 2026 11:36 AM CT: "He needs to get texted when ever we need to do it and we need
-- to be able to text the techs also so they are getting what we need").
-- The Owner or IT picks one or more techs (IT and Service with a phone in app_private.techcheck_tech_phones, the numbers the
-- handoff notices already use) and types a message; edge function cos-tech-text sends it from the office line.
-- COS keeps who sent to whom and when, the last four digits and the length; never the words or the whole number.
-- Service_role only. No existing object changes.

create table if not exists app_private.tech_texts(
  id uuid primary key default gen_random_uuid(),
  sent_by uuid not null,
  sent_by_name text not null,
  to_user uuid not null,
  to_name text not null,
  last4 text not null,
  chars integer not null,
  status text not null default 'sending',
  at timestamptz not null default now());
alter table app_private.tech_texts enable row level security;
create index if not exists tech_texts_by on app_private.tech_texts(sent_by, at desc);

-- Who may send: an active Owner or IT account.
create or replace function app_private.cos_tech_text_actor_v1(p_actor uuid) returns public.profiles
language sql stable security definer set search_path = '' as $$
  select p from public.profiles p where p.user_id = p_actor and p.active and p.archived_at is null and p.role::text in ('owner', 'it') limit 1
$$;

-- Who can be texted, and the last few sends (for the screen).
create or replace function public.cos_tech_text_people_v1(p_actor uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me public.profiles := app_private.cos_tech_text_actor_v1(p_actor);
begin
  if me.user_id is null then return null; end if;
  return jsonb_build_object(
    'me', coalesce(nullif(btrim(me.full_name), ''), me.username),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.user_id, 'name', coalesce(nullif(btrim(p.full_name), ''), p.username),
        'role', p.role::text, 'last4', right(t.phone, 4)) order by p.role::text desc, p.full_name)
      from public.profiles p join app_private.techcheck_tech_phones t on t.user_id = p.user_id
     where p.active and p.archived_at is null and p.role::text in ('it', 'service') and p.user_id <> me.user_id
       and coalesce(nullif(p.full_name, ''), p.username) !~* '^test'), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('to', x.to_name, 'by', x.sent_by_name, 'at', x.at, 'status', x.status) order by x.at desc)
      from (select * from app_private.tech_texts where at > now() - interval '3 days' order by at desc limit 12) x), '[]'::jsonb));
end $$;

-- One claim per tech per send. Refuses past 40 texts an hour from one sender. Hands the phone to the edge function only.
create or replace function public.cos_tech_text_claim_v1(p_actor uuid, p_to uuid, p_chars integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.profiles := app_private.cos_tech_text_actor_v1(p_actor); who record; new_id uuid;
begin
  if me.user_id is null then return jsonb_build_object('ok', false, 'why', 'not_allowed'); end if;
  if p_chars is null or p_chars < 1 or p_chars > 600 then return jsonb_build_object('ok', false, 'why', 'length'); end if;
  if (select count(*) from app_private.tech_texts where sent_by = me.user_id and at > now() - interval '1 hour') >= 40 then
    return jsonb_build_object('ok', false, 'why', 'too_many'); end if;
  select p.user_id, coalesce(nullif(btrim(p.full_name), ''), p.username) as name, t.phone into who
    from public.profiles p join app_private.techcheck_tech_phones t on t.user_id = p.user_id
   where p.user_id = p_to and p.active and p.archived_at is null and p.role::text in ('it', 'service') and p.user_id <> me.user_id;
  if who.user_id is null then return jsonb_build_object('ok', false, 'why', 'no_phone'); end if;
  insert into app_private.tech_texts(sent_by, sent_by_name, to_user, to_name, last4, chars)
  values (me.user_id, coalesce(nullif(btrim(me.full_name), ''), me.username), who.user_id, who.name, right(who.phone, 4), p_chars)
  returning tech_texts.id into new_id;
  return jsonb_build_object('ok', true, 'id', new_id, 'phone', who.phone, 'name', who.name,
    'from', split_part(coalesce(nullif(btrim(me.full_name), ''), me.username), ' ', 1));
end $$;

create or replace function public.cos_tech_text_finish_v1(p_id uuid, p_status text) returns void
language sql security definer set search_path = '' as $$
  update app_private.tech_texts set status = left(coalesce(p_status, 'unknown'), 40) where id = p_id and status = 'sending'
$$;

revoke all on function app_private.cos_tech_text_actor_v1(uuid) from public, anon, authenticated;
revoke all on function public.cos_tech_text_people_v1(uuid) from public, anon, authenticated;
revoke all on function public.cos_tech_text_claim_v1(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.cos_tech_text_finish_v1(uuid, text) from public, anon, authenticated;
grant execute on function public.cos_tech_text_people_v1(uuid) to service_role;
grant execute on function public.cos_tech_text_claim_v1(uuid, uuid, integer) to service_role;
grant execute on function public.cos_tech_text_finish_v1(uuid, text) to service_role;

-- Rollback: drop function public.cos_tech_text_finish_v1(uuid, text), public.cos_tech_text_claim_v1(uuid, uuid, integer),
--   public.cos_tech_text_people_v1(uuid), app_private.cos_tech_text_actor_v1(uuid); drop table app_private.tech_texts;
