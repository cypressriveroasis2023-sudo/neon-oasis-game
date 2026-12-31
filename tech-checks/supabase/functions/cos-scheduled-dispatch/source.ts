// Draft exact-day source boundary. Known GET contracts only, same injected quota-admitted token fetch
// as cos-mhelp-schedule. No new endpoint registration, credential, public/TV change or live call.
import {extractCanonicalTicketDescription,type CanonicalDescription} from './canonical.ts';
import {centralDay,ticketStatus,jobKind} from '../cos-mhelp-schedule/index.ts';
import {normalizeMhelpId,normalizeStatusId,projectStatusLabels} from '../cos-mhelp-ticket-census/project.ts';
import type {DispatchJob,DispatchKind,DispatchPerson,PrivateDispatchSource,ShopPlan} from './plan.ts';
const API='https://connect.mhelpdesk.com/api/v1.0';
const row=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const maxRows=60;
const sha=async(x:unknown)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x)))),b=>b.toString(16).padStart(2,'0')).join('');
export type ExactCandidate={appointmentId:string;ticketId:string;workOrder:string;teamId:string;start:string;end:string;status:DispatchJob['status'];kind:DispatchKind;fingerprint:string};
export type CandidateBatch={ok:true;day:string;readAt:string;revision:string;candidates:ExactCandidate[]}|{ok:false;day:string;reason:string};
async function bounded(response:Response,limit=4194304):Promise<unknown>{if(!response.ok||!response.body)throw Error('read_failed');const reader=response.body.getReader();let size=0;const dec=new TextDecoder();let raw='';try{while(true){const c=await reader.read();if(c.done)break;size+=c.value.byteLength;if(size>limit)throw Error('read_too_large');raw+=dec.decode(c.value,{stream:true});}return JSON.parse(raw+dec.decode());}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}}
/** Fetch only the current appointment set, dictionary, and exact associated ticket IDs. No raw ticket/notes/credentials are returned or retained. */
export async function readExactCandidates(options:{portalId:string;now:Date;targetDay?:string;mhelpFetch:typeof fetch;collectCanonical?:(items:ReadonlyArray<{candidate:ExactCandidate;description:CanonicalDescription|null}>)=>void}):Promise<CandidateBatch>{
 const today=centralDay(options.now);const target=options.targetDay??today.day;
 const targetDate=new Date(target+'T12:00:00Z'),todayDate=new Date(today.day+'T12:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(target)||!Number.isFinite(+targetDate)||targetDate.toISOString().slice(0,10)!==target||+targetDate<+todayDate||+targetDate>+todayDate+7*86400_000)return {ok:false,day:today.day,reason:'target_day_unverified'};
 const day=centralDay(targetDate);const fail=(reason:string):CandidateBatch=>({ok:false,day:day.day,reason});
 const portal=normalizeMhelpId(options.portalId);if(!portal)return fail('portal_unverified');const prefix='/portal/'+portal;
 const get=async(path:string,params?:Record<string,string>)=>{const url=new URL(API+prefix+path);for(const [k,v] of Object.entries(params||{}))url.searchParams.set(k,v);return bounded(await options.mhelpFetch(url.href,{method:'GET',headers:{Authorization:'Bearer saved',Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000)}));};
 try{
  const body=await get('/Appointments',{startDateUtc:day.startUtc,endDateUtc:day.endUtc,pageSize:'500',sort:'StartUtc'});if(!row(body)||!Number.isSafeInteger(body.totalRows)||Number(body.totalRows)<0||Number(body.totalRows)>maxRows)return fail('appointment_count_unverified');
  const sets=['results','Results','data','Data'].filter(k=>Array.isArray(body[k]));if(sets.length!==1)return fail('appointment_page_unverified');const appts=body[sets[0]] as unknown[];if(appts.length!==body.totalRows)return fail('appointment_page_incomplete');
  const dict=new Map(projectStatusLabels(await get('/ticketstatus')).map(r=>[r.statusId,r.label]));
  const out:ExactCandidate[]=[];const canonicalRows:Array<{candidate:ExactCandidate;description:CanonicalDescription|null}>=[];const seen=new Set<string>(),seenTickets=new Set<string>(),seenOrders=new Set<string>();
  for(const a of appts){if(!row(a))return fail('appointment_shape_unverified');const aid=normalizeMhelpId(a.id);if(!aid||seen.has(aid))return fail('appointment_identity_unverified');seen.add(aid);
   if(a.isDeleted===true||a.isHidden===true)continue;
   const tid=normalizeMhelpId(a.ticketId),team=normalizeMhelpId(a.teamId),start=typeof a.startUTC==='string'?Date.parse(a.startUTC):NaN,end=typeof a.endUTC==='string'?Date.parse(a.endUTC):NaN;
   if(!tid||!team||seenTickets.has(tid)||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||start<Date.parse(day.startUtc)||start>=Date.parse(day.endUtc)||a.isAllDay===true)return fail('appointment_identity_unverified');seenTickets.add(tid);
   const t=await get('/Tickets/'+tid);if(!row(t)||normalizeMhelpId(t.ticketId)!==tid||normalizeMhelpId(t.portalId)!==portal)return fail('ticket_identity_unverified');
   const workOrder=normalizeMhelpId(t.ticketNumber),statusID=normalizeStatusId(t.statusId);if(!workOrder||statusID===null||typeof t.subject!=='string'||typeof t.typeName!=='string'||typeof t.summary!=='string')return fail('ticket_shape_unverified');
   const job=jobKind(t.typeName),rawStatus=ticketStatus(dict.get(statusID));if(rawStatus==='other'||rawStatus==='unverified'||(rawStatus==='open'&&job.stage==='done'))return fail('ticket_status_unverified');const status=rawStatus==='open'&&job.stage==='return'?'return':rawStatus;
   const kindMap:Record<string,DispatchKind>={'Service call':'service','Pick-up':'pickup','Pick-up (non-payment)':'pickup','Delivery':'delivery','Unit swap':'swap','Stand swap':'swap','Modem swap':'swap','Move units':'move','Installation':'installation','Inspection':'inspection','Spider web clean':'service','Emergency':'service'};const kind=kindMap[job.job];if(!kind)return fail('ticket_type_unverified');if(seenOrders.has(workOrder))return fail('work_order_ambiguous');seenOrders.add(workOrder);
   // Fingerprint only known exact provider fields, never persist raw data or infer field semantics.
   // Any changed appointment time, assignment, ticket status/scope must invalidate supervisor review.
   const fingerprint=await sha([aid,tid,workOrder,team,start,end,statusID,t.typeName,t.subject,t.summary,normalizeMhelpId(t.customerId),typeof a.subject==='string'?a.subject:null,typeof a.description==='string'?a.description:null]);
   const candidate={appointmentId:aid,ticketId:tid,workOrder,teamId:team,start:new Date(start).toISOString(),end:new Date(end).toISOString(),status,kind,fingerprint};out.push(candidate);
   if(options.collectCanonical)canonicalRows.push({candidate,description:extractCanonicalTicketDescription(t.summary)});
  }
  out.sort((a,b)=>a.start.localeCompare(b.start)||a.appointmentId.localeCompare(b.appointmentId));const revision=await sha(out);
  // Explicit internal collector only, after complete exact source validation. Never part of candidate
  // batch, wall projection, logs or client response. Parsed text is not independent authorization.
  options.collectCanonical?.(canonicalRows);return {ok:true,day:day.day,readAt:options.now.toISOString(),revision,candidates:out};
 }catch{return fail('source_read_failed');}
}
/** Supervisor-reviewed private fields are never generated from the wall or inferred from free-form notes.
 * Exact ticket fingerprint+appointment+team binding must still match; absent or changed evidence returns no source.
 * PTO/holiday, current recipient eligibility, current ticket history/attachments and equipment must be independently
 * verified by future authorized source adapters; the source contract is not a human impersonation grant.
 */
export function assembleReviewedDispatch(input:{batch:CandidateBatch;people:DispatchPerson[];reviewed:Array<{ticketFingerprint:string;job:DispatchJob}>;holiday:PrivateDispatchSource['holiday'];version:string;shop?:ShopPlan}):PrivateDispatchSource|null{
 const b=input.batch;if(!b.ok)return null;const appointments:DispatchJob[]=[];
 for(const c of b.candidates){const matches=input.reviewed.filter(r=>r.ticketFingerprint===c.fingerprint&&r.job.appointmentId===c.appointmentId&&r.job.ticketId===c.ticketId&&r.job.workOrder===c.workOrder&&r.job.teamId===c.teamId&&r.job.start===c.start&&r.job.end===c.end&&r.job.status===c.status&&r.job.kind===c.kind&&r.job.privateEvidenceVerified);
  if(matches.length!==1)return null;const job=matches[0].job;const person=input.people.find(p=>p.teamId===c.teamId&&p.id===job.recipientId&&p.role==='service'&&p.active&&p.enrolled);if(!person)return null;appointments.push(job);}
 if(input.reviewed.length!==appointments.length)return null;return {day:b.day,readAt:b.readAt,complete:true,latestReadOK:true,holiday:input.holiday,approvedVersion:input.version,people:input.people,appointments,shop:input.shop};
}
