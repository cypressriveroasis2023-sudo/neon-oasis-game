// Up / down history (docs/db-changes/20261229_up_down_history.sql) on a blank PostgreSQL: browsers are locked out, an outage
// opens only on a firm down (two misses and Star4Live offline, or an Avigilon confirmed outage), closes only on a firm up,
// a missing or old reading changes nothing, and a camera with no reading for a day is closed as no_reading, never back up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql = readFileSync(new URL('../../docs/db-changes/20261229_up_down_history.sql', import.meta.url), 'utf8');

test('the up / down history installs, locks out browsers and records only firm changes', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private; create schema auth; create schema cron;
    create function auth.role() returns text language sql as $$ select 'service_role'::text $$;
    create table cron.jobs (name text primary key, sched text, cmd text);
    create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.jobs values (n, s, c) on conflict (name) do update set sched = excluded.sched, cmd = excluded.cmd returning 1::bigint $$;
    create table public.camera_devices (id bigint primary key, unit_key text, device_name text);
    create table app_private.cos_pulse_latest (id bigint primary key, binding text, observed timestamptz, star text, direct boolean, misses smallint, frame_at timestamptz);
    create table public.camera_health_current (camera_device_id bigint primary key, overall_status text, checked_at timestamptz, consecutive_failures int,
      first_failed_at timestamptz, confirmed_outage boolean);
    insert into public.camera_devices values (1, 'SPOTTER 900', 'Spotter 900 Cam 1'), (2, 'SPOTTER 900', 'Spotter 900 Cam 2'), (3, 'SNIPER 901', 'Sniper 901'), (4, 'SPOTTER 902', 'Spotter 902');`);
  await db.exec(sql);
  await db.exec(sql);
  const one = async (q, p = []) => (await db.query(q, p)).rows[0];
  assert.equal((await one(`select cmd from cron.jobs where name = 'cos-outage-history'`)).cmd, 'select app_private.cos_outage_tick_v1();');
  for (const t of ['camera_outages', 'camera_outage_state']) {
    const r = await one(`select c.relrowsecurity as rls, (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
      has_table_privilege('anon', c.oid, 'select') as anon, has_table_privilege('authenticated', c.oid, 'select') as auth from pg_class c where c.oid = 'app_private.${t}'::regclass`);
    assert.deepEqual(r, {rls: true, policies: 0, anon: false, auth: false}, t);
  }
  const g = await one(`select has_function_privilege('anon', 'public.cos_outage_history_v1(integer)', 'execute') as anon,
    has_function_privilege('authenticated', 'public.cos_outage_history_v1(integer)', 'execute') as auth,
    has_function_privilege('service_role', 'public.cos_outage_history_v1(integer)', 'execute') as svc,
    has_function_privilege('authenticated', 'app_private.cos_outage_tick_v1()', 'execute') as tick`);
  assert.deepEqual(g, {anon: false, auth: false, svc: true, tick: false});

  const pulse = (id, ago, star, direct, misses) => db.query(`insert into app_private.cos_pulse_latest values ($1, 'b', now() - make_interval(mins => $2), $3, $4, $5, null)
    on conflict (id) do update set observed = excluded.observed, star = excluded.star, direct = excluded.direct, misses = excluded.misses`, [id, ago, star, direct, misses]);
  const tick = async () => (await one('select app_private.cos_outage_tick_v1() as r')).r;
  const outages = async () => (await db.query('select camera_id, up_at is null as open, closed_how, before_record from app_private.camera_outages order by id')).rows;

  // All up: nothing opens.
  await pulse(1, 0, 'online', true, 0); await pulse(2, 0, 'online', true, 0); await pulse(4, 0, 'online', true, 0);
  await db.exec(`insert into public.camera_health_current values (3, 'online', now(), 0, null, false)`);
  assert.equal((await tick()).opened, 0);
  // One miss, or Star4Live still online: not a drop.
  await pulse(1, 0, 'offline', false, 1); await pulse(2, 0, 'online', false, 2);
  assert.equal((await tick()).opened, 0, 'one miss or Star4Live online is never a drop');
  // An old reading changes nothing.
  await pulse(4, 30, 'offline', false, 5);
  assert.equal((await tick()).opened, 0, 'a reading over 10 minutes old is not used');
  // Firm down: two misses and Star4Live offline.
  await pulse(1, 0, 'offline', false, 2);
  const t1 = await tick();
  assert.equal(t1.opened, 1);
  assert.deepEqual(await outages(), [{camera_id: 1, open: true, closed_how: null, before_record: false}]);
  assert.equal((await tick()).opened, 0, 'one outage per drop');
  // Avigilon confirmed outage.
  await db.exec(`update public.camera_health_current set overall_status = 'offline', confirmed_outage = true, checked_at = now() where camera_device_id = 3`);
  assert.equal((await tick()).opened, 1);
  // Back up: closed as back_up.
  await pulse(1, 0, 'online', true, 0);
  assert.equal((await tick()).closed, 1);
  const closed = (await outages())[0];
  assert.equal(closed.open, false); assert.equal(closed.closed_how, 'back_up');
  // A camera never seen up before it was down is marked before_record.
  await db.exec(`insert into public.camera_devices values (5, 'SPOTTER 903', 'Spotter 903')`);
  await pulse(5, 0, 'offline', false, 3);
  await tick();
  assert.equal((await outages()).find(o => o.camera_id === 5).before_record, true);
  // No reading for a day: closed as no_reading, never as back up.
  await db.exec(`update app_private.camera_outage_state set seen_at = now() - interval '25 hours' where camera_id = 5; delete from app_private.cos_pulse_latest where id = 5`);
  assert.equal((await tick()).lost, 1);
  assert.equal((await outages()).find(o => o.camera_id === 5).closed_how, 'no_reading');

  const h = (await one('select public.cos_outage_history_v1(30) as r')).r;
  assert.equal(h.days, 30);
  assert.equal(h.outages.length, 3);
  const sniper = h.outages.find(o => o.unit === 'SNIPER 901');
  assert.equal(sniper.source, 'avigilon'); assert.equal(sniper.up, null);
  assert.ok(h.since && h.at);
});
