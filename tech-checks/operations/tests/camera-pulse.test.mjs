import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergePulses,pulseAnswer,pulseUnit,pulseEndpointConflicts,readPulse,FRAME_TTL,PULSE_TTL} from '../src/cameraPulse.ts';
import * as edgeHelper from '../../supabase/functions/cos-camera-pulse/renewal.ts';
// tsx loads Deno files outside this ESM package through its CommonJS bridge.
const {frameClaimSeconds,noAnswer}=edgeHelper.default ?? edgeHelper;
const now=Date.parse('2026-12-18T16:30:00Z');
const iso=(offset=0)=>new Date(now+offset).toISOString();
const row={id:81,unit:'TEST 121',pid:'121',ip:'203.0.113.11',port:1400,at:iso(),direct:true,frameAt:iso(),star:'offline',misses:0};
const unit={k:row.unit,s:'v',pl:'field',pid:row.pid,ip:row.ip,n:1,on:0,off:1,t:now/1000-60,vd:'down'};
const cam={deviceId:row.id,p:row.port,st:0,name:'Test 1',type:''};
const map=(...rs)=>mergePulses(new Map(),rs,now);
test('an offline provider and a live camera renew before the verified picture expires',()=>{
  // Reproduce Helios 011: a 285-second-old picture at the next direct check.
  for(const age of [0,60_000,120_000,164_999]) assert.equal(frameClaimSeconds(iso(-age),false,now),null);
  for(const age of [165_000,180_000,285_000]) {
    const prior=iso(-age);
    assert.equal(frameClaimSeconds(prior,false,now),165);
    assert.equal(pulseAnswer({...row,frameAt:prior},now).st,1);
  }
  assert.equal(pulseAnswer({...row,frameAt:iso(-FRAME_TTL)},now).st,null);
  assert.equal(frameClaimSeconds(iso(-1000),true,now),15);
  for(const bad of [null,'invalid',iso(5000)]) assert.equal(frameClaimSeconds(bad,false,now),270);
});
test('all three pairs count, preserving the original provider answer and raw feed',()=>{
  for (const r of [row,{...row,star:'online',direct:false},{...row,star:'online',frameAt:null}]){
    const result=pulseUnit(unit,[cam],map(r),now);
    assert.equal(result.unit.vd,'up');
    assert.equal(result.cameras[0].pulse.star,r.star);
    assert.equal(result.cameras[0].pulse.votes,2);
    assert.equal(unit.vd,'down'); assert.equal(cam.st,0);
  }
});
test('older frames, future dates, duplicate identities and signal reuse never authorize a result',()=>{
  assert.equal(pulseAnswer({...row,frameAt:iso(-FRAME_TTL)},now).st,null);
  assert.equal(pulseAnswer({...row,frameAt:iso(10000)},now).st,null);
  assert.equal(pulseAnswer({...row,frameAt:null},now,iso(-9000)).st,null);
  assert.equal(pulseAnswer({...row,frameAt:null},now,iso(0)).st,1);
  assert.equal(pulseUnit(unit,[cam],map(row),now+PULSE_TTL),null);
  assert.equal(map(row,{...row,id:92}).size,0);
  assert.equal(map(row,{...row,port:1500}).size,0);
  for(const diff of [{pid:'312'},{ip:'203.0.113.12'},{unit:'TEST 122'},{id:93},{port:1500}])
    assert.equal(pulseUnit(unit,[cam],map({...row,...diff}),now),null);
  for(const diff of [{x:true},{s:'r'},{s:'a'},{pl:'shop'},{n:2}])
    assert.equal(pulseUnit({...unit,...diff},[cam],map(row),now),null);
});
test('a camera outage requires two real misses and an offline provider reading',()=>{
  const failed={...row,frameAt:null,direct:false,misses:2};
  assert.equal(pulseAnswer(failed,now).st,0);
  for(const change of [{misses:1},{direct:null},{star:'unknown'},{star:'online'},{frameAt:iso()}])
    assert.equal(pulseAnswer({...failed,...change},now).st,null);
  const out=mergePulses(map(row),[{...failed,at:iso(-1000)}],now);
  assert.equal(out.get(row.id).direct,true);
});
test('partial contact stays visible without borrowing proof from a second camera',()=>{
  const another={...row,id:82,port:1500,frameAt:null,direct:false,misses:2};
  const list=[cam,{...cam,p:1500,deviceId:82,name:'Second'}];
  const result=pulseUnit({...unit,n:2},list,map(row,another),now);
  assert.equal(result.unit.vd,'issues');assert.equal(result.unit.on,1);assert.equal(result.unit.off,1);
  assert.equal(result.unit.bad,'Second');
  assert.equal(pulseUnit({...unit,n:2},list,map(another),now).unit.vd,'unknown');
});
test('verified low-port recorder and Ranger work with a unique feed name or ID only',()=>{
  for(const port of [80,81]){
    const r={...row,port,socket:port,name:cam.name};
    assert.equal(pulseUnit(unit,[{...cam,p:undefined,deviceId:undefined}],map(r),now).unit.on,1);
    assert.equal(pulseUnit(unit,[{...cam,p:undefined,deviceId:90}],map(r),now),null);
    assert.equal(pulseUnit(unit,[{...cam,p:undefined,deviceId:undefined,name:'Other'}],map(r),now),null);
  }
});
test('no credentials means no network, background polls read only and explicit checks include the A#',async()=>{
  const sent=[];
  const send=async(_,init)=>{sent.push(JSON.parse(init.body));return Response.json({ok:true,rows:[row]});};
  await assert.rejects(readPulse(undefined,undefined,send,null));
  await readPulse(undefined,undefined,send,'test');
  await readPulse(unit.k,unit.pid,send,'test');
  assert.deepEqual(sent,[{action:'read'},{action:'check',pid:unit.pid,unit:unit.k}]);
});
test('with no Star4Live answer of its own, the minute check takes the board\'s Star4Live reading as the cloud vote', ()=>{
  // 18 Dec 2026 7:20 PM: every minute run had star 'unknown', so cameras that answered directly read Unknown.
  const answered={...row,star:'unknown',frameAt:null,direct:true};
  const fresh={...unit,t:now/1000-60};
  const online=pulseUnit(fresh,[{...cam,st:1}],map(answered),now);
  assert.equal(online.unit.vd,'up');
  assert.equal(online.cameras[0].pulse.star,'online');
  assert.equal(online.cameras[0].pulse.votes,2);
  // The board says offline and the camera answers: one vote each way, so it stays unconfirmed, not up.
  assert.equal(pulseUnit(fresh,[{...cam,st:0}],map(answered),now).unit.vd,'unknown');
  // No board reading either: still unknown, as before.
  assert.equal(pulseUnit(fresh,[{...cam,st:null}],map(answered),now).unit.vd,'unknown');
  // A real Star4Live answer from the minute check is still used when the board reading is older.
  assert.equal(pulseUnit(fresh,[{...cam,st:1}],map({...answered,star:'offline'}),now).cameras[0].pulse.star,'offline');
});
test('no direct answer and the board\'s Star4Live offline reads Down, not Unknown', ()=>{
  const off={...row,star:'unknown',frameAt:null,direct:false,misses:0};
  const fresh={...unit,t:now/1000-60};
  assert.equal(pulseUnit(fresh,[{...cam,st:0}],map(off),now).unit.vd,'down');
  // The board says online but the camera does not answer: a split, left unconfirmed.
  assert.equal(pulseUnit(fresh,[{...cam,st:1}],map(off),now).unit.vd,'unknown');
  // The pulse's own Star4Live answer keeps the two-miss rule.
  assert.equal(pulseUnit(fresh,[{...cam,st:0}],map({...off,star:'offline'}),now).unit.vd,'unknown');
});

