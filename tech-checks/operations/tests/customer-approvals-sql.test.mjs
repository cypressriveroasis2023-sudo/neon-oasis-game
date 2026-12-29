// Customer approvals (docs/db-changes/20261228_customer_approvals.sql) on a blank PostgreSQL: browsers are locked out, an
// approval needs a work order, a contact, a date in the last 30 days, how it was given and a supporting note, and one taken
// back is kept but no longer listed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql = readFileSync(new URL('../../docs/db-changes/20261228_customer_approvals.sql', import.meta.url), 'utf8');
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('the approval record installs, locks out browsers and checks every approval', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private; create schema auth;
    create function auth.role() returns text language sql as $$ select 'service_role'::text $$;`);
  await db.exec(sql);
  await db.exec(sql);
  const one = async (q, p = []) => (await db.query(q, p)).rows[0];
  const r = await one(`select c.relrowsecurity as rls, (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
    has_table_privilege('anon', c.oid, 'select') as anon, has_table_privilege('authenticated', c.oid, 'select') as auth from pg_class c where c.oid = 'app_private.customer_approvals'::regclass`);
  assert.deepEqual(r, {rls: true, policies: 0, anon: false, auth: false});
  for (const f of ['cos_customer_approval_save_v1(text,text,text,date,text,text,uuid,text,timestamptz)', 'cos_customer_approvals_v1(integer)', 'cos_customer_approval_withdraw_v1(bigint,uuid,text,text)']) {
    const g = await one(`select has_function_privilege('anon', 'public.${f}', 'execute') as anon, has_function_privilege('authenticated', 'public.${f}', 'execute') as auth, has_function_privilege('service_role', 'public.${f}', 'execute') as svc`);
    assert.deepEqual(g, {anon: false, auth: false, svc: true}, f);
  }
  const today = (await one(`select (now() at time zone 'America/Chicago')::date::text as d`)).d;
  const save = (wo, on, how = 'email', note = 'Customer replied: go ahead and send a tech.', contact = 'Sample Contact') =>
    db.query('select public.cos_customer_approval_save_v1($1,$2,$3,$4::date,$5,$6,$7,$8) as r', [wo, 'SPOTTER 900', contact, on, how, note, U(1), 'Synthetic Manager']);
  const a = (await save('23172', today)).rows[0].r;
  assert.equal(a.workOrder, '23172'); assert.equal(a.contact, 'Sample Contact'); assert.equal(a.how, 'email'); assert.equal(a.by, 'Synthetic Manager');
  await assert.rejects(save('WO-1', today), /check/i, 'a work order is its number');
  await assert.rejects(save('23172', '2099-01-01'), /last 30 days/);
  await assert.rejects(save('23172', today, 'fax'), /check/i);
  await assert.rejects(save('23172', today, 'call', 'ok'), /check/i, 'a supporting note is needed');
  await assert.rejects(save('23172', today, 'call', 'Called at 9:10, approved.', ' '), /check/i, 'a contact is needed');
  // Tied to the current outage: kept with the approval, and its date may not be before that outage began.
  const forOutage = (on, since) => db.query('select public.cos_customer_approval_save_v1($1,$2,$3,$4::date,$5,$6,$7,$8,$9::timestamptz) as r',
    ['23173', 'SPOTTER 900', 'Sample Contact', on, 'call', 'Called at 9:10, approved.', U(1), 'Synthetic Manager', since]);
  const yesterday = (await one(`select ((now() at time zone 'America/Chicago')::date - 1)::text as d`)).d;
  await assert.rejects(forOutage(yesterday, new Date().toISOString()), /before this outage/, 'a prior approval does not cover this outage');
  await assert.rejects(forOutage(today, new Date(Date.now() + 36e5).toISOString()), /future/);
  const b = (await forOutage(today, new Date(Date.now() - 36e5).toISOString())).rows[0].r;
  assert.ok(b.since, 'the outage is kept with the approval');
  await one('select public.cos_customer_approval_withdraw_v1($1,$2,$3,$4) as r', [b.id, U(1), 'Synthetic Manager', 'Test only']);
  assert.equal((await one('select jsonb_array_length(public.cos_customer_approvals_v1(30)) as n')).n, 1);
  assert.equal((await one('select public.cos_customer_approval_withdraw_v1($1,$2,$3,$4) as r', [a.id, U(1), 'Synthetic Manager', 'Recorded on the wrong order'])).r, true);
  assert.equal((await one('select public.cos_customer_approval_withdraw_v1($1,$2,$3,$4) as r', [a.id, U(1), 'Synthetic Manager', 'Again'])).r, false);
  assert.equal((await one('select jsonb_array_length(public.cos_customer_approvals_v1(30)) as n')).n, 0, 'a withdrawn approval is not listed');
  assert.equal((await one('select count(*)::int as n from app_private.customer_approvals')).n, 2, 'but it is kept');
});
