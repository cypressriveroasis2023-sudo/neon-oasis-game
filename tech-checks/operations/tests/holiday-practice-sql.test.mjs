// The practice-run SQL record (docs/db-changes/20261224_holiday_practice.sql) runs on a blank PostgreSQL: every holiday
// already on the calendar stays a real one, the practice site is found by its exact Watchful name only, and browsers
// cannot read it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql = readFileSync(new URL('../../docs/db-changes/20261224_holiday_practice.sql', import.meta.url), 'utf8');
const sql058 = readFileSync(new URL('../../docs/db-changes/20261224_holiday_practice_site_058.sql', import.meta.url), 'utf8');

test('the practice record installs, leaves real holidays real and finds only the test site', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private;
    create table public.holiday_calendar (label text primary key, name text not null, status text not null default 'planned');
    create table app_private.sched_watchful (watchful_project_id text primary key, watchful_name text, time_zone text);
    insert into public.holiday_calendar (label, name) values ('christmas_newyear_2026', 'Christmas and New Year'), ('memorial_day_2027', 'Memorial Day');
    insert into app_private.sched_watchful values ('11111111-2222-4333-8444-555555555555', 'Helios 012 - COS Shop Test Annex', 'America/Chicago'),
      ('99999999-2222-4333-8444-555555555555', 'A Customer Site', 'America/Chicago');`);
  await db.exec(sql);
  await db.exec(sql);   // running it twice changes nothing
  const one = async (q, p = []) => (await db.query(q, p)).rows[0];
  assert.deepEqual((await db.query('select practice, count(*)::int as n from public.holiday_calendar group by 1')).rows, [{practice: false, n: 2}]);
  await assert.rejects(db.query(`insert into public.holiday_calendar (label, name, practice) values ('x', 'x', null)`), 'practice is never unknown');
  assert.deepEqual(await one(`select has_function_privilege('anon', 'public.holiday_practice_site_v1()', 'execute') as anon,
    has_function_privilege('authenticated', 'public.holiday_practice_site_v1()', 'execute') as auth, has_function_privilege('service_role', 'public.holiday_practice_site_v1()', 'execute') as svc`),
    {anon: false, auth: false, svc: true});
  // A site whose name only starts the same is not the practice site: no id, so the calendar refuses to start a practice.
  let site = (await one('select public.holiday_practice_site_v1() as s')).s;
  assert.equal(site.site, 'Helios 012 - COS Shop Test');
  assert.equal(site.unit, 'HELIOS 012');
  assert.equal(site.watchful_project_id, null);
  await db.exec(`insert into app_private.sched_watchful values ('22222222-2222-4333-8444-555555555555', 'Helios 012 - COS Shop Test', 'America/Chicago')`);
  site = (await one('select public.holiday_practice_site_v1() as s')).s;
  assert.equal(site.watchful_project_id, '22222222-2222-4333-8444-555555555555');
  assert.equal(site.time_zone, 'America/Chicago');
  // The later record moves the practice to Solar Spotter 058 and its own test site, again by exact name only.
  await db.exec(`insert into app_private.sched_watchful values ('33333333-2222-4333-8444-555555555555', 'Solar Spotter Test ', 'America/Chicago')`);
  await db.exec(sql058);
  await db.exec(sql058);
  site = (await one('select public.holiday_practice_site_v1() as s')).s;
  assert.equal(site.site, 'Solar Spotter 058 Test');
  assert.equal(site.unit, 'SOLARSPOTTER 058');
  assert.equal(site.watchful_project_id, null, 'the other Solar Spotter test site is not it');
  await db.exec(`insert into app_private.sched_watchful values ('44444444-2222-4333-8444-555555555555', 'Solar Spotter 058 Test', 'America/Chicago')`);
  site = (await one('select public.holiday_practice_site_v1() as s')).s;
  assert.equal(site.watchful_project_id, '44444444-2222-4333-8444-555555555555');
  assert.deepEqual(await one(`select has_function_privilege('anon', 'public.holiday_practice_site_v1()', 'execute') as anon,
    has_function_privilege('authenticated', 'public.holiday_practice_site_v1()', 'execute') as auth, has_function_privilege('service_role', 'public.holiday_practice_site_v1()', 'execute') as svc`),
    {anon: false, auth: false, svc: true});
});
