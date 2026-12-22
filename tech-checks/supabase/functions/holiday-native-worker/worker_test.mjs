// Worker adapter integration test. All external requests are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import * as M from '../cos-match-watchful/match.ts';
import * as W from '../_shared/holiday-approved-window.ts';
import * as T from '../_shared/holiday-native-transaction.ts';
const clone=structuredClone,RealDate=Date,zone='America/Chicago',start=RealDate.parse('2026-12-25T00:00:00Z'),end=RealDate.parse('2026-12-26T13:00:00Z');
const project='00000000-0000-0000-0000-000000000001',calendarId='00000000-0000-0000-0000-000000000002';
const identity={camera:123,product:'synthetic-product',serial:'synthetic-serial',model:'ALI-PB50-LUAIS',port:1500,unit:'U'};
const normal=Object.fromEntries(Array.from({length:7},(_,d)=>[String(d),d===0||d===6?['00:00:00-23:59:59']:['00:00:00-07:00:00','18:00:00-23:59:59']]));
const week=()=>({Enabled:1,Num:7,Days:Array.from({length:7},(_,i)=>{const s=normal[String((i+1)%7)].map(t=>{const [Begin,End]=t.split('-');return {Enabled:1,Begin,End}});while(s.length<4)s.push({Enabled:0,Begin:'24:00:00',End:'24:00:00'});return {ID:i+1,Num:4,TimeSectionInfos:s}})});
const link=()=>({Num:5,Actions:[{ActID:24,Enabled:1,ActParam:{Enabled:1,AudioID:3}},{ActID:25,Enabled:1,ActParam:{Enabled:1,Brightness:50}},{ActID:28,Enabled:1,ActParam:{TimeMode:0,AudioCustomInfo:week()}},{ActID:29,Enabled:1,ActParam:{TimeMode:0,LightCustomInfo:{LightWeekPlanInfo:week()}}},{ActID:4,Enabled:1,ActParam:{Other:17}}]});
const legacy=a=>({DayNum:7,Day:Array.from({length:7},(_,i)=>{const TimeSection=a[String(i)].map(t=>{const [Begin,End]=t.split('-');return {Begin,End}});return {ID:i,SectionNum:TimeSection.length,TimeSection}})});
const approval={project,zone,eventId:'E',eventName:'COS Holiday - Christmas',startLocal:'2026-12-24T18:00:00',endLocal:'2026-12-26T07:00:00',sourceChoiceId:1,sourceApprovedAt:'2026-12-22T00:00:00Z',sourceChoice:'closed_christmas',phaseName:'apply_christmas'};
const event={id:'E',name:approval.eventName,armingEventType:'Armed',isEnabled:true,startDate:approval.startLocal,endDate:approval.endLocal};
const window=W.exactWindow(approval,{project,zone,at:start,events:[event]},start);
let env;
const src=readFileSync(new URL('./index.ts',import.meta.url),'utf8').replace(/^import .*;$/gm,'').replace('export function makeAdapter','function makeAdapter');
function rig(){
 let now=start,armed=true,lease=true,changeConnection=false,changeChoice=false,loseResponse=false,writeCount=0;
 const original={intrusionPlan:week(),intrusionLink:link()},snapshot={identity,placement:'FIELD',verified:true,at:start,pages:clone(original),legacy:legacy(normal),ruleEnabled:1,disarmMode:0,caps:{IsSupportedAudioAlarm:1,IsSupportedLightAlarm:1}};
 const prepared=T.prepare(identity,snapshot,normal,window,start);
 const run={run_id:'00000000-0000-0000-0000-000000000003',revision:1,lease_until:new RealDate(start+180000).toISOString(),holiday_label:'christmas_newyear_2026',unit_key:'U',product_id:identity.product,camera_id:123,site_label:'S',connection_revision:1,approval,approved_by:'00000000-0000-0000-0000-000000000004',approved_at:'2026-12-22T00:00:00Z',prepared,journal:{attempted:[],applied:[],restored:[],error:null,restoreErrors:[]}};
 const receipt=[],writes=[],audit=[];
 const db={async rpc(n,a){
  if(n==='cos_holiday_native_fence_v1')return {data:lease};
  if(n==='cos_holiday_native_restore_ready_v1')return {data:armed};
  if(n==='cos_holiday_native_exact_target_v1')return {data:{...identity,placement:'FIELD',host:'192.0.2.12',name:'synthetic',connectionRevision:changeConnection?2:1}};
  if(n==='get_camera_playback_secrets')return {data:{username:'fake',password:'fake'}};
  if(n==='cos_holiday_native_save_v1'){receipt.push(clone(a.p_journal));return {data:true};}
  if(n==='cos_cam_setting_log_v1'){audit.push(clone(a.p));return {data:true};}
  throw Error(n);
 },from(n){
  const row={holiday_schedule_choices:[{id:1,unit_key:'U',site_label:'S',choice:changeChoice?'normal':'closed_christmas',approved_at:approval.sourceApprovedAt}],holiday_site_units:[{unit_key:'U',site_label:'S',send_status:'sent'}],holiday_watchful_sites:[{site_label:'S',watchful_project_id:project,watchful_timezone:zone,confirmed:true}],holiday_watchful_schedules:[{site_label:'S',watchful_project_id:project,time_zone:zone}],holiday_site_windows:[]}[n];
  if(!row)throw Error(n);let o={select:()=>o,eq:()=>o,limit:()=>o,then:(resolve)=>resolve({data:clone(row)})};return o;
 }};
 const getPage=async(s,path)=>{
  const data=path.endsWith('/DeviceInfo')?{SerialNumber:identity.serial,DeviceModel:identity.model}:path.endsWith('/Rule')?{Enabled:1}:path.endsWith('/ShieldLinkage')?{Mode:0}:path.endsWith('/Capabilities')?snapshot.caps:path.endsWith('/WeekPlan')?snapshot.pages.intrusionPlan:path.endsWith('/LinkageActions')?snapshot.pages.intrusionLink:snapshot.legacy;
  return {http:200,json:{ResponseCode:0,Data:clone(data)}};
 };
 const fakeFetch=async(url,init={})=>{
  const u=new URL(url),json=x=>new Response(JSON.stringify(x),{status:200});
  if(u.hostname==='api.admin.watchful.cloud'){
   assert.equal(init.method,'GET');
   if(u.pathname.includes('/project/'))return json({project:{id:project,timeZone:zone,armProfile:'Auto',schedule:{testWeek:normal}}});
   if(u.pathname.endsWith('/calendar'))return json({calendarId});
   if(u.pathname.endsWith('/events'))return json({calendarEvents:[event]});
  }
  if(u.hostname==='192.0.2.12'&&init.method==='PUT'){
   const k=u.pathname.endsWith('/WeekPlan')?'intrusionPlan':'intrusionLink';
   assert(receipt.at(-1).attempted.includes(k));assert(lease);writeCount++;writes.push(k);snapshot.pages[k]=JSON.parse(init.body);
   if(k==='intrusionPlan')snapshot.legacy=legacy(M.matches('intrusion',snapshot.pages[k],normal)?normal:prepared.holiday);
   if(loseResponse&&writeCount===1)throw Error('lost response after write');
   return json({ResponseCode:0});
  }
  throw Error('unexpected request');
 };
 class Clock extends RealDate{constructor(...a){super(...(a.length?a:[now]));}static now(){return now;}}
 globalThis.Date=Clock;globalThis.fetch=fakeFetch;
 env={db,createClient:()=>db,digestCrypto:{subtle:{digest:async()=>new Uint8Array(16).buffer}},login:async(f,h,port)=>({f,base:'http://'+h+':'+port,ch:'realm="fake",nonce="fake"',nc:0,u:'fake',p:'fake',key:''}),get:getPage,LOGIN:'/LAPI/V1.0/System/Security/Login',INFO:'/LAPI/V1.0/System/DeviceInfo',signIn:async()=> 'fake',armedByDay:s=>s.testWeek,M,exactWindow:W.exactWindow,loadLegacyGates:W.loadLegacyGates,execute:T.execute,Deno:{env:{get:()=> 'fake'},serve:()=>{}}};
 const pre='const {createClient,digestCrypto,login,get,LOGIN,INFO,signIn,armedByDay,M,exactWindow,loadLegacyGates,execute,Deno}=deps;\n';
 const make=new Function('deps',stripTypeScriptTypes(pre+src)+'\nreturn makeAdapter;')(env);
 return {run,original,snapshot,receipt,writes,audit,make:(source)=>make(db,run,source,now+135000),at:v=>{now=v;run.lease_until=new RealDate(v+180000).toISOString();run.revision++;},arm:v=>armed=v,lease:v=>lease=v,connection:()=>changeConnection=true,choice:()=>changeChoice=true,lost:()=>loseResponse=true};
}
const origFetch=globalThis.fetch;
test.afterEach(()=>{globalThis.Date=RealDate;globalThis.fetch=origFetch;});
test('worker adapter runs verified native/legacy apply and exact restore with durable attempts and audit',async()=>{
 const r=rig();assert.equal(await T.execute(r.run.prepared,r.run.journal,r.make('apply'),'apply'),'active');
 assert.equal(r.writes.length,2);assert.equal(r.audit.length,2);
 r.at(end);assert.equal(await T.execute(r.run.prepared,r.run.journal,r.make('restore'),'restore'),'restored');
 assert.deepEqual(r.snapshot.pages,r.original);assert.equal(r.audit.length,4);
});
test('unarmed independent restore prevents any write',async()=>{const r=rig();r.arm(false);assert.equal(await T.execute(r.run.prepared,r.run.journal,r.make('apply'),'apply'),'held');assert.equal(r.writes.length,0);});
test('lost exclusive fence or connection revision blocks the write',async()=>{const r=rig();r.lease(false);assert.equal(await T.execute(r.run.prepared,r.run.journal,r.make('apply'),'apply'),'held');assert.equal(r.writes.length,0);});
test('changed approval blocks apply before camera write',async()=>{const r=rig();r.choice();await assert.rejects(()=>T.execute(r.run.prepared,r.run.journal,r.make('apply'),'apply'),/approved customer choice changed/);assert.equal(r.writes.length,0);});
test('changed exact connection revision holds without writes',async()=>{const r=rig();r.connection();assert.equal(await T.execute(r.run.prepared,r.run.journal,r.make('apply'),'apply'),'held');assert.equal(r.writes.length,0);});
test('lost write response preserves recovery journal, never blindly resends, restores exact original',async()=>{const r=rig();r.lost();assert.equal(await T.execute(r.run.prepared,r.run.journal,r.make('apply'),'apply'),'held');assert.equal(r.writes.length,1);assert(r.run.journal.error);assert.equal(await T.execute(r.run.prepared,r.run.journal,r.make('restore'),'restore'),'restored');assert.deepEqual(r.snapshot.pages,r.original);assert(r.run.journal.error);});
