-- Tech Check follows mHelp: the Check Out list's Shop / Field, and holds for units mHelp flags or does not have.
-- APPLIED 2026-12-03 15:02 UTC (James: "GO AND YES"), migration techcheck_mhelp_follow_v1. Safe to run twice. Rollback at the end.
-- The hold function's md5 after the edit is e679437ae8de0df2b3c73914e50c7179. Cron jobs 18 and 19.
--
-- Why: equipment_master placement came from a hand copy of mHelp made 2026-11-24. Nothing refreshed it, so the
-- Check Out list drifted (422 offered; 56 flagged in mHelp, 87 not on mHelp, 2 in the field, 1 wrongly blocked).
--
-- What it adds (Tech Check only; Operations is only read, through its existing cos-mhelp-field-list function):
--   cos_mhelp_follow_fire_v1()   asks Operations for the list (pg_net; the answer lands in net._http_response)
--   cos_mhelp_follow_apply_v1()  checks the answer, refreshes app_private.cos_mhelp_field_list, moves
--                                equipment_master placement to match, adds units new to mHelp, and rebuilds
--                                app_private.techcheck_equipment_mhelp (one row per unit: on mHelp? flagged?)
--   techcheck_transfer_custody_hold_v1 (anchored edit): holds a unit flagged DO NOT USE / MISSING or not on mHelp
--   two cron jobs on free minutes: fire 14,44 and apply 16,46
--
-- It refuses to write when the answer is not a complete list of 800+ units, or when one run would change more
-- than 40 placements, add more than 40 units or drop more than 40 mHelp rows. It never guesses.
-- Shared ground: writes equipment_master.tracker_state (the camera check reads it: a Sniper / CAM V that mHelp
-- moves to Field starts being checked, one moved to Shop stops). Retired rows are never touched.

create table if not exists app_private.techcheck_equipment_mhelp(
  equipment_key text primary key, on_mhelp boolean, lifecycle text, placement text, unit_number text,
  checked_at timestamptz not null default now());
create table if not exists app_private.cos_mhelp_follow_state(
  singleton boolean primary key default true check (singleton), request_id bigint, requested_at timestamptz,
  applied_sha text, applied_at timestamptz, last_status text, last_detail jsonb, last_run_at timestamptz);
insert into app_private.cos_mhelp_follow_state(singleton) values(true) on conflict do nothing;
create table if not exists app_private.cos_mhelp_follow_log(
  id bigint generated always as identity primary key, run_at timestamptz not null default now(),
  equipment_key text, source_label text, change text, from_value text, to_value text);
alter table app_private.techcheck_equipment_mhelp enable row level security;
alter table app_private.cos_mhelp_follow_state enable row level security;
alter table app_private.cos_mhelp_follow_log enable row level security;
revoke all on app_private.techcheck_equipment_mhelp, app_private.cos_mhelp_follow_state, app_private.cos_mhelp_follow_log from public, anon, authenticated;

create or replace function public.cos_mhelp_follow_fire_v1() returns bigint
 language plpgsql security definer set search_path to ''
as $function$
declare v_id bigint;
begin
  select net.http_post(url := 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-mhelp-field-list',
    body := '{"action":"list"}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','x-camera-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'camera_health_cron_secret')),
    timeout_milliseconds := 60000) into v_id;
  update app_private.cos_mhelp_follow_state set request_id = v_id, requested_at = now() where singleton;
  return v_id;
end $function$;

create or replace function public.cos_mhelp_follow_apply_v1(p_request_id bigint default null, p_dry boolean default false) returns jsonb
 language plpgsql security definer set search_path to ''
as $function$
declare st app_private.cos_mhelp_follow_state%rowtype; v_status int; v_timed boolean; v_content text; pay jsonb; recs jsonb; sha text;
  v_unreadable int; v_gone int; v_place int; v_add int; v_kept jsonb; v_changes jsonb; v_out jsonb; v_hold text := null;
