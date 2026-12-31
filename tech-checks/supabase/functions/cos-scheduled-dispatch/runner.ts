/** Disabled-by-default dispatch orchestrator. No network, cron, DB or production adapter here.
 * The injected claim must atomically recheck the approved plan, recipient eligibility and shared
 * office-sender budget, persist the idempotency key before transport, and hold pending/unknown claims.
 * A caller must never implement claim with a read-then-send or retry an uncertain provider attempt.
 */
import {inspectTechText, senderFirstName} from '../cos-tech-text/smsPolicy.ts';

export const DEFAULT_DISPATCH_CT='07:00';
export const DISPATCH_MAX_MESSAGES_PER_PERSON=10;
const MAX_AGE_MS=15*60_000, SLOT_MINUTES=15;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID=/^[a-z0-9_.:-]{1,120}$/i;
const SHA256=/^[a-f0-9]{64}$/;
export type DispatchKind='summary'|'job'|'shop_plan';
export type DispatchMessage={recipientId:string;kind:DispatchKind;jobId?:string;appointmentId?:string;version:string;words:string;};
export type DispatchPerson={id:string;role:'service'|'it'|'owner'|string;dispatchKind:'service'|'shop';active:boolean;enrolled:boolean;availability:'working'|'off'|'unknown'};
export type Appointment={id:string;jobId:string;recipientId:string;status:'scheduled'|'done'|'withdrawn';startUtc:string;};
export type DispatchSource={day:string;revision:string;readAt:string;complete:boolean;verified:boolean;appointments:Appointment[];};
export type DispatchPlan={day:string;version:string;source:DispatchSource;holiday:'working'|'closed'|'unknown';messages:DispatchMessage[];};
export type DispatchConfig={enabled:boolean;timeCt?:string;revision:string;senderId:string;senderName:string;recipientIds:string[];approval:{approvedBy:string;approvedAt:string;reviewedReadAt:string;planVersion:string;manifestHash:string;sourceRevision:string;configRevision:string};};
export type ClaimRequest={key:string;day:string;recipientId:string;kind:DispatchKind;jobId?:string;appointmentId?:string;messageVersion:string;bodyHash:string;planVersion:string;manifestHash:string;configRevision:string;sourceRevision:string;senderId:string;chars:number;segments:number;maxPerPersonDay:number;};
export type ClaimReply={status:'claimed';claimId:string;recipientId:string;senderId:string;senderName:string}|{status:'duplicate';previous:'accepted'|'pending'|'unknown'|'rejected'}|{status:'blocked'};
export type ProviderOutcome={status:'accepted';providerReceiptId:string}|{status:'rejected';providerCode:number}|{status:'unknown'};
export type DispatchResult={status:'disabled'|'not_due'|'hold'|'complete';reason?:string;results:{key:string;recipientId:string;kind:DispatchKind;jobId?:string;status:'accepted'|'rejected'|'unknown'|'duplicate'|'held'|'skipped';reason?:string}[]};
export type DispatchDeps={now:Date;config?:DispatchConfig;plan?:DispatchPlan;people:DispatchPerson[];claim:(request:ClaimRequest)=>Promise<ClaimReply>;send:(request:{claimId:string;recipientId:string;senderId:string;message:string})=>Promise<ProviderOutcome>;finish:(request:{claimId:string;outcome:ProviderOutcome})=>Promise<void>};

/** ICU timezone conversion, including DST; never use host local or a fixed UTC offset. */
export function centralSlot(now:Date){
 if(!Number.isFinite(now.getTime()))return null;
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',weekday:'short'}).formatToParts(now).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
 return {day:`${p.year}-${p.month}-${p.day}`,minutes:Number(p.hour)*60+Number(p.minute),weekday:p.weekday};
}
const digest=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const validId=(v:unknown):v is string=>typeof v==='string'&&ID.test(v);
const validUUID=(v:unknown):v is string=>typeof v==='string'&&UUID.test(v);
const bodyKey=(m:DispatchMessage)=>`${m.recipientId.toLowerCase()}|${m.kind}|${m.jobId??''}|${m.appointmentId??''}`;
/** Bind approval to exact plans, source revision and configured sender/recipient scopes.
 * The freshness timestamp is not content: a new exact-source read may verify the same reviewed
 * revision without a morning click. The immutable review timestamp is validated separately. */
