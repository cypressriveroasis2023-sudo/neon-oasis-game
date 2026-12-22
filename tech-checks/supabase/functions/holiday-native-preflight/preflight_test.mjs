import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import * as M from '../cos-match-watchful/match.ts';
import * as W from '../_shared/holiday-approved-window.ts';
import * as T from '../_shared/holiday-native-transaction.ts';
const zone='America/Chicago',project='00000000-0000-4000-8000-000000000001',calendarId='00000000-0000-4000-8000-000000000002',owner='00000000-0000-4000-8000-000000000003',receipt='00000000-0000-4000-8000-000000000004';
const event={id:'E',name:'COS Holiday - Christmas',armingEventType:'Armed',isEnabled:true,startDate:'2026-12-24T18:00:00.000Z',endDate:'2026-12-26T07:00:00.000Z'};
const now=Date.parse('2026-12-22T18:00:00Z'),normal=Object.fromEntries(Array.from({length:7},(_,d)=>[String(d),d===0||d===6?['00:00:00-23:59:59']:['00:00:00-07:00:00','18:00:00-23:59:59']]));
const week=()=>({Enabled:1,Num:7,Days:Array.from({length:7},(_,i)=>{const s=normal[String((i+1)%7)].map(t=>{const [Begin,End]=t.split('-');return {Enabled:1,Begin,End}});while(s.length<4)s.push({Enabled:0,Begin:'24:00:00',End:'24:00:00'});return {ID:i+1,Num:4,TimeSectionInfos:s}})});
const link=()=>({Num:5,Actions:[{ActID:24,Enabled:1,ActParam:{Enabled:1,AudioID:3}},{ActID:25,Enabled:1,ActParam:{Enabled:1,Brightness:50}},{ActID:28,Enabled:1,ActParam:{TimeMode:0,AudioCustomInfo:week()}},{ActID:29,Enabled:1,ActParam:{TimeMode:0,LightCustomInfo:{LightWeekPlanInfo:week()}}},{ActID:4,Enabled:1,ActParam:{Other:17}}]});
const legacy={DayNum:7,Day:Array.from({length:7},(_,i)=>{const TimeSection=normal[String(i)].map(t=>{const [Begin,End]=t.split('-');return {Begin,End}});return {ID:i,SectionNum:TimeSection.length,TimeSection}})};
const identity={camera:123,product:'1234',serial:'synthetic-serial',model:'ALI-PB50-LUAIS',port:1500,unit:'U'};
const LOGIN='/LAPI/V1.0/System/Security/Login',INFO='/LAPI/V1.0/System/DeviceInfo';
const code=readFileSync(new URL('./index.ts',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
const preview={action:'preview',unit:'U',product:'1234',camera:123,phase:'apply_christmas'};
function rig(opts={}){
 let handler;const calls=[],camera=[],watchful=[];
 const rows={profiles:[{role:opts.role??'owner',active:true,archived_at:null}],holiday_schedule_choices:[{id:1,unit_key:'U',site_label:'S',choice:'closed_christmas',approved_at:'2026-12-22T00:00:00Z',responded_at:'2026-12-21T00:00:00Z'}],holiday_site_units:[{unit_key:'U',site_label:'S',send_status:'sent'}],holiday_watchful_sites:[{site_label:'S',watchful_project_id:project,watchful_timezone:zone,confirmed:true}],holiday_watchful_schedules:[{site_label:'S',watchful_project_id:project,time_zone:zone,armed_by_day:normal}],holiday_site_windows:[],holiday_watchful_events:[{watchful_event_id:'E',watchful_project_id:project,action:'kept'}]};
 const db={auth:{getUser:async token=>({data:{user:token==='owner'?{id:owner}:null}})},from(n){let o={select:()=>o,eq:()=>o,limit:()=>o,order:()=>o,then:r=>r({data:structuredClone(rows[n])})};return o;},async rpc(n,a){calls.push({n,a:structuredClone(a)});
  if(n==='cos_holiday_native_operator_scope_v1')return {data:{unit:a.p_unit,product:'1234',cameras:[{camera:123,eligible:true}],runs:[],release_enabled:false,restore_ready:false}};
  if(n==='cos_holiday_native_exact_target_v1')return {data:opts.moved?null:{...identity,placement:'FIELD',host:'192.0.2.12',connectionRevision:1,name:'Fixture camera'}};
  if(n==='get_camera_playback_secrets')return {data:{username:'fake',password:'fake'}};
  if(n==='cos_holiday_native_preview_save_v1')return {data:{status:'preview_only',preview_id:receipt,digest:'a'.repeat(64)}};
  if(n==='cos_holiday_native_preview_approve_v1')return opts.disabled?{error:{message:'holiday release is not enabled'}}:{data:{status:'queued_not_applied'}};
  throw Error(n);
 }};
 const json=x=>new Response(JSON.stringify(x),{status:200});
 const fakeFetch=async(url,init={})=>{
  const u=new URL(url);if(u.hostname==='api.admin.watchful.cloud'){
   assert.equal(init.method,'GET');watchful.push(u.pathname);
   if(u.pathname.includes('/project/'))return json({project:{id:project,timeZone:zone,armProfile:opts.mode??'Auto',schedule:{testWeek:normal}}});
   if(u.pathname.endsWith('/calendar'))return json({calendarId});
   if(u.pathname.endsWith('/events'))return json({calendarEvents:opts.conflict?[event,{...event,id:'other'}]:[event]});
  }
  if(u.hostname==='192.0.2.12'){
   camera.push([init.method,u.pathname]);assert.ok(init.method==='GET'||init.method==='PUT'&&u.pathname===LOGIN);
   const data=u.pathname===INFO?{SerialNumber:opts.serial??identity.serial,DeviceModel:identity.model}:u.pathname.endsWith('/Rule')?{Enabled:1}:u.pathname.endsWith('/ShieldLinkage')?{Mode:0}:u.pathname.endsWith('/Capabilities')?{IsSupportedAudioAlarm:1,IsSupportedLightAlarm:1}:u.pathname.includes('IntrosionZone')?legacy:u.pathname.endsWith('/WeekPlan')?week():link();
   return json({ResponseCode:0,Data:data});
  }
  throw Error('unexpected network request');
 };
 class Clock extends Date{static now(){return now;}}
 const deps={createClient:()=>db,login:async(f,h,p)=>{await f('http://'+h+':'+p+LOGIN,{method:'PUT'});return {f,base:'http://'+h+':'+p}},
  get:async(s,path)=>{const r=await s.f(s.base+path,{method:'GET'});return {http:r.status,json:await r.json()}},LOGIN,INFO,signIn:async()=> 'fake',armedByDay:s=>s.testWeek,M,exactWindow:W.exactWindow,instant:W.instant,loadLegacyGates:W.loadLegacyGates,prepare:T.prepare,fetch:fakeFetch,Date:Clock,Deno:{env:{get:()=> 'fixture'},serve:fn=>handler=fn}};
 new Function('deps',stripTypeScriptTypes('const {createClient,login,get,LOGIN,INFO,signIn,armedByDay,M,exactWindow,instant,loadLegacyGates,prepare,fetch,Date,Deno}=deps;\n'+code))(deps);
 return {calls,camera,watchful,async call(body=preview,token='owner'){const r=await handler(new Request('https://fixture.invalid',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)}));return {status:r.status,body:await r.json()}}};
}
test('exact live preflight saves full original server-side; no device settings writes',async()=>{const h=rig(),r=await h.call();assert.equal(r.status,200);assert.equal(r.body.status,'preview_only');assert.equal(h.camera.filter(x=>x[0]==='PUT').length,1);const a=h.calls.find(x=>x.n==='cos_holiday_native_preview_save_v1').a;assert.deepEqual(a.p_prepared.baseline,{intrusionPlan:week(),intrusionLink:link()});assert.deepEqual(a.p_prepared.legacy,legacy);assert.equal(a.p_owner,owner);assert.equal(a.p_approval.eventId,'E');assert.equal(h.watchful.length,3);});
test('non-owner and arbitrary scope never access device or Watchful',async()=>{for(const h of [rig({role:'it'}),rig()]){const r=await h.call({...preview,prepared:{}});assert.ok(r.status>=400);assert.equal(h.watchful.length,0);assert.equal(h.camera.length,0);}});
test('conflicting Watchful events, Test Mode, wrong product, and wrong serial do not save preview',async()=>{for(const options of [{conflict:true},{mode:'TestMode'},{moved:true},{serial:'other'}]){const h=rig(options),r=await h.call();assert.equal(r.status,409);assert.ok(!h.calls.some(x=>x.n==='cos_holiday_native_preview_save_v1'));}});
test('approve requires explicit confirmation and only exact receipts; disabled gate remains held',async()=>{const h=rig({disabled:true}),receipts=[{preview_id:receipt,digest:'a'.repeat(64)}];assert.equal((await h.call({action:'approve',receipts})).status,409);assert.equal(h.calls.length,0);const r=await h.call({action:'approve',confirm:true,receipts});assert.equal(r.status,409);assert.equal(h.calls[0].a.p_owner,owner);assert.equal(h.camera.length,0);});

test('operator scope returns only server-derived roster and ledger without any device or Watchful request',async()=>{const h=rig(),r=await h.call({action:'scope',unit:'U'});assert.equal(r.status,200);assert.equal(r.body.product,'1234');assert.deepEqual(h.calls,[{n:'cos_holiday_native_operator_scope_v1',a:{p_owner:owner,p_unit:'U'}}]);assert.equal(h.camera.length,0);assert.equal(h.watchful.length,0);});
test('scope denies nonowner, lowercase/name guess and injected product',async()=>{const h=rig();for(const b of [{action:'scope',unit:'u'},{action:'scope',unit:'U',product:'999'}])assert.equal((await h.call(b)).status,409);assert.equal((await rig({role:'it'}).call({action:'scope',unit:'U'})).status,403);assert.equal(h.calls.length,0);});
