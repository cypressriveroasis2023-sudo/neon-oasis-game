import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import * as A from './holiday-shop058-adapter.ts';
import * as N from './holiday-native-transaction.ts';
import * as M from '../cos-match-watchful/match.ts';
import * as W from './holiday-approved-window.ts';
import {SHOP058_STORE_SQL,SqlShop058Store} from './holiday-shop058-store.ts';
const require=createRequire(new URL('../../../operations/package.json',import.meta.url));
const {PGlite}=require('@electric-sql/pglite');
const c=structuredClone,S=N.SHOP058;
const request={runId:'7b625917-2c91-4569-8c98-ff9267c91f3b',product:S.product,unit:S.unit,cameraIds:[39,38,37],project:S.project,zone:S.zone,
  startLocal:'2026-12-23T14:00:00',endLocal:'2026-12-23T14:30:00'};
const start=W.instant(request.startLocal,S.zone),end=W.instant(request.endLocal,S.zone);
const normal=Object.fromEntries(Array.from({length:7},(_,d)=>[String(d),d===0||d===6?['00:00:00-23:59:59']:['00:00:00-05:00:00','21:00:00-23:59:59']]));
const all=Object.fromEntries(Array.from({length:7},(_,d)=>[String(d),['00:00:00-23:59:59']]));
const week=()=>({Enabled:1,Num:7,Days:Array.from({length:7},(_,i)=>{const slots=normal[String((i+1)%7)].map(t=>{const [Begin,End]=t.split('-');return {Enabled:1,Begin,End}});while(slots.length<4)slots.push({Enabled:0,Begin:'24:00:00',End:'24:00:00'});return {ID:i+1,Num:4,TimeSectionInfos:slots}})});
const link=()=>({Num:5,Actions:[{ActID:24,Enabled:1,ActParam:{Enabled:1,AudioID:3}},{ActID:25,Enabled:1,ActParam:{Enabled:1,Brightness:50}},{ActID:28,Enabled:1,ActParam:{TimeMode:0,AudioCustomInfo:week()}},{ActID:29,Enabled:1,ActParam:{TimeMode:0,LightCustomInfo:{LightWeekPlanInfo:week()}}},{ActID:4,Enabled:1,ActParam:{Other:17}}]});
const legacy=a=>({DayNum:7,Day:Array.from({length:7},(_,i)=>{const TimeSection=a[String(i)].map(t=>{const [Begin,End]=t.split('-');return {Begin,End}});return {ID:i,SectionNum:TimeSection.length,TimeSection}})});
const binding=id=>({identity:{camera:id,product:S.product,serial:'synthetic-'+id,model:'ALI-PB50-LUAIS',port:1500+id,unit:S.unit},connectionRevision:'rev-'+id});
const snapshot=id=>({identity:binding(id).identity,placement:'SHOP',verified:true,at:start,pages:{intrusionPlan:week(),intrusionLink:link()},legacy:legacy(normal),ruleEnabled:1,disarmMode:0,caps:{IsSupportedAudioAlarm:1,IsSupportedLightAlarm:1}});
const existing={id:'other-nonoverlap',name:'Separate existing event',startDate:'2026-12-24T14:00:00',endDate:'2026-12-24T15:00:00',isEnabled:true,armingEventType:'Armed'};
async function rig(t){
  const db=new PGlite();t.after(async()=>db.close());await db.exec(SHOP058_STORE_SQL);
  let now=start-60_000,ready=true,quiet=true;
  const s=new SqlShop058Store(db,async(id,e)=>ready&&id===request.runId&&e===end);
  const cameras=new Map([39,38,37,40].map(id=>[id,snapshot(id)]));
  const inv={verified:true,product:S.product,unit:S.unit,placement:'SHOP',placementHeld:false,productBindings:[S.product],cameras:[39,38,37,40].map(binding)};
  const cal={verified:true,project:S.project,site:S.site,calendarId:'synthetic-calendar',zone:S.zone,mode:'Test',rawWeek:{original:'synthetic',week:c(normal)},normal:c(normal),events:[c(existing)]};
  const before=c([...cameras.entries()]),originalCal=c(cal),writes=[],reads=[],fault={};
  const transport={
    now:()=>now,quiescent:async()=>quiet,
    inventory:async()=>({...c(inv),at:now}),calendar:async()=>({...c(cal),at:now}),
    camera:async(b,fresh)=>{
      assert.notEqual(b.identity.camera,40);reads.push([b.identity.camera,fresh]);
      const r=c(cameras.get(b.identity.camera));r.at=now;
      if(fault.readMismatch===b.identity.camera&&fresh) r.legacy={DayNum:0,Day:[]};
      return r;
    },
    createEvent:async(expected,event,fence)=>{
      assert(M.same(expected,{...cal,at:now}));await fence();
      assert((await s.load(request.runId)).calendarAttempted);
      writes.push(['create',event.name]);cal.events.push({...c(event),id:'owned-event'});
      if(fault.createLost) throw Error('lost calendar response');
      return 'owned-event';
    },
    removeEvent:async(expected,event,fence)=>{
      assert(M.same(expected,{...cal,at:now}));await fence();
      assert.equal(event.id,'owned-event');assert((await s.load(request.runId)).calendarRemovalAttempted);
      writes.push(['remove',event.id]);cal.events=cal.events.filter(e=>e.id!==event.id);
      if(fault.removeLost) throw Error('lost deletion response');
    },
    writeCamera:async(b,k,expected,target,phase,fence)=>{
      const id=b.identity.camera;assert(S.cameras.includes(id));const camera=cameras.get(id);
      assert(M.same(camera.pages[k],expected));await fence();
      const run=await s.load(request.runId);
      assert((phase==='apply'?run.cameraRecords[id].attempted:run.restoreAttempts[id]).includes(k));
      writes.push([phase,id,k]);camera.pages[k]=c(target);
      if(k==='intrusionPlan') camera.legacy=legacy(phase==='apply'?all:normal);
      if(id===38&&k==='intrusionLink'&&phase==='apply'){
        for(const d of [camera.pages[k].Actions[2].ActParam.AudioCustomInfo.Days[6],camera.pages[k].Actions[3].ActParam.LightCustomInfo.LightWeekPlanInfo.Days[5]]){d.TimeSectionInfos.length=1;d.Num=1;}
      }
      if(fault.cameraLost===id&&phase==='apply'){if(fault.inflight)quiet=false;throw Error('lost camera response');}
    }
  };
  const enable=async(v=true)=>db.query('UPDATE app_private.holiday_shop058_release_draft SET enabled=$1',[v]);
  const get=()=>s.load(request.runId);
  const preview=()=>A.preview(c(request),s,transport);
  const auth=(mutate={})=>({verifyExactApproval:async(id,digest)=>id===request.runId&&digest?{actorId:'synthetic-authenticated-owner',role:'owner',active:true,verified:true,...mutate}:null});
  const queue=async()=>{const p=await preview();await enable();await A.approve(request.runId,p.digest,auth(),s,transport);return p;};
  const tick=phase=>A.tick(request.runId,phase,s,transport);
  return {db,s,transport,inv,cal,cameras,before,originalCal,reads,writes,fault,enable,get,preview,auth,queue,tick,
    at:v=>now=v,ready:v=>ready=v,quiet:v=>quiet=v};
}
test('058 whole-shop durable preview, separate policy, exact auto round-trip, Cam3 padding, release off restore',async t=>{
  const r=await rig(t);const p=await r.preview();
  assert.equal(await r.s.releaseEnabled(),false);assert.equal(r.writes.length,0);
  assert.deepEqual(p.bindings.map(x=>x.identity.camera),[39,38,37]);
  assert.deepEqual((await r.get()).preview,p);
  assert.throws(()=>N.prepare(p.bindings[0].identity,r.cameras.get(39),normal,p.window,start));
  assert.equal(await N.execute(p.prepared[0],{}, {},'apply'),'held');
  await assert.rejects(A.approve(request.runId,p.digest,r.auth(),r.s,r.transport),/disabled/);
  await r.enable();await A.approve(request.runId,p.digest,r.auth(),r.s,r.transport);
  assert.equal(await r.tick('apply'),'held');assert.equal(r.writes.length,0);
  r.at(start); // synthetic clock only
  // Reinstantiate the store: new worker gets the durable database receipt.
  const s2=new SqlShop058Store(r.db,async()=>true);
  assert.equal(await A.tick(request.runId,'apply',s2,r.transport),'active');
  assert.equal((await r.get()).activeAt,start);
  assert.deepEqual(r.writes.filter(x=>x[0]==='apply').map(x=>x[1]),[39,39,38,38,37,37]);
  assert.equal(r.cal.mode,'Test');assert.equal(r.cal.events.length,2);
  r.at(end-1);assert.equal(await r.tick('restore'),'held');
  await r.enable(false);r.at(end);
  assert.equal(await A.tick(request.runId,'restore',s2,r.transport),'restored');
  const done=await r.get();assert.equal(done.restoreStartedAt,end);assert.equal(done.restoredAt,end);
  assert.deepEqual(done.independentRead,{at:end,cameraIds:[39,38,37],calendarExact:true});
  assert.deepEqual([...r.cameras.entries()],r.before);assert.deepEqual(r.cal,r.originalCal);
  assert.equal(done.calendarRemoved,true);assert.deepEqual(done.restoreErrors,[]);
  assert.equal(done.holidayCalendar.mode,'Test');assert.equal(done.normalCalendar.mode,'Test');
  for(const id of S.cameras){assert(done.holidayReads[id].verified);assert(done.normalReads[id].verified);assert.deepEqual(done.normalReads[id].camera.pages,p.prepared.find(x=>x.identity.camera===id).baseline);}
  for(const j of Object.values(done.cameraRecords)){assert.equal(j.applied.length,2);assert.equal(j.restored.length,2);assert.equal(j.error,null);}
  assert.equal(r.reads.some(x=>x[0]===40),false);
});
test('rejects Cam1, incomplete/duplicate cameras, wrong product/site/time window before readings',async t=>{
  const r=await rig(t);
  for(const change of [{cameraIds:[40,38,37]},{cameraIds:[39,38]},{cameraIds:[39,39,37]},
    {product:'2300348'},{unit:'another unit'},{project:'another project'},{zone:'America/New_York'},
    {endLocal:'2026-12-23T15:00:00'},{startLocal:'2026-12-23T13:30:00'}]){
    await assert.rejects(A.preview({...request,...change},r.s,r.transport),/058 HOLD/);
  }
  assert.equal(r.reads.length,0);assert.equal(r.writes.length,0);
});
test('holds stale placement binding, missing identity, duplicate serial, Field or Auto placeholder and conflicts',async t=>{
  const r=await rig(t),originalInv=c(r.inv),originalCal=c(r.cal);
  for(const mutate of [
    ()=>r.inv.placement='FIELD',()=>r.inv.placementHeld=true,()=>r.inv.verified=false,
    ()=>r.inv.productBindings=['2300347','wrong'],()=>r.inv.cameras=r.inv.cameras.filter(c=>c.identity.camera!==38),
    ()=>r.inv.cameras[1].identity.serial=r.inv.cameras[0].identity.serial,
    ()=>r.inv.cameras[1].identity.product='bad',()=>r.inv.cameras[1].connectionRevision='',
    ()=>r.cal.mode='Auto',()=>r.cal.calendarId='',()=>r.cal.site='wrong',
    ()=>r.cal.events.push({...existing,id:'overlapping',startDate:request.startLocal,endDate:request.endLocal}),
  ]){
    Object.assign(r.inv,c(originalInv));Object.assign(r.cal,c(originalCal));mutate();
    await assert.rejects(r.preview(),/058 HOLD/);
  }
  assert.equal(r.writes.length,0);
  Object.assign(r.inv,originalInv);Object.assign(r.cal,originalCal);
  r.cameras.get(38).identity.serial='different';
  await assert.rejects(r.preview(),/HOLD/);
  assert.equal(r.writes.length,0);
});
test('exact owner digest, freshness, independent restore, and immutable CAS',async t=>{
  const r=await rig(t),p=await r.preview();await r.enable();
  for(const m of [{role:'it'},{verified:false},{active:false},{actorId:''}]){
    await assert.rejects(A.approve(request.runId,p.digest,r.auth(m),r.s,r.transport));
  }
  await assert.rejects(A.approve(request.runId,'wrong',r.auth(),r.s,r.transport),/digest/);
  await assert.rejects(A.approve(crypto.randomUUID(),p.digest,r.auth(),r.s,r.transport));
  r.ready(false);await assert.rejects(A.approve(request.runId,p.digest,r.auth(),r.s,r.transport),/restore missing/);
  r.ready(true);await A.approve(request.runId,p.digest,r.auth(),r.s,r.transport);
  const claim=await r.s.claim(request.runId,'apply',start);
  assert(claim);assert.equal(await r.s.claim(request.runId,'restore',start),null);
  claim.run.preview.prepared[0].baseline.intrusionPlan.Enabled=0;
  await assert.rejects(r.s.save(claim),/immutable/);
  await r.s.release(claim);assert.equal(r.writes.length,0);
});
test('changed connection revision or original page or calendar at start prevents any network write',async t=>{
  // Independent scenarios in the same fixture via a locked preview, no writes.
  const r=await rig(t);await r.queue();r.inv.cameras[1].connectionRevision='changed';r.at(start);
  assert.equal(await r.tick('apply'),'held');assert.equal(r.writes.length,0);assert.match((await r.get()).error,/binding/);
});
test('changed calendar during approval interval holds before creating event',async t=>{
  const r=await rig(t);await r.queue();r.cal.rawWeek={other:'changed'};r.at(start);
  assert.equal(await r.tick('apply'),'held');assert.equal(r.writes.length,0);
});
test('changed original page during approval interval holds before creating event',async t=>{
  const r=await rig(t);await r.queue();r.cameras.get(37).pages.intrusionLink.Actions[4].ActParam.Other=99;r.at(start);
  assert.equal(await r.tick('apply'),'held');assert.equal(r.writes.length,0);
});
test('queued release off and restore readiness loss never apply',async t=>{
  const r=await rig(t);await r.queue();r.at(start);await r.enable(false);
  assert.equal(await r.tick('apply'),'held');assert.equal(r.writes.length,0);
  await r.enable();r.ready(false);assert.equal(await r.tick('apply'),'held');assert.equal(r.writes.length,0);
});
test('uncertain calendar create never retried; exact own event discovered and removed independently',async t=>{
  const r=await rig(t);await r.queue();r.at(start);r.fault.createLost=true;
  assert.equal(await r.tick('apply'),'needs_attention');assert.equal((await r.get()).eventId,null);
  assert.equal(await r.tick('apply'),'held');assert.equal(r.writes.length,1);
  await r.enable(false);r.at(end);
  assert.equal(await r.tick('restore'),'needs_attention');
  const done=await r.get();assert.match(done.error,/lost calendar/);assert.equal(done.eventId,'owned-event');
  assert.equal(done.calendarRemoved,true);assert.equal(done.independentRead.calendarExact,true);
  assert.deepEqual(r.cal,r.originalCal);assert.deepEqual([...r.cameras.entries()],r.before);
  assert.equal(r.writes.filter(x=>x[0]==='create').length,1);
});
test('camera response loss stops next cameras, retains audit, independent exact early failure repair never passes',async t=>{
  const r=await rig(t);await r.queue();r.at(start);r.fault.cameraLost=38;
  assert.equal(await r.tick('apply'),'needs_attention');
  const failed=await r.get();assert(failed.cameraRecords[38].error);assert.deepEqual(failed.cameraRecords[38].attempted,['intrusionPlan']);
  assert.equal(r.writes.some(x=>x[0]==='apply'&&x[1]===37),false);
  await r.enable(false);
  assert.equal(await r.tick('restore'),'needs_attention');
  const done=await r.get();assert(done.error);assert(done.restoreStartedAt<end);
  assert.deepEqual(r.cal,r.originalCal);assert.deepEqual([...r.cameras.entries()],r.before);
  assert.equal(done.independentRead.calendarExact,true);assert.equal(done.activeAt,null);
});
test('unknown outstanding request retains lease; no restore or new apply may steal it',async t=>{
  const r=await rig(t);await r.queue();r.at(start);r.fault.cameraLost=39;r.fault.inflight=true;
  assert.equal(await r.tick('apply'),'needs_attention');
  const count=r.writes.length; r.at(end);
  assert.equal(await r.tick('restore'),'held');assert.equal(await r.tick('apply'),'held');assert.equal(r.writes.length,count);
  const row=(await r.db.query('SELECT lease FROM app_private.holiday_shop058_runs_draft')).rows[0];assert(row.lease);
  const uncertain=new SqlShop058Store(r.db,async()=>true,{retireAndVerify:async(id,lease,revision)=>({runId:id,lease,revision,retired:true,quiescent:false,evidenceId:'synthetic-outstanding'})});
  assert.equal(await A.tick(request.runId,'restore',uncertain,r.transport),'held');
  assert.equal(r.writes.length,count);
  // Synthetic external retirement + genuinely settled response proof. Lease
  // transfer is CAS-bound, and the failed trial can never be called a pass.
  r.quiet(true);await r.enable(false);
  const recovered=new SqlShop058Store(r.db,async()=>true,{retireAndVerify:async(id,lease,revision)=>({runId:id,lease,revision,retired:true,quiescent:true,evidenceId:'synthetic-retired-and-settled'})});
  assert.equal(await A.tick(request.runId,'restore',recovered,r.transport),'needs_attention');
  const done=await r.get();assert.equal(done.leaseRecoveries.length,1);assert(done.error);
  assert.deepEqual([...r.cameras.entries()],r.before);assert.deepEqual(r.cal,r.originalCal);
  assert.equal(done.independentRead.calendarExact,true);
});
test('unrelated camera changes never overwritten; own calendar removed without removing unrelated event',async t=>{
  const r=await rig(t);await r.queue();r.at(start);assert.equal(await r.tick('apply'),'active');
  r.cameras.get(38).pages.intrusionLink.Actions[4].ActParam.Other=99;
  r.cal.events.push({...existing,id:'external-new'});r.at(end);
  assert.equal(await r.tick('restore'),'needs_attention');const done=await r.get();
  assert.equal(r.cameras.get(38).pages.intrusionLink.Actions[4].ActParam.Other,99);
  assert(r.cal.events.some(e=>e.id==='external-new'));assert(!r.cal.events.some(e=>e.id==='owned-event'));
  assert(done.restoreErrors.length);assert.equal(done.independentRead,null);
});
test('exact owned calendar payload changed: refuse deletion, report attention',async t=>{
  const r=await rig(t);await r.queue();r.at(start);assert.equal(await r.tick('apply'),'active');
  r.cal.events.find(e=>e.id==='owned-event').armingEventType='Disarmed';r.at(end);
  assert.equal(await r.tick('restore'),'needs_attention');assert(r.cal.events.some(e=>e.id==='owned-event'));
  assert.deepEqual([...r.cameras.entries()],r.before);assert.equal((await r.get()).calendarRemoved,false);
});
test('calendar deletion response loss preserves errors even when actual baseline is back',async t=>{
  const r=await rig(t);await r.queue();r.at(start);assert.equal(await r.tick('apply'),'active');
  r.fault.removeLost=true;r.at(end);
  assert.equal(await r.tick('restore'),'needs_attention');assert.deepEqual(r.cal,r.originalCal);
  const done=await r.get();assert(done.restoreErrors.length);assert.equal(done.independentRead.calendarExact,true);
});
