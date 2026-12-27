import {replyPrefix} from './replies.ts';
export type StaffKind = 'service'|'swap'|'equipment'|'po'|'receipt';
export const labels: Record<StaffKind,string> = {service:'Service job',swap:'Swap job',equipment:'Equipment',po:'PO',receipt:'Receipt'};
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const phone = /^\+1[2-9][0-9]{2}[2-9][0-9]{6}$/;
export const OFFICE = '+12815177600';
export function hasOfficeNumber(items:unknown):boolean {
  return Array.isArray(items) && items.some(item => {
    if (!item || typeof item !== 'object' || !['office','department','callcenter','user'].includes(String(item.target_type ?? ''))) return false;
    const raw=String(item.number ?? '').trim();
    if (!/^\+?[0-9(). -]+$/.test(raw)) return false;
    const digits=raw.replace(/\D/g,'');
    return (digits.length===10?'+1'+digits:'+'+digits)===OFFICE;
  });
}
export const quiet = (now = new Date()) => {const hour=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',hourCycle:'h23'}).format(now));return hour<8||hour>=21;};
export type CaseStatus='needs_review'|'verified_action'|'blocked'|'not_actionable';
export type StaffAsk = {action:'setup'}|{action:'test_welcome';request:string}|{action:'inbox'}|{action:'handled';event:string}|{action:'enroll';staff:string}|{action:'review_case';request:string;event:string;status:CaseStatus;kind:StaffKind|null;reference:string|null;note:string}|{action:'send';request:string;staff:string;kind:StaffKind;reference:string;need:string};
export function readStaffAsk(body: unknown): StaffAsk|null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const a=body as Record<string,unknown>;
  if(a.action==='test_welcome'&&Object.keys(a).length===2&&typeof a.request==='string'&&uuid.test(a.request))return {action:'test_welcome',request:a.request};
  if ((a.action==='setup'||a.action==='inbox') && Object.keys(a).length===1) return {action:a.action};
  if(a.action==='handled'&&Object.keys(a).length===2&&typeof a.event==='string'&&/^[A-Za-z0-9_-]{1,40}$/.test(a.event))return {action:'handled',event:a.event};
  if(a.action==='enroll'&&Object.keys(a).length===2&&typeof a.staff==='string'&&/^[a-z][a-z0-9_-]{1,39}$/.test(a.staff))return {action:'enroll',staff:a.staff};
  if(a.action==='review_case'){
    if(Object.keys(a).length!==7||typeof a.request!=='string'||!uuid.test(a.request)||typeof a.event!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(a.event)||!['needs_review','verified_action','blocked','not_actionable'].includes(String(a.status))||typeof a.note!=='string')return null;
    const note=a.note.trim(),kind=a.kind,ref=typeof a.reference==='string'?a.reference.trim().toUpperCase():a.reference;
    if(note.length<5||note.length>300||/https?:|www\.|[\x00-\x1f\x7f]|password|passcode|credit card|bank account/i.test(note)||((kind===null)!==(ref===null))||(kind!==null&&(typeof kind!=='string'||!Object.hasOwn(labels,kind)))||(ref!==null&&(typeof ref!=='string'||!/^[A-Z0-9#._-]{1,32}$/.test(ref)))||(a.status==='verified_action'&&ref===null))return null;
    return {action:'review_case',request:a.request,event:a.event,status:a.status as CaseStatus,kind:kind as StaffKind|null,reference:ref as string|null,note};
  }

  if (a.action!=='send' || Object.keys(a).some(k=>!['action','request','staff','kind','reference','need'].includes(k)) ||
      typeof a.request!=='string'||!uuid.test(a.request)||typeof a.staff!=='string'||!/^[a-z][a-z0-9_-]{1,39}$/.test(a.staff)||
      typeof a.kind!=='string'||!Object.hasOwn(labels,a.kind)||typeof a.reference!=='string'||typeof a.need!=='string') return null;
  const ref=a.reference.trim().toUpperCase(), need=a.need.trim().replace(/\s+/g,' ');
  if(!/^[A-Z0-9#._-]{1,32}$/.test(ref)||need.length<5||need.length>180||
      /https?:|www\.|[\x00-\x1f\x7f]|\b(?:password|passcode|api key|credit card|bank account)\b/i.test(a.need))return null;
  return {action:'send',request:a.request,staff:a.staff,kind:a.kind as StaffKind,reference:ref,need};
}
export const message = (a:Extract<StaffAsk,{action:'send'}>) =>
  `Cameras Onsite Support Contact: ${labels[a.kind]} ${a.reference}. ${a.need} Please update the record when complete. Reply with ${replyPrefix(a.request)} and your update. Thank you.`;
export const testWelcome=(id:string)=>`Cameras Onsite Support Contact: TEST ONLY. Please save and pin this conversation, then reply DONE. Text a synthetic PO request (vendor, amount, purpose) and synthetic ticket question (ticket, unit/stand, work notes). For test ticket follow-up include ${replyPrefix(id)}. No real job, PO or purchase will be changed; pictures belong in mHelp.`;
export type StaffState = 'sent'|'failed'|'unknown'|'already'|'off'|'cap'|'quiet'|'unverified_recipient'|'forbidden'|'invalid';
export type StaffDeps = {
  target:(staff:string)=>Promise<unknown>; hash:(p:string)=>Promise<string>;
  claim:(a:Extract<StaffAsk,{action:'send'}>,p:string,h:string)=>Promise<unknown>;
  finish:(id:string,state:'sent'|'failed'|'unknown',receipt:{http:number|null;providerId:string|null})=>Promise<unknown>;
  senderReady:()=>Promise<boolean>; send:(phone:string,text:string)=>Promise<Response>;
  isQuiet:()=>boolean;
};
export async function providerReceipt(r:Response):Promise<string|null>{
 if(!r.ok||!r.body)return null;
 const reader=r.body.getReader();let bytes=0,raw='';const decoder=new TextDecoder();
 try{while(true){const x=await reader.read();if(x.done)break;bytes+=x.value.length;if(bytes>32768){await reader.cancel();return null;}raw+=decoder.decode(x.value,{stream:true});}raw+=decoder.decode();
 const parsed=JSON.parse(raw);if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||!Object.hasOwn(parsed,'message_id')&&!Object.hasOwn(parsed,'id'))return null;
 const ids=[...new Set([...raw.matchAll(/"(?:message_id|id)"\s*:\s*(?:"([A-Za-z0-9_-]{1,80})"|(\d{1,24})(?=\s*[,}]))/g)].map(m=>m[1]??m[2]))];return ids.length===1?ids[0]:null;
 }catch{return null;}finally{reader.releaseLock();}
}
export async function sendStaff(a:Extract<StaffAsk,{action:'send'}>, d:StaffDeps,body=message(a)):Promise<{state:StaffState}> {
  if(d.isQuiet())return {state:'quiet'};
  const p=await d.target(a.staff);
  if(typeof p!=='string'||!phone.test(p))return {state:'unverified_recipient'};
  if(!await d.senderReady())return {state:'failed'}; // no claim/no send if office line unavailable
  const hash=await d.hash(p), claim=await d.claim(a,p,hash);
  if(claim!=='new')return {state:['already','off','cap','quiet','unverified_recipient','forbidden','invalid'].includes(String(claim))?claim as StaffState:'failed'};
  let state:'sent'|'failed'|'unknown',receipt:{http:number|null;providerId:string|null}={http:null,providerId:null};
  try {const r=await d.send(p,body);state=r.ok?'sent':r.status>=500||r.status===408||r.status===429?'unknown':'failed';receipt={http:r.status,providerId:await providerReceipt(r)};} catch {state='unknown';}
  try {if(await d.finish(a.request,state,receipt)!==true) return {state:'unknown'};}catch{return {state:'unknown'};}
  return {state};
}
