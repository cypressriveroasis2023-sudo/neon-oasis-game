// Draft production adapter. No deployment, approval row, or enabled cron
// is supplied by this branch. Requires the reviewed private ledger migration.
import {createClient} from "npm:@supabase/supabase-js@2";
import {crypto as digestCrypto} from "jsr:@std/crypto@1";
import {login,get,LOGIN,INFO} from "../cos-match-watchful/camera.ts";
import {signIn,armedByDay} from "../cos-match-watchful/watchful.ts";
import * as M from "../cos-match-watchful/match.ts";
import {exactWindow,loadLegacyGates, type Approval} from "../_shared/holiday-approved-window.ts";
import {execute,type Adapter,type Identity,type Journal,type Page,type Prepared,type Snapshot} from "../_shared/holiday-native-transaction.ts";
const PATHS={intrusionPlan:"/LAPI/V1.0/Channels/0/Smart/IntrusionDetection/WeekPlan",intrusionLink:"/LAPI/V1.0/Channels/0/Smart/IntrusionDetection/LinkageActions"} as const;
const LEGACY="/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone",RULE="/LAPI/V1.0/Channels/0/Smart/IntrusionDetection/Rule",DISARM="/LAPI/V1.0/Channels/0/System/ShieldLinkage",CAPS="/LAPI/V1.0/System/Capabilities";
const reads=new Set([INFO,LEGACY,RULE,DISARM,CAPS,...Object.values(PATHS)]);
const eqWeek=(a:M.Armed,b:M.Armed)=>Array.from({length:7},(_,i)=>{const x=M.watchfulDay(a,i),y=M.watchfulDay(b,i);return x!==null&&y!==null&&M.sameRanges(x,y)}).every(Boolean);
const uuid=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const safe=(e:unknown)=>String((e as Error)?.message??e).replace(/Bearer\s+\S+|[A-Za-z0-9+/=_-]{48,}/g,"[redacted]").slice(0,180);
function need(x:unknown,message:string):asserts x {if(!x)throw Error(message)}
const tenant="fa90f66b-5a94-4dbd-a26e-ff892de0633e",customer="2d635ff8-7d20-40be-a497-be09c7a635ab";
async function calendar(a:Approval){
  need(uuid(a.project),"unverified Watchful project");
  const email=Deno.env.get("WATCHFUL_BOT_EMAIL"),pw=Deno.env.get("WATCHFUL_BOT_PASSWORD");need(email&&pw,"Watchful credentials unavailable");
  const token=await signIn(email,pw);
  const read=async(path:string)=>{
    const r=await fetch("https://api.admin.watchful.cloud/"+path,{method:"GET",headers:{Authorization:"Bearer "+token,"X-Tenant-Id":tenant,Accept:"application/json"},redirect:"manual",signal:AbortSignal.timeout(15000)});
    need(r.ok,"Watchful HTTP "+r.status);const j=await r.json();need(j&&j.success!==false,"Watchful read unavailable");return j;
  };
  const p=(await read("Customer/"+customer+"/project/"+a.project)).project;
  need(p?.id===a.project&&p.timeZone===a.zone&&!p.archivedAt&&p.armProfile==="Auto","Watchful site, zone or Auto mode changed");
  const week=armedByDay(p.schedule);need(week,"Watchful normal week unavailable");
  const c=await read("Calendar/"+a.project+"/calendar");need(uuid(c.calendarId),"Watchful calendar identity missing");
  const ev=await read("Calendar/"+c.calendarId+"/events");need(Array.isArray(ev.calendarEvents),"Watchful events unavailable");
  const at=Date.now();return {week,window:exactWindow(a,{project:p.id,zone:p.timeZone,at,events:ev.calendarEvents.map((e:any)=>({...e,id:String(e.id??e.calendarEventId??"")}))},at)};
}
const hex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,"0")).join("");
const md5=async(s:string)=>hex(await digestCrypto.subtle.digest("MD5",new TextEncoder().encode(s)));
async function sendOnce(s:any,path:string,body:unknown){
  const uri=s.key?path+"?randomKey="+encodeURIComponent(s.key):path;
  const g=(k:string)=>(s.ch.match(new RegExp(k+'="?([^",]+)"?',"i"))||[])[1]||"";
  const realm=g("realm"),nonce=g("nonce"),qop=g("qop").split(",")[0],opaque=g("opaque");
  const nc=(++s.nc).toString(16).padStart(8,"0"),cn=hex(globalThis.crypto.getRandomValues(new Uint8Array(8)).buffer);
  const ha1=await md5(s.u+":"+realm+":"+s.p),ha2=await md5("PUT:"+uri);
  const resp=qop?await md5([ha1,nonce,nc,cn,qop,ha2].join(":")):await md5([ha1,nonce,ha2].join(":"));
  let h=`Digest username="${s.u}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${resp}"`;
  if(qop)h+=`, qop=${qop}, nc=${nc}, cnonce="${cn}"`;if(opaque)h+=`, opaque="${opaque}"`;
  const r=await s.f(s.base+uri,{method:"PUT",headers:{"content-type":"application/json",authorization:h},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const j=await r.json().catch(()=>null),v=j?.Response??j;
  need(r.ok&&Number(v?.ResponseCode)===0,"camera write response uncertain");
}
type Run={run_id:string;revision:number;lease_until:string;holiday_label:string;unit_key:string;product_id:string;camera_id:number;site_label:string;connection_revision:number;phase:string;approval:Approval&{sourceChoiceId:number;sourceApprovedAt:string;sourceChoice:string;phaseName:string};prepared:Prepared;journal:Journal;approved_at:string;approved_by:string};
async function rpc(db:any,name:string,args:Record<string,unknown>){const r=await db.rpc(name,args);if(r.error)throw Error(name+" failed");return r.data;}
function validate(r:Run,p:Prepared){
  need(uuid(r.run_id)&&uuid(r.approved_by)&&Date.parse(r.approved_at)<=Date.now()&&p.identity.camera===Number(r.camera_id)&&p.identity.product===r.product_id&&p.identity.unit===r.unit_key&&p.window.project===r.approval.project&&p.window.eventId===r.approval.eventId&&p.window.zone===r.approval.zone&&p.window.start<p.window.end&&Array.isArray(r.journal.attempted)&&Array.isArray(r.journal.applied)&&Array.isArray(r.journal.restored)&&Array.isArray(r.journal.restoreErrors),"immutable approved scope incomplete");
}
export function makeAdapter(db:any,r:Run,source:"apply"|"restore",deadline:number):Adapter{
  const p=r.prepared,j=r.journal;validate(r,p);
  const fargs={p_run:r.run_id,p_revision:Number(r.revision)};
  let session:any=null,target:any=null;
  const budget=()=>need(Date.now()+20000<deadline&&Date.now()+20000<Date.parse(r.lease_until),"worker deadline or lease too short");
  const fenceDb=async()=>{budget();need(await rpc(db,"cos_holiday_native_fence_v1",{...fargs,p_source:source})===true,"exclusive lease/window no longer valid");};
  const readTarget=async()=>{
    const t=await rpc(db,"cos_holiday_native_exact_target_v1",{p_unit:r.unit_key,p_product:r.product_id,p_camera:r.camera_id});
    need(t&&t.placement==="FIELD"&&Number(t.connectionRevision)===Number(r.connection_revision),"exact current Field identity or connection revision changed");
    const id:Identity={camera:Number(t.camera),product:String(t.product),serial:String(t.serial).trim(),model:String(t.model).trim(),port:Number(t.port),unit:String(t.unit)};
    need(M.same(id,p.identity)&&typeof t.host==="string"&&/^\d{1,3}(\.\d{1,3}){3}$/.test(t.host)&&t.host.split(".").every((n:string)=>Number(n)<=255)&&[80,81,1400,1500,1600,1700].includes(id.port),"exact camera identity/address changed");
    return t;
  };
  const connect=async(fresh:boolean)=>{
    await fenceDb();const t=await readTarget();
    if(!session||fresh||target.host!==t.host||target.port!==t.port){
      const h=t.host,port=Number(t.port);
      const guarded=((input:any,init?:RequestInit)=>{
        const u=new URL(typeof input==="string"?input:input.url),m=String(init?.method??"GET").toUpperCase();
        need(Date.now()+1000<deadline&&u.protocol==="http:"&&u.hostname===h&&Number(u.port||80)===port&&
        (m==="GET"&&reads.has(u.pathname)||m==="PUT"&&(u.pathname===LOGIN||Object.values(PATHS).some(x=>x===u.pathname))),"request blocked by worker fence");
        const time=AbortSignal.timeout(Math.max(1,Math.min(15000,deadline-Date.now())));
        return fetch(input,{...init,signal:init?.signal?AbortSignal.any([init.signal,time]):time,redirect:"manual"});
      }) as typeof fetch;
      const cr=await rpc(db,"get_camera_playback_secrets",{}),cred=Array.isArray(cr)?cr[0]:cr;
      need(cred?.username&&cred?.password,"stored camera credential unavailable");
      session=await login(guarded,h,port,cred.username,cred.password);target=t;
    }
  };
  const readPage=async(path:string,optional=false)=>{
    budget();const ans=await get(session,path);if(optional&&ans.http===200&&Number(ans.json?.ResponseCode)!==0)return null;
    need(ans.http===200&&Number(ans.json?.ResponseCode)===0&&ans.json?.Data!=null,"camera read unsuccessful: "+path.split("/").pop());return ans.json.Data;
  };
  const serialCheck=async()=>{
    const info=await readPage(INFO);
    need(String(info.SerialNumber??"").trim()===p.identity.serial&&String(info.DeviceModel??"").trim().toUpperCase()===p.identity.model.toUpperCase(),"live serial/model changed");
  };
  const calendarVerified=async()=>{
    budget();
    const row=await db.from("holiday_schedule_choices").select("id,choice,approved_at,site_label").eq("holiday_label",r.holiday_label).eq("unit_key",r.unit_key).limit(2);
    need(!row.error&&row.data?.length===1&&Number(row.data[0].id)===Number(r.approval.sourceChoiceId)&&row.data[0].choice===r.approval.sourceChoice&&Date.parse(row.data[0].approved_at)===Date.parse(r.approval.sourceApprovedAt)&&row.data[0].site_label===r.site_label,"approved customer choice changed");
    // Calendar-based non-legacy labels need their own reviewed calendar metadata;
    // hold rather than applying an inferred holiday.
    need(r.holiday_label==="christmas_newyear_2026","calendar campaign adapter not reviewed");
    const g=(await loadLegacyGates(db,r.holiday_label,[r.unit_key],r.approval.phaseName,null)).gates.get(r.unit_key);
    need(g&&g.site===r.site_label&&g.project===p.window.project&&g.zone===p.window.zone&&g.start===p.window.start&&g.end===p.window.end&&g.name===r.approval.eventName,"approved scope/timing changed");
    const w=await calendar(r.approval);return M.same(w.window,p.window)&&eqWeek(w.week,p.normal);
  };
  return {
    now:()=>Date.now(),
    restoreArmed:async()=>await rpc(db,"cos_holiday_native_restore_ready_v1",fargs)===true,
    calendarVerified,
    persist:async(next)=>need(await rpc(db,"cos_holiday_native_save_v1",{...fargs,p_journal:next})===true,"durable journal save failed"),
    read:async(fresh):Promise<Snapshot>=>{
      await connect(fresh);await serialCheck();
      const rule=await readPage(RULE),disarm=await readPage(DISARM),caps=await readPage(CAPS,true);
      const pages={intrusionPlan:await readPage(PATHS.intrusionPlan),intrusionLink:await readPage(PATHS.intrusionLink)},legacy=await readPage(LEGACY);
      return {identity:p.identity,placement:"FIELD",verified:true,at:Date.now(),pages,legacy,ruleEnabled:rule.Enabled,disarmMode:disarm.Mode,caps};
    },
    write:async(k:Page,expected:unknown,value:unknown,phase,prepared)=>{
      need(phase===source&&M.same(prepared,p)&&j.attempted.includes(k),"unrecorded or incorrect write");
      need(M.same(value,phase==="apply"?p.target[k]:p.baseline[k]),"unapproved target payload");
      await connect(false);await serialCheck();
      const before=await readPage(PATHS[k]);need(M.same(before,expected),"camera page changed at write boundary");
      if(phase==="apply"){need(await calendarVerified(),"calendar changed before write");need(await rpc(db,"cos_holiday_native_restore_ready_v1",fargs)===true,"independent restoration unavailable");}
      await fenceDb();
      // The final read occurs after calendar/lease checks, immediately before
      // the one permitted PUT. A timeout means unknown, never resend blindly.
      need(M.same(await readPage(PATHS[k]),before),"camera settings changed immediately before write");
      await fenceDb();
      await sendOnce(session,PATHS[k],M.orderLike(before,value));
      const after=await readPage(PATHS[k]);
      const ok=phase==="apply"?(k==="intrusionLink"?M.warningPaddingEquivalent(after,value):M.same(after,value)):M.same(after,value);
      await rpc(db,"cos_cam_setting_log_v1",{p:{camera_device_id:r.camera_id,unit_key:r.unit_key,camera:target.name,setting:k,before,sent:value,after,ok,answer:"COS approved holiday native "+phase,by_user:r.approved_by,by_email:"COS holiday worker"}});
      need(ok,"independent page readback mismatch");
    },
  };
}
Deno.serve(async(req:Request)=>{
  const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
  if(req.method!=="POST")return reply({error:"POST only"},405);
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  const secret=req.headers.get("x-camera-cron-secret")??"";if(!secret)return reply({error:"not authorized"},403);
  const auth=await db.rpc("verify_camera_health_cron_secret",{candidate:secret});if(auth.error||auth.data!==true)return reply({error:"not authorized"},403);
  const b=await req.json().catch(()=>null);
  if(!b||!["apply","restore"].includes(b.source)||Object.keys(b).length!==1)return reply({error:"scheduler source only"},400);
  const source=b.source as "apply"|"restore",deadline=Date.now()+135000;
  let r:Run|null=null;
  try{
    r=await rpc(db,"cos_holiday_native_claim_v1",{p_source:source});if(!r)return reply({status:"idle"});
    validate(r,r.prepared);const a=makeAdapter(db,r,source,deadline);
    let outcome=await execute(r.prepared,r.journal,a,source);
    // Distinguish a failed automatic apply from a successfully recovered camera.
    // A later restore does not erase historic apply error evidence.
    const next=source==="apply"?(outcome==="active"?"active":r.journal.attempted.length?"restoring":"held"):
       outcome==="restored"?"restored":"needs_attention";
    need(await rpc(db,"cos_holiday_native_save_v1",{p_run:r.run_id,p_revision:Number(r.revision),p_journal:r.journal,p_final:next,p_result:outcome})===true,"final journal save failed");
    return reply({run:r.run_id,camera:r.camera_id,phase:next,automaticPass:next==="restored"&&!r.journal.error&&!r.journal.restoreErrors.length});
  }catch(e){
    // A lost worker retains its durable attempted pages and lease. The
    // independent restore source can claim them after expiry, even if this
    // response or invocation is lost. Never synthesize a success receipt.
    if(r){
      try{
        if(source==="apply"&&!r.journal.error)r.journal.error=safe(e);
        else if(source==="restore")r.journal.restoreErrors.push(safe(e));
        const next=source==="apply"?(r.journal.attempted.length?"restoring":"held"):"needs_attention";
        await rpc(db,"cos_holiday_native_save_v1",{p_run:r.run_id,p_revision:Number(r.revision),p_journal:r.journal,p_final:next,p_result:safe(e)});
      }catch{/* durable attempt already exists; lease expires */}
    }
    return reply({status:"held_or_recovery_due",camera:r?.camera_id??null,error:safe(e)},409);
  }
});
