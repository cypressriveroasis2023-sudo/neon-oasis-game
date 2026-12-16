// Node 24: node --experimental-transform-types --test drops_test.mjs
// Exercise the actual cron and Owner/IT entry point with isolated doubles.
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

const hooks = registerHooks({
  resolve(id, context, next) {
    const stub = {
      'npm:@supabase/supabase-js@2':'export const createClient = () => globalThis.mockDB',
      'jsr:@std/crypto@1':'export const crypto = globalThis.crypto',
      'npm:mp4-muxer@5':'export class Muxer {} export class ArrayBufferTarget {}',
      'npm:sax@1.6.1':'export default {}',
    }[id];
    if (stub) return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(stub)};
    return next(id,context);
  },
});
let serve;
globalThis.Deno = {env:{ get: ()=>'mock' },serve: fn=>{serve=fn;}};
const { runDrop, readDropHistory } = await import('./drops.ts');
await import('./index.ts');
hooks.deregister();

const cutoff = 1780001000;
const lease = '00000000-1111-4222-8333-444444444444';
const key = 'drops/v2/18/42/'+lease+'.mp4';
const camera = {id:42, lease, camera_device_id:18, dropped_at:new Date(cutoff*1000).toISOString(),
  source:'alibi', channel:0, host:'192.0.3.25', port:1600, hint:1, serial:'TEST01', attempts:1};
const av = {...camera,source:'avigilon',channel:3,login_index:1,recording_token:'r3',rtsp_port:2005};
function make(job=camera) {
  const calls=[], saved=[], uploads=[];
  const db = {
    async rpc(name,args) {
      calls.push(name);
      if(name==='cos_drop_clips_claim_v2') return {data:job};
      if(name==='get_camera_playback_secrets') return {data:[{username:'desk',password:'primary',alt_passwords:['hinted']}]};
      if(name==='cos_drop_clip_save_v2') { saved.push(args.p_row); return {data:true}; }
      throw Error('unexpected RPC');
    },
    storage:{from(bucket) {
      assert.equal(bucket,'incident-review');
      return {upload: async (path,bytes,opts)=>{uploads.push({path,bytes,opts});return {data:{path}};}};
    }},
  };
  const plays=[];
  const io={
    env: k=>({avigilon_username:'av',avigilon_password_2:'approved'})[k],
    alibiRecords:async()=>({window:{begin:cutoff-35,end:cutoff-5}}),
    avigilonReplay:async()=>'/replay/r3',
    pullClip:async(...args)=>{
      plays.push(args);
      return {stopReason:'duration reached',aus:[{key:true},{key:false}],sps:Buffer.from('Z0IAH5WoFAFuQA==','base64'),
        pps:Buffer.from('aM4xUg==','base64'),hevc:false,rangeStart:args[3],durationSeconds:args[4]};
    },
    toMp4:()=>{const mp4=Buffer.alloc(600);mp4.write('ftyp',4);return mp4;},
  };
  return {db,io,calls,saved,plays,uploads,run:()=>runDrop(db,io)};
}

test('a PTZ uses its verified index, hinted login and immutable private object',async()=>{
  const f=make();
  assert.deepEqual(await f.run(),{ok:true,drops:[{id:42,outcome:'pulled'}]});
  assert.deepEqual(f.plays[0].slice(1,7),[1654,'/media/record1',cutoff-35,30,'desk','hinted']);
  assert.equal(f.uploads.length,1);
  assert.deepEqual(f.uploads[0].opts,{contentType:'video/mp4',upsert:false});
  assert.deepEqual(f.saved,[{id:42,lease,state:'pulled',beginUnix:cutoff-35,seconds:30,bytes:600,path:key}]);
});

test('mapped Sniper and CAM V replay uses only the approved recording and stored Avigilon slot',async()=>{
  const f=make(av);
  f.io.alibiRecords=async()=>{throw Error('wrong source');};
  f.io.avigilonReplay=async(t,user,pw)=>{
    assert.deepEqual([t.recording_token,user,pw],['r3','av','approved']);
    return '/replay/3';
  };
  await f.run();
  assert.deepEqual(f.plays[0].slice(1,7),[2005,'/replay/3',cutoff-30,30,'av','approved']);
  assert.equal(f.plays[0][9].onvif,true);
  assert.deepEqual(f.calls,['cos_drop_clips_claim_v2','cos_drop_clip_save_v2']);
  assert.equal(f.saved[0].path,key);
  assert.doesNotMatch(JSON.stringify(f.saved),/approved|192\.0|replay\/3/);
});

test('recorder discovery queues channels, then only the reverified channel may play',async()=>{
  const parent=make({...camera,source:'recorder',port:81});
  parent.io.alibiRecords=async()=>({channels:[{channel:3,serial:'three'}]});
  await parent.run();
  assert.equal(parent.saved[0].state,'expanded');
  assert.equal(parent.plays.length,0);
  const child=make({...camera,source:'recorder',port:81,channel:3,channel_serial:'three'});
  await child.run();
  assert.deepEqual(child.plays[0].slice(1,5),[554,'/c3/b'+(cutoff-35)+'/e'+(cutoff-5)+'/replay/',cutoff-35,30]);
  assert.equal(child.plays[0][9].recorder,true);
});

test('resource failure retries the most recent bounded portion and reports actual duration',async()=>{
  for (const [attempts,n] of [[2,10],[3,5],[4,2]]) {
    const f=make({...camera,attempts,previous:'memory'});
    await f.run();
    assert.deepEqual(f.plays[0].slice(3,5),[cutoff-5-n,n]);
    assert.equal(f.saved[0].seconds,n);
  }
});

