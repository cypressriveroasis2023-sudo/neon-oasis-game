// Run the queue SQL in an isolated Postgres. No credentials, networks or live cameras.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const migration = new URL('../../docs/db-changes/20261215_firmware_queue.sql', import.meta.url);
const owner = '00000000-0000-4000-8000-000000000001';
const it = '00000000-0000-4000-8000-000000000002';
const tech = '00000000-0000-4000-8000-000000000003';
const unit = 'HELIOS 901', other = 'HELIOS 902';
const cam = id => ({
  id, serial: 'TEST' + String(id).padStart(16, '0'), model: 'ALI-PB50-LUAIS-D',
  version: 'GIPC-B6213.6.9.C00702.NB.260917', latest: 'GIPC-B6213.6.9.C00706.NB.261102',
});

async function fixture(db) {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema app_private;
    create table public.profiles(user_id uuid primary key, active boolean, role text, archived_at timestamptz);
    insert into public.profiles values
      ('${owner}',true,'owner',null), ('${it}',true,'it',null), ('${tech}',true,'service',null);
    create table public.camera_devices(
      id bigint primary key, unit_key text, device_name text, device_serial text, device_model text,
      device_type text default 'IPC', activation_state text default 'active', do_not_use boolean default false,
      source_metadata jsonb, monitoring_enabled boolean default true, connection_revision bigint default 1
    );
    create table app_private.test_log(id bigserial, entry jsonb);
    create function public.cos_cam_setting_log_v1(p jsonb) returns bigint language sql as $$
      insert into app_private.test_log(entry) values (p) returning id
    $$;
  `);
  for (const id of [1, 2, 3, 4]) {
    const {serial, model} = cam(id);
    const meta = {identityStatus:'verified', matchedBy:'device_serial', resourceSerial:serial, deviceModel:model};
    await db.query(`insert into public.camera_devices(id,unit_key,device_name,device_serial,device_model,source_metadata)
      values ($1,$2,$3,$4,$5,$6)`, [id, id === 4 ? other : unit, 'Cam ' + id, serial, model, meta]);
  }
  await db.exec(readFileSync(migration, 'utf8'));
}

test('durable firmware queue', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await fixture(db);
  t.beforeEach(() => db.exec('truncate app_private.firmware_jobs, app_private.test_log'));
  const query = async (sql, args) => (await db.query(sql, args)).rows;
  async function rpc(sql, args = []) {
    await db.exec('set role service_role');
    try {
      return (await query('select public.' + sql + ' as result', args))[0].result;
    } finally {
      await db.exec('reset role');
    }
  }
  const enqueue = (cams, key = unit, user = owner) =>
    rpc('cos_fw_enqueue_v1($1,$2,$3,$4)', [key, JSON.stringify(cams), user, 'test@example.com']);
  const claim = () => rpc('cos_fw_claim_v1()');
  const progress = (job, state, observed = null, percent = null) =>
    rpc('cos_fw_progress_v1($1,$2,$3,$4,$5,$6)', [job.id, job.lease, state, state, observed, percent]);
  const jobs = () => query('select * from app_private.firmware_jobs order by camera_id');
  const expire = job => query(`update app_private.firmware_jobs set
    lease_until = now() - interval '1 minute', due_at = now() - interval '1 minute' where id = $1`, [job.id]);

  await t.test('private rows and all service functions reject direct browser access', async () => {
    const grants = await query(`select proname,
      has_function_privilege('anon', oid, 'execute') as anon,
      has_function_privilege('authenticated', oid, 'execute') as signed_in,
      has_function_privilege('service_role', oid, 'execute') as worker
      from pg_proc where pronamespace='public'::regnamespace and proname like 'cos_fw_%'`);
    assert.ok(grants.length >= 4);
    for (const fn of grants) assert.deepEqual([fn.anon,fn.signed_in,fn.worker], [false,false,true], fn.proname);
    for (const role of ['anon', 'authenticated']) {
      const [row] = await query(`select has_table_privilege($1,'app_private.firmware_jobs',
        'select,insert,update,delete,truncate') as exposed`, [role]);
      assert.equal(row.exposed, false, role);
    }
  });

  await t.test('invalid membership, swapped identity or duplicate camera rejects the entire batch', async () => {
    await assert.rejects(enqueue([cam(1)], unit, tech));
    for (const invalid of [cam(1), cam(4), {...cam(2), serial:cam(3).serial}, {...cam(2), model:'ALI-OTHER'}]) {
      await assert.rejects(enqueue([cam(1), invalid]));
      assert.deepEqual(await jobs(), []);
    }
  });

  await t.test('one camera per unit at a time across workers and operators', async () => {
    const accepted = await enqueue([cam(1), cam(2)]);
    assert.equal(accepted.length, 2);
    assert.equal(accepted[0].batch, accepted[1].batch);
    await assert.rejects(enqueue([cam(1)]));
    await assert.rejects(enqueue([cam(3)], unit, it));
    await enqueue([cam(4)], other, it);
    const active = await claim();
    assert.deepEqual(active.map(j => j.camera_id).sort(), [1, 4]);
    assert.deepEqual(await claim(), []);
    const first = active.find(j => j.camera_id === 1);
    assert.equal(await progress(first, 'starting', first.version), true);
    assert.equal(await progress(first, 'downloading', first.version, 42), true);
    assert.equal((await jobs())[0].percent, 42);
    await expire(first);
    const [next] = await claim();
    assert.equal(next.id, first.id);
    assert.equal(await progress(next, 'done', first.latest), true);
    assert.deepEqual((await claim()).map(j => j.camera_id), [2]);
    const [done] = await jobs();
    assert.equal(done.observed, done.latest);
    assert.ok(done.finished_at);
    const visible = await rpc('cos_fw_list_v1()');
    assert.deepEqual(visible.map(j => j.camera_id).sort(), [1, 2, 4]);
    assert.equal(visible.find(j => j.id === first.id).state, 'done');
    const log = (await query('select entry from app_private.test_log order by id')).map(r => r.entry);
    assert.deepEqual(log.map(event => event.sent.job), [first.id, first.id]);
    assert.equal(log[0].after, null);
    assert.deepEqual(log[1].after, {version:first.latest, result:'done'});
  });

  await t.test('expired leases cannot start or finish a job, and recovery never repeats a start', async () => {
    await enqueue([cam(1)]);
    const [original] = await claim();
    await expire(original);
    const [retry] = await claim();
    assert.notEqual(retry.lease, original.lease);
    assert.equal(await progress(original, 'starting', original.version), false);
    assert.equal(await progress(retry, 'starting', retry.version), true);
    await expire(retry);
    const [resumed] = await claim();
    assert.ok(resumed.started_at);
    assert.equal(await progress(retry, 'done', retry.latest), false);
    assert.equal(await progress(resumed, 'starting', resumed.version), false);
    assert.equal(await progress(resumed, 'done', resumed.latest), true);
    assert.equal(await progress(resumed, 'failed'), false);
  });

  await t.test('a missing or unexpected version never counts as a verified update', async () => {
    await enqueue([cam(1),cam(2)]);
    const [job] = await claim();
    assert.equal(await progress(job, 'done', job.latest), false);
    assert.equal(await progress(job, 'starting', null), false);
    assert.equal(await progress(job, 'starting', job.latest), false);
    assert.equal(await progress(job, 'starting', job.version), true);
    for (const version of [null, job.version, 'GIPC-B6213.6.9.C00707.NB.261102']) {
      assert.equal(await progress(job, 'done', version), false);
      assert.deepEqual(await claim(), []);
    }
    assert.equal(await progress(job, 'held'), true);
    assert.deepEqual((await jobs()).map(j => j.state), ['held', 'held']);
    assert.deepEqual(await claim(), []);
  });

  await t.test('a stale approval, identity change or revoked operator cannot start a queued update', async () => {
    await enqueue([cam(1), cam(2)], unit, it);
    const [job] = await claim();
    for (const change of [
      "update public.profiles set active=false where role='it'",
      "update public.camera_devices set do_not_use=true where id=1",
      "update public.camera_devices set activation_state='deactivated' where id=1",
      "update public.camera_devices set device_type='NVR' where id=1",
      "update public.camera_devices set source_metadata=source_metadata-'resourceSerial' where id=1",
      "update public.camera_devices set device_model='ALI-PB50-LUAIS' where id=1",
      "update public.camera_devices set device_serial=(select device_serial from public.camera_devices where id=1) where id=4",
      "update app_private.firmware_jobs set created_at=now()-interval '3 hours'",
      "update app_private.firmware_jobs set lease_until=now()+interval '5 seconds'",
    ]) {
      await db.exec('begin');
      try {
        await db.exec(change);
        assert.equal(await progress(job, 'starting', job.version), false, change);
      } finally {
        await db.exec('rollback');
      }
    }
    assert.deepEqual(await query('select * from app_private.test_log'), []);
    assert.equal(await progress(job, 'held'), true);
    assert.deepEqual((await jobs()).map(j => j.state), ['held', 'held']);
  });

  for (const state of ['timeout', 'failed']) {
    await t.test(state + ' pauses every remaining camera in the batch', async () => {
      await enqueue([cam(2), cam(1), cam(3)]);
      const [job] = await claim();
      assert.equal(job.camera_id, 2);
      assert.equal(await progress(job, 'starting', job.version), true);
      assert.equal(await progress(job, state), true);
      const rows = await jobs();
      assert.deepEqual(rows.map(j => j.state), ['held', state, 'held']);
      assert.ok(rows.every(j => j.finished_at));
      assert.deepEqual(rows.filter(j => j.started_at).map(j => j.id), [job.id]);
      assert.deepEqual(await claim(), []);
    });
  }
});
