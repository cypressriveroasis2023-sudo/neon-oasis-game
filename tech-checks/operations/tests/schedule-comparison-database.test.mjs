import {test, before, beforeEach, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

// Execute the actual forward SQL on PostgreSQL in memory. All rows are synthetic;
// no camera, Watchful account, external service, socket, or production DB is used.
const original = await readFile(new URL('../../database-maintenance/cos-schedule-check-v1.sql', import.meta.url), 'utf8');
const settingsOriginal = (await readFile(new URL('../../docs/db-changes/20261213_camera_settings.sql', import.meta.url), 'utf8')).split('-- The Helios 007 test')[0];
const matchOriginal = await readFile(new URL('../../docs/db-changes/20261214_match_watchful.sql', import.meta.url), 'utf8');
const forward = await readFile(new URL('../../docs/db-changes/20261214_schedule_comparison_verified.sql', import.meta.url), 'utf8');
const allDay = [['00:00:00', '23:59:59']];
const plan = (ranges = allDay) => ({Day: Array.from({length: 7}, (_, ID) => ({ID, TimeSection: ranges.map(([Begin, End]) => ({Begin, End}))}))});
const armed = (ranges = allDay) => Object.fromEntries(Array.from({length: 7}, (_, day) => [day, ranges.map(x => x.join('-'))]));
let db, originalAcl, historyAcl;
before(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema app_private; set search_path = public, app_private;
    create table public.holiday_site_units(unit_key text, site_label text, created_at timestamptz default now());
    create table public.holiday_watchful_sites(site_label text, watchful_project_id text, matched_at timestamptz default now());`);
  await db.exec(original);
  await db.exec(settingsOriginal);
  await db.exec(matchOriginal);
  originalAcl = (await db.query("select proacl::text acl, prosecdef, proconfig from pg_proc where oid='public.cos_sched_report_v1()'::regprocedure")).rows[0];
  historyAcl = (await db.query("select proname,proacl::text acl,prosecdef,proconfig from pg_proc where oid in ('public.cos_cam_setting_recent_v1(bigint,integer)'::regprocedure,'public.cos_match_watchful_last_v1(text)'::regprocedure) order by proname")).rows;
  assert.equal((await db.query("select app_private.sched_min_v1('23:59:59',true) m")).rows[0].m, 1441, 'Reproduce the deployed rounding bug before installing the candidate');
  await db.exec(forward);
});
after(async () => { await db?.close(); });
beforeEach(async () => {
  await db.exec('truncate app_private.sched_camera_plans, app_private.sched_watchful, public.holiday_site_units, public.holiday_watchful_sites, app_private.camera_setting_changes, app_private.match_watchful_runs');
});
async function seed({id = 1, unit = 'SYNTHETIC 001', cameraPlan = plan(), watchful = armed(), linked = true} = {}) {
  const project = 'synthetic-' + id, site = 'Synthetic site ' + id;
  await db.query('select public.cos_sched_plan_save_v1($1::jsonb)', [JSON.stringify([{camera_device_id: id, unit_key: unit, camera: 'Synthetic camera ' + id, plan: cameraPlan}])]);
  if (linked) {
    await db.query('insert into public.holiday_site_units(unit_key,site_label) values($1,$2)', [unit, site]);
    await db.query('insert into public.holiday_watchful_sites(site_label,watchful_project_id) values($1,$2)', [site, project]);
    await db.query('select public.cos_sched_watchful_save_v1($1::jsonb)', [JSON.stringify([{id: project, name: site, tz: 'America/Chicago', armed: watchful}])]);
  }
  return project;
}
const report = async () => (await db.query('select public.cos_sched_report_v1() result')).rows[0].result;
const row = async () => (await report()).cameras[0];

test('minute conversion floors seconds and retains inclusive end minute without crossing 24:00', async () => {
  const r = (await db.query(`select app_private.sched_min_v1('23:59:59',true) end_of_day,
    app_private.sched_min_v1('05:59:59',true) inclusive_end,
    app_private.sched_min_v1('05:59:59',false) start_minute,
    app_private.sched_min_v1('05:59:30',true) ordinary_end,
    app_private.sched_min_v1('24:00:00',true) midnight`)).rows[0];
  assert.deepEqual(r, {end_of_day: 1440, inclusive_end: 360, start_minute: 359, ordinary_end: 359, midnight: 1440});
});

test('complete 24-hour weeks match without next-day or next-week spill', async () => {
  await seed();
  const r = await row();
  assert.equal(r.verdict, 'match'); assert.equal(r.gapMin, 0); assert.equal(r.extraMin, 0);
  assert.deepEqual(r.gaps, []); assert.deepEqual(r.extras, []);
});

test('numeric and boolean disabled plan flags produce a whole-week detection gap', async () => {
  for (const [i, Enabled] of [0, false].entries()) await seed({id: i + 1, unit: 'SYNTHETIC ' + i, cameraPlan: {...plan(), Enabled}});
  const r = await report();
  assert.equal(r.counts.gap, 2);
  for (const c of r.cameras) { assert.equal(c.gapMin, 10080); assert.equal(c.extraMin, 0); }
});

test('disabled days and disabled time slots do not count as camera coverage', async () => {
  const p = plan([['00:00:00', '12:00:00'], ['12:00:00', '23:59:59']]);
  p.Day[0].Enabled = false;
  p.Day[1].TimeSection[0].Enabled = 0;
  p.Day[2].TimeSection[1].Enabled = false;
  p.Day[3].TimeSection[0].Enabled = true;
  p.Day[3].TimeSection[1].Enabled = 1;
  await seed({cameraPlan: p});
  const r = await row();
  assert.equal(r.verdict, 'gap'); assert.equal(r.gapMin, 2880); assert.equal(r.extraMin, 0);
  assert.deepEqual(r.gaps, ['Sun 12:00 AM to Mon 12:00 PM', 'Tue 12:00 PM to Wed 12:00 AM']);
});

test('an entirely disarmed Watchful week is empty, not an unbounded range that falsely matches', async () => {
  await seed({watchful: armed([])});
  const r = await row();
  assert.equal(r.verdict, 'extra'); assert.equal(r.gapMin, 0); assert.equal(r.extraMin, 10080);
  assert.deepEqual(r.gaps, []); assert.deepEqual(r.extras, ['Sun 12:00 AM to Sun 12:00 AM']);
});

test('disarmed Watchful days do not erase extra detection time elsewhere in the week', async () => {
  const w = armed(); w[0] = []; w[6] = [];
  await seed({watchful: w});
  const r = await row();
  assert.equal(r.verdict, 'extra'); assert.equal(r.extraMin, 2880);
  assert.deepEqual(r.extras, ['Sun 12:00 AM to Mon 12:00 AM', 'Sat 12:00 AM to Sun 12:00 AM']);
});

test('all seven daily gaps and extras are returned instead of four gaps or two extras', async () => {
  await seed({id: 1, unit: 'SYNTHETIC GAPS', cameraPlan: plan([['12:00:00', '23:59:59']])});
  await seed({id: 2, unit: 'SYNTHETIC EXTRAS', watchful: armed([['12:00:00', '23:59:59']])});
  const r = await report(), gap = r.cameras.find(c => c.id === 1), extra = r.cameras.find(c => c.id === 2);
  assert.equal(gap.gapMin, 5040); assert.equal(gap.gaps.length, 7);
  assert.equal(extra.extraMin, 5040); assert.equal(extra.extras.length, 7);
  assert.equal(gap.gaps[6], 'Sat 12:00 AM to 12:00 PM');
  assert.equal(extra.extras[6], 'Sat 12:00 AM to 12:00 PM');
});

test('comparison details retain 56 ordered spans and full duration totals', async () => {
  const ranges = Array.from({length: 8}, (_, i) => [String(i * 3 + 1).padStart(2, '0') + ':00:00', String(i * 3 + 2).padStart(2, '0') + ':00:00']);
  await seed({id: 1, unit: 'SYNTHETIC GAPS', cameraPlan: plan([]), watchful: armed(ranges)});
  await seed({id: 2, unit: 'SYNTHETIC EXTRAS', cameraPlan: plan(ranges), watchful: armed([])});
  const r = await report(), gap = r.cameras.find(c => c.id === 1), extra = r.cameras.find(c => c.id === 2);
  assert.equal(gap.gapMin, 3360); assert.equal(extra.extraMin, 3360);
  assert.equal(gap.gaps.length, 56); assert.equal(extra.extras.length, 56);
  assert.equal(gap.gaps[0], 'Sun 1:00 AM to 2:00 AM');
  assert.equal(gap.gaps[55], 'Sat 10:00 PM to 11:00 PM');
  assert.deepEqual(gap.gaps, extra.extras);
});

test('freshness belongs to each camera and its linked Watchful site', async () => {
  const old = await seed({id: 1, unit: 'SYNTHETIC OLD'}), fresh = await seed({id: 2, unit: 'SYNTHETIC FRESH'});
  await db.query("update app_private.sched_camera_plans set read_at=now()-interval '2 hours' where camera_device_id=1");
  await db.query("update app_private.sched_watchful set read_at=now()-interval '1 hour' where watchful_project_id=$1", [old]);
  const r = await report(), older = r.cameras.find(c => c.id === 1), newer = r.cameras.find(c => c.id === 2);
  assert.ok(Date.parse(older.cameraAt) < Date.parse(newer.cameraAt));
  assert.ok(Date.parse(older.watchfulAt) < Date.parse(newer.watchfulAt));
  assert.equal(newer.cameraAt, r.checkedAt); assert.equal(newer.watchfulAt, r.watchfulAt);
  assert.notEqual(older.cameraAt, r.checkedAt); assert.notEqual(older.watchfulAt, r.watchfulAt);
  assert.ok(fresh);
});

test('an unlinked or expired Watchful read is not reported as a verified match', async () => {
  await seed({id: 1, unit: 'SYNTHETIC UNLINKED', linked: false});
  const expired = await seed({id: 2, unit: 'SYNTHETIC EXPIRED'});
  await db.query("update app_private.sched_watchful set read_at=now()-interval '4 days' where watchful_project_id=$1", [expired]);
  const r = await report();
  assert.equal(r.counts.unlinked, 2);
  for (const c of r.cameras) { assert.equal(c.verdict, 'unlinked'); assert.equal(c.watchfulAt, null); }
});

test('the existing under-ten-minute difference tolerance remains in place', async () => {
  const p = plan([['00:05:00', '23:59:59']]);
  await seed({cameraPlan: p});
  const r = await row();
  assert.equal(r.verdict, 'match'); assert.equal(r.gapMin, 0); assert.deepEqual(r.gaps, []);
});

test('report execution privileges and SECURITY DEFINER/search_path remain unchanged', async () => {
  const current = (await db.query("select proacl::text acl, prosecdef, proconfig from pg_proc where oid='public.cos_sched_report_v1()'::regprocedure")).rows[0];
  assert.deepEqual(current, originalAcl);
  for (const role of ['anon', 'authenticated', 'service_role']) {
    for (const fn of ['public.cos_sched_report_v1()', 'public.cos_cam_setting_recent_v1(bigint,integer)', 'public.cos_match_watchful_last_v1(text)']) {
      const allowed = (await db.query("select has_function_privilege($1,$2,'EXECUTE') allowed", [role, fn])).rows[0].allowed;
      assert.equal(allowed, role === 'service_role');
    }
  }
  const now = (await db.query("select proname,proacl::text acl,prosecdef,proconfig from pg_proc where oid in ('public.cos_cam_setting_recent_v1(bigint,integer)'::regprocedure,'public.cos_match_watchful_last_v1(text)'::regprocedure) order by proname")).rows;
  assert.deepEqual(now, historyAcl);
});

test('camera history distinguishes a pending durable baseline from its verified readback', async () => {
  const p = {camera_device_id: 1, unit_key: 'SYNTHETIC 001', camera: 'Synthetic camera', setting: 'intrusionPlan', before: {Enabled: 0}, sent: {Enabled: 1}, after: null,
    ok: false, answer: 'pending: baseline saved before PUT; not proof of a change', by_email: 'synthetic@example.invalid'};
  const pending = (await db.query('select public.cos_cam_setting_log_v1($1::jsonb) id', [JSON.stringify(p)])).rows[0].id;
  const verified = (await db.query('select public.cos_cam_setting_log_v1($1::jsonb) id', [JSON.stringify({...p, after: p.sent, ok: true, answer: 'verified: PUT 200/0'})])).rows[0].id;
  const r = (await db.query('select public.cos_cam_setting_recent_v1(1,10) result')).rows[0].result;
  assert.equal(r.length, 2);
  assert.equal(r[0].id, verified); assert.equal(r[0].ok, true); assert.equal(r[0].answer, 'verified: PUT 200/0');
  assert.deepEqual(r[0].before, p.before); assert.deepEqual(r[0].after, p.sent);
  assert.equal(r[1].id, pending); assert.equal(r[1].ok, false); assert.match(r[1].answer, /^pending:/);
  assert.equal(r[1].after, null); assert.equal(r[1].by, p.by_email); assert.equal(r[1].setting, p.setting);
  assert.ok(r[0].at); assert.ok(r[1].at);
  assert.equal((await db.query('select public.cos_cam_setting_recent_v1(1,1) result')).rows[0].result.length, 1);
});

test('last press keeps latest metadata and finds an earlier undoable run after no-op or reload', async () => {
  const save = async (p = {}) => (await db.query('select public.cos_match_watchful_save_v1($1::jsonb) id', [JSON.stringify({unit_key: 'SYNTHETIC 001', watchful_name: 'Synthetic site',
    status: 'matched', cameras: [], summary: [{result: 'matched'}], by_email: 'synthetic@example.invalid', ...p})])).rows[0].id;
  const last = async () => (await db.query("select public.cos_match_watchful_last_v1('synthetic 001') result")).rows[0].result;
  assert.equal(await last(), null);
  const written = await save({cameras: [{id: 1, pages: {intrusion: {written: true}}}]});
  const attempted = await save({status: 'partly', cameras: [{id: 1, pages: {outputs: {written: false, attempted: true}}}]});
  const noop = await save();
  await save({unit_key: 'SYNTHETIC OTHER', cameras: [{id: 2, pages: {intrusion: {written: true}}}]});
  const r = await last();
  assert.equal(r.id, noop); assert.equal(r.status, 'matched'); assert.equal(r.site, 'Synthetic site');
  assert.equal(r.by, 'synthetic@example.invalid'); assert.deepEqual(r.summary, [{result: 'matched'}]);
  assert.equal(r.undo_id, attempted); assert.ok(r.undo_at); assert.equal(r.undone_at, null);
  await db.query("select public.cos_match_watchful_undone_v1($1,'synthetic@example.invalid','[]'::jsonb)", [attempted]);
  assert.equal((await last()).undo_id, written, 'A completed restore is skipped; an earlier outstanding change remains discoverable');
  await db.query("select public.cos_match_watchful_undone_v1($1,'synthetic@example.invalid','[]'::jsonb)", [written]);
  const prepared = await save({status: 'running', cameras: [{id: 1, pages: {intrusion: {attempted: false, written: false}}}]});
  const done = await last();
  assert.equal(done.id, prepared); assert.equal(done.undo_id, null); assert.equal(done.undo_at, null);
});
