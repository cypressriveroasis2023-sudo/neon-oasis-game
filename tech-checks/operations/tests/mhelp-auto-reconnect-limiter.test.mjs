import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sqlPath = new URL('../../docs/db-changes/20261203_mhelp_auto_reconnect_limits_NOT_APPLIED.sql', import.meta.url);
const sql = readFileSync(sqlPath, 'utf8');
const doc = readFileSync(new URL('../../docs/db-changes/20261203_mhelp_auto_reconnect.md', import.meta.url), 'utf8');
const loader = readFileSync(new URL('../../supabase/functions/cos-mhelp-auto-reconnect/loader.ts', import.meta.url), 'utf8');
const serve = readFileSync(new URL('../../supabase/functions/cos-mhelp-auto-reconnect/serve.ts', import.meta.url), 'utf8');
const handler = readFileSync(new URL('../../supabase/functions/cos-mhelp-auto-reconnect/index.ts', import.meta.url), 'utf8');

function value(row){
  const gate = row.v;
  return typeof gate === 'string' ? JSON.parse(gate) : gate;
}

async function database(){
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role;');
  await db.exec(sql);
  return db;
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

function perDay(opened){
  const days = [0, 0, 0];
  for(const tick of opened) days[Math.floor(tick / 96)] += 1;
  return days;
}

test('the replacement is a NOT APPLIED record, outside the pinned migrations folder', () => {
  assert.match(sqlPath.pathname, /docs\/db-changes\/20261203_mhelp_auto_reconnect_limits_NOT_APPLIED\.sql$/);
  assert.doesNotMatch(sqlPath.pathname, /supabase\/migrations/);
  assert.match(sql, /^-- NOT APPLIED\./);
  assert.match(sql, /61226382140893c003810df5fd9fe30b/);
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
