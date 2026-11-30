-- r5 §8 / §14.4-14.5: the Daily Signal Check and its read-only imports (InHand router status, mHelp placement,
-- Watchful last events). Every import keeps only the allowed columns (§14.4a); serial-shaped and IP values are never
-- stored, staging included; rows are rejected and listed by row number and reason only, never with their values.
-- The check only writes its own run rows. It never changes a unit, never sends anything, and never says "Offline".

-- ---------------------------------------------------------------- name scrubbing (§14.4a rules a and b, plus IPv4)
create or replace function app_private.ws_serial_shaped(t text) returns boolean
language sql immutable as $$
  select t is not null and (regexp_replace(t, '[\s-]', '', 'g') ~ '^[A-Za-z]{2,}[0-9]{10,}$' or t ~ '[0-9]{10,}')
$$;
create or replace function app_private.ws_has_ipv4(t text) returns boolean
language sql immutable as $$
  select t is not null and t ~ '(^|[^0-9.])(25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])(\.(25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])){3}($|[^0-9.])'
$$;
-- a name COS may keep: trimmed, at most 120 characters, and not serial-, token-, URL- or credential-shaped
create or replace function app_private.ws_clean_name(t text) returns text
language sql immutable as $$
  select case when t is null or btrim(t) = '' then null
              when app_private.ws_serial_shaped(t) or t ~ '://' or app_private.ws_secret_reason(t) is not null or char_length(btrim(t)) > 120 then null
              else btrim(t) end
$$;
-- a column name that may go into the import log; anything odd is logged as "(unreadable column name)"
create or replace function app_private.ws_clean_column(t text) returns text
language sql immutable as $$
  select case when t ~ '^[A-Za-z][A-Za-z0-9 _./()#-]{0,39}$' and not app_private.ws_serial_shaped(t) then lower(btrim(t))
              else '(unreadable column name)' end
$$;
-- lower-case keys of a row, so headers match the allowlist case-insensitively
create or replace function app_private.ws_lower_keys(r jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_object_agg(lower(btrim(k)), v), '{}'::jsonb) from jsonb_each(case when jsonb_typeof(r) = 'object' then r else '{}'::jsonb end) e(k, v)
$$;
create or replace function app_private.ws_try_time(t text) returns timestamptz
language plpgsql immutable as $$
begin
  if t is null or btrim(t) = '' then return null; end if;
  return t::timestamptz;
exception when others then return null;
end $$;

-- ---------------------------------------------------------------- tables
alter table app_private.ws_unit_placement drop constraint if exists ws_unit_placement_placement_check;
alter table app_private.ws_unit_placement
  add constraint ws_unit_placement_placement_check check (placement in ('field','shop','test','burn_in','archived','unknown')),
  add column read_at timestamptz;        -- when mHelp's placement was read (null = set by a person; set_at counts)

create table app_private.ws_signal_imports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('inhand','placement')),
  source text not null check (source in ('csv','api')),
  read_at timestamptz not null,
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by uuid, imported_at timestamptz not null default now(),
  row_count int not null default 0, matched_count int not null default 0, unmatched_count int not null default 0, rejected_count int not null default 0,
  dropped_column_names text[] not null default '{}',
  unique (kind, source, read_at, file_sha256)
);
alter table app_private.ws_event_imports
  add column file_sha256 text check (file_sha256 ~ '^[0-9a-f]{64}$'),
  add column rejected_count int not null default 0,
  add column dropped_column_names text[] not null default '{}';
create unique index ws_event_imports_idem on app_private.ws_event_imports (source, read_at, file_sha256) where file_sha256 is not null;
alter table app_private.ws_camera_last_events add column health_probe text check (health_probe in ('ok','failing','unknown'));

-- rejected rows: the row number and a fixed reason only, never a value from the row
create table app_private.ws_import_rejects (
  id bigint generated always as identity primary key,
  import_kind text not null check (import_kind in ('inhand','placement','watchful')),
  import_id uuid not null,
  row_no int not null,
  reason text not null check (reason in ('serial-shaped name','contains an IP address','no router or unit name','no camera name','no unit name','unknown placement'))
);

-- InHand staging: only the §14.4a columns exist
create table app_private.ws_inhand_rows (
  id bigint generated always as identity primary key,
  import_id uuid not null references app_private.ws_signal_imports(id),
  row_no int not null,
  router_name text, unit_name text,
  connection_state text not null check (connection_state in ('connected','not_connected','unknown')),
  last_seen_at timestamptz, read_at timestamptz not null,
  unit_key text,                                  -- matched by unit name at import (the router map is applied at check time)
  check (router_name is not null or unit_name is not null)
);
create index on app_private.ws_inhand_rows (unit_key, read_at desc);
create index on app_private.ws_inhand_rows (router_name, read_at desc);

create table app_private.ws_router_unit_map (
  router_name text primary key,
  unit_key text not null,
  mapped_by uuid, mapped_at timestamptz not null default now()
);

