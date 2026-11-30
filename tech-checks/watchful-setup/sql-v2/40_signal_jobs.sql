-- Watchful signal setup, every time: spec COS_WATCHFUL_SETUP_SPEC r5 (James Martin, 11/29/2026).
-- Extends the applied GB-24 Watchful setup check (watchful-setup-check-v1.sql) instead of duplicating it:
--   * a Signal Job IS a ws_installs row, with a trigger (§3) and an mHelp ticket number;
--   * GB-24's per-model checklist items ARE the r5 steps 1-6 (each item code is tagged with its r5 step),
--     GB-24's walk test is steps 8-9, GB-24's office count is step 10; only step 7 (continuous recording +
--     1 minute of playback) and the Move / Pickup proofs are new records;
--   * the trigger decides which steps each camera needs (§3); steps outside it are marked "doesn't apply";
--   * a walk-test pass now needs the Watchful alert ID (A-digits), a screenshot and a "names this camera" tick;
--   * every proof needs the tech's "covered" tick at upload and the office's redaction check before sign-off;
--   * nothing can set a unit Live while any of that is missing (a trigger on ws_installs, whatever the path).
-- NOT APPLIED. Apply only with James's go. Adds no camera_inventory_audit row or action value; no cron job.

-- ---------------------------------------------------------------- job: trigger and mHelp ticket
alter type app_private.ws_install_status add value if not exists 'closed';   -- a Pickup job, closed by the office

alter table app_private.ws_installs
  add column trigger_type text check (trigger_type in ('install','move','swap','change','service','return_from_shop','backfill','pickup')),
  add column mhelp_ticket text check (mhelp_ticket ~ '^[A-Za-z0-9#-]{1,20}$' and mhelp_ticket !~ '[0-9]{10,}');

-- cameras a Swap / Change is about (by position). Empty for every other trigger.
create table app_private.ws_signal_scope (
  install_id uuid not null references app_private.ws_installs(id),
  position int not null check (position between 1 and 64),
  primary key (install_id, position)
);

-- which r5 step (§4) each GB-24 checklist item proves. Content, versioned through the audit log.
create table app_private.ws_signal_step_map (
  scope app_private.ws_template_scope not null,
  code text not null,
  step_no int not null check (step_no between 1 and 10),
  primary key (scope, code)
);
insert into app_private.ws_signal_step_map(scope, code, step_no) values
  ('unit','U1',1), ('unit','U2',1), ('unit','U3',1), ('unit','U4',1), ('unit','U5',1),
  ('watchful','W1',1), ('watchful','A1',1), ('watchful','R1',1),
  ('watchful','W2',2), ('watchful','A2',2), ('watchful','R2',2),
  ('camera','P1',2), ('camera','P2',2), ('camera','P3',2), ('camera','P4',2), ('camera','S1',2), ('camera','S2',2),
  -- GB-24's event items are "On + Email": they prove step 3 (rule on) and step 4 (Email ticked) together
  ('nvr','N1',3), ('nvr','N2',3), ('nvr','N3',3), ('nvr','N5',4),
  ('camera','C1',3), ('camera','C2',3), ('camera','C3',3), ('camera','C5',4),
  ('nvr','M1',5), ('nvr','M2',5), ('nvr','M3',5), ('nvr','M4',5), ('nvr','M5',5), ('nvr','M6',5), ('nvr','M7',5), ('nvr','M8',5),
  ('camera','M1',5), ('camera','M2',5), ('camera','M3',5), ('camera','M4',5), ('camera','M5',5), ('camera','M6',5), ('camera','M7',5), ('camera','M8',5),
  ('nvr','N4',6), ('camera','C4',6),
  ('watchful','A3',10), ('watchful','R3',10);

create or replace function app_private.ws_signal_item_step(p_template_item uuid) returns int
language sql stable as $$
  select m.step_no from app_private.ws_checklist_template_items ti
  join app_private.ws_checklist_templates t on t.id = ti.template_id
  join app_private.ws_signal_step_map m on m.scope = t.scope and m.code = ti.code
  where ti.id = p_template_item
$$;

