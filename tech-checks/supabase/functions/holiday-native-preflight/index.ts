// Draft generic owner preflight/approval adapter; never deploy before the release review.
import {createClient} from "npm:@supabase/supabase-js@2";
import {login,get,LOGIN,INFO} from "../cos-match-watchful/camera.ts";
import {signIn,armedByDay} from "../cos-match-watchful/watchful.ts";
import * as M from "../cos-match-watchful/match.ts";
import {exactWindow,instant,loadLegacyGates,type Approval} from "../_shared/holiday-approved-window.ts";
import {prepare,type Identity,type Snapshot} from "../_shared/holiday-native-transaction.ts";
const LABEL="christmas_newyear_2026";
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
  require(p?.id===a.project&&p.timeZone===a.zone&&!p.archivedAt&&p.armProfile==="Auto","current exact Watchful Auto site not verified");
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
  // This generic adapter relies on the exact private FIELD roster and product binding, not a name match.
  const t=await db.rpc("cos_holiday_native_exact_target_v1",{p_unit:unit,p_product:product,p_camera:id}),d=t.data;
  require(!t.error&&d&&d.placement==="FIELD"&&Number(d.camera)===id&&d.unit===unit&&d.product===product&&d.serial&&d.model&&ipv4(d.host)&&[1400,1500,1600,1700,80,81].includes(Number(d.port)),"exact current Field camera or address not verified");
  const host=d.host,port=Number(d.port);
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
  require(String(info.SerialNumber??"").trim()===String(d.serial).trim()&&String(info.DeviceModel??"").trim().toUpperCase()===String(d.model).trim().toUpperCase(),"live serial/model differs");
  const rule=await read(RULE),disarm=await read(DISARM),caps=await read(CAPS,true);
  const pages={intrusionPlan:await read(PLAN),intrusionLink:await read(LINK)},legacy=await read(LEGACY);
  const identity:Identity={camera:id,unit,product,serial:String(d.serial).trim(),model:String(d.model).trim(),port};
  const snapshot:Snapshot={identity,placement:"FIELD",verified:true,at:Date.now(),pages,legacy,ruleEnabled:rule.Enabled,disarmMode:disarm.Mode,caps};
  return {snapshot,name:d.name,firmware:String(info.SoftwareVersion??info.FirmwareVersion??"unreported"),connectionRevision:d.connectionRevision};
}
// Candidate endpoint: owner-only. The write-capable worker is separate; this
// endpoint never sends camera settings or Watchful settings and never emails.
const ORIGINS=new Set(["https://cypressriveroasis2023-sudo.github.io","https://cos-vision-integration-preview.pages.dev"]);
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin")??"";
 const headers={"content-type":"application/json","cache-control":"no-store",...(ORIGINS.has(origin)?{"access-control-allow-origin":origin,"access-control-allow-headers":"authorization, apikey, content-type, x-client-info","access-control-allow-methods":"POST, OPTIONS","vary":"Origin"}:{})};
 const reply=(b:unknown,status=200)=>new Response(JSON.stringify(b),{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:ORIGINS.has(origin)?204:403,headers});
 if(req.method!=="POST"||(origin&&!ORIGINS.has(origin)))return reply({error:"not allowed"},403);
 const url=Deno.env.get("SUPABASE_URL")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const db=createClient(url,service,{auth:{persistSession:false}});
 const token=req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
 if(!token)return reply({error:"owner sign-in required"},401);
 const verified=await db.auth.getUser(token),owner=verified.data?.user?.id;
 if(verified.error||!uuid(owner))return reply({error:"owner sign-in required"},401);
 const profile=await db.from("profiles").select("role,active,archived_at").eq("user_id",owner).limit(2);
 if(profile.error||profile.data?.length!==1||profile.data[0].role!=="owner"||profile.data[0].active!==true||profile.data[0].archived_at!=null)return reply({error:"active COS owner only"},403);
 try{
  const b=await req.json();
  if(b?.action==="scope"){
   require(typeof b.unit==="string"&&b.unit.length>0&&b.unit.length<=100&&b.unit===b.unit.trim().toUpperCase()&&Object.keys(b).length===2,"exact campaign unit required");
   const q=await db.rpc("cos_holiday_native_operator_scope_v1",{p_owner:owner,p_unit:b.unit});
   require(!q.error&&q.data?.unit===b.unit,q.error?.message??"current whole-unit scope unavailable");
   return reply({...q.data,noSettingsWrites:true});
  }
  if(b?.action==="approve"){
   require(b.confirm===true&&Array.isArray(b.receipts)&&b.receipts.length>0&&b.receipts.length<=16&&Object.keys(b).every(k=>["action","confirm","receipts"].includes(k)),"explicit owner approval and exact receipt list required");
   require(b.receipts.every((r:any)=>r&&uuid(r.preview_id)&&typeof r.digest==="string"&&/^[a-f0-9]{64}$/.test(r.digest)&&Object.keys(r).length===2),"exact preview IDs and fingerprints required");
   const q=await db.rpc("cos_holiday_native_preview_approve_v1",{p_owner:owner,p_items:b.receipts});
   require(!q.error&&q.data?.status==="queued_not_applied",q.error?.message??"approval was not queued");
   return reply({...q.data,noSettingsWrites:true});
  }
  require(b?.action==="preview"&&Object.keys(b).every(k=>["action","unit","product","camera","phase"].includes(k)),"preview scope only");
  const unit=String(b.unit??""),product=String(b.product??""),id=Number(b.camera),phase=b.phase;
  require(unit.length>0&&unit.length<=100&&/^\d+$/.test(product)&&Number.isSafeInteger(id)&&id>0&&["apply_christmas","apply_newyear"].includes(phase),"exact unit/product/camera/window required");
  const choices=await db.from("holiday_schedule_choices").select("id,choice,approved_at,site_label,responded_at").eq("holiday_label",LABEL).eq("unit_key",unit).limit(2);
  require(!choices.error&&choices.data?.length===1&&choices.data[0].approved_at&&choices.data[0].responded_at,"approved customer choice unavailable");
  const c=choices.data[0],g=(await loadLegacyGates(db,LABEL,[unit],phase,null)).gates.get(unit);
  require(g&&c.site_label===g.site&&g.start>Date.now(),"future exact approved window not available");
  const e=await db.from("holiday_watchful_events").select("watchful_event_id,watchful_project_id,start_local,end_local,action,event_name").eq("holiday_label",LABEL).eq("site_label",g.site).eq("event_name",g.name).eq("live",true).order("observed_at",{ascending:false}).order("id",{ascending:false}).limit(1);
  const ev=e.data?.[0];
  require(!e.error&&ev&&["kept","added"].includes(ev.action)&&ev.watchful_project_id===g.project&&ev.watchful_event_id,"current exact calendar event receipt unavailable");
  const a:Approval&{sourceChoiceId:number;sourceApprovedAt:string;sourceChoice:string;phaseName:string}={project:g.project,zone:g.zone,eventId:ev.watchful_event_id,eventName:g.name,startLocal:g.startLocal,endLocal:g.endLocal,sourceChoiceId:Number(c.id),sourceApprovedAt:c.approved_at,sourceChoice:c.choice,phaseName:phase};
  const w=await watchful(a);require(w.verified&&w.mode==="Auto"&&!w.conflicts.length,"live Watchful calendar conflict or mode unavailable");
  const saved=await db.from("holiday_watchful_schedules").select("armed_by_day").eq("holiday_label",LABEL).eq("site_label",g.site).limit(2);
  require(!saved.error&&saved.data?.length===1&&eqWeek(saved.data[0].armed_by_day,w.armed),"saved regular week differs from live Watchful");
  const r=await one(db,unit,id,product),s=r.snapshot;
  const p=prepare(s.identity,s,w.armed,w.window,Date.now());
  const q=await db.rpc("cos_holiday_native_preview_save_v1",{p_owner:owner,p_label:LABEL,p_unit:unit,p_product:product,p_camera:id,p_site:g.site,p_revision:r.connectionRevision,p_approval:a,p_prepared:p,p_observed:new Date(s.at).toISOString()});
  require(!q.error&&q.data?.status==="preview_only",q.error?.message??"preview was not durably saved");
  return reply({...q.data,cameraName:r.name,watchfulMode:w.mode,noSettingsWrites:true});
 }catch(e){return reply({status:"held",why:safe(e),noSettingsWrites:true},409);}
});
