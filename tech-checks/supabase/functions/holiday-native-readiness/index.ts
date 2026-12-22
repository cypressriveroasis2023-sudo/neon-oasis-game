// Isolated December 22 read-only priority preview. No settings PUTs,
// Watchful mutations, scheduling, cache writes, notifications or dispatch.
// The login exchange is the only camera PUT. Exact Field placement was checked
// from the mHelp source outside this function; recheck it before any execution.
import {createClient} from "npm:@supabase/supabase-js@2";
import {login,get,LOGIN,INFO} from "../cos-match-watchful/camera.ts";
import {signIn,armedByDay} from "../cos-match-watchful/watchful.ts";
import * as M from "../cos-match-watchful/match.ts";
import {exactWindow,instant,loadLegacyGates,type Approval} from "../_shared/holiday-approved-window.ts";
import {prepare,type Identity,type Snapshot} from "../_shared/holiday-native-transaction.ts";
const LABEL="christmas_newyear_2026";
const scopes:Record<string,{product:string;cameras:number[]}>={
  "RANGER 004":{product:"2271864",cameras:[86]},
  "SOLARSPOTTER 015":{product:"2250199",cameras:[423,424,425,426]},
  "SOLARSPOTTER 014":{product:"2233381",cameras:[183,184,185,186]},
};
const tenant="fa90f66b-5a94-4dbd-a26e-ff892de0633e",customer="2d635ff8-7d20-40be-a497-be09c7a635ab";
const uuid=(x:unknown)=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const PLAN="/LAPI/V1.0/Channels/0/Smart/IntrusionDetection/WeekPlan",LINK="/LAPI/V1.0/Channels/0/Smart/IntrusionDetection/LinkageActions",
 LEGACY="/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone",RULE="/LAPI/V1.0/Channels/0/Smart/IntrusionDetection/Rule",
 DISARM="/LAPI/V1.0/Channels/0/System/ShieldLinkage",CAPS="/LAPI/V1.0/System/Capabilities";
