// docs/db-changes/20261229_holiday_watchful_now.sql on a blank PostgreSQL: each holiday site gets this morning's
// Watchful week and whether its holiday is over; an old or other-zone read is left out; browsers cannot call it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql = readFileSync(new URL('../../docs/db-changes/20261229_holiday_watchful_now.sql', import.meta.url), 'utf8');

test('this morning\'s Watchful week per holiday site, and whether the holiday is over', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private;
    create table public.holiday_calendar (label text primary key, end_local text);
    create table public.holiday_site_windows (holiday_label text, site_label text, christmas_end_local text, newyear_end_local text);
    create table public.holiday_watchful_schedules (holiday_label text, site_label text, watchful_project_id text, time_zone text, armed_by_day jsonb);
    create table app_private.sched_watchful (watchful_project_id text, time_zone text, armed_by_day jsonb, read_at timestamptz);
    insert into public.holiday_calendar values ('xmas', '2020-01-02T07:00:00'), ('later', '2999-01-02T07:00:00');
    insert into public.holiday_site_windows values ('xmas', 'Own late', null, '2999-01-04T07:00:00');
    insert into public.holiday_watchful_schedules values
      ('xmas', 'Done', 'p1', 'America/Chicago', '{"1":["18:00:00-23:59:59"]}'),
      ('xmas', 'Own late', 'p2', 'America/Chicago', '{"1":["19:00:00-23:59:59"]}'),
      ('xmas', 'Old read', 'p3', 'America/Chicago', '{}'),
      ('xmas', 'Other zone', 'p4', 'America/Chicago', '{}'),
      ('later', 'Running', 'p1', 'America/Chicago', '{}');
    insert into app_private.sched_watchful values
      ('p1', 'America/Chicago', '{"1":["20:00:00-23:59:59"]}', now() - interval '2 hours'),
      ('p2', 'America/Chicago', '{"1":["19:00:00-23:59:59"]}', now() - interval '2 hours'),
      ('p3', 'America/Chicago', '{"1":["19:00:00-23:59:59"]}', now() - interval '3 days'),
      ('p4', 'America/Denver', '{"1":["19:00:00-23:59:59"]}', now() - interval '2 hours');`);
  await db.exec(sql);
  await db.exec(sql);   // running it twice changes nothing
  const rows = (await db.query(`select site_label, armed_by_day, holiday_over from public.holiday_watchful_now_v1('xmas') order by 1`)).rows;
  assert.deepEqual(rows.map((r) => [r.site_label, r.holiday_over]), [['Done', true], ['Own late', false]],
    'the old read and the other time zone are left out; a site with its own later end is not over yet');
  assert.deepEqual(rows[0].armed_by_day, {1: ['20:00:00-23:59:59']});
  assert.deepEqual((await db.query(`select site_label, holiday_over from public.holiday_watchful_now_v1('later')`)).rows,
    [{site_label: 'Running', holiday_over: false}]);
  assert.deepEqual((await db.query(`select
      has_function_privilege('anon', 'public.holiday_watchful_now_v1(text)', 'execute') a,
      has_function_privilege('authenticated', 'public.holiday_watchful_now_v1(text)', 'execute') b,
      has_function_privilege('service_role', 'public.holiday_watchful_now_v1(text)', 'execute') c`)).rows[0], {a: false, b: false, c: true});
});
