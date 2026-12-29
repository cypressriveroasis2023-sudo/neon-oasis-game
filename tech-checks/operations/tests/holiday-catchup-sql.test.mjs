// The holiday catch-up record (docs/db-changes/20261229_holiday_catchup_putback.sql) on a blank PostgreSQL:
// it asks the writers to put back only units whose holiday is over, that are still on the list, online and not
// asked lately, never one another approved holiday holds now, and browsers cannot call it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql = readFileSync(new URL('../../docs/db-changes/20261229_holiday_catchup_putback.sql', import.meta.url), 'utf8');
const PLAN = '/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone';
const NVR = '/LAPI/V1.0/Channels/2/Smart/IntrusionDetection/WeekPlan';

async function blank() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema app_private; create schema extensions; create schema net; create schema vault;
    create table vault.decrypted_secrets (name text, decrypted_secret text);
    insert into vault.decrypted_secrets values ('camera_health_cron_secret', 'k');
    create table net.calls (id bigserial primary key, url text, headers jsonb, body jsonb);
    create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint
      language sql as $$ insert into net.calls (url, headers, body) values (url, headers, body) returning id $$;
    create table public.holiday_calendar (label text primary key, start_local text, end_local text, status text, legacy boolean default false, practice boolean default false);
    create table public.holiday_site_units (id bigserial primary key, holiday_label text, site_label text, unit_key text);
    create table public.holiday_site_windows (holiday_label text, site_label text, christmas_start_local text, christmas_end_local text, newyear_start_local text, newyear_end_local text, created_at timestamptz default now());
    create table public.holiday_schedule_baselines (id bigserial primary key, holiday_label text, unit_key text, rule_path text, applied_at timestamptz, restored_at timestamptz);
    create table public.camera_devices (id bigserial primary key, unit_key text, source_status text);
    insert into public.holiday_calendar values
      ('christmas_newyear_2026', '2026-12-24T18:00:00', '2027-01-02T07:00:00', 'approved', true, false),
      ('mlk_2027', '2027-01-17T18:00:00', '2027-01-19T07:00:00', 'approved', false, false);
    insert into public.holiday_site_units (holiday_label, site_label, unit_key) values
      ('christmas_newyear_2026', 'Atlas', 'SPOTTER 268'), ('christmas_newyear_2026', 'Atlas', 'SPOTTER 222'),
      ('christmas_newyear_2026', 'E-Z Bel', 'RANGER 004'), ('christmas_newyear_2026', 'Atlas', 'SOLARSPOTTER 019'),
      ('christmas_newyear_2026', 'Busy', 'SPOTTER 100'), ('mlk_2027', 'Busy', 'SPOTTER 100'),
      ('christmas_newyear_2026', 'Done', 'SPOTTER 300');
    insert into public.holiday_site_windows (holiday_label, site_label, christmas_end_local, newyear_end_local) values
      ('christmas_newyear_2026', 'E-Z Bel', null, '2027-01-04T07:00:00');
    insert into public.holiday_schedule_baselines (holiday_label, unit_key, rule_path, applied_at, restored_at) values
      ('christmas_newyear_2026', 'SPOTTER 268', '${NVR}', '2027-01-01 00:00Z', null),            -- open recorder, online: due
      ('christmas_newyear_2026', 'SPOTTER 222', '${NVR}', '2027-01-01 00:00Z', null),            -- open recorder, offline
      ('christmas_newyear_2026', 'SOLARSPOTTER 019', '${PLAN}', '2027-01-01 00:00Z', '2026-12-26 13:00Z'), -- open again: due
      ('christmas_newyear_2026', 'RANGER 004', '${PLAN}', '2026-12-26 00:00Z', null),             -- own window to 4 Jan
      ('christmas_newyear_2026', 'SOLARSPOTTER 029', '${PLAN}', '2026-12-24 21:00Z', null),       -- taken off the list
      ('christmas_newyear_2026', 'SPOTTER 100', '${PLAN}', '2027-01-01 00:00Z', null),            -- MLK holds it later
      ('christmas_newyear_2026', 'SPOTTER 300', '${PLAN}', '2027-01-01 00:00Z', '2027-01-02 13:00Z'), -- put back already
      ('christmas_newyear_2026', 'HELIOS 001', '/LAPI/V1.0/Channel/0/Smart/SmartRule/IntrosionZone', '2026-12-10 16:00Z', null); -- not a plan
    insert into public.camera_devices (unit_key, source_status) values
      ('SPOTTER 268', 'online'), ('SPOTTER 222', 'offline'), ('SOLARSPOTTER 019', 'online'), ('SOLARSPOTTER 019', 'offline'),
      ('RANGER 004', 'online'), ('SOLARSPOTTER 029', 'online'), ('SPOTTER 100', 'online'), ('SPOTTER 300', 'online');`);
  await db.exec(sql);
  await db.exec(sql);   // running it twice changes nothing
  return db;
}
const why = async (db, at) => Object.fromEntries((await db.query(
  `select unit_key, why from public.holiday_catchup_units_v1($1::timestamptz)`, [at])).rows.map((r) => [r.unit_key, r.why]));

test('only units whose holiday is over, still on the list, online and free are due', async () => {
  const db = await blank();
  // 2 Jan, half an hour after the New Year end: everything still waits for the 30-minute jobs.
  assert.deepEqual(await why(db, '2027-01-02 13:30Z'), {
    'RANGER 004': 'window_running', 'SOLARSPOTTER 019': 'window_running', 'SOLARSPOTTER 029': 'not_on_list',
    'SPOTTER 100': 'window_running', 'SPOTTER 222': 'window_running', 'SPOTTER 268': 'window_running'});
  // 7 Jan: the holiday is over; E-Z Bel's own window ended 4 Jan; 222 is offline; 029 is never touched.
  assert.deepEqual(await why(db, '2027-01-07 18:00Z'), {
    'RANGER 004': 'due', 'SOLARSPOTTER 019': 'due', 'SOLARSPOTTER 029': 'not_on_list',
    'SPOTTER 100': 'due', 'SPOTTER 222': 'offline', 'SPOTTER 268': 'due'});
  // 17 Jan evening: the MLK holiday has SPOTTER 100 now, so the catch-up leaves it alone.
  assert.equal((await why(db, '2027-01-18 02:00Z'))['SPOTTER 100'], 'other_holiday');
});

test('the tick asks both writers with the right words, logs it and waits 2 hours to ask again', async () => {
  const db = await blank();
  await db.exec(`update public.holiday_calendar set start_local = '2027-02-14T18:00:00', end_local = '2027-02-16T07:00:00' where label = 'mlk_2027';
    update public.holiday_schedule_baselines set applied_at = '2026-12-31 00:00Z' where true;
    update public.holiday_calendar set end_local = '2026-12-28T07:00:00' where label = 'christmas_newyear_2026';
    update public.holiday_site_windows set newyear_end_local = '2026-12-28T07:00:00' where true;`);
  const out = (await db.query('select public.holiday_catchup_tick_v1() as r')).rows[0].r;
  assert.equal(out.asked, 4);
  const calls = (await db.query('select url, headers, body from net.calls order by id')).rows;
  assert.equal(calls.length, 2, 'one call per writer');
  assert.match(calls[0].url, /holiday-schedule-window$/);
  assert.deepEqual(calls[0].body.units, ['RANGER 004', 'SOLARSPOTTER 019', 'SPOTTER 100', 'SPOTTER 268']);
  assert.equal(calls[0].body.phase, 'putback');
  assert.equal(calls[0].body.confirm, 'HOLIDAY PUTBACK');
  assert.equal(calls[0].body.live, true);
  assert.equal(calls[0].body.extended, undefined, 'a put-back is never extended');
  assert.match(calls[1].url, /holiday-nvr-window$/);
  assert.equal(calls[1].body.mode, 'putback');
  assert.equal(calls[1].body.confirm, 'NVR HOLIDAY PUTBACK');
  assert.equal(calls[0].headers['x-camera-cron-secret'], 'k');
  assert.equal(calls[0].headers['x-region'], 'us-east-1');
  // Asked again at once: nothing (each unit waits 2 hours).
  assert.equal((await db.query('select public.holiday_catchup_tick_v1() as r')).rows[0].r.asked, 0);
  assert.equal((await db.query('select count(*)::int n from net.calls')).rows[0].n, 2);
  assert.equal((await db.query(`select count(*)::int n from app_private.holiday_catchup_log where action = 'putback_sent'`)).rows[0].n, 4);
});

test('a calendar holiday gets its own label and words, at most 6 units a run, and browsers cannot call it', async () => {
  const db = await blank();
  await db.exec(`insert into public.holiday_calendar values ('memorial_day_2027', '2026-12-01T18:00:00', '2026-12-02T07:00:00', 'done', false, false);`);
  for (let i = 1; i <= 8; i++) await db.exec(`insert into public.holiday_site_units (holiday_label, site_label, unit_key) values ('memorial_day_2027', 'Yard', 'SPOTTER 9${i}');
    insert into public.holiday_schedule_baselines (holiday_label, unit_key, rule_path, applied_at) values ('memorial_day_2027', 'SPOTTER 9${i}', '${PLAN}', '2026-12-01 23:00Z');
    insert into public.camera_devices (unit_key, source_status) values ('SPOTTER 9${i}', 'online');`);
  await db.exec(`delete from public.holiday_schedule_baselines where holiday_label = 'christmas_newyear_2026'`);
  const out = (await db.query('select public.holiday_catchup_tick_v1() as r')).rows[0].r;
  assert.equal(out.asked, 6);
  const calls = (await db.query('select body from net.calls order by id')).rows.map((r) => r.body);
  assert.equal(calls[0].holiday_label, 'memorial_day_2027');
  assert.equal(calls[0].confirm, 'HOLIDAY PUTBACK memorial_day_2027');
  assert.equal(calls[1].label, 'memorial_day_2027');
  assert.equal(calls[1].confirm, 'NVR HOLIDAY PUTBACK memorial_day_2027');
  assert.equal(calls[0].units.length, 6);
  const priv = (await db.query(`select
      has_function_privilege('anon', 'public.holiday_catchup_tick_v1()', 'execute') a,
      has_function_privilege('authenticated', 'public.holiday_catchup_units_v1(timestamptz)', 'execute') b,
      has_function_privilege('service_role', 'public.holiday_catchup_tick_v1()', 'execute') c`)).rows[0];
  assert.deepEqual(priv, {a: false, b: false, c: true});
});