begin
  select * into st from app_private.cos_mhelp_follow_state where singleton for update;
  select r.status_code, r.timed_out, r.content into v_status, v_timed, v_content from net._http_response r where r.id = coalesce(p_request_id, st.request_id);
  if not found then v_hold := 'no answer from the mHelp list yet';
  elsif v_status is distinct from 200 or coalesce(v_timed, false) then v_hold := 'the mHelp list did not answer (status ' || coalesce(v_status::text, 'none') || ')';
  else
    begin pay := v_content::jsonb; exception when others then v_hold := 'the answer could not be read'; end;
    if v_hold is null then
      recs := pay->'records'; sha := pay->>'sourceSha256';
      if pay->>'contract' is distinct from 'cos-mhelp-field-list-v1' or (pay->'complete') is distinct from 'true'::jsonb
         or jsonb_typeof(recs) is distinct from 'array' or jsonb_array_length(recs) not between 800 and 5000 or coalesce(sha, '') !~ '^[0-9a-f]{64}$' then
        v_hold := 'the answer is not a complete mHelp list';
      end if;
    end if;
  end if;
  if v_hold is not null then
    v_out := jsonb_build_object('status', 'held', 'why', v_hold);
    if not p_dry then update app_private.cos_mhelp_follow_state set last_status = 'held', last_detail = v_out, last_run_at = now() where singleton; end if;
    return v_out;
  end if;

  drop table if exists _mh, _mk, _ms, _mv; -- a second call in the same transaction starts clean
  create temporary table _mh on commit drop as
    select public.cos_read_unit_name(r->>'unitNumber') as key, r->>'productId' as product_id, r->>'unitNumber' as unit_number,
           upper(coalesce(r->>'placement','')) as placement, coalesce(r->>'lifecycle','') as lifecycle, r->>'category' as category
      from jsonb_array_elements(recs) r;
  -- one answer per unit name: Field if any record says Field, flagged if any record is flagged
  create temporary table _mk on commit drop as
    select key, bool_or(placement = 'FIELD') as field, min(unit_number) as unit_number,
           case when bool_or(lifecycle = 'DO_NOT_USE') then 'DO_NOT_USE' when bool_or(lifecycle = 'MISSING') then 'MISSING' else 'UNFLAGGED' end as lifecycle
      from _mh where key is not null group by key;
  create temporary table _ms on commit drop as
    select public.cos_read_unit_name(m.source_label) as key, m.equipment_key, m.source_label, m.canonical_family, m.unit_tag, m.tracker_state
      from public.equipment_master m;
  select count(*) into v_unreadable from _mh where key is null;
  select count(*) into v_gone from app_private.cos_mhelp_field_list f where not exists(select 1 from _mh m where m.product_id = f.mhelp_product_id);
  select count(*) into v_add from _mh m where m.key is not null and not exists(select 1 from _ms s where s.key = m.key);

  -- placement moves, with what Tech Check itself knows kept for 14 days when mHelp has not caught up
  create temporary table _mv on commit drop as
    select s.equipment_key, s.source_label, s.tracker_state as from_state,
           case when k.field then 'field_or_unknown' else 'shop' end as to_state,
           case
             when k.field and exists(select 1 from app_private.techcheck_ticketfree_returns_v1 r where r.returned_key = s.equipment_key and r.state = 'checked_in'
                    and r.received_at > now() - interval '14 days'
                    and not exists(select 1 from app_private.techcheck_transfers t where t.state = 'accepted' and t.updated_at > r.received_at
                          and exists(select 1 from jsonb_array_elements(t.manifest) i where i->>'equipment_key' = s.equipment_key)))
               then 'IT checked it in; mHelp still says Field'
             when not k.field and exists(select 1 from public.unit_registry u where u.equipment_type = s.canonical_family and u.unit_tag = s.unit_tag
                    and u.lifecycle_status = 'deployed' and u.updated_at > now() - interval '14 days')
               then 'Installed in a swap; mHelp still says Shop'
           end as kept
      from _ms s join _mk k on k.key = s.key
     where s.tracker_state is distinct from 'retired'
       and coalesce(s.tracker_state, '') is distinct from case when k.field then 'field_or_unknown' else 'shop' end;
  select count(*) into v_place from _mv where kept is null;
  select coalesce(jsonb_agg(jsonb_build_object('unit', source_label, 'kept', kept) order by source_label), '[]') into v_kept from _mv where kept is not null;
  select coalesce(jsonb_agg(jsonb_build_object('unit', source_label, 'from', from_state, 'to', to_state) order by source_label), '[]') into v_changes from _mv where kept is null;

  v_out := jsonb_build_object('mhelp_rows', jsonb_array_length(recs), 'unreadable', v_unreadable, 'placement_changes', v_place,
    'added', v_add, 'dropped_from_mhelp', v_gone, 'changes', v_changes, 'kept', v_kept, 'sha', left(sha, 12));
  if v_unreadable > 10 or v_place > 40 or v_add > 40 or v_gone > 40 then
    v_out := v_out || jsonb_build_object('status', 'held', 'why', 'one run would change too much; a person should look first');
    if not p_dry then update app_private.cos_mhelp_follow_state set last_status = 'held', last_detail = v_out, last_run_at = now() where singleton; end if;
    return v_out;
  end if;
  if p_dry then return v_out || jsonb_build_object('status', 'dry run, nothing written'); end if;

  perform public.cos_mhelp_field_list_save(recs, sha);
  delete from app_private.cos_mhelp_field_list f where f.source_sha256 is distinct from sha;

  insert into app_private.cos_mhelp_follow_log(equipment_key, source_label, change, from_value, to_value)
    select 'mhelp:' || m.product_id, m.unit_number, 'added', null, case when m.placement = 'FIELD' then 'field_or_unknown' else 'shop' end
      from _mh m where m.key is not null and not exists(select 1 from _ms s where s.key = m.key);
  insert into public.equipment_master(equipment_key, unit_tag, source_family, canonical_family, workflow_type, source_label,
      tracker_state, source_file, source_page, imported_at, updated_at)
    select 'mhelp:' || m.product_id, split_part(m.key, '|', 2), m.category, f.canonical_family, f.workflow_type, m.unit_number,
           case when m.placement = 'FIELD' then 'field_or_unknown' else 'shop' end, 'mHelp equipment list', 0, now(), now()
      from _mh m left join lateral public.cos_family_for(m.key) f on true
     where m.key is not null and not exists(select 1 from _ms s where s.key = m.key)
    on conflict (equipment_key) do nothing;

  insert into app_private.cos_mhelp_follow_log(equipment_key, source_label, change, from_value, to_value)
    select equipment_key, source_label, 'placement', from_state, to_state from _mv where kept is null;
  update public.equipment_master em set tracker_state = v.to_state, updated_at = now()
    from _mv v where v.kept is null and em.equipment_key = v.equipment_key;

  delete from app_private.techcheck_equipment_mhelp where true;
  insert into app_private.techcheck_equipment_mhelp(equipment_key, on_mhelp, lifecycle, placement, unit_number)
    select m.equipment_key, case when x.key is null then null else k.key is not null end, k.lifecycle,
           case when k.key is null then null when k.field then 'FIELD' else 'SHOP' end, k.unit_number
      from public.equipment_master m
      cross join lateral (select public.cos_read_unit_name(m.source_label) as key) x
      left join _mk k on k.key = x.key;

  v_out := v_out || jsonb_build_object('status', 'applied');
  update app_private.cos_mhelp_follow_state set applied_sha = sha, applied_at = now(), last_status = 'applied', last_detail = v_out - 'changes' - 'kept', last_run_at = now() where singleton;
  return v_out;
