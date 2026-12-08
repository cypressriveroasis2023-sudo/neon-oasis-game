import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sqlPath = new URL('../../docs/db-changes/20261203_mhelp_auto_reconnect_limits_NOT_APPLIED.sql', import.meta.url);
const sql = readFileSync(sqlPath, 'utf8');
const rollback = readFileSync(new URL('../../docs/db-changes/20261203_mhelp_auto_reconnect_limits_rollback_NOT_APPLIED.sql', import.meta.url), 'utf8');
const doc = readFileSync(new URL('../../docs/db-changes/20261203_mhelp_auto_reconnect.md', import.meta.url), 'utf8');
const liveGate = '61226382140893c003810df5fd9fe30b';
const replacementGate = '97b3ea265937ab546da9b0474423c093';
const liveResult = 'ee20806e5b0b4bb5bd0b7cd34a0216e4';
const step1 = [...doc.matchAll(/```sql\n([\s\S]*?)```/g)].map(match => match[1]).find(block => block.includes('create function public.cos_mhelp_auto_reconnect_gate'));
const loader = readFileSync(new URL('../../supabase/functions/cos-mhelp-auto-reconnect/loader.ts', import.meta.url), 'utf8');
const serve = readFileSync(new URL('../../supabase/functions/cos-mhelp-auto-reconnect/serve.ts', import.meta.url), 'utf8');
const handler = readFileSync(new URL('../../supabase/functions/cos-mhelp-auto-reconnect/index.ts', import.meta.url), 'utf8');

function value(row){
  const gate = row.v;
  return typeof gate === 'string' ? JSON.parse(gate) : gate;
}

async function emptyDatabase(){
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role;');
  return db;
}

/** Live go-live step 1, then the replacement. The apply refuses a database that has no gate. */
async function database(){
  const db = await emptyDatabase();
  await installLive(db);
  await db.exec(sql);
  return db;
}

async function installLive(db){
  await db.exec('create schema if not exists cos_mhelp_placement_private;');
  await db.exec(step1);
}

async function fingerprint(db, name){
  const rows = (await db.query("select md5(p.prosrc) as md5 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1", [name])).rows;
  return rows.length === 1 ? rows[0].md5 : null;
}

async function age(db, minutes){
  await db.query("update cos_mhelp_placement_private.auto_reconnect_attempts set started_at = started_at - ($1::int * interval '1 minute')", [minutes]);
}

async function gate(db, revision){
  const row = (await db.query('select public.cos_mhelp_auto_reconnect_gate($1::bigint) v', [revision])).rows[0];
  return value(row);
}

async function empty(db){
  await db.exec('truncate cos_mhelp_placement_private.auto_reconnect_attempts restart identity');
}

/** One cron slot every 15 minutes. 96 slots is one day. */
async function slots(db, ticks, step, revisionFor, finish){
  await empty(db);
  const opened = [];
  for(let tick = 0; tick < ticks; tick++){
    if(tick > 0) await age(db, step);
    const decision = await gate(db, revisionFor(tick));
    if(decision.allowed === true){
      opened.push(tick);
      if(finish) await db.query('update cos_mhelp_placement_private.auto_reconnect_attempts set outcome = $1, finished_at = now() where id = $2', [finish, decision.attempt]);
    }
  }
  return opened;
}

function perDay(opened, days = 3){
  const counts = Array(days).fill(0);
  for(const tick of opened) counts[Math.floor(tick / 96)] += 1;
  return counts;
}

