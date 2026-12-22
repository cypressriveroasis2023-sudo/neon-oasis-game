import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from './holiday-approved-window.ts';
import * as T from './holiday-native-transaction.ts';
import * as M from '../cos-match-watchful/match.ts';
const c=structuredClone,zone='America/Chicago',start=Date.parse('2026-12-25T00:00:00Z'),end=start+37*3600_000;
const approval={project:'project-A',zone,eventId:'evt-A',eventName:'COS Holiday - Christmas',startLocal:'2026-12-24T18:00:00',endLocal:'2026-12-26T07:00:00'};
const event={id:'evt-A',name:approval.eventName,startDate:approval.startLocal+'.000Z',endDate:approval.endLocal+'.000Z',armingEventType:'Armed',isEnabled:true};
const calendar={project:'project-A',zone,at:start,events:[event]};
const window=W.exactWindow(approval,calendar,start);
test('site-local conversion respects DST and rejects gaps/ambiguity',()=>{
  assert.equal(W.instant(approval.startLocal,zone),start);
  assert.equal(W.instant('2026-07-01T18:00:00',zone),Date.parse('2026-07-01T23:00:00Z'));
  assert.equal(W.instant(approval.startLocal,'America/New_York'),start-3600_000);
  for(const s of ['2026-03-08T02:30:00','2026-11-01T01:30:00','2026-02-31T01:00:00']) assert.throws(()=>W.instant(s,zone));
});
test('apply and restore run at boundaries, never early',()=>{
  assert.equal(W.due('apply',start-1,window,false),false);
  assert.equal(W.due('apply',start,window,false),true);
  assert.equal(W.due('apply',end,window,false),false);
  assert.equal(W.due('restore',end-1,window,true),false);
  assert.equal(W.due('restore',end,window,true),true);
  assert.equal(W.due('restore',end+86400000,window,true),true);
  assert.equal(W.due('restore',start,window,true,true),true);
});
test('calendar requires exact Armed event, freshness, correct ID and no overlaps',()=>{
  for(const mutate of [
    r=>r.project='wrong',r=>r.zone='America/New_York',r=>r.at=start-301000,
    r=>r.events[0].id='wrong',r=>r.events[0].armingEventType='Disarmed',
    r=>r.events[0].isEnabled=false,r=>r.events[0].startDate='2026-12-24T17:30:00',
    r=>r.events.push({...r.events[0],id:'other'})
  ]){const r=c(calendar);mutate(r);assert.throws(()=>W.exactWindow(approval,r,start));}
});
const rows={choices:[{unit_key:'U',site_label:'S',choice:'closed_both_holidays'}],siteUnits:[{unit_key:'U',site_label:'S',send_status:'sent'}],sites:[{site_label:'S',watchful_project_id:'P',watchful_timezone:zone,confirmed:true}],schedules:[{site_label:'S',watchful_project_id:'P',time_zone:zone}],windows:[]};
test('standard, custom and whole-break phase selection',()=>{
  let g=W.legacyGates(['U'],rows,'apply_christmas',null).gates.get('U');
  assert.equal(g.start,start);assert(!W.gateDue(g,start-1));assert(W.gateDue(g,start));assert(!W.gateDue(g,end));
  g=W.legacyGates(['U'],rows,'restore_christmas',null).gates.get('U'); assert(!W.gateDue(g,end-1));assert(W.gateDue(g,end));assert(!W.gateDue(g,g.restoreUntil));
  const r=c(rows);r.windows=[{site_label:'S',christmas_start_local:'2026-12-23T00:00:00',newyear_end_local:'2027-01-04T07:00:00'}];
  r.choices[0].choice='closed_whole_break';
  g=W.legacyGates(['U'],r,'apply_christmas',null).gates.get('U');assert.equal(g.start,Date.parse('2026-12-23T06:00:00Z'));assert(g.custom);
  assert.equal(W.legacyGates(['U'],r,'restore_christmas',null).gates.size,0);
  assert.equal(W.legacyGates(['U'],r,'apply_newyear',null).gates.size,0);
  g=W.legacyGates(['U'],r,'restore_newyear',null).gates.get('U');assert.equal(g.end,Date.parse('2027-01-04T13:00:00Z'));assert(g.custom);
});
test('holds nonresponders, duplicate sites, missing or mismatched Watchful mapping',()=>{
  for(const mutate of [r=>r.choices[0].choice='normal',r=>r.siteUnits.push({unit_key:'U',site_label:'other'}),r=>r.sites[0].confirmed=false,r=>r.schedules[0].watchful_project_id='different',r=>r.schedules[0].time_zone='America/New_York',r=>r.windows.push({site_label:'S',christmas_end_local:'2027-01-03T07:00:00'})]){
    const r=c(rows);mutate(r);
    const v=W.legacyGates(['U'],r,'restore_christmas',null);assert.equal(v.gates.size,0);assert.equal(v.held.length,1);
  }
});
const normal=Object.fromEntries(Array.from({length:7},(_,d)=>[String(d),d===0||d===6?['00:00:00-23:59:59']:['00:00:00-05:00:00','21:00:00-23:59:59']]));
const identity={camera:123,product:'example-product',serial:'synthetic-serial',model:'ALI-PB50-LUAIS',port:1500,unit:'example-unit'};
const week=()=>({Enabled:1,Num:7,Days:Array.from({length:7},(_,i)=>{const slots=normal[String((i+1)%7)].map(t=>{const [Begin,End]=t.split('-');return {Enabled:1,Begin,End}});while(slots.length<4)slots.push({Enabled:0,Begin:'24:00:00',End:'24:00:00'});return {ID:i+1,Num:4,TimeSectionInfos:slots}})});
const link=()=>({Num:5,Actions:[{ActID:24,Enabled:1,ActParam:{Enabled:1,AudioID:3}},{ActID:25,Enabled:1,ActParam:{Enabled:1,Brightness:50}},{ActID:28,Enabled:1,ActParam:{TimeMode:0,AudioCustomInfo:week()}},{ActID:29,Enabled:1,ActParam:{TimeMode:0,LightCustomInfo:{LightWeekPlanInfo:week()}}},{ActID:4,Enabled:1,ActParam:{Other:17}}]});
const legacy=a=>({DayNum:7,Day:Array.from({length:7},(_,i)=>{const TimeSection=a[String(i)].map(t=>{const [Begin,End]=t.split('-');return {Begin,End}});return {ID:i,SectionNum:TimeSection.length,TimeSection}})});
const snapshot=()=>({identity:c(identity),placement:'FIELD',verified:true,at:start,pages:{intrusionPlan:week(),intrusionLink:link()},legacy:legacy(normal),ruleEnabled:1,disarmMode:0,caps:{IsSupportedAudioAlarm:1,IsSupportedLightAlarm:1}});
function rig(){
  let now=start,s=snapshot(),p=T.prepare(identity,s,normal,window,now),armed=true,failPage=null,independentMismatch=false;const j={attempted:[],applied:[],restored:[],error:null,restoreErrors:[]},writes=[],journal=[];
  const a={now:()=>now,restoreArmed:async()=>armed,calendarVerified:async()=>true,read:async fresh=>{const r=c(s);r.at=now;if(fresh&&independentMismatch)r.legacy={DayNum:0,Day:[]};return r;},
    persist:async v=>journal.push(c(v)),write:async(k,expected,target,phase)=>{
      assert(M.same(s.pages[k],expected));assert(journal.at(-1).attempted.includes(k));writes.push([phase,k]);s.pages[k]=c(target);
      if(k==='intrusionPlan')s.legacy=legacy(phase==='apply'?p.holiday:p.normal);
      if(k==='intrusionLink'&&phase==='apply'){for(const d of [s.pages[k].Actions[2].ActParam.AudioCustomInfo.Days[6],s.pages[k].Actions[3].ActParam.LightCustomInfo.LightWeekPlanInfo.Days[5]]){d.TimeSectionInfos.length=1;d.Num=1;}}
      if(failPage===k&&phase==='apply')throw Error('lost response after write');}};
  return {p,j,a,writes,journal,s,at:v=>now=v,arm:v=>armed=v,fail:v=>failPage=v,independentFail:()=>independentMismatch=true};
}
test('native and legacy holiday, compacted slots, exact automatic restore',async()=>{
  const r=rig();assert.equal(await T.execute(r.p,r.j,r.a,'apply'),'active');assert.equal(r.writes.length,2);
  r.at(end-1);assert.equal(await T.execute(r.p,r.j,r.a,'restore'),'held');assert.equal(r.writes.length,2);
  r.at(end);assert.equal(await T.execute(r.p,r.j,r.a,'restore'),'restored');
  assert.deepEqual(r.s.pages,r.p.baseline);assert.deepEqual(r.s.legacy,r.p.legacy);
  assert.deepEqual(r.j.restoreErrors,[]);
});
test('missing restore job or wrong FIELD identity refuses any write',async()=>{
  const r=rig();r.arm(false);assert.equal(await T.execute(r.p,r.j,r.a,'apply'),'held');assert.equal(r.writes.length,0);
  const s=snapshot();s.identity.product='other';assert.throws(()=>T.prepare(identity,s,normal,window,start));
  const t=snapshot();t.pages.intrusionLink.Actions[2].Enabled=0;assert.throws(()=>T.prepare(identity,t,normal,window,start));
});
test('lost write response preserves attempt, stops further apply and restores known changed page',async()=>{
  const r=rig();r.fail('intrusionPlan');assert.equal(await T.execute(r.p,r.j,r.a,'apply'),'held');
  assert.deepEqual(r.j.attempted,['intrusionPlan']);assert(r.j.error);assert.equal(r.writes.length,1);
  assert.equal(await T.execute(r.p,r.j,r.a,'apply'),'held');assert.equal(r.writes.length,1);
  assert.equal(await T.execute(r.p,r.j,r.a,'restore'),'restored');assert(r.j.error);assert.deepEqual(r.s.pages,r.p.baseline);
});
test('unrelated manual edit held, never overwritten during restoration',async()=>{
  const r=rig();assert.equal(await T.execute(r.p,r.j,r.a,'apply'),'active');r.s.pages.intrusionLink.Actions[4].ActParam.Other=99;r.at(end);
  assert.equal(await T.execute(r.p,r.j,r.a,'restore'),'held');assert.equal(r.s.pages.intrusionLink.Actions[4].ActParam.Other,99);assert(r.j.restoreErrors.length);
});
test('fresh independent mismatch never reported active',async()=>{
  const r=rig();r.independentFail();assert.equal(await T.execute(r.p,r.j,r.a,'apply'),'held');assert(r.j.error);
});