test('a site router saying nothing is at the camera address is a miss; a fault on the COS side is not',()=>{
  for(const text of ['Connection refused (os error 111)','Connection timed out (os error 110)','No route to host (os error 113)','Host is unreachable'])
    assert.equal(noAnswer(new Error(text)),true,text);
  for(const text of ['Network is unreachable (os error 101)','Too many open files (os error 24)','Permission denied','operation canceled',''])
    assert.equal(noAnswer(new Error(text)),false,text);
});

test('swap collision includes replacement still in shop and excludes unrelated ports',()=>{
  const old={...unit,k:"SS059",pid:"59"}, replacement={...unit,k:"SS052",pid:"52",pl:"shop"};
  assert.deepEqual([...pulseEndpointConflicts([old,replacement],{SS059:[cam],SS052:[{...cam,deviceId:82,type:"In the shop, not at the site"}]})].sort(),["SS052","SS059"]);
  assert.equal(pulseEndpointConflicts([old,replacement],{SS059:[cam],SS052:[{...cam,deviceId:82,p:1500}]}).size,0);
  assert.equal(pulseEndpointConflicts([old,{...replacement,ip:"203.0.113.12"}],{SS059:[cam],SS052:[cam]}).size,0);
});
test('direct and exact newly captured picture prove video with monitoring offline; stale or failed picture cannot',()=>{
  const directOnly={...row,frameAt:null,star:"offline"};
  assert.equal(pulseAnswer(directOnly,now).st,null);
  assert.equal(pulseAnswer(directOnly,now,iso()).st,1);
  assert.equal(pulseAnswer(directOnly,now,iso(-10)).st,null);
  assert.equal(pulseAnswer({...directOnly,at:iso(-PULSE_TTL)},now,iso()),null);
});
test('partial exact camera recovery updates only that known camera and cannot make the full unit green',()=>{
  const second={...cam,deviceId:82,p:1500,name:"Test 2",st:0};
  const result=pulseUnit({...unit,n:2,off:2},[cam,second],map(row),now);
  assert.equal(result.unit.vd,"issues");
  assert.equal(result.unit.on,1);
  assert.equal(result.unit.off,1);
  assert.equal(result.cameras[1].pulse,undefined);
});
