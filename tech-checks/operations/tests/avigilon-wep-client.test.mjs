// The WEP client on the unit card (wepClient.ts): pilot list, sign-in rules, read-only calls, camera ids, media checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const load=(s,deps)=>{
  const r=ts.transpileModule(s,{reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
  assert.equal((r.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
  const o={exports:{}};new Function('exports','require','module',r.outputText)(o.exports,deps,o);return o.exports;
};
const auth=load(read('../../supabase/functions/cos-camera-wall/wepAuthorization.ts'),()=>{throw Error('no import')});
const src=read('../../supabase/functions/cos-camera-wall/wepClient.ts');
const wep=load(src,p=>{if(p==='./wepAuthorization.ts')return auth;throw Error('unexpected import '+p)});
const ENV={AVIGILON_WEP_USER_NONCE:'synthnonce',AVIGILON_WEP_USER_KEY:'synthkey0123456789',avigilon_username:'synth-user',avigilon_password:'pw-one',avigilon_password_2:'pw-two'};
const creds=()=>wep.wepCreds(n=>ENV[n]);
const CAMS=[{id:'CamAAAAAAAA1',name:'166 - Camera 1',connectionState:'CONNECTED',active:true,model:'M'},{id:'CamBBBBBBBB2',name:'166 - Camera 2',connectionState:'CONNECTED',active:true,model:'M'}];
const mp4=(frags)=>{const box=(t,n)=>{const b=new Uint8Array(n);new DataView(b.buffer).setUint32(0,n);b.set(new TextEncoder().encode(t),4);return b};
  const parts=[box('ftyp',28),box('moov',800)];for(let i=0;i<frags;i++){parts.push(box('moof',100),box('mdat',600))}
  const n=parts.reduce((a,p)=>a+p.length,0),u=new Uint8Array(n);let o=0;for(const p of parts){u.set(p,o);o+=p.length}return u};
const json=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json'}});
function recorder({login=[{s:200,ok:true}],media}={}){
  const calls=[];let li=0;
  const f=async(url,init={})=>{const u=new URL(url);calls.push({path:u.pathname.replace('/mt/api/rest/v1',''),q:u.search,method:init.method||'GET',body:init.body,init});
    const p=u.pathname.replace('/mt/api/rest/v1','');
    if(p==='/login'){const l=login[Math.min(li++,login.length-1)];return l.ok?json({status:'success',result:{session:'sess'}}):json({status:'error',message:l.msg||'Invalid username or password'},l.s)}
    if(p==='/logout')return json({status:'success'});
    if(p==='/cameras')return json({status:'success',result:{cameras:CAMS}});
    if(p==='/timeline')return json({status:'success',result:{timelines:[{cameraId:CAMS[0].id,record:[{start:'2026-12-07T14:45:00.000Z',end:'2026-12-30T19:55:00.000Z'}],motion:[]}]}});
    if(p==='/health')return new Response('GOOD');
    if(p==='/server/ids')return json({status:'success',result:{servers:[{id:'srv1',name:'Sniper 166'}]}});
    if(p==='/events/search')return json({status:'success',result:{events:[{cameraId:CAMS[1].id,timestamp:'2026-12-30T14:00:34.357Z',recordTriggerParams:{}}]}});
    if(p==='/media')return media?media(u):new Response(new Uint8Array([0xff,0xd8,1,2,3]),{headers:{'content-type':'image/jpeg'}});
    return new Response('nope',{status:404})};
  return {conn:{host:'203.0.113.9',client:{tag:'cos-ca'},fetch:f},calls};
}
const NOW=Date.parse('2026-12-30T20:00:00Z');

test('only the pilot recorder, and only bare secrets, are accepted',()=>{
  assert.equal(wep.wepPilotUnit('sniper 166'),'SNIPER 166');assert.equal(wep.wepPilotUnit('Sniper-166'),'SNIPER 166');assert.equal(wep.wepPilotUnit('SNIPER 167'),null);
  assert.ok(creds());assert.equal(wep.wepCreds(n=>({...ENV,AVIGILON_WEP_USER_NONCE:'User Nonce: x'})[n]),null);
  assert.equal(wep.wepCreds(n=>({...ENV,avigilon_username:''})[n]),null);
});

test('reads only: login and logout are the only POSTs, every call uses the pinned client and refuses redirects',async()=>{
  const {conn,calls}=recorder();
  const r=await wep.wepRun('cameras',{},conn,creds(),NOW);
  assert.equal(r.status,200);assert.equal(r.json.cameras.length,2);assert.equal(r.json.cameras[0].recordedFrom,'2026-12-07T14:45:00.000Z');assert.equal(r.json.recorder,'GOOD');
  assert.deepEqual(calls.filter(c=>c.method==='POST').map(c=>c.path),['/login','/logout']);
  assert.ok(calls.every(c=>c.init.client?.tag==='cos-ca'&&c.init.redirect==='error'));
  assert.ok(!/unsafelyIgnoreCertificateErrors|rejectUnauthorized|InsecureSkipVerify/.test(src));
  for(const bad of ['PUT','DELETE','/commands','/settings','/reboot','/poe','/recording/'])assert.ok(!src.includes(`'${bad}`)&&!src.includes('`'+bad),bad);
});

test('the sign-in token is nonce:unix-seconds:sha256 and the password is never echoed back',async()=>{
  const {conn,calls}=recorder({login:[{s:401,ok:false},{s:401,ok:false}]});
  const r=await wep.wepRun('cameras',{},conn,creds(),NOW);
  assert.equal(r.status,502);assert.ok(!JSON.stringify(r).includes('pw-'));
  const logins=calls.filter(c=>c.path==='/login');assert.equal(logins.length,2,'one try per saved password, no more');
  const tok=JSON.parse(logins[0].body).authorizationToken;assert.match(tok,/^synthnonce:\d{10}:[0-9a-f]{64}$/);
});

test('a refusal that is not about the password stops after one try',async()=>{
  const {conn,calls}=recorder({login:[{s:400,ok:false,msg:'authorizationToken length must be less than or equal to 128'}]});
  const r=await wep.wepRun('cameras',{},conn,creds(),NOW);
  assert.equal(r.status,502);assert.equal(calls.filter(c=>c.path==='/login').length,1);
});

test('media only for a camera this recorder lists, and logout always runs',async()=>{
  const {conn,calls}=recorder();
  const bad=await wep.wepRun('snapshot',{camera:'SomethingElse99'},conn,creds(),NOW);
  assert.equal(bad.status,400);assert.equal(calls.at(-1).path,'/logout');
  const ok=await wep.wepRun('snapshot',{camera:CAMS[0].id},conn,creds(),NOW);
  assert.equal(ok.status,200);assert.equal(ok.media.type,'image/jpeg');assert.equal(ok.media.meta.camera,'166 - Camera 1');
});

test('a recorded clip asks high quality for the clamped length, and says when only one picture came back',async()=>{
  let asked=null;
  const {conn}=recorder({media:u=>{asked=u.searchParams;return new Response(mp4(1),{headers:{'content-type':'video/mp4'}})}});
  const at='2026-12-30T18:00:00.000Z';
  const r=await wep.wepRun('clip',{camera:CAMS[1].id,at,seconds:999},conn,creds(),NOW);
  assert.equal(r.status,200);assert.equal(asked.get('range'),'PT30S');assert.equal(asked.get('quality'),'high');assert.equal(asked.get('t'),at);
  assert.equal(r.media.meta.singlePicture,true);
  assert.equal((await wep.wepRun('clip',{camera:CAMS[1].id,at:'2026-12-30T19:59:50Z'},conn,creds(),NOW)).status,400,'too close to now');
  assert.equal((await wep.wepRun('clip',{camera:CAMS[1].id,at:'2026-10-01T00:00:00Z'},conn,creds(),NOW)).status,400,'older than 30 days');
});

test('live video is read for a few seconds and then cut, since the stream never ends',async()=>{
  const body=new ReadableStream({start(c){c.enqueue(mp4(2))},pull(){return new Promise(()=>{})}});
  const {conn}=recorder({media:u=>{assert.equal(u.searchParams.get('t'),'live');return new Response(body,{headers:{'content-type':'video/mp4'}})}});
  const t0=Date.now();const r=await wep.wepRun('live',{camera:CAMS[0].id},conn,creds(),NOW);
  assert.equal(r.status,200);assert.equal(r.media.meta.fragments,2);assert.ok(Date.now()-t0<10000);
});

test('events need the server id and name the camera',async()=>{
  const {conn,calls}=recorder();
  const r=await wep.wepRun('events',{},conn,creds(),NOW);
  assert.equal(r.status,200);assert.equal(r.json.events[0].camera,'166 - Camera 2');assert.equal(r.json.events[0].kind,'Recording');
  assert.match(calls.find(c=>c.path==='/events/search').q,/serverId=srv1/);
});
