// Run the queue SQL in an isolated Postgres. No credentials, networks or live cameras.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const migration = new URL('../../docs/db-changes/20261215_firmware_queue.sql', import.meta.url);
const inventoryMigration = new URL('../../docs/db-changes/20261215202218_cos_firmware_inventory.sql', import.meta.url);
const owner = '00000000-0000-4000-8000-000000000001';
const offerMigration = new URL('20261215225343_cos_firmware_offer_review.sql', inventoryMigration);
const it = '00000000-0000-4000-8000-000000000002';
const tech = '00000000-0000-4000-8000-000000000003';
const unit = 'HELIOS 901', other = 'HELIOS 902';
const cam = id => ({
  id, serial: 'TEST' + String(id).padStart(16, '0'), model: 'ALI-PB50-LUAIS-D',
  version: 'GIPC-B6213.6.9.C00702.NB.260917', latest: 'GIPC-B6213.6.9.C00706.NB.261102',
});

async function fixture(db, beforeInventory) {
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
      source_metadata jsonb, monitoring_enabled boolean default true, connection_revision bigint default 1,
      device_version text, source_imported_at timestamptz, source_status text default 'online',
      source_last_seen_at timestamptz default now()
    );
    create table app_private.camera_setting_changes(
      id bigserial primary key, at timestamptz default now(), camera_device_id bigint, unit_key text,
      camera text, setting text, ok boolean, before jsonb, sent jsonb, after jsonb, answer text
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
  if (beforeInventory) await beforeInventory();
  await db.exec(readFileSync(inventoryMigration, 'utf8'));
  await db.exec(readFileSync(offerMigration, 'utf8'));
}

