// Read-only PO Tracker commissioning client. Fixed backend address; no arbitrary paths, request data or storage.
const ENDPOINT = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-po-tracker-preflight';
export type PoTrackerFacts = {
  targetYear: 2027; targetTabExists: boolean; currentProtected: boolean;
  oldHeader: boolean; targetHeader: boolean; counter: number|null; highestObservedIssued: number|null;
  candidateIfReconciled: number|null; counterMatchesCandidate: boolean; duplicateCount: number;
  legacyDuplicateCount: number; forwardDuplicateCount: number; invalidNumberCount: number;
  usedWithoutNumberCount: number; blankNumberedCount: number; layoutEligibleForFurtherReview: boolean;
  canIssue: false;
};
export type PoTrackerRead =
  | {ok:true; facts:PoTrackerFacts}
  | {ok:false; code:'not_commissioned'|'owner_only'|'sign_in_required'|'endpoint_unavailable'|'response_unverified'|'aborted'};
const positiveOrNull=(v:unknown):v is number|null=>v===null || (typeof v==='number'&&Number.isSafeInteger(v)&&v>0);
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=100000;
function bool(v:unknown):v is boolean{return typeof v==='boolean'}
export function validatePoTrackerFacts(value:unknown):PoTrackerFacts|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const v=value as Record<string,unknown>;
 if(v.ok!==true||v.state!=='read_verified'||v.accountMatch!==true||v.workbookMatch!==true||v.readOnly!==true||
   v.canIssue!==false||v.targetYear!==2027||
   !bool(v.targetTabExists)||!bool(v.currentProtected)||!bool(v.oldHeader)||!bool(v.targetHeader)||
   !positiveOrNull(v.counter)||!positiveOrNull(v.highestObservedIssued)||!positiveOrNull(v.candidateIfReconciled)||
   !bool(v.counterMatchesCandidate)||!count(v.duplicateCount)||!count(v.legacyDuplicateCount)||!count(v.forwardDuplicateCount)||
   v.legacyDuplicateCount+v.forwardDuplicateCount!==v.duplicateCount||!count(v.invalidNumberCount)||
   !count(v.usedWithoutNumberCount)||!count(v.blankNumberedCount)||!bool(v.layoutEligibleForFurtherReview))return null;
 if(v.layoutEligibleForFurtherReview&&(!v.targetTabExists||!v.currentProtected||!v.oldHeader||!v.targetHeader||
   v.duplicateCount!==0||v.invalidNumberCount!==0||v.usedWithoutNumberCount!==0))return null;
 if(v.counterMatchesCandidate!==(v.counter!==null&&v.counter===v.candidateIfReconciled))return null;
 // Explicit projection: raw tab rows, duplicate coordinates, errors, token and arbitrary extra data never reach UI.
 return {targetYear:2027,targetTabExists:v.targetTabExists,currentProtected:v.currentProtected,oldHeader:v.oldHeader,
  targetHeader:v.targetHeader,counter:v.counter,highestObservedIssued:v.highestObservedIssued,candidateIfReconciled:v.candidateIfReconciled,
  counterMatchesCandidate:v.counterMatchesCandidate,duplicateCount:v.duplicateCount,legacyDuplicateCount:v.legacyDuplicateCount,
  forwardDuplicateCount:v.forwardDuplicateCount,invalidNumberCount:v.invalidNumberCount,usedWithoutNumberCount:v.usedWithoutNumberCount,
  blankNumberedCount:v.blankNumberedCount,layoutEligibleForFurtherReview:v.layoutEligibleForFurtherReview,canIssue:false};
}
// The UI wrapper passes only the current authenticated same-origin parent token bridge; test adapters are synthetic.
export async function requestPoTrackerFacts(opts:{commissioned:boolean;owner:boolean;readToken:()=>Promise<string|null>;
 fetcher:typeof fetch;signal?:AbortSignal}):Promise<PoTrackerRead>{
 if(!opts.owner)return {ok:false,code:'owner_only'};
 if(!opts.commissioned)return {ok:false,code:'not_commissioned'};
 if(opts.signal?.aborted)return {ok:false,code:'aborted'};
 try{
  const token=await opts.readToken();
  if(opts.signal?.aborted)return {ok:false,code:'aborted'};
  if(!token)return {ok:false,code:'sign_in_required'};
  const response=await opts.fetcher(ENDPOINT,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:'{}',cache:'no-store',redirect:'error',signal:opts.signal});
  if(opts.signal?.aborted)return {ok:false,code:'aborted'};
  if(response.status===401)return {ok:false,code:'sign_in_required'};
  if(response.status===403)return {ok:false,code:'owner_only'};
  if(!response.ok)return {ok:false,code:'endpoint_unavailable'};
  const result=await response.json().catch(()=>null);
  if(opts.signal?.aborted)return {ok:false,code:'aborted'};
  const facts=validatePoTrackerFacts(result);
  return facts?{ok:true,facts}:{ok:false,code:'response_unverified'};
 }catch{return {ok:false,code:opts.signal?.aborted?'aborted':'endpoint_unavailable'}}
}
