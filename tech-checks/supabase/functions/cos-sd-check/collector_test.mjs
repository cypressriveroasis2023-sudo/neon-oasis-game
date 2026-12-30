import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspect,segments,recordingDay,safeFailure} from './collector.ts';
import {dayWindow,judge,judgeRecorder,mailFor} from './rules.ts';
import {reportFor} from './report.ts';
const day='2026-12-19', [b,e]=dayWindow(day);
const paths={DETAIL:'disk',SEARCH:'search',REC_CHANNELS:'cams',recSearch:n=>'cam'+n};
const ok=Data=>({http:200,json:{ResponseCode:0,Data}});
const disk={Status:3,TotalCapacity:970000,RemainCapacity:0};
const def=(p,q)=>{
 if(p==='disk') return ok({LocalHDDList:[disk],SDList:[disk]});
 if(p==='cams') return ok({DeviceInfos:[{ID:1,SerialNumber:'C1'},{ID:2,SerialNumber:'C2'}]});
 const v=new URLSearchParams(q),Begin=Number(v.get('Begin')),End=Number(v.get('End'));
 return ok({RecordInfos:[{Begin,End,RecordType:p==='search'?1:128}]});
};
const inspectWith=(read,rec=true,d=day)=>inspect(read,paths,d,rec,'FIELD',false);
test('a timed-out channel is unknown, never a fabricated day of missing footage',async()=>{
 const read=(p,q)=>p==='cam2'?{http:503}:def(p,q);
 const row=await inspectWith(read);
 assert.equal(row.recorded_s,null);assert.equal(row.gaps,null);assert.equal(row.reached,false);
 assert.deepEqual(row.channels,[{n:1,rec:86400}]);assert.match(row.error,/Cam 2 .*503/);
 await assert.rejects(()=>recordingDay(read,paths,day,true,true),/503/);
});
test('one failed quarter of a day invalidates the day, never counted as a gap',async()=>{
 const row=await inspectWith((p,q)=>p==='search'&&q.includes('Begin='+(b+21600))?{http:200,json:{}}:def(p,q),false);
 assert.equal(row.recorded_s,null);assert.equal(row.verdict,'amber');assert.equal(row.gaps,null);
});
test('only a complete empty result makes a channel zero',async()=>{
 const row=await inspectWith((p,q)=>p==='cam2'?ok({Nums:0}):def(p,q));
 assert.equal(row.verdict,'red');assert.match(row.reason,/Cam 2/);assert.deepEqual(row.gaps,[[b,e,2,2]]);
});
test('valid empty and malformed storage responses have different results',async()=>{
 /* v30: a camera whose card page is malformed or refused is judged on its recordings, never as "no card" */
 const bad=await inspectWith((p,q)=>p==='disk'?ok({}):def(p,q),false);
 assert.equal(bad.storage_unread,true);assert.equal(bad.sd_num,null);assert.match(bad.error,/^Storage/);
 assert.equal(bad.verdict,'green');assert.match(bad.reason,/card details not readable/);
 const refused=await inspectWith((p,q)=>p==='disk'?{http:200,json:{ResponseCode:60003,Data:{}}}:def(p,q),false);
 assert.equal(refused.error,'Storage unreadable (code 60003)');assert.equal(refused.verdict,'green');
 const none=await inspectWith((p,q)=>p==='disk'?{http:200,json:{ResponseCode:5}}:p==='search'?ok({Nums:0}):def(p,q),false);
 assert.equal(none.verdict,'red');assert.match(none.reason,/No recordings listed.*card details not readable/);
 await assert.rejects(()=>inspectWith((p,q)=>p==='disk'?ok({}):def(p,q),true),/Storage/);
 const row=await inspectWith((p,q)=>p==='disk'?ok({SDNum:0}):def(p,q),false);
 assert.equal(row.verdict,'amber');assert.equal(row.recorded_s,86400);
 assert.equal((await inspectWith(def,false)).verdict,'green');
});
test('a truncated page is split and never silently accepted at the limit',async()=>{
 await assert.rejects(()=>segments(()=>ok({RecordInfos:[],Total:12}),'search',false,b,e),/truncated/);
 let first=true;
 const row=await inspectWith((p,q)=>{if(first&&p==='search'){first=false;return ok({RecordInfos:[],Total:30})}return def(p,q)},false);
 assert.equal(row.recorded_s,86400);
});
test('normal and motion intervals form one nonoverlapping timeline',async()=>{
 const row=await inspectWith((p,q)=>{
   const data=def(p,q);
   if(p==='search'){
     const {Begin,End}=data.json.Data.RecordInfos[0];
     return ok({RecordInfos:[{Begin,End:Begin+100,RecordType:1},{Begin:Begin+50,End,RecordType:2}]});
   }
   return data;
 },false);
 assert.equal(row.recorded_s,86400);assert.deepEqual(row.gaps,[]);
});
test('ten cumulative minutes flags both device types on 23/24/25 hour days',async()=>{
 for(const [d,seconds] of [['2026-03-08',82800],[day,86400],['2026-11-01',90000]]){
   for(const rec of [true,false]) assert.equal((await inspectWith(def,rec,d)).recorded_s,seconds);
   for(const n of [599,600,3600]){
     const day_s=seconds,expected=n<600?'green':'amber';
     assert.equal(judge({day_s,reached:true,sd_num:1,sd_status:3,recorded_s:seconds-n}).verdict,expected);
     assert.equal(judgeRecorder({day_s,hdd_num:1,hdd_status:3,chans:[{n:2,rec:seconds-n}]}).verdict,expected);
   }
 }
});
const target={camera_device_id:1,unit_key:'Sample',camera:'Cam 1',placement:'FIELD',kind:'camera',host:'PRIVATE',product:'A1',serial:'TEST-SERIAL',audit:{serial:'TEST-SERIAL',product:'A1'}};
const saved={unit:'Sample',camera:'Cam 1',placement:'FIELD',id:1,verdict:'green',sdNum:1,sdStatus:3,totalMb:987654,recordedS:86400,reached:true};
const review=(changes={},t={},d=day)=>reportFor({day:d,cameras:[{...saved,...changes}]},[{...target,...t}]);
test('report rechecks old greens, handles missing checks and excludes shop',()=>{
 const x=review({recordedS:85500,cause:'battery',todo:'format it',found:'battery dead'}).cameras[0];
 assert.equal(x.verdict,'amber');assert.match(x.reason,/15 min missing/);assert.doesNotMatch(JSON.stringify(x),/battery dead|format it|TEST-SERIAL|PRIVATE/);
 const r=reportFor({day,cameras:[]},[target,{...target,camera_device_id:2,placement:'SHOP'}]);
 assert.equal(r.counts.grey,1);assert.equal(r.counts.field,1);assert.equal(r.counts.notChecked,1);assert.equal(r.counts.green,0);
 assert.match(mailFor(r,[]).subject,/INCOMPLETE/);
});
test('old zeroes, stale feed, identity drift and missing reads cannot authorize a service call',()=>{
 for (const result of [review({recordedS:0},{audit:null}),review({reached:false,error:'timed out'},{provider:'offline',seen_at:'2025-12-19'}),review({},{serial:'different'}),review({},{hold:'Placement needs verification'}),review({recordedS:null})]) {
   assert.equal(result.counts.unverified,1);assert.equal(result.cameras[0].verdict,'amber');assert.equal(result.cameras[0].recordedS,null);
 }
});
test('known empty channel is not buried when a different channel is unreadable',()=>{
 const x=review({reached:false,error:'Cam 1 · Record search HTTP 500',recordedS:null},{kind:'recorder',audit:{...target.audit,channels:[{n:2,rec:0}]}}).cameras[0];
 assert.equal(x.verdict,'red');assert.match(x.reason,/Cam 2.*Cam 1/);assert.equal(x.recordedS,null);
});
test('sampled short retention stays informational, never erases a gap or drive warning',()=>{
 assert.equal(review({daysHeld:4}).cameras[0].verdict,'green');
 assert.equal(review({daysHeld:4,sdStatus:5}).cameras[0].verdict,'amber');
 assert.equal(review({daysHeld:4,recordedS:84000}).cameras[0].verdict,'amber');
});
test('safe failure text omits addresses, tokens and arbitrary camera errors',()=>{
 assert.equal(safeFailure(new Error('error sending request to http://example.invalid?key=secret')),'Connection interrupted');
 assert.equal(safeFailure(new Error('Device serial mismatch')),'Device serial mismatch');
});
test('an access refusal names the affected recorder channels and keeps duration unknown',()=>{
 const x=review({reached:false,recordedS:null,error:'Cam 3, 4 · Record search HTTP 401'},{kind:'recorder',audit:{...target.audit,channels:[{n:1,rec:86400},{n:2,rec:86399}]}}).cameras[0];
 assert.equal(x.verdict,'login');assert.match(x.reason,/Cam 3, 4/);assert.equal(x.recordedS,null);assert.match(x.todo,/permissions/);
});
