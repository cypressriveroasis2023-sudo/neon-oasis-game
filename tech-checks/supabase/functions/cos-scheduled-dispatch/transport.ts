/** Draft scheduled staff transport, server module only; no HTTP entrypoint or Deno.serve.
 * The released manual cos-tech-text v8 uses this Tech Check project, office sender env names,
 * and Dialpad POST /api/v2/sms. Do not import the manual human-auth handler or impersonate a user.
 * The scheduled SQL draft's service-only atomic claim shares the existing 40/hour audit lock.
 * Future authenticated cron loader must verify current private source, release gate, approval,
 * holiday/PTO, exact recipient registry and configuration BEFORE creating/using this adapter.
 * Dialpad contract: https://developers.dialpad.com/reference/smssend.md (SMSProto HTTP 200 receipt).
 */
import {inspectTechText,senderFirstName,textOut} from '../cos-tech-text/smsPolicy.ts';
import {DISPATCH_MAX_MESSAGES_PER_PERSON,type ClaimRequest,type ClaimReply,type DispatchDeps,type ProviderOutcome} from './runner.ts';

const PROJECT='https://goqrnolcvqnirjmzaeyk.supabase.co';
const DIALPAD='https://dialpad.com/api/v2/sms';
const OFFICE='+12815177600'; // Same company office line fallback as released cos-tech-text v8.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PHONE=/^\+1[2-9]\d{2}[2-9]\d{6}$/;
const NUM=/^[1-9]\d{0,14}$/;
const ID=/^[A-Za-z0-9_.:-]{1,120}$/;
const HASH=/^[a-f0-9]{64}$/;
const DAY=/^\d{4}-\d{2}-\d{2}$/;
const LIMIT=32*1024, MAX_CLAIMS=3*DISPATCH_MAX_MESSAGES_PER_PERSON;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const str=(v:unknown,re:RegExp):v is string=>typeof v==='string'&&re.test(v);
const unknown=():ProviderOutcome=>({status:'unknown'});
const sameOutcome=(a:ProviderOutcome,b:ProviderOutcome)=>a.status===b.status&& (a.status==='accepted'&&b.status==='accepted'?a.providerReceiptId===b.providerReceiptId:a.status==='rejected'&&b.status==='rejected'?a.providerCode===b.providerCode:true);
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
type Options={env:(key:string)=>string|undefined;fetch:typeof fetch};
export type DispatchTransport=({ready:true}&Pick<DispatchDeps,'claim'|'send'|'finish'>)|{ready:false;reason:'wrong_project'|'missing_server_credentials'|'invalid_server_configuration'};
type HeldClaim={request:ClaimRequest;senderName:string;phone:string;attempted:boolean;outcome?:ProviderOutcome;finished:boolean};

/** Exact same normalization and office fallback as the existing manual route. No caller-provided line. */
function officeLine(raw:string|undefined){const d=(raw??'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');return /^[2-9]\d{2}[2-9]\d{6}$/.test(d)?'+1'+d:OFFICE;}
function secret(v:unknown):v is string{return typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=8192&&!/\s/.test(v);}
function claimValid(r:ClaimRequest){
 if(!r||!str(r.day,DAY)||!str(r.recipientId,UUID)||!str(r.senderId,UUID)||r.recipientId===r.senderId||!str(r.messageVersion,ID)||!str(r.planVersion,ID)||!str(r.configRevision,ID)||!str(r.sourceRevision,ID)||!str(r.bodyHash,HASH)||!str(r.manifestHash,HASH)||!Number.isInteger(r.chars)||r.chars<1||r.chars>1500||!Number.isInteger(r.segments)||r.segments<1||r.segments>10||r.maxPerPersonDay!==DISPATCH_MAX_MESSAGES_PER_PERSON)return false;
 if(r.kind==='job'){if(!str(r.jobId,NUM)||!str(r.appointmentId,NUM))return false;}
 else if(!['summary','shop_plan'].includes(r.kind)||r.jobId!==undefined||r.appointmentId!==undefined)return false;
 return r.key===[r.day,r.recipientId,r.kind,r.jobId??'',r.appointmentId??'',r.bodyHash].join('|');
}
async function jsonBounded(res:Response):Promise<unknown>{
 if(!res.body)return null;
 const reader=res.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let n=0,raw='';
 try{while(true){const c=await reader.read();if(c.done)break;n+=c.value.byteLength;if(n>LIMIT)return null;raw+=decoder.decode(c.value,{stream:true});}return JSON.parse(raw+decoder.decode());}
 catch{return null;}
 finally{try{await reader.cancel();}catch{/* no body/log disclosure */}reader.releaseLock();}
}
async function discard(r:Response){try{await r.body?.cancel();}catch{/* provider body never logged */}}
function receiptId(raw:unknown):string|null{
 // The OpenAPI schema is int64 but its example uses a decimal string. Never round a numeric
 // 64-bit id through JS; unsafe numeric JSON IDs are held for reconciliation, not guessed.
 const s=typeof raw==='number'&&Number.isSafeInteger(raw)?String(raw):typeof raw==='string'?raw:'';
 if(!/^[1-9]\d{0,18}$/.test(s))return null;
 try{return BigInt(s)<=9223372036854775807n?s:null;}catch{return null;}
}
/** Classify an actual response only. Accepted means provider accepted the request (pending or
 * success), with matching sender/recipient and receipt; not a claim of handset delivery.
 * A 200 failed/mismatched/missing receipt is unconfirmed; do not invent an HTTP refusal code.
 */
