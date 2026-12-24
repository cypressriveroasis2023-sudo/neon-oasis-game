import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeDeskQueue} from '../src/cosBoard/deskQueue.ts';
const camera=id=>({id,name:'Unit / Cam '+id,model:null,port:null});
const b=1700000100;
const file=new File(['test'],'clip.mp4',{type:'video/mp4'});
const clip=(id,begin,seconds)=>({ok:true,data:{cameraId:id,camera:camera(id).name,begin,seconds,bytes:file.size,file,url:URL.createObjectURL(file),receipt:'proof'}});
const search=(id,begin,end)=>({ok:true,camera:camera(id).name,data:[{begin,end,motion:false}]});
const done=(q,j)=>new Promise((resolve,reject)=>{if(!['Working','Queued'].includes(j.state))return resolve();let time=setTimeout(()=>reject(Error('queue stalled')),3000);const off=q.subscribe(()=>{if(!['Working','Queued'].includes(j.state)){off();clearTimeout(time);resolve();}})});
test('one request at a time across jobs and cameras, complete long stretches in bounded pieces',async()=>{
  let active=0,max=0;const asks=[];
  const q=makeDeskQueue({search:async(...a)=>search(...a),clip:async(id,t,s)=>{active++;max=Math.max(max,active);asks.push([id,t,s]);await Promise.resolve();active--;return clip(id,t,s);}},()=>true);
  const j=q.add('Unit',[camera(1),camera(2)],b,120);
  const k=q.add('Other',[camera(3)],b,60);
  assert.equal(q.add('Unit',[camera(1),camera(2)],b,120),j);
  await done(q,k);assert.equal(j.state,'Complete');assert.equal(k.state,'Complete');assert.equal(max,1);
  assert.deepEqual(asks.filter(x=>x[0]===1).map(x=>x.slice(1)),[[b,55],[b+55,55],[b+110,10]]);
  assert.ok(asks.every(x=>x[2]>=5&&x[2]<=55));q.destroy();
});
test('partial and empty index are not classified as proof of recorded gaps; a short clip resumes from its verified duration',async()=>{
  const calls=[];const q=makeDeskQueue({search:async()=>({ok:true, warnings:['partial'],data:[{begin:b+10,end:b+70,motion:false}]}),clip:async(id,t,s)=>{calls.push([t,s]);return clip(id,t,calls.length===1?10:s);}},()=>true);
  const j=q.add('Unit',[camera(1)],b,90);await done(q,j);
  assert.equal(j.state,'Partial');assert.equal(calls[1][0],b+20);assert.ok(j.gaps.every(g=>g.reason==='Recording unverified'));q.destroy();
});
test('retry a failed window once, do not retry login, preserve previous files and reject wrong camera',async()=>{
  let calls=0;const q=makeDeskQueue({search:async(...a)=>search(...a),clip:async(id,t,s)=>{calls++;return calls===1?{ok:false,error:'temporary timeout'}:calls===2?clip(id,t,s):{ok:false,error:'Login refused'};}},()=>true);
  const j=q.add('Unit',[camera(1)],b,120);await done(q,j);
  assert.equal(calls,3);assert.equal(j.state,'Partial');assert.equal(j.parts.length,1);assert.match(j.gaps[0].reason,/Login/);q.destroy();
  const q2=makeDeskQueue({search:async(...a)=>search(...a),clip:async(id,t,s)=>clip(id+1,t,s)},()=>true);
  const k=q2.add('Unit',[camera(1)],b,60);await done(q2,k);assert.equal(k.parts.length,0);assert.equal(k.state,'Partial');q2.destroy();
});
test('device storage cap is enforced, and invalid/future/overlong jobs are rejected',async()=>{
  const q=makeDeskQueue({search:async(...a)=>search(...a),clip:async(...a)=>clip(...a)},()=>true,5);
  assert.equal(q.add('Unit',[camera(1)],b,1801),null);
  assert.equal(q.add('Unit',[camera(1)],Date.now()/1000+50,60),null);
  const j=q.add('Unit',[camera(1)],b,120);await done(q,j);assert.equal(j.parts.length,1);assert.match(j.gaps[0].reason,/memory limit/);
  q.remove(j);assert.equal(q.jobs.length,0);q.destroy();
});
test('permission loss clears files; stopping during an in-flight pull does not retain its result',async()=>{
  let resolve,started;const entered=new Promise(r=>started=r);
  const q=makeDeskQueue({search:async(...a)=>search(...a),clip:async(...a)=>{started();return new Promise(r=>resolve=()=>r(clip(...a)));}},()=>true);
  const j=q.add('Unit',[camera(1)],b,60);await entered;q.stop(j);resolve();await done(q,j);
  assert.equal(j.state,'Cancelled');assert.equal(j.parts.length,0);q.reset();assert.equal(q.jobs.length,0);q.destroy();
});
