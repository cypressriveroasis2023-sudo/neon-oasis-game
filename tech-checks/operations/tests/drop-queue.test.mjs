// node --import tsx --test tests/drop-queue.test.mjs
// Run the proposed SQL unchanged in an isolated PostgreSQL database. The test
// fixtures have no credentials, network clients, storage files or live data.
import {after, afterEach, before, beforeEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const db = new PGlite();
const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
const one = async (sql, args) => Object.values((await rows(sql, args))[0])[0];
const claim = () => one('select public.cos_drop_clips_claim_v2()');
const save = ({id, lease}, result) => one('select public.cos_drop_clip_save_v2($1::jsonb)', [{id, lease, ...result}]);
const read = async () => (await rows('select public.cos_drop_clips_read_v2() as clip')).map(r => r.clip);
const jobs = () => rows('select * from app_private.drop_jobs order by device_id, dropped_at, channel');

before(async () => {
  await db.exec(`
    create role service_role nologin bypassrls;
    create role anon nologin;
    create role authenticated nologin;
    create schema app_private;
    create schema storage;
    create table app_private.cos_mhelp_field_list(mhelp_product_id text primary key, placement text, hold_reason text);
    create table app_private.cos_mhelp_unit_link(unit_key text primary key, mhelp_product_id text unique);
    create table public.camera_devices(
      id bigint primary key, unit_key text, device_name text, device_serial text, device_model text, device_type text,
      mhelp_product_id text, connection_revision bigint default 2, public_ip inet, source text, source_status text,
      source_last_seen_at timestamptz, source_metadata jsonb default '{}', monitoring_profile text, do_not_use boolean,
      monitoring_enabled boolean default true, activation_state text default 'active');
    create table public.camera_health_current(camera_device_id bigint primary key, overall_status text, checked_at timestamptz);
    create table public.camera_health_history(id bigserial primary key, camera_device_id bigint, observed_at timestamptz,
      status text, check_source text, detail jsonb);
    create table public.camera_login_hints(camera_device_id bigint primary key, password_index smallint);
    create table app_private.camera_drop_clips(id bigserial primary key,camera_device_id bigint,unit_key text,camera text,
      dropped_at timestamptz,back_at timestamptz,state text,attempts integer,tried_at timestamptz,error text,path text,
      bytes bigint,seconds numeric,created_at timestamptz default now(),unique(camera_device_id,dropped_at));
    create table public.incident_review_clips(id bigserial primary key, created_at timestamptz default now(),case_label text,
      camera_device_id bigint,camera text,begin_unix bigint,seconds numeric,path text,bytes bigint,signed_url text);
    create table storage.objects(bucket_id text, name text, metadata jsonb, created_at timestamptz default now(),
      primary key(bucket_id,name));
    create function app_private.cos_camera_port_v1(bigint,text) returns integer language sql as $$
      select case when split_part($2,'.',4)='19' then 81 else split_part($2,'.',4)::integer * 100 end
    $$;`);
  await db.exec(readFileSync(new URL('../../database-maintenance/cos-drop-clips-v2.sql', import.meta.url), 'utf8'));
});
beforeEach(async () => { await db.exec('begin'); });
afterEach(async () => { await db.exec('rollback'); });
after(async () => { await db.close(); });

async function alibi(model = 'ALI-PZ001') {
  await db.exec(`
    insert into app_private.cos_mhelp_field_list values ('100','FIELD',null);
    insert into app_private.cos_mhelp_unit_link values ('HELIOS 001',100);
    insert into public.camera_login_hints values (1,1);
    insert into public.camera_devices(id,unit_key,device_name,device_serial,device_model,device_type,public_ip,source,
      source_status,source_last_seen_at,monitoring_profile,source_metadata)
    values (1,'HELIOS 001','Cam 3','DEVICE1','ALI-PZ001','IPC','192.0.2.1','vigilant_control_center',
      'offline',now()-interval '5 minutes','helios',jsonb_build_object('latestOnline',floor(extract(epoch from now()))-600,
        'publicIp','192.0.2.1','localIp','192.168.0.16','identityStatus','verified'));`);
  await db.query('update camera_devices set device_model=$1', [model]);
}
async function recovered(model) {
  await alibi(model);
  assert.equal(await claim(), null);
  await db.exec("update camera_devices set source_status='online',source_last_seen_at=now()");
  const job = await claim();
  assert.ok(job);
  return job;
}
async function tracker(profile, mapped = true) {
  const key = profile === 'sniper' ? 'SNIPER 001' : 'CAMV 001';
  await db.exec(`
    insert into app_private.cos_mhelp_field_list values ('200','FIELD',null);
    insert into camera_health_current values (2,'online',now());`);
  await db.query(`insert into camera_devices(id,unit_key,device_name,device_serial,device_model,device_type,
      public_ip,source,monitoring_profile,mhelp_product_id)
    values (2,$1,$1,'TRACKER-ROW',case when $2='sniper' then 'Sniper' end,$2,
      '192.0.2.2','2026_unit_tracker',$2,'200')`, [key, profile]);
  if (mapped) await db.exec(`
    insert into app_private.drop_replay_targets(device_id,product_id,revision,device_ip,channel,serial,recording_token,
      replay_host,web_port,rtsp_port,valid_from,approved_by)
    values (2,'200',2,'192.0.2.2',3,'DEVICE2','channel-3','192.0.2.2',1600,1654,now()-interval '2 days','reviewer')`);
}
async function event(minutesAgo, status, prev, extra = {}) {
  const detail = {previous_status: prev, public_ip_used: '192.0.2.2', connection_revision: 2, ...extra};
  await db.query(`insert into camera_health_history(camera_device_id,observed_at,status,check_source,detail)
    values (2,now()-$1::int * interval '1 minute',$2,'automatic_tcp_sweep',$3)`, [minutesAgo, status, detail]);
}

test('PTZ uses the linked product, deduplicates VCC reports, and waits for a fresh recovery', async () => {
  for (const model of ['ALI-PZ001', 'ALI-PT001']) {
    await db.exec('savepoint ptz');
    await alibi(model);
    assert.equal(await claim(), null);
    assert.equal(await claim(), null);
    assert.equal((await jobs()).length, 1);
    assert.equal((await jobs())[0].attempts, 0);
    await db.exec("update camera_devices set source_status='online',source_last_seen_at=now()-interval '1 hour'");
    assert.equal(await claim(), null);
    await db.exec("update camera_devices set source_last_seen_at=now()");
    const j = await claim();
    assert.deepEqual([j.source, j.port, j.serial, j.hint, j.attempts], ['alibi',1600,'DEVICE1',1,1]);
    assert.equal(await claim(), null);
    assert.equal((await jobs())[0].attempts, 1);
    await db.exec('rollback to ptz');
  }
});

test('nonstandard PTZ LAN addresses can use only an already proven web port', async () => {
  await alibi();
  await db.exec(`update camera_devices set source_metadata=source_metadata || '{"localIp":"192.168.0.159"}'`);
  assert.equal(await one('select port from app_private.drop_devices'), null);
  await db.exec(`create or replace function app_private.cos_camera_port_v1(bigint,text) returns integer
    language sql as $$ select case when $1=1 and $2 is null then 80 end $$`);
  assert.equal(await claim(), null);
  await db.exec("update camera_devices set source_status='online',source_last_seen_at=now()");
  assert.equal((await claim()).port, 80);
});

test('ineligible or stale devices do not create a job', async () => {
  await alibi();
  for (const change of [
    "update app_private.cos_mhelp_field_list set placement='SHOP'",
    "update app_private.cos_mhelp_field_list set hold_reason='identity'",
    "update camera_devices set mhelp_product_id='999'",
    'delete from app_private.cos_mhelp_unit_link',
    "update camera_devices set activation_state='deactivated'",
    'update camera_devices set do_not_use=true',
    'update camera_devices set monitoring_enabled=false',
    "update camera_devices set source_status='unknown'",
    "update camera_devices set public_ip='192.0.2.100'",
    "update camera_devices set source_last_seen_at=now()-interval '2 hours'",
    "update camera_devices set source_metadata=source_metadata || '{\"latestOnline\":\"malformed\"}'",
    "update camera_devices set source_metadata=source_metadata || '{\"identityStatus\":\"hold\"}'"
  ]) {
    await db.exec('savepoint sample; '+change);
    assert.equal(await claim(), null, change);
    assert.equal((await jobs()).length, 0, change);
    await db.exec('rollback to sample');
  }
});

test('Sniper and CAM V transitions retain both outages between polls and the exact mapped channel', async () => {
  for (const family of ['sniper', 'camv']) {
    await db.exec('savepoint family');
    await tracker(family);
    await event(65, 'offline', 'online', {connection_revision:1});
    await event(60, 'offline', 'online', {public_ip_used:'192.0.2.9'});
    await event(55, 'unknown', 'online');
    await event(50, 'offline', 'online');
    await event(35, 'online', 'offline');
    await event(21, 'offline', 'online');
    await event(4, 'online', 'offline');
    const j = await claim();
    assert.deepEqual([j.source,j.serial,j.channel,j.recording_token,j.rtsp_port], ['avigilon','DEVICE2',3,'channel-3',1654]);
    assert.equal(await claim(), null);
    const events = await jobs();
    assert.deepEqual(events.map(e => e.back_at-e.dropped_at), [15*60000,17*60000]);
    assert.equal(events.reduce((n,e) => n+e.attempts, 0), 1);
    await db.exec('rollback to family');
  }
});

test('repeated transition notifications and offline polls still form one recovered outage', async () => {
  await tracker('sniper');
  await event(20, 'offline', 'online');
  await event(20, 'offline', 'online');
  await event(15, 'offline', 'offline');
  await event(5, 'online', 'offline');
  assert.ok(await claim());
  const events = await jobs();
  assert.equal(events.length,1);
  assert.equal(events[0].back_at-events[0].dropped_at,15*60000);
});

test('only a proven independent recorder may be tried before the unit recovers', async () => {
  await tracker('camv');
  await event(15, 'offline', 'online');
  await db.exec("update camera_health_current set overall_status='offline'; savepoint local");
  assert.equal(await claim(), null);
  assert.equal((await jobs())[0].attempts, 0);
  await db.exec("rollback to local; update app_private.drop_replay_targets set replay_host='192.0.2.3'");
  assert.equal((await claim()).host,'192.0.2.3');
});

test('missing, obsolete or newly assigned camera mappings cannot use the still-picture route', async () => {
  await tracker('sniper');
  await event(15, 'offline', 'online');
  await event(5, 'online', 'offline');
  for (const change of ['delete from app_private.drop_replay_targets',
    "update app_private.drop_replay_targets set product_id='999'",
    'update app_private.drop_replay_targets set revision=1',
    "update app_private.drop_replay_targets set valid_from=now()"]) {
    await db.exec('savepoint sample; '+change);
    assert.equal(await claim(), null, change);
    const [j] = await jobs();
    assert.equal(j.state, 'failed');
    assert.equal(j.path, null);
    assert.equal(j.attempts, 0);
    await db.exec('rollback to sample');
  }
});

test('an expired lease cannot commit results or invalidate a replacement lease', async () => {
  const original = await recovered();
  const failure = {state:'failed',code:'transfer'};
  await db.exec("update app_private.drop_jobs set lease_until=now()-interval '1 second',retry_at=now()");
  assert.equal(await save(original,failure), false);
  const next = await claim();
  assert.equal(next.id, original.id);
  assert.notEqual(next.lease, original.lease);
  assert.equal(next.attempts, 2);
  assert.equal(await save(original,failure), false);
  assert.equal(await claim(), null);
  assert.equal(await save(next,failure), true);
  assert.equal(await claim(), null);
});

test('a connection revision change while pulling prevents publication', async () => {
  const j = await recovered();
  await db.exec('update camera_devices set connection_revision=connection_revision+1');
  assert.equal(await save(j,{state:'failed',code:'transfer'}),false);
  assert.equal(await claim(),null);
  const [row] = await jobs();
  assert.equal(row.state,'failed');
  assert.equal(row.path,null);
  assert.equal(row.lease,null);
});

test('transport failures back off beyond three attempts and never become recording gaps', async () => {
  let job = await recovered();
  for (let attempt = 1; attempt <= 7; attempt++) {
    assert.equal(job.attempts, attempt);
    assert.equal(await save(job,{state:'failed',code:'transfer',error:'untrusted transport detail'}),true);
    assert.equal(await claim(),null);
    const [row] = await read();
    assert.equal(row.state,attempt === 7 ? 'failed' : 'waiting');
    assert.doesNotMatch(row.error,/untrusted transport detail/);
    assert.equal(row.path,null);
    await db.exec('update app_private.drop_jobs set retry_at=now()');
    job = await claim();
  }
  assert.equal(job,null);
});

test('only consecutive complete empty indexes can become no_video', async () => {
  let j = await recovered();
  const empty = {state:'no_video'};
  assert.equal(await save(j,empty),true);
  assert.equal((await read())[0].state,'waiting');
  assert.equal(await claim(),null);
  await db.exec('update app_private.drop_jobs set retry_at=now()');
  j = await claim();
  assert.equal(await save(j,empty),true);
  assert.equal((await read())[0].state,'no_video');
  assert.equal(await claim(),null);
});

test('an unconfirmed empty index on the last attempt remains an unresolved failure', async () => {
  const j = await recovered();
  await db.exec("update app_private.drop_jobs set attempts=7,reason='The recording list was incomplete.'");
  assert.equal(await save(j,{state:'no_video'}),true);
  assert.ok(['gave_up','failed'].includes((await read())[0].state));
});

test('recorder discovery queues distinct channels and a login refusal stops sibling attempts', async () => {
  await alibi('ALI-NR001');
  await db.exec(`update camera_devices set device_type='NVR',
    source_metadata=source_metadata || '{"localIp":"192.168.0.19"}'`);
  assert.equal(await claim(),null);
  await db.exec("update camera_devices set source_status='online',source_last_seen_at=now()");
  const parent = await claim();
  assert.deepEqual([parent.source,parent.port,parent.channel], ['recorder',81,0]);
  const discovery = {state:'expanded', channels:[{channel:1,serial:'ONE'},{channel:4,serial:'FOUR'}]};
  assert.equal(await save(parent,discovery),true);
  assert.equal(await save(parent,discovery),false);
  assert.equal((await read()).length,2);
  const first = await claim();
  assert.deepEqual([first.channel,first.channel_serial],[1,'ONE']);
  assert.equal(await save(first,{state:'failed',code:'auth'}),true);
  assert.equal(await claim(),null);
  assert.equal((await jobs()).filter(j=>!j.attempts).length,1);
  await db.exec("update app_private.drop_jobs set retry_at=now() where state='failed'");
  const next = await claim();
  assert.deepEqual([next.channel,next.channel_serial],[4,'FOUR']);
});

test('save requires the exact private object and outage window and commits metadata once', async () => {
  const j = await recovered();
  const until = Math.floor(Date.parse(j.dropped_at)/1000);
  const path = 'drops/v2/'+j.camera_device_id+'/'+j.id+'/'+j.lease+'.mp4';
  const result = {state:'pulled',path,bytes:42000,seconds:8,beginUnix:until-18};
  assert.equal(await save(j,result),false);
  await db.query(`insert into storage.objects(bucket_id,name,metadata)
    values('camera-wall',$1,'{"size":42000,"mimetype":"video/mp4"}')`, [path]);
  assert.equal(await save(j,result),false);
  await db.exec(`update storage.objects set bucket_id='incident-review',metadata='{"size":42000,"mimetype":"image/jpeg"}'`);
  assert.equal(await save(j,result),false);
  await db.exec(`update storage.objects set metadata='{"size":42000,"mimetype":"video/mp4"}'`);
  for (const mismatch of [{bytes:42001}, {path:'drops/other.mp4'}, {beginUnix:until-2},
    {beginUnix:until-1201}, {seconds:0}, {seconds:31,beginUnix:until-32}]) {
    assert.equal(await save(j,{...result,...mismatch}),false);
  }
  assert.equal(await one('select count(*) from incident_review_clips'),0);
  assert.equal(await save(j,result), true);
  assert.equal(await save(j,result), false);
  assert.equal(await claim(), null);
  assert.deepEqual(await rows('select camera_device_id,path,begin_unix,case_label from incident_review_clips'),
    [{camera_device_id:1,path,begin_unix:until-18,case_label:'before-offline'}]);
  const [clip] = await read();
  assert.deepEqual([clip.state,clip.source,clip.verified,clip.partial,clip.productId,clip.path,clip.beginUnix],
    ['pulled','alibi',true,true,'100',path,until-18]);
  assert.doesNotMatch(JSON.stringify(clip),/192\.0\.2\.|DEVICE1|login_index|recording_token/);
  await db.exec('delete from storage.objects');
  const [missing] = await read();
  assert.deepEqual([missing.state,missing.verified,missing.path],['failed',false,null]);
});

test('a prior v1 saved row with no object cannot advertise playback or duplicate a claim', async () => {
  await alibi();
  await db.exec(`
    insert into app_private.camera_drop_clips (camera_device_id,unit_key,camera,dropped_at,state,path,bytes,seconds)
    select id,unit_key,camera,last_contact,'pulled','drops/HELIOS_001/Cam_3/before_1.mp4',42000,30
      from app_private.drop_devices;`);
  assert.equal(await claim(),null);
  assert.equal((await jobs()).length,0);
  const [clip] = await read();
  assert.deepEqual([clip.path,clip.state],[null,'failed']);
});

test('v1 waiting rows survive a cutover after recovery without duplicate work', async () => {
  await alibi();
  await db.exec(`
    insert into app_private.camera_drop_clips (camera_device_id,unit_key,camera,dropped_at,state,created_at)
    select id,unit_key,camera,last_contact,'waiting',source_last_seen_at from app_private.drop_devices;
    update camera_devices set source_status='online',source_last_seen_at=now();`);
  assert.ok(await claim());
  assert.equal(await claim(),null);
  assert.equal((await read()).length,1);
});

test('only the service role can use queue RPCs and neither app role can read the route or jobs', async () => {
  for (const role of ['anon','authenticated','service_role']) {
    for (const fn of ['cos_drop_clips_claim_v2()','cos_drop_clip_save_v2(jsonb)','cos_drop_clips_read_v2()']) {
      assert.equal(await one("select has_function_privilege($1, $2, 'EXECUTE')", [role, 'public.'+fn]),role==='service_role');
    }
    if (role === 'service_role') continue;
    for (const name of ['drop_jobs','drop_replay_targets','drop_routes','drop_devices']) {
      assert.equal(await one("select has_table_privilege($1, $2, 'SELECT')", [role, 'app_private.'+name]),false);
    }
  }
});

test('an unknown check is not recovery and a stale current reading cannot authorize playback', async () => {
  await tracker('sniper');
  await event(25,'offline','online');
  await event(16,'unknown','offline');
  assert.equal(await claim(),null);
  assert.equal((await jobs())[0].back_at,null);
  await event(10,'online','offline');
  await db.exec("update camera_health_current set checked_at=now()-interval '1 hour'");
  assert.equal(await claim(),null);
  await db.exec('update camera_health_current set checked_at=now()');
  const j = await claim();
  assert.equal(j.attempts,1);
  assert.equal(await save(j,{state:'no_video'}),false, 'No empty Alibi index claim for Avigilon');
  assert.equal(await save(j,{state:'failed',code:'unsupported'}),true);
  assert.equal((await read())[0].state,'failed');
});

test('a picture-only detector gets an explanatory status and never a video lease', async () => {
  await tracker('reconeyez',false);
  await db.exec(`
    update camera_devices set unit_key='RECON 001',device_name='Detector 1',device_type='Reconeyez detector',
      device_model='detector_hdr_x',source='reconeyez',public_ip=null;
    insert into camera_health_history(camera_device_id,observed_at,status,check_source,detail) values
      (2,now()-interval '25 minutes','offline','reconeyez_webhook','{"previous_status":"online"}'),
      (2,now()-interval '10 minutes','online','reconeyez_webhook','{"previous_status":"offline"}')`);
  assert.equal(await claim(),null);
  const [clip] = await read();
  assert.deepEqual([clip.source,clip.state,clip.path,clip.verified],['unsupported','failed',null,false]);
  assert.match(clip.error,/picture/i);
});

test('a complete VCC outage between two Wall runs preserves the original cutoff',async()=>{
  await alibi('ALI-PT001');
  await db.exec(`update camera_devices set source_status='online',source_last_seen_at=now()-interval '20 minutes';
    update camera_devices set source_status='offline',source_last_seen_at=now()-interval '9 minutes';
    update camera_devices set source_status='online',source_last_seen_at=now()-interval '4 minutes',
      source_metadata=source_metadata || '{"latestOnline":"2524579200"}'`);
  assert.equal((await jobs()).length,1);
  const job = await claim();
  assert.equal(job.source,'alibi');
  assert.equal((await jobs())[0].back_at-(await jobs())[0].detected_at,300000);
  assert.equal(await claim(),null);
});

test('the history includes a recovery today even when the outage started over two weeks ago',async()=>{
  await tracker('sniper',false);
  await event(16*24*60,'offline','online');
  await event(20,'online','offline');
  assert.equal(await claim(),null);
  const [entry]=await read();
  assert.equal(entry.source,'avigilon');
  assert.ok(entry.backAt);
  assert.equal(entry.verified,false);
});

test('an authorized CAM V job can reach the Owner/IT parser through the real SQL queue',async()=>{
  // Only external I/O is simulated. No addresses or passwords originate from the UI.
  const {parseDrops}=await import('../src/cameraWall.ts');
  const {runDrop,readDropHistory}=await import('../../supabase/functions/cos-camera-wall/drops.ts');
  await tracker('camv');
  await db.exec(`update camera_devices set public_ip='192.0.3.11';
    update app_private.drop_replay_targets set device_ip='192.0.3.11',replay_host='192.0.3.11'`);
  await event(20,'offline','online',{public_ip_used:'192.0.3.11'});
  await event(5,'online','offline',{public_ip_used:'192.0.3.11'});
  const local = {
    async rpc(name,args) {
      if(name==='cos_drop_clips_claim_v2') return {data:await claim()};
      if(name==='cos_drop_clip_save_v2') return {data:await save(args.p_row,args.p_row)};
      if(name==='cos_drop_clips_read_v2') return {data:await read()};
      throw Error('Unexpected RPC');
    },
    storage:{from(bucket){
      assert.equal(bucket,'incident-review');
      return {
        async upload(path,body,{contentType,upsert}) {
          assert.equal(upsert,false);
          await db.query('insert into storage.objects(bucket_id,name,metadata) values ($1,$2,$3)',
            [bucket,path,{size:body.byteLength,mimetype:contentType}]);
          return {data:{path}};
        },
        async createSignedUrls(paths,ttl) {
          assert.equal(ttl,3600);
          return {data:paths.map(path=>({path,signedUrl:
            'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/'+bucket+'/'+path+'?token=fixture'}))};
        }
      };
    }},
  };
  const io={
    env:()=> 'fixture',
    avigilonReplay:async job=>{assert.equal(job.recording_token,'channel-3');return '/replay/3';},
    pullClip:async(_,port,path,begin,n)=>{
      assert.equal(port,1654); assert.equal(path,'/replay/3'); assert.equal(n,30);
      return {stopReason:'duration reached',aus:[{key:true},{key:false}],
        sps:Buffer.from('Z0IAH5WoFAFuQA==','base64'),pps:Buffer.from('aM4xUg==','base64'),
        hevc:false,rangeStart:begin,durationSeconds:30};
    },
    toMp4:()=>{const b=Buffer.alloc(1200);b.write('ftyp',4);return b;},
  };
  const done=await runDrop(local,io);
  assert.equal(done.drops?.[0]?.outcome,'pulled');
  assert.deepEqual(await runDrop(local,io),{ok:true,drops:[]});
  const [entry]=parseDrops({drops:await readDropHistory(local)});
  assert.equal(entry.productId,'200');
  assert.equal(entry.verified,true);
  assert.equal(entry.partial,false);
  assert.match(entry.url,/incident-review\/drops\/v2\/2\//);
  assert.equal(await one('select count(*) from incident_review_clips'),1);
});