test('durable firmware queue', async t => {
  const db = new PGlite();
  t.after(() => db.close());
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
  const inventory = () => query('select * from app_private.firmware_inventory order by camera_id');
  const versions = async () => (await query('select device_version from public.camera_devices order by id')).map(d => d.device_version);
  const batch = async () => (await rpc('cos_fw_inventory_batch_v1()')).map(d => d.id).sort();
  const observe = (c, at, key = unit) => rpc('cos_fw_observe_v1($1,$2,$3,$4,$5,$6)',
    [c.id, key, c.model, c.serial, c.version, at]);
  const receipt = (id, key) => query(`insert into app_private.camera_setting_changes
    (camera_device_id,unit_key,setting,ok,sent,after)
    values ($1,$2,'Firmware update',true,jsonb_build_object('target',$3::text),
      jsonb_build_object('version',$3::text,'result','done'))`, [id, key, cam(id).latest]);
  const rejectedVersion = 'GIPC-B6213.6.8.C00701.NB.260801';
  const rejectFile = async (id = 3, version = rejectedVersion) => {
    const [failure] = await query(`insert into app_private.camera_setting_changes
      (camera_device_id,unit_key,camera,setting,ok,before,sent,after,answer)
      select id,unit_key,device_name,'Firmware update',false,jsonb_build_object('version',$2::text),
        jsonb_build_object('target',$3::text),jsonb_build_object('version',$2::text,'result','failed'),
        'The update file failed the camera''s check.'
      from public.camera_devices where id=$1 returning id`, [id, version, cam(id).latest]);
    return failure.id;
  };
  const offer = (c, key = unit) => rpc('cos_fw_offer_v1($1,$2,$3,$4,$5,$6)',
    [c.id, key, c.model, c.serial, c.version, c.latest]);
  const expire = job => query(`update app_private.firmware_jobs set
    lease_until = now() - interval '1 minute', due_at = now() - interval '1 minute' where id = $1`, [job.id]);
  const verifyAgain = async job => {
    assert.equal(await progress(job, 'done', job.latest), false);
    assert.equal(await progress(job, 'verifying', job.latest), true);
    assert.equal(await progress(job, 'done', job.latest), false);
    await expire(job);
    const [fresh] = await claim();
    assert.equal(fresh.id, job.id);
    assert.notEqual(fresh.lease, job.lease);
    assert.equal(fresh.state, 'verifying');
    assert.equal(fresh.observed, job.latest);
    return fresh;
  };

  // Existing queue history before inventory was introduced. Camera 2 has
  // a replacement serial, 3 a newer failed attempt, and 4 a different build.
  const newer = 'GIPC-B6213.6.9.C00709.NB.261204';
  await fixture(db, async () => {
    await query(`insert into app_private.firmware_jobs
      (batch,position,unit,camera_id,camera,model,serial,version,latest,observed,
       by_user,by_email,state,created_at,started_at,finished_at)
      select gen_random_uuid(),1,d.unit_key,d.id,d.device_name,d.device_model,
        case when d.id=2 then 'PREVIOUS-SERIAL' else d.device_serial end,
        $1,$2,$2,$3,'test@example.com','done',now()-interval '2 days',now()-interval '2 days',now()-interval '1 day'
      from public.camera_devices d`, [cam(1).version, cam(1).latest, owner]);
    await db.exec(`insert into app_private.firmware_jobs
      (batch,position,unit,camera_id,camera,model,serial,version,latest,by_user,by_email,state,started_at,finished_at)
      select gen_random_uuid(),1,unit,camera_id,camera,model,serial,version,latest,by_user,by_email,'failed',now(),now()
      from app_private.firmware_jobs where camera_id=3`);
    await query('update public.camera_devices set device_version=$1 where id=4', [newer]);
    await receipt(2, unit);
  });
  await t.test('backfill trusts only the latest successful job for the same physical camera', async () => {
    const stored = await inventory();
    assert.deepEqual(stored.map(i => i.camera_id), [1]);
    assert.equal(stored[0].job_id, (await jobs())[0].id);
    assert.deepEqual(await versions(), [cam(1).latest, null, null, newer]);
  });
  t.beforeEach(() => db.exec(`
    truncate app_private.firmware_jobs, app_private.test_log,
      app_private.firmware_inventory, app_private.camera_setting_changes;
    update public.camera_devices set device_version=null, source_status='online', source_last_seen_at=now(),
      device_serial=source_metadata->>'resourceSerial', device_model=source_metadata->>'deviceModel';
  `));

  await t.test('private rows and all service functions reject direct browser access', async () => {
    const grants = await query(`select proname,
      has_function_privilege('anon', oid, 'execute') as anon,
      has_function_privilege('authenticated', oid, 'execute') as signed_in,
      has_function_privilege('service_role', oid, 'execute') as worker
      from pg_proc where pronamespace='public'::regnamespace and proname like 'cos_fw_%'`);
    assert.ok(grants.length >= 7);
    assert.ok(grants.some(fn => fn.proname === 'cos_fw_offer_v1'));
    for (const fn of grants) assert.deepEqual([fn.anon,fn.signed_in,fn.worker], [false,false,true], fn.proname);
    for (const role of ['anon', 'authenticated']) {
      const exposed = await query(`select relname from pg_class where relnamespace='app_private'::regnamespace
        and relname in ('firmware_jobs','firmware_inventory','fw_missing_v1')
        and has_table_privilege($1,oid,'select,insert,update,delete,truncate')`, [role]);
      assert.deepEqual(exposed, [], role);
      assert.deepEqual(await query(`select proname from pg_proc where pronamespace='app_private'::regnamespace
        and proname like 'fw_%' and has_function_privilege($1,oid,'execute')`, [role]), [], role);
    }
  });

  await t.test('invalid membership, swapped identity or duplicate camera rejects the entire batch', async () => {
    await assert.rejects(enqueue([cam(1)], unit, tech));
    for (const invalid of [cam(1), cam(4), {...cam(2), serial:cam(3).serial}, {...cam(2), model:'ALI-OTHER'}]) {
      await assert.rejects(enqueue([cam(1), invalid]));
      assert.deepEqual(await jobs(), []);
    }
  });

  await t.test('a rejected file holds its camera and source build, and requires review on a different path', async () => {
    assert.equal((await offer(cam(1))).decision, 'clear');
    const reviewKey = await rejectFile();
    assert.ok(Number.isSafeInteger(reviewKey) && reviewKey > 0);
    assert.equal((await offer(cam(3))).decision, 'hold');
    assert.equal((await offer({...cam(2), version:rejectedVersion})).decision, 'hold');
    const decision = await offer(cam(1));
    assert.equal(decision.decision, 'review');
    assert.equal(decision.reviewKey, reviewKey);
    assert.equal((await offer({...cam(1), latest:newer})).decision, 'clear');
    await assert.rejects(enqueue([cam(1)]));
    await assert.rejects(enqueue([{...cam(1), reviewKey:reviewKey+1}]));
    await assert.rejects(enqueue([{...cam(3), reviewKey}]));
    await assert.rejects(enqueue([{...cam(2), version:rejectedVersion, reviewKey}]));
    await assert.rejects(enqueue([{...cam(1), reviewKey}, {...cam(2), latest:newer}]));
    assert.deepEqual(await jobs(), []);
  });

  await t.test('one reviewed camera reserves the target across units until two reads verify the path', async () => {
    const reviewKey = await rejectFile();
    await enqueue([{...cam(1), reviewKey}]);
    assert.equal((await offer(cam(4), other)).decision, 'hold');
    await assert.rejects(enqueue([{...cam(4), reviewKey}], other));
    const [job] = await claim();
    assert.equal(await progress(job, 'starting', job.version), true);
    const fresh = await verifyAgain(job);
    assert.equal((await offer(cam(4), other)).decision, 'hold');
    assert.equal(await progress(fresh, 'done', fresh.latest), true);
    assert.equal((await offer(cam(4), other)).decision, 'clear');
    assert.equal((await offer({...cam(2), version:'GIPC-B6213.6.9.C00703.NB.260920'})).decision, 'hold');
    assert.equal((await offer(cam(3))).decision, 'hold');
    assert.equal((await offer({...cam(2), version:rejectedVersion})).decision, 'hold');
    await enqueue([cam(4)], other);
  });

  await t.test('a reviewed upgrade that times out after launch blocks further reviews', async () => {
    const reviewKey = await rejectFile();
    await enqueue([{...cam(1), reviewKey}]);
    const [job] = await claim();
    assert.equal(await progress(job, 'starting', job.version), true);
    assert.equal(await progress(job, 'timeout'), true);
    assert.equal((await offer(cam(4), other)).decision, 'hold');
    await assert.rejects(enqueue([{...cam(4), reviewKey}], other));
  });

  await t.test('a new file rejection prevents an ordinary queued update from launching without review', async () => {
    await enqueue([cam(1)]);
    const [job] = await claim();
    await rejectFile();
    assert.equal(await progress(job, 'starting', job.version), false);
    assert.equal((await jobs())[0].started_at, null);
    assert.deepEqual(await query('select * from app_private.test_log'), []);
  });

  await t.test('a second file rejection holds the target everywhere and invalidates a queued approval', async () => {
    const reviewKey = await rejectFile();
    await enqueue([{...cam(1), reviewKey}]);
    const [job] = await claim();
    await rejectFile(2);
    assert.equal(await progress(job, 'starting', job.version), false);
    assert.equal((await jobs())[0].started_at, null);
    assert.deepEqual(await query('select * from app_private.test_log'), []);
    assert.equal(await progress(job, 'held'), true);
    for (const id of [1,2,3,4]) {
      assert.equal((await offer(cam(id), id === 4 ? other : unit)).decision, 'hold');
    }
    await assert.rejects(enqueue([{...cam(4), reviewKey}], other));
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
    const fresh = await verifyAgain(next);
    assert.deepEqual(await inventory(), []);
    assert.equal(await progress(fresh, 'done', first.latest), true);
    assert.deepEqual(await versions(), [first.latest, null, null, null]);
    const [stored] = await inventory();
    assert.equal(stored.job_id, first.id);
    assert.equal(stored.serial, first.serial);
    assert.equal(stored.model, first.model);
    assert.equal(stored.version, first.latest);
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
    const fresh = await verifyAgain(resumed);
    assert.equal(await progress(resumed, 'done', resumed.latest), false);
    assert.equal(await progress(fresh, 'done', fresh.latest), true);
    assert.equal(await progress(fresh, 'failed'), false);
  });

  await t.test('a missing or unexpected version never counts as a verified update', async () => {
    await enqueue([cam(1),cam(2)]);
    const [job] = await claim();
    assert.equal(await progress(job, 'done', job.latest), false);
    assert.equal(await progress(job, 'starting', null), false);
    assert.equal(await progress(job, 'starting', job.latest), false);
    assert.equal(await progress(job, 'starting', job.version), true);
    const fresh = await verifyAgain(job);
    for (const version of [null, job.version, 'GIPC-B6213.6.9.C00707.NB.261102']) {
      assert.equal(await progress(fresh, 'done', version), false);
      assert.deepEqual(await claim(), []);
    }
    assert.equal(await progress(fresh, 'held'), true);
    assert.deepEqual((await jobs()).map(j => j.state), ['held', 'held']);
    assert.deepEqual(await inventory(), []);
    assert.deepEqual(await versions(), [null,null,null,null]);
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

  await t.test('completion, audit and inventory commit together and late checks cannot undo completion', async () => {
    await enqueue([cam(1),cam(2)]);
    const [job] = await claim();
    assert.equal(await progress(job, 'starting', job.version), true);
    const fresh = await verifyAgain(job);
    const stale = new Date(Date.now() - 5000);
    assert.equal(await observe(cam(1), stale), false);
    await db.exec(`alter table app_private.test_log add constraint simulate_failure check (entry->'after'='null'::jsonb)`);
    try {
      await assert.rejects(progress(fresh, 'done', fresh.latest), /simulate_failure/);
      assert.deepEqual((await jobs()).map(j => j.state), ['verifying','queued']);
      assert.deepEqual(await inventory(), []);
      assert.deepEqual(await versions(), [null,null,null,null]);
    } finally {
      await db.exec('alter table app_private.test_log drop constraint simulate_failure');
    }
    assert.equal(await progress(fresh, 'done', fresh.latest), true);
    assert.equal(await observe(cam(1), stale), false);
    assert.deepEqual(await versions(), [job.latest,null,null,null]);
    assert.equal((await inventory())[0].job_id, job.id);
  });

  await t.test('a replacement camera between verification reads holds the batch and leaves versions alone', async () => {
    await enqueue([cam(1),cam(2)]);
    const [job] = await claim();
    assert.equal(await progress(job, 'starting', job.version), true);
    const fresh = await verifyAgain(job);
    await db.exec("update public.camera_devices set device_serial='SWAPPED' where id=1");
    assert.equal(await progress(fresh, 'done', fresh.latest), true);
    assert.deepEqual((await jobs()).map(j => j.state), ['held','held']);
    assert.deepEqual(await inventory(), []);
    assert.deepEqual(await versions(), [null,null,null,null]);
    assert.equal((await query('select entry from app_private.test_log order by id desc'))[0].entry.ok, false);
  });

  await t.test('readback rejects stale, future, missing and conflicting replies, even a duplicate active serial', async () => {
    const c = cam(1), now = new Date();
    for (const at of [null, new Date(+now-180000), new Date(+now+60000)]) assert.equal(await observe(c, at), false);
    for (const changes of [{model:'ALI-OTHER'}, {serial:cam(2).serial}, {version:null}, {version:'unknown'}]) {
      assert.equal(await observe({...c, ...changes}, now), false);
    }
    assert.equal(await observe(c, now, other), false);
    await query('update public.camera_devices set device_serial=$1 where id=4', [c.serial]);
    assert.equal(await observe(c, now), false);
    assert.deepEqual(await inventory(), []);
    assert.deepEqual(await versions(), [null,null,null,null]);
    await query('update public.camera_devices set device_serial=$1 where id=4', [cam(4).serial]);
    assert.equal(await observe({...c, version:c.latest}, now), true);
    assert.equal(await observe(c, now), false);
    assert.equal(await observe(c, new Date(+now-1000)), false);
    assert.deepEqual(await versions(), [c.latest,null,null,null]);
  });

  await t.test('CSV imports preserve verified versions only for the same model and serial', async () => {
    const c = cam(1);
    assert.equal(await observe({...c, version:c.latest}, new Date()), true);
    await query('update public.camera_devices set source_imported_at=now(),device_version=$1 where id<=2', [c.version]);
    assert.deepEqual(await versions(), [c.latest,c.version,null,null]);
    await db.exec(`update public.camera_devices set source_imported_at=now()+interval '1 hour',
      device_serial='SWAPPED', device_version=null where id=1`);
    assert.deepEqual(await versions(), [null,c.version,null,null]);
    await query(`update public.camera_devices set source_imported_at=now()+interval '2 hours',
      device_serial=$1, device_model='ALI-OTHER', device_version=$2 where id=1`, [c.serial, c.version]);
    assert.deepEqual(await versions(), [c.version,c.version,null,null]);
  });

  await t.test('read-only inventory claims are bounded and rate limited, and verified cameras stay out', async () => {
    assert.deepEqual(await batch(), [1,2,3]);
    assert.deepEqual(await batch(), [4]);
    assert.deepEqual(await batch(), []);
    assert.equal((await query(`select count(*)::int as n from app_private.firmware_inventory
      where version is null and verified_at is null and retry_at>now()+interval '5 hours 59 minutes'`))[0].n, 4);
    assert.deepEqual(await versions(), [null,null,null,null]);
    assert.equal(await observe(cam(1), new Date()), true);
    assert.equal((await inventory())[0].retry_at, null);
    await db.exec("update app_private.firmware_inventory set retry_at=now()-interval '1 second' where camera_id<=2");
    assert.deepEqual(await batch(), [2]);
    assert.deepEqual(await jobs(), []);
    assert.deepEqual(await query('select * from app_private.test_log'), []);
  });

  await t.test('inventory skips offline, stale, duplicate and busy devices, and rechecks unbound legacy receipts', async () => {
    await db.exec(`update public.camera_devices set source_status='offline' where id=1;
      update public.camera_devices set source_last_seen_at=now()-interval '1 hour' where id=2;
      update public.camera_devices set device_serial=(select device_serial from public.camera_devices where id=3) where id=4`);
    assert.deepEqual(await batch(), []);
    await query('update public.camera_devices set device_serial=$1,device_version=$2 where id=4', [cam(4).serial,cam(4).version]);
    await enqueue([cam(3)]);
    await db.exec("update public.camera_devices set source_status='online' where id=1");
    assert.deepEqual(await batch(), []);
    await receipt(4, unit);
    assert.deepEqual(await batch(), []);
    await receipt(4, other);
    assert.deepEqual(await batch(), [4]);
    assert.deepEqual(await versions(), [null,null,null,cam(4).version]);
    assert.equal((await inventory())[0].verified_at, null);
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
      assert.deepEqual(await inventory(), []);
      assert.deepEqual(await versions(), [null,null,null,null]);
      assert.deepEqual(await claim(), []);
    });
  }
});
