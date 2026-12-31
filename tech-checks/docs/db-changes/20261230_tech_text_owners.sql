-- NOT APPLIED. Tech Check only; run 20261230_tech_text_longer.sql first.
-- The existing authenticated Owner/IT technician sender remains unchanged except for recipient
-- eligibility. An active Owner may see/send to another eligible Owner only after explicit phone
-- enrollment; IT cannot see or text Owners or read their new text-send audit history.
-- Assert the exact inspected live bodies (claim after the independent length-only patch).
do $$
begin
  if (select md5(prosrc) from pg_proc where oid='public.cos_tech_text_people_v1(uuid)'::regprocedure) <> '8eb2f25bfbed5e20f7b2c2524cd5c742' or
     (select md5(replace(prosrc,'p_chars > 1500','p_chars > 600')) from pg_proc where oid='public.cos_tech_text_claim_v1(uuid,uuid,integer)'::regprocedure) <> 'b3c50efe12a8bc9fceb74b59a65f2298' or
     (select strpos(prosrc,'p_chars > 1500') from pg_proc where oid='public.cos_tech_text_claim_v1(uuid,uuid,integer)'::regprocedure) = 0 then
    raise exception 'Tech text functions changed or length-only patch not applied; inspect exact live definitions first.';
  end if;
end $$;

alter table app_private.tech_texts add column owner_recipient boolean not null default false;

-- An internal helper, invoker security: existing trusted definer functions use it. No browser grant.
create function app_private.cos_tech_text_active_owner_v1(p_user uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.profiles p join auth.users u on u.id=p.user_id
    where p.user_id=p_user and p.role::text='owner' and p.active and p.archived_at is null
      and coalesce(nullif(p.full_name,''),p.username) !~* '^test'
      and u.email_confirmed_at is not null and u.deleted_at is null
      and coalesce(u.is_anonymous,false)=false and (u.banned_until is null or u.banned_until<=now())
  )
$$;
revoke all on function app_private.cos_tech_text_active_owner_v1(uuid) from public,anon,authenticated;

create or replace function public.cos_tech_text_people_v1(p_actor uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me public.profiles := app_private.cos_tech_text_actor_v1(p_actor); owner_allowed boolean;
begin
  if me.user_id is null then return null; end if;
  owner_allowed := me.role::text='owner' and app_private.cos_tech_text_active_owner_v1(me.user_id);
  return jsonb_build_object(
    'me', coalesce(nullif(btrim(me.full_name), ''), me.username),
    'ownerText', owner_allowed,
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.user_id, 'name', coalesce(nullif(btrim(p.full_name), ''), p.username),
        'role', p.role::text, 'last4', right(t.phone, 4)) order by p.role::text desc, p.full_name)
      from public.profiles p join app_private.techcheck_tech_phones t on t.user_id = p.user_id
     where p.active and p.archived_at is null and p.user_id <> me.user_id
       and coalesce(nullif(p.full_name, ''), p.username) !~* '^test'
       and (p.role::text in ('it','service') or (owner_allowed and p.role::text='owner'
         and app_private.cos_tech_text_active_owner_v1(p.user_id) and t.phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'
         and not exists (select 1 from app_private.techcheck_tech_phones d where d.user_id<>p.user_id and d.phone=t.phone)))), '[]'::jsonb),
    -- This is enrollment only, not a send roster. No number is returned.
    'ownersNeedingPhone', case when owner_allowed then coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.user_id,'name',coalesce(nullif(btrim(p.full_name),''),p.username)) order by p.full_name)
      from public.profiles p where p.user_id<>me.user_id and p.role::text='owner'
        and app_private.cos_tech_text_active_owner_v1(p.user_id)
        and not exists (select 1 from app_private.techcheck_tech_phones t where t.user_id=p.user_id)), '[]'::jsonb) else '[]'::jsonb end,
    'recent', coalesce((select jsonb_agg(jsonb_build_object('to', x.to_name, 'by', x.sent_by_name, 'at', x.at, 'status', x.status) order by x.at desc)
      from (select * from app_private.tech_texts where at > now() - interval '3 days' and (owner_allowed or not owner_recipient)
        order by at desc limit 12) x), '[]'::jsonb));
end $$;

