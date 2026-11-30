-- r5: what the screens call (public.ws_signal_*_v1), the missed-alarm packet (§7 / S9), and grants.
-- Every public call checks the caller's Tech Check role first. Two calls are for COS's own import service only
-- (service_role): they take the same allowlisted columns as the CSV screens. No call writes to a device or to Watchful.

-- ---------------------------------------------------------------- missed-alarm packet (§7, S9). No send button: export only.
create table app_private.ws_missed_alarm_packets (
  id uuid primary key default gen_random_uuid(),
  unit_key text not null,
  site_name text,
  camera_name text not null,
  nvr_event_time timestamptz not null,     -- the exact time from the NVR, shown in CT
  notes text check (char_length(notes) <= 2000),
  status text not null default 'open' check (status in ('open','closed')),
  created_by uuid not null, created_at timestamptz not null default now(),
  closed_by uuid, closed_at timestamptz
);
create table app_private.ws_packet_files (
  id uuid primary key default gen_random_uuid(),
  packet_id uuid not null references app_private.ws_missed_alarm_packets(id),
  kind text not null check (kind in ('camera_log','event_image')),
  storage_path text not null,
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  redaction_confirmed boolean not null check (redaction_confirmed),
  uploaded_by uuid not null, uploaded_at timestamptz not null default now()
);
create trigger ws_sec_packets before insert or update on app_private.ws_missed_alarm_packets for each row
  execute function app_private.ws_trg_reject_secrets('site_name','camera_name','notes');
create trigger ws_names_packets before insert or update on app_private.ws_missed_alarm_packets for each row
  execute function app_private.ws_trg_no_serial_names('unit_key','site_name','camera_name');
create trigger ws_packet_files_immutable before update or delete on app_private.ws_packet_files
  for each row execute function app_private.ws_trg_audit_immutable();

-- photos: a check's folder (GB-24), or an open packet's folder (r5 S9). Same naming rule: <user>/<folder id>/<sha256>.jpg
create or replace function app_private.ws_file_ok(p_name text, p_writing boolean) returns boolean
language plpgsql stable security definer set search_path = app_private, public, pg_temp as $$
declare r text := app_private.ws_my_role(); chk uuid; st app_private.ws_install_status; pk text;
begin
  if r is null or p_name is null then return false; end if;
  begin chk := split_part(p_name, '/', 2)::uuid; exception when others then return false; end;
  select status into st from app_private.ws_installs where id = chk;
  if st is null then
    select status into pk from app_private.ws_missed_alarm_packets where id = chk;
    if pk is null or r not in ('it','owner') then return false; end if;
    if p_writing then
      return split_part(p_name, '/', 1) = auth.uid()::text and p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f]{64}\.jpg$' and pk = 'open';
    end if;
    return true;
  end if;
  if p_writing then
    return split_part(p_name, '/', 1) = auth.uid()::text and p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f]{64}\.jpg$'
       and st not in ('live','cancelled','closed');
  end if;
  -- reading: hidden photos only for the owner
  return not exists (select 1 from app_private.ws_evidence e where e.storage_path = p_name and e.hidden) or r = 'owner';
end $$;

-- ---------------------------------------------------------------- photos with the "covered" tick
create or replace function app_private.ws_signal_photo(p_check uuid, p_path text, p_kind text, p_covered boolean,
  p_item uuid default null) returns uuid
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare ev uuid;
begin
  if p_path is null then return null; end if;
  if p_covered is not true then
    raise exception 'Before you upload: cover any password, token or IP in the picture, then tick "covered".';
  end if;
  ev := app_private.ws_photo(p_check, p_path, p_kind, p_item);
  update app_private.ws_evidence set redaction_confirmed = true where id = ev and not redaction_confirmed;
  return ev;
end $$;

