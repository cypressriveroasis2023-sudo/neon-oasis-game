// Isolated single-shop pilot. No general holiday campaigns or arbitrary camera IDs.
import {createClient} from "npm:@supabase/supabase-js@2";
import {crypto} from "jsr:@std/crypto@1";
import {login,get,LOGIN,INFO} from "../cos-match-watchful/camera.ts";
import {signIn,armedByDay} from "../cos-match-watchful/watchful.ts";
import * as M from "../cos-match-watchful/match.ts";
import {CAMERAS,UNIT,PRODUCT,PROJECT,NAME,ZONE,NORMAL,ALL_DAY,prepare,mutation,pageState} from "./plan.ts";
const URL_=Deno.env.get("SUPABASE_URL")!, SERVICE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TABLE="holiday_058_shop_pilot", CAL="01a231e7-d1ab-75b6-9e38-83fd4b589e3a", CUSTOMER="2d635ff8-7d20-40be-a497-be09c7a635ab", TENANT="fa90f66b-5a94-4dbd-a26e-ff892de0633e";
const RULE="/LAPI/V1.0/Channels/0/Smart/IntrusionDetection/Rule", DISARM="/LAPI/V1.0/Channels/0/System/ShieldLinkage", LEGACY="/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone";
const PATHS={intrusionPlan:"/LAPI/V1.0/Channels/0/Smart/IntrusionDetection/WeekPlan",intrusionLink:"/LAPI/V1.0/Channels/0/Smart/IntrusionDetection/LinkageActions"} as const;
const pages=["intrusionPlan","intrusionLink"] as const;
const iso=()=>new Date().toISOString(), fail=(s:string):never=>{throw new Error(s)};
const eqWeek=(a:any,b:any)=>Array.from({length:7},(_,i)=>{const x=M.watchfulDay(a,i),y=M.watchfulDay(b,i);return x!==null&&y!==null&&M.sameRanges(x,y)}).every(Boolean);
function stampLocal(v:string){const f=new Intl.DateTimeFormat("en-US",{timeZone:ZONE,hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"});const a=Object.fromEntries(f.formatToParts(new Date(v)).map(p=>[p.type,p.value]));return a.year+"-"+a.month+"-"+a.day+"T"+a.hour+":"+a.minute+":"+a.second+".000Z";}
const eventId=(x:any)=>String(x.id??x.calendarEventId??"");
const eventName=(run:string)=>"COS Holiday Shop Pilot "+run;
function err(e:unknown){return String((e as Error)?.message||e).replace(/Bearer\s+[^\s]+|[A-Za-z0-9+/=_-]{48,}/g,"[redacted]").slice(0,240)}
async function wf(token:string,path:string,method="GET",body?:any){
  const allowed=[`Customer/${CUSTOMER}/project/${PROJECT}`,`Calendar/${PROJECT}/calendar`,`Calendar/${CAL}/events`,`Calendar/${CAL}/create`,`Calendar/${CAL}/delete`];
  if(!allowed.includes(path)||method!=="GET"&&!(method==="POST"&&path.endsWith("/create"))&&!(method==="DELETE"&&path.endsWith("/delete")))fail("blocked Watchful request");
  const r=await fetch("https://api.admin.watchful.cloud/"+path,{method,headers:{Authorization:"Bearer "+token,"X-Tenant-Id":TENANT,Accept:"application/json","Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),redirect:"manual",signal:AbortSignal.timeout(15000)});
  const j=await r.json().catch(()=>null);
  if(!r.ok||!j||j.success===false)fail("Watchful "+method+" "+path.split("/").pop()+" HTTP "+r.status);
  return j;
}
async function watchful(){
  const email=Deno.env.get("WATCHFUL_BOT_EMAIL"),pw=Deno.env.get("WATCHFUL_BOT_PASSWORD");
  if(!email||!pw)fail("Watchful automation credentials unavailable");
  const token=await signIn(email!,pw!);
  const p=(await wf(token,`Customer/${CUSTOMER}/project/${PROJECT}`)).project;
  if(p?.id!==PROJECT||p.name!==NAME||p.timeZone!==ZONE||p.armProfile!=="TestMode"||p.archivedAt||!Array.isArray(p.monitoringCompanies)||p.monitoringCompanies.length)fail("exact Watchful shop/Test Mode identity not verified");
  const armed=armedByDay(p.schedule);if(!armed||!eqWeek(armed,NORMAL))fail("Watchful normal week differs");
  const c=await wf(token,`Calendar/${PROJECT}/calendar`);
  if(c.calendarId!==CAL)fail("Watchful calendar ID changed");
  const events=async()=>{const j=await wf(token,`Calendar/${CAL}/events`);if(!Array.isArray(j.calendarEvents))fail("no calendar event readback");return j.calendarEvents as any[]};
  return {token,site:{id:PROJECT,name:NAME,tz:ZONE,mode:"Test",readAt:iso(),armed},events};
}
const hex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,"0")).join("");
const md5=async(s:string)=>hex(await crypto.subtle.digest("MD5",new TextEncoder().encode(s)));
async function put(s:any,path:string,body:any){
  const uri=s.key?path+"?randomKey="+encodeURIComponent(s.key):path;
  const g=(k:string)=>(s.ch.match(new RegExp(k+'="?([^",]+)"?',"i"))||[])[1]||"";
  const realm=g("realm"),nonce=g("nonce"),qop=g("qop").split(",")[0],opaque=g("opaque");
  const nc=(++s.nc).toString(16).padStart(8,"0"),cn=hex(globalThis.crypto.getRandomValues(new Uint8Array(8)).buffer);
  const ha1=await md5(s.u+":"+realm+":"+s.p),ha2=await md5("PUT:"+uri);
  const resp=qop?await md5([ha1,nonce,nc,cn,qop,ha2].join(":")):await md5([ha1,nonce,ha2].join(":"));
  let h=`Digest username="${s.u}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${resp}"`;
  if(qop)h+=`, qop=${qop}, nc=${nc}, cnonce="${cn}"`;if(opaque)h+=`, opaque="${opaque}"`;
  const r=await s.f(s.base+uri,{method:"PUT",headers:{"content-type":"application/json",authorization:h},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  await r.text().catch(()=>null);return r.status;
}
async function cam(db:any,c:any,write:boolean){
  const {data:shop,error:shopErr}=await db.rpc("cos_058_pilot_shop_ok_v1");if(shopErr||shop!==true)fail("current mHelp placement not SHOP");
  const {data:dev}=await db.from("camera_devices").select("id,unit_key,device_name,device_model,device_serial,activation_state,do_not_use").eq("id",c.id).maybeSingle();
  if(!dev||dev.unit_key!==UNIT||dev.device_serial!==c.serial||dev.device_model!=="ALI-PB50-LUAIS"||dev.activation_state!=="active"||dev.do_not_use)fail("COS camera identity or state changed "+c.id);
  const {data:t}=await db.rpc("cos_wall_targets_v1",{p_limit:1,p_camera:c.id});const tg=t?.[0];
  if(!tg?.host||tg.unit_key!==UNIT||Number(tg.camera_device_id)!==c.id||Number(tg.port)!==c.port)fail("COS address mismatch "+c.id);
  const host=String(tg.host);if(!/^\d{1,3}(\.\d{1,3}){3}$/.test(host))fail("unverified camera IP");
  const fence=((input:any,init?:RequestInit)=>{const u=new URL(typeof input==="string"?input:input.url),m=String(init?.method??"GET").toUpperCase();const read=[INFO,RULE,DISARM,LEGACY,...Object.values(PATHS)];
    if(u.protocol!=="http:"||u.hostname!==host||Number(u.port)!==c.port||!(m==="GET"&&read.includes(u.pathname)||m==="PUT"&&(u.pathname===LOGIN||write&&Object.values(PATHS).some(p=>p===u.pathname))))return Promise.reject(new Error("blocked camera request"));
    return fetch(input,{...init,redirect:"manual"});
  }) as typeof fetch;
  const {data:creds}=await db.rpc("get_camera_playback_secrets");const cred=Array.isArray(creds)?creds[0]:creds;
  if(!cred?.username||!cred?.password)fail("stored COS login unavailable");
  // One known primary credential only; no password guessing or retries.
  const s=await login(fence,host,c.port,cred.username,cred.password);
  const read=async(path:string)=>{const r=await get(s,path);if(r.http!==200||Number(r.json?.ResponseCode)!==0||r.json?.Data==null)fail("camera "+c.id+" read failed "+path.split("/").pop());return r.json.Data;};
  const info=await read(INFO);if(String(info.SerialNumber??"").trim()!==c.serial)fail("live camera serial differs "+c.id);
  const rule=await read(RULE),disarm=await read(DISARM);
  if(M.enabled(rule?.Enabled)!==true||![0,"0"].includes(disarm?.Mode))fail("detection/disarm not verified "+c.id);
  return {s,read,rule,disarm,dev,host};
}
Deno.serve(async(req:Request)=>{
  const reply=(body:any,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
  if(req.method!=="POST")return reply({error:"POST only"},405);
  const db=createClient(URL_,SERVICE,{auth:{persistSession:false}});
  const {data:ok}=await db.rpc("verify_camera_health_cron_secret",{candidate:req.headers.get("x-camera-cron-secret")??""});if(ok!==true)return reply({error:"not authorized"},403);
  const b=await req.json().catch(()=>({}));if(!/^058-20261221-\d{4}$/.test(String(b.run_id)))return reply({error:"invalid isolated run"},400);
  const {data:r,error}=await db.from(TABLE).select("*").eq("run_id",b.run_id).maybeSingle();if(error||!r)return reply({error:"run not found"},404);
  if(b.action==="status")return reply({phase:r.phase,updated_at:r.updated_at,summary:r.evidence.summary??{},error:r.evidence.error??null});
  if(b.action!=="tick"||!["start_cron","restore_cron"].includes(b.source))return reply({error:"invalid action or source"},400);
  if(["restored","held","needs_attention"].includes(r.phase))return reply({phase:r.phase});
  const end=Date.parse(r.end_at),start=Date.parse(r.start_at),now=Date.now();if(!Number.isFinite(start)||!Number.isFinite(end)||end-start!==30*60000)return reply({error:"invalid exact window"},409);
  if(now<start-6*60000)return reply({phase:"waiting_for_preflight"});
  if(b.source==="restore_cron"&&now<end&&r.phase!=="restoring")return reply({phase:"restore_trigger_standby"});
  if(b.source==="start_cron"&&(now>=end||r.phase==="restoring"))return reply({phase:"restore_trigger_responsible"});
  if(r.phase==="ready"&&now<start)return reply({phase:"waiting_for_start"});
  if(r.phase==="active"&&now<end)return reply({phase:"active"});
  // Fence all tick invocations. A dead invocation cannot apply late; after lease expiration restore from durable attempts.
  const rev=Number(r.revision)+1;
  const {data:claimed,error:lockErr}=await db.from(TABLE).update({revision:rev,lease_until:new Date(now+155000).toISOString(),updated_at:iso()}).eq("run_id",r.run_id).eq("revision",r.revision).lt("lease_until",iso()).select("run_id").maybeSingle();
  if(lockErr||!claimed)return reply({phase:"busy"});
  const e=r.evidence??{};e.history??=[];e.readings??=[];e.attempted??={};e.applied??={};e.restored??={};e.restoreErrors??={};e.restoreRetries??={};e.summary??={};
  let phase=r.phase;
  const save=async(release=false)=>{const {data:d,error:er}=await db.from(TABLE).update({phase,evidence:e,updated_at:iso(),...(release?{lease_until:iso()}:{} )}).eq("run_id",r.run_id).eq("revision",rev).select("run_id").maybeSingle();if(er||!d)fail("durable pilot state write failed");};
  const mark=(step:string,detail:any={})=>e.history.push({at:iso(),source:b.source,step,...detail});
  const canRetry=(k:string)=>!e.restoreErrors[k]&&(!e.restoreRetries[k]||Date.now()>=Date.parse(e.restoreRetries[k].next));
  const restoreProblem=(k:string,ex:unknown)=>{const message=err(ex),n=(e.restoreRetries[k]?.count??0)+1;const transient=/timeout|timed out|connect|network|read failed|abort|HTTP 5|unavailable/i.test(message)&&!/login refused|conflict|identity|not verified|differs/i.test(message);if(transient&&n<3){e.restoreRetries[k]={count:n,next:new Date(Date.now()+180000).toISOString(),message};mark("restore_retry_queued",{target:k,n,error:message});}else{e.restoreErrors[k]=message;mark("restore_unverified",{target:k,error:message});}};
  const anyAttempt=()=>e.calendarAttempted||Object.values(e.attempted).some((x:any)=>Object.values(x).some(Boolean));
  const checkBeforeWrite=()=>{if(Date.now()>=end-5*60000)fail("too late to start another apply write");};
  try{
    if((phase==="applying"||phase==="active")&&now>=end)phase="restoring";
    if(phase==="preflight"){
      if(now>=start){phase="held";e.error="preflight not complete at scheduled start";}
      else if(!e.site){const w=await watchful();const ev=await w.events();if(ev.length!==0)fail("Watchful calendar not empty; no changes");e.site=w.site;e.calendarBaseline=ev;mark("watchful_baseline",{events:0});}
      else{
        const c=CAMERAS.find(c=>!e.readings.some((x:any)=>x.id===c.id));
        if(c){const x=await cam(db,c,false);const settings={intrusionPlan:await x.read(PATHS.intrusionPlan),intrusionLink:await x.read(PATHS.intrusionLink)};
          const legacy=await x.read(LEGACY);if(!M.legacyFollows(legacy,settings.intrusionPlan)||!M.legacyMatches(legacy,NORMAL))fail("COS legacy plan differs "+c.id);
          e.readings.push({id:c.id,unit:UNIT,product:PRODUCT,placement:"SHOP",serial:c.serial,model:x.dev.device_model,port:c.port,identityVerified:true,readAt:iso(),ruleEnabled:x.rule.Enabled,disarmMode:x.disarm.Mode,settings});mark("camera_baseline",{id:c.id});
        }
        if(e.readings.length===3){e.plans=prepare(e.site,e.readings,Date.now());phase="ready";mark("ready",{cameras:[39,38,37]});}
      }
    }else if(phase==="ready"||phase==="applying"){
      if(now>=end-5*60000){phase=anyAttempt()?"restoring":"held";e.error="apply window elapsed";}
      else if(!e.calendarVerified){
        const armed=await db.rpc("cos_058_pilot_restore_ready_v1",{p_run:r.run_id});if(armed.error||armed.data!==true)fail("independent restore trigger not verified");
        phase="applying";const w=await watchful();const before=await w.events();
        const desired={name:eventName(r.run_id),description:"Isolated COS 058 shop test "+r.run_id,startDate:stampLocal(r.start_at),endDate:stampLocal(r.end_at),armingEventType:"Armed",isEnabled:true};
        const sameEvent=(x:any)=>x.name===desired.name&&Date.parse(x.startDate)===Date.parse(desired.startDate)&&Date.parse(x.endDate)===Date.parse(desired.endDate)&&x.armingEventType==="Armed"&&x.isEnabled===true;
        if(!e.calendarAttempted){if(before.length!==0)fail("calendar changed since baseline");checkBeforeWrite();e.calendarAttempted=true;e.desiredEvent=desired;mark("calendar_write_attempt");await save();try{await wf(w.token,`Calendar/${CAL}/create`,"POST",desired)}catch{/* independent readback */}}
        const after=await w.events(), ours=after.filter(sameEvent);
        if(ours.length!==1||after.length!==1||!eventId(ours[0]))fail("Watchful event write not verified");
        e.calendarVerified=true;e.eventId=eventId(ours[0]);e.summary.watchfulApplied=iso();mark("calendar_verified",{eventId:e.eventId,entry:ours[0]});
      }else{
        const armed=await db.rpc("cos_058_pilot_restore_ready_v1",{p_run:r.run_id});if(armed.error||armed.data!==true)fail("independent restore trigger not verified");
        const c=CAMERAS.find(c=>!e.applied[c.id]);
        if(!c){phase="active";mark("all_holiday_verified");}
        else{const p=e.plans.find((a:any)=>a.camera===c.id);if(!p||p.serial!==c.serial)fail("missing camera baseline "+c.id);
          const x=await cam(db,c,true);e.attempted[c.id]??={};
          for(const key of pages){
            const before=await x.read(PATHS[key]);const m=mutation(p,key,before,"apply",e.attempted[c.id][key]===true);
            if(m.action==="hold")fail("camera setting changed since baseline "+c.id+" "+key);
            if(m.action==="write"){checkBeforeWrite();e.attempted[c.id][key]=true;mark("camera_write_attempt",{id:c.id,key});await save();try{await put(x.s,PATHS[key],M.orderLike(before,m.data))}catch{/* never retry blind */}
              const after=await x.read(PATHS[key]);
              if(pageState(p,key,after)!=="holiday")fail("holiday readback differs "+c.id+" "+key);
              const {error:log}=await db.rpc("cos_cam_setting_log_v1",{p:{camera_device_id:c.id,unit_key:UNIT,camera:x.dev.device_name,setting:key,before,sent:m.data,after,ok:true,answer:"058 shop holiday pilot verified",by_user:null,by_email:"COS holiday pilot"}});
              if(log)fail("COS audit log failed");mark("camera_holiday_verified",{id:c.id,key});
            }
          }
          const legacy=await x.read(LEGACY);if(!M.legacyMatches(legacy,ALL_DAY))fail("COS legacy holiday readback differs "+c.id);
          const cache=await db.rpc("cos_sched_plan_save_v1",{p_rows:[{camera_device_id:c.id,unit_key:UNIT,camera:x.dev.device_name,plan:legacy}]});if(cache.error)fail("COS schedule cache update failed");
          e.applied[c.id]=iso();e.summary["camera"+c.camera+"Applied"]=iso();
          if(CAMERAS.every(a=>e.applied[a.id])){phase="active";mark("all_holiday_verified");}
        }
      }
    }else if(phase==="restoring"){
      // At the end, remove only this run's uniquely named event with exact event ID or exact attempted payload.
      // Even if Watchful fails, restore camera plans on subsequent ticks.
      if(!e.calendarRestored&&canRetry("calendar")){
        try{const w=await watchful();const ev=await w.events();const ours=ev.filter((a:any)=>a.name===eventName(r.run_id));
          if(ours.length){if(!e.calendarAttempted||ours.length!==1||e.eventId&&eventId(ours[0])!==e.eventId||!e.desiredEvent||!eventId(ours[0])||Date.parse(ours[0].startDate)!==Date.parse(e.desiredEvent.startDate)||Date.parse(ours[0].endDate)!==Date.parse(e.desiredEvent.endDate)||ours[0].armingEventType!=="Armed")fail("calendar event identity uncertain");
            try{await wf(w.token,`Calendar/${CAL}/delete`,"DELETE",ours[0])}catch{/* independent readback */}
          }
          const after=await w.events();if(after.some((a:any)=>a.name===eventName(r.run_id)))fail("Watchful override remains");
          e.calendarRestored=iso();e.summary.watchfulRestored=iso();mark("calendar_restored",{otherEvents:after.length});
        }catch(ex){restoreProblem("calendar",ex);}
      }else{
        const c=CAMERAS.find(c=>!e.restored[c.id]&&canRetry(String(c.id))&&e.plans?.some((p:any)=>p.camera===c.id));
        if(c){
          try{const p=e.plans.find((a:any)=>a.camera===c.id);const x=await cam(db,c,true);
            for(const key of pages){const before=await x.read(PATHS[key]);const m=mutation(p,key,before,"restore",e.attempted[c.id]?.[key]===true);
              if(m.action==="hold")fail("restore conflict "+c.id+" "+key);
              if(m.action==="write"){mark("camera_restore_attempt",{id:c.id,key});await save();try{await put(x.s,PATHS[key],M.orderLike(before,m.data))}catch{/* independent readback */}
                const after=await x.read(PATHS[key]);if(!M.same(after,p.baseline[key]))fail("exact restore unverified "+c.id+" "+key);
                const {error:log}=await db.rpc("cos_cam_setting_log_v1",{p:{camera_device_id:c.id,unit_key:UNIT,camera:x.dev.device_name,setting:key,before,sent:m.data,after,ok:true,answer:"058 shop automatic restoration verified",by_user:null,by_email:"COS holiday pilot"}});if(log)fail("COS audit log failed");
              }mark("camera_normal_verified",{id:c.id,key});
            }
            const legacy=await x.read(LEGACY);if(!M.legacyMatches(legacy,NORMAL))fail("COS legacy normal readback differs "+c.id);
            const cache=await db.rpc("cos_sched_plan_save_v1",{p_rows:[{camera_device_id:c.id,unit_key:UNIT,camera:x.dev.device_name,plan:legacy}]});if(cache.error)fail("COS schedule cache update failed");
            e.restored[c.id]=iso();e.summary["camera"+c.camera+"Restored"]=iso();
          }catch(ex){restoreProblem(String(c.id),ex);}
        }
        if((e.calendarRestored||e.restoreErrors.calendar)&&!CAMERAS.some(c=>!e.restored[c.id]&&!e.restoreErrors[c.id]&&e.plans?.some((p:any)=>p.camera===c.id))){phase=Object.keys(e.restoreErrors).length?"needs_attention":"restored";mark("restore_finished",{phase});}
      }
    }
  }catch(ex){e.error=err(ex);mark("hold_or_restore",{error:e.error});phase=anyAttempt()?"restoring":"held";}
  try{await save(true);}catch(ex){return reply({error:err(ex),phase:"state_not_saved"},500);}
  return reply({phase,summary:e.summary,error:e.error??null,restoreErrors:e.restoreErrors});
});