end $function$;
revoke all on function public.cos_mhelp_follow_fire_v1() from public, anon, authenticated;
revoke all on function public.cos_mhelp_follow_apply_v1(bigint, boolean) from public, anon, authenticated;
grant execute on function public.cos_mhelp_follow_fire_v1() to service_role;
grant execute on function public.cos_mhelp_follow_apply_v1(bigint, boolean) to service_role;

-- The hold: an anchored edit of the live text (md5 744beb31b9633aa221f32d8c65318804), two new lines in front.
do $edit$
declare v_src text; v_new text; v_anchor text := E'\n select case\n when e.tracker_state is distinct from ''shop'' then ''Not recorded in Shop''';
begin
  select p.prosrc into v_src from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app_private' and p.proname = 'techcheck_transfer_custody_hold_v1';
  if position('techcheck_equipment_mhelp' in v_src) > 0 then return; end if;
  if md5(v_src) <> '744beb31b9633aa221f32d8c65318804' or (length(v_src) - length(replace(v_src, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'techcheck_transfer_custody_hold_v1 is not the text this change was written against. Nothing changed.';
  end if;
  v_new := replace(v_src, v_anchor, E'\n select case\n'
    || E' when exists(select 1 from app_private.techcheck_equipment_mhelp f where f.equipment_key=e.equipment_key and f.lifecycle in (''DO_NOT_USE'',''MISSING'')) then (select ''Marked ''||replace(f.lifecycle,''_'','' '')||'' in mHelp'' from app_private.techcheck_equipment_mhelp f where f.equipment_key=e.equipment_key)\n'
    || E' when exists(select 1 from app_private.techcheck_equipment_mhelp f where f.equipment_key=e.equipment_key and f.on_mhelp is false) then ''Not on the mHelp equipment list''\n'
    || E' when e.tracker_state is distinct from ''shop'' then ''Not recorded in Shop''');
  execute 'create or replace function app_private.techcheck_transfer_custody_hold_v1(p_key text) returns text language sql stable security definer set search_path to '''' as $body$' || v_new || '$body$';
end $edit$;

-- Schedule (free minutes; the Operations inventory sync runs at 5,20,35,50):
select cron.schedule('cos-mhelp-follow-fire', '14,44 * * * *', $cron$select public.cos_mhelp_follow_fire_v1();$cron$)
 where not exists(select 1 from cron.job where jobname = 'cos-mhelp-follow-fire');
select cron.schedule('cos-mhelp-follow-apply', '16,46 * * * *', $cron$select public.cos_mhelp_follow_apply_v1();$cron$)
 where not exists(select 1 from cron.job where jobname = 'cos-mhelp-follow-apply');

-- Check: select last_status, last_detail, applied_at from app_private.cos_mhelp_follow_state;
--        select * from app_private.cos_mhelp_follow_log order by id desc limit 50;
-- Try without writing: select public.cos_mhelp_follow_apply_v1(null, true);
--
-- Rollback:
--   select cron.unschedule('cos-mhelp-follow-fire'); select cron.unschedule('cos-mhelp-follow-apply');
--   re-create app_private.techcheck_transfer_custody_hold_v1 from techcheck-truck-extras-v1.sql (md5 744beb31b9633aa221f32d8c65318804);
--   drop function public.cos_mhelp_follow_apply_v1(bigint, boolean); drop function public.cos_mhelp_follow_fire_v1();
--   drop table app_private.techcheck_equipment_mhelp, app_private.cos_mhelp_follow_state, app_private.cos_mhelp_follow_log;
--   placement changes it made are listed in cos_mhelp_follow_log (from_value is the old state).
