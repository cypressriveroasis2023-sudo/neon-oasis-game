// The daily schedule's tables (docs/db-changes/20270101_day_schedule.sql) on a blank PostgreSQL. Synthetic rows only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const sql = readFileSync(new URL('../../docs/db-changes/20270101_day_schedule.sql', import.meta.url), 'utf8');
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('the schedule tables install, lock out browsers, take one kind of line, and keep one cross per day', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create table public.profiles (user_id uuid primary key); insert into public.profiles values ('${U(1)}'), ('${U(2)}');`);
  await db.exec(sql);
  const rls = (await db.query(`select relname, relrowsecurity r, (select count(*) from pg_policy p where p.polrelid = c.oid)::int p, has_table_privilege('authenticated', c.oid, 'select') a, has_table_privilege('anon', c.oid, 'select') n, has_table_privilege('service_role', c.oid, 'insert') s from pg_class c where relname like 'cos\\_day\\_%' and relkind = 'r' order by 1`)).rows;
  assert.deepEqual(rls, ['checks', 'people', 'tasks'].map(t => ({relname: 'cos_day_' + t, r: true, p: 0, a: false, n: false, s: true})));
  const add = (title, time, days, on) => db.query('insert into public.cos_day_tasks (tech_id, title, at_time, days, on_day, created_by) values ($1, $2, $3, $4, $5, $6) returning id', [U(2), title, time, days, on, U(1)]);
  const id = (await add('Check in returns', '08:00', [1, 2, 3, 4, 5], null)).rows[0].id;
  await add('Wire two stands', '', null, '2027-01-04');
  await assert.rejects(add('Both', '', [1], '2027-01-04')); await assert.rejects(add('Neither', '', null, null));
  await assert.rejects(add('Bad day', '', [8], null)); await assert.rejects(add('Bad time', '25:00', [1], null));
  await db.exec(`insert into public.cos_day_checks (task_id, day, by_id) values ('${id}', '2027-01-04', '${U(2)}')`);
  await assert.rejects(db.exec(`insert into public.cos_day_checks (task_id, day, by_id) values ('${id}', '2027-01-04', '${U(2)}')`));
  await db.exec('drop table public.cos_day_checks, public.cos_day_tasks, public.cos_day_people;');
});