create or replace function public.cos_tech_text_claim_v1(p_actor uuid, p_to uuid, p_chars integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.profiles := app_private.cos_tech_text_actor_v1(p_actor); who record; new_id uuid; owner_allowed boolean;
begin
  if me.user_id is null then return jsonb_build_object('ok', false, 'why', 'not_allowed'); end if;
  if p_chars is null or p_chars < 1 or p_chars > 1500 then return jsonb_build_object('ok', false, 'why', 'length'); end if;
  -- Serialize the preexisting per-sender hourly check and audit claim.
  perform pg_advisory_xact_lock(hashtextextended('cos-tech-text-sender:'||me.user_id::text,0));
  if (select count(*) from app_private.tech_texts where sent_by = me.user_id and at > now() - interval '1 hour') >= 40 then
    return jsonb_build_object('ok', false, 'why', 'too_many'); end if;
  owner_allowed := me.role::text='owner' and app_private.cos_tech_text_active_owner_v1(me.user_id);
  select p.user_id, coalesce(nullif(btrim(p.full_name), ''), p.username) as name, t.phone, p.role::text='owner' as is_owner into who
    from public.profiles p join app_private.techcheck_tech_phones t on t.user_id = p.user_id
   where p.user_id = p_to and p.active and p.archived_at is null and p.user_id <> me.user_id
     and coalesce(nullif(p.full_name,''),p.username) !~* '^test'
     and (p.role::text in ('it','service') or (owner_allowed and p.role::text='owner'
       and app_private.cos_tech_text_active_owner_v1(p.user_id) and t.phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'
       and not exists (select 1 from app_private.techcheck_tech_phones d where d.user_id<>p.user_id and d.phone=t.phone)));
  if who.user_id is null then return jsonb_build_object('ok', false, 'why', 'no_phone'); end if;
  insert into app_private.tech_texts(sent_by, sent_by_name, to_user, to_name, last4, chars, owner_recipient)
  values (me.user_id, coalesce(nullif(btrim(me.full_name), ''), me.username), who.user_id, who.name, right(who.phone, 4), p_chars, who.is_owner)
  returning tech_texts.id into new_id;
  return jsonb_build_object('ok', true, 'id', new_id, 'phone', who.phone, 'name', who.name,
    'from', split_part(coalesce(nullif(btrim(me.full_name), ''), me.username), ' ', 1));
end $$;

-- Owner-admin enrollment is an explicit, signed-in, one-time registry insert only.
-- It cannot update another owner's existing phone, add an arbitrary recipient, enroll self,
-- change a role, or text anyone. Existing self-registration and tech-admin setter are untouched.
create function public.cos_tech_text_enroll_owner_v1(p_user uuid,p_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); ph text; inserted integer;
begin
  if actor is null or not app_private.cos_tech_text_active_owner_v1(actor) then
    raise exception 'Only an active Owner can enroll an Owner number.' using errcode='42501';
  end if;
  if p_user is null or p_user=actor or not app_private.cos_tech_text_active_owner_v1(p_user) then
    raise exception 'Select a different active Owner account.' using errcode='22023';
  end if;
  ph := app_private.techcheck_phone_clean_v1(p_phone);
  if ph is null then raise exception 'Type a valid 10-digit US cell number.' using errcode='22023'; end if;
  -- Serialize the same number across concurrent owner enrollment attempts.
  perform pg_advisory_xact_lock(hashtextextended('cos-owner-text:'||ph,0));
  if exists (select 1 from app_private.techcheck_tech_phones t where t.phone=ph or t.user_id=p_user) then
    raise exception 'That Owner already has a phone or the number belongs to another COS account.' using errcode='23505';
  end if;
  insert into app_private.techcheck_tech_phones(user_id,phone,set_by,set_at) values(p_user,ph,actor,now())
    on conflict(user_id) do nothing;
  get diagnostics inserted = row_count;
  if inserted <> 1 then raise exception 'That Owner already has a phone.' using errcode='23505'; end if;
  return jsonb_build_object('saved',true,'last4',right(ph,4));
end $$;
revoke all on function public.cos_tech_text_enroll_owner_v1(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.cos_tech_text_enroll_owner_v1(uuid,text) to authenticated;
-- Existing people and claim ACLs remain unchanged, service_role only.
-- Rollback order: revert UI and Edge first, restore original people/claim definitions from
-- cos-tech-text-v1.sql (keep the 1500 guard if desired), then drop the new enrollment RPC/helper.
-- Retain owner_recipient audit column and phone records: never delete history automatically.
-- If downgrading, keep the recent-history predicate for IT or otherwise restrict Owner audit
-- metadata before reverting people; do not expose prior private Owner send history.
