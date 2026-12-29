// Up/down history (docs/db-changes/20261229_camera_updown.sql) on a blank PostgreSQL: a row is written only when a camera
// changes between Up and Down, by the board's own rules, never on one miss or a missing reading; a broken note never
// stops the check that fired it; browsers are locked out.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql = readFileSync(new URL('../../docs/db-changes/20261229_camera_updown.sql', import.meta.url), 'utf8');

async function fresh() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private;
    create table public.camera_devices(id bigint primary key, unit_key text, device_name text, activation_state text);
    create table public.camera_health_current(camera_device_id bigint primary key, overall_status text, confirmed_outage boolean, consecutive_failures int, checked_at timestamptz);
    create table app_private.cos_pulse_latest(id bigint primary key, binding text, observed timestamptz, star text, direct boolean, misses smallint, frame_at timestamptz);
    insert into public.camera_devices values (1,'SNIPER 2 347','Sniper 2-347',null),(2,'SOLARSPOTTER 049','SS049 Cam 1','active'),(3,'SOLARSPOTTER 049','SS049 Cam 2','active'),(4,'GONE 1','x','deactivated');`);
  await db.exec(sql); await db.exec(sql);
  return db;
}
const rows = async db => (await db.query(`select camera_device_id as id, state, source from app_private.camera_updown order by id, at`)).rows;
const pulse = (db, id, at, {star = 'online', direct = true, misses = 0, frame = null} = {}) => db.query(
  `insert into app_private.cos_pulse_latest values ($1,'b',$2,$3,$4,$5,$6) on conflict(id) do update set observed=excluded.observed, star=excluded.star, direct=excluded.direct, misses=excluded.misses, frame_at=excluded.frame_at`,
  [id, at, star, direct, misses, frame]);
const sweep = (db, id, at, status, {confirmed = false, fails = 0} = {}) => db.query(
  `insert into public.camera_health_current values ($1,$2,$3,$4,$5) on conflict(camera_device_id) do update set overall_status=excluded.overall_status, confirmed_outage=excluded.confirmed_outage, consecutive_failures=excluded.consecutive_failures, checked_at=excluded.checked_at`,
  [id, status, confirmed, fails, at]);
const t = m => new Date(Date.UTC(2026, 11, 29, 12, m)).toISOString();

test('locked to the service, RLS on', async () => {
  const db = await fresh();
  for (const tbl of ['camera_updown', 'camera_updown_last']) {
    const r = (await db.query(`select c.relrowsecurity rls, has_table_privilege('anon', c.oid, 'select') anon from pg_class c where c.oid = 'app_private.${tbl}'::regclass`)).rows[0];
    assert.deepEqual(r, {rls: true, anon: false});
  }
  const g = (await db.query(`select has_function_privilege('anon','public.cos_camera_updown_v1(text,integer)','execute') anon, has_function_privilege('authenticated','public.cos_camera_updown_v1(text,integer)','execute') auth, has_function_privilege('service_role','public.cos_camera_updown_v1(text,integer)','execute') svc`)).rows[0];
  assert.deepEqual(g, {anon: false, auth: false, svc: true});
});

test('the minute check: a change is written once; one miss and a single vote are not a change', async () => {
  const db = await fresh();
  await pulse(db, 2, t(0));                                   // two votes: Up
  await pulse(db, 2, t(1));                                   // still Up: nothing new
  await pulse(db, 2, t(2), {star: 'offline', direct: false, misses: 1}); // one miss: not Down
  await pulse(db, 2, t(3), {star: 'unknown', direct: true});  // one vote: no reading, not Down
  await pulse(db, 2, t(4), {star: 'offline', direct: false, misses: 2}); // second miss: Down
  await pulse(db, 2, t(5), {star: 'offline', direct: true, frame: t(5)}); // answered + picture: Up
  assert.deepEqual(await rows(db), [{id: 2, state: 'up', source: 'pulse'}, {id: 2, state: 'down', source: 'pulse'}, {id: 2, state: 'up', source: 'pulse'}]);
});

test('the sweep: Down only on a confirmed outage or a second miss', async () => {
  const db = await fresh();
  await sweep(db, 1, t(0), 'online');
  await sweep(db, 1, t(15), 'offline', {fails: 1});
  await sweep(db, 1, t(30), 'offline', {fails: 2});
  await sweep(db, 1, t(45), 'unknown');
  await sweep(db, 1, t(60), 'online');
  assert.deepEqual((await rows(db)).map(r => r.state), ['up', 'down', 'up']);
});

test('a camera COS does not know, or a bad row, never stops the check', async () => {
  const db = await fresh();
  await pulse(db, 999, t(0));
  await db.query(`drop table app_private.camera_updown cascade`);
  await pulse(db, 2, t(1));                                   // the note fails inside; the check's own write stands
  assert.equal((await db.query(`select count(*)::int n from app_private.cos_pulse_latest`)).rows[0].n, 2);
});

test('the read: one unit by letters and digits, its cameras, the state before the window and the changes in it', async () => {
  const db = await fresh();
  await db.query(`insert into app_private.camera_updown(camera_device_id,unit_key,state,at,source) values
    (2,'SOLARSPOTTER 049','down',now()-interval '40 days','pulse'),(2,'SOLARSPOTTER 049','up',now()-interval '3 days','pulse'),(2,'SOLARSPOTTER 049','down',now()-interval '2 hours','pulse')`);
  const r = (await db.query(`select public.cos_camera_updown_v1('Solar Spotter 049', 30) v`)).rows[0].v;
  assert.equal(r.cameras.length, 2);
  const c = r.cameras.find(x => x.id === 2);
  assert.equal(c.before, 'down'); assert.deepEqual(c.changes.map(x => x.state), ['up', 'down']); assert.ok(c.first);
  assert.deepEqual(r.cameras.find(x => x.id === 3).changes, []);
  assert.equal((await db.query(`select public.cos_camera_updown_v1('Sniper 2-347', 30) v`)).rows[0].v.cameras.length, 1, 'a camera with no activation state counts');
  assert.deepEqual((await db.query(`select public.cos_camera_updown_v1('gone 1', 30) v`)).rows[0].v.cameras, [], 'a deactivated camera is left out');
});
