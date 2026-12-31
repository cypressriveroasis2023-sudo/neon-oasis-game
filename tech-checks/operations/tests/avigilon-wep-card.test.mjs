// Recorder video on the unit card: words per camera, the pilot list, and the phone client (nothing kept, Owner/IT token only).
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const load=async entry=>{const r=await build({entryPoints:[new URL(entry,import.meta.url).pathname],bundle:true,write:false,format:'esm',platform:'neutral',logLevel:'silent'});
  return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64'));};
const card=await load('../src/cosBoard/boardWep.ts');
const client=await load('../src/avigilonWep.ts');
const NOW=Date.parse('2026-12-30T20:00:00Z');
test('camera words: connected, recorded range, and a camera that stopped recording',()=>{
  const ok=card.wepCamWords({state:'CONNECTED',active:true,recordedFrom:'2026-12-07T14:45:00Z',recordedTo:'2026-12-30T19:55:00Z',motion:[{},{}]},NOW);
  assert.equal(ok.ok,true);assert.equal(ok.state,'Connected');assert.match(ok.rec,/^Recorded from Dec 7 to now · motion 2 times in 24 h$/);
  const old=card.wepCamWords({state:'DISCONNECTED',active:true,recordedFrom:'2026-12-07T14:45:00Z',recordedTo:'2026-12-29T10:00:00Z',motion:[]},NOW);
  assert.equal(old.ok,false);assert.equal(old.state,'Disconnected');assert.doesNotMatch(old.rec,/to now/);
  assert.match(card.wepCamWords({state:'CONNECTED',active:true,recordedFrom:null},NOW).rec,/No recording/);
});
test('only the pilot unit shows the section',()=>{
  assert.equal(client.wepCardUnit('SNIPER 166'),true);assert.equal(client.wepCardUnit('Sniper-166'),true);assert.equal(client.wepCardUnit('SNIPER 167'),false);
});
test('client: sends the person\'s token, keeps media as a blob URL only, shows the server\'s words on a refusal',async()=>{
  const seen=[];
  const fake=async(url,init)=>{seen.push({url,init});const b=JSON.parse(init.body);
    if(b.op==='snapshot')return new Response(new Uint8Array([0xff,0xd8,1]),{headers:{'content-type':'image/jpeg','x-wep':JSON.stringify({camera:'Cam 1',at:'2026-12-30T19:00:00Z'})}});
    return new Response(JSON.stringify({ok:false,error:'This unit is not set up for the Avigilon Web Endpoint yet.'}),{status:404,headers:{'content-type':'application/json'}});};
  globalThis.URL.createObjectURL ??= ()=> 'blob:test';
  const m=await client.wepMedia('SNIPER 166','snapshot','CamAAAAAAAA1',{},fake,'tok');
  assert.equal(m.ok,true);assert.equal(m.meta.camera,'Cam 1');assert.match(m.url,/^blob:/);
  assert.equal(seen[0].init.headers.Authorization,'Bearer tok');assert.match(seen[0].url,/cos-camera-wall\?forceFunctionRegion=us-east-1$/);
  assert.equal(JSON.parse(seen[0].init.body).action,'wep');
  const c=await client.wepCameras('SNIPER 167',fake,'tok');assert.equal(c.ok,false);assert.match(c.message,/not set up/);
  assert.equal((await client.wepCameras('SNIPER 166',fake,null)).ok,false);
});
test('every Avigilon unit gets the section; others do not',()=>{
  assert.equal(card.wepCardOn({k:'SNIPER 193',u:{s:'a'}}),true);assert.equal(card.wepCardOn({k:'CAMV 008',u:{s:'a'}}),true);
  assert.equal(card.wepCardOn({k:'SPOTTER 250',u:{s:'v'}}),false);assert.equal(card.wepCardOn({k:'SNIPER 166'}),true);assert.equal(card.wepCardOn(null),false);
});
test('turn on client: a 404 means not set up; Turn on asks for wep_pin, never a dry run, and shows the server\'s reason',async()=>{
  const seen=[];let pass=false;
  const fake=async(url,init)=>{const b=JSON.parse(init.body);seen.push(b);
    if(b.op==='cameras')return new Response(JSON.stringify({ok:false,error:'This unit is not set up for the Avigilon Web Endpoint yet.'}),{status:404,headers:{'content-type':'application/json'}});
    if(b.action==='wep_pin')return pass
      ?new Response(JSON.stringify({ok:true,unit:'SNIPER 193',fingerprint:'ab'.repeat(32),health:'GOOD',replaced:false}),{headers:{'content-type':'application/json'}})
      :new Response(JSON.stringify({ok:false,unit:'SNIPER 193',error:'This recorder is still on COS\'s certificate. Put its factory certificate back on first.'}),{status:409,headers:{'content-type':'application/json'}});
    return new Response('{}',{status:400});};
  const c=await client.wepCameras('SNIPER 193',fake,'tok');assert.equal(c.ok,false);assert.equal(c.notSetUp,true);
  const no=await client.wepTurnOn('SNIPER 193',fake,'tok');assert.equal(no.ok,false);assert.match(no.message,/factory certificate/);
  assert.deepEqual(seen.at(-1),{action:'wep_pin',unit:'SNIPER 193'});
  pass=true;const yes=await client.wepTurnOn('SNIPER 193',fake,'tok');assert.equal(yes.ok,true);assert.equal(yes.health,'GOOD');assert.equal('fingerprint' in yes,false);
  const dry=await client.wepTurnOn('SNIPER 193',async()=>new Response(JSON.stringify({ok:true,dry:true,unit:'SNIPER 193',health:'GOOD'}),{headers:{'content-type':'application/json'}}),'tok');
  assert.equal(dry.ok,false);
  assert.equal((await client.wepTurnOn('SNIPER 193',fake,null)).ok,false);
  for(const gone of ['wepCertInfo','wepCertSign','wepCertCheck'])assert.equal(gone in client,false,gone);
});
