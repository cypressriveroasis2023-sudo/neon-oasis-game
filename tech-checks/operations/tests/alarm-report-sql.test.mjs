// The alarm report SQL record (docs/db-changes/20261223_alarm_report.sql) runs on a blank PostgreSQL with a stand-in
// saved-schedule table: browsers are locked out, armed hours read back, and Mike's copy goes once per window unless asked again.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql = readFileSync(new URL('../../docs/db-changes/20261223_alarm_report.sql', import.meta.url), 'utf8');
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('the alarm report record installs, locks out browsers and sends once per window', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private;
    create table app_private.sched_watchful (watchful_project_id text primary key, watchful_name text, time_zone text, armed_by_day jsonb, read_at timestamptz);
    insert into app_private.sched_watchful values ('p2', 'Zeta Yard', 'America/Chicago', '{"0":[]}', '2026-12-23T06:59:00Z'), ('p1', 'Alpha Yard', 'America/Chicago', '{"1":["18:00:00-23:59:59"]}', '2026-12-23T06:59:10Z');`);
  await db.exec(sql);
  await db.exec(sql);                                              // safe to run twice
  const one = async q => (await db.query(q)).rows[0];
  assert.deepEqual(await one(`select relrowsecurity r, (select count(*) from pg_policy p where p.polrelid = c.oid)::int n from pg_class c where relname = 'alarm_report_sends'`), {r: true, n: 0});
  const fns = ['cos_alarm_schedules_v1()', 'cos_alarm_send_claim_v1(uuid,timestamptz,timestamptz,text,text,uuid,text,boolean)', 'cos_alarm_send_finish_v1(uuid,text,text,text)', 'cos_alarm_sends_recent_v1()'];
  for (const f of fns) assert.deepEqual(await one(`select has_function_privilege('anon', 'public.${f}', 'execute') a, has_function_privilege('authenticated', 'public.${f}', 'execute') b, has_function_privilege('service_role', 'public.${f}', 'execute') c`), {a: false, b: false, c: true}, f);
  assert.deepEqual(await one(`select has_table_privilege('authenticated', 'app_private.alarm_report_sends', 'select') a, has_table_privilege('anon', 'app_private.alarm_report_sends', 'insert') b`), {a: false, b: false});

  const s = (await one(`select public.cos_alarm_schedules_v1() r`)).r;
  assert.deepEqual(s.sites, [{id: 'p1', name: 'Alpha Yard', armed: {1: ['18:00:00-23:59:59']}}, {id: 'p2', name: 'Zeta Yard', armed: {0: []}}]);
  assert.equal(new Date(s.read_at).toISOString(), '2026-12-23T06:59:10.000Z');

  const claim = async (id, end, again = false) => (await one(`select public.cos_alarm_send_claim_v1('${U(id)}', timestamptz '${end}' - interval '24 hours', '${end}', 'mike@camerasonsite.com', 'Alarm report', '${U(1)}', 'Synthetic Owner', ${again}) r`)).r;
  const finish = async (id, state) => (await one(`select public.cos_alarm_send_finish_v1('${U(id)}', '${state}', 'gmail-1', null) r`)).r;
  const END = '2026-12-23T13:00:00Z', NEXT = '2026-12-24T13:00:00Z';
  assert.deepEqual(await claim(10, END), {state: 'new'});
  assert.equal((await claim(11, END)).state, 'already', 'a send that started moments ago stops a second one');
  assert.deepEqual(await finish(10, 'sent'), {ok: true});
  assert.deepEqual(await finish(10, 'failed'), {ok: false}, 'a finished send is not rewritten');
  const again = await claim(10, END);
  assert.equal(again.state, 'sent'); assert.ok(again.sent_at);
  const dup = await claim(12, END);
  assert.equal(dup.state, 'already'); assert.equal(dup.prior, 'sent'); assert.equal(dup.by, 'Synthetic Owner');
  assert.deepEqual(await claim(12, END, true), {state: 'new'}, 'he asked to send again');
  assert.deepEqual(await finish(12, 'failed'), {ok: true});
  assert.deepEqual(await claim(20, NEXT), {state: 'new'}, 'another day is its own send');
  assert.deepEqual(await finish(20, 'unknown'), {ok: true});
  assert.equal((await claim(21, NEXT)).prior, 'unknown', 'a send that may have gone stops a second one');
  assert.deepEqual(await finish(20, 'bogus'), {ok: false});
  // A failed send does not block the next try, and a stale "sending" (no answer for three minutes) does not either.
  assert.deepEqual(await claim(30, '2026-12-25T13:00:00Z'), {state: 'new'});
  assert.deepEqual(await finish(30, 'failed'), {ok: true});
  assert.deepEqual(await claim(31, '2026-12-25T13:00:00Z'), {state: 'new'});
  await db.exec(`update app_private.alarm_report_sends set created_at = now() - interval '10 minutes' where id = '${U(31)}'`);
  assert.deepEqual(await claim(32, '2026-12-25T13:00:00Z'), {state: 'new'});

  const recent = (await one(`select public.cos_alarm_sends_recent_v1() r`)).r;
  assert.equal(recent.length, 6);
  assert.deepEqual(Object.keys(recent[0]).sort(), ['at', 'by', 'state', 'to', 'window_begin', 'window_end']);
  assert.ok(!JSON.stringify(recent).includes('gmail-1'), 'the Gmail id stays in the table');
});