-- ---------------------------------------------------------------- what the job screens add to GB-24's check JSON
create or replace function app_private.ws_signal_extras(p_check uuid) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare i app_private.ws_installs; r text := app_private.ws_my_role();
begin
  select * into i from app_private.ws_installs where id = p_check;
  if not found then raise exception 'That job was not found.'; end if;
  return jsonb_build_object(
    'trigger', i.trigger_type, 'ticket', i.mhelp_ticket,
    'scope', coalesce((select jsonb_agg(position order by position) from app_private.ws_signal_scope where install_id = p_check), '[]'::jsonb),
    'unitSteps', to_jsonb(app_private.ws_signal_steps_for(p_check, null)),
    'cameraSteps', coalesce((select jsonb_object_agg(c.id, to_jsonb(app_private.ws_signal_steps_for(p_check, c.id)))
                             from app_private.ws_install_cameras c where c.install_id = p_check), '{}'::jsonb),
    'itemSteps', coalesce((select jsonb_object_agg(ii.id, app_private.ws_signal_item_step(ii.template_item_id))
                           from app_private.ws_install_items ii where ii.install_id = p_check
                             and app_private.ws_signal_item_step(ii.template_item_id) is not null), '{}'::jsonb),
    'steps', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'key', s.step_key, 'cameraId', s.install_camera_id, 'result', s.result,
                        'note', s.note, 'by', app_private.ws_name(s.recorded_by), 'at', s.recorded_at, 'supersedes', s.supersedes_id,
                        'photo', (select storage_path from app_private.ws_evidence e where e.id = s.evidence_id and (not e.hidden or r = 'owner')))
                        order by s.recorded_at) from app_private.ws_signal_steps s where s.install_id = p_check), '[]'::jsonb),
    'walk', coalesce((select jsonb_object_agg(c.id, jsonb_build_object('inScope', w.in_scope,
              'alerts', coalesce((select jsonb_agg(jsonb_build_object('no', a.attempt_no, 'alertId', a.alert_id, 'namesOk', a.names_camera_ok))
                                  from app_private.ws_walk_test_attempts a where a.install_camera_id = c.id), '[]'::jsonb)))
              from app_private.ws_install_cameras c join app_private.ws_walk_test_status w on w.install_camera_id = c.id
              where c.install_id = p_check), '{}'::jsonb),
    'evidence', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'path', e.storage_path, 'kind', e.kind, 'sha256', e.sha256,
                  'covered', e.redaction_confirmed, 'officeOk', e.office_redaction_ok_by is not null,
                  'officeOkBy', app_private.ws_name(e.office_redaction_ok_by), 'by', app_private.ws_name(e.uploaded_by), 'at', e.uploaded_at,
                  'item', e.install_item_id, 'attempt', e.walk_test_attempt_id) order by e.uploaded_at)
                  from app_private.ws_evidence e where e.install_id = p_check and (not e.hidden or r = 'owner')), '[]'::jsonb),
    'officeBlockers', coalesce((select jsonb_agg(b) from app_private.ws_signal_blockers(p_check, true) b
                                where b like 'Photo from%'), '[]'::jsonb),
    'walkWindowMin', coalesce((select walk_window_min from app_private.ws_alert_settings where scope = 'global'), 5),
    'assumptions', (select jsonb_object_agg(key, jsonb_build_object('label', label, 'text', text, 'confirmed', confirmed_at is not null))
                    from app_private.ws_signal_assumptions));
end $$;