create table app_private.ws_daily_check_runs (
  id uuid primary key default gen_random_uuid(),
  run_at timestamptz not null,
  started_by uuid,                                -- null = the scheduled run
  inhand_read_at timestamptz, watchful_read_at timestamptz, mhelp_read_at timestamptz,
  status text not null check (status in ('ok','partial','failed')),
  summary jsonb not null default '{}'::jsonb,
  notes text
);
create table app_private.ws_daily_check_units (
  run_id uuid not null references app_private.ws_daily_check_runs(id),
  unit_key text not null,
  unit_name text, site_name text,
  placement text not null check (placement in ('field','shop','test','burn_in','archived','unknown')),
  bucket text not null check (bucket in ('X','D','A','B','C','E')),
  reason text not null,
  router_state text, router_read_at timestamptz,
  cameras_total int not null default 0, cameras_silent int not null default 0, cameras_unknown int not null default 0, cameras_pending int not null default 0,
  changed_since_prev text not null check (changed_since_prev in ('new','cleared','same')),
  primary key (run_id, unit_key)
);
create table app_private.ws_daily_check_cameras (
  run_id uuid not null references app_private.ws_daily_check_runs(id),
  unit_camera_id uuid not null references app_private.ws_unit_cameras(id),
  unit_key text not null,
  camera_name text not null,
  last_event_at timestamptz,
  last_event_source text check (last_event_source in ('watchful','walk_test')),
  days_quiet numeric,
  health_probe text not null check (health_probe in ('ok','failing','unknown')),
  state text not null check (state in ('ok','pending','not_reaching','never_sent','unknown','excluded')),
  state_note text,
  going_quiet_soon boolean not null default false,
  changed_since_prev text not null check (changed_since_prev in ('new','cleared','same')),
  primary key (run_id, unit_camera_id)
);
-- acknowledgements carry over until the item clears; they never hide it
create table app_private.ws_signal_acks (
  id uuid primary key default gen_random_uuid(),
  unit_key text not null,
  unit_camera_id uuid references app_private.ws_unit_cameras(id),
  note text not null check (char_length(note) between 1 and 500),
  ack_by uuid not null, ack_at timestamptz not null default now(),
  cleared_at timestamptz, cleared_run uuid references app_private.ws_daily_check_runs(id)
);
create trigger ws_sec_signal_acks before insert or update on app_private.ws_signal_acks for each row
  execute function app_private.ws_trg_reject_secrets('note');
create trigger ws_sec_router_map before insert or update on app_private.ws_router_unit_map for each row
  execute function app_private.ws_trg_reject_secrets('router_name','unit_key');
create trigger ws_audit_router_map after insert or update or delete on app_private.ws_router_unit_map
  for each row execute function app_private.ws_trg_row_audit();
-- staging rows are never edited
create trigger ws_inhand_rows_immutable before update or delete on app_private.ws_inhand_rows
  for each row execute function app_private.ws_trg_audit_immutable();
-- belt and braces: no serial-shaped or IP value can reach a name column, whatever writes it
create or replace function app_private.ws_trg_no_serial_names() returns trigger language plpgsql as $$
declare c text; j jsonb := to_jsonb(new);
begin
  foreach c in array tg_argv loop
    if app_private.ws_serial_shaped(j->>c) or app_private.ws_has_ipv4(j->>c) then
      raise exception 'Refused: "%" looks like a serial number or an IP address. COS never stores those.', c using errcode = '22023';
    end if;
  end loop;
  return new;
end $$;
create trigger ws_names_inhand before insert on app_private.ws_inhand_rows for each row
  execute function app_private.ws_trg_no_serial_names('router_name','unit_name');
create trigger ws_names_router_map before insert or update on app_private.ws_router_unit_map for each row
  execute function app_private.ws_trg_no_serial_names('router_name','unit_key');
create trigger ws_names_last_events before insert or update on app_private.ws_camera_last_events for each row
  execute function app_private.ws_trg_no_serial_names('raw_site','raw_unit','raw_camera');
create trigger ws_names_name_map before insert or update on app_private.ws_camera_name_mappings for each row
  execute function app_private.ws_trg_no_serial_names('raw_site','raw_unit','raw_camera');
create trigger ws_names_unit_cameras before insert or update on app_private.ws_unit_cameras for each row
  execute function app_private.ws_trg_no_serial_names('unit_key','unit_label','site_name','camera_name','watchful_feed_name');

-- ---------------------------------------------------------------- unit names COS knows (for matching by name)
create or replace function app_private.ws_unit_for_name(p_name text) returns text
language sql stable security definer set search_path = app_private, public, pg_temp as $$
  select k from (
    select unit_key k, unit_key n from app_private.ws_unit_setup union all select unit_key, unit_label from app_private.ws_unit_setup
    union all select unit_key, unit_key from app_private.ws_unit_cameras union all select unit_key, unit_label from app_private.ws_unit_cameras
    union all select unit_key, unit_key from app_private.ws_unit_placement union all select unit_key, unit_key from app_private.ws_router_unit_map) x
  where p_name is not null and n is not null and (upper(regexp_replace(btrim(n), '\s+', ' ', 'g')) = upper(regexp_replace(btrim(p_name), '\s+', ' ', 'g')))
  limit 1
