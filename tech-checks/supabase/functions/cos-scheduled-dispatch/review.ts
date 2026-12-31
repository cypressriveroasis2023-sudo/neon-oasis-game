// Draft private server-only compilation boundary. No HTTP handler, DB writes or source credentials.
// The caller supplies independently verified staff binding and job evidence; never accept a wall row
// or a client-provided manifest as equivalent. Recompile after the fresh exact mHelp source read.
import {assembleReviewedDispatch,type CandidateBatch,type ExactCandidate} from './source.ts';
import {bindCanonicalDescription,type CanonicalDescription} from './canonical.ts';
import {buildDispatchPlan,type DispatchPerson,type DispatchJob,type PrivateDispatchSource,type ShopPlan} from './plan.ts';
import type {DispatchPlan,DispatchPerson as RunnerPerson} from './runner.ts';
const sha=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
// Canonical JSON keys; array order is preserved because task steps and equipment/loadout order are reviewed.
function canonical(x:unknown):unknown{
 if(Array.isArray(x))return x.map(canonical);
 if(x&&typeof x==='object')return Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)]));
 return x;
}
export async function compileReviewedDispatch(input:{batch:CandidateBatch;people:DispatchPerson[];reviewed:Array<{ticketFingerprint:string;job:DispatchJob}>;holiday:PrivateDispatchSource['holiday'];version:string;shop?:ShopPlan;now:Date;sender:string;mode:'review'|'execute';canonicalRows?:ReadonlyArray<{candidate:ExactCandidate;description:CanonicalDescription|null}>}):Promise<{ok:true;plan:DispatchPlan;people:RunnerPerson[]}|{ok:false;reason:string}>{
 if(!input.batch.ok)return {ok:false,reason:'source_unverified'};
 try{
  let reviewed=input.reviewed;
  if(input.canonicalRows){
   // The optional server-only collector supplies exactly current description, not a second form.
   // Nonstandard/mismatched active jobs hold; excluded jobs retain current exact status evidence.
   reviewed=input.reviewed.map(r=>{
    if(!['open','return'].includes(r.job.status))return r;
    const m=input.canonicalRows!.filter(x=>x.candidate.appointmentId===r.job.appointmentId&&x.candidate.ticketId===r.job.ticketId&&x.candidate.fingerprint===r.ticketFingerprint);
    const job=m.length===1?bindCanonicalDescription(r.job,m[0].description):null;if(!job)throw Error('canonical_mismatch');return {...r,job};
   });
  }
  const source=assembleReviewedDispatch({...input,reviewed});if(!source)return {ok:false,reason:'private_review_or_binding_changed'};
  const preview=buildDispatchPlan(source,input.now,input.sender,input.mode);if(!preview.sourceReady)return {ok:false,reason:'private_plan_unverified'};
  // Bind the entire independently reviewed packet (including internal evidence not present in SMS),
  // not only public ticket summary or generated message. Timestamp freshness is independently enforced.
  const revision=await sha(JSON.stringify(canonical([input.batch.revision,source.day,source.approvedVersion,source.complete,source.latestReadOK,source.holiday,[...source.people].sort((a,b)=>a.id.localeCompare(b.id)),[...source.appointments].sort((a,b)=>a.appointmentId.localeCompare(b.appointmentId)),source.shop??null])));
  const people:RunnerPerson[]=source.people.map(p=>({id:p.id,role:p.role,dispatchKind:p.shopOnly?'shop':'service',active:p.active,enrolled:p.enrolled,availability:p.pto}));
  const appointments=source.appointments.map(j=>({id:j.appointmentId,jobId:j.workOrder,recipientId:j.recipientId,status:(j.status==='open'||j.status==='return'?'scheduled':j.status==='cancelled'?'withdrawn':'done') as 'scheduled'|'withdrawn'|'done',startUtc:j.start}));
  return {ok:true,people,plan:{day:source.day,version:preview.version,holiday:'working',source:{day:source.day,revision,readAt:source.readAt,complete:true,verified:true,appointments},messages:preview.messages.map(({recipientName:_name,...m})=>m)}};
 }catch{return {ok:false,reason:'private_plan_unverified'};}
}