-- ---------------------------------------------------------------- the job report (S6). Only office-checked photos appear.
create or replace function app_private.ws_signal_report(p_check uuid) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare i app_private.ws_installs; ok_photos jsonb;
begin
  select * into i from app_private.ws_installs where id = p_check;
  if not found then raise exception 'That job was not found.'; end if;
  return jsonb_build_object(
    'job', jsonb_build_object('id', i.id, 'unit', i.unit_label, 'unitKey', i.unit_key, 'site', i.site_name, 'unitType', i.unit_type,
       'trigger', i.trigger_type, 'ticket', i.mhelp_ticket, 'status', i.status, 'statusText', app_private.ws_status_text(i.status),
       'startedBy', app_private.ws_name(i.started_by), 'startedAt', i.started_at,
       'techSignedBy', app_private.ws_name(i.tech_signed_by), 'techSignedAt', i.tech_signed_at,
       'officeSignedBy', app_private.ws_name(i.office_signed_by), 'officeSignedAt', i.office_signed_at,
       'sendingX', i.watchful_sending_x, 'sendingY', i.watchful_sending_y, 'cosCount', i.cos_camera_count,
       'override', i.separation_override_reason),
    'items', coalesce((select jsonb_agg(jsonb_build_object('section', ii.section, 'code', ti.code, 'title', ti.title,
        'step', app_private.ws_signal_item_step(ii.template_item_id), 'result', ii.result, 'value', ii.value, 'reason', ii.reason,
        'by', app_private.ws_name(ii.done_by), 'at', ii.done_at, 'templateVersion', ii.template_version,
        'photos', coalesce((select jsonb_agg(jsonb_build_object('path', e.storage_path, 'sha256', e.sha256)) from app_private.ws_evidence e
                            where e.install_item_id = ii.id and not e.hidden and e.office_redaction_ok_by is not null), '[]'::jsonb))
        order by ii.sort_key) from app_private.ws_install_items ii join app_private.ws_checklist_template_items ti on ti.id = ii.template_item_id
        where ii.install_id = p_check), '[]'::jsonb),
    'steps', coalesce((select jsonb_agg(jsonb_build_object('key', s.step_key, 'camera', c.camera_name, 'result', s.result, 'note', s.note,
        'by', app_private.ws_name(s.recorded_by), 'at', s.recorded_at,
        'photo', (select jsonb_build_object('path', e.storage_path, 'sha256', e.sha256) from app_private.ws_evidence e
                  where e.id = s.evidence_id and not e.hidden and e.office_redaction_ok_by is not null)) order by s.recorded_at)
        from app_private.ws_signal_steps s left join app_private.ws_install_cameras c on c.id = s.install_camera_id where s.install_id = p_check), '[]'::jsonb),
    'walkTests', coalesce((select jsonb_agg(jsonb_build_object('camera', c.camera_name, 'position', c.position, 'attempt', a.attempt_no,
        'received', a.event_received, 'eventTime', a.watchful_event_time, 'alertId', a.alert_id, 'namesOk', a.names_camera_ok,
        'by', app_private.ws_name(a.recorded_by), 'at', a.recorded_at,
        'photo', (select jsonb_build_object('path', e.storage_path, 'sha256', e.sha256) from app_private.ws_evidence e
                  where e.id = a.evidence_id and not e.hidden and e.office_redaction_ok_by is not null)) order by c.position, a.attempt_no)
        from app_private.ws_walk_test_attempts a join app_private.ws_install_cameras c on c.id = a.install_camera_id where c.install_id = p_check), '[]'::jsonb),
    'waivers', coalesce((select jsonb_agg(jsonb_build_object('camera', c.camera_name, 'reason', w.reason, 'by', app_private.ws_name(w.waived_by), 'at', w.waived_at))
        from app_private.ws_walk_test_waivers w join app_private.ws_install_cameras c on c.id = w.install_camera_id where c.install_id = p_check), '[]'::jsonb),
    'photosLeftOut', (select count(*) from app_private.ws_evidence e where e.install_id = p_check and not e.hidden and e.office_redaction_ok_by is null),
    'audit', (select jsonb_build_object('entries', count(*), 'first', min(at), 'last', max(at))
              from app_private.ws_audit_log where entity_id = p_check::text
                 or entity_id in (select id::text from app_private.ws_install_items where install_id = p_check)
                 or entity_id in (select id::text from app_private.ws_install_cameras where install_id = p_check)
                 or entity_id in (select id::text from app_private.ws_signal_steps where install_id = p_check)
                 or entity_id in (select id::text from app_private.ws_evidence where install_id = p_check)),
    'generatedAt', now());
end $$;

-- ---------------------------------------------------------------- public API: jobs
create or replace function public.ws_signal_start_v1(p_unit text, p_label text, p_site text, p_unit_type text,
  p_trigger text, p_ticket text, p_positions int[] default null) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare id_ uuid;
begin
  id_ := app_private.ws_signal_start(p_unit, p_label, p_site, p_unit_type, p_trigger, p_ticket, p_positions);
  return app_private.ws_check_json(id_) || jsonb_build_object('signal', app_private.ws_signal_extras(id_));
