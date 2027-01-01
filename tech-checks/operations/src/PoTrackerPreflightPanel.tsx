import {useEffect,useRef,useState} from 'react';
import {PO_TRACKER_PREFLIGHT_COMMISSIONED,readPoTrackerPreflight} from './poTrackerPreflight';
import {type PoTrackerFacts,type PoTrackerRead} from './poTrackerPreflightTransport';
const number=(v:number|null)=>v===null?'Not verified':String(v);
const yesNo=(v:boolean)=>v?'Verified':'Not verified';
const errors:Record<Extract<PoTrackerRead,{ok:false}>['code'],string>={
 not_commissioned:'Verification has not been commissioned.',
 owner_only:'This check is only for an active COS Owner.',
 sign_in_required:'Sign in to COS again, then retry.',
 endpoint_unavailable:'Read-only tracker check is not available. No result verified.',
 response_unverified:'The tracker response could not be verified.',
 aborted:'Verification was stopped.'
};
export default function PoTrackerPreflightPanel({owner}:{owner:boolean}){
 const [facts,setFacts]=useState<PoTrackerFacts|null>(null);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>{pending.current?.abort();pending.current=null},[]);
 if(!owner)return null; // existing Work Desk Owner route guard plus backend Auth enforcement
 async function verify(){
  if(!PO_TRACKER_PREFLIGHT_COMMISSIONED||!owner||pending.current)return;
  const request=new AbortController();pending.current=request;
  setFacts(null);setError('');setBusy(true);
  const deadline=window.setTimeout(()=>request.abort(),45000);
  try{
   const result=await readPoTrackerPreflight(owner,request.signal);
   if(pending.current!==request)return;
   if(result.ok)setFacts(result.facts);else setError(errors[result.code]);
  }finally{
   window.clearTimeout(deadline);
   if(pending.current===request){pending.current=null;setBusy(false)}
  }
 }
 return <section className='wd-card wd-help wd-po-check' aria-label='PO Tracker verification'>
  <div className='wd-tags'><span className='wd-tag wd-t-help'>NOT LIVE · PO ISSUANCE ON HOLD</span></div>
  <h4>PO Tracker verification</h4>
  <p className='wd-quiet'>Owner read-only check. No PO number, accounting entry, purchase, or text will be created. Do not use the legacy approval path until numbering is reconciled.</p>
  <button type='button' className='secondary' disabled={!PO_TRACKER_PREFLIGHT_COMMISSIONED||busy} onClick={()=>void verify()} aria-busy={busy}>{busy?'Checking…':'Verify PO Tracker'}</button>
  {!PO_TRACKER_PREFLIGHT_COMMISSIONED&&<p className='wd-quiet' role='status'>Verification is not commissioned yet. No request has been sent.</p>}
  {error&&<p className='wd-note bad' role='alert'>{error}</p>}
  {facts&&<div role='status' aria-live='polite'>
   <p className='wd-quiet'>Read-only result · issuing disabled</p>
   <dl>
    <dt>Target year</dt><dd>{facts.targetYear} · {facts.targetTabExists?'Tab found':'Tab missing'}</dd>
    <dt>Header and protection</dt><dd>Prior header: {yesNo(facts.oldHeader)} · New header: {yesNo(facts.targetHeader)} · Protected issuance layout: {yesNo(facts.currentProtected)}</dd>
    <dt>COS counter</dt><dd>{number(facts.counter)} · {facts.counterMatchesCandidate?'Matches observed candidate':'Does not match candidate or unverified'}</dd>
    <dt>Highest observed issued</dt><dd>{number(facts.highestObservedIssued)}</dd>
    <dt>Candidate to reconcile (not reserved)</dt><dd>{number(facts.candidateIfReconciled)}</dd>
    <dt>Duplicate PO numbers</dt><dd>{facts.duplicateCount} · Historical: {facts.legacyDuplicateCount} · Forward: {facts.forwardDuplicateCount}</dd>
    <dt>Other exceptions</dt><dd>Invalid numbers: {facts.invalidNumberCount} · Used rows without number: {facts.usedWithoutNumberCount} · Blank numbered rows: {facts.blankNumberedCount}</dd>
    <dt>Layout review</dt><dd>{facts.layoutEligibleForFurtherReview?'Eligible for further review only':'Needs reconciliation'}</dd>
    <dt>Can issue</dt><dd>No. NOT LIVE.</dd>
   </dl>
  </div>}
 </section>;
}