-- §3: the steps one camera of this job needs. p_cam null = the unit-level steps (union over the job's cameras).
-- A GB-24 check started before r5 (no trigger) counts as a full checklist.
create or replace function app_private.ws_signal_steps_for(p_install uuid, p_cam uuid) returns int[]
language plpgsql stable security definer set search_path = app_private, public, pg_temp as $$
declare i app_private.ws_installs; all_ int[] := array[1,2,3,4,5,6,7,8,9,10]; in_full boolean; out_ int[] := '{}'; c record;
begin
  select * into i from app_private.ws_installs where id = p_install;
  if p_cam is null then
    if coalesce(i.trigger_type, 'install') = 'pickup' then return '{}'; end if;
    for c in select id from app_private.ws_install_cameras where install_id = p_install and not is_speaker loop
      out_ := array(select distinct x from unnest(out_ || app_private.ws_signal_steps_for(p_install, c.id)) x order by 1);
    end loop;
    if not exists (select 1 from app_private.ws_install_cameras where install_id = p_install and not is_speaker) then
      return case coalesce(i.trigger_type, 'install') when 'service' then array[7,8,9] when 'change' then '{}'::int[]
        when 'swap' then array[3,4,5] else all_ end;
    end if;
    return out_;
  end if;
  select exists (select 1 from app_private.ws_signal_scope s join app_private.ws_install_cameras ic on ic.position = s.position
                 where s.install_id = p_install and ic.id = p_cam and ic.install_id = p_install) into in_full;
  return case coalesce(i.trigger_type, 'install')
    when 'swap' then case when in_full then all_ else array[3,4,5] end
    when 'change' then case when in_full then array[3,4,5,6,7,8,9] else '{}'::int[] end
    when 'service' then array[7,8,9]
    when 'pickup' then '{}'::int[]
    else all_ end;
end $$;

-- items outside the job's steps are "doesn't apply" from the start (the tech can still do them)
create or replace function app_private.ws_trg_signal_item_scope() returns trigger
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare st int; i app_private.ws_installs;
begin
  select * into i from app_private.ws_installs where id = new.install_id;
  if i.trigger_type is null or new.result <> 'pending' then return new; end if;
  st := app_private.ws_signal_item_step(new.template_item_id);
  if st is not null and not (st = any(app_private.ws_signal_steps_for(new.install_id, new.install_camera_id))) then
    new.result := 'na';
    new.reason := 'Not part of a ' || replace(i.trigger_type, '_', ' ') || ' job (step ' || st || ')';
  end if;
  return new;
end $$;
create trigger ws_signal_item_scope before insert on app_private.ws_install_items
  for each row execute function app_private.ws_trg_signal_item_scope();

-- ---------------------------------------------------------------- step 7 and the Move / Pickup proofs
-- Append-only: a correction is a new row (supersedes_id); nothing is changed or deleted.
create table app_private.ws_signal_steps (
  id uuid primary key default gen_random_uuid(),
  install_id uuid not null references app_private.ws_installs(id),
  install_camera_id uuid references app_private.ws_install_cameras(id),
  step_key text not null check (step_key in ('rec_playback','event_log','old_site_cleared','removed_in_watchful')),
  result text not null check (result in ('pass','fail','cant_check')),
  evidence_id uuid references app_private.ws_evidence(id),
  note text check (char_length(note) <= 1000),
  recorded_by uuid not null, recorded_at timestamptz not null default now(),
  supersedes_id uuid references app_private.ws_signal_steps(id),
  check ((step_key in ('rec_playback','event_log')) = (install_camera_id is not null)),
  check (result <> 'pass' or evidence_id is not null)
);
create index on app_private.ws_signal_steps (install_id, step_key, install_camera_id, recorded_at desc);
create trigger ws_signal_steps_immutable before update or delete on app_private.ws_signal_steps
  for each row execute function app_private.ws_trg_audit_immutable();
create trigger ws_sec_signal_steps before insert on app_private.ws_signal_steps for each row
  execute function app_private.ws_trg_reject_secrets('note');

create or replace function app_private.ws_signal_latest_step(p_install uuid, p_key text, p_cam uuid)
returns app_private.ws_signal_steps language sql stable as $$
  select * from app_private.ws_signal_steps where install_id = p_install and step_key = p_key
    and install_camera_id is not distinct from p_cam order by recorded_at desc, id desc limit 1
$$;

create or replace function app_private.ws_signal_record_step(p_install uuid, p_cam uuid, p_key text, p_result text,
  p_evidence uuid, p_note text)
returns uuid language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('service','it','owner'); i app_private.ws_installs; prev app_private.ws_signal_steps; new_id uuid;
begin
  i := app_private.ws_lock_install(p_install, 'in_progress', 'returned');
  if p_result not in ('pass','fail','cant_check') then raise exception 'Pick Pass, Fail or Can''t check.'; end if;
  if p_key = 'rec_playback' then
    if p_cam is null or not exists (select 1 from app_private.ws_install_cameras where id = p_cam and install_id = p_install and not is_speaker) then
      raise exception 'Pick the camera first.';
    end if;
    if not (7 = any(app_private.ws_signal_steps_for(p_install, p_cam))) then raise exception 'Step 7 is not part of this job for that camera.'; end if;
  elsif p_key = 'event_log' then
    -- §6.2: after failed walk tests, the camera/NVR event log for the test time (the one thing Watchful needs to trace it)
    if p_cam is null or not exists (select 1 from app_private.ws_install_cameras where id = p_cam and install_id = p_install) then
      raise exception 'Pick the camera first.';
    end if;
  elsif p_key = 'old_site_cleared' then
    if i.trigger_type is distinct from 'move' then raise exception 'Only a Move job records the old site.'; end if;
  elsif p_key = 'removed_in_watchful' then
    if i.trigger_type is distinct from 'pickup' then raise exception 'Only a Pickup job records the removal.'; end if;
  else raise exception 'Unknown step.'; end if;
  if p_result = 'pass' and p_evidence is null then raise exception 'Attach the screenshot first.'; end if;
  if p_result <> 'pass' and coalesce(trim(p_note), '') = '' then raise exception 'Say what went wrong in the note.'; end if;
  prev := app_private.ws_signal_latest_step(p_install, p_key, case when p_key in ('rec_playback','event_log') then p_cam end);
  insert into app_private.ws_signal_steps(install_id, install_camera_id, step_key, result, evidence_id, note, recorded_by, supersedes_id)
  values (p_install, case when p_key in ('rec_playback','event_log') then p_cam end, p_key, p_result, p_evidence, nullif(trim(p_note), ''), me, prev.id)
  returning id into new_id;
  perform app_private.ws_audit('signal_step', 'signal_step', new_id::text, case when prev.id is not null then to_jsonb(prev) end,
    jsonb_build_object('step', p_key, 'camera', p_cam, 'result', p_result, 'evidence', p_evidence), p_note, i.unit_key);
  return new_id;
end $$;

-- §4 rule: a walk-test pass only counts if it came after steps 3-7 were last completed (this camera's items,
-- the unit-level items for those steps, e.g. the recorder mail page, and its step 7 playback record).
create or replace function app_private.ws_camera_last_item_done(p_cam uuid) returns timestamptz
language sql stable as $$
  select max(t) from (
    select ii.done_at t from app_private.ws_install_items ii
    where ii.install_camera_id = p_cam and ii.result not in ('pending','na') and ii.done_at is not null
      and coalesce(app_private.ws_signal_item_step(ii.template_item_id), 3) between 3 and 7
    union all
    select ii.done_at from app_private.ws_install_items ii join app_private.ws_install_cameras c on c.id = p_cam and c.install_id = ii.install_id
    where ii.install_camera_id is null and ii.result not in ('pending','na') and ii.done_at is not null
      and app_private.ws_signal_item_step(ii.template_item_id) between 3 and 7
    union all
    select s.recorded_at from app_private.ws_signal_steps s where s.install_camera_id = p_cam and s.step_key = 'rec_playback') x
$$;

-- ---------------------------------------------------------------- walk test: alert ID and "names this camera"
alter table app_private.ws_walk_test_attempts
  add column alert_id text check (alert_id ~ '^A-[0-9]{1,9}$'),
  add column names_camera_ok boolean;

-- attempts are kept as they were: the alert ID / tick are set once, right after the attempt is saved; never deleted
create or replace function app_private.ws_trg_walk_attempt_immutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Walk-test attempts are never deleted' using errcode = '42501'; end if;
  if old.alert_id is not null or old.names_camera_ok is not null
     or (to_jsonb(new) - 'alert_id' - 'names_camera_ok') <> (to_jsonb(old) - 'alert_id' - 'names_camera_ok') then
    raise exception 'A walk-test attempt cannot be changed. Record a new attempt.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger ws_walk_attempt_immutable before update or delete on app_private.ws_walk_test_attempts
  for each row execute function app_private.ws_trg_walk_attempt_immutable();

create or replace function app_private.ws_signal_walk(p_cam uuid, p_received boolean, p_event_time timestamptz,
  p_evidence uuid, p_alert_id text, p_names_ok boolean)
returns int language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('service','it','owner'); n int; c app_private.ws_install_cameras;
begin
  select * into c from app_private.ws_install_cameras where id = p_cam;
  if not found then raise exception 'That camera was not found.'; end if;
  if not (8 = any(app_private.ws_signal_steps_for(c.install_id, p_cam))) then raise exception 'The walk test is not part of this job for that camera.'; end if;
  if p_received then
    if coalesce(trim(p_alert_id), '') = '' then raise exception 'Type the Watchful alert ID, like A-5489909.'; end if;
    if trim(p_alert_id) !~* '^A-?[0-9]{1,9}$' then raise exception 'The alert ID looks like A-5489909: the letter A, a dash, then the number.'; end if;
    if p_names_ok is not true then raise exception 'Step 9: the alert must name this unit and this camera. If it names another camera or "unnamed", record "Nothing" and fix the name first.'; end if;
  end if;
  n := app_private.ws_record_walk_attempt(p_cam, p_received, p_event_time, p_evidence);
  if p_received then
    update app_private.ws_walk_test_attempts set alert_id = 'A-' || regexp_replace(trim(p_alert_id), '^[Aa]-?', ''), names_camera_ok = true
     where install_camera_id = p_cam and attempt_no = n;
  end if;
  if p_evidence is not null then
    update app_private.ws_evidence set walk_test_attempt_id = (select id from app_private.ws_walk_test_attempts where install_camera_id = p_cam and attempt_no = n)
     where id = p_evidence;
  end if;
  return n;
end $$;

-- passed = an attempt with an event, its screenshot, its alert ID and the step-9 tick, after steps 3-7.
-- in_scope = the job needs a walk test for this camera (§3). Columns appended; the old ones are unchanged.
create or replace view app_private.ws_walk_test_status as
  select c.id as install_camera_id, c.install_id, c.position, c.camera_name,
    exists (select 1 from app_private.ws_walk_test_attempts a
             where a.install_camera_id = c.id and a.event_received and a.evidence_id is not null
               and a.alert_id is not null and a.names_camera_ok is true
               and a.watchful_event_time >= coalesce(date_trunc('minute', app_private.ws_camera_last_item_done(c.id)), '-infinity')) as passed,
    exists (select 1 from app_private.ws_walk_test_waivers w where w.install_camera_id = c.id) as waived,
    (select count(*) from app_private.ws_walk_test_attempts a where a.install_camera_id = c.id and not a.event_received) as failed_attempts,
    (select count(*) from app_private.ws_walk_test_attempts a where a.install_camera_id = c.id and not a.event_received) >= 3 as prompt_check_settings,
    8 = any(app_private.ws_signal_steps_for(c.install_id, c.id)) as in_scope
  from app_private.ws_install_cameras c where not c.is_speaker;

-- ---------------------------------------------------------------- proof: fingerprint and redaction checks
alter table app_private.ws_evidence
  add column sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  add column redaction_confirmed boolean not null default false,       -- the uploader ticked "token / password / IP covered"
  add column office_redaction_ok_by uuid,
  add column office_redaction_ok_at timestamptz;
-- photos are stored under their own SHA-256 (client.js), so the fingerprint is the file name
update app_private.ws_evidence set sha256 = substring(storage_path from '([0-9a-f]{64})\.jpg$') where sha256 is null;
create or replace function app_private.ws_trg_evidence_sha() returns trigger language plpgsql as $$
begin
  new.sha256 := coalesce(new.sha256, substring(new.storage_path from '([0-9a-f]{64})\.jpg$'));
  if tg_op = 'UPDATE' and (new.storage_path <> old.storage_path or new.sha256 is distinct from old.sha256) then
    raise exception 'A proof file cannot be swapped. Upload a new one.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger ws_evidence_sha before insert or update on app_private.ws_evidence
  for each row execute function app_private.ws_trg_evidence_sha();
create trigger ws_evidence_no_delete before delete on app_private.ws_evidence
  for each row execute function app_private.ws_trg_audit_immutable();

-- the office checks every proof for a visible token, password or full IP (§5.3)
create or replace function app_private.ws_signal_redaction_ok(p_install uuid, p_evidence uuid[])
returns int language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('it','owner'); i app_private.ws_installs; n int;
begin
  i := app_private.ws_lock_install(p_install, 'awaiting_office');
  if i.tech_signed_by = me and app_private.ws_my_role() <> 'owner' then
    raise exception 'You did the tech steps, so someone else has to check the photos.';
  end if;
  if exists (select 1 from unnest(coalesce(p_evidence, '{}')) e where not exists (
       select 1 from app_private.ws_evidence x where x.id = e and x.install_id = p_install)) then
    raise exception 'That photo is not on this job.';
  end if;
  update app_private.ws_evidence set office_redaction_ok_by = me, office_redaction_ok_at = now()
   where install_id = p_install and id = any(p_evidence) and office_redaction_ok_by is null and not hidden;
  get diagnostics n = row_count;
  perform app_private.ws_audit('redaction_checked', 'install', p_install::text, null, jsonb_build_object('evidence', p_evidence), null, i.unit_key);
  return n;
end $$;

-- ---------------------------------------------------------------- what still blocks a job
-- p_office = true adds what only the office can clear (the redaction check of every proof).
create or replace function app_private.ws_signal_blockers(p_install uuid, p_office boolean) returns setof text
language sql stable security definer set search_path = app_private, public, pg_temp as $$
  select format('Camera %s (%s): step 7 (continuous recording and 1 minute of playback) not passed yet', c.position, c.camera_name)
  from app_private.ws_install_cameras c
  where c.install_id = p_install and not c.is_speaker and 7 = any(app_private.ws_signal_steps_for(p_install, c.id))
    and coalesce((app_private.ws_signal_latest_step(p_install, 'rec_playback', c.id)).result, '') <> 'pass'
  union all
  select 'Move: screenshot showing the old site in Watchful no longer lists this unit'
  from app_private.ws_installs i where i.id = p_install and i.trigger_type = 'move'
    and coalesce((app_private.ws_signal_latest_step(p_install, 'old_site_cleared', null)).result, '') <> 'pass'
  union all
  select 'Pickup: screenshot showing the unit disarmed / removed in Watchful'
  from app_private.ws_installs i where i.id = p_install and i.trigger_type = 'pickup'
    and coalesce((app_private.ws_signal_latest_step(p_install, 'removed_in_watchful', null)).result, '') <> 'pass'
  union all
  select format('Camera %s (%s): the walk-test pass needs the Watchful alert ID and the "names this camera" tick. Walk it again and type the alert ID.', w.position, w.camera_name)
  from app_private.ws_walk_test_status w
  where w.install_id = p_install and w.in_scope and not w.passed and not w.waived
    and exists (select 1 from app_private.ws_walk_test_attempts a where a.install_camera_id = w.install_camera_id and a.event_received and a.alert_id is null)
  union all
  select 'The mHelp ticket number is missing'
  from app_private.ws_installs i where i.id = p_install and i.trigger_type is not null and i.mhelp_ticket is null
  union all
  select format('Photo from %s (%s): the office has not checked it for a visible token, password or full IP',
                to_char(e.uploaded_at at time zone 'America/Chicago', 'Mon DD HH12:MI AM'), replace(e.kind, '_', ' '))
  from app_private.ws_evidence e where p_office and e.install_id = p_install and not e.hidden and e.office_redaction_ok_by is null
$$;

-- GB-24's list of what blocks "send to the office", now with r5: walk tests only where the job needs them,
-- pickup jobs have no cameras, and the r5 lines above (tech side).
create or replace function app_private.ws_submit_blockers(p_install uuid) returns setof text
language sql stable security definer set search_path = app_private, public, pg_temp as $$
  select format('%s, %s (%s): %s', ii.section, ti.title, ti.code, case ii.result when 'pending' then 'not done'
                 else 'marked "can''t do it" (the owner must waive it)' end)
  from app_private.ws_install_items ii join app_private.ws_checklist_template_items ti on ti.id = ii.template_item_id
  where ii.install_id = p_install and ti.required and ti.standard_status <> 'PLACEHOLDER'
    and ii.result in ('pending','cannot_complete')
  union all
  select format('%s, %s (%s): photo missing', ii.section, ti.title, ti.code)
  from app_private.ws_install_items ii join app_private.ws_checklist_template_items ti on ti.id = ii.template_item_id
  where ii.install_id = p_install and ti.evidence = 'required' and ti.standard_status <> 'PLACEHOLDER'
    and ii.result = 'done'
    and not exists (select 1 from app_private.ws_evidence e where not e.hidden and (e.install_item_id = ii.id
          or (ti.evidence_group is not null and e.install_item_id in (
               select ii2.id from app_private.ws_install_items ii2 join app_private.ws_checklist_template_items ti2 on ti2.id = ii2.template_item_id
               where ii2.install_id = ii.install_id and ti2.evidence_group = ti.evidence_group
                 and ii2.install_camera_id is not distinct from ii.install_camera_id))))
  union all
  select format('Camera %s (%s): photo of the model label missing', c.position, c.camera_name)
  from app_private.ws_install_cameras c where c.install_id = p_install and c.device_model_id is null and c.label_evidence_id is null
  union all
  select 'Recorder: photo of the model label missing'
  from app_private.ws_installs i where i.id = p_install and i.nvr_model_not_on_file_text is not null and i.nvr_label_evidence_id is null
  union all
  select format('Camera %s (%s): walk test not passed yet', w.position, w.camera_name)
  from app_private.ws_walk_test_status w where w.install_id = p_install and w.in_scope and not w.passed and not w.waived
    and not exists (select 1 from app_private.ws_walk_test_attempts a where a.install_camera_id = w.install_camera_id and a.event_received and a.alert_id is null)
  union all
  select 'Watchful Test mode is still recorded as on. Turn it off and record it.'
  from app_private.ws_walk_test_sessions s where s.install_id = p_install and s.test_mode_on_at is not null and s.test_mode_off_at is null
  union all
  select 'No cameras on this install'
  where not exists (select 1 from app_private.ws_install_cameras where install_id = p_install and not is_speaker)
    and not exists (select 1 from app_private.ws_installs where id = p_install and trigger_type = 'pickup')
  union all
  select b from app_private.ws_signal_blockers(p_install, false) b
$$;

-- Nothing sets a unit Live while an r5 rule is unmet, whichever function does it (§3 last line, §5, §13 tests 1 and 10).
create or replace function app_private.ws_trg_signal_live_gate() returns trigger
language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare b text;
begin
  if new.status = 'live' and old.status is distinct from 'live' then
    if new.trigger_type = 'pickup' then raise exception 'A Pickup job is closed by the office, never set live.'; end if;
    select string_agg(x, '; ') into b from (select * from app_private.ws_submit_blockers(new.id)
                                            union all select * from app_private.ws_signal_blockers(new.id, true)) z(x);
    if b is not null then raise exception 'Cannot go live yet: %', b; end if;
  end if;
  return new;
end $$;
create trigger ws_signal_live_gate before update of status on app_private.ws_installs
  for each row execute function app_private.ws_trg_signal_live_gate();

-- the office's own count screenshot (step 10) is checked by the office person who takes it
create or replace function app_private.ws_trg_office_shot_checked() returns trigger language plpgsql as $$
begin
  if new.kind = 'office_count' and new.office_redaction_ok_by is null and new.redaction_confirmed then
    new.office_redaction_ok_by := new.uploaded_by; new.office_redaction_ok_at := now();
  end if;
  return new;
end $$;
create trigger ws_office_shot_checked before insert or update on app_private.ws_evidence
  for each row execute function app_private.ws_trg_office_shot_checked();

-- ---------------------------------------------------------------- start a Signal Job (S2)
create or replace function app_private.ws_signal_start(p_unit text, p_label text, p_site text, p_unit_type text,
  p_trigger text, p_ticket text, p_positions int[])
returns uuid language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('service','it','owner'); open_ app_private.ws_installs; new_id uuid;
        k app_private.ws_install_kind; t text := lower(trim(p_trigger)); tk text := nullif(trim(p_ticket), '');
begin
  if t is null or t not in ('install','move','swap','change','service','return_from_shop','backfill','pickup') then
    raise exception 'Pick why the unit is being touched: install, move, swap, change, service, return from Shop, backfill or pickup.';
  end if;
  if tk is null then raise exception 'Type the mHelp ticket number for this job.'; end if;
  if tk !~ '^[A-Za-z0-9#-]{1,20}$' or tk ~ '[0-9]{10,}' then raise exception 'The mHelp ticket number is only letters, numbers and dashes (no spaces), like 48213.'; end if;
  if t in ('swap','change') and coalesce(array_length(p_positions, 1), 0) = 0 then
    raise exception 'Pick which cameras were swapped or changed.';
  end if;
  select * into open_ from app_private.ws_installs
   where unit_key = upper(trim(p_unit)) and status in ('draft','in_progress','awaiting_office','returned');
  if open_.id is not null then
    if open_.trigger_type is distinct from t or open_.mhelp_ticket is distinct from tk then
      raise exception '% already has an open % job (mHelp ticket %). Finish or cancel it first.', open_.unit_label,
        coalesce(replace(open_.trigger_type, '_', ' '), 'setup'), coalesce(open_.mhelp_ticket, 'none');
    end if;
    return open_.id;
  end if;
  k := case t when 'install' then 'new' when 'move' then 'reinstall' when 'swap' then 'reinstall' when 'return_from_shop' then 'reinstall'
              else 'recommission' end;
  new_id := app_private.ws_start_install(p_unit, p_label, p_site, k, p_unit_type);
  update app_private.ws_installs set trigger_type = t, mhelp_ticket = tk,
         status = case when t = 'pickup' then 'in_progress'::app_private.ws_install_status else status end
   where id = new_id;
  insert into app_private.ws_signal_scope(install_id, position)
  select new_id, p from unnest(coalesce(p_positions, '{}')) p where t in ('swap','change') on conflict do nothing;
  perform app_private.ws_audit('signal_job_opened', 'install', new_id::text, null,
    jsonb_build_object('trigger', t, 'mhelp_ticket', tk, 'cameras', p_positions), null, upper(trim(p_unit)));
  return new_id;
end $$;

-- Pickup: the office closes it once the removal screenshot is in and checked (§3 last row)
create or replace function app_private.ws_signal_close_pickup(p_install uuid)
returns void language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('it','owner'); i app_private.ws_installs; b text;
begin
  i := app_private.ws_lock_install(p_install, 'awaiting_office');
  if i.trigger_type is distinct from 'pickup' then raise exception 'Only a Pickup job is closed this way.'; end if;
  if i.tech_signed_by = me and app_private.ws_my_role() <> 'owner' then raise exception 'You did the tech steps, so someone else has to close it.'; end if;
  select string_agg(x, '; ') into b from (select * from app_private.ws_submit_blockers(p_install)
                                          union all select * from app_private.ws_signal_blockers(p_install, true)) z(x);
  if b is not null then raise exception 'Cannot close yet: %', b; end if;
  update app_private.ws_installs set status = 'closed', office_signed_by = me, office_signed_at = now(), updated_at = now() where id = p_install;
  perform app_private.ws_audit('pickup_closed', 'install', p_install::text, jsonb_build_object('status', i.status),
    jsonb_build_object('status', 'closed'), null, i.unit_key);
end $$;

create or replace function app_private.ws_status_text(s app_private.ws_install_status) returns text
language sql immutable as $$
  select case s::text when 'draft' then 'Not started' when 'in_progress' then 'In progress'
    when 'awaiting_office' then 'Waiting for office check' when 'returned' then 'Sent back to the tech'
    when 'live' then 'Done and live' when 'closed' then 'Picked up and closed' else 'Cancelled' end
$$;

-- ---------------------------------------------------------------- things to confirm before go-live (§11), shown as badges
create table app_private.ws_signal_assumptions (
  key text primary key,
  label text not null check (label in ('ASSUMPTION','CONFIRM')),
  text text not null,
  confirmed_by uuid, confirmed_at timestamptz, confirmed_note text
);
insert into app_private.ws_signal_assumptions(key, label, text) values
  ('watchful_email_values', 'CONFIRM', 'Watchful email values (server smtp.watchful.cloud, port 8086, this unit''s token as username, sender and recipient) come from our 11/18 audit standard, not from Watchful in writing.'),
  ('model_event_rule', 'CONFIRM', 'The per-model event rule is proven only on some models. Until it is, the walk test is the only real proof.'),
  ('test_mode_ignores_schedule', 'ASSUMPTION', 'Watchful Test mode ignores the arming schedule (daytime walk tests on night-only units).'),
  ('test_mode_not_worked', 'ASSUMPTION', 'Test mode keeps walk-test alerts from being worked by the monitoring center.'),
  ('walk_window', 'ASSUMPTION', 'The 5-minute walk-test window is our default, not a Watchful figure.'),
  ('quiet_days', 'ASSUMPTION', '7 quiet days before a camera is "not reaching Watchful" (configurable per site).'),
  ('test_alerts_in_last_event', 'ASSUMPTION', 'Test-mode alerts appear in Watchful''s per-camera last event. If not, the step-8 alert time counts (shown as "Walk test").'),
  ('pickup_who_removes', 'ASSUMPTION', 'Removing a picked-up unit in Watchful is done by us or Becklar: confirm who.'),
  ('inhand_name_enough', 'ASSUMPTION', 'The InHand router name is enough to find the unit. If not, the approved reader matches it before sending; COS never receives a serial.'),
  ('retention_2y', 'ASSUMPTION', 'Everything is kept at least 2 years.'),
  ('mhelp_ticket_format', 'ASSUMPTION', 'An mHelp ticket number is letters, numbers and dashes, up to 20 characters.');
create trigger ws_audit_assumptions after insert or update or delete on app_private.ws_signal_assumptions
  for each row execute function app_private.ws_trg_row_audit();
create trigger ws_sec_assumptions before insert or update on app_private.ws_signal_assumptions for each row
  execute function app_private.ws_trg_reject_secrets('confirmed_note');

create or replace function app_private.ws_signal_confirm_assumption(p_key text, p_note text)
returns void language plpgsql security definer set search_path = app_private, public, pg_temp as $$
declare me uuid := app_private.ws_require('owner');
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'Say who confirmed it and how.'; end if;
  update app_private.ws_signal_assumptions set confirmed_by = me, confirmed_at = now(), confirmed_note = p_note where key = p_key;
  if not found then raise exception 'Unknown item.'; end if;
end $$;

alter table app_private.ws_alert_settings add column walk_window_min int check (walk_window_min between 1 and 60);
-- a camera row with a step-7 record cannot be dropped by re-picking the equipment
create or replace function app_private.ws_trg_keep_signal_cameras() returns trigger language plpgsql as $$
begin
  if exists (select 1 from app_private.ws_signal_steps where install_camera_id = old.id) then
    raise exception 'Step 7 is already recorded for %; an admin must cancel this job and open a new one to change the cameras.', old.camera_name;
  end if;
  return old;
end $$;
create trigger ws_keep_signal_cameras before delete on app_private.ws_install_cameras
  for each row execute function app_private.ws_trg_keep_signal_cameras();