const readPaths=new Set([INFO,PLAN,LINK,LEGACY,RULE,DISARM,CAPS]);
const safe=(e:unknown)=>String((e as Error)?.message??e).replace(/Bearer\s+\S+|[A-Za-z0-9+/=_-]{48,}/g,"[redacted]").slice(0,220);
function require(x:unknown,why:string):asserts x {if(!x)throw Error(why)}
const eqWeek=(a:any,b:any)=>Array.from({length:7},(_,i)=>{const x=M.watchfulDay(a,i),y=M.watchfulDay(b,i);return x!==null&&y!==null&&M.sameRanges(x,y)}).every(Boolean);
function ipv4(h:unknown):h is string {return typeof h==="string"&&/^\d{1,3}(\.\d{1,3}){3}$/.test(h)&&h.split(".").every(x=>Number(x)<=255)}
async function watchful(a:Approval){
  require(uuid(a.project),"invalid confirmed Watchful project");
  const email=Deno.env.get("WATCHFUL_BOT_EMAIL"),pass=Deno.env.get("WATCHFUL_BOT_PASSWORD");require(email&&pass,"Watchful credentials unavailable");
  const token=await signIn(email,pass);
  const read=async(path:string)=>{
    const r=await fetch("https://api.admin.watchful.cloud/"+path,{method:"GET",headers:{Authorization:"Bearer "+token,"X-Tenant-Id":tenant,Accept:"application/json"},redirect:"manual",signal:AbortSignal.timeout(15000)});
    require(r.ok,"Watchful read failed HTTP "+r.status);
    const j=await r.json();require(j&&j.success!==false,"Watchful read not confirmed");return j;
  };
  const p=(await read("Customer/"+customer+"/project/"+a.project)).project;
  require(p?.id===a.project&&p.timeZone===a.zone&&!p.archivedAt,"current exact Watchful site not verified");
  const armed=armedByDay(p.schedule);require(armed,"normal weekly schedule unreadable");
  const c=await read("Calendar/"+a.project+"/calendar");require(uuid(c.calendarId),"calendar identity unverified");
  const ev=await read("Calendar/"+c.calendarId+"/events");require(Array.isArray(ev.calendarEvents),"calendar events unreadable");
  const observed=Date.now();
  const normalized=ev.calendarEvents.map((e:any)=>({...e,id:String(e.id??e.calendarEventId??"")}));
  const assumed={start:instant(a.startLocal,a.zone),end:instant(a.endLocal,a.zone),eventId:a.eventId,project:a.project,zone:a.zone};
  let verified=true,problem:string|null=null,window=assumed;
  try{window=exactWindow(a,{project:p.id,zone:p.timeZone,at:observed,events:normalized},observed);}catch(e){verified=false;problem=safe(e);}
  const conflicts=normalized.flatMap((e:any)=>{
    if(e.id===a.eventId||e.isEnabled===false)return [];
    let kind="invalid timestamp";try{const from=instant(e.startDate,a.zone),to=instant(e.endDate,a.zone);if(to>from&&!(from<assumed.end&&to>assumed.start))return [];kind=to>from?"overlap":"invalid range";}catch{}
    return [{kind,name:String(e.name??"unreported").slice(0,100),type:String(e.armingEventType??"unreported"),start:e.startDate??null,end:e.endDate??null,enabled:e.isEnabled??null}];
  });
  const own=normalized.filter((e:any)=>e.id===a.eventId).map((e:any)=>({type:e.armingEventType,start:e.startDate,end:e.endDate,enabled:e.isEnabled,name:e.name}));
  return {window,armed,mode:String(p.armProfile??"unreported"),observed,verified,problem,conflicts,own};
}
async function one(db:any,unit:string,id:number,product:string){
  const rows=await db.from("camera_devices").select("id,unit_key,device_name,device_serial,device_model,activation_state,monitoring_enabled,do_not_use,mhelp_product_id,connection_revision").eq("id",id).eq("unit_key",unit).limit(2);
  require(!rows.error&&rows.data?.length===1,"camera record missing or ambiguous");const d=rows.data[0];
  require(d.activation_state==="active"&&d.monitoring_enabled===true&&!d.do_not_use&&d.device_serial&&d.device_model,"camera identity or eligibility unverified");
  const l=await db.rpc("cos_mhelp_unit_links_read");require(!l.error&&Array.isArray(l.data?.unitKeys)&&Array.isArray(l.data?.productIds)&&l.data.unitKeys.length===l.data.productIds.length,"product link list unavailable");
  const ids=new Set(l.data.unitKeys.flatMap((u:string,i:number)=>u.trim().toUpperCase()===unit?[String(l.data.productIds[i])]:[]));
  if(d.mhelp_product_id)ids.add(String(d.mhelp_product_id));
  require(ids.size===1&&ids.has(product),"exact mHelp product binding changed");
  const t=await db.rpc("cos_wall_targets_v1",{p_limit:1,p_camera:id});const tg=t.data?.[0];
  require(!t.error&&t.data?.length===1&&Number(tg?.camera_device_id)===id&&tg.unit_key===unit&&ipv4(tg.host)&&[1400,1500,1600,1700,80,81].includes(Number(tg.port)),"exact camera address unavailable");
  const host=tg.host,port=Number(tg.port);
  const fence=((input:any,init?:RequestInit)=>{
    const u=new URL(typeof input==="string"?input:input.url),method=String(init?.method??"GET").toUpperCase();
    require(u.protocol==="http:"&&u.hostname===host&&Number(u.port||80)===port&&
      (method==="PUT"&&u.pathname===LOGIN||method==="GET"&&readPaths.has(u.pathname)),"blocked non-preview camera request");
    return fetch(input,{...init,redirect:"manual"});
  }) as typeof fetch;
  const creds=await db.rpc("get_camera_playback_secrets");const cred=Array.isArray(creds.data)?creds.data[0]:creds.data;
  require(!creds.error&&cred?.username&&cred?.password,"stored camera credential unavailable");
  const session=await login(fence,host,port,cred.username,cred.password);
  const read=async(path:string,optional=false)=>{
    const r=await get(session,path);if(optional&&r.http===200&&Number(r.json?.ResponseCode)!==0)return null;
    require(r.http===200&&Number(r.json?.ResponseCode)===0&&r.json?.Data!=null,"camera read failed: "+path.split("/").pop());return r.json.Data;
  };
  const info=await read(INFO);
  require(String(info.SerialNumber??"").trim()===String(d.device_serial).trim()&&String(info.DeviceModel??"").trim().toUpperCase()===String(d.device_model).trim().toUpperCase(),"live serial/model differs");
  const rule=await read(RULE),disarm=await read(DISARM),caps=await read(CAPS,true);
  const pages={intrusionPlan:await read(PLAN),intrusionLink:await read(LINK)},legacy=await read(LEGACY);
  const identity:Identity={camera:id,unit,product,serial:String(d.device_serial).trim(),model:String(d.device_model).trim(),port};
  // This placement classification was independently checked from mHelp immediately before the bounded preview.
  // This endpoint does not independently prove placement from the underlying private Field roster.
  const snapshot:Snapshot={identity,placement:"FIELD",verified:true,at:Date.now(),pages,legacy,ruleEnabled:rule.Enabled,disarmMode:disarm.Mode,caps};
  return {snapshot,name:d.device_name,firmware:String(info.SoftwareVersion??info.FirmwareVersion??d.device_version??"unreported"),connectionRevision:d.connection_revision};
}
Deno.serve(async(req:Request)=>{
  const reply=(b:unknown,status=200)=>new Response(JSON.stringify(b),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
  if(req.method!=="POST")return reply({error:"POST only"},405);
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  const secret=req.headers.get("x-camera-cron-secret")??"";
  if(!secret)return reply({error:"not authorized"},403);
  const auth=await db.rpc("verify_camera_health_cron_secret",{candidate:secret});
  if(auth.error||auth.data!==true)return reply({error:"not authorized"},403);
  try{
    const b=await req.json();const unit=String(b.unit??""),scope=scopes[unit],id=Number(b.camera);
    require(b.action==="preview"&&scope&&scope.cameras.includes(id)&&Object.keys(b).every(k=>["action","unit","camera"].includes(k)),"exact preview scope only");
    // An exact, approved form choice + confirmed project + current event receipt.
    const choices=await db.from("holiday_schedule_choices").select("choice,approved_at,site_label,responded_at").eq("holiday_label",LABEL).eq("unit_key",unit);
    require(!choices.error&&choices.data?.length===1&&choices.data[0].approved_at&&choices.data[0].responded_at,"approved customer choice unavailable");
    const gate=await loadLegacyGates(db,LABEL,[unit],"apply_christmas",null);const g=gate.gates.get(unit);
    require(g&&choices.data[0].site_label===g.site,"approved timing or confirmed site unavailable");
    const e=await db.from("holiday_watchful_events").select("watchful_event_id,watchful_project_id,start_local,end_local,action,event_name").eq("holiday_label",LABEL).eq("site_label",g.site).eq("event_name",g.name).eq("live",true).order("observed_at",{ascending:false}).order("id",{ascending:false}).limit(1);
    const ev=e.data?.[0];
    require(!e.error&&ev&&["kept","added"].includes(ev.action)&&ev.watchful_project_id===g.project&&ev.watchful_event_id,"current Watchful event receipt unavailable");
    const a:Approval={project:g.project,zone:g.zone,eventId:ev.watchful_event_id,eventName:g.name,startLocal:g.startLocal,endLocal:g.endLocal};
    const w=await watchful(a);
    const saved=await db.from("holiday_watchful_schedules").select("armed_by_day").eq("holiday_label",LABEL).eq("site_label",g.site).limit(2);
    require(!saved.error&&saved.data?.length===1&&eqWeek(saved.data[0].armed_by_day,w.armed),"saved regular week differs from current Watchful week");
    let result:Awaited<ReturnType<typeof one>>;
    try{result=await one(db,unit,id,scope.product);}catch(e){return reply({unit,camera:id,product:scope.product,status:"held",why:safe(e),cameraRead:false,watchful:{verified:w.verified,problem:w.problem,own:w.own,conflicts:w.conflicts,mode:w.mode,startLocal:g.startLocal,endLocal:g.endLocal,zone:g.zone,observed:new Date(w.observed).toISOString()},noSettingsWrites:true,authorization:"preview only"});}
    const s=result.snapshot;
    const checks={intrusionEnabled:M.enabled(s.ruleEnabled)===true,disarmOff:[0,"0"].includes(s.disarmMode as any),intrusionNormal:M.matches("intrusion",s.pages.intrusionPlan,w.armed),legacyNormal:M.legacyMatches(s.legacy,w.armed),warningNormal:M.outputsMatch(s.pages.intrusionLink,w.armed),soundOn:M.warningOn(s.pages.intrusionLink,"sound"),lightOn:M.warningOn(s.pages.intrusionLink,"light")};
    const normalPlan=M.build("intrusion",s.pages.intrusionPlan,w.armed);
    const normalWarnings=M.buildWarningMatch(s.pages.intrusionLink,w.armed,s.identity.model,s.identity.model,s.caps);
    const currentIntrusion=(M.readIntrusionDays(s.pages.intrusionPlan)??[]).map(d=>({day:d.day,time:M.rangeText(d.now)}));
    const proposedNormal={
      intrusion:normalPlan.ok?{supported:true,change:!M.same(normalPlan.data,s.pages.intrusionPlan)}:{supported:false,why:normalPlan.why},
      warnings:normalWarnings.ok?{supported:true,change:!M.same(normalWarnings.data,s.pages.intrusionLink),activate:normalWarnings.activate,unsupported:normalWarnings.unsupported,missing:normalWarnings.missing}:{supported:false,why:normalWarnings.why},
    };
    // Fingerprint only, not a durable restorable baseline.
    const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify({pages:s.pages,legacy:s.legacy}))))).map(x=>x.toString(16).padStart(2,"0")).join("");
    let status="configuration_candidate",why:string|null=null,warnings:string[]=[];
    try{const p=prepare(s.identity,s,w.armed,w.window,Date.now());warnings=p.warnings;}catch(e){status="held";why=safe(e);}
    if(!w.verified||w.mode==="TestMode"||w.mode==="unreported"){status="held";why=[why,w.problem,(w.mode==="TestMode"||w.mode==="unreported")?"field site mode not verified":null].filter(Boolean).join("; ");}
    return reply({unit,camera:id,name:result.name,model:s.identity.model,product:scope.product,firmware:result.firmware,connectionRevision:result.connectionRevision,
      status,why,observed:new Date(s.at).toISOString(),checks,currentIntrusion,proposedNormal,baselineFingerprint:fingerprint,supportedWarnings:warnings,watchful:{verified:w.verified,problem:w.problem,own:w.own,conflicts:w.conflicts,mode:w.mode,startLocal:g.startLocal,endLocal:g.endLocal,zone:g.zone,normalWeek:w.armed,observed:new Date(w.observed).toISOString()},
      noSettingsWrites:true,fieldPlacement:"independently checked outside endpoint",restorationArmed:false,physicalBehavior:"not tested",authorization:"preview only"});
  }catch(e){return reply({status:"held",why:safe(e),noSettingsWrites:true,authorization:"preview only"},409);}
});
