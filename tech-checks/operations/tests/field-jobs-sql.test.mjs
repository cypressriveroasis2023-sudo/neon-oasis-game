// The field jobs SQL record (docs/db-changes/20270101_field_jobs.sql) runs on a blank PostgreSQL with a stand-in
// profiles table, locks browsers out, and refuses a skipped step with no reason. Synthetic rows only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql = readFileSync(new URL('../../docs/db-changes/20270101_field_jobs.sql', import.meta.url), 'utf8');
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('the field job tables install, lock out browsers, and keep a skip honest', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.profiles (user_id uuid primary key, role text not null, active boolean not null default true, archived_at timestamptz, full_name text);
    insert into public.profiles (user_id, role) values ('${U(1)}', 'owner'), ('${U(3)}', 'service');`);
  await db.exec(sql);
  const one = async (q, p) => (await db.query(q, p)).rows[0];
  const rls = (await db.query(`select relname, relrowsecurity, (select count(*) from pg_policy p where p.polrelid = c.oid)::int policies from pg_class c where relname like 'cos\\_field\\_%' and relkind = 'r' order by 1`)).rows;
  assert.deepEqual(rls.map(r => [r.relname, r.relrowsecurity, r.policies]), [['cos_field_job_steps', true, 0], ['cos_field_job_sync', true, 0], ['cos_field_job_techs', true, 0], ['cos_field_jobs', true, 0]]);
  assert.deepEqual(await one(`select has_table_privilege('authenticated', 'public.cos_field_jobs', 'select') a, has_table_privilege('anon', 'public.cos_field_job_steps', 'select') b, has_table_privilege('service_role', 'public.cos_field_jobs', 'insert') c`), {a: false, b: false, c: true});
  // Nobody is switched on by the file.
  assert.equal((await one(`select count(*)::int n from public.cos_field_job_techs`)).n, 0);

  const plan = JSON.stringify([{key: 'before'}]);
  const add = ticket => one(`insert into public.cos_field_jobs (day, ticket, tech_id, tech_name, kind, site, position, of_stops, plan) values ('2027-01-04', $1, '${U(3)}', 'Synthetic Tech', 'pickup', 'Synthetic site', 1, 2, $2) returning id, status`, [ticket, plan]);
  const job = await add('90001');
  assert.equal(job.status, 'assigned');
  // One job per day, ticket and tech.
  await assert.rejects(add('90001'));
  // An approved job needs who and when.
  await assert.rejects(db.query(`update public.cos_field_jobs set status = 'approved' where id = '${job.id}'`));
  await db.query(`update public.cos_field_jobs set status = 'approved', decided_at = now(), decided_by = '${U(1)}' where id = '${job.id}'`);
  // A skip with no reason or no words is refused; with both it saves.
  await assert.rejects(db.query(`insert into public.cos_field_job_steps (job_id, key, state) values ('${job.id}', 'before', 'skipped')`));
  await assert.rejects(db.query(`insert into public.cos_field_job_steps (job_id, key, state, reason, note) values ('${job.id}', 'before', 'skipped', 'customer', 'no')`));
  await db.query(`insert into public.cos_field_job_steps (job_id, key, state, reason, note) values ('${job.id}', 'before', 'skipped', 'customer', 'Gate was locked')`);
  // Steps go with their job.
  await db.query(`delete from public.cos_field_jobs where id = '${job.id}'`);
  assert.equal((await one(`select count(*)::int n from public.cos_field_job_steps`)).n, 0);
});
