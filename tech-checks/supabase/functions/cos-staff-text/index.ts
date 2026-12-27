// Owner-only internal reminders using the same existing Dialpad office-line credentials.
// No customer contact lookups, arbitrary number inputs, incoming replies, or holiday writes.
import {ownerPilotConfig} from './pilot-config.ts';
import {readStaffAsk, sendStaff, OFFICE, quiet, hasOfficeNumber,phone,message,testWelcome} from './rules.ts';
const URL_=Deno.env.get('SUPABASE_URL')??'', SERVICE=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'', ANON=Deno.env.get('SUPABASE_ANON_KEY')??'';
const KEY=()=> (Deno.env.get('DIALPAD_API_KEY')??'').trim();
const ORIGIN='https://cypressriveroasis2023-sudo.github.io';
const baseHeaders=(request:Request)=>{const h=new Headers({'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  if(request.headers.get('Origin')===ORIGIN){h.set('Access-Control-Allow-Origin',ORIGIN);h.set('Access-Control-Allow-Headers','authorization, content-type');h.set('Access-Control-Allow-Methods','POST, OPTIONS');h.set('Vary','Origin');}return h;};
async function rpc(name:string,args:Record<string,unknown>){
  const r=await fetch(URL_+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:SERVICE,Authorization:'Bearer '+SERVICE,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('Staff reminder read or write failed');return r.json();
}
async function owner(token:string):Promise<string|null>{
  const r=await fetch(URL_+'/auth/v1/user',{headers:{apikey:ANON||SERVICE,Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000)});
  if(!r.ok)return null;
  const j=await r.json(); if(typeof j?.id!=='string'||!/^[0-9a-f-]{36}$/i.test(j.id))return null;
  return await rpc('cos_staff_text_owner_v1',{p_actor:j.id})===true?j.id:null;
}
async function hashOf(p:string){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode('cos-text:'+SERVICE),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(p)))].map(b=>b.toString(16).padStart(2,'0')).join('');}
async function dialpad(method:'GET'|'POST',path:'numbers'|'sms',query='',body?:unknown){
  if(!KEY()||!(method==='GET'&&path==='numbers'||method==='POST'&&path==='sms'))throw Error('Dialpad unavailable');
  return fetch('https://dialpad.com/api/v2/'+path+query,{method,redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+KEY(),Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
}
async function replyReady(){
  if(Deno.env.get('COS_STAFF_REPLIES_ENABLED')!=='true'||(Deno.env.get('COS_TEXT_FROM')||OFFICE).trim()!==OFFICE)return false;
  const [s,staff]=await Promise.all([rpc('cos_text_reply_settings_v1',{}).catch(()=>null),rpc('cos_staff_reply_status_v1',{}).catch(()=>null)]);
  if(s?.enabled!==true||!staff||typeof s.on_by==='string'&&s.on_by.startsWith('COS OWNER-ONLY PILOT: '))return false;
  const providerProof=typeof s.proven_at==='string'&&Number.isFinite(Date.parse(s.proven_at))?Date.parse(s.proven_at):0,staffProof=typeof staff.proven_at==='string'&&Number.isFinite(Date.parse(staff.proven_at))?Date.parse(staff.proven_at):0;
  const activated=typeof s.on_at==='string'?Date.parse(s.on_at):NaN;
  if(!Number.isFinite(activated)||Math.max(providerProof,staffProof)<activated)return false;
  const wordless=[s.wordless_at,staff.wordless_at].filter(x=>typeof x==='string').map(x=>Date.parse(x));
  return wordless.every(t=>Number.isFinite(t)&&t<=Math.max(providerProof,staffProof));
}
async function officeReady(){
  if(!KEY())return false;let cursor='';
  for(let i=0;i<6;i++){const r=await dialpad('GET','numbers','?limit=200'+(cursor?'&cursor='+encodeURIComponent(cursor):''));if(!r.ok)return false;
    const j=await r.json();if(hasOfficeNumber(j?.items))return true;
    cursor=typeof j?.cursor==='string'?j.cursor:'';if(!cursor)break;}
  return false;
}
Deno.serve(async request=>{
  const headers=baseHeaders(request), reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!=='POST')return reply({error:'Use POST.'},405);
  if(!URL_||!SERVICE)return reply({error:'Staff reminders unavailable.'},503);
  const token=(request.headers.get('Authorization')??'').replace(/^Bearer\s+/i,'').trim();
  if(!token||token.length>8192)return reply({error:'Sign in to COS.'},401);
  try{
    const actor=await owner(token);if(!actor)return reply({error:'Staff reminders are for the Owner.'},403);
    const a=readStaffAsk(await request.json().catch(()=>null));if(!a)return reply({error:'Invalid staff reminder.'},400);
    const pilot=await ownerPilotConfig(k=>Deno.env.get(k),()=>rpc('cos_staff_owner_pilot_config_v1',{}));
    const intakeEnabled=pilot.db||Deno.env.get('COS_STAFF_INTAKE_ENABLED')==='true';
    const testMode=pilot.active;
    const ownerTestReady=async()=>{
      if(!testMode||!intakeEnabled||(!pilot.db&&Deno.env.get('COS_STAFF_REPLIES_ENABLED')!=='true')||(Deno.env.get('COS_TEXT_FROM')||OFFICE).trim()!==OFFICE)return false;
      if(pilot.db&&await rpc('cos_staff_owner_pilot_config_v1',{}).catch(()=>false)!==true)return false;
      const [target,settings,line]=await Promise.all([rpc('cos_text_test_number_v1',{}).catch(()=>null),rpc('cos_text_reply_settings_v1',{}).catch(()=>null),officeReady().catch(()=>false)]);
      if(typeof target!=='string'||!phone.test(target)||settings?.enabled!==true||typeof settings?.on_by!=='string'||!settings.on_by.startsWith('COS OWNER-ONLY PILOT: ')||typeof settings?.on_at!=='string'||!Number.isFinite(Date.parse(settings.on_at))||!line)return false;
      return await rpc('cos_staff_owner_test_ready_v1',{p_actor:actor,p_phone:target,p_hash:await hashOf(target)}).catch(()=>false)===true;
    };

    const setup=()=>rpc('cos_staff_text_setup_v3',{p_actor:actor});
    if(a.action==='setup'){const [data,officeReadyNow,replyReadyNow,testReady]=await Promise.all([setup(),officeReady().catch(()=>false),replyReady(),ownerTestReady()]);return data?reply({ok:true,...data,ready:!testMode&&officeReadyNow&&replyReadyNow,officeReady:officeReadyNow,replyReady:replyReadyNow,intakeEnabled,intakeReady:!testMode&&intakeEnabled&&replyReadyNow,testMode,testReady,quiet:quiet()}):reply({error:'Staff roster unavailable.'},503);}
    if(a.action==='enroll'){if(testMode&&a.staff!=='owner_test')return reply({error:'Only the owner test recipient may enroll during commissioning.'},409);const target=await rpc('cos_staff_text_target_v1',{p_actor:actor,p_staff:a.staff});if(typeof target!=='string'||!phone.test(target))return reply({error:'Current staff recipient not verified.'},409);const enrolled=await rpc('cos_staff_enroll_v1',{p_actor:actor,p_staff:a.staff,p_phone:target,p_hash:await hashOf(target)});return reply({ok:true,enrolled:enrolled===true});}
    if(a.action==='inbox'){const data=await rpc('cos_staff_reply_inbox_v2',{p_actor:actor});return data?reply({ok:true,...data}):reply({error:'Staff inbox unavailable.'},503);}
    if(a.action==='review_case'){const saved=await rpc('cos_staff_case_review_v1',{p_actor:actor,p_request:a.request,p_event:a.event,p_status:a.status,p_kind:a.kind,p_ref:a.reference,p_note:a.note});return reply({ok:true,saved:saved===true});}
    if(a.action==='handled'){const done=await rpc(intakeEnabled?'cos_staff_reply_handled_v2':'cos_staff_reply_handled_v1',{p_actor:actor,p_event:a.event});return reply({ok:true,handled:done===true});}
    if(a.action==='test_welcome'){
      if(!testMode)return reply({error:'Owner test mode is not enabled.'},403);
      const synthetic={action:'send' as const,request:a.request,staff:'owner_test',kind:'service' as const,reference:'TEST-ONLY',need:'Synthetic owner-only test'};
      const body=testWelcome(a.request);
      const result=await sendStaff(synthetic,{
        target:()=>rpc('cos_text_test_number_v1',{}),hash:hashOf,
        claim:(s,p,h)=>rpc('cos_staff_owner_test_claim_v1',{p_actor:actor,p_request:s.request,p_phone:p,p_hash:h,p_message:body}),
        finish:(id,state,receipt)=>rpc('cos_staff_text_finish_v2',{p_actor:actor,p_request:id,p_state:state,p_http:receipt.http,p_provider_id:receipt.providerId}),
        senderReady:ownerTestReady,send:(p,text)=>dialpad('POST','sms','',{from_number:OFFICE,to_numbers:[p],text}),isQuiet:quiet
      },body);
      return reply({ok:true,result,...await setup().catch(()=>({recent:null}))});
    }
    if(testMode)return reply({error:'Normal staff sends are disabled during owner-only test mode.'},409);
    const result=await sendStaff(a,{
      target:staff=>rpc('cos_staff_text_target_v1',{p_actor:actor,p_staff:staff}),
      hash:hashOf,claim:(a,p,h)=>rpc(intakeEnabled?'cos_staff_text_claim_v4':'cos_staff_text_claim_v2',{p_actor:actor,p_request:a.request,p_staff:a.staff,p_kind:a.kind,p_reference:a.reference,p_phone:p,p_hash:h,...(intakeEnabled?{p_message:message(a)}:{})}),
      finish:(id,state,receipt)=>rpc(intakeEnabled?'cos_staff_text_finish_v2':'cos_staff_text_finish_v1',{p_actor:actor,p_request:id,p_state:state,...(intakeEnabled?{p_http:receipt.http,p_provider_id:receipt.providerId}:{})}),
      senderReady:async()=>await replyReady()&&await officeReady().catch(()=>false),
      send:(p,text)=>dialpad('POST','sms','',{from_number:OFFICE,to_numbers:[p],text}),
      isQuiet:quiet});
    return reply({ok:true,result,...await setup().catch(()=>({recent:null}))});
  }catch{return reply({error:'No send confirmed. Check the staff audit before retrying.'},503);}
});
