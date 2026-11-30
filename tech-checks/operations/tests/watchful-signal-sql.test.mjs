import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import * as S from '../../watchful-setup/signal-model.js';

// r5 "Watchful signal setup, every time" (COS_WATCHFUL_SETUP_SPEC_r5, 11/29/2026): the section 13 acceptance tests,
// run on the real change files (GB-24 v1, then r5 v2) through the same public functions the phone screens call.
// Every value here is a made-up fixture: no live customer, unit, router or Watchful data.
const josh = '00000000-0000-4000-8000-0000000000a1', abel = '00000000-0000-4000-8000-0000000000a2';
const teddy = '00000000-0000-4000-8000-0000000000b1', james = '00000000-0000-4000-8000-0000000000c1';
const dir = new URL('../../database-maintenance/', import.meta.url);
const v1 = readFileSync(new URL('watchful-setup-check-v1.sql', dir), 'utf8');
const v2 = readFileSync(new URL('watchful-signal-check-v2.sql', dir), 'utf8');
let db;

const as = who => db.query("select set_config('test.actor', $1, false)", [who || '']);
const arg = a => (a !== null && typeof a === 'object' && !Array.isArray(a) ? JSON.stringify(a) : Array.isArray(a) && a.some(x => x && typeof x === 'object') ? JSON.stringify(a) : a);
async function call(who, fn, args = {}) {
  await as(who);
  const keys = Object.keys(args);
  const r = await db.query(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as v`, keys.map(k => arg(args[k])));
  return r.rows[0]?.v;
}
const refuses = (p, re) => assert.rejects(p, e => { assert.match(e.message, re); return true; });
let n = 0;
async function photo(who, folder) {
  const name = who + '/' + folder + '/' + createHash('sha256').update('fixture photo ' + (++n)).digest('hex') + '.jpg';
  await db.query("insert into storage.objects(bucket_id, name, metadata) values ('techcheck-watchful-setup', $1, '{\"size\": 41000}')", [name]);
  return name;
}
const model = async (m, role) => (await db.query('select id from app_private.ws_device_models where model = $1 and device_role::text = $2', [m, role])).rows[0].id;
const items = chk => chk.sections.flatMap(s => s.items);
const q = async (sql, params = []) => (await db.query(sql, params)).rows;

// a Signal Job through the real calls, up to "sent to the office"
async function nvrJob(unit, label, trigger, {ticket = '48213', positions = null, tech = josh, walk = true, alert = true} = {}) {
  let c = await call(tech, 'ws_signal_start_v1', {p_unit: unit, p_label: label, p_site: 'Fixture Site ' + unit, p_unit_type: 'Spotter (NVR trailer)',
    p_trigger: trigger, p_ticket: ticket, p_positions: positions});
  const fb21 = await model('ALI-FB21-A', 'camera_on_nvr_channel');
  c = await call(tech, 'ws_save_selection_v1', {p_check: c.id, p_no_recorder: false, p_recorder: await model('ALI-NR040F-1', 'nvr'), p_recorder_not_on_file: null,
    p_recorder_label_path: null, p_system: null, p_cameras: [1, 2, 3, 4].map(p => ({position: p, role: 'camera_on_nvr_channel', model_id: fb21, name: label + ' ch' + p}))});
  c = await call(tech, 'ws_signal_check_v1', {p_check: c.id});
  c = await doItems(tech, c);
  for (const cam of S.camerasNeeding(c, 7))
    c = await call(tech, 'ws_signal_step_v1', {p_check: c.id, p_camera: cam.id, p_key: 'rec_playback', p_result: 'pass', p_path: await photo(tech, c.id), p_covered: true});
  if (trigger === 'move') c = await call(tech, 'ws_signal_step_v1', {p_check: c.id, p_camera: null, p_key: 'old_site_cleared', p_result: 'pass', p_path: await photo(tech, c.id), p_covered: true});
  if (walk) c = await walkAll(tech, c, alert);
  return c;
}
async function doItems(who, c) {
  for (const it of items(c)) {
    if (it.standardStatus === 'PLACEHOLDER' || it.result !== 'pending') continue;
    c = await call(who, 'ws_set_item_v1', {p_item: it.id, p_result: 'done', p_value: it.options?.[0] ?? null});
    if (it.evidence === 'required') c = await call(who, 'ws_signal_photo_v1', {p_item: it.id, p_path: await photo(who, c.id), p_covered: true});
  }
  return call(who, 'ws_signal_check_v1', {p_check: c.id});
}
let alertNo = 5489900;
async function walkAll(who, c, withAlert = true) {
  c = await call(who, 'ws_signal_test_mode_v1', {p_check: c.id, p_on: true, p_path: await photo(who, c.id), p_covered: true});
  for (const cam of c.selection.cameras.filter(x => x.walk && !x.walk.passed && c.signal.walk[x.id]?.inScope !== false))
    c = withAlert
      ? await call(who, 'ws_signal_walk_v1', {p_camera: cam.id, p_received: true, p_event_time: new Date(Date.now() + 1000).toISOString(),
          p_path: await photo(who, c.id), p_covered: true, p_alert_id: 'A-' + (++alertNo), p_names_ok: true})
      : await call(who, 'ws_walk_v1', {p_camera: cam.id, p_received: true, p_event_time: new Date(Date.now() + 1000).toISOString(), p_path: await photo(who, c.id)});
  return call(who, 'ws_signal_test_mode_v1', {p_check: c.id, p_on: false, p_path: await photo(who, c.id), p_covered: true});
}
const allEvidence = c => c.signal.evidence.map(e => e.id);

before(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage; create schema app_private;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
    create type public.app_role as enum ('pending','it','service','owner');
    create table public.profiles(user_id uuid primary key, role public.app_role, active boolean default true, archived_at timestamptz, full_name text, username text);
    create table public.camera_devices(id bigserial primary key, unit_key text, device_name text, device_type text, device_model text,
      tech_check_unit_type text, do_not_use boolean default false, activation_state text);
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
    insert into public.profiles(user_id, role, full_name) values ('${josh}','service','Josh'), ('${abel}','service','Abel'),
      ('${teddy}','it','Teddy'), ('${james}','owner','James');`);
  await db.exec(v1);
  await db.exec(v2);
});
after(async () => { await db?.close(); });