end $$;

create or replace function public.ws_signal_check_v1(p_check uuid) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('service','it','owner');
begin return app_private.ws_check_json(p_check) || jsonb_build_object('signal', app_private.ws_signal_extras(p_check)); end $$;

create or replace function public.ws_signal_jobs_v1() returns jsonb
language plpgsql stable security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('service','it','owner'); r text := app_private.ws_my_role();
begin
  return coalesce((select jsonb_agg(app_private.ws_summary_json(i) || jsonb_build_object('trigger', i.trigger_type, 'ticket', i.mhelp_ticket,
            'mine', i.started_by = me or i.tech_signed_by = me) order by i.updated_at desc)
    from (select * from app_private.ws_installs x
          -- a tech sees the jobs they started or worked on; the office sees all
          where r in ('it','owner') or x.started_by = me or x.tech_signed_by = me
             or exists (select 1 from app_private.ws_install_items ii where ii.install_id = x.id and ii.done_by = me)
          order by updated_at desc limit 300) i), '[]'::jsonb);
end $$;

create or replace function public.ws_signal_step_v1(p_check uuid, p_camera uuid, p_key text, p_result text, p_path text,
  p_covered boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('service','it','owner'); ev uuid;
begin
  if p_path is not null then ev := app_private.ws_signal_photo(p_check, p_path, 'signal_step', p_covered); end if;
  perform app_private.ws_signal_record_step(p_check, p_camera, p_key, p_result, ev, p_note);
  return public.ws_signal_check_v1(p_check);
end $$;

create or replace function public.ws_signal_photo_v1(p_item uuid, p_path text, p_covered boolean) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('service','it','owner'); chk uuid; st app_private.ws_install_status; ro boolean;
begin
  select ii.install_id, i.status, ii.reopened into chk, st, ro from app_private.ws_install_items ii join app_private.ws_installs i on i.id = ii.install_id where ii.id = p_item;
  if chk is null then raise exception 'That step was not found.'; end if;
  if st not in ('in_progress','returned') or (st = 'returned' and not ro) then raise exception 'This step is locked. Only steps the office sent back can change.'; end if;
  perform app_private.ws_signal_photo(chk, p_path, 'item', p_covered, p_item);
  return public.ws_signal_check_v1(chk);
end $$;

create or replace function public.ws_signal_test_mode_v1(p_check uuid, p_on boolean, p_path text, p_covered boolean) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('service','it','owner');
begin
  perform app_private.ws_test_mode(p_check, p_on, app_private.ws_signal_photo(p_check, p_path, 'test_mode', p_covered));
  return public.ws_signal_check_v1(p_check);
end $$;

create or replace function public.ws_signal_walk_v1(p_camera uuid, p_received boolean, p_event_time timestamptz, p_path text,
  p_covered boolean, p_alert_id text, p_names_ok boolean) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('service','it','owner'); chk uuid; ev uuid;
begin
  select install_id into chk from app_private.ws_install_cameras where id = p_camera;
  if chk is null then raise exception 'That camera was not found.'; end if;
  if p_received and p_path is null then raise exception 'Attach the Watchful alert screenshot (picture, time and camera name).'; end if;
  if p_path is not null then ev := app_private.ws_signal_photo(chk, p_path, 'walk_test', p_covered); end if;
  perform app_private.ws_signal_walk(p_camera, p_received, p_event_time, ev, p_alert_id, p_names_ok);
  return public.ws_signal_check_v1(chk);
end $$;

create or replace function public.ws_signal_redaction_ok_v1(p_check uuid, p_evidence uuid[]) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
begin perform app_private.ws_signal_redaction_ok(p_check, p_evidence); return public.ws_signal_check_v1(p_check); end $$;

create or replace function public.ws_signal_sign_off_v1(p_check uuid, p_x int, p_y int, p_path text, p_covered boolean, p_override text default null)
returns jsonb language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('it','owner');
begin
  perform app_private.ws_office_sign_off(p_check, p_x, p_y, app_private.ws_signal_photo(p_check, p_path, 'office_count', p_covered), p_override);
  return public.ws_signal_check_v1(p_check);
end $$;

create or replace function public.ws_signal_close_pickup_v1(p_check uuid) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
begin perform app_private.ws_signal_close_pickup(p_check); return public.ws_signal_check_v1(p_check); end $$;

create or replace function public.ws_signal_report_v1(p_check uuid) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('service','it','owner');
begin return app_private.ws_signal_report(p_check); end $$;

-- ---------------------------------------------------------------- public API: Daily Signal Check (S7)
create or replace function app_private.ws_signal_daily_json(p_run uuid) returns jsonb
language sql stable security definer set search_path = app_private, public, pg_temp as $$
  select jsonb_build_object(
    'run', jsonb_build_object('id', r.id, 'at', r.run_at, 'status', r.status, 'inhandReadAt', r.inhand_read_at,
             'watchfulReadAt', r.watchful_read_at, 'mhelpReadAt', r.mhelp_read_at, 'manual', r.started_by is not null,
             'by', app_private.ws_name(r.started_by)),
    'summary', r.summary, 'summaryLine', app_private.ws_signal_summary_line(r.summary),
    'units', coalesce((select jsonb_agg(jsonb_build_object('unitKey', u.unit_key, 'unit', u.unit_name, 'site', u.site_name, 'placement', u.placement,
          'bucket', u.bucket, 'reason', u.reason, 'routerState', u.router_state, 'routerReadAt', u.router_read_at,
          'cameras', u.cameras_total, 'silent', u.cameras_silent, 'unknown', u.cameras_unknown, 'pending', u.cameras_pending, 'changed', u.changed_since_prev,
          'ack', (select jsonb_build_object('note', a.note, 'by', app_private.ws_name(a.ack_by), 'at', a.ack_at) from app_private.ws_signal_acks a
                  where a.unit_key = u.unit_key and a.unit_camera_id is null and a.cleared_at is null order by a.ack_at desc limit 1),
          'cameraRows', coalesce((select jsonb_agg(jsonb_build_object('id', c.unit_camera_id, 'camera', c.camera_name, 'state', c.state, 'note', c.state_note,
                'lastEvent', c.last_event_at, 'source', c.last_event_source, 'daysQuiet', c.days_quiet, 'health', c.health_probe,
                'soon', c.going_quiet_soon, 'changed', c.changed_since_prev,
                'ack', (select jsonb_build_object('note', a.note, 'by', app_private.ws_name(a.ack_by), 'at', a.ack_at) from app_private.ws_signal_acks a
                        where a.unit_camera_id = c.unit_camera_id and a.cleared_at is null order by a.ack_at desc limit 1))
                order by c.camera_name) from app_private.ws_daily_check_cameras c where c.run_id = r.id and c.unit_key = u.unit_key), '[]'::jsonb))
          order by array_position(array['X','D','A','B','C','E'], u.bucket), u.unit_name)
        from app_private.ws_daily_check_units u where u.run_id = r.id), '[]'::jsonb),
    'soon', coalesce((select jsonb_agg(jsonb_build_object('unit', u.unit_name, 'camera', c.camera_name, 'lastEvent', c.last_event_at) order by c.last_event_at)
        from app_private.ws_daily_check_cameras c join app_private.ws_daily_check_units u on u.run_id = c.run_id and u.unit_key = c.unit_key
        where c.run_id = r.id and c.going_quiet_soon), '[]'::jsonb),
    'quietDays', app_private.ws_setting_for(null, null, 'quiet_days'))
  from app_private.ws_daily_check_runs r where r.id = p_run
$$;

create or replace function public.ws_signal_daily_v1(p_run uuid default null) returns jsonb
language plpgsql stable security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('it','owner'); run uuid := p_run;
begin
  if run is null then select id into run from app_private.ws_daily_check_runs order by run_at desc limit 1; end if;
  return jsonb_build_object('me', app_private.ws_me_json(),
    'runs', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'at', run_at, 'status', status) order by run_at desc)
                      from (select * from app_private.ws_daily_check_runs order by run_at desc limit 14) x), '[]'::jsonb),
    'check', case when run is not null then app_private.ws_signal_daily_json(run) end,
    'unmatchedRouters', coalesce((select jsonb_agg(distinct r.router_name) from app_private.ws_inhand_rows r
        where r.import_id = (select id from app_private.ws_signal_imports where kind = 'inhand' order by read_at desc, imported_at desc limit 1)
          and r.unit_key is null and r.router_name is not null
          and not exists (select 1 from app_private.ws_router_unit_map m where m.router_name = r.router_name)), '[]'::jsonb),
    'lastImports', jsonb_build_object(
      'inhand', (select jsonb_build_object('readAt', read_at, 'rows', row_count, 'matched', matched_count, 'unmatched', unmatched_count,
                   'rejected', rejected_count, 'dropped', to_jsonb(dropped_column_names)) from app_private.ws_signal_imports where kind = 'inhand' order by imported_at desc limit 1),
      'placement', (select jsonb_build_object('readAt', read_at, 'rows', row_count, 'matched', matched_count, 'unmatched', unmatched_count,
                   'rejected', rejected_count, 'dropped', to_jsonb(dropped_column_names)) from app_private.ws_signal_imports where kind = 'placement' order by imported_at desc limit 1),
      'watchful', (select jsonb_build_object('readAt', read_at, 'rows', row_count, 'matched', matched_count, 'unmatched', unmatched_count,
                   'rejected', rejected_count, 'dropped', to_jsonb(dropped_column_names)) from app_private.ws_event_imports order by imported_at desc limit 1)));