export async function classifyDispatchProvider(res:Response,expected:{from:string;to:string;message:string}):Promise<ProviderOutcome>{
 if(res.status!==200){await discard(res);return res.status>=400&&res.status<500&&![408,409,425,429].includes(res.status)?{status:'rejected',providerCode:res.status}:unknown();}
 const j=await jsonBounded(res);
 if(!record(j)||j.direction!=='outbound'||j.from_number!==expected.from||!Array.isArray(j.to_numbers)||j.to_numbers.length!==1||j.to_numbers[0]!==expected.to||!['pending','success'].includes(String(j.message_status))||!(j.message_delivery_result===undefined||j.message_delivery_result===null||j.message_delivery_result==='accepted')||(j.text!==undefined&&j.text!==null&&j.text!==expected.message))return unknown();
 const id=receiptId(j.id);return id?{status:'accepted',providerReceiptId:id}:unknown();
}

/** Creates per-run closures; no human JWT, no generic RPC, caller phone, sender line or send URL.
 * If existing server credentials cannot bind to exact Tech Check environment, fail closed.
 * The RPC returns the phone only on its unique successful atomic claim; it remains inside this
 * closure and is removed before provider invocation. Duplicate/pending claims cannot call send.
 * A claim is consumed synchronously before any transport await; there is no retry path.
 */