// ------------------------------------------------------------------ 1
test('13.1 a unit cannot go Live with any camera missing a walk-test alert ID and screenshot', async () => {
  let c = await nvrJob('SPOTTER 801', 'Spotter 801', 'install', {alert: false});
  assert.equal(c.selection.cameras.filter(x => x.walk?.passed).length, 0, 'a pass without an alert ID does not count');
  assert.ok(c.blockers.some(b => /alert ID/.test(b)));
  await refuses(call(josh, 'ws_submit_v1', {p_check: c.id}), /alert ID/);
  // even a direct status change is stopped by the database
  await refuses(db.query("update app_private.ws_installs set status = 'live' where id = $1", [c.id]), /Cannot go live yet/);
  // the alert must name this camera (step 9) and the screenshot is required
  await call(josh, 'ws_signal_test_mode_v1', {p_check: c.id, p_on: true, p_path: await photo(josh, c.id), p_covered: true});
  const cam = c.selection.cameras[0].id, t = new Date(Date.now() + 1000).toISOString();
  await refuses(call(josh, 'ws_signal_walk_v1', {p_camera: cam, p_received: true, p_event_time: t, p_path: await photo(josh, c.id), p_covered: true, p_alert_id: null, p_names_ok: true}), /alert ID/);
  await refuses(call(josh, 'ws_signal_walk_v1', {p_camera: cam, p_received: true, p_event_time: t, p_path: await photo(josh, c.id), p_covered: true, p_alert_id: 'A-5489909', p_names_ok: false}), /Step 9/);
  await refuses(call(josh, 'ws_signal_walk_v1', {p_camera: cam, p_received: true, p_event_time: t, p_path: null, p_covered: true, p_alert_id: 'A-5489909', p_names_ok: true}), /screenshot/);
  await refuses(call(josh, 'ws_signal_walk_v1', {p_camera: cam, p_received: true, p_event_time: t, p_path: await photo(josh, c.id), p_covered: false, p_alert_id: 'A-5489909', p_names_ok: true}), /cover any password/);
  await call(josh, 'ws_signal_test_mode_v1', {p_check: c.id, p_on: false, p_path: await photo(josh, c.id), p_covered: true});
  c = await walkAll(josh, await call(josh, 'ws_signal_check_v1', {p_check: c.id}));
  assert.equal(c.blockers.length, 0, c.blockers.join('; '));
  c = await call(josh, 'ws_submit_v1', {p_check: c.id});
  assert.equal(c.status, 'awaiting_office');
});

// ------------------------------------------------------------------ 2
test('13.2 a walk test done before the last settings change is rejected', async () => {
  let c = await nvrJob('SPOTTER 802', 'Spotter 802', 'install');
  assert.equal(c.blockers.length, 0, c.blockers.join('; '));
  const before = new Date(Date.now() - 60000).toISOString();
  await new Promise(r => setTimeout(r, 1100));
  // a step-5 setting (recorder mail page) is redone: every walk test before it stops counting
  const m1 = items(c).find(i => i.code === 'M1');
  c = await call(josh, 'ws_set_item_v1', {p_item: m1.id, p_result: 'done'});
  // walks were recorded in the same minute; move the change a minute later to make the order unambiguous
  await db.query("alter table app_private.ws_install_items disable trigger user");
  await db.query("update app_private.ws_install_items set done_at = now() + interval '2 minutes' where id = $1", [m1.id]);
  await db.query("alter table app_private.ws_install_items enable trigger user");
  c = await call(josh, 'ws_signal_check_v1', {p_check: c.id});
  assert.ok(c.selection.cameras.every(x => !x.walk.passed), 'earlier passes no longer count');
  await call(josh, 'ws_signal_test_mode_v1', {p_check: c.id, p_on: true, p_path: await photo(josh, c.id), p_covered: true});
  await refuses(call(josh, 'ws_signal_walk_v1', {p_camera: c.selection.cameras[0].id, p_received: true, p_event_time: before,
    p_path: await photo(josh, c.id), p_covered: true, p_alert_id: 'A-5480001', p_names_ok: true}), /Not a pass: this event .* is before/);
  // step 7 counts as a setting too
  const rec = (await q("select max(recorded_at) t from app_private.ws_signal_steps where install_id = $1 and step_key = 'rec_playback'", [c.id]))[0].t;
  assert.ok(rec, 'step 7 recorded');
  const last = (await q('select app_private.ws_camera_last_item_done($1) t', [c.selection.cameras[0].id]))[0].t;
  assert.ok(new Date(last) >= new Date(rec));
});

// ------------------------------------------------------------------ 3, 10
test('13.3 13.10 office sign-off: another person, every proof checked for secrets, unchecked proof never in the PDF', async () => {
  const c0 = (await q("select id from app_private.ws_installs where unit_key = 'SPOTTER 801'"))[0].id;
  let c = await call(teddy, 'ws_signal_check_v1', {p_check: c0});
  // 10: proof the office has not confirmed blocks sign-off
  await refuses(call(teddy, 'ws_signal_sign_off_v1', {p_check: c.id, p_x: 4, p_y: 4, p_path: await photo(teddy, c.id), p_covered: true}), /has not checked it for a visible token/);
  let report = await call(teddy, 'ws_signal_report_v1', {p_check: c.id});
  assert.ok(report.photosLeftOut > 0);
  const inReport = JSON.stringify(report);
  for (const e of c.signal.evidence) assert.ok(!inReport.includes(e.path), 'an unchecked photo is never in the job PDF');
  // the tech cannot clear their own photos
  await refuses(call(josh, 'ws_signal_redaction_ok_v1', {p_check: c.id, p_evidence: allEvidence(c)}), /Only IT or the owner/);
  c = await call(teddy, 'ws_signal_redaction_ok_v1', {p_check: c.id, p_evidence: allEvidence(c).slice(0, 3)});
  assert.equal(c.signal.evidence.filter(e => e.officeOk).length, 3);
  report = await call(teddy, 'ws_signal_report_v1', {p_check: c.id});
  const shown = JSON.stringify(report);
  for (const e of c.signal.evidence) assert.equal(shown.includes(e.path), e.officeOk, 'only checked photos appear');
  c = await call(teddy, 'ws_signal_redaction_ok_v1', {p_check: c.id, p_evidence: allEvidence(c)});
  // 3: the tech who sent it cannot also be the office (IT)
  const j2 = await nvrJob('SPOTTER 803', 'Spotter 803', 'install', {tech: teddy});
  await call(teddy, 'ws_submit_v1', {p_check: j2.id});
  let j = await call(james, 'ws_signal_check_v1', {p_check: j2.id});
  await refuses(call(teddy, 'ws_signal_redaction_ok_v1', {p_check: j.id, p_evidence: allEvidence(j)}), /someone else has to check the photos/);
  j = await call(james, 'ws_signal_redaction_ok_v1', {p_check: j.id, p_evidence: allEvidence(j)});
  await refuses(call(teddy, 'ws_signal_sign_off_v1', {p_check: j.id, p_x: 4, p_y: 4, p_path: await photo(teddy, j.id), p_covered: true}), /different person must do the office sign-off/);
  // the owner can override, with a reason, and it is logged
  const own = await nvrJob('SPOTTER 804', 'Spotter 804', 'install', {tech: james});
  await call(james, 'ws_submit_v1', {p_check: own.id});
  const o = await call(james, 'ws_signal_redaction_ok_v1', {p_check: own.id, p_evidence: allEvidence(await call(james, 'ws_signal_check_v1', {p_check: own.id}))});
  await refuses(call(james, 'ws_signal_sign_off_v1', {p_check: o.id, p_x: 4, p_y: 4, p_path: await photo(james, o.id), p_covered: true}), /different person/);
  const live = await call(james, 'ws_signal_sign_off_v1', {p_check: o.id, p_x: 4, p_y: 4, p_path: await photo(james, o.id), p_covered: true, p_override: 'Fixture: owner alone on site'});
  assert.equal(live.status, 'live');
  assert.equal((await q("select count(*)::int n from app_private.ws_audit_log where action = 'separation_override' and entity_id = $1", [o.id]))[0].n, 1);
  // and the first job goes live once every proof is checked, by someone other than the tech
  const done = await call(teddy, 'ws_signal_sign_off_v1', {p_check: c.id, p_x: 4, p_y: 4, p_path: await photo(teddy, c.id), p_covered: true});
  assert.equal(done.status, 'live');
  report = await call(teddy, 'ws_signal_report_v1', {p_check: c.id});
  assert.equal(report.photosLeftOut, 0);
});

