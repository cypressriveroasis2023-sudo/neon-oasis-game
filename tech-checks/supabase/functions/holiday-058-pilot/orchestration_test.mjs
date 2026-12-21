import {stripTypeScriptTypes} from "node:module";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import * as M from "../cos-match-watchful/match.ts";
import * as P from "./plan.ts";
const REALDate=Date, start=REALDate.parse("2026-12-21T23:30:00Z"), end=start+30*60000;
let now=start-6*60000, handler, events=[], restoreReady=true;
class Clock extends REALDate {constructor(...a){super(...(a.length?a:[now]));}static now(){return now;}}
globalThis.Date=Clock;
const clone=structuredClone;
const week=(armed=P.NORMAL)=>({Enabled:1,Num:7,Days:Array.from({length:7},(_,i)=>{const slots=armed[String((i+1)%7)].map(t=>{const [Begin,End]=t.split("-");return {Enabled:1,Begin,End}});while(slots.length<4)slots.push({Enabled:0,Begin:"24:00:00",End:"24:00:00"});return {ID:i+1,Num:4,TimeSectionInfos:slots}})});
const link=()=>({Num:5,Actions:[{ActID:24,Enabled:1,ActParam:{Enabled:1,AudioID:3}},{ActID:25,Enabled:1,ActParam:{Enabled:1,Brightness:50}},{ActID:28,Enabled:1,ActParam:{TimeMode:0,AudioCustomInfo:week()}},{ActID:29,Enabled:1,ActParam:{TimeMode:0,LightCustomInfo:{LightWeekPlanInfo:week()}}},{ActID:4,Enabled:1,ActParam:{Other:17}}]});
const cameras=Object.fromEntries(P.CAMERAS.map(c=>[c.id,{...c,settings:{intrusionPlan:week(),intrusionLink:link()}}]));
const baseline=clone(cameras);
const row={run_id:"058-20261221-1730",start_at:new REALDate(start).toISOString(),end_at:new REALDate(end).toISOString(),phase:"preflight",revision:0,lease_until:"-infinity",evidence:{}};
const db={rpc:async(name,args)=>({data:name==="verify_camera_health_cron_secret"||name==="cos_058_pilot_shop_ok_v1"?true:name==="cos_058_pilot_restore_ready_v1"?restoreReady:name==="cos_wall_targets_v1"?[{camera_device_id:args.p_camera,unit_key:P.UNIT,host:"192.0.2.1",port:cameras[args.p_camera].port}]:name==="get_camera_playback_secrets"?{username:"test",password:"test"}:1,error:null}),from(name){let where={},update=null,lt={};return {select(){return this;},eq(k,v){where[k]=v;return this;},lt(k,v){lt[k]=v;return this;},update(v){update=v;return this;},async maybeSingle(){if(name==="camera_devices"){let c=cameras[where.id];return {data:{id:c.id,unit_key:P.UNIT,device_name:"test",device_model:"ALI-PB50-LUAIS",device_serial:c.serial,activation_state:"active",do_not_use:false}};}if(name!=="holiday_058_shop_pilot")throw Error(name);if(Object.entries(where).some(([k,v])=>row[k]!==v)||Object.entries(lt).some(([k,v])=>row[k]!=="-infinity"&&!(row[k]<v)))return {data:null};if(update)Object.assign(row,clone(update));return {data:clone(row)};}}}};
const LOGIN="/LAPI/V1.0/System/Security/Login",INFO="/LAPI/V1.0/System/DeviceInfo";
const fakeFetch=async(url,init={})=>{const u=new URL(url),m=init.method??"GET";const json=j=>new Response(JSON.stringify(j),{status:200});if(u.hostname==="api.admin.watchful.cloud"){if(u.pathname.includes("/project/"))return json({project:{id:P.PROJECT,name:P.NAME,timeZone:P.ZONE,armProfile:"TestMode",archivedAt:null,monitoringCompanies:[],schedule:{}}});if(u.pathname.endsWith("/calendar"))return json({calendarId:"01a231e7-d1ab-75b6-9e38-83fd4b589e3a"});if(u.pathname.endsWith("/events"))return json({calendarEvents:events});if(u.pathname.endsWith("/create")){events.push({...JSON.parse(init.body),id:"unique-test-event"});return json({success:true})}if(u.pathname.endsWith("/delete")){const target=JSON.parse(init.body);events=events.filter(x=>x.id!==target.id);return json({success:true})}}else if(u.hostname==="192.0.2.1"&&m==="PUT"){const c=Object.values(cameras).find(x=>x.port===+u.port);const key=u.pathname.endsWith("WeekPlan")?"intrusionPlan":"intrusionLink";c.settings[key]=JSON.parse(init.body);return json({ResponseCode:0})}throw Error("unexpected fetch "+url)};
const get=async(s,path)=>{let c=cameras[s.id],data;if(path===INFO)data={SerialNumber:c.serial};else if(path.endsWith("/Rule"))data={Enabled:1};else if(path.endsWith("/ShieldLinkage"))data={Mode:0};else if(path.endsWith("/WeekPlan"))data=c.settings.intrusionPlan;else if(path.endsWith("/LinkageActions"))data=c.settings.intrusionLink;else if(path.endsWith("/IntrosionZone")){const a=M.matches("intrusion",c.settings.intrusionPlan,P.NORMAL)?P.NORMAL:P.ALL_DAY;data={DayNum:7,Day:Array.from({length:7},(_,i)=>{const TimeSection=a[String(i)].map(t=>{const [Begin,End]=t.split("-");return {Begin,End}});return {ID:i,SectionNum:TimeSection.length,TimeSection}})}}else throw Error(path);return {http:200,json:{ResponseCode:0,Data:clone(data)}}};
globalThis.fetch=fakeFetch;
globalThis.Deno={env:{get:()=> "mock"},serve:f=>handler=f};
globalThis.__pilotTest={createClient:()=>db,crypto:{subtle:{digest:async()=>new Uint8Array(16).buffer}},LOGIN,INFO,login:async(f,h,port)=>({f,base:"http://"+h+":"+port,ch:'realm="mock",nonce="mock"',nc:0,u:"test",p:"test",key:"mock",id:Object.values(cameras).find(x=>x.port===port).id}),get,signIn:async()=>"mock",armedByDay:()=>P.NORMAL,M,...P};
let src=readFileSync(new URL("./index.ts",import.meta.url),"utf8").replace(/^import .*;$/gm,"");
const pre="const {createClient,crypto,login,get,LOGIN,INFO,signIn,armedByDay,M,CAMERAS,UNIT,PRODUCT,PROJECT,NAME,ZONE,NORMAL,ALL_DAY,prepare,mutation,pageState}=globalThis.__pilotTest;\n";
new Function(stripTypeScriptTypes(pre+src))();
const tick=async(source="start_cron")=>{const r=await handler(new Request("http://test",{method:"POST",headers:{"x-camera-cron-secret":"mock"},body:JSON.stringify({run_id:row.run_id,action:"tick",source})}));const j=await r.json();assert.equal(r.status,200,JSON.stringify(j));if(j.error)console.log("pilot error",j.error);return j;};
for(let i=0;i<4;i++){now=start-(6-i)*60000;await tick();}
assert.equal(row.phase,"ready",JSON.stringify(row.evidence.error));
now=start;await tick();assert.equal(events.length,1);for(let i=1;i<=3;i++){now=start+i*60000;await tick();}
assert.equal(row.phase,"active",JSON.stringify(row.evidence.error));
for(const c of Object.values(cameras)){assert(M.matches("intrusion",c.settings.intrusionPlan,P.ALL_DAY));assert(M.outputsMatch(c.settings.intrusionLink,P.ALL_DAY));}
for(let i=0;i<4;i++){now=end+i*60000;await tick("restore_cron");}
assert.equal(row.phase,"restored",JSON.stringify(row.evidence));assert.equal(events.length,0);assert.deepEqual(cameras,baseline);
console.log("Mock orchestration passed: 3 exact cameras, one Watchful event, normal → holiday → exact normal; independent restore source.");