$$;

create or replace function app_private.ws_clean_dropped(p_rows jsonb, p_allowed text[], p_dropped text[]) returns text[]
language sql immutable as $$
  select coalesce(array_agg(distinct c order by c), '{}') from (
    select app_private.ws_clean_column(k) c from jsonb_array_elements(p_rows) r, jsonb_object_keys(case when jsonb_typeof(r) = 'object' then r else '{}'::jsonb end) k
    where not (lower(btrim(k)) = any(p_allowed))
    union select app_private.ws_clean_column(d) from unnest(coalesce(p_dropped, '{}')) d) x
$$;

-- ---------------------------------------------------------------- InHand import (§14.4a)
create or replace function app_private.ws_signal_import_inhand(p_actor uuid, p_source text, p_read_at timestamptz, p_sha256 text,
  p_rows jsonb, p_dropped text[])
returns jsonb language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare allowed text[] := array['router_name','unit_name','connection_state','last_seen_at','read_at'];
        imp uuid; r jsonb; n int; rn text; un text; st text; bad text; rows_ int := 0; rej int := 0; matched int := 0; existing app_private.ws_signal_imports;
begin
  if p_read_at is null or p_read_at > now() + interval '5 minutes' then raise exception 'Enter when the InHand list was read (not in the future).'; end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'The file fingerprint is missing.'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The file has no rows.'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Import at most 5,000 rows at a time.'; end if;
  select * into existing from app_private.ws_signal_imports where kind = 'inhand' and source = p_source and read_at = p_read_at and file_sha256 = p_sha256;
  if existing.id is not null then   -- idempotent on (source, read_at, sha256)
    return jsonb_build_object('import', existing.id, 'rows', existing.row_count, 'matched', existing.matched_count,
      'unmatched', existing.unmatched_count, 'rejected', existing.rejected_count, 'dropped', to_jsonb(existing.dropped_column_names), 'repeat', true);
  end if;
  insert into app_private.ws_signal_imports(kind, source, read_at, file_sha256, uploaded_by, dropped_column_names)
  values ('inhand', p_source, p_read_at, p_sha256, p_actor, app_private.ws_clean_dropped(p_rows, allowed, p_dropped)) returning id into imp;
  for r, n in select app_private.ws_lower_keys(x), o from jsonb_array_elements(p_rows) with ordinality t(x, o) loop
    rows_ := rows_ + 1; bad := null;
    if exists (select 1 from unnest(allowed) a where app_private.ws_has_ipv4(r->>a)) then bad := 'contains an IP address';
    else
      rn := app_private.ws_clean_name(r->>'router_name'); un := app_private.ws_clean_name(r->>'unit_name');
      if rn is null and un is null then
        bad := case when app_private.ws_serial_shaped(r->>'router_name') or app_private.ws_serial_shaped(r->>'unit_name') then 'serial-shaped name'
                    else 'no router or unit name' end;
      end if;
    end if;
    if bad is not null then
      rej := rej + 1; insert into app_private.ws_import_rejects(import_kind, import_id, row_no, reason) values ('inhand', imp, n, bad); continue;
    end if;
    st := lower(btrim(coalesce(r->>'connection_state', '')));
    st := case when st in ('connected','not_connected') then st else 'unknown' end;
    insert into app_private.ws_inhand_rows(import_id, row_no, router_name, unit_name, connection_state, last_seen_at, read_at, unit_key)
    values (imp, n, rn, un, st, app_private.ws_try_time(r->>'last_seen_at'), coalesce(app_private.ws_try_time(r->>'read_at'), p_read_at),
            coalesce((select unit_key from app_private.ws_router_unit_map where router_name = rn), app_private.ws_unit_for_name(un)));
  end loop;
  select count(*) filter (where unit_key is not null) into matched from app_private.ws_inhand_rows where import_id = imp;
  update app_private.ws_signal_imports set row_count = rows_, rejected_count = rej, matched_count = matched,
         unmatched_count = rows_ - rej - matched where id = imp;
  perform app_private.ws_audit('inhand_import', 'signal_import', imp::text, null,
    jsonb_build_object('source', p_source, 'rows', rows_, 'matched', matched, 'rejected', rej), null);
  return (select jsonb_build_object('import', id, 'rows', row_count, 'matched', matched_count, 'unmatched', unmatched_count,
            'rejected', rejected_count, 'dropped', to_jsonb(dropped_column_names), 'repeat', false) from app_private.ws_signal_imports where id = imp);
end $$;

-- ---------------------------------------------------------------- mHelp placement import
create or replace function app_private.ws_signal_import_placement(p_actor uuid, p_source text, p_read_at timestamptz, p_sha256 text,
  p_rows jsonb, p_dropped text[])
