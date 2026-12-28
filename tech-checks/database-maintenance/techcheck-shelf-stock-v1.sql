-- Shelf stock (James, 28 Dec 2026): IT tests a unit once and puts it on the shelf; when a tech needs one IT taps Transfer to
-- tech, and the tech takes it from the shelf and signs. Tech Check. Additive, plus one line in techcheck_transfer_file so
-- another IT person can use the shelf photo. A transfer goes through submit_techcheck_transfer_v2 with every rule it has.
create table if not exists app_private.shelf_stock(
  id uuid primary key, equipment_key text not null, family text not null, unit_tag text not null, checks jsonb not null, photo text not null,
  tested_by uuid not null, tested_by_name text not null, tested_at timestamptz not null default now(),
  transfer_id uuid, removed_at timestamptz, removed_by_name text);
create unique index if not exists shelf_stock_one_open on app_private.shelf_stock(equipment_key) where transfer_id is null and removed_at is null;
alter table app_private.shelf_stock enable row level security;
revoke all on app_private.shelf_stock from public, anon, authenticated;

create or replace function app_private.shelf_it_v1() returns void language plpgsql stable security definer set search_path to '' as $$
begin
  if auth.uid() is null or app_private.techcheck_transfer_role() is distinct from 'it' then raise exception 'Only IT or the Owner can use the shelf.' using errcode = '42501'; end if;
end $$;
-- On the shelf: tested, not taken off, not sent (or the transfer was cancelled), and the unit is still free in the shop.
create or replace function app_private.shelf_ready_v1() returns setof app_private.shelf_stock language sql stable security definer set search_path to '' as $$
  select distinct on (s.equipment_key) s.* from app_private.shelf_stock s join public.equipment_master e on e.equipment_key = s.equipment_key and e.tracker_state = 'shop'
   where s.removed_at is null and (s.transfer_id is null or exists(select 1 from app_private.techcheck_transfers t where t.id = s.transfer_id and t.state = 'cancelled'))
     and not exists(select 1 from app_private.techcheck_transfer_reservations r where r.equipment_key = s.equipment_key)
     and not exists(select 1 from app_private.shelf_stock n where n.equipment_key = s.equipment_key and n.tested_at > s.tested_at)
     -- went out some other way since its test: it has to be tested again
     and not exists(select 1 from app_private.techcheck_transfers t, jsonb_array_elements(t.manifest) m where t.created_at > s.tested_at and t.state <> 'cancelled' and m->>'equipment_key' = s.equipment_key)
     and app_private.techcheck_transfer_custody_hold_v1(s.equipment_key) is null
   order by s.equipment_key, s.tested_at desc
$$;
create or replace function public.shelf_v1() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  perform app_private.shelf_it_v1();
  return jsonb_build_object(
    'ready', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'key', s.equipment_key, 'type', s.family, 'tag', s.unit_tag, 'tested_by', s.tested_by_name, 'tested_at', s.tested_at, 'photo', s.photo,
        'direct', s.transfer_id is null and s.tested_by = auth.uid()) order by s.family, s.unit_tag) from app_private.shelf_ready_v1() s), '[]'::jsonb),
    'techs', coalesce((select jsonb_agg(jsonb_build_object('id', p.user_id, 'name', coalesce(nullif(btrim(p.full_name), ''), p.username)) order by p.full_name) from public.profiles p
        where p.role::text = 'service' and p.active and p.archived_at is null and coalesce(nullif(p.full_name, ''), p.username) !~* '^test'), '[]'::jsonb));