end $$;

create or replace function public.ws_signal_run_check_v1() returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('it','owner'); run uuid;
begin
  run := app_private.ws_signal_daily_check(now(), me);
  return public.ws_signal_daily_v1(run);
end $$;

create or replace function public.ws_signal_ack_v1(p_unit text, p_camera uuid, p_note text) returns void
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
begin perform app_private.ws_signal_ack(p_unit, p_camera, p_note); end $$;

-- S8: the screens send rows already cut to the allowed columns, plus the names of the columns they dropped
create or replace function public.ws_signal_import_v1(p_kind text, p_read_at timestamptz, p_sha256 text, p_rows jsonb, p_dropped text[] default null)
returns jsonb language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('it','owner');
begin
  return case p_kind
    when 'inhand' then app_private.ws_signal_import_inhand(me, 'csv', p_read_at, p_sha256, p_rows, p_dropped)
    when 'placement' then app_private.ws_signal_import_placement(me, 'csv', p_read_at, p_sha256, p_rows, p_dropped)
    when 'watchful' then app_private.ws_signal_import_watchful(me, 'csv', p_read_at, p_sha256, p_rows, p_dropped)
    else null end;
end $$;

-- GB-24's Watchful CSV import now goes through the same scrubbing (no unscrubbed path is left)
create or replace function public.ws_import_v1(p_source text, p_read_at timestamptz, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('it','owner'); out_ jsonb;
begin
  out_ := app_private.ws_signal_import_watchful(me, case when p_source = 'api' then 'api' else 'csv' end, p_read_at,
            encode(sha256(convert_to(p_rows::text, 'UTF8')), 'hex'), p_rows, null);
  return jsonb_build_object('rows', out_->'rows', 'matched', out_->'matched', 'unmatched', out_->'unmatched', 'rejected', out_->'rejected');
end $$;

create or replace function public.ws_signal_map_router_v1(p_router text, p_unit text) returns void
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
begin perform app_private.ws_signal_map_router(p_router, p_unit); end $$;

-- ---------------------------------------------------------------- settings (S10) and the things to confirm
create or replace function public.ws_signal_settings_v1() returns jsonb
language plpgsql stable security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('it','owner');
begin
  return jsonb_build_object('me', app_private.ws_me_json(),
    'global', (select jsonb_build_object('quietDays', coalesce(quiet_days, 7), 'staleHours', coalesce(stale_read_hours, 24),
                 'walkWindowMin', coalesce(walk_window_min, 5), 'checkTime', to_char(coalesce(digest_time, '07:00'), 'HH24:MI'))
               from app_private.ws_alert_settings where scope = 'global'),
    'sites', coalesce((select jsonb_agg(jsonb_build_object('site', scope_id, 'quietDays', quiet_days) order by scope_id)
               from app_private.ws_alert_settings where scope = 'site'), '[]'::jsonb),
    'assumptions', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'label', label, 'text', text, 'confirmed', confirmed_at is not null,
                   'by', app_private.ws_name(confirmed_by), 'at', confirmed_at, 'note', confirmed_note) order by key)
                   from app_private.ws_signal_assumptions), '[]'::jsonb));
