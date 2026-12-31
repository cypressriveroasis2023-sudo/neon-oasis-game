import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {requestPoTrackerFacts,validatePoTrackerFacts} from '../src/poTrackerPreflightTransport.ts';
const good=()=>({ok:true,state:'read_verified',accountMatch:true,workbookMatch:true,readOnly:true,canIssue:false,targetYear:2027,
 targetTabExists:true,currentProtected:true,oldHeader:true,targetHeader:true,counter:6000,highestObservedIssued:6001,candidateIfReconciled:6002,
 counterMatchesCandidate:false,duplicateCount:3,legacyDuplicateCount:2,forwardDuplicateCount:1,invalidNumberCount:0,usedWithoutNumberCount:0,
 blankNumberedCount:2,layoutEligibleForFurtherReview:false,duplicateNumbers:[{private:'DO NOT DISPLAY'}],otherPrivate:'not projected'});
test('default off and non-Owner return before requesting a session or any network',async()=>{
 let tokens=0,requests=0;const readToken=async()=>{tokens++;return 'fixture'},fetcher=async()=>{requests++;return new Response('{}')};
 assert.deepEqual(await requestPoTrackerFacts({commissioned:false,owner:true,readToken,fetcher}),{ok:false,code:'not_commissioned'});
 assert.deepEqual(await requestPoTrackerFacts({commissioned:true,owner:false,readToken,fetcher}),{ok:false,code:'owner_only'});
 assert.equal(tokens,0);assert.equal(requests,0);
});
test('commissioned Owner uses only fixed preflight POST empty JSON, exact current token and minimal projection',async()=>{
 let calls=[];let tokens=0;
 const readToken=async()=>{tokens++;return 'synthetic-current-session'};
 const fetcher=async(url,init)=>{calls.push([url,init.method,init.body,init.headers.Authorization,init.cache,init.redirect]);return new Response(JSON.stringify(good()))};
 const r=await requestPoTrackerFacts({commissioned:true,owner:true,readToken,fetcher});
 assert.equal(r.ok,true);assert.equal(r.facts.canIssue,false);assert.equal(r.facts.counter,6000);
 assert.equal(r.facts.legacyDuplicateCount,2);assert.equal(r.facts.forwardDuplicateCount,1);
 assert.equal('duplicateNumbers'in r.facts,false);assert.equal('otherPrivate'in r.facts,false);
 assert.equal(tokens,1);assert.deepEqual(calls,[['https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-po-tracker-preflight','POST','{}','Bearer synthetic-current-session','no-store','error']]);
});
test('missing session, denied, uncommissioned or invalid response never shows verified facts',async()=>{
 let called=0;
 const req=(status,body)=>async()=>{called++;return new Response(JSON.stringify(body),{status})};
 assert.deepEqual(await requestPoTrackerFacts({commissioned:true,owner:true,readToken:async()=>null,fetcher:req(200,good())}),{ok:false,code:'sign_in_required'});
 assert.equal(called,0);
 for(const [status,code] of [[401,'sign_in_required'],[403,'owner_only'],[404,'endpoint_unavailable'],[503,'endpoint_unavailable']]){
  assert.deepEqual(await requestPoTrackerFacts({commissioned:true,owner:true,readToken:async()=>'x',fetcher:req(status,good())}),{ok:false,code});
 }
 for(const bad of [{...good(),canIssue:true},{...good(),counter:'6000'},{...good(),duplicateCount:9},{...good(),counterMatchesCandidate:true},
  {...good(),layoutEligibleForFurtherReview:true},{...good(),accountMatch:false},{...good(),readOnly:false}]){
  assert.equal(validatePoTrackerFacts(bad),null);
  assert.deepEqual(await requestPoTrackerFacts({commissioned:true,owner:true,readToken:async()=>'x',fetcher:req(200,bad)}),{ok:false,code:'response_unverified'});
 }
});
test('abort before or after token acquisition cannot issue a fetch or expose stale data',async()=>{
 const c=new AbortController();c.abort();let count=0;
 assert.equal((await requestPoTrackerFacts({commissioned:true,owner:true,readToken:async()=>{count++;return 'x'},fetcher:async()=>{count++;return new Response('{}')},signal:c.signal})).code,'aborted');
 assert.equal(count,0);
 const d=new AbortController();
 const r=await requestPoTrackerFacts({commissioned:true,owner:true,readToken:async()=>{d.abort();return 'x'},fetcher:async()=>{count++;return new Response('{}')},signal:d.signal});
 assert.equal(r.code,'aborted');assert.equal(count,0);
 const e=new AbortController();
 const result=await requestPoTrackerFacts({commissioned:true,owner:true,readToken:async()=>'x',fetcher:async()=>{e.abort();return new Response(JSON.stringify(good()))},signal:e.signal});
 assert.equal(result.code,'aborted');
});
test('production UI switch is source-level OFF; wrapper uses existing parent Auth bridge and component cannot issue',()=>{
 const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
 const client=read('../src/poTrackerPreflight.ts'),panel=read('../src/PoTrackerPreflightPanel.tsx'),desk=read('../src/WorkDesk.tsx');
 assert.match(client,/PO_TRACKER_PREFLIGHT_COMMISSIONED:boolean=false/);
 assert.match(client,/readToken:readParentAccessToken/);
 assert.doesNotMatch(client,/localStorage|sessionStorage|window\.location|URLSearchParams/);
 assert.match(panel,/NOT LIVE · PO ISSUANCE ON HOLD/);
 assert.match(panel,/disabled=\{!PO_TRACKER_PREFLIGHT_COMMISSIONED\|\|busy\}/);
 assert.doesNotMatch(panel,/decideDeskPo|saveDeskJob|po_decide|navigator\.clipboard/);
 assert.match(desk,/<PoTrackerPreflightPanel owner=\{owner\}\/>/);
 assert.match(desk,/PO_TRACKER_PREFLIGHT_COMMISSIONED \? <button[^>]*disabled[^>]*>Approve — held/);
});
