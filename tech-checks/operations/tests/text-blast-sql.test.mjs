// The Text customers SQL record (docs/db-changes/20261223_text_blast.sql) runs on a blank PostgreSQL: browsers are locked
// out, a person off the list is never claimed, nobody is texted twice in a send or within ten minutes, the day has a
// ceiling, and the off-the-list list can be added to and taken from.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql = readFileSync(new URL('../../docs/db-changes/20261223_text_blast.sql', import.meta.url), 'utf8');
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, H = c => c.repeat(64);

test('the text record installs, locks out browsers and guards every text', async () => {
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role; create schema app_private;');
  await db.exec(sql);
  await db.exec(sql);   // running it twice changes nothing
  const one = async (q, p = []) => (await db.query(q, p)).rows[0];
  const claim = async (req, hash, template = 'tech_on_way') => (await one('select public.cos_text_claim_v1($1,$2,$3,$4,$5,$6,$7,$8) as r', [U(req), hash, '0101', U(1), 'Sample Landing', template, U(7), ' Synthetic Owner '])).r;

  for (const t of ['text_optouts', 'text_sends']) {
    const r = await one(`select c.relrowsecurity as rls, (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
      has_table_privilege('anon', c.oid, 'select') as anon, has_table_privilege('authenticated', c.oid, 'select') as auth from pg_class c where c.oid = 'app_private.${t}'::regclass`);
    assert.deepEqual(r, {rls: true, policies: 0, anon: false, auth: false}, t);
  }
  for (const f of ['cos_text_claim_v1(uuid,text,text,uuid,text,text,uuid,text)', 'cos_text_finish_v1(uuid,text,text,text)', 'cos_text_optouts_v1()', 'cos_text_optout_set_v1(text,text,text,text,boolean,uuid,text)', 'cos_text_recent_v1()']) {
    const r = await one(`select has_function_privilege('anon', 'public.${f}', 'execute') as anon, has_function_privilege('authenticated', 'public.${f}', 'execute') as auth, has_function_privilege('service_role', 'public.${f}', 'execute') as svc`);
    assert.deepEqual(r, {anon: false, auth: false, svc: true}, f);
  }

  assert.equal(await claim(1, H('a')), 'new');
  assert.equal(await claim(1, H('a')), 'already', 'the same send never texts a number twice');
  assert.equal(await claim(2, H('a')), 'recent', 'nor does another send within ten minutes');
  assert.equal(await claim(1, 'short'), 'bad');
  assert.equal((await one('select public.cos_text_finish_v1($1,$2,$3,$4) as r', [U(1), H('a'), 'sent', null])).r, true);
  assert.equal((await one('select public.cos_text_finish_v1($1,$2,$3,$4) as r', [U(1), H('a'), 'failed', 'late'])).r, false, 'a finished text is not rewritten');
  assert.equal((await one('select public.cos_text_finish_v1($1,$2,$3,$4) as r', [U(1), H('a'), 'delivered', null])).r, false);
  // A failed text does not block a retry; a sent one does until ten minutes pass.
  assert.equal(await claim(3, H('b')), 'new');
  await db.query('select public.cos_text_finish_v1($1,$2,$3,$4)', [U(3), H('b'), 'failed', 'Dialpad answered 500']);
  assert.equal(await claim(4, H('b')), 'new');
  await db.exec(`update app_private.text_sends set created_at = now() - interval '11 minutes' where phone_hash = '${H('a')}'`);
  assert.equal(await claim(5, H('a')), 'new');

  // Off the list: never claimed, whatever the send.
  assert.deepEqual((await one('select public.cos_text_optout_set_v1($1,$2,$3,$4,$5,$6,$7) as r', [H('c'), '0103', ' Cy Sample · Test Yard ', 'Asked to be taken off', true, U(7), 'Synthetic Owner'])).r, {ok: true, hash: H('c'), off: true});
  await db.query('select public.cos_text_optout_set_v1($1,$2,$3,$4,$5,$6,$7)', [H('c'), '0103', 'again', null, true, U(7), 'Synthetic Owner']);
  assert.equal(await claim(6, H('c')), 'off');
  const list = (await one('select public.cos_text_optouts_v1() as r')).r;
  assert.deepEqual(list.map(o => [o.hash, o.last4, o.label, o.by]), [[H('c'), '0103', 'Cy Sample · Test Yard', 'Synthetic Owner']]);
  assert.equal((await one('select public.cos_text_optout_set_v1($1,$2,$3,$4,$5,$6,$7) as r', ['nope', '0103', null, null, true, U(7), 'x'])).r.ok, false);
  await db.query('select public.cos_text_optout_set_v1($1,$2,$3,$4,$5,$6,$7)', [H('c'), '0103', null, null, false, U(7), 'Synthetic Owner']);
  assert.equal(await claim(6, H('c')), 'new', 'put back on the list, they can be texted again');

  const recent = (await one('select public.cos_text_recent_v1() as r')).r;
  assert.equal(recent.cap, 300);
  assert.equal(recent.today, 4, 'the failed text is not counted against the day');
  assert.deepEqual(recent.sends.find(s => s.id === U(1)), {id: U(1), at: recent.sends.find(s => s.id === U(1)).at, by: 'Synthetic Owner', template: 'tech_on_way', sent: 1, failed: 0, unknown: 0, sites: 1});

  // The day's ceiling: at 300 texts nothing more is claimed.
  await db.exec(`insert into app_private.text_sends (request_id, phone_hash, last4, template, state, actor, actor_name)
    select gen_random_uuid(), lpad(to_hex(g), 64, '0'), '0000', 'custom', 'sent', '${U(7)}', 'Synthetic Owner' from generate_series(1, 296) g`);
  assert.equal(await claim(8, H('e')), 'cap');
  // No phone number and no message text is anywhere in what COS keeps.
  const cols = (await db.query(`select column_name from information_schema.columns where table_schema = 'app_private' and table_name in ('text_sends', 'text_optouts')`)).rows.map(r => r.column_name);
  for (const c of cols) assert.ok(!/^(phone|number|text|body|message)$/.test(c), c);
});

