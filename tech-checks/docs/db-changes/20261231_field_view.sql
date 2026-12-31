-- Field view for Service techs (James Martin, 31 Dec 2026: "i like the shelf, that way they can see the units onsite so
-- they dont guess"; "i would like them to be able to populate the latest pics also").
-- Tech Check project goqrnolcvqnirjmzaeyk. Read only, except one row per picture request in app_private.field_view_asks.
-- Used only by the edge function cos-field-view (service_role). No existing object, cron job or audit action changes.

create table if not exists app_private.field_view_asks(
  id bigint generated always as identity primary key,
  user_id uuid not null,
  unit_key text not null,
  cameras integer not null default 0,
  taken integer not null default 0,
  at timestamptz not null default now());
alter table app_private.field_view_asks enable row level security;
create index if not exists field_view_asks_unit on app_private.field_view_asks(unit_key, at desc);
create index if not exists field_view_asks_user on app_private.field_view_asks(user_id, at desc);

-- Who may use the field view: an active Owner, IT or Service account (not archived).
create or replace function public.cos_field_view_actor_v1(p_actor uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.user_id, 'role', p.role::text, 'name', coalesce(nullif(btrim(p.full_name), ''), p.username))
    from public.profiles p
   where p.user_id = p_actor and p.active and p.archived_at is null and p.role::text in ('owner', 'it', 'service')
   limit 1
$$;

-- The shop shelf, to look at only: no ids, photos or buttons.
create or replace function public.cos_field_shelf_v1() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'ready', coalesce((select jsonb_agg(jsonb_build_object('type', s.family, 'tag', s.unit_tag, 'tested_by', s.tested_by_name, 'tested_at', s.tested_at)
        order by s.family, s.unit_tag) from app_private.shelf_ready_v1() s), '[]'::jsonb),
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('type', w.family, 'tag', w.unit_tag, 'needs', w.needs, 'note', w.note)
        order by w.family, w.unit_tag) from app_private.shelf_waiting_v1() w), '[]'::jsonb))
$$;

-- A picture request: one unit at a time per person, the same unit not again inside 2 minutes, 20 a person an hour.
create or replace function public.cos_field_pictures_claim_v1(p_actor uuid, p_unit text, p_cameras integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare new_id bigint; last_at timestamptz;
begin
  if public.cos_field_view_actor_v1(p_actor) is null then return jsonb_build_object('ok', false, 'why', 'not_allowed'); end if;
  perform pg_advisory_xact_lock(hashtext('cos_field_pictures:' || upper(p_unit)));
  select max(at) into last_at from app_private.field_view_asks where unit_key = upper(p_unit);
  if last_at > now() - interval '2 minutes' then
    return jsonb_build_object('ok', false, 'why', 'too_soon', 'wait', ceil(extract(epoch from (last_at + interval '2 minutes' - now())))); end if;
  if (select count(*) from app_private.field_view_asks where user_id = p_actor and at > now() - interval '1 hour') >= 20 then
    return jsonb_build_object('ok', false, 'why', 'too_many'); end if;
  insert into app_private.field_view_asks(user_id, unit_key, cameras) values (p_actor, upper(p_unit), greatest(0, least(p_cameras, 16)))
  returning id into new_id;
  return jsonb_build_object('ok', true, 'id', new_id);
end $$;

create or replace function public.cos_field_pictures_finish_v1(p_id bigint, p_taken integer) returns void
language sql security definer set search_path = '' as $$
  update app_private.field_view_asks set taken = greatest(0, least(p_taken, 16)) where id = p_id
$$;

revoke all on function public.cos_field_view_actor_v1(uuid) from public, anon, authenticated;
revoke all on function public.cos_field_shelf_v1() from public, anon, authenticated;
revoke all on function public.cos_field_pictures_claim_v1(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.cos_field_pictures_finish_v1(bigint, integer) from public, anon, authenticated;
grant execute on function public.cos_field_view_actor_v1(uuid) to service_role;
grant execute on function public.cos_field_shelf_v1() to service_role;
grant execute on function public.cos_field_pictures_claim_v1(uuid, text, integer) to service_role;
grant execute on function public.cos_field_pictures_finish_v1(bigint, integer) to service_role;

-- Rollback:
-- drop function if exists public.cos_field_pictures_finish_v1(bigint, integer);
-- drop function if exists public.cos_field_pictures_claim_v1(uuid, text, integer);
-- drop function if exists public.cos_field_shelf_v1();
-- drop function if exists public.cos_field_view_actor_v1(uuid);
-- drop table if exists app_private.field_view_asks;