end $$;

create or replace function public.ws_signal_save_settings_v1(p_quiet_days int, p_stale_hours int, p_walk_window int, p_check_time text)
returns jsonb language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('owner');
begin
  update app_private.ws_alert_settings set quiet_days = p_quiet_days, stale_read_hours = p_stale_hours, walk_window_min = p_walk_window,
         digest_time = p_check_time::time where scope = 'global';
  return public.ws_signal_settings_v1();
end $$;

create or replace function public.ws_signal_confirm_v1(p_key text, p_note text) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
begin perform app_private.ws_signal_confirm_assumption(p_key, p_note); return public.ws_signal_settings_v1(); end $$;

-- ---------------------------------------------------------------- missed-alarm packet (S9)
create or replace function app_private.ws_packet_json(p uuid) returns jsonb
language sql stable security definer set search_path = app_private, public, pg_temp as $$
  select jsonb_build_object('id', k.id, 'unitKey', k.unit_key, 'site', k.site_name, 'camera', k.camera_name, 'nvrEventTime', k.nvr_event_time,
    'notes', k.notes, 'status', k.status, 'by', app_private.ws_name(k.created_by), 'at', k.created_at,
    'files', coalesce((select jsonb_agg(jsonb_build_object('kind', f.kind, 'path', f.storage_path, 'sha256', f.sha256, 'by', app_private.ws_name(f.uploaded_by), 'at', f.uploaded_at) order by f.uploaded_at)
                       from app_private.ws_packet_files f where f.packet_id = k.id), '[]'::jsonb),
    'lastJob', (select jsonb_build_object('id', i.id, 'trigger', i.trigger_type, 'ticket', i.mhelp_ticket, 'signedAt', i.office_signed_at,
                  'tech', app_private.ws_name(i.tech_signed_by), 'office', app_private.ws_name(i.office_signed_by),
                  'alertIds', (select jsonb_agg(a.alert_id order by c.position) from app_private.ws_install_cameras c
                               join app_private.ws_walk_test_attempts a on a.install_camera_id = c.id where c.install_id = i.id and a.alert_id is not null))
                from app_private.ws_installs i where i.unit_key = k.unit_key and i.status = 'live' order by i.office_signed_at desc limit 1),
    'dailyThatDay', (select jsonb_build_object('runAt', r.run_at, 'state', c.state, 'lastEvent', c.last_event_at, 'source', c.last_event_source)
                     from app_private.ws_daily_check_cameras c join app_private.ws_daily_check_runs r on r.id = c.run_id
                     where c.unit_key = k.unit_key and lower(c.camera_name) = lower(k.camera_name)
                       and (r.run_at at time zone 'America/Chicago')::date = (k.nvr_event_time at time zone 'America/Chicago')::date
                     order by r.run_at desc limit 1),
    'smtpUsername', 'Held by James: give it to Watchful directly. COS never stores it.')
  from app_private.ws_missed_alarm_packets k where k.id = p