test('the test number record keeps one number, shaped as a US number, away from browsers', async () => {
  const record = readFileSync(new URL('../../docs/db-changes/20261223_text_test_number.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(record.replace(/'\^\\\+1\[2-9\]\[0-9\]\{9\}\$'/g, ''), /\+1\d{10}|\d{3}[-.) ]\s?\d{3}[-. ]\d{4}/);   // no real number in the repo
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role; create schema app_private;');
  await db.exec(record); await db.exec(record);
  const one = async (q, p = []) => (await db.query(q, p)).rows[0];
  assert.equal((await one('select public.cos_text_test_number_v1() as n')).n, null);
  assert.equal((await one("select public.cos_text_test_number_set_v1('8325550199', 'x') as ok")).ok, false);
  assert.equal((await one("select public.cos_text_test_number_set_v1('+18325550199', ' Synthetic Owner ') as ok")).ok, true);
  assert.equal((await one("select public.cos_text_test_number_set_v1('+17135550142', 'Synthetic Owner') as ok")).ok, true);
  assert.deepEqual(await one('select count(*)::int as n, min(number) as number, min(set_by) as by from app_private.text_test_number'), {n: 1, number: '+17135550142', by: 'Synthetic Owner'});
  assert.equal((await one('select public.cos_text_test_number_v1() as n')).n, '+17135550142');
  for (const f of ['cos_text_test_number_v1()', 'cos_text_test_number_set_v1(text,text)'])
    assert.deepEqual(await one(`select has_function_privilege('anon', 'public.${f}', 'execute') as anon, has_function_privilege('authenticated', 'public.${f}', 'execute') as auth, has_function_privilege('service_role', 'public.${f}', 'execute') as svc`), {anon: false, auth: false, svc: true}, f);
  assert.deepEqual(await one(`select c.relrowsecurity as rls, has_table_privilege('anon', c.oid, 'select') as anon from pg_class c where c.oid = 'app_private.text_test_number'::regclass`), {rls: true, anon: false});
  assert.equal((await one('select public.cos_text_test_number_set_v1(null, null) as ok')).ok, true);
  assert.equal((await one('select public.cos_text_test_number_v1() as n')).n, null);
});

test('the Stages call list record: browsers locked out, loaded all or nothing, read back by site', async () => {
  const record = readFileSync(new URL('../../docs/db-changes/20261223_text_stages_contacts.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(record, /\+1[2-9]\d{9}/, 'no phone number is written in the record');
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role; create schema app_private;');
  await db.exec(record);
  await db.exec(record);   // running it twice changes nothing
  const one = async (q, p = []) => (await db.query(q, p)).rows[0];
  const r = await one(`select c.relrowsecurity as rls, (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
    has_table_privilege('anon', c.oid, 'select') as anon, has_table_privilege('authenticated', c.oid, 'select') as auth from pg_class c where c.oid = 'app_private.text_stages_contacts'::regclass`);
  assert.deepEqual(r, {rls: true, policies: 0, anon: false, auth: false});
  for (const f of ['cos_text_stages_people_v1(text)', 'cos_text_stages_summary_v1()', 'cos_text_stages_load_v1(jsonb,text)']) {
    const g = await one(`select has_function_privilege('anon', 'public.${f}', 'execute') as anon, has_function_privilege('authenticated', 'public.${f}', 'execute') as auth, has_function_privilege('service_role', 'public.${f}', 'execute') as svc`);
    assert.deepEqual(g, {anon: false, auth: false, svc: true}, f);
  }
  const load = async rows => (await one('select public.cos_text_stages_load_v1($1::jsonb, $2) as r', [JSON.stringify(rows), ' Synthetic Owner '])).r;
  const row = (site, number, name = 'Cy  Sample') => ({site: U(site), account: 'EYE00001', account_name: 'Sample Landing (W)', name, number});
  assert.deepEqual((await one('select public.cos_text_stages_summary_v1() as r')).r, {people: 0, sites: 0, at: null});
  assert.deepEqual((await one('select public.cos_text_stages_people_v1($1) as r', [U(1)])).r, []);

  const first = await load([row(1, '+17135550101'), row(1, '+17135550102', 'Dee Sample'), row(2, '+17135550101'), row(1, '+17135550101', 'Listed twice')]);
  assert.deepEqual([first.ok, first.people, first.sites], [true, 3, 2], 'a number listed twice at a site is kept once');
  const {createHash} = await import('node:crypto');
  assert.equal(first.check, createHash('md5').update([`${U(1)}:+17135550101`, `${U(1)}:+17135550102`, `${U(2)}:+17135550101`].join(',')).digest('hex'), 'the check proves what arrived without reading it back');
  assert.deepEqual((await one('select public.cos_text_stages_people_v1($1) as r', [U(1).toUpperCase()])).r.map(p => [p.name, p.number, p.account]),
    [['Cy Sample', '+17135550101', 'Sample Landing (W)'], ['Dee Sample', '+17135550102', 'Sample Landing (W)']]);
  const sum = (await one('select public.cos_text_stages_summary_v1() as r')).r;
  assert.deepEqual([sum.people, sum.sites, typeof sum.at], [3, 2, 'string']);

  // One bad row and the list on file stays exactly as it was.
  for (const bad of [[row(1, '+17135550103'), {...row(1, '7135550104')}], [{...row(1, '+17135550103'), site: 'nope'}], [{...row(1, '+17135550103'), account: ''}], [], 'x', [5]]) {
    const res = await load(bad);
    assert.equal(res.ok, false, JSON.stringify(bad).slice(0, 60));
  }
  assert.equal((await one('select public.cos_text_stages_summary_v1() as r')).r.people, 3);
  // A new load replaces the whole list.
  const second = await load([row(3, '+18325550104')]);
  assert.deepEqual([second.ok, second.people, second.sites], [true, 1, 1]);
  assert.deepEqual((await one('select public.cos_text_stages_people_v1($1) as r', [U(1)])).r, []);
  assert.equal((await one('select loaded_by from app_private.text_stages_contacts')).loaded_by, 'Synthetic Owner');
});

test('a holiday text run can tell which earlier texts of the same send went and which failed, by hash only', async () => {
  const states = readFileSync(new URL('../../docs/db-changes/20261223_text_request_states.sql', import.meta.url), 'utf8');
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role; create schema app_private;');
  await db.exec(sql);
  await db.exec(states);
  await db.exec(states);   // running it twice changes nothing
  const one = async (q, p = []) => (await db.query(q, p)).rows[0];
  const r = await one(`select has_function_privilege('anon', 'public.cos_text_request_states_v1(uuid)', 'execute') as anon, has_function_privilege('authenticated', 'public.cos_text_request_states_v1(uuid)', 'execute') as auth,
    has_function_privilege('service_role', 'public.cos_text_request_states_v1(uuid)', 'execute') as svc`);
  assert.deepEqual(r, {anon: false, auth: false, svc: true});
  const claim = (req, hash) => one('select public.cos_text_claim_v1($1,$2,$3,$4,$5,$6,$7,$8) as r', [U(req), hash, '0101', U(1), 'Sample Landing', 'holiday', U(7), 'Holiday calendar']);
  await claim(1, H('a')); await claim(1, H('b')); await claim(1, H('c')); await claim(2, H('d'));
  await one('select public.cos_text_finish_v1($1,$2,$3,$4)', [U(1), H('a'), 'sent', null]);
  await one('select public.cos_text_finish_v1($1,$2,$3,$4)', [U(1), H('b'), 'failed', 'Dialpad answered 400']);
  assert.deepEqual((await one('select public.cos_text_request_states_v1($1) as j', [U(1)])).j, {[H('a')]: 'sent', [H('b')]: 'failed', [H('c')]: 'sending'});
  assert.deepEqual((await one('select public.cos_text_request_states_v1($1) as j', [U(9)])).j, {});
  assert.equal((await claim(1, H('b'))).r, 'already');   // a failed text of this send is not tried again by itself
});