export async function dispatchManifestHash(plan:DispatchPlan,config:Pick<DispatchConfig,'revision'|'senderId'|'senderName'|'recipientIds'|'timeCt'>){
 const appointments=plan.source.appointments.map(a=>[a.id,a.jobId,a.recipientId.toLowerCase(),a.status,a.startUtc]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 const messages=plan.messages.map(m=>[bodyKey(m),m.version,m.words]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 return digest(JSON.stringify([plan.day,plan.version,plan.holiday,plan.source.day,plan.source.revision,plan.source.complete,plan.source.verified,appointments,config.revision,config.senderId.toLowerCase(),config.senderName,config.timeCt??DEFAULT_DISPATCH_CT,[...config.recipientIds.map(v=>v.toLowerCase())].sort(),messages]));
}
function verdict(raw:unknown):ProviderOutcome{
 if(!raw||typeof raw!=='object')return {status:'unknown'};
 const r=raw as Record<string,unknown>;
 // An explicit provider acceptance needs a provider receipt, not an optimistic local status.
 if(r.status==='accepted'&&validId(r.providerReceiptId))return {status:'accepted',providerReceiptId:r.providerReceiptId};
 // 408/409/425/429 and server failures are not safe as definitive non-delivery here.
 if(r.status==='rejected'&&typeof r.providerCode==='number'&&Number.isInteger(r.providerCode)&&r.providerCode>=400&&r.providerCode<500&&![408,409,425,429].includes(r.providerCode))return {status:'rejected',providerCode:r.providerCode};
 return {status:'unknown'};
}

/** Pure orchestration. A complete set per person is validated before the first claim or send. */
export async function runScheduledDispatch(deps:DispatchDeps):Promise<DispatchResult>{
 const {config:c,plan:p,people}=deps;
 const result:DispatchResult={status:'hold',results:[]};
 const stop=(status:DispatchResult['status'],reason:string):DispatchResult=>({...result,status,reason});
 if(c?.enabled!==true)return stop('disabled','not_enabled');
 const slot=centralSlot(deps.now), time=c.timeCt??DEFAULT_DISPATCH_CT;
 if(!slot||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return stop('hold','invalid_time');
 const [h,m]=time.split(':').map(Number), minute=h*60+m;
 if(!['Mon','Tue','Wed','Thu','Fri'].includes(slot.weekday)||slot.minutes<minute||slot.minutes>=minute+SLOT_MINUTES)return stop('not_due','outside_weekday_slot');
 if(!p||p.day!==slot.day||p.source?.day!==slot.day||p.source.complete!==true||p.source.verified!==true)return stop('hold','source_unverified');
 if(p.holiday==='closed')return stop('not_due','holiday');
 if(p.holiday!=='working')return stop('hold','holiday_unknown');
 const read=Date.parse(p.source.readAt), readSlot=centralSlot(new Date(read));if(!Number.isFinite(read)||read>deps.now.getTime()||deps.now.getTime()-read>MAX_AGE_MS||readSlot?.day!==slot.day||readSlot.minutes<minute)return stop('hold','source_stale');
 if(typeof c.senderName!=='string'||!validId(c.revision)||!validId(p.version)||!validId(p.source.revision)||!validUUID(c.senderId)||!senderFirstName(c.senderName)||!Array.isArray(c.recipientIds)||!c.recipientIds.length||c.recipientIds.length>3||!c.recipientIds.every(validUUID))return stop('hold','invalid_scope');
 const eligible=new Set(c.recipientIds.map(v=>v.toLowerCase()));if(eligible.size!==c.recipientIds.length||eligible.has(c.senderId.toLowerCase()))return stop('hold','invalid_scope');
 const a=c.approval,at=Date.parse(a?.approvedAt),reviewed=Date.parse(a?.reviewedReadAt);
 if(!a||!validUUID(a.approvedBy)||a.approvedBy.toLowerCase()!==c.senderId.toLowerCase()||!Number.isFinite(at)||!Number.isFinite(reviewed)||reviewed>at||reviewed>read||at-reviewed>MAX_AGE_MS||at<deps.now.getTime()-8*86400_000||at>deps.now.getTime()||a.planVersion!==p.version||a.configRevision!==c.revision||a.sourceRevision!==p.source.revision||!SHA256.test(a.manifestHash))return stop('hold','approval_missing');
 if(!Array.isArray(p.messages)||p.messages.length>3*DISPATCH_MAX_MESSAGES_PER_PERSON||!Array.isArray(p.source.appointments)||p.source.appointments.length>200)return stop('hold','plan_unverified');
 // Validate shapes before hashing; malformed cross-project IDs never reach a claim.
 if(!p.messages.every(v=>v&&validUUID(v.recipientId)&&['summary','job','shop_plan'].includes(v.kind)&&validId(v.version)&&typeof v.words==='string'&&v.words.length<=1500&&(!v.jobId||validId(v.jobId))&&(!v.appointmentId||validId(v.appointmentId))))return stop('hold','plan_unverified');
 if(!p.source.appointments.every(v=>v&&validId(v.id)&&validId(v.jobId)&&validUUID(v.recipientId)&&['scheduled','done','withdrawn'].includes(v.status)&&Number.isFinite(Date.parse(v.startUtc))&&(v.status!=='scheduled'||centralSlot(new Date(v.startUtc))?.day===slot.day)))return stop('hold','source_unverified');
 let manifest:string;try{manifest=await dispatchManifestHash(p,c);}catch{return stop('hold','plan_unverified');}
 if(manifest!==a.manifestHash)return stop('hold','approval_changed');
 if(!Array.isArray(people))return stop('hold','recipient_identity_unavailable');
 const byPerson=new Map<string,DispatchPerson>();
 for(const v of people){if(!v||!validUUID(v.id))continue;const id=v.id.toLowerCase();if(byPerson.has(id))return stop('hold','recipient_identity_ambiguous');byPerson.set(id,v);}
 const msgKeys=new Set<string>();for(const v of p.messages){const id=v.recipientId.toLowerCase();if(!eligible.has(id)||msgKeys.has(bodyKey(v)))return stop('hold','recipient_or_message_ambiguous');msgKeys.add(bodyKey(v));}
 const apptIds=new Set<string>();for(const v of p.source.appointments){if(apptIds.has(v.id))return stop('hold','appointment_ambiguous');apptIds.add(v.id);}
 for(const id of eligible){
  const staff=byPerson.get(id),mine=p.messages.filter(v=>v.recipientId.toLowerCase()===id);
  const mark=(reason:string,status:'held'|'skipped'='held')=>{const rows=mine.length?mine:[{recipientId:id,kind:staff?.dispatchKind==='shop'?'shop_plan':'summary'} as DispatchMessage];for(const v of rows)result.results.push({key:bodyKey(v),recipientId:id,kind:v.kind,jobId:v.jobId,status,reason});};
  const hold=(reason:string)=>mark(reason);
  // Only these exact approved active, enrolled service/shop accounts; no arbitrary owner or contact.
  if(!staff||!staff.active||!staff.enrolled||!((staff.role==='service'&&staff.dispatchKind==='service')||(staff.role==='it'&&staff.dispatchKind==='shop'))){hold('recipient_not_eligible');continue;}
  if(staff.availability!=='working'){mark(staff.availability==='off'?'pto_or_off':'availability_unknown',staff.availability==='off'?'skipped':'held');continue;}
  const appts=p.source.appointments.filter(x=>x.recipientId.toLowerCase()===id&&x.status==='scheduled');
  if(!mine.length){if(appts.length||staff.dispatchKind==='shop')hold('plan_missing');continue;}
  if(mine.length>DISPATCH_MAX_MESSAGES_PER_PERSON){hold('recipient_budget');continue;}
  if(staff.dispatchKind==='service'){
   if(mine.filter(x=>x.kind==='summary'&&!x.jobId&&!x.appointmentId).length!==1||mine.length!==1+appts.length||mine.some(x=>x.kind==='shop_plan')||mine.some(x=>x.kind==='job'&&(!x.jobId||!x.appointmentId||!appts.some(y=>y.id===x.appointmentId&&y.jobId===x.jobId)))||appts.some(y=>!mine.some(x=>x.kind==='job'&&x.appointmentId===y.id&&x.jobId===y.jobId))){hold('appointment_set_mismatch');continue;}
  }else if(mine.length!==1||mine[0].kind!=='shop_plan'||mine[0].jobId||mine[0].appointmentId||appts.length){hold('shop_plan_not_separate');continue;}
  const sender=senderFirstName(c.senderName);
  // Validate whole set first to avoid sending a route summary without its job cards.
  const prepared=await Promise.all(mine.map(async v=>{const body=inspectTechText(v.words,sender);return {v,body,hash:await digest(body.message)};}));
  if(prepared.some(v=>!v.body.ok)){hold('sms_limit');continue;}
  // Summary first; job cards in actual appointment order (shop separate).
  const start=(v:DispatchMessage)=>appts.find(x=>x.id===v.appointmentId)?.startUtc??'';
  prepared.sort((x,y)=>(x.v.kind==='summary'?-1:y.v.kind==='summary'?1:start(x.v).localeCompare(start(y.v))));
  let halted=false;
  for(const {v,body,hash} of prepared){
   // Content hash is stable across plan versions: unchanged texts never get a second key.
   const key=[slot.day,bodyKey(v),hash].join('|'), item={key,recipientId:id,kind:v.kind,jobId:v.jobId};
   if(halted){result.results.push({...item,status:'held',reason:'prior_message_unconfirmed'});continue;}
   let claim:ClaimReply;
   try{claim=await deps.claim({key,day:slot.day,recipientId:id,kind:v.kind,jobId:v.jobId,appointmentId:v.appointmentId,messageVersion:v.version,bodyHash:hash,planVersion:p.version,manifestHash:manifest,configRevision:c.revision,sourceRevision:p.source.revision,senderId:c.senderId.toLowerCase(),chars:body.chars,segments:body.segments,maxPerPersonDay:DISPATCH_MAX_MESSAGES_PER_PERSON});}
   catch{result.results.push({...item,status:'held',reason:'claim_unconfirmed'});halted=true;continue;}
   if(!claim||typeof claim!=='object'){result.results.push({...item,status:'held',reason:'claim_unconfirmed'});halted=true;continue;}
   if(claim.status==='duplicate'){
    if(claim.previous==='accepted'){result.results.push({...item,status:'duplicate',reason:'already_accepted'});continue;}
    result.results.push({...item,status:'held',reason:'prior_claim_unconfirmed'});halted=true;continue;
   }
   if(claim.status!=='claimed'){result.results.push({...item,status:'held',reason:'claim_blocked'});halted=true;continue;}
   // Atomic claim must prove exact recipient/sender; profile changes cannot redirect a send.
   const valid=validId(claim.claimId)&&validUUID(claim.recipientId)&&validUUID(claim.senderId)&&claim.recipientId.toLowerCase()===id&&claim.senderId.toLowerCase()===c.senderId.toLowerCase()&&senderFirstName(claim.senderName)===sender;
   if(!valid){result.results.push({...item,status:'held',reason:'claim_identity_changed'});halted=true;continue;}
   let outcome:ProviderOutcome;
   try{outcome=verdict(await deps.send({claimId:claim.claimId,recipientId:id,senderId:c.senderId.toLowerCase(),message:body.message}));}
   catch{outcome={status:'unknown'};}
   try{await deps.finish({claimId:claim.claimId,outcome});}
   catch{result.results.push({...item,status:'unknown',reason:'receipt_not_persisted'});halted=true;continue;}
   result.results.push({...item,status:outcome.status,reason:outcome.status==='unknown'?'provider_unconfirmed':undefined});
   // Never automatically resend a rejected, ambiguous, pending or failed-receipt claim.
   if(outcome.status!=='accepted')halted=true;
  }
 }
 result.status=result.results.some(x=>x.status==='held'||x.status==='unknown'||x.status==='rejected')?'hold':'complete';
 return result;
}