test('only complete empty index results are eligible for no_video',async()=>{
  for (const [result,state] of [[{window:null},'no_video'],[{},'failed'],[{window:{begin:cutoff-2,end:cutoff+2}},'failed']]) {
    const f=make();
    f.io.alibiRecords=async()=>result;
    await f.run();
    assert.equal(f.saved[0].state,state);
    assert.equal(f.plays.length,0);
    assert.equal(f.uploads.length,0);
  }
});

test('single picture, corrupt dimensions, transfer and timeline failures never publish',async()=>{
  for (const patch of [{aus:[{key:true}]},{sps:new Uint8Array(1)},{rangeStart:null},{rangeStart:cutoff-2},
      {durationSeconds:0},{durationSeconds:NaN},{stopReason:'PLAY -> 500'},{stopReason:'camera stopped sending'},
      {stopReason:'memory limit'},{stopReason:'PLAY -> 401'}]) {
    const f=make(), play=f.io.pullClip;
    f.io.pullClip=async(...args)=>({...await play(...args),...patch});
    await f.run();
    assert.equal(f.saved[0].state,'failed');
    assert.equal(f.uploads.length,0);
    assert.equal(f.plays.length,1);
    if (patch.stopReason==='memory limit') assert.equal(f.saved[0].code,'memory');
    if (patch.stopReason==='PLAY -> 401') assert.equal(f.saved[0].code,'auth');
  }
});

test('do not try another saved login, private host or picture route on failure',async()=>{
  for (const override of [{host:'127.0.0.1'},{channel:0},{login_index:8},{login_index:0}]) {
    const f=make({...av,...override});
    await f.run();
    assert.equal(f.saved[0].state,'failed');
    assert.equal(f.plays.length,0);
  }
  const f=make(av);
  f.io.avigilonReplay=async()=>{throw Error('private url or secret should not be logged');};
  assert.doesNotMatch(JSON.stringify([await f.run(),f.saved]),/secret|private url/);
  assert.equal(f.saved[0].code,'transfer');
});

test('upload failure, lost claim and database failure cannot report success',async()=>{
  const f=make();
  f.db.storage.from=()=>({upload:async()=>({error:{message:'private location'}})});
  await f.run();
  assert.deepEqual(f.saved[0],{id:42,lease,state:'failed',code:'storage'});
  for(const reply of [{data:false},{error:{}},{data:null}]){
    const g=make();
    const rpc=g.db.rpc;
    g.db.rpc=async(name,args)=>name.endsWith('save_v2')?reply:rpc(name,args);
    assert.deepEqual(await g.run(),{ok:false,error:'save_unconfirmed'});
  }
  const h=make();
  h.db.rpc=async()=>({error:{}});
  assert.deepEqual(await h.run(),{ok:false,error:'claim_failed'});
});

test('only verified job-specific paths and genuine v1 paths are signed',async()=>{
  const row={state:'pulled',id:42,cameraId:18,source:'avigilon',verified:true,seconds:30,path:key};
  const legacy='drops/HELIOS_012/Cam_1/before_1780001000.mp4';
  const signed=[];
  const db={
    rpc:async()=>({data:[row,{...row,id:43,path:key.replace('/42/','/43/'),verified:false},
      {...row,path:'camera-wall/18.mp4'},{...row,path:'desk/a.mp4'},{...row,state:'failed'},
      {id:8,state:'pulled',seconds:20,path:legacy}]}),
    storage:{from:()=>({createSignedUrls:async(keys,ttl)=>{
      signed.push(...keys,ttl);
      return {data:keys.map(path=>({path,signedUrl:'signed/'+path}))};
    }})},
  };
  const rows=await readDropHistory(db);
  assert.deepEqual(signed,[key,legacy,3600]);
  assert.deepEqual(rows.map(r=>r.url),['signed/'+key,null,null,null,null,'signed/'+legacy]);
  assert.equal('path' in rows[0],false);
  assert.equal('source' in rows[5],false);
});

test('cron identity and active Owner/IT authorization still gate writes and history',async t=>{
  const rpc=[];
  globalThis.mockDB={rpc:async name=>{
    rpc.push(name);
    return {data:name==='verify_camera_health_cron_secret'?false:[]};
  }};
  const post=(headers={})=>serve(new Request('https://example.invalid/wall',{method:'POST',headers,
    body:JSON.stringify({action:'drops',host:'attacker.invalid',camera_id:123,lease})}));
  assert.equal((await post()).status,401);
  assert.equal((await post({'x-camera-cron-secret':'invalid'})).status,403);
  assert.deepEqual(rpc,['verify_camera_health_cron_secret']);
  const id='10000000-0000-4000-8000-000000000000';
  let role='service',active=true;
  t.mock.method(globalThis,'fetch',async url=>Response.json(url.includes('auth/v1/user')?{id}:[{user_id:id,role,active}]));
  const read=()=>post({authorization:'Bearer fixture'});
  assert.equal((await read()).status,403);
  role='owner'; active=false;
  assert.equal((await read()).status,403);
  active=true;
  assert.equal((await read()).status,200);
  role='it';
  assert.equal((await read()).status,200);
  assert.deepEqual(rpc.slice(1),['cos_drop_clips_read_v2','cos_drop_clips_read_v2']);
});