$$;

create or replace function public.ws_signal_packet_new_v1(p_unit text, p_site text, p_camera text, p_nvr_time timestamptz, p_notes text)
returns jsonb language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('it','owner'); id_ uuid;
begin
  if coalesce(btrim(p_unit), '') = '' or coalesce(btrim(p_camera), '') = '' or p_nvr_time is null then
    raise exception 'Fill in the unit, the camera and the exact time from the NVR.';
  end if;
  insert into app_private.ws_missed_alarm_packets(unit_key, site_name, camera_name, nvr_event_time, notes, created_by)
  values (upper(btrim(p_unit)), nullif(btrim(p_site), ''), btrim(p_camera), p_nvr_time, nullif(btrim(p_notes), ''), me) returning id into id_;
  perform app_private.ws_audit('packet_created', 'packet', id_::text, null, null, null, upper(btrim(p_unit)));
  return app_private.ws_packet_json(id_);
end $$;

create or replace function public.ws_signal_packet_file_v1(p_packet uuid, p_kind text, p_path text, p_covered boolean)
returns jsonb language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('it','owner');
begin
  if p_covered is not true then raise exception 'Before you upload: cover any password, token or IP in the picture, then tick "covered".'; end if;
  if split_part(p_path, '/', 1) <> me::text or split_part(p_path, '/', 2) <> p_packet::text or p_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f]{64}\.jpg$'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'techcheck-watchful-setup' and o.name = p_path) then
    raise exception 'That picture did not upload. Take it again.';
  end if;
  insert into app_private.ws_packet_files(packet_id, kind, storage_path, sha256, redaction_confirmed, uploaded_by)
  values (p_packet, p_kind, p_path, substring(p_path from '([0-9a-f]{64})\.jpg$'), true, me);
  return app_private.ws_packet_json(p_packet);
