// Camera / Sniper down alerts (docs/db-changes/20261229_unit_down_alerts.sql) on a blank PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const read = f => readFileSync(new URL('../../docs/db-changes/' + f, import.meta.url), 'utf8');
const OWNER = 'e4abc521-1ef3-45a6-9829-b87faff78210', OTHER = '00000000-0000-4000-8000-000000000001', IT = '00000000-0000-4000-8000-000000000002';

async function fresh(extra = 0) {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private; create schema inhand_private;
    create table public.camera_devices(id bigint primary key, unit_key text, device_name text, activation_state text, organization text);
    create table public.camera_health_current(camera_device_id bigint primary key, overall_status text, confirmed_outage boolean, consecutive_failures int, checked_at timestamptz);
    create table app_private.cos_pulse_latest(id bigint primary key, binding text, observed timestamptz, star text, direct boolean, misses smallint, frame_at timestamptz);
    create table public.camera_unit_routers(unit_key text, current_status text, updated_at timestamptz default now());
    create table app_private.cos_mhelp_unit_link(unit_key text, mhelp_product_id text);
    create table app_private.cos_mhelp_field_list(mhelp_product_id text, placement text, customer text);
    create table inhand_private.router_alerts(unit_key text, kind text, created_at timestamptz default now());
    create table public.profiles(user_id uuid, role text, active boolean, archived_at timestamptz);
    create table public.app_notifications(recipient_user_id uuid, kind text, title text, body text, unit_tag text);
    insert into public.profiles values ('${OWNER}','owner',true,null),('${OTHER}','owner',true,null),('${IT}','it',true,null);
    insert into public.camera_devices values (1,'SNIPER 302','S','active','x'),(2,'SPOTTER 9','c1','active','x'),(3,'SPOTTER 9','c2','active','x'),(4,'SHOP 1','s','active','x');
    insert into app_private.cos_mhelp_unit_link values ('SNIPER 302','a'),('SPOTTER9','b'),('SHOP 1','c');
    insert into app_private.cos_mhelp_field_list values ('a','FIELD','Golf Cars'),('b','FIELD','Duke'),('c','SHOP','COS');
    insert into public.camera_unit_routers values ('SNIPER 302','offline'),('SPOTTER 9','online');`);
  await db.exec(read('20261229_camera_updown.sql'));
  const sql = read('20261229_unit_down_alerts.sql'); await db.exec(sql); await db.exec(sql);
  for (let i = 0; i < extra; i++) await db.exec(`insert into public.camera_devices values (${100 + i},'U${i}','u','active','x'); insert into app_private.cos_mhelp_unit_link values ('U${i}','p${i}'); insert into app_private.cos_mhelp_field_list values ('p${i}','FIELD','C');`);
  return db;
}
// Put a camera in a state that began `min` minutes ago, on a reading taken now.
const set = (db, id, state, min, readMin = 0) => db.exec(`
  insert into app_private.camera_updown_last values (${id},'${state}',now()-interval '${min} minutes') on conflict(camera_device_id) do update set state=excluded.state, at=excluded.at;
  delete from public.camera_health_current where camera_device_id=${id};
  alter table public.camera_health_current disable trigger all;
  insert into public.camera_health_current values (${id},'x',false,0,now()-interval '${readMin} minutes');
  alter table public.camera_health_current enable trigger all;`);
const on = (db, ago = 600) => db.exec(`update app_private.unit_alert_gate set mode='on', since=now()-interval '${ago} minutes'`);
const run = async (db, dry = false) => (await db.query(`select public.cos_unit_alerts_v1(${dry}) r`)).rows[0].r;
const titles = r => r.alerts.map(a => a.title);
const age = (db, h) => db.exec(`update app_private.unit_alerts set created_at=created_at-interval '${h} hours', down_at=down_at-interval '${h} hours'`);

test('installed off, locked to the service, a dry run writes nothing', async () => {
  const db = await fresh();
  await set(db, 1, 'down', 20);
  assert.equal((await run(db)).off, true);
  const dry = await run(db, true);
  assert.deepEqual(titles(dry), ['Unit down: SNIPER 302']);
  assert.match(dry.alerts[0].body, /Golf Cars\. 1 of 1 camera not answering since .*router is offline too/);
  assert.equal((await db.query(`select (select count(*) from app_private.unit_alerts)::int + (select count(*) from public.app_notifications)::int n`)).rows[0].n, 0);
  const g = (await db.query(`select has_function_privilege('authenticated','public.cos_unit_alerts_v1(boolean)','execute') a, has_function_privilege('service_role','public.cos_unit_alerts_v1(boolean)','execute') s`)).rows[0];
  assert.deepEqual(g, {a: false, s: true});
});

test('ten minutes first; shop units, old readings and older outages never alert', async () => {
  const db = await fresh(); await on(db, 60);
  await set(db, 1, 'down', 9); assert.deepEqual(titles(await run(db)), []);
  await set(db, 1, 'down', 20, 40); assert.deepEqual(titles(await run(db)), []);
  await set(db, 1, 'down', 90); assert.deepEqual(titles(await run(db)), []);
  await set(db, 4, 'down', 20); assert.deepEqual(titles(await run(db)), []);
});

test('one alert an outage, to James only, not another owner sign-in or IT; a second camera later does alert', async () => {
  const db = await fresh(); await on(db);
  await set(db, 2, 'down', 12); await set(db, 3, 'up', 500);
  const r = await run(db);
  assert.deepEqual(titles(r), ['Camera down: SPOTTER 9']);
  assert.match(r.alerts[0].body, /1 of 2 cameras .*router is online/);
  assert.deepEqual(r.alerts[0].recipients, [OWNER]);
  assert.deepEqual(titles(await run(db)), []);
  await set(db, 3, 'down', 11);
  assert.deepEqual(titles(await run(db)), ['Unit down: SPOTTER 9']);
  assert.deepEqual(titles(await run(db)), []);
  assert.equal((await db.query(`select count(*)::int n from public.app_notifications where recipient_user_id<>'${OWNER}'`)).rows[0].n, 0);
});

test('Back once, after ten minutes up; a camera that keeps dropping waits six hours', async () => {
  const db = await fresh(); await on(db, 6000);
  await set(db, 1, 'down', 20); await run(db); await age(db, 1);
  await set(db, 1, 'up', 5); assert.deepEqual(titles(await run(db)), []);
  await set(db, 1, 'up', 11); assert.deepEqual(titles(await run(db)), ['Back up: SNIPER 302']);
  assert.deepEqual(titles(await run(db)), []);
  await set(db, 1, 'down', 15); assert.deepEqual(titles(await run(db)), []);
  await age(db, 6); assert.deepEqual(titles(await run(db)), ['Unit down: SNIPER 302']);
});

test('no second message when the router alert already said it', async () => {
  const db = await fresh(); await on(db);
  await set(db, 1, 'down', 45); await db.exec(`insert into inhand_private.router_alerts values ('SNIPER 302','down')`);
  assert.deepEqual(titles(await run(db)), []);
});

test('many at once is one message', async () => {
  const db = await fresh(12); await on(db);
  for (let i = 0; i < 12; i++) await set(db, 100 + i, 'down', 15);
  assert.deepEqual(titles(await run(db)), ['12 units down at once']);
  assert.deepEqual(titles(await run(db)), []);
});
