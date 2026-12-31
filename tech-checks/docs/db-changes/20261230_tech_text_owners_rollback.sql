-- Roll back Owner recipients only, after restoring previous Edge/frontend behavior.
-- Retain the length increase and audit marker; Owner sends previously made stay private from IT.
-- Preserve the registered phone rows and audit history; no automatic destructive change.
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
      from (select * from app_private.tech_texts where at > now() - interval '3 days' and (me.role::text='owner' or not owner_recipient) order by at desc limit 12) x), '[]'::jsonb));
end $$;

-- One claim per tech per send. Refuses past 40 texts an hour from one sender. Hands the phone to the edge function only.
create or replace function public.cos_tech_text_claim_v1(p_actor uuid, p_to uuid, p_chars integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.profiles := app_private.cos_tech_text_actor_v1(p_actor); who record; new_id uuid;
begin
  if me.user_id is null then return jsonb_build_object('ok', false, 'why', 'not_allowed'); end if;
  if p_chars is null or p_chars < 1 or p_chars > 1500 then return jsonb_build_object('ok', false, 'why', 'length'); end if;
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


drop function public.cos_tech_text_enroll_owner_v1(uuid,text);
drop function app_private.cos_tech_text_active_owner_v1(uuid);
-- To roll back the separate length increase after restoring original Edge/UI, use the
-- guarded inverse in 20261230_tech_text_longer.sql.