end $$;
create or replace function public.shelf_put_v1(p_id uuid, p_key text, p_checks jsonb, p_photo text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare e public.equipment_master%rowtype; r app_private.techcheck_transfer_rules%rowtype; f text; h text; v_name text;
begin
  perform app_private.shelf_it_v1();
  if p_id is null then raise exception 'Tap again.'; end if;
  if exists(select 1 from app_private.shelf_stock where id = p_id and tested_by = auth.uid() and equipment_key = p_key) then return public.shelf_v1(); end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce(p_key, ''), 2));
  select * into e from public.equipment_master where equipment_key = p_key;
  if not found or e.canonical_family not in ('Sniper','Ranger','Spotter','Solar Spotter') then raise exception 'Pick a Sniper, Ranger, Spotter or Solar Spotter.'; end if;
  h := app_private.techcheck_transfer_custody_hold_v1(p_key);
  if h is null and exists(select 1 from app_private.techcheck_transfer_reservations where equipment_key = p_key) then h := 'Already sent to a tech or waiting on a return'; end if;
  if h is not null then raise exception '% % cannot go on the shelf: %.', e.canonical_family, e.unit_tag, h; end if;
  select * into r from app_private.techcheck_transfer_rules where workflow_type = e.workflow_type and workflow_type = e.canonical_family;
  if not found then raise exception 'There is no test list for this unit.'; end if;
  for f in select jsonb_array_elements_text(r.bool_fields) loop
    if f in ('delivery_batteries_charged_ok','helios_battery_box_installed_ok','helios_battery_120v_charged_ok') then continue; end if;
    if p_checks->f is distinct from 'true'::jsonb then raise exception 'Every test has to pass before it goes on the shelf.'; end if;
  end loop;
  if coalesce(p_photo, '') !~ ('^' || auth.uid()::text || '/' || p_id::text || '/[a-f0-9]{64}\.jpg$')
     or not exists(select 1 from storage.objects where bucket_id = 'techcheck-transfer-evidence' and name = p_photo and metadata->>'mimetype' = 'image/jpeg') then raise exception 'Take a photo of the unit.'; end if;
  select coalesce(nullif(btrim(full_name), ''), username) into v_name from public.profiles where user_id = auth.uid();
  update app_private.shelf_stock set removed_at = now(), removed_by_name = v_name where equipment_key = p_key and transfer_id is null and removed_at is null;
  insert into app_private.shelf_stock(id, equipment_key, family, unit_tag, checks, photo, tested_by, tested_by_name) values (p_id, p_key, e.canonical_family, e.unit_tag, p_checks, p_photo, auth.uid(), v_name);
  return public.shelf_v1();
end $$;
create or replace function public.shelf_remove_v1(p_id uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  perform app_private.shelf_it_v1();
  update app_private.shelf_stock set removed_at = now(), removed_by_name = (select coalesce(nullif(btrim(full_name), ''), username) from public.profiles where user_id = auth.uid()) where id = p_id and removed_at is null;
  return public.shelf_v1();
end $$;
-- p_request is the shelf entry's own id when the person who tested it sends it; anyone else (or a second send) gives a new id and a copy of the photo under it.
create or replace function public.shelf_send_v1(p_id uuid, p_service uuid, p_request uuid, p_photo text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare s app_private.shelf_stock%rowtype; v_name text;
begin
  perform app_private.shelf_it_v1();
  if exists(select 1 from app_private.techcheck_transfers t join app_private.shelf_stock x on x.transfer_id = t.id where t.id = p_request and x.id = p_id and t.service_actor = p_service and t.it_actor = auth.uid()) then return public.shelf_v1(); end if;
  select * into s from app_private.shelf_ready_v1() where id = p_id;
  if not found then raise exception 'That unit is not on the shelf any more.'; end if;
  select coalesce(nullif(btrim(full_name), ''), username) into v_name from public.profiles where user_id = auth.uid();
  perform public.submit_techcheck_transfer_v2(p_request, p_request, 'checkout', 0, p_service,
    jsonb_build_array(jsonb_build_object('equipment_key', s.equipment_key, 'family', s.family, 'unit_tag', s.unit_tag, 'sims', '[]'::jsonb, 'parts', '[]'::jsonb, 'battery_count', null, 'battery_configuration', null)),
    jsonb_build_object(s.equipment_key, s.checks), jsonb_build_object('method', 'typed', 'name', v_name, 'confirmed', true),
    jsonb_build_array(jsonb_build_object('equipment_key', s.equipment_key, 'kind', 'unit', 'path', p_photo)),
    'From the shelf. Tested by ' || s.tested_by_name || ' on ' || to_char(timezone('America/Chicago', s.tested_at), 'Mon DD') || '.', 'truck_replenishment');
  update app_private.shelf_stock set transfer_id = p_request where id = p_id;
  return public.shelf_v1();
end $$;
do $$ declare f text; begin
  foreach f in array array['public.shelf_v1()','public.shelf_put_v1(uuid,text,jsonb,text)','public.shelf_remove_v1(uuid)','public.shelf_send_v1(uuid,uuid,uuid,text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon'; execute 'grant execute on function ' || f || ' to authenticated'; end loop;
  revoke all on function app_private.shelf_it_v1(), app_private.shelf_ready_v1() from public, anon, authenticated;
end $$;
do $$ declare d text := pg_get_functiondef('app_private.techcheck_transfer_file(text,boolean)'::regprocedure); a text := 'else split_part(p_name,''/'',1)=auth.uid()::text or exists(';
begin
  if position('shelf_stock' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception 'techcheck_transfer_file changed'; end if;
  execute replace(d, a, 'else split_part(p_name,''/'',1)=auth.uid()::text or (app_private.techcheck_transfer_role()=''it'' and exists(select 1 from app_private.shelf_stock s where s.photo=p_name)) or exists(');
end $$;
