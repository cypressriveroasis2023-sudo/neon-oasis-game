// The work desk SQL record (docs/db-changes/20261223_work_desk.sql) runs on a blank PostgreSQL with a stand-in
// profiles table, and its PO function gives each approval the next number exactly once. Synthetic rows only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql = readFileSync(new URL('../../docs/db-changes/20261223_work_desk.sql', import.meta.url), 'utf8');
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('the work desk tables and PO function install, lock out browsers, and number approvals in order', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.profiles (user_id uuid primary key, role text not null, active boolean not null default true, archived_at timestamptz, full_name text);
    insert into public.profiles (user_id, role) values ('${U(1)}', 'owner'), ('${U(2)}', 'it'), ('${U(3)}', 'service');`);
  await db.exec(sql);
  const one = async q => (await db.query(q)).rows[0];
  // Row level security is on with no policy on every table, and the function is for the service role only.
  const rls = (await db.query(`select relname, relrowsecurity, (select count(*) from pg_policy p where p.polrelid = c.oid)::int policies from pg_class c where relname like 'cos\\_%' and relkind = 'r' order by 1`)).rows;
  assert.deepEqual(rls.map(r => [r.relname, r.relrowsecurity, r.policies]), [['cos_it_job_reports', true, 0], ['cos_it_jobs', true, 0], ['cos_po_counter', true, 0], ['cos_po_requests', true, 0]]);
  assert.deepEqual(await one(`select has_function_privilege('authenticated', 'public.cos_po_decide_v1(uuid,uuid,boolean,text)', 'execute') a, has_function_privilege('anon', 'public.cos_po_decide_v1(uuid,uuid,boolean,text)', 'execute') b, has_function_privilege('service_role', 'public.cos_po_decide_v1(uuid,uuid,boolean,text)', 'execute') c`), {a: false, b: false, c: true});
  assert.deepEqual(await one(`select has_table_privilege('authenticated', 'public.cos_po_requests', 'select') a, has_table_privilege('anon', 'public.cos_it_jobs', 'select') b`), {a: false, b: false});

  const ask = async vendor => (await one(`insert into public.cos_po_requests (asked_by, vendor, what, amount_limit) values ('${U(2)}', '${vendor}', '2x conduit', 150) returning id`)).id;
  const decide = async (id, by, approve, note = '') => (await one(`select public.cos_po_decide_v1('${id}', '${by}', ${approve}, '${note}') r`)).r;
  const a = await ask('Home Depot'), b = await ask('AutoZone'), c = await ask('Lowes');
  const first = (await one(`select next_number n from public.cos_po_counter`)).n;
  assert.deepEqual(await decide(a, U(2), true), {ok: false, error: 'not_owner'});
  assert.deepEqual(await decide(a, U(1), true), {ok: true, status: 'approved', po_number: first});
  assert.deepEqual(await decide(a, U(1), true), {ok: false, error: 'not_waiting'});
  assert.deepEqual(await decide(b, U(1), false, 'Use the shop stock'), {ok: true, status: 'declined'});
  assert.deepEqual(await decide(c, U(1), true), {ok: true, status: 'approved', po_number: first + 1});
  assert.deepEqual(await decide(U(99), U(1), true), {ok: false, error: 'not_found'});
  // A declined request used no number, and an approved one always has one.
  assert.equal((await one(`select next_number n from public.cos_po_counter`)).n, first + 2);
  await assert.rejects(db.query(`update public.cos_po_requests set po_number = null where id = '${a}'`));

  // One report per job per day, and the boxes stop at 1000 characters.
  const job = (await one(`insert into public.cos_it_jobs (tech_id, title, do_today, created_by) values ('${U(2)}', 'Synthetic job', 'Do it', '${U(1)}') returning id`)).id;
  await db.query(`insert into public.cos_it_job_reports (job_id, day, by_id, result, did) values ('${job}', '2026-12-23', '${U(2)}', 'not_done', $1)`, ['x'.repeat(1000)]);
  await assert.rejects(db.query(`insert into public.cos_it_job_reports (job_id, day, by_id, result, did) values ('${job}', '2026-12-23', '${U(2)}', 'done', 'again')`));
  await assert.rejects(db.query(`insert into public.cos_it_job_reports (job_id, day, by_id, result, did) values ('${job}', '2026-12-24', '${U(2)}', 'done', $1)`, ['x'.repeat(1001)]));
  await db.close();
});