test('the manually applied limiter and its unapplied rollback are recorded outside pinned migrations', () => {
  assert.match(sqlPath.pathname, /docs\/db-changes\/20261203_mhelp_auto_reconnect_limits_NOT_APPLIED\.sql$/);
  assert.doesNotMatch(sqlPath.pathname, /supabase\/migrations/);
  const [status, historicalHold] = sql.split('\n', 2);
  assert.equal(status, `-- STATUS 4 Dec 2026: APPLIED (live since 3 Dec; gate md5 ${replacementGate}). Do not re-run.`);
  assert.match(historicalHold, /^-- NOT APPLIED\. Do not run this on Operations until the owner says so\.$/);
  const recordedRelease = doc.split('\n', 1)[0];
  assert.match(recordedRelease, /limiter replacement below is LIVE/);
  assert.ok(recordedRelease.includes(replacementGate));
  assert.match(recordedRelease, /SQL was applied by hand \(no `schema_migrations` row\)/);
  assert.equal(typeof step1, 'string');
  assert.match(sql, /61226382140893c003810df5fd9fe30b/);
  assert.match(sql, new RegExp(replacementGate));
  assert.match(sql, new RegExp(liveResult));
  assert.match(sql, /refusing to apply/);
  assert.match(sql, /refused_too_often/);
  assert.match(rollback, /^-- NOT APPLIED\. Do not run this until the owner says so\./);
  assert.match(rollback, /create or replace function public\.cos_mhelp_auto_reconnect_gate/);
  assert.doesNotMatch(rollback, /create function public\.cos_mhelp_auto_reconnect_gate/);
  assert.match(rollback, new RegExp(replacementGate));
  assert.match(rollback, new RegExp(liveGate));
  assert.match(rollback, /do \$check\$[\s\S]*nspname = 'public' and p\.proname = 'cos_mhelp_auto_reconnect_gate'/);
  assert.match(doc, /SQL first, then deploy; never the function alone/);
  assert.match(sql, /interval '10 minutes'/);
  assert.match(sql, /interval '1 hour'/);
  assert.match(sql, /interval '4 hours'/);
  assert.match(sql, /interval '6 hours'/);
  assert.match(sql, /interval '24 hours'/);
  assert.match(sql, /America\/Chicago/);
  assert.match(sql, /grant execute on function public\.cos_mhelp_auto_reconnect_still_current\(bigint\) to service_role/);
  assert.doesNotMatch(serve, /as never/);
  assert.match(serve, /await post\('cos_mhelp_auto_reconnect_still_current'/);
  assert.doesNotMatch(handler, /async\(\)=>\{\}/);
  assert.match(handler, /stillCurrent/);
  assert.doesNotMatch(loader, /pinned to a reviewed commit/);
  assert.match(loader, /c26fea512eafd60741430289f751df549421c3e4/);
  assert.match(loader, /NOT deployed/);
  assert.match(doc, /PR #672 is live/);
  assert.doesNotMatch(doc, /exactly what the Owner's Reconnect form does/);
  assert.match(doc, /NOT APPLIED/);
  assert.match(doc, /cad0d021d575b596645566cbee55f252cfbd84d42217063748f0b78cb3093200/);
});

test('apply loads onto the live step-1 functions and refuses a missing or unexpected gate', async() => {
  const fresh = await emptyDatabase();
  try{
    await assert.rejects(fresh.exec(sql), /refusing to apply/);
    await fresh.exec('rollback');
    assert.equal(await fingerprint(fresh, 'cos_mhelp_auto_reconnect_gate'), null);
    assert.equal(await fingerprint(fresh, 'cos_mhelp_auto_reconnect_still_current'), null);
  }finally{await fresh.close();}

  const db = await emptyDatabase();
  try{
    await installLive(db);
    assert.equal(await fingerprint(db, 'cos_mhelp_auto_reconnect_gate'), liveGate);
    assert.equal(await fingerprint(db, 'cos_mhelp_auto_reconnect_result'), liveResult);
    await db.exec("create or replace function public.cos_mhelp_auto_reconnect_gate(p_revision bigint) returns jsonb language sql as $$ select '{}'::jsonb $$");
    await assert.rejects(db.exec(sql), /not the #672 function or this replacement/);
    await db.exec('rollback');
    assert.notEqual(await fingerprint(db, 'cos_mhelp_auto_reconnect_gate'), liveGate);
    assert.notEqual(await fingerprint(db, 'cos_mhelp_auto_reconnect_gate'), replacementGate);
    assert.equal(await fingerprint(db, 'cos_mhelp_auto_reconnect_still_current'), null);
    assert.equal(await fingerprint(db, 'cos_mhelp_auto_reconnect_result'), liveResult);
  }finally{await db.close();}

  const result = await emptyDatabase();
  try{
    await installLive(result);
    await result.exec("create or replace function public.cos_mhelp_auto_reconnect_result(p_attempt bigint, p_outcome text) returns jsonb language sql as $$ select '{\"recorded\":false}'::jsonb $$");
    const gateBefore = await fingerprint(result, 'cos_mhelp_auto_reconnect_gate');
    const resultBefore = await fingerprint(result, 'cos_mhelp_auto_reconnect_result');
    await assert.rejects(result.exec(sql), /cos_mhelp_auto_reconnect_result md5/);
    await result.exec('rollback');
    assert.equal(await fingerprint(result, 'cos_mhelp_auto_reconnect_gate'), gateBefore);
    assert.equal(gateBefore, liveGate);
    assert.equal(await fingerprint(result, 'cos_mhelp_auto_reconnect_result'), resultBefore);
    assert.notEqual(resultBefore, liveResult);
    assert.equal(await fingerprint(result, 'cos_mhelp_auto_reconnect_still_current'), null);
  }finally{await result.close();}
});

test('each previously uncapped case allows 3 of 96 in 24h and 3 per day over 3 days', async() => {
  const db = await database();
  try{
    const cases = [
      {name: 'sign-in unavailable', finish: 'sign_in_unavailable', revision: () => 7},
      {name: 'reconnect failed', finish: 'reconnect_failed', revision: () => 7},
      {name: 'reconnect unconfirmed', finish: 'reconnect_unconfirmed', revision: () => 7},
      {name: 'stuck at started', finish: null, revision: () => 7},
      {name: 'new token revisions', finish: 'sign_in_refused', revision: tick => tick + 1},
    ];
    for(const item of cases){
      const oneDay = await slots(db, 96, 15, item.revision, item.finish);
      assert.equal(oneDay.length, 3, item.name + ' in 24h');
      const threeDays = await slots(db, 288, 15, item.revision, item.finish);
      assert.deepEqual(perDay(threeDays), [3, 3, 3], item.name + ' over 3 days');
      const dates = (await db.query("select (started_at at time zone 'America/Chicago')::date::text as day, count(*)::int as n from cos_mhelp_placement_private.auto_reconnect_attempts group by 1")).rows;
      for(const date of dates) assert.ok(date.n <= 3, item.name + ' Central day ' + date.day + ' has ' + date.n);
    }
  }finally{await db.close();}
});

test('backoff is 10 minutes, then 1 hour, then 4 hours, and a fourth in the same 24 hours stays closed', async() => {
  const db = await database();
  try{
    assert.equal((await gate(db, 7)).allowed, true);
    await age(db, 9);
    assert.equal((await gate(db, 7)).reason, 'attempted_recently');
    await age(db, 1);
    assert.equal((await gate(db, 7)).allowed, true);
    await age(db, 59);
    assert.equal((await gate(db, 7)).reason, 'attempted_recently');
    await age(db, 1);
    assert.equal((await gate(db, 7)).allowed, true);
    await age(db, 239);
    assert.equal((await gate(db, 7)).reason, 'attempted_recently');
    await age(db, 1);
    const blocked = await gate(db, 7);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.reason, 'rolling_limit');
    const opened = (await db.query('select count(*)::int as n from cos_mhelp_placement_private.auto_reconnect_attempts')).rows[0].n;
    assert.equal(opened, 3);
  }finally{await db.close();}
});

test('three refusals on one revision stop for good across 3 and 7 days; unavailable and failed still allow 3 a day', async() => {
  const db = await database();
  try{
    const refusedThree = await slots(db, 96 * 3, 15, () => 4, 'sign_in_refused');
    assert.equal(refusedThree.length, 3);
    assert.equal((await gate(db, 4)).reason, 'refused_too_often');
    const refusedWeek = await slots(db, 96 * 7, 15, () => 4, 'sign_in_refused');
    assert.equal(refusedWeek.length, 3);
    assert.equal((await gate(db, 4)).reason, 'refused_too_often');
    assert.deepEqual(perDay(await slots(db, 96 * 3, 15, () => 4, 'sign_in_unavailable')), [3, 3, 3]);
    assert.deepEqual(perDay(await slots(db, 96 * 3, 15, () => 4, 'reconnect_failed')), [3, 3, 3]);
  }finally{await db.close();}
});

test('a refused sign-in on the same token revision still waits 6 hours', async() => {
  const db = await database();
  try{
    const first = await gate(db, 4);
    assert.equal(first.allowed, true);
    await db.query("update cos_mhelp_placement_private.auto_reconnect_attempts set outcome = 'sign_in_refused' where id = $1", [first.attempt]);
    await age(db, 10);
    assert.equal((await gate(db, 4)).reason, 'refused_recently');
    await age(db, 349);
    assert.equal((await gate(db, 4)).reason, 'refused_recently');
    await age(db, 1);
    assert.equal((await gate(db, 4)).allowed, true);
  }finally{await db.close();}
});

test('three attempts fill the day for every revision, and the same revision can open again the next day', async() => {
  const db = await database();
  try{
    const opened = await slots(db, 96, 15, () => 9, 'sign_in_unavailable');
    assert.equal(opened.length, 3);
    assert.equal((await gate(db, 10)).reason, 'rolling_limit');
    await age(db, 24 * 60);
    assert.equal((await gate(db, 9)).allowed, true);
  }finally{await db.close();}
});

test('rollback restores the #672 gate only after the replacement, and a second run is the same', async() => {
  const db = await database();
  try{
    assert.equal(await fingerprint(db, 'cos_mhelp_auto_reconnect_gate'), replacementGate);
    await db.exec(rollback);
    assert.equal(await fingerprint(db, 'cos_mhelp_auto_reconnect_gate'), liveGate);
    assert.equal(await fingerprint(db, 'cos_mhelp_auto_reconnect_still_current'), null);
    assert.equal(await fingerprint(db, 'cos_mhelp_auto_reconnect_result'), liveResult);
    await db.exec(rollback);
    assert.equal(await fingerprint(db, 'cos_mhelp_auto_reconnect_gate'), liveGate);
    const grants = [];
    for(const name of ['anon', 'authenticated', 'public', 'service_role']){
      const row = (await db.query("select has_function_privilege($1, 'public.cos_mhelp_auto_reconnect_gate(bigint)', 'execute') as allowed", [name])).rows[0];
      grants.push({rolname: name, allowed: row.allowed});
    }
    assert.deepEqual(grants, [
      {rolname: 'anon', allowed: false},
      {rolname: 'authenticated', allowed: false},
      {rolname: 'public', allowed: false},
      {rolname: 'service_role', allowed: true},
    ]);
    await db.exec('set role anon');
    await assert.rejects(db.query('select public.cos_mhelp_auto_reconnect_gate(1)'), /permission denied/);
    await db.exec('reset role');
    await db.exec('set role service_role');
    assert.equal(value((await db.query('select public.cos_mhelp_auto_reconnect_gate(1) v')).rows[0]).allowed, true);
  }finally{await db.close();}
});

test('a rollback with the wrong gate md5 aborts and changes nothing', async() => {
  const db = await database();
  try{
    await db.exec("create or replace function public.cos_mhelp_auto_reconnect_gate(p_revision bigint) returns jsonb language sql as $$ select '{\"allowed\":false}'::jsonb $$");
    await db.query('insert into cos_mhelp_placement_private.auto_reconnect_attempts (token_revision) values (1)');
    const before = {
      gate: await fingerprint(db, 'cos_mhelp_auto_reconnect_gate'),
      current: await fingerprint(db, 'cos_mhelp_auto_reconnect_still_current'),
      result: await fingerprint(db, 'cos_mhelp_auto_reconnect_result'),
      rows: (await db.query('select count(*)::int as n from cos_mhelp_placement_private.auto_reconnect_attempts')).rows[0].n,
    };
    assert.notEqual(before.gate, liveGate);
    assert.notEqual(before.gate, replacementGate);
    assert.equal(before.result, liveResult);
    assert.equal(before.rows, 1);
    await assert.rejects(db.exec(rollback), /neither the replacement nor #672/);
    await db.exec('rollback');
    assert.equal(await fingerprint(db, 'cos_mhelp_auto_reconnect_gate'), before.gate);
    assert.equal(await fingerprint(db, 'cos_mhelp_auto_reconnect_still_current'), before.current);
    assert.equal(await fingerprint(db, 'cos_mhelp_auto_reconnect_result'), before.result);
    assert.equal((await db.query('select count(*)::int as n from cos_mhelp_placement_private.auto_reconnect_attempts')).rows[0].n, before.rows);
  }finally{await db.close();}
});

test('still current is true only for the newest started attempt under 3 minutes, and only service_role may call it', async() => {
  const db = await database();
  try{
    const opened = await gate(db, 3);
    const current = async id => (await db.query('select public.cos_mhelp_auto_reconnect_still_current($1::bigint) v', [id])).rows[0].v;
    assert.equal(await current(opened.attempt), true);
    await age(db, 3);
    assert.equal(await current(opened.attempt), false);
    await db.query("update cos_mhelp_placement_private.auto_reconnect_attempts set started_at = now() - interval '2 minutes 59 seconds' where id = $1", [opened.attempt]);
    assert.equal(await current(opened.attempt), true);
    await db.query("update cos_mhelp_placement_private.auto_reconnect_attempts set outcome = 'reconnect_failed' where id = $1", [opened.attempt]);
    assert.equal(await current(opened.attempt), false);
    await db.query("update cos_mhelp_placement_private.auto_reconnect_attempts set outcome = 'started' where id = $1", [opened.attempt]);
    const newer = (await db.query('insert into cos_mhelp_placement_private.auto_reconnect_attempts (token_revision) values (3) returning id')).rows[0].id;
    assert.equal(await current(opened.attempt), false);
    assert.equal(await current(newer), true);
    assert.equal(await current(null), false);
    const privileges = [];
    for(const name of ['anon', 'authenticated', 'public', 'service_role']){
      const row = (await db.query("select has_function_privilege($1, 'public.cos_mhelp_auto_reconnect_gate(bigint)', 'execute') as gate, has_function_privilege($1, 'public.cos_mhelp_auto_reconnect_still_current(bigint)', 'execute') as current", [name])).rows[0];
      privileges.push({rolname: name, gate: row.gate, current: row.current});
    }
    assert.deepEqual(privileges, [
      {rolname: 'anon', gate: false, current: false},
      {rolname: 'authenticated', gate: false, current: false},
      {rolname: 'public', gate: false, current: false},
      {rolname: 'service_role', gate: true, current: true},
    ]);
    await db.exec('set role anon');
    await assert.rejects(db.query('select public.cos_mhelp_auto_reconnect_still_current(1)'), /permission denied/);
    await db.exec('reset role');
    await db.exec('set role service_role');
    assert.equal((await db.query('select public.cos_mhelp_auto_reconnect_still_current($1::bigint) v', [newer])).rows[0].v, true);
  }finally{await db.close();}
});
