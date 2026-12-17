// Run the queue SQL in an isolated Postgres. No credentials, networks or live cameras.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const migration = new URL('../../docs/db-changes/20261215_firmware_queue.sql', import.meta.url);
const inventoryMigration = new URL('../../docs/db-changes/20261215202218_cos_firmware_inventory.sql', import.meta.url);
const owner = '00000000-0000-4000-8000-000000000001';
const offerMigration = new URL('20261215225343_cos_firmware_offer_review.sql', inventoryMigration);
const activityMigration = new URL('20261216_cos_firmware_activity.sql', inventoryMigration);
const serialMigration = new URL('20261216_cos_firmware_serial.sql', inventoryMigration);
const byModelMigration = new URL('20261217_cos_firmware_offer_by_model.sql', inventoryMigration);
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
    create table public.profiles(user_id uuid primary key, active boolean, role text, archived_at timestamptz,
      full_name text, username text);
    insert into public.profiles values
      ('${owner}',true,'owner',null,'Casey Owner','cowner'),
      ('${it}',true,'it',null,'Jordan Tech','jtech'),
      ('${tech}',true,'service',null,'Service User','service');
    create table public.camera_devices(
      id bigint primary key, unit_key text, device_name text, device_serial text, device_model text,
      device_type text default 'IPC', activation_state text default 'active', do_not_use boolean default false,
      source_metadata jsonb, monitoring_enabled boolean default true, connection_revision bigint default 1,
      device_version text, source_imported_at timestamptz, source_status text default 'online',
      source_last_seen_at timestamptz default now()
    );
    create table app_private.camera_setting_changes(
      id bigserial primary key, at timestamptz default now(), camera_device_id bigint, unit_key text,
      camera text, setting text, ok boolean, before jsonb, sent jsonb, after jsonb, answer text,
      by_user uuid, by_email text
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
  await db.exec(readFileSync(activityMigration, 'utf8'));
  // Exercise the scheduler change without pg_net or any external request.
  await db.exec(`
    create schema cron;
    create table cron.job(jobid bigint, jobname text, command text);
    create function cron.alter_job(bigint,command text) returns void language sql as $$
      update cron.job set command=$2 where jobid=$1
    $$;`);
  const dispatch=readFileSync(new URL('20261215_firmware_dispatch.sql',migration),'utf8').split('$cron$')[1];
  await db.query("insert into cron.job values (1,'cos-firmware-pending',$1)",[dispatch]);
  await db.exec(readFileSync(serialMigration, 'utf8'));
  const updated=(await db.query('select command from cron.job')).rows[0].command;
  assert.equal(updated.split('where exists')[0],dispatch.split('where exists')[0]);
  assert.match(updated,/where j.id=app_private[.]fw_head_v1\(\)/);
  assert.doesNotMatch(updated,/x.unit=j.unit/);
  // 17 Dec 2026: file rejections are judged per camera model. Same signature and grants.
  await db.exec(readFileSync(byModelMigration, 'utf8'));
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
  const positions = async () => (await rpc('cos_fw_list_v1()'))
    .filter(j => !j.finished_at).sort((a,b) => a.camera_id-b.camera_id)
    .map(j => [j.camera_id, j.queue_position]);
  const history = cursor => cursor ? rpc('cos_fw_history_v1($1,$2)', [cursor.at,cursor.key]) : rpc('cos_fw_history_v1()');
  const last = key => rpc('cos_fw_last_v1($1)', [key]);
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
    const claimed = await claim();
    assert.deepEqual(claimed.map(j => j.id), [job.id]);
    const [fresh] = claimed;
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
    const existing = await rpc('cos_fw_list_v1()');
    assert.equal(existing.length, 5);
    assert.ok(existing.every(j => j.requested_by === 'Casey Owner'));
    assert.equal(existing.find(j => j.camera_id === 2).serial, 'PREVIOUS-SERIAL');
  });
  await t.test('unit cards show the latest result per exact camera and never inherit another serial', async () => {
    const cards = (await last(unit)).sort((a,b) => a.camera_id-b.camera_id);
    assert.deepEqual(cards.map(j => [j.camera_id,j.state,j.requested_by]),
      [[1,'done','Casey Owner'],[3,'failed','Casey Owner']]);
    assert.deepEqual((await last(other)).map(j => j.camera_id), [4]);
    assert.doesNotMatch(JSON.stringify(cards), /by_user|by_email|lease|@|00000000-0000-4000/);
    await db.exec(`update app_private.firmware_jobs set finished_at=finished_at-interval '1 month';
      update public.camera_devices set device_model='ALI-NEW' where id=1`);
    assert.deepEqual(await rpc('cos_fw_list_v1()'), []);
    assert.deepEqual((await last(unit)).map(j => j.camera_id), [3]);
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
    assert.ok(grants.some(fn => fn.proname === 'cos_fw_history_v1'));
    assert.ok(grants.some(fn => fn.proname === 'cos_fw_last_v1'));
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

  await t.test('each camera keeps the original account through a rename, refresh and completion', async () => {
    const batch = await enqueue([{...cam(1), by_user:owner, requested_by:'Forged'}, cam(2)], unit, it);
    assert.deepEqual(batch.map(j => j.requested_by), ['Jordan Tech','Jordan Tech']);
    assert.deepEqual(await history(), []);
    const [job] = await claim();
    assert.equal(await progress(job, 'starting', job.version), true);
    await db.exec("update public.profiles set full_name='Another Name' where role='it'");
    try {
      const running = await rpc('cos_fw_list_v1()');
      assert.ok(running.every(j => j.requested_by === 'Jordan Tech'));
      assert.deepEqual(await history(), []);
      const fresh = await verifyAgain(job);
      assert.equal(await progress(fresh, 'done', job.latest), true);
      const result = await history();
      assert.equal(result.length, 1);
      const [h] = result;
      assert.deepEqual([h.key,h.state,h.requested_by,h.unit,h.camera,h.serial,h.model,h.version,h.latest,h.observed],
        ['job:'+job.id,'done','Jordan Tech',unit,job.camera,job.serial,job.model,job.version,job.latest,job.latest]);
      const done = (await rpc('cos_fw_list_v1()')).find(j => j.id === job.id);
      assert.deepEqual([h.created_at,h.started_at,h.at], [done.created_at,done.started_at,done.finished_at]);
      assert.doesNotMatch(JSON.stringify(h), /by_user|by_email|lease|@|00000000-0000-4000/);
    } finally {
      await db.exec("update public.profiles set full_name='Jordan Tech' where role='it'");
    }
  });

  await t.test('blank names fall back to a username or an unknown account, never an email', async () => {
    await db.exec('begin');
    try {
      await db.exec(`update public.profiles set full_name='   ' where role='it';
        update public.profiles set full_name='Private@example.invalid',username='hidden@example.invalid' where role='owner'`);
      assert.equal((await enqueue([cam(1)], unit, it))[0].requested_by, 'jtech');
      assert.equal((await enqueue([cam(4)], other))[0].requested_by, null);
    } finally {
      await db.exec('rollback');
    }
  });

  await t.test('earlier history includes only firmware results without a queue job and never guesses hardware or people', async () => {
    const [job] = await enqueue([cam(1)]);
    const [claimed] = await claim();
    assert.equal(await progress(claimed, 'held'), true);
    const log = async (user, email, result, extra = {}, setting = 'Firmware update') => {
      const [event] = await query(`insert into app_private.camera_setting_changes
        (camera_device_id,unit_key,camera,setting,ok,before,sent,after,by_user,by_email)
        values (1,$1,'Cam 1',$2,$3,$4,$5,$6,$7,$8) returning id`,
      [unit,setting,result !== 'failed',{version:job.version},{target:job.latest,...extra},
        result ? {result,version:result === 'done' ? job.latest : job.version} : null,user,email]);
      return 'log:'+event.id;
    };
    const done = await log(it, 'private@example.invalid', 'done');
    const failed = await log(null, 'jtech@example.invalid', 'failed');
    const lab = await log(null, 'lab test (Firmware)', 'done');
    const unverified = await log(it, '', 'done', {target:newer});
    await log(it, '', null);
    await log(it, '', 'done', {job:job.id});
    await log(it, '', 'done', {}, 'Another setting');
    const rows = await history();
    assert.equal(rows.length, 5);
    const byKey = Object.fromEntries(rows.map(j => [j.key,j]));
    assert.equal(byKey['job:'+job.id].state, 'held');
    assert.equal(byKey[done].state, 'done');
    assert.equal(byKey[done].requested_by, 'Jordan Tech');
    assert.equal(byKey[done].serial, null);
    assert.equal(byKey[done].model, null);
    assert.equal(byKey[failed].state, 'failed');
    assert.equal(byKey[failed].requested_by, null);
    assert.equal(byKey[lab].requested_by, 'Lab test');
    assert.equal(byKey[unverified].state, 'timeout');
    assert.doesNotMatch(JSON.stringify(rows), /by_user|by_email|lease|@|00000000-0000-4000/);
  });

  await t.test('history pages through tied timestamps beyond the recent seven days without gaps', async () => {
    const all = await query(`insert into app_private.camera_setting_changes
        (at,camera_device_id,unit_key,camera,setting,ok,before,sent,after,by_user)
      select now()-interval '1 month',1,$1,'Cam 1','Firmware update',true,$2,$3,$4,$5
      from generate_series(1,54) returning 'log:'||id as key`, [unit,
        JSON.stringify({version:cam(1).version}),JSON.stringify({target:cam(1).latest}),
        JSON.stringify({result:'done',version:cam(1).latest}),it]);
    const first = await history();
    assert.equal(first.length, 51);
    const next = await history(first[49]);
    assert.equal(next.length, 4);
    assert.equal(next[0].key, first[50].key);
    assert.deepEqual([...first.slice(0,50),...next].map(r => r.key), all.map(r => r.key).sort().reverse());
    assert.deepEqual(await history(next.at(-1)), []);
  });

  await t.test('invalid membership, swapped identity or duplicate camera rejects the entire batch', async () => {
    await assert.rejects(enqueue([cam(1)], unit, tech));
    for (const invalid of [cam(1), cam(4), {...cam(2), serial:cam(3).serial}, {...cam(2), model:'ALI-OTHER'}]) {
      await assert.rejects(enqueue([cam(1), invalid]));
      assert.deepEqual(await jobs(), []);
    }
  });

  await t.test('a rejected file holds only its camera; the same model is reviewed one camera at a time', async () => {
    assert.equal((await offer(cam(1))).decision, 'clear');
    const reviewKey = await rejectFile();
    assert.ok(Number.isSafeInteger(reviewKey) && reviewKey > 0);
    assert.equal((await offer(cam(3))).decision, 'hold');
    const samePath = await offer({...cam(2), version:rejectedVersion});
    assert.equal(samePath.decision, 'review');
    assert.equal(samePath.reviewKey, reviewKey);
    assert.match(samePath.note, /from the same installed version/);
    const decision = await offer(cam(1));
    assert.equal(decision.decision, 'review');
    assert.equal(decision.reviewKey, reviewKey);
    assert.match(decision.note, /from a different installed version/);
    assert.equal((await offer({...cam(1), latest:newer})).decision, 'clear');
    // A review needs a newer build of the same platform.
    assert.equal((await offer({...cam(1), version:cam(1).version.replace('6213','6202')})).decision, 'hold');
    assert.equal((await offer({...cam(1), version:cam(1).latest.replace('261102','261201')})).decision, 'hold');
    await assert.rejects(enqueue([cam(1)]));
    await assert.rejects(enqueue([{...cam(1), reviewKey:reviewKey+1}]));
    await assert.rejects(enqueue([{...cam(3), reviewKey}]));
    await assert.rejects(enqueue([{...cam(1), reviewKey}, {...cam(2), latest:newer}]));
    assert.deepEqual(await jobs(), []);
    // The same starting build may be tried by one other camera, with the exact receipt.
    assert.equal((await enqueue([{...cam(2), version:rejectedVersion, reviewKey}])).length, 1);
  });

  await t.test('another camera model is not held by a file rejection', async () => {
    const otherModel = 'ALI-FB41-UA-D';
    const setModel = model => query(`update public.camera_devices set device_model=$1,
      source_metadata=jsonb_set(source_metadata,'{deviceModel}',to_jsonb($1::text)) where id=4`, [model]);
    await rejectFile(); await rejectFile(2);
    await setModel(otherModel);
    try {
      assert.equal((await offer({...cam(4), model:otherModel}, other)).decision, 'clear');
      assert.equal((await offer({...cam(4), model:otherModel, version:rejectedVersion}, other)).decision, 'clear');
      assert.equal((await enqueue([{...cam(4), model:otherModel}], other)).length, 1);
      // A receipt whose camera record is gone counts for every model.
      await query('update app_private.camera_setting_changes set camera_device_id=999 where camera_device_id=2');
      await db.exec('truncate app_private.firmware_jobs');
      assert.equal((await offer({...cam(4), model:otherModel}, other)).decision, 'review');
    } finally { await setModel(cam(4).model); }
  });

  await t.test('rejections on two units from one starting build hold that path only', async () => {
    // One site can have its own cause: every camera there may reject without holding the fleet.
    await rejectFile(); await rejectFile(3); await rejectFile(2);
    for (const [id, key] of [[1, unit], [4, other]])
      assert.equal((await offer({...cam(id), version:rejectedVersion}, key)).decision, 'review');
    const newest = await rejectFile(4);
    const path = await offer({...cam(1), version:rejectedVersion});
    assert.equal(path.decision, 'hold');
    assert.match(path.note, /on 2 units rejected this build from this installed version/);
    const elsewhere = await offer(cam(1));
    assert.equal(elsewhere.decision, 'review');
    assert.equal(elsewhere.reviewKey, newest);
    for (const id of [2,3]) assert.equal((await offer(cam(id))).decision, 'hold');
    assert.equal((await offer(cam(4), other)).decision, 'hold');
  });

  await t.test('a reviewed camera that rejects the file is a rejection, not an unknown outcome', async () => {
    const reviewKey = await rejectFile();
    await enqueue([{...cam(1), reviewKey}]);
    const [job] = await claim();
    assert.equal(await progress(job, 'starting', job.version), true);
    assert.equal(await rpc('cos_fw_progress_v1($1,$2,$3,$4,$5,$6)',
      [job.id, job.lease, 'failed', "The update file failed the camera's check.", job.version, null]), true);
    assert.equal((await offer(cam(4), other)).decision, 'review');
    assert.equal((await offer({...cam(2), version:rejectedVersion})).decision, 'review');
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
    // Another starting build is its own path: one more camera at a time, not a hold.
    assert.equal((await offer({...cam(2), version:'GIPC-B6213.6.9.C00703.NB.260920'})).decision, 'review');
    assert.equal((await offer(cam(3))).decision, 'hold');
    assert.equal((await offer({...cam(2), version:rejectedVersion})).decision, 'review');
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

  await t.test('a second file rejection invalidates a queued approval and holds both cameras', async () => {
    const reviewKey = await rejectFile();
    await enqueue([{...cam(1), reviewKey}]);
    const [job] = await claim();
    await rejectFile(2);
    assert.equal(await progress(job, 'starting', job.version), false);
    assert.equal((await jobs())[0].started_at, null);
    assert.deepEqual(await query('select * from app_private.test_log'), []);
    assert.equal(await progress(job, 'held'), true);
    for (const id of [2,3]) assert.equal((await offer(cam(id))).decision, 'hold');
    for (const id of [1,4]) {
      const key = id === 4 ? other : unit;
      for (const version of [rejectedVersion, cam(id).version])
        assert.equal((await offer({...cam(id), version}, key)).decision, 'review');
    }
    // The earlier receipt is no longer the newest one.
    await assert.rejects(enqueue([{...cam(4), reviewKey}], other));
  });

  await t.test('one camera across the fleet, even when two operators queue different units', async () => {
    const accepted = await enqueue([cam(1), cam(2)]);
    assert.equal(accepted.length, 2);
    assert.equal(accepted[0].batch, accepted[1].batch);
    await assert.rejects(enqueue([cam(1)]));
    await assert.rejects(enqueue([cam(3)], unit, it));
    await db.exec("update app_private.firmware_jobs set created_at=now()-interval '1 minute'");
    const [waiting] = await enqueue([cam(4)], other, it);
    assert.deepEqual(await positions(), [[1,1], [2,2], [4,3]]);
    const active = await claim();
    assert.deepEqual(active.map(j => j.camera_id), [1]);
    assert.deepEqual(await positions(), [[1,null], [2,1], [4,2]]);
    const [first] = active;
    // Even a second worker with different approval, unit and serial must wait.
    await assert.rejects(query("update app_private.firmware_jobs set state='checking' where id=$1",
      [waiting.id]), {code:'23505'});
    assert.deepEqual(await claim(), []);
    assert.equal(await progress(first, 'starting', first.version), true);
    assert.deepEqual(await claim(), []);
    assert.equal(await progress(first, 'downloading', first.version, 42), true);
    // No lease between polls. The download still owns the only active slot.
    assert.equal((await jobs())[0].percent, 42);
    assert.deepEqual(await claim(), []);
    assert.deepEqual(await positions(), [[1,null], [2,1], [4,2]]);
    await expire(first);
    const resumed = await claim();
    assert.deepEqual(resumed.map(j => j.id), [first.id]);
    const [next] = resumed;
    const fresh = await verifyAgain(next);
    assert.deepEqual(await claim(), []);
    for (const queued of (await jobs()).slice(1)) {
      assert.equal(queued.state, 'queued');
      assert.equal(queued.lease, null);
      assert.equal(queued.started_at, null);
    }
    assert.deepEqual(await inventory(), []);
    assert.equal(await progress(fresh, 'done', first.latest), true);
    assert.deepEqual(await versions(), [first.latest, null, null, null]);
    const [stored] = await inventory();
    assert.equal(stored.job_id, first.id);
    assert.equal(stored.serial, first.serial);
    assert.equal(stored.model, first.model);
    assert.equal(stored.version, first.latest);
    const following = await claim();
    assert.deepEqual(following.map(j => j.camera_id), [2]);
    assert.deepEqual(await positions(), [[2,null], [4,1]]);
    const [done] = await jobs();
    assert.equal(done.observed, done.latest);
    assert.ok(done.finished_at);
    const visible = await rpc('cos_fw_list_v1()');
    assert.deepEqual(visible.map(j => j.camera_id).sort(), [1, 2, 4]);
    assert.equal(visible.find(j => j.id === first.id).state, 'done');
    assert.deepEqual(visible.sort((a,b) => a.camera_id-b.camera_id).map(j => j.requested_by),
      ['Casey Owner','Casey Owner','Jordan Tech']);
    const log = (await query('select entry from app_private.test_log order by id')).map(r => r.entry);
    assert.deepEqual(log.map(event => event.sent.job), [first.id, first.id]);
    assert.equal(log[0].after, null);
    assert.deepEqual(log[1].after, {version:first.latest, result:'done'});
    const [second] = following;
    assert.equal(await progress(second, 'starting', second.version), true);
    const verified = await verifyAgain(second);
    assert.equal(await progress(verified, 'done', second.latest), true);
    const nextUnit = await claim();
    assert.deepEqual(nextUnit.map(j => [j.id, j.requested_by]), [[waiting.id, 'Jordan Tech']]);
    assert.deepEqual(await positions(), [[4,null]]);
  });

  await t.test('a timestamp tie keeps each batch together and the displayed order matches dispatch', async () => {
    const [a] = await enqueue([cam(3),cam(1)]);
    const [b] = await enqueue([cam(4)], other, it);
    await db.exec('update app_private.firmware_jobs set created_at=now()');
    const expected = a.batch < b.batch ? [3,1,4] : [4,3,1];
    const waiting = await positions();
    assert.deepEqual(waiting.sort((a,b) => a[1]-b[1]).map(([id]) => id), expected);
    for (const id of expected) {
      const active = await claim();
      assert.deepEqual(active.map(j => j.camera_id), [id]);
      const [job] = active;
      assert.equal(await progress(job, 'starting', job.version), true);
      const confirmed = await verifyAgain(job);
      assert.equal(await progress(confirmed, 'done', job.latest), true);
    }
    assert.deepEqual(await positions(), []);
  });

  await t.test('the oldest batch wins across units and a later batch cannot bypass a recovering camera', async () => {
    const [older] = await enqueue([cam(4)], other, it);
    await db.exec("update app_private.firmware_jobs set created_at=now()-interval '2 minutes'");
    await enqueue([cam(3), cam(1)]);
    assert.deepEqual(await positions(), [[1,3], [3,2], [4,1]]);
    const first = await claim();
    assert.deepEqual(first.map(j => j.id), [older.id]);
    let [current] = first;
    assert.equal(await progress(current, 'starting', current.version), true);
    for (const state of ['installing','restarting','verifying']) {
      assert.equal(await progress(current, state, current.version), true);
      assert.deepEqual(await claim(), []);
      await expire(current);
      const resumed = await claim();
      assert.deepEqual(resumed.map(j => j.id), [older.id]);
      [current] = resumed;
      assert.deepEqual(await claim(), []);
    }
    const confirmed = await verifyAgain(current);
    assert.equal(await progress(confirmed, 'done', current.latest), true);
    assert.deepEqual((await claim()).map(j => j.camera_id), [3]);
  });

  await t.test('expired leases cannot start or finish a job, and recovery never repeats a start', async () => {
    await enqueue([cam(1)]);
    const [original] = await claim();
    await enqueue([cam(4)], other, it);
    await expire(original);
    const retryClaims = await claim();
    assert.deepEqual(retryClaims.map(j => j.id), [original.id]);
    const [retry] = retryClaims;
    assert.notEqual(retry.lease, original.lease);
    assert.equal(await progress(original, 'starting', original.version), false);
    assert.equal(await progress(retry, 'starting', retry.version), true);
    await expire(retry);
    const resumedClaims = await claim();
    assert.deepEqual(resumedClaims.map(j => j.id), [original.id]);
    const [resumed] = resumedClaims;
    assert.ok(resumed.started_at);
    assert.equal(await progress(retry, 'done', retry.latest), false);
    assert.equal(await progress(resumed, 'starting', resumed.version), false);
    const fresh = await verifyAgain(resumed);
    assert.equal(await progress(resumed, 'done', resumed.latest), false);
    assert.equal(await progress(fresh, 'done', fresh.latest), true);
    assert.equal(await progress(fresh, 'failed'), false);
    assert.deepEqual((await claim()).map(j => j.camera_id), [4]);
  });

  await t.test('time spent waiting for another unit does not renew a two-hour launch approval', async () => {
    await enqueue([cam(4)], other, it);
    const [active] = await claim();
    await enqueue([cam(1),cam(2)]);
    await db.exec("update app_private.firmware_jobs set created_at=now()-interval '121 minutes' where state='queued'");
    assert.equal(await progress(active, 'starting', active.version), true);
    const confirmed = await verifyAgain(active);
    assert.equal(await progress(confirmed, 'done', active.latest), true);
    const [expired] = await claim();
    assert.equal(expired.camera_id, 1);
    assert.equal(await progress(expired, 'starting', expired.version), false);
    assert.equal(await progress(expired, 'held'), true);
    const stale = (await jobs()).filter(j => j.unit === unit);
    assert.deepEqual(stale.map(j => j.state), ['held','held']);
    assert.ok(stale.every(j => j.started_at === null));
    assert.deepEqual(await claim(), []);
  });

  await t.test('a slow cellular reconnect keeps the camera active and backs off between polls', async () => {
    await enqueue([cam(1)]);
    const [job] = await claim();
    assert.equal(await progress(job, 'starting', job.version), true);
    await enqueue([cam(4)], other, it);
    const delay = async () => (await query(`select extract(epoch from due_at-updated_at)::int as seconds
      from app_private.firmware_jobs where id=$1`, [job.id]))[0].seconds;
    assert.equal(await progress(job, 'downloading', job.version, 11), true);
    assert.equal(await delay(), 10);
    await expire(job);
    const [slow] = await claim();
    await query(`update app_private.firmware_jobs set created_at=now()-interval '32 minutes',
      started_at=now()-interval '31 minutes' where id=$1`, [job.id]);
    assert.equal(await progress(slow, 'verifying', job.version), true);
    assert.equal(await delay(), 60);
    assert.deepEqual(await claim(), []);
    assert.deepEqual(await positions(), [[1,null], [4,1]]);
    await expire(slow);
    const [resumed] = await claim();
    assert.equal(resumed.id, job.id);
    assert.equal(await progress(resumed, 'starting', job.version), false);
    const verified = await verifyAgain(resumed);
    assert.equal(await progress(verified, 'done', job.latest), true);
    assert.deepEqual((await claim()).map(j => j.camera_id), [4]);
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
      const ended = await history();
      assert.deepEqual(ended.map(h => h.state).sort(), ['held','held',state].sort());
      assert.ok(ended.every(h => h.requested_by === 'Casey Owner'));
      assert.deepEqual(await inventory(), []);
      assert.deepEqual(await versions(), [null,null,null,null]);
      assert.deepEqual(await claim(), []);
    });
  }
});