returns jsonb language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare allowed text[] := array['unit_name','placement','read_at'];
        imp uuid; r jsonb; n int; un text; pl text; k text; bad text; rows_ int := 0; rej int := 0; matched int := 0; existing app_private.ws_signal_imports;
begin
  if p_read_at is null or p_read_at > now() + interval '5 minutes' then raise exception 'Enter when mHelp was read (not in the future).'; end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'The file fingerprint is missing.'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The file has no rows.'; end if;
  select * into existing from app_private.ws_signal_imports where kind = 'placement' and source = p_source and read_at = p_read_at and file_sha256 = p_sha256;
  if existing.id is not null then
    return jsonb_build_object('import', existing.id, 'rows', existing.row_count, 'matched', existing.matched_count, 'unmatched', existing.unmatched_count,
      'rejected', existing.rejected_count, 'dropped', to_jsonb(existing.dropped_column_names), 'repeat', true);
  end if;
  insert into app_private.ws_signal_imports(kind, source, read_at, file_sha256, uploaded_by, dropped_column_names)
  values ('placement', p_source, p_read_at, p_sha256, p_actor, app_private.ws_clean_dropped(p_rows, allowed, p_dropped)) returning id into imp;
  for r, n in select app_private.ws_lower_keys(x), o from jsonb_array_elements(p_rows) with ordinality t(x, o) loop
    rows_ := rows_ + 1; bad := null;
    un := app_private.ws_clean_name(r->>'unit_name');
    pl := replace(replace(lower(btrim(coalesce(r->>'placement', ''))), '-', '_'), ' ', '_');
    if exists (select 1 from unnest(allowed) a where app_private.ws_has_ipv4(r->>a)) then bad := 'contains an IP address';
    elsif un is null then bad := case when app_private.ws_serial_shaped(r->>'unit_name') then 'serial-shaped name' else 'no unit name' end;
    elsif pl not in ('field','shop','test','burn_in','burnin','archived') then bad := 'unknown placement';
    end if;
    if bad is not null then
      rej := rej + 1; insert into app_private.ws_import_rejects(import_kind, import_id, row_no, reason) values ('placement', imp, n, bad); continue;
    end if;
    k := app_private.ws_unit_for_name(un);
    if k is null then continue; end if;
    matched := matched + 1;
    insert into app_private.ws_unit_placement(unit_key, placement, set_by, set_at, read_at)
    values (k, case when pl = 'burnin' then 'burn_in' else pl end, p_actor, now(), coalesce(app_private.ws_try_time(r->>'read_at'), p_read_at))
    on conflict (unit_key) do update set placement = excluded.placement, set_by = excluded.set_by, set_at = excluded.set_at, read_at = excluded.read_at
      where app_private.ws_unit_placement.read_at is null or app_private.ws_unit_placement.read_at <= excluded.read_at;
  end loop;
  update app_private.ws_signal_imports set row_count = rows_, rejected_count = rej, matched_count = matched, unmatched_count = rows_ - rej - matched where id = imp;
  perform app_private.ws_audit('placement_import', 'signal_import', imp::text, null,
    jsonb_build_object('source', p_source, 'rows', rows_, 'matched', matched, 'rejected', rej), null);
  return (select jsonb_build_object('import', id, 'rows', row_count, 'matched', matched_count, 'unmatched', unmatched_count,
            'rejected', rejected_count, 'dropped', to_jsonb(dropped_column_names), 'repeat', false) from app_private.ws_signal_imports where id = imp);
end $$;

-- ---------------------------------------------------------------- Watchful import, scrubbed (§14.4a last paragraph)
-- Header aliases: site|site_name, unit|unit_name|feed|feed_name, camera|camera_name, last_event_at|last_event|last event,
-- health_probe|health, read_at. Everything else (IP, URL, serial, anything) is dropped before any write.
create or replace function app_private.ws_watchful_row(r jsonb) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'site', coalesce(r->>'site', r->>'site_name'), 'unit', coalesce(r->>'unit', r->>'unit_name', r->>'feed', r->>'feed_name'),
    'camera', coalesce(r->>'camera', r->>'camera_name'), 'last_event_at', coalesce(r->>'last_event_at', r->>'last_event', r->>'last event'),
    'health_probe', coalesce(r->>'health_probe', r->>'health'), 'read_at', r->>'read_at')
$$;

create or replace function app_private.ws_signal_import_watchful(p_actor uuid, p_source text, p_read_at timestamptz, p_sha256 text,
  p_rows jsonb, p_dropped text[])
returns jsonb language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare allowed text[] := array['site','site_name','unit','unit_name','feed','feed_name','camera','camera_name','last_event_at','last_event','last event','health_probe','health','read_at'];
        imp uuid; r jsonb; n int; site text; unit_ text; cam text; hp text; bad text; rows_ int := 0; rej int := 0; matched int; existing app_private.ws_event_imports;