export function createScheduledDispatchTransport(options:Options):DispatchTransport{
 let project:string|undefined,service:string|undefined,key:string|undefined,from:string;
 try{project=options.env('SUPABASE_URL');if(project!==PROJECT)return {ready:false,reason:'wrong_project'};
  service=options.env('SUPABASE_SERVICE_ROLE_KEY');key=options.env('DIALPAD_API_KEY');from=officeLine(options.env('COS_TEXT_FROM'));
 }catch{return {ready:false,reason:'invalid_server_configuration'};}
 if(!secret(service)||!secret(key)||typeof options.fetch!=='function')return {ready:false,reason:'missing_server_credentials'};
 const serviceKey=service,providerKey=key;
 const held=new Map<string,HeldClaim>();let total=0;
 const call=async(name:'cos_scheduled_dispatch_claim_v1'|'cos_scheduled_dispatch_finish_v1',args:Record<string,unknown>)=>{
  // Fixed Tech Check origin and named two-RPC allowlist. No browser or actor JWT.
  const r=await options.fetch(PROJECT+'/rest/v1/rpc/'+name,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(args)});
  if(!r.ok){await discard(r);throw Error('Dispatch persistence unavailable');}
  const j=await jsonBounded(r);if(!record(j))throw Error('Dispatch persistence unavailable');return j;
 };
 async function claim(r:ClaimRequest):Promise<ClaimReply>{
  if(!claimValid(r)||total>=MAX_CLAIMS)return {status:'blocked'};
  // Copy immutable scalar claim data before sending; caller mutation cannot change held proof.
  const req={...r};
  // Count before awaits to keep the per-run bound under accidental concurrent invocation also.
  total++;
  const j=await call('cos_scheduled_dispatch_claim_v1',{p_key:req.key,p_day:req.day,p_recipient:req.recipientId,p_kind:req.kind,p_job:req.jobId??null,p_appointment:req.appointmentId??null,p_message_version:req.messageVersion,p_body_hash:req.bodyHash,p_plan_version:req.planVersion,p_manifest_hash:req.manifestHash,p_config_revision:req.configRevision,p_source_revision:req.sourceRevision,p_sender:req.senderId,p_chars:req.chars,p_segments:req.segments});
  if(j.status==='duplicate'&&['accepted','pending','unknown','rejected'].includes(String(j.previous)))return {status:'duplicate',previous:j.previous as 'accepted'|'pending'|'unknown'|'rejected'};
  if(j.status!=='claimed'||!str(j.claimId,UUID)||held.has(j.claimId)||j.recipientId!==req.recipientId||j.senderId!==req.senderId||typeof j.senderName!=='string'||!j.senderName.trim()||j.senderName.length>200||!str(j.phone,PHONE)||j.phone===from)return {status:'blocked'};
  held.set(j.claimId,{request:req,senderName:j.senderName,phone:j.phone,attempted:false,finished:false});
  // Never return a phone, token, body or arbitrary DB error to the runner.
  return {status:'claimed',claimId:j.claimId,recipientId:req.recipientId,senderId:req.senderId,senderName:j.senderName};
 }
 async function send(req:{claimId:string;recipientId:string;senderId:string;message:string}):Promise<ProviderOutcome>{
  const c=held.get(req?.claimId);if(!c||c.attempted||c.finished)return unknown();
  c.attempted=true; // Consume before any await, even if validation or transport fails.
  const phone=c.phone;c.phone='';let outcome:ProviderOutcome=unknown();
  try{
   if(req.recipientId!==c.request.recipientId||req.senderId!==c.request.senderId||typeof req.message!=='string'||req.message.length!==c.request.chars||await hash(req.message)!==c.request.bodyHash)return c.outcome=outcome;
   const sender=senderFirstName(c.senderName),prefix='COS: ',suffix=textOut('',sender).slice(prefix.length);
   if(!suffix||!req.message.startsWith(prefix)||!req.message.endsWith(suffix))return c.outcome=outcome;
   const words=req.message.slice(prefix.length,-suffix.length),policy=inspectTechText(words,sender);
   if(!policy.ok||policy.message!==req.message||policy.chars!==c.request.chars||policy.segments!==c.request.segments)return c.outcome=outcome;
   // Existing v8 provider contract: exactly one claimed phone and existing office sender.
   const response=await options.fetch(DIALPAD,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+providerKey,Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({from_number:from,to_numbers:[phone],text:req.message})});
   outcome=await classifyDispatchProvider(response,{from,to:phone,message:req.message});
  }catch{/* timeout, parse failure or network ambiguity: no retry, even if provider accepted */}
  c.outcome=outcome;return outcome;
 }
 async function finish(req:{claimId:string;outcome:ProviderOutcome}):Promise<void>{
  const c=held.get(req?.claimId);
  if(!c||!c.attempted||!c.outcome||c.finished||!req.outcome||!sameOutcome(c.outcome,req.outcome))throw Error('Dispatch receipt cannot be confirmed');
  c.finished=true; // Even if receipt RPC throws after writing, never repeat the send or receipt call.
  const o=c.outcome;
  const j=await call('cos_scheduled_dispatch_finish_v1',{p_claim:req.claimId,p_outcome:o.status,p_provider_receipt_id:o.status==='accepted'?o.providerReceiptId:null,p_provider_code:o.status==='rejected'?o.providerCode:null});
  if(j.ok!==true||j.outcome!==o.status)throw Error('Dispatch receipt cannot be confirmed');
  // Preserve the consumed local ID for the bounded run so a malformed duplicate DB response cannot
  // reintroduce it; erase only authoritative phone (already done) and provider response content.
 }
 return {ready:true,claim,send,finish};
}