end $$;

create or replace function public.ws_signal_packets_v1() returns jsonb
language plpgsql stable security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('it','owner');
begin
  return coalesce((select jsonb_agg(app_private.ws_packet_json(id) order by created_at desc)
                   from (select id, created_at from app_private.ws_missed_alarm_packets order by created_at desc limit 50) x), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- COS's own import service (service_role only; §14.6)
-- body: {"read_at": "...+00:00", "sha256": "<64 hex>", "rows": [...], "dropped_columns": [...]}. The edge wrapper
-- (watchful-setup/edge/signal-imports.ts, not deployed) checks COS's API service token and cuts rows to the allowlist first.
create or replace function public.ws_signal_api_import_v1(p_kind text, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare ra timestamptz := app_private.ws_try_time(p_body->>'read_at'); sha text := p_body->>'sha256'; rows_ jsonb := p_body->'rows';
        dropped text[] := array(select jsonb_array_elements_text(coalesce(p_body->'dropped_columns', '[]'::jsonb)));
begin
  if ra is null or (p_body->>'read_at') !~ '([zZ]|[+-][0-9]{2}(:?[0-9]{2})?)$' then raise exception 'read_at with a time zone is required.'; end if;
  return case p_kind
    when 'inhand' then app_private.ws_signal_import_inhand(null, 'api', ra, sha, rows_, dropped)
    when 'placement' then app_private.ws_signal_import_placement(null, 'api', ra, sha, rows_, dropped)
    when 'watchful' then app_private.ws_signal_import_watchful(null, 'api', ra, sha, rows_, dropped)
    else null end;
end $$;

-- for a scheduled run at the set time (no cron job is added by this change: that needs James's go)
create or replace function public.ws_signal_scheduled_check_v1() returns uuid
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
begin return app_private.ws_signal_daily_check(now(), null); end $$;

-- ---------------------------------------------------------------- grants
do $$ declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'ws\_signal\_%\_v1' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname in ('ws_signal_api_import_v1', 'ws_signal_scheduled_check_v1') then
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
  -- ws_import_v1 was replaced above: keep its v1 grant
  revoke all on function public.ws_import_v1(text, timestamptz, jsonb) from public, anon;
  grant execute on function public.ws_import_v1(text, timestamptz, jsonb) to authenticated;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'app_private' and p.proname like 'ws\_%' and p.proname <> 'ws_file_ok' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
grant execute on function app_private.ws_file_ok(text, boolean) to authenticated;
do $$ declare t record;
begin
  for t in select c.oid::regclass as rel from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'app_private' and c.relname like 'ws\_%' and c.relkind in ('r','v') loop
    execute format('revoke all on %s from public, anon, authenticated', t.rel);
  end loop;
end $$;
update app_private.ws_alert_settings set walk_window_min = coalesce(walk_window_min, 5) where scope = 'global';