// ------------------------------------------------------------------ 4
test('13.4 typing anything token-like or a full IP into a note is blocked', async () => {
  const c = await call(abel, 'ws_signal_start_v1', {p_unit: 'SPOTTER 805', p_label: 'Spotter 805', p_site: null, p_unit_type: 'Spotter (NVR trailer)', p_trigger: 'install', p_ticket: '50001'});
  const fb21 = await model('ALI-FB21-A', 'camera_on_nvr_channel');
  const s = await call(abel, 'ws_save_selection_v1', {p_check: c.id, p_no_recorder: false, p_recorder: await model('ALI-NR040F-1', 'nvr'), p_recorder_not_on_file: null,
    p_recorder_label_path: null, p_system: null, p_cameras: [{position: 1, role: 'camera_on_nvr_channel', model_id: fb21, name: 'Spotter 805 ch1'}]});
  const it = items(s)[0];
  for (const bad of ['router is 192.168.1.20', 'token 9f8e7d6c5b4a39281706f5e4d3c2b1a0', 'password: hunter2', 'pwd=abc'])
    await refuses(call(abel, 'ws_set_item_v1', {p_item: it.id, p_result: 'done', p_note: bad}), /COS never stores passwords, tokens, IP addresses or serial numbers/);
  await refuses(call(abel, 'ws_signal_step_v1', {p_check: c.id, p_camera: s.selection.cameras[0].id, p_key: 'rec_playback', p_result: 'fail', p_path: null,
    p_covered: false, p_note: 'NVR at 10.0.0.12 had no disk'}), /looks like an IP address/);
  await refuses(call(teddy, 'ws_signal_ack_v1', {p_unit: 'SPOTTER 805', p_camera: null, p_note: 'login password=letmein'}), /looks like a password/);
  await refuses(call(teddy, 'ws_signal_packet_new_v1', {p_unit: 'SPOTTER 805', p_site: null, p_camera: 'Cam 1', p_nvr_time: new Date().toISOString(),
    p_notes: 'smtp user tok_1a2b3c4d5e6f7g8h9i0jklmnop'}), /looks like a token/);
  // the IP shows last octet only anywhere COS shows one: COS never stores a full IP, so it has none to show
  assert.equal((await q("select count(*)::int n from information_schema.columns where table_schema = 'app_private' and (column_name ~* '(^|_)(ip|ipv4|wan|lan|iccid|imsi|imei|msisdn|serial|sn|mac|password|token|smtp_user)(_|$)')"))[0].n, 0,
    'no column for IPs, SIM identifiers, serials or credentials anywhere');
});