begin
  if p_read_at is null or p_read_at > now() + interval '5 minutes' then raise exception 'Enter when the Watchful list was read (not in the future).'; end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'The file fingerprint is missing.'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The file has no rows.'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Import at most 5,000 rows at a time.'; end if;
  select * into existing from app_private.ws_event_imports where source = p_source and read_at = p_read_at and file_sha256 = p_sha256;
  if existing.id is not null then
    return jsonb_build_object('import', existing.id, 'rows', existing.row_count, 'matched', existing.matched_count, 'unmatched', existing.unmatched_count,
      'rejected', existing.rejected_count, 'dropped', to_jsonb(existing.dropped_column_names), 'repeat', true);
  end if;
  insert into app_private.ws_event_imports(source, uploaded_by, read_at, file_sha256, dropped_column_names)
  values (p_source, p_actor, p_read_at, p_sha256, app_private.ws_clean_dropped(p_rows, allowed, p_dropped)) returning id into imp;
  for r, n in select app_private.ws_watchful_row(app_private.ws_lower_keys(x)), o from jsonb_array_elements(p_rows) with ordinality t(x, o) loop
    rows_ := rows_ + 1; bad := null;
    if app_private.ws_has_ipv4(r->>'site') or app_private.ws_has_ipv4(r->>'unit') or app_private.ws_has_ipv4(r->>'camera')
       or app_private.ws_has_ipv4(r->>'last_event_at') or app_private.ws_has_ipv4(r->>'health_probe') or app_private.ws_has_ipv4(r->>'read_at') then
      bad := 'contains an IP address';
    else
      cam := app_private.ws_clean_name(r->>'camera');
      if cam is null then bad := case when app_private.ws_serial_shaped(r->>'camera') then 'serial-shaped name' else 'no camera name' end; end if;
    end if;
    if bad is not null then
      rej := rej + 1; insert into app_private.ws_import_rejects(import_kind, import_id, row_no, reason) values ('watchful', imp, n, bad); continue;
    end if;
    site := coalesce(app_private.ws_clean_name(r->>'site'), ''); unit_ := coalesce(app_private.ws_clean_name(r->>'unit'), '');
    hp := lower(btrim(coalesce(r->>'health_probe', '')));
    hp := case when hp in ('ok','failing','unknown') then hp when hp in ('fail','failed','no response','a task was canceled') then 'failing' else null end;
    insert into app_private.ws_camera_last_events(unit_camera_id, import_id, raw_site, raw_unit, raw_camera, last_event_at, read_at, health_probe)
    select coalesce(mp.unit_camera_id, direct.id), imp, site, unit_, cam, app_private.ws_try_time(r->>'last_event_at'),
           coalesce(app_private.ws_try_time(r->>'read_at'), p_read_at), hp
    from (select 1) one
    left join app_private.ws_camera_name_mappings mp on mp.raw_site = site and mp.raw_unit = unit_ and mp.raw_camera = cam
    left join lateral (
      select uc.id from app_private.ws_unit_cameras uc left join app_private.ws_unit_setup us on us.unit_key = uc.unit_key
      where not uc.retired
        and (unit_ = '' or lower(unit_) in (lower(uc.unit_key), lower(coalesce(us.unit_label, uc.unit_label, ''))))
        and lower(cam) in (lower(uc.camera_name), lower(coalesce(uc.watchful_feed_name, '')))
        and (unit_ <> '' or lower(site) = lower(coalesce(us.site_name, uc.site_name, '')))
      limit 1) direct on true;
  end loop;
  select count(unit_camera_id) into matched from app_private.ws_camera_last_events where import_id = imp;
  update app_private.ws_event_imports set row_count = rows_, matched_count = matched, rejected_count = rej,
         unmatched_count = rows_ - rej - matched where id = imp;
  perform app_private.ws_audit('event_import', 'event_import', imp::text, null,
    jsonb_build_object('source', p_source, 'rows', rows_, 'matched', matched, 'rejected', rej), null);
  perform app_private.ws_refresh_alerts(greatest(now(), p_read_at));
  return (select jsonb_build_object('import', id, 'rows', row_count, 'matched', matched_count, 'unmatched', unmatched_count,
            'rejected', rejected_count, 'dropped', to_jsonb(dropped_column_names), 'repeat', false) from app_private.ws_event_imports where id = imp);
end $$;

create or replace function app_private.ws_signal_map_router(p_router text, p_unit text)
returns void language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('it','owner'); rn text := app_private.ws_clean_name(p_router); k text := upper(btrim(p_unit));
begin
  if rn is null then raise exception 'That router name cannot be used: it is empty or looks like a serial number. Rename the router in InHand to the unit name, or have the reader send the unit name.'; end if;
  if coalesce(k, '') = '' or app_private.ws_serial_shaped(k) then raise exception 'Pick the unit.'; end if;
  insert into app_private.ws_router_unit_map(router_name, unit_key, mapped_by) values (rn, k, me)
  on conflict (router_name) do update set unit_key = excluded.unit_key, mapped_by = me, mapped_at = now();
end $$;