// ------------------------------------------------------------------ the §3 triggers
test('§3 triggers: change, swap, service, move, pickup, backfill', async () => {
  // Change on camera 2 only: steps 3-9 for it, nothing for the others
  const live = (await q("select id from app_private.ws_installs where unit_key = 'SPOTTER 801'"))[0].id;
  assert.ok(live);
  let c = await call(josh, 'ws_signal_start_v1', {p_unit: 'SPOTTER 801', p_label: 'Spotter 801', p_site: 'Fixture Site SPOTTER 801', p_unit_type: 'Spotter (NVR trailer)',
    p_trigger: 'change', p_ticket: '50002', p_positions: [2]});
  await refuses(call(josh, 'ws_signal_start_v1', {p_unit: 'SPOTTER 801', p_label: 'Spotter 801', p_site: null, p_unit_type: 'Spotter (NVR trailer)', p_trigger: 'service', p_ticket: '50003'}),
    /already has an open change job/);
  const fb21 = await model('ALI-FB21-A', 'camera_on_nvr_channel');
  c = await call(josh, 'ws_save_selection_v1', {p_check: c.id, p_no_recorder: false, p_recorder: await model('ALI-NR040F-1', 'nvr'), p_recorder_not_on_file: null,
    p_recorder_label_path: null, p_system: null, p_cameras: [1, 2, 3, 4].map(p => ({position: p, role: 'camera_on_nvr_channel', model_id: fb21, name: 'Spotter 801 ch' + p}))});
  c = await call(josh, 'ws_signal_check_v1', {p_check: c.id});
  const cam2 = c.selection.cameras.find(x => x.position === 2);
  assert.deepEqual(c.signal.cameraSteps[cam2.id], [3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(Object.values(c.signal.walk).filter(x => x.inScope).length, 1, 'only the changed camera is walk-tested');
  const pending = items(c).filter(i => i.result === 'pending' && i.standardStatus !== 'PLACEHOLDER');
  assert.ok(pending.every(i => (i.cameraId === cam2.id || !i.cameraId) && [3, 4, 5, 6].includes(c.signal.itemSteps[i.id])), 'only steps 3-6 of camera 2 (and the recorder mail page) are left');
  assert.ok(items(c).filter(i => i.result === 'na').every(i => /Not part of a change job/.test(i.reason)));
  c = await doItems(josh, c);
  c = await call(josh, 'ws_signal_step_v1', {p_check: c.id, p_camera: cam2.id, p_key: 'rec_playback', p_result: 'pass', p_path: await photo(josh, c.id), p_covered: true});
  c = await walkAll(josh, c);
  assert.equal(c.blockers.length, 0, c.blockers.join('; '));

  // Swap of camera 1: full checklist for it, steps 3-5 for the rest
  let w = await call(abel, 'ws_signal_start_v1', {p_unit: 'SPOTTER 806', p_label: 'Spotter 806', p_site: null, p_unit_type: 'Spotter (NVR trailer)', p_trigger: 'swap', p_ticket: '50004', p_positions: [1]});
  w = await call(abel, 'ws_save_selection_v1', {p_check: w.id, p_no_recorder: false, p_recorder: await model('ALI-NR040F-1', 'nvr'), p_recorder_not_on_file: null,
    p_recorder_label_path: null, p_system: null, p_cameras: [1, 2].map(p => ({position: p, role: 'camera_on_nvr_channel', model_id: fb21, name: 'Spotter 806 ch' + p}))});
  w = await call(abel, 'ws_signal_check_v1', {p_check: w.id});
  const [s1, s2] = w.selection.cameras;
  assert.deepEqual(w.signal.cameraSteps[s1.id], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(w.signal.cameraSteps[s2.id], [3, 4, 5]);
  assert.ok(w.signal.walk[s1.id].inScope && !w.signal.walk[s2.id].inScope, 'the rest of the unit is not walk-tested');
  await refuses(call(abel, 'ws_signal_start_v1', {p_unit: 'SPOTTER 807', p_label: 'x', p_site: null, p_unit_type: 'Spotter (NVR trailer)', p_trigger: 'swap', p_ticket: '50005'}), /which cameras/);

  // Service check: steps 7-9 on every camera
  const sv = await nvrJob('SPOTTER 808', 'Spotter 808', 'service', {ticket: 'S-50006'});
  assert.ok(sv.selection.cameras.every(x => x.walk));
  assert.ok(items(sv).every(i => i.result === 'na' || i.standardStatus === 'PLACEHOLDER'), 'no settings steps on a service check');
  assert.equal(sv.blockers.length, 0, sv.blockers.join('; '));

  // Move: the old site must no longer list the unit
  let mv = await nvrJob('SPOTTER 809', 'Spotter 809', 'move', {ticket: '50007'});
  assert.equal(mv.blockers.length, 0);
  assert.equal(S.stepPassed(mv, 'old_site_cleared'), true);

  // Pickup: a record of the removal, closed by the office, never Live
  let pk = await call(josh, 'ws_signal_start_v1', {p_unit: 'SPOTTER 810', p_label: 'Spotter 810', p_site: null, p_unit_type: 'Spotter (NVR trailer)', p_trigger: 'pickup', p_ticket: '50008'});
  assert.equal(pk.status, 'in_progress');
  await refuses(call(josh, 'ws_submit_v1', {p_check: pk.id}), /removed in Watchful/);
  pk = await call(josh, 'ws_signal_step_v1', {p_check: pk.id, p_camera: null, p_key: 'removed_in_watchful', p_result: 'pass', p_path: await photo(josh, pk.id), p_covered: true});
  pk = await call(josh, 'ws_submit_v1', {p_check: pk.id});
  await refuses(call(teddy, 'ws_signal_close_pickup_v1', {p_check: pk.id}), /has not checked it/);
  pk = await call(teddy, 'ws_signal_redaction_ok_v1', {p_check: pk.id, p_evidence: allEvidence(await call(teddy, 'ws_signal_check_v1', {p_check: pk.id}))});
  await refuses(db.query("update app_private.ws_installs set status = 'live' where id = $1", [pk.id]), /Pickup job is closed by the office, never set live/);
  pk = await call(teddy, 'ws_signal_close_pickup_v1', {p_check: pk.id});
  assert.equal(pk.status, 'closed'); assert.equal(pk.statusText, 'Picked up and closed');

  // ticket rules
  await refuses(call(josh, 'ws_signal_start_v1', {p_unit: 'SPOTTER 811', p_label: 'x', p_site: null, p_unit_type: 'Spotter (NVR trailer)', p_trigger: 'install', p_ticket: ''}), /mHelp ticket/);
  await refuses(call(josh, 'ws_signal_start_v1', {p_unit: 'SPOTTER 811', p_label: 'x', p_site: null, p_unit_type: 'Spotter (NVR trailer)', p_trigger: 'install', p_ticket: '12345678901'}), /mHelp ticket/);
  await refuses(call(josh, 'ws_signal_start_v1', {p_unit: 'SPOTTER 811', p_label: 'x', p_site: null, p_unit_type: 'Spotter (NVR trailer)', p_trigger: 'wander', p_ticket: '1'}), /Pick why/);
});

// ------------------------------------------------------------------ 7
test('13.7 every step edit leaves the old version in the audit log, and the job PDF matches the database', async () => {
  const id = (await q("select id from app_private.ws_installs where unit_key = 'SPOTTER 805'"))[0].id;
  let c = await call(abel, 'ws_signal_check_v1', {p_check: id});
  const it = items(c)[0];
  c = await call(abel, 'ws_set_item_v1', {p_item: it.id, p_result: 'done'});
  c = await call(abel, 'ws_set_item_v1', {p_item: it.id, p_result: 'pending'});
  c = await call(abel, 'ws_set_item_v1', {p_item: it.id, p_result: 'na', p_reason: 'Fixture: not on this unit'});
  const trail = await q("select before, after from app_private.ws_audit_log where action = 'item_result' and entity_id = $1 order by id", [it.id]);
  assert.deepEqual(trail.map(t => [t.before.result, t.after.result]), [['pending', 'done'], ['done', 'pending'], ['pending', 'na']]);
  await refuses(db.query('update app_private.ws_audit_log set reason = null'), /cannot be changed or deleted/);
  await refuses(db.query('delete from app_private.ws_audit_log'), /cannot be changed or deleted/);
  // step 7 corrections are new rows that point at the one they correct
  const cam = c.selection.cameras[0].id;
  c = await call(abel, 'ws_signal_step_v1', {p_check: id, p_camera: cam, p_key: 'rec_playback', p_result: 'fail', p_path: null, p_covered: false, p_note: 'SD card missing'});
  c = await call(abel, 'ws_signal_step_v1', {p_check: id, p_camera: cam, p_key: 'rec_playback', p_result: 'pass', p_path: await photo(abel, id), p_covered: true});
  const steps = await q("select id, result, supersedes_id from app_private.ws_signal_steps where install_id = $1 order by recorded_at, id", [id]);
  assert.equal(steps.length, 2); assert.equal(steps[1].supersedes_id, steps[0].id);
  await refuses(db.query('update app_private.ws_signal_steps set result = $1', ['pass']), /cannot be changed or deleted/);
  await refuses(db.query('delete from app_private.ws_walk_test_attempts'), /never deleted/);
  await refuses(db.query("update app_private.ws_evidence set storage_path = 'x' where install_id = $1", [id]), /cannot be swapped/);
  // the PDF of a live job holds exactly what the database holds
  const liveId = (await q("select id from app_private.ws_installs where unit_key = 'SPOTTER 801' and status = 'live'"))[0].id;
  const r = await call(teddy, 'ws_signal_report_v1', {p_check: liveId});
  const dbAlerts = await q(`select c.camera_name, a.attempt_no, a.alert_id, a.watchful_event_time from app_private.ws_walk_test_attempts a
    join app_private.ws_install_cameras c on c.id = a.install_camera_id where c.install_id = $1 order by c.position, a.attempt_no`, [liveId]);
  assert.deepEqual(r.walkTests.map(w => [w.camera, w.attempt, w.alertId]), dbAlerts.map(a => [a.camera_name, a.attempt_no, a.alert_id]));
  assert.equal(r.items.length, Number((await q('select count(*) n from app_private.ws_install_items where install_id = $1', [liveId]))[0].n));
  const job = (await q('select * from app_private.ws_installs where id = $1', [liveId]))[0];
  assert.equal(r.job.ticket, job.mhelp_ticket); assert.equal(r.job.sendingX, job.watchful_sending_x); assert.equal(r.job.officeSignedBy, 'Teddy');
  const html = S.reportHtml(r);
  for (const a of dbAlerts.filter(a => a.alert_id)) assert.ok(html.includes(a.alert_id), 'every alert ID is in the PDF');
  for (const p of r.items.flatMap(i => i.photos)) assert.match(p.sha256, /^[0-9a-f]{64}$/, 'every proof carries its SHA-256');
});

// ------------------------------------------------------------------ daily check fixtures (5, 5a, 6)
const N = 7;
async function fixtures(units) {
  const now = (await q('select now() t'))[0].t;
  const ago = h => new Date(new Date(now).getTime() - h * 3600e3).toISOString();
  const inhand = (await q(`insert into app_private.ws_signal_imports(kind, source, read_at, file_sha256, row_count) values ('inhand','csv',$1,$2,0) returning id`,
    [ago(1), createHash('sha256').update('inhand ' + Math.random()).digest('hex')]))[0].id;
  const wf = (await q(`insert into app_private.ws_event_imports(source, read_at, file_sha256) values ('csv',$1,$2) returning id`,
    [ago(1), createHash('sha256').update('watchful ' + Math.random()).digest('hex')]))[0].id;
  let row = 0;
  for (const [key, u] of Object.entries(units)) {
    const site = 'Fixture Site ' + key;
    if (u.placement) await q('insert into app_private.ws_unit_placement(unit_key, placement, set_at, read_at) values ($1,$2,$3,$3)', [key, u.placement, ago(u.placementAgeH ?? 2)]);
    if (u.router !== undefined) {
      await q('insert into app_private.ws_router_unit_map(router_name, unit_key) values ($1,$2)', ['Router ' + key, key]);
      if (u.router) await q(`insert into app_private.ws_inhand_rows(import_id, row_no, router_name, connection_state, read_at) values ($1,$2,$3,$4,$5)`,
        [inhand, ++row, 'Router ' + key, u.router, ago(u.routerAgeH ?? 1)]);
    }
    if (u.liveDays != null) await q(`insert into app_private.ws_installs(unit_key, unit_label, site_name, kind, status, unit_type, started_by, office_signed_at, office_signed_by, trigger_type, mhelp_ticket)
      values ($1,$1,$2,'new','live','Spotter (NVR trailer)',$3,$4,$5,$6,'90001')`, [key, site, josh, ago(u.liveDays * 24), teddy, u.backfill ? 'backfill' : 'install']);
    let pos = 0;
    for (const cam of u.cams || []) {
      const id = (await q(`insert into app_private.ws_unit_cameras(unit_key, unit_label, site_name, position, camera_name, monitored) values ($1,$1,$2,$3,$4,true) returning id`,
        [key, site, ++pos, key + ' Cam ' + pos]))[0].id;
      if (!cam.missing) await q(`insert into app_private.ws_camera_last_events(unit_camera_id, import_id, raw_site, raw_unit, raw_camera, last_event_at, read_at, health_probe)
        values ($1,$2,$3,$4,$5,$6,$7,$8)`, [id, wf, site, key, key + ' Cam ' + pos, cam.days == null ? null : ago(1 + cam.days * 24), ago(1), cam.health || 'ok']);
    }
    if ((u.cams || []).some(c => c.missing) && (u.cams || []).every(c => c.missing))
      await q(`insert into app_private.ws_camera_last_events(unit_camera_id, import_id, raw_site, raw_unit, raw_camera, last_event_at, read_at) values (null,$1,$2,$3,'other feed',$4,$4)`, [wf, site, key, ago(1)]);
  }
}
// §8, written independently from the SQL: camera states from the fixture, then the §8 table (signal-model.js)
function section8(u) {
  const legacy = u.liveDays == null || u.backfill, live = legacy ? 1e6 : u.liveDays;
  const cams = (u.cams || []).map(c => ({health: c.health || 'ok',
    state: c.missing ? 'unknown' : c.days == null ? (live > N ? 'never_sent' : 'pending') : c.days > N ? 'not_reaching' : 'ok'}));
  return S.bucketOf({placement: u.placement || 'unknown', placementFresh: (u.placementAgeH ?? 2) <= 24, routerLinked: u.router !== undefined,
    routerFresh: Boolean(u.router) && (u.routerAgeH ?? 1) <= 24, routerState: u.router || 'unknown', cameras: cams});
}
const FIX = {
  // 13.5: one condition each
  'FX A1': {placement: 'field', router: 'not_connected', cams: [{days: 1}], want: 'A'},
  'FX B1': {placement: 'field', router: 'connected', cams: [{days: 1}, {days: 9}], want: 'B'},
  'FX C1': {placement: 'field', router: 'connected', cams: [{days: 1, health: 'failing'}, {days: 2}], want: 'C'},
  'FX D1': {cams: [{days: 1}], want: 'D'},                                                 // no InHand link and no placement
  'FX D2': {placement: 'field', router: 'connected', routerAgeH: 40, cams: [{days: 1}], want: 'D'},  // stale InHand read
  'FX X1': {placement: 'shop', router: 'not_connected', cams: [{days: 30}], want: 'X'},   // a Shop unit, router not reporting
  // 13.5a: mixed, N = 7
  'FX M1': {placement: 'field', router: 'connected', cams: [{missing: true}, {days: 1, health: 'failing'}], want: 'D'},
  'FX M2': {placement: 'field', router: 'connected', cams: [{days: 9}, {missing: true}], want: 'B'},
  'FX M3': {placement: 'field', router: 'not_connected', cams: [{days: 12}, {days: 20}], want: 'A'},
  'FX M4': {placement: 'field', router: 'connected', liveDays: 3, cams: [{days: null}, {days: 1}], want: 'E', camState: 'pending'},
  'FX M5': {placement: 'field', router: 'connected', liveDays: 10, cams: [{days: null}, {days: 1}], want: 'B', camState: 'never_sent'},
  'FX M6': {placement: 'field', router: 'connected', cams: [{missing: true}, {days: 1}], want: 'D', camState: 'unknown'},
  // backfill does not reset days live; legacy units are never pending
  'FX L1': {placement: 'field', router: 'connected', liveDays: 1, backfill: true, cams: [{days: null}], want: 'B', camState: 'never_sent'},
  'FX L2': {placement: 'field', router: 'connected', cams: [{days: null}], want: 'B', camState: 'never_sent'},
  // 13.6: one unit with 4 bad cameras is 1 unit
  'FX S4': {placement: 'field', router: 'connected', cams: [{days: 8}, {days: 9}, {days: 10}, {days: 11}], want: 'B'},
};
let run;
test('13.5 13.5a §8 and §14.5 give the same bucket for every fixture; missing data is Unknown, never Offline', async () => {
  await fixtures(FIX);
  run = (await q('select app_private.ws_signal_daily_check(now(), null) id'))[0].id;
  const got = Object.fromEntries((await q('select unit_key, bucket from app_private.ws_daily_check_units where run_id = $1', [run])).map(r => [r.unit_key, r.bucket]));
  for (const [key, u] of Object.entries(FIX)) {
    assert.equal(got[key], u.want, key + ' (§14.5, SQL)');
    assert.equal(section8(u), u.want, key + ' (§8 table)');
  }
  const cam = async key => (await q(`select state from app_private.ws_daily_check_cameras where run_id = $1 and unit_key = $2 order by camera_name limit 1`, [run, key]))[0].state;
  for (const [key, u] of Object.entries(FIX)) if (u.camState) assert.equal(await cam(key), u.camState, key + ' first camera');
  const reasons = (await q('select reason from app_private.ws_daily_check_units where run_id = $1', [run])).map(r => r.reason).join(' | ');
  assert.doesNotMatch(reasons, /\b(offline|down)\b/i);
  assert.match(reasons, /Router not reporting in InHand/);
});

test('13.5b an A or D unit does not call a quiet camera "not reaching" (r5 §2, §14.5)', async () => {
  // The fixtures and the §8 bucket assertions above are unchanged. This only reads that run.
  const unit = async key => (await q('select bucket, cameras_silent, reason from app_private.ws_daily_check_units where run_id = $1 and unit_key = $2', [run, key]))[0];
  const cams = async key => q('select state, changed_since_prev, state_note from app_private.ws_daily_check_cameras where run_id = $1 and unit_key = $2 order by camera_name', [run, key]);
  for (const [key, bucket] of [['FX M3', 'A'], ['FX D1', 'D'], ['FX D2', 'D']]) {
    const u = await unit(key);
    assert.equal(u.bucket, bucket, key);
    assert.equal(u.cameras_silent, 0, key + ' cameras_silent');
    assert.doesNotMatch(u.reason, /not reaching/i, key + ' summary line');
    const rows = await cams(key);
    assert.ok(rows.length >= 1, key);
    for (const row of rows) {
      assert.equal(row.state, 'unknown', key);
      assert.equal(row.changed_since_prev, 'same', key);
      assert.doesNotMatch(row.state, /not_reaching|never_sent/);
    }
  }
  const blamed = await q(`select count(*)::int n from app_private.ws_daily_check_cameras c
    join app_private.ws_daily_check_units u on u.run_id = c.run_id and u.unit_key = c.unit_key
    where c.run_id = $1 and u.unit_key in ('FX M3','FX D1','FX D2') and c.state in ('not_reaching','never_sent')`, [run]);
  assert.equal(blamed[0].n, 0);
  // Control, its own run, so the r5 fixtures stay as they were: a connected router and a camera
  // quiet 12 days is still bucket B and not_reaching.
  await fixtures({'FX C12': {placement: 'field', router: 'connected', cams: [{days: 12}]}});
  const again = (await q('select app_private.ws_signal_daily_check(now(), null) id'))[0].id;
  const control = (await q('select bucket, cameras_silent from app_private.ws_daily_check_units where run_id = $1 and unit_key = $2', [again, 'FX C12']))[0];
  assert.equal(control.bucket, 'B');
  assert.equal(control.cameras_silent, 1);
  assert.equal((await q('select state from app_private.ws_daily_check_cameras where run_id = $1 and unit_key = $2', [again, 'FX C12']))[0].state, 'not_reaching');
});

test('13.6 daily totals: units first, then cameras; 4 bad cameras on one unit count as 1 unit', async () => {
  const d = await call(teddy, 'ws_signal_daily_v1', {p_run: run});
  const s = d.check.summary;
  const bUnits = d.check.units.filter(u => u.bucket === 'B');
  assert.equal(s.B, bUnits.length);
  assert.equal(bUnits.find(u => u.unitKey === 'FX S4').silent, 4);
  assert.match(d.check.summaryLine, /^Field units: \d+ OK \/ \d+ router not reporting \/ \d+ not reaching Watchful \/ \d+ FYI \/ \d+ unknown\. Excluded: \d+\. \(Cameras: /);
  assert.equal(S.unitsFirst(d.check.units, 'B').split(' / ')[0], bUnits.length + ' units');
  // the S7 order is X, D, A, B, C, E
  const order = d.check.units.map(u => u.bucket).filter((b, i, a) => a.indexOf(b) === i);
  assert.deepEqual(order, S.BUCKET_ORDER.filter(b => order.includes(b)));
  // last event source shows where the time came from
  const rows = d.check.units.flatMap(u => u.cameraRows);
  assert.ok(rows.filter(r => r.lastEvent).every(r => ['watchful', 'walk_test'].includes(r.source)));
  // acknowledging does not hide anything
  await call(teddy, 'ws_signal_ack_v1', {p_unit: 'FX S4', p_camera: null, p_note: 'Teddy heading out Monday'});
  const run2 = await call(teddy, 'ws_signal_run_check_v1');
  const u = run2.check.units.find(x => x.unitKey === 'FX S4');
  assert.equal(u.bucket, 'B'); assert.equal(u.ack.note, 'Teddy heading out Monday'); assert.equal(u.changed, 'same');
  // the check never changes a unit
  assert.deepEqual(await q("select placement from app_private.ws_unit_placement where unit_key = 'FX X1'"), [{placement: 'shop'}]);
  await refuses(call(josh, 'ws_signal_daily_v1', {}), /Only IT or the owner/);
});

test('walk-test alerts count as events (last_event_source = walk_test)', async () => {
  // SPOTTER 801 is live from 13.1/13.3 with step-8 alerts and no Watchful reading of its own
  const now = new Date().toISOString();
  await q("insert into app_private.ws_unit_placement(unit_key, placement, set_at, read_at) values ('SPOTTER 801','field',now(),now()) on conflict (unit_key) do update set placement='field', read_at=now(), set_at=now()");
  await q("insert into app_private.ws_router_unit_map(router_name, unit_key) values ('Router SPOTTER 801','SPOTTER 801')");
  const imp = (await q(`insert into app_private.ws_signal_imports(kind, source, read_at, file_sha256) values ('inhand','api',now() - interval '1 minute',$1) returning id`, ['c'.repeat(64)]))[0].id;
  await q(`insert into app_private.ws_inhand_rows(import_id, row_no, router_name, connection_state, read_at) values ($1, 1, 'Router SPOTTER 801', 'connected', now() - interval '1 minute')`, [imp]);
  const wf = (await q(`insert into app_private.ws_event_imports(source, read_at, file_sha256) values ('csv', now() - interval '1 minute', $1) returning id`, ['d'.repeat(64)]))[0].id;
  const cams = await q("select id, camera_name from app_private.ws_unit_cameras where unit_key = 'SPOTTER 801' and not retired order by position");
  for (const c of cams) await q(`insert into app_private.ws_camera_last_events(unit_camera_id, import_id, raw_site, raw_unit, raw_camera, last_event_at, read_at)
    values ($1, $2, 'Fixture Site SPOTTER 801', 'Spotter 801', $3, now() - interval '20 days', now() - interval '1 minute')`, [c.id, wf, c.camera_name]);
  const r = await call(teddy, 'ws_signal_run_check_v1');
  const u = r.check.units.find(x => x.unitKey === 'SPOTTER 801');
  assert.equal(u.bucket, 'E', u.reason);
  assert.ok(u.cameraRows.every(c => c.source === 'walk_test' && c.state === 'ok'), JSON.stringify(u.cameraRows));
  assert.ok(now);
});

// ------------------------------------------------------------------ 8
const SERIAL = 'RF' + '1234567890123', SERIAL2 = 'RF' + '9876543210987', SERIAL_PAREN = 'RF' + '1234567890124' + ')';
const FORBIDDEN = [SERIAL, SERIAL2, 'RF1234567890124', '8901260123456789012', '310260123456789', '356938035643809', '+15125550123', '10.20.30.40', '203.0.113.7',
  'AA:BB:CC:DD:EE:FF', 'SN-998877665544', '12345678901', '123456789012', '10.9.8.7'];
const INHAND_CSV = [
  'Router_Name,Unit_Name,Connection_State,Last_Seen_At,Serial,SN,ICCID,IMSI,IMEI,SIM,MSISDN,WAN IP,LAN IP,MAC',
  `Router SPOTTER 900,Spotter 900,connected,2026-11-29T12:00:00Z,${SERIAL2},SN-998877665544,8901260123456789012,310260123456789,356938035643809,8901260123456789012,+15125550123,203.0.113.7,10.20.30.40,AA:BB:CC:DD:EE:FF`,
  `${SERIAL},Spotter 900,not_connected,,,,,,,,,,,`,
  `${SERIAL},${SERIAL2},connected,,,,,,,,,,,`,
  `Router 901,Spotter 901 12345678901,connected,,,,,,,,,,,`,
  `${SERIAL_PAREN},Spotter 902,connected,,,,,,,,,,,`,
  `Router 903,10.9.8.7,connected,,,,,,,,,,,`,
].join('\n');
test('13.8 InHand import: extra columns dropped before any write, serial-shaped names never stored, IP rows rejected', async () => {
  await q("insert into app_private.ws_unit_placement(unit_key, placement, read_at) values ('SPOTTER 900','field',now()), ('SPOTTER 901','field',now()), ('SPOTTER 902','field',now())");
  // the phone cuts the file to the allowlist first (the screens' path) ...
  const cut = S.cutRows('inhand', INHAND_CSV);
  assert.deepEqual(cut.dropped, ['iccid', 'imei', 'imsi', 'lan ip', 'mac', 'msisdn', 'serial', 'sim', 'sn', 'wan ip']);
  assert.deepEqual(cut.rejected, [{row: 4, reason: 'serial-shaped name'}, {row: 7, reason: 'contains an IP address'}]);
  assert.ok(!JSON.stringify(cut.rows).match(/[0-9]{10,}/), 'nothing serial-shaped leaves the phone');
  const sha = createHash('sha256').update(INHAND_CSV).digest('hex');
  const readAt = new Date(Date.now() - 600e3).toISOString();
  const r = await call(teddy, 'ws_signal_import_v1', {p_kind: 'inhand', p_read_at: readAt, p_sha256: sha, p_rows: cut.rows, p_dropped: cut.dropped});
  assert.equal(r.rows, 4); assert.equal(r.matched, 3);
  const again = await call(teddy, 'ws_signal_import_v1', {p_kind: 'inhand', p_read_at: readAt, p_sha256: sha, p_rows: cut.rows, p_dropped: cut.dropped});
  assert.equal(again.repeat, true, 'idempotent on (source, read_at, sha256)');
  // ... and the server applies the same rules to anything sent straight to it (the approved reader's path)
  const raw = INHAND_CSV.split('\n').slice(1).map(line => {
    const head = INHAND_CSV.split('\n')[0].split(','), vals = line.split(',');
    return Object.fromEntries(head.map((h, i) => [h, vals[i] ?? '']));
  });
  const api = await call(null, 'ws_signal_api_import_v1', {p_kind: 'inhand', p_body: {read_at: new Date(Date.now() - 300e3).toISOString(), sha256: 'e'.repeat(64), rows: raw}});
  assert.equal(api.rows, 6); assert.equal(api.rejected, 2);
  assert.deepEqual(api.dropped, ['iccid', 'imei', 'imsi', 'lan ip', 'mac', 'msisdn', 'serial', 'sim', 'sn', 'wan ip']);
  const rej = await q("select row_no, reason from app_private.ws_import_rejects where import_kind = 'inhand' and import_id = $1 order by row_no", [api.import]);
  assert.deepEqual(rej, [{row_no: 3, reason: 'serial-shaped name'}, {row_no: 6, reason: 'contains an IP address'}]);
  const rows = await q('select router_name, unit_name, unit_key, connection_state from app_private.ws_inhand_rows where import_id = $1 order by row_no', [api.import]);
  assert.deepEqual(rows, [
    {router_name: 'Router SPOTTER 900', unit_name: 'Spotter 900', unit_key: 'SPOTTER 900', connection_state: 'connected'},
    {router_name: null, unit_name: 'Spotter 900', unit_key: 'SPOTTER 900', connection_state: 'not_connected'},   // serial router name blanked, matched by unit
    {router_name: 'Router 901', unit_name: null, unit_key: null, connection_state: 'connected'},                  // 11-digit run in the unit name blanked
    {router_name: null, unit_name: 'Spotter 902', unit_key: 'SPOTTER 902', connection_state: 'connected'}]);      // serial + ")" caught by rule (b)
  // nobody can slip one in by hand either
  await refuses(q("insert into app_private.ws_router_unit_map(router_name, unit_key) values ($1, 'SPOTTER 900')", [SERIAL]), /looks like a serial number/);
  await refuses(call(teddy, 'ws_signal_map_router_v1', {p_router: SERIAL, p_unit: 'SPOTTER 900'}), /looks like a serial number/);
  // an error never echoes the value
  await assert.rejects(call(teddy, 'ws_signal_map_router_v1', {p_router: SERIAL, p_unit: 'SPOTTER 900'}), e => !e.message.includes(SERIAL));
});

test('13.8 Watchful import: a 12-digit feed name is blanked; a row left with no camera name is rejected and the camera shows Unknown', async () => {
  await q(`insert into app_private.ws_unit_cameras(unit_key, unit_label, site_name, position, camera_name, monitored)
    values ('SPOTTER 900','Spotter 900','Fixture Site 900',1,'Spotter 900 Cam 1',true), ('SPOTTER 900','Spotter 900','Fixture Site 900',2,'Spotter 900 Cam 2',true)`);
  const csv = ['site,feed name,camera,last event,health,ip address,url',
    `Fixture Site 900,Feed 123456789012,Spotter 900 Cam 1,${new Date(Date.now() - 864e5).toISOString()},ok,10.20.30.40,https://fixture.invalid/x`,
    `Fixture Site 900,Spotter 900,Cam 123456789012,${new Date(Date.now() - 864e5).toISOString()},ok,,`].join('\n');
  const cut = S.cutRows('watchful', csv);
  assert.deepEqual(cut.dropped, ['ip address', 'url']);
  assert.deepEqual(cut.rejected, [{row: 3, reason: 'serial-shaped name'}]);
  assert.equal(cut.rows[0].unit, undefined, 'the 12-digit feed name is blanked');
  const r = await call(teddy, 'ws_signal_import_v1', {p_kind: 'watchful', p_read_at: new Date(Date.now() - 120e3).toISOString(),
    p_sha256: createHash('sha256').update(csv).digest('hex'), p_rows: cut.rows, p_dropped: cut.dropped});
  assert.equal(r.rows, 1); assert.equal(r.matched, 1, 'matched by site + camera when the feed name was blanked');
  // straight to the server, the rejected row is rejected there too
  const api = await call(null, 'ws_signal_api_import_v1', {p_kind: 'watchful', p_body: {read_at: new Date(Date.now() - 60e3).toISOString(), sha256: 'f'.repeat(64),
    rows: [{site: 'Fixture Site 900', 'feed name': 'Feed 123456789012', camera: 'Spotter 900 Cam 1', 'last event': new Date(Date.now() - 864e5).toISOString(), 'IP Address': '10.20.30.40'},
           {site: 'Fixture Site 900', unit: 'Spotter 900', camera: 'Cam 123456789012', 'last event': new Date().toISOString()}]}});
  assert.equal(api.rejected, 1); assert.deepEqual(api.dropped, ['feed name', 'ip address']);
  // a fresh InHand reading with the router reporting, so the camera data decides the bucket
  const ih = (await q(`insert into app_private.ws_signal_imports(kind, source, read_at, file_sha256) values ('inhand','api',now() - interval '30 seconds',$1) returning id`, ['b'.repeat(64)]))[0].id;
  await q(`insert into app_private.ws_inhand_rows(import_id, row_no, router_name, unit_name, connection_state, read_at, unit_key) values ($1, 1, 'Router SPOTTER 900', 'Spotter 900', 'connected', now() - interval '30 seconds', 'SPOTTER 900')`, [ih]);
  const d = await call(teddy, 'ws_signal_run_check_v1');
  const u = d.check.units.find(x => x.unitKey === 'SPOTTER 900');
  const cam2 = u.cameraRows.find(c => c.camera === 'Spotter 900 Cam 2');
  assert.equal(cam2.state, 'unknown'); assert.equal(u.bucket, 'D');
  await refuses(call(null, 'ws_signal_api_import_v1', {p_kind: 'watchful', p_body: {read_at: '2026-11-29 08:00', sha256: 'a'.repeat(64), rows: []}}), /time zone/);
});

test('13.8 after import: no fixture identifier anywhere in the database, and no 10+ digit run in any name or free-text column', async () => {
  // database-wide: every table in every schema the app uses, staging and logs included
  const tables = await q(`select table_schema s, table_name t from information_schema.tables where table_schema in ('app_private','public','storage') and table_type = 'BASE TABLE'`);
  for (const {s, t} of tables) {
    const rows = await q(`select row_to_json(x)::text j from ${s}."${t}" x`);
    for (const {j} of rows) for (const bad of FORBIDDEN) assert.ok(!j.includes(bad), `${s}.${t} holds a fixture identifier`);
  }
  // name and free-text columns of staging, the import logs and the router map: no run of 10+ digits (sha256 / uuid / id columns excluded)
  const cols = await q(`select table_name t, column_name c from information_schema.columns where table_schema = 'app_private'
    and table_name in ('ws_inhand_rows','ws_signal_imports','ws_event_imports','ws_camera_last_events','ws_import_rejects','ws_router_unit_map')
    and data_type in ('text','jsonb','ARRAY') and column_name !~ '(sha256|_id$|^id$|uuid|hash)'`);
  assert.ok(cols.length >= 10, cols.length + ' columns');
  for (const {t, c} of cols) {
    const hits = await q(`select count(*)::int n from app_private.${t} where ${c}::text ~ '[0-9]{10,}'`);
    assert.equal(hits[0].n, 0, `app_private.${t}.${c} has a run of 10+ digits`);
  }
  const log = await q("select dropped_column_names d from app_private.ws_signal_imports where kind = 'inhand' and source = 'csv' and row_count = 4");
  assert.equal(log.length, 1);
  assert.deepEqual(log[0].d, ['iccid', 'imei', 'imsi', 'lan ip', 'mac', 'msisdn', 'serial', 'sim', 'sn', 'wan ip'], 'the import log keeps column names only');
});

// ------------------------------------------------------------------ 9
test('13.9 "Offline" and "Down" never appear as a computed status in the daily output, reports or summary', async () => {
  const d = await call(teddy, 'ws_signal_daily_v1', {});
  const liveId = (await q("select id from app_private.ws_installs where unit_key = 'SPOTTER 801' and status = 'live'"))[0].id;
  const r = await call(teddy, 'ws_signal_report_v1', {p_check: liveId});
  for (const text of [JSON.stringify(d), JSON.stringify(r), S.reportHtml(r), d.check.summaryLine]) assert.doesNotMatch(text, /\b(offline|down)\b/i);
  const fns = await q("select prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app_private','public') and p.proname like 'ws\\_signal%'");
  for (const {prosrc} of fns) assert.doesNotMatch(prosrc.replace(/--.*$/gm, ''), /'[^']*\b(Offline|Down)\b[^']*'/, 'no computed label says Offline or Down');
});

test('packet (§7): fields, files with the covered tick, no send; settings and things to confirm', async () => {
  let p = await call(teddy, 'ws_signal_packet_new_v1', {p_unit: 'SPOTTER 801', p_site: 'Fixture Site SPOTTER 801', p_camera: 'Spotter 801 ch1', p_nvr_time: new Date().toISOString(), p_notes: 'Fixture miss'});
  assert.match(p.smtpUsername, /Held by James/);
  assert.ok(p.lastJob.alertIds.length >= 4);
  await refuses(call(teddy, 'ws_signal_packet_file_v1', {p_packet: p.id, p_kind: 'camera_log', p_path: await photo(teddy, p.id), p_covered: false}), /cover any password/);
  p = await call(teddy, 'ws_signal_packet_file_v1', {p_packet: p.id, p_kind: 'camera_log', p_path: await photo(teddy, p.id), p_covered: true});
  assert.equal(p.files.length, 1);
  assert.equal((await q("select count(*)::int n from pg_proc where proname ~ '(send|email|mail|post|notify)' and pronamespace = 'public'::regnamespace and proname like 'ws\\_signal%'"))[0].n, 0, 'no send call exists');
  let s = await call(teddy, 'ws_signal_settings_v1', {});
  assert.equal(s.global.quietDays, 7); assert.equal(s.global.walkWindowMin, 5); assert.equal(s.global.checkTime, '07:00');
  assert.ok(s.assumptions.length >= 10 && s.assumptions.every(a => ['ASSUMPTION', 'CONFIRM'].includes(a.label) && !a.confirmed));
  await refuses(call(teddy, 'ws_signal_save_settings_v1', {p_quiet_days: 5, p_stale_hours: 24, p_walk_window: 5, p_check_time: '07:00'}), /Only the owner/);
  s = await call(james, 'ws_signal_confirm_v1', {p_key: 'walk_window', p_note: 'Fixture: confirmed in a test'});
  assert.equal(s.assumptions.find(a => a.key === 'walk_window').confirmed, true);
});

test('grants: the import service calls are service_role only; tables are never exposed', async () => {
  const g = await q(`select p.proname, array_agg(distinct r.rolname order by r.rolname) roles from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
    aclexplode(p.proacl) a join pg_roles r on r.oid = a.grantee where n.nspname = 'public' and p.proname like 'ws\\_signal%' group by p.proname`);
  const by = Object.fromEntries(g.map(x => [x.proname, x.roles]));
  assert.ok(!by.ws_signal_api_import_v1.includes('authenticated') && by.ws_signal_api_import_v1.includes('service_role'));
  assert.ok(by.ws_signal_daily_v1.includes('authenticated') && !by.ws_signal_daily_v1.includes('anon'));
  const t = await q(`select count(*)::int n from information_schema.role_table_grants where table_schema = 'app_private' and grantee in ('anon','authenticated')`);
  assert.equal(t[0].n, 0);
});