-- ---------------------------------------------------------------- the Daily Signal Check (§14.5)
create or replace function app_private.ws_unit_live_days(p_unit text, p_at timestamptz) returns numeric
language sql stable as $$
  -- days since the office sign-off of the unit's first Signal Job. A unit with no sign-off, or whose
  -- first record is a Backfill (a recommission), is a legacy unit: it counts as live for longer than any N.
  select case
    when not exists (select 1 from app_private.ws_installs where unit_key = p_unit and status = 'live' and office_signed_at <= p_at) then 1e6
    when exists (select 1 from app_private.ws_installs where unit_key = p_unit and status = 'live'
                 and (trigger_type = 'backfill' or (trigger_type is null and kind = 'recommission'))) then 1e6
    else extract(epoch from p_at - (select min(office_signed_at) from app_private.ws_installs where unit_key = p_unit and status = 'live')) / 86400.0 end
$$;

-- the latest step-8 walk-test alert time for a current camera (from the unit's live jobs)
create or replace function app_private.ws_walk_alert_time(p_unit_camera uuid, p_at timestamptz) returns timestamptz
language sql stable as $$
  select max(a.watchful_event_time) from app_private.ws_unit_cameras uc
  join app_private.ws_installs i on i.unit_key = uc.unit_key and i.status = 'live'
  join app_private.ws_install_cameras ic on ic.install_id = i.id and ic.position = uc.position
  join app_private.ws_walk_test_attempts a on a.install_camera_id = ic.id
  where uc.id = p_unit_camera and a.event_received and a.alert_id is not null and a.watchful_event_time <= p_at
$$;

create or replace function app_private.ws_signal_daily_check(p_now timestamptz, p_actor uuid)
returns uuid language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare run uuid; prev uuid; u record; c record; n int; sh int; bk text; why text; placement text; place_at timestamptz;
        rt record; ref timestamptz; ref_imp uuid; lr record; walk timestamptz; last_ timestamptz; src text; st text; note_ text; live numeric;
        tot int; silent int; unk int; pend int; failing int; prev_bucket text; prev_state text; site text; soon boolean;
        ih timestamptz; wf timestamptz; mh timestamptz; sh_g int := app_private.ws_setting_for(null, null, 'stale_read_hours');
begin
  select id into prev from app_private.ws_daily_check_runs where run_at < p_now order by run_at desc limit 1;
  select max(read_at) into ih from app_private.ws_signal_imports where kind = 'inhand' and read_at <= p_now;
  select max(read_at) into mh from app_private.ws_signal_imports where kind = 'placement' and read_at <= p_now;
  select max(read_at) into wf from app_private.ws_event_imports where read_at <= p_now;
  insert into app_private.ws_daily_check_runs(run_at, started_by, inhand_read_at, watchful_read_at, mhelp_read_at, status)
  values (p_now, p_actor, ih, wf, mh,
    case when ih is null and wf is null and mh is null then 'failed'
         when ih >= p_now - make_interval(hours => sh_g) and wf >= p_now - make_interval(hours => sh_g) and mh >= p_now - make_interval(hours => sh_g) then 'ok'
         else 'partial' end)
  returning id into run;

  for u in
    select k.unit_key,
           coalesce(us.unit_label, (select max(unit_label) from app_private.ws_unit_cameras x where x.unit_key = k.unit_key), k.unit_key) as unit_name,
           coalesce(us.site_name, (select max(site_name) from app_private.ws_unit_cameras x where x.unit_key = k.unit_key and not x.retired)) as site
    from (select unit_key from app_private.ws_unit_placement union select unit_key from app_private.ws_unit_cameras where not retired
          union select unit_key from app_private.ws_router_unit_map) k
    left join app_private.ws_unit_setup us on us.unit_key = k.unit_key
  loop
    site := u.site;
    n := app_private.ws_setting_for(u.unit_key, site, 'quiet_days');
    sh := app_private.ws_setting_for(u.unit_key, site, 'stale_read_hours');
    select p.placement, coalesce(greatest(p.read_at, p.set_at), p.set_at) into placement, place_at from app_private.ws_unit_placement p where p.unit_key = u.unit_key;
    placement := coalesce(placement, 'unknown');
    bk := null; why := null;
    -- 1. Excluded
    if placement in ('shop','test','burn_in','archived') then
      bk := 'X'; why := 'In the ' || replace(placement, '_', '-') || ': never an outage';
    -- 2. Unknown, unit-level data
    elsif placement = 'unknown' then bk := 'D'; why := 'Placement unknown: no mHelp placement for this unit';
    elsif place_at < p_now - make_interval(hours => sh) then bk := 'D'; why := 'The mHelp placement read is older than ' || sh || ' hours';
    end if;
    -- the unit's router: by the router map, or by the unit name InHand carried
    select r.connection_state, r.read_at into rt from app_private.ws_inhand_rows r
     where r.read_at <= p_now and (r.unit_key = u.unit_key or r.router_name in (select router_name from app_private.ws_router_unit_map where unit_key = u.unit_key))
     order by r.read_at desc, r.id desc limit 1;
    if bk is null then
      if not exists (select 1 from app_private.ws_router_unit_map where unit_key = u.unit_key)
         and not exists (select 1 from app_private.ws_inhand_rows r where r.unit_key = u.unit_key) then
        bk := 'D'; why := 'No InHand router linked to this unit';
      elsif rt.read_at is null then bk := 'D'; why := 'No InHand reading for this unit''s router';
      elsif rt.read_at < p_now - make_interval(hours => sh) then bk := 'D'; why := 'The InHand reading is older than ' || sh || ' hours';
      elsif rt.connection_state = 'unknown' then bk := 'D'; why := 'InHand gave no connection state';
      -- 3. Router not reporting in InHand
      elsif rt.connection_state = 'not_connected' then bk := 'A'; why := 'Router not reporting in InHand at the last reading';
      end if;
    end if;

    -- cameras: quiet days are measured from the site's latest Watchful read, not from now
    -- the latest Watchful export that covered this site: a camera with no row in it is "missing from the export"
    select e.read_at, e.import_id into ref, ref_imp from app_private.ws_camera_last_events e
     where e.read_at <= p_now and (lower(e.raw_site) = lower(coalesce(site, '#none#'))
       or e.unit_camera_id in (select x.id from app_private.ws_unit_cameras x left join app_private.ws_unit_setup y on y.unit_key = x.unit_key
                               where lower(coalesce(y.site_name, x.site_name, x.unit_key)) = lower(coalesce(site, u.unit_key))))
     order by e.read_at desc, e.id desc limit 1;
    live := app_private.ws_unit_live_days(u.unit_key, p_now);
    tot := 0; silent := 0; unk := 0; pend := 0; failing := 0;
    for c in select * from app_private.ws_unit_cameras where unit_key = u.unit_key and not retired and not is_speaker and monitored order by position loop
      tot := tot + 1;
      select e.last_event_at, e.read_at, e.health_probe into lr from app_private.ws_camera_last_events e
       where e.unit_camera_id = c.id and e.read_at <= p_now order by e.read_at desc, e.id desc limit 1;
      walk := app_private.ws_walk_alert_time(c.id, p_now);
      last_ := greatest(lr.last_event_at, walk);
      src := case when last_ is null then null when walk is not null and (lr.last_event_at is null or walk > lr.last_event_at) then 'walk_test' else 'watchful' end;
      note_ := null; soon := false;
      if bk = 'X' then st := 'excluded';
      -- A unit already unknown (no router report, or the unit's own data is missing or stale) does not
      -- judge its cameras. A quiet camera here is not "not reaching Watchful".
      elsif bk in ('A', 'D') then
        st := 'unknown';
        note_ := case when bk = 'A' then 'Router not reporting in InHand: camera not judged'
                      else 'Unit data missing or stale: camera not judged' end;
      elsif ref is null then st := 'unknown'; note_ := 'No Watchful reading for this site yet';
      elsif ref < p_now - make_interval(hours => sh) then st := 'unknown'; note_ := 'The last Watchful reading for this site is older than ' || sh || ' hours';
      elsif lr.read_at is null then st := 'unknown'; note_ := 'Not in the Watchful export, or its name is not matched yet';
      elsif not exists (select 1 from app_private.ws_camera_last_events e where e.import_id = ref_imp and e.unit_camera_id = c.id) then
        st := 'unknown'; note_ := 'Missing from the latest Watchful export';
      elsif last_ is null and live > n then st := 'never_sent'; note_ := 'No event on record';
      elsif last_ is null then st := 'pending'; note_ := 'Pending first event (live ' || floor(live) || ' of ' || n || ' days)';
      elsif ref - last_ > make_interval(days => n) then st := 'not_reaching';
      else st := 'ok'; soon := last_ + make_interval(days => n) <= ref + interval '24 hours';
      end if;
      if st in ('not_reaching','never_sent') then silent := silent + 1; end if;
      if st = 'unknown' then unk := unk + 1; end if;
      if st = 'pending' then pend := pend + 1; end if;
      if st <> 'excluded' and coalesce(lr.health_probe, 'unknown') = 'failing' then failing := failing + 1; end if;
      select x.state into prev_state from app_private.ws_daily_check_cameras x where x.run_id = prev and x.unit_camera_id = c.id;
      insert into app_private.ws_daily_check_cameras(run_id, unit_camera_id, unit_key, camera_name, last_event_at, last_event_source, days_quiet,
             health_probe, state, state_note, going_quiet_soon, changed_since_prev)
      values (run, c.id, u.unit_key, c.camera_name, last_, src,
              case when last_ is not null and ref is not null then round(extract(epoch from ref - last_) / 86400.0, 1) end,
              coalesce(lr.health_probe, 'unknown'), st, note_, soon,
              -- camera-level 'same' isn't a real diff: an A or D camera was not judged
              case when bk in ('A', 'D') then 'same'
                   when st in ('not_reaching','never_sent','unknown') and prev_state is distinct from st then 'new'
                   when st in ('ok','pending','excluded') and prev_state in ('not_reaching','never_sent','unknown') then 'cleared' else 'same' end);
    end loop;
    if bk is null then
      -- 4. B / 5. D (camera-level) / 6. C / 7. E
      if silent > 0 then bk := 'B'; why := silent || ' camera' || case when silent = 1 then '' else 's' end || ' not reaching Watchful';
      elsif tot = 0 then bk := 'D'; why := 'No monitored cameras on file for this unit';
      elsif unk > 0 then bk := 'D'; why := unk || ' camera' || case when unk = 1 then '' else 's' end || ' unknown: no fresh Watchful reading, missing from the export, or not matched';
      elsif failing > 0 then bk := 'C'; why := 'Events arrive, but Watchful''s health probe cannot check ' || failing || ' camera' || case when failing = 1 then '' else 's' end;
      else bk := 'E'; why := case when pend > 0 then 'OK; ' || pend || ' camera' || case when pend = 1 then '' else 's' end || ' pending first event' else 'OK' end;
      end if;
    end if;
    select x.bucket into prev_bucket from app_private.ws_daily_check_units x where x.run_id = prev and x.unit_key = u.unit_key;
    insert into app_private.ws_daily_check_units(run_id, unit_key, unit_name, site_name, placement, bucket, reason, router_state, router_read_at,
           cameras_total, cameras_silent, cameras_unknown, cameras_pending, changed_since_prev)
    values (run, u.unit_key, u.unit_name, site, placement, bk, why, rt.connection_state, rt.read_at, tot, silent, unk, pend,
            case when bk in ('A','B','C','D') and prev_bucket is distinct from bk then 'new'
                 when bk in ('E','X') and prev_bucket in ('A','B','C','D') then 'cleared' else 'same' end);
    rt := null;
  end loop;

  -- an acknowledgement clears with its item; it never hides one
  update app_private.ws_signal_acks a set cleared_at = p_now, cleared_run = run
   where a.cleared_at is null and (
     (a.unit_camera_id is null and exists (select 1 from app_private.ws_daily_check_units x where x.run_id = run and x.unit_key = a.unit_key and x.bucket in ('E','X')))
     or (a.unit_camera_id is not null and exists (select 1 from app_private.ws_daily_check_cameras x where x.run_id = run and x.unit_camera_id = a.unit_camera_id and x.state in ('ok','excluded','pending'))));

  update app_private.ws_daily_check_runs set summary = (
    select jsonb_build_object(
      'E', count(*) filter (where bucket = 'E'), 'A', count(*) filter (where bucket = 'A'), 'B', count(*) filter (where bucket = 'B'),
      'C', count(*) filter (where bucket = 'C'), 'D', count(*) filter (where bucket = 'D'), 'X', count(*) filter (where bucket = 'X'),
      'cameras', (select jsonb_build_object('ok', count(*) filter (where state = 'ok'), 'pending', count(*) filter (where state = 'pending'),
                    'notReaching', count(*) filter (where state in ('not_reaching','never_sent')), 'unknown', count(*) filter (where state = 'unknown'),
                    'excluded', count(*) filter (where state = 'excluded'))
                  from app_private.ws_daily_check_cameras where run_id = run))
    from app_private.ws_daily_check_units where run_id = run)
  where id = run;
  return run;
end $$;

-- The body above is the reviewed one. Applying this file checks that, and fails if a later edit
-- changed the function without changing this fingerprint.
do $$
declare src text := (select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app_private' and p.proname = 'ws_signal_daily_check');
begin
  if src is null or src not like '%Router not reporting in InHand: camera not judged%'
     or src not like '%Unit data missing or stale: camera not judged%' then
    raise exception 'ws_signal_daily_check is missing the A/D unknown-camera branch';
  end if;
  if md5(src) is distinct from '850f617d255f32b7bddbc3b473349806' then
    raise exception 'ws_signal_daily_check md5 % is not the reviewed body', md5(src);
  end if;
end $$;

create or replace function app_private.ws_signal_summary_line(s jsonb) returns text
language sql immutable as $$
  select format('Field units: %s OK / %s router not reporting / %s not reaching Watchful / %s FYI / %s unknown. Excluded: %s. (Cameras: %s OK / %s pending / %s not reaching Watchful / %s unknown)',
    s->>'E', s->>'A', s->>'B', s->>'C', s->>'D', s->>'X',
    s->'cameras'->>'ok', s->'cameras'->>'pending', s->'cameras'->>'notReaching', s->'cameras'->>'unknown')
$$;

create or replace function app_private.ws_signal_ack(p_unit text, p_camera uuid, p_note text)
returns void language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('it','owner');
begin
  if coalesce(btrim(p_note), '') = '' then raise exception 'Say who is on it or what is being done.'; end if;
  insert into app_private.ws_signal_acks(unit_key, unit_camera_id, note, ack_by) values (upper(btrim(p_unit)), p_camera, btrim(p_note), me);
  perform app_private.ws_audit('signal_acknowledged', 'unit', upper(btrim(p_unit)), null, jsonb_build_object('camera', p_camera), p_note, upper(btrim(p_unit)));
end $$;
