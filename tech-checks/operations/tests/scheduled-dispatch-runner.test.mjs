import test from 'node:test';
import assert from 'node:assert/strict';
import * as runner from '../../supabase/functions/cos-scheduled-dispatch/runner.ts';
const {centralSlot,dispatchManifestHash,runScheduledDispatch}=runner.default??runner;

// All identities, appointments, transport receipts and words are wholly fictional fixtures.
const owner='00000000-0000-4000-8000-000000000001', service='00000000-0000-4000-8000-000000000002', shop='00000000-0000-4000-8000-000000000003', outsider='00000000-0000-4000-8000-000000000004';
const day='2027-01-04',now=new Date(`${day}T13:04:00Z`);
function fixture(){
 const plan={day,version:'v1',holiday:'working',source:{day,revision:'s1',readAt:`${day}T13:00:00Z`,complete:true,verified:true,appointments:[
  {id:'a2',jobId:'WO-2',recipientId:service,status:'scheduled',startUtc:`${day}T17:00:00Z`},
  {id:'a1',jobId:'WO-1',recipientId:service,status:'scheduled',startUtc:`${day}T15:00:00Z`},
  {id:'old',jobId:'WO-3',recipientId:service,status:'done',startUtc:`${day}T14:00:00Z`}]},messages:[
  {recipientId:service,kind:'job',jobId:'WO-2',appointmentId:'a2',version:'j2.1',words:'Second fixture job: record the evidence.'},
  {recipientId:service,kind:'summary',version:'sum1',words:'Fixture route: two appointments.'},
  {recipientId:service,kind:'job',jobId:'WO-1',appointmentId:'a1',version:'j1.1',words:'First fixture job: HOLD until access is verified.'},
  {recipientId:shop,kind:'shop_plan',version:'shop1',words:'Shop fixture plan: AM inventory, PM bench work.'}]};
 const config={enabled:true,revision:'c1',senderId:owner,senderName:'Fixture Owner',recipientIds:[service,shop],approval:{approvedBy:owner,approvedAt:`${day}T13:01:00Z`,reviewedReadAt:`${day}T13:00:00Z`,planVersion:plan.version,sourceRevision:plan.source.revision,configRevision:'c1',manifestHash:''}};
 const people=[{id:service,role:'service',dispatchKind:'service',active:true,enrolled:true,availability:'working'}, {id:shop,role:'it',dispatchKind:'shop',active:true,enrolled:true,availability:'working'},{id:outsider,role:'owner',dispatchKind:'service',active:true,enrolled:true,availability:'working'}];
 const ledger=new Map(),claims=[],sends=[],finishes=[];
 const deps={now,config,plan,people,claim:async req=>{
  claims.push(req);
  const previous=ledger.get(req.key);
  if(previous)return{status:'duplicate',previous:previous.status};
  const claimId=`mock-claim-${ledger.size+1}`;
  ledger.set(req.key,{claimId,status:'pending'});
  return {status:'claimed',claimId,recipientId:req.recipientId,senderId:req.senderId,senderName:config.senderName};
 },send:async req=>{sends.push(req);return{status:'accepted',providerReceiptId:`mock-receipt-${sends.length}`};},finish:async req=>{
  finishes.push(req);const entry=[...ledger.values()].find(v=>v.claimId===req.claimId);assert.ok(entry);entry.status=req.outcome.status;
 }};
 const approve=async()=>{config.approval.reviewedReadAt=plan.source.readAt;config.approval.planVersion=plan.version;config.approval.sourceRevision=plan.source.revision;config.approval.configRevision=config.revision;config.approval.manifestHash=await dispatchManifestHash(plan,config);return deps;};
 return {deps,config,plan,people,ledger,claims,sends,finishes,approve};
}
const onlyService=f=>{f.config.recipientIds=[service];f.plan.messages=f.plan.messages.filter(m=>m.recipientId===service);};

test('disabled by default and exact Chicago DST weekday clock; outside the early slot is no work',async()=>{
 const f=fixture();const r=await runScheduledDispatch({...f.deps,config:undefined});assert.equal(r.status,'disabled');assert.equal(f.claims.length,0);assert.equal(f.sends.length,0);
 assert.deepEqual(centralSlot(new Date('2027-01-04T13:00:00Z')),{day:'2027-01-04',minutes:420,weekday:'Mon'});
 assert.deepEqual(centralSlot(new Date('2027-06-07T12:00:00Z')),{day:'2027-06-07',minutes:420,weekday:'Mon'});
 for(const t of ['2027-01-03T13:04:00Z','2027-01-04T12:59:59Z','2027-01-04T13:15:00Z'])assert.equal((await runScheduledDispatch({...f.deps,now:new Date(t)})).status,'not_due');
 assert.equal(f.sends.length,0);
 f.config.timeCt='07:03';f.plan.source.readAt=`${day}T13:03:00Z`;f.config.approval.approvedAt=`${day}T13:03:01Z`;await f.approve();assert.equal((await runScheduledDispatch(f.deps)).status,'complete');
});

test('holiday and PTO never send; unknown availability fails closed per exact recipient',async()=>{
 const f=fixture();f.plan.holiday='closed';await f.approve();assert.equal((await runScheduledDispatch(f.deps)).status,'not_due');
 f.plan.holiday='unknown';await f.approve();assert.equal((await runScheduledDispatch(f.deps)).reason,'holiday_unknown');assert.equal(f.sends.length,0);
 f.plan.holiday='working';f.people[0].availability='off';f.people[1].availability='unknown';await f.approve();const r=await runScheduledDispatch(f.deps);assert.equal(r.status,'hold');assert.deepEqual(r.results.map(x=>x.status),['skipped','skipped','skipped','held']);assert.equal(f.claims.length,0);
});

test('unverified, incomplete, stale or wrong-day saved schedule cannot trigger dispatch',async()=>{
 const f=fixture(); await f.approve();
 for(const patch of [{verified:false},{complete:false},{day:'2027-01-03'},{readAt:'2027-01-04T12:59:00Z'},{readAt:'2027-01-04T12:48:00Z'},{readAt:'2027-01-04T13:05:00Z'}]){
  const prior={...f.plan.source};Object.assign(f.plan.source,patch);const r=await runScheduledDispatch(f.deps);assert.equal(r.status,'hold');Object.assign(f.plan.source,prior);
 }
 assert.equal(f.claims.length,0);assert.equal(f.sends.length,0);
});

test('approval binds exact content, recipient scope, source version and sender, not merely plan label',async()=>{
 const f=fixture();await f.approve();f.plan.messages[0].words='Tampered message';assert.equal((await runScheduledDispatch(f.deps)).reason,'approval_changed');
 f.plan.messages[0].words='Second fixture job: record the evidence.';f.config.senderName='Changed Owner';assert.equal((await runScheduledDispatch(f.deps)).reason,'approval_changed');
 f.config.senderName='Fixture Owner';f.plan.source.revision='s-unapproved';assert.equal((await runScheduledDispatch(f.deps)).reason,'approval_missing');
 assert.equal(f.claims.length,0);assert.equal(f.sends.length,0);
});

test('verified service receives route then ordered actual appointment cards; IT shop gets separate plan, not fake mHelp job',async()=>{
 const f=fixture();await f.approve();const r=await runScheduledDispatch(f.deps);
 assert.equal(r.status,'complete');assert.deepEqual(r.results.map(x=>x.status),['accepted','accepted','accepted','accepted']);
 assert.deepEqual(f.claims.map(x=>[x.recipientId,x.kind,x.jobId]),[[service,'summary',undefined],[service,'job','WO-1'],[service,'job','WO-2'],[shop,'shop_plan',undefined]]);
 assert.deepEqual(f.sends.map(x=>x.message),['COS: Fixture route: two appointments. - Fixture','COS: First fixture job: HOLD until access is verified. - Fixture','COS: Second fixture job: record the evidence. - Fixture','COS: Shop fixture plan: AM inventory, PM bench work. - Fixture']);
 assert.ok(f.claims.every(x=>x.maxPerPersonDay===10&&x.segments<=10&&x.chars<=1500));assert.ok(f.finishes.every(x=>x.outcome.status==='accepted'));assert.ok(r.results.every(x=>!('message' in x)));
});

test('exact matching rejects wrong ticket, absent appointment, unknown recipient, owner and non-shop IT',async()=>{
 for(const patch of [f=>f.plan.messages[0].jobId='WO-wrong',f=>f.plan.messages.splice(0,1),f=>f.people[0].role='owner',f=>f.people[0].enrolled=false]){
  const f=fixture();onlyService(f);patch(f);await f.approve();assert.equal((await runScheduledDispatch(f.deps)).status,'hold');assert.equal(f.sends.length,0);
 }
 const f=fixture();f.config.recipientIds=[shop];f.plan.messages=f.plan.messages.filter(m=>m.recipientId===shop);f.people[1].dispatchKind='service';await f.approve();assert.equal((await runScheduledDispatch(f.deps)).status,'hold');assert.equal(f.sends.length,0);
 const g=fixture();g.plan.messages.push({recipientId:outsider,kind:'summary',version:'x',words:'Never send to this account.'});await g.approve();assert.equal((await runScheduledDispatch(g.deps)).reason,'recipient_or_message_ambiguous');assert.equal(g.claims.length,0);
});

test('no fabricated shop job, duplicate appointment identity or missing private plan',async()=>{
 const f=fixture();f.config.recipientIds=[shop];f.plan.messages=f.plan.messages.filter(m=>m.recipientId===shop);f.plan.messages[0].jobId='fake-ticket';await f.approve();assert.equal((await runScheduledDispatch(f.deps)).status,'hold');assert.equal(f.sends.length,0);
 const g=fixture();g.plan.source.appointments.push({...g.plan.source.appointments[0]});await g.approve();assert.equal((await runScheduledDispatch(g.deps)).reason,'appointment_ambiguous');assert.equal(g.sends.length,0);
 const h=fixture();onlyService(h);h.plan.messages=[];await h.approve();assert.equal((await runScheduledDispatch(h.deps)).results[0].reason,'plan_missing');assert.equal(h.sends.length,0);
});

test('repeated or newly approved unchanged plan deduplicates; only changed approved job content sends again',async()=>{
 const f=fixture();await f.approve();assert.equal((await runScheduledDispatch(f.deps)).status,'complete');assert.equal(f.sends.length,4);
 let r=await runScheduledDispatch(f.deps);assert.deepEqual(r.results.map(x=>x.status),['duplicate','duplicate','duplicate','duplicate']);assert.equal(f.sends.length,4);
 f.plan.version='v2';f.plan.source.revision='s2';f.plan.messages[0].version='j2.2';await f.approve();r=await runScheduledDispatch(f.deps);assert.equal(f.sends.length,4);assert.equal(r.results[2].status,'duplicate');
 f.plan.version='v3';f.plan.messages[0].words='Updated verified second appointment detail.';f.plan.messages[0].version='j2.3';await f.approve();r=await runScheduledDispatch(f.deps);assert.equal(f.sends.length,5);assert.equal(r.results[2].status,'accepted');assert.equal(f.sends.at(-1).message,'COS: Updated verified second appointment detail. - Fixture');
});

test('ambiguous transport or receipt never retries automatically and holds later cards for that person',async()=>{
 const f=fixture();onlyService(f);await f.approve();f.deps.send=async req=>{f.sends.push(req);throw new Error('fictional timeout');};
 let r=await runScheduledDispatch(f.deps);assert.deepEqual(r.results.map(x=>x.status),['unknown','held','held']);assert.equal(f.sends.length,1);
 r=await runScheduledDispatch(f.deps);assert.deepEqual(r.results.map(x=>x.status),['held','held','held']);assert.equal(f.sends.length,1);
 const g=fixture();onlyService(g);await g.approve();g.deps.finish=async()=>{throw new Error('receipt write interrupted');};r=await runScheduledDispatch(g.deps);assert.equal(r.results[0].reason,'receipt_not_persisted');assert.equal(g.sends.length,1);await runScheduledDispatch(g.deps);assert.equal(g.sends.length,1);
});

test('provider acceptance needs receipt, 4xx definitive refusal held, ambiguous 429/server response held',async()=>{
 for(const [answer,want] of [[{status:'accepted'},'unknown'],[{status:'accepted',providerReceiptId:'mock-valid'},'accepted'],[{status:'rejected',providerCode:400},'rejected'],[{status:'rejected',providerCode:429},'unknown'],[{status:'rejected',providerCode:500},'unknown']]){
  const f=fixture();onlyService(f);await f.approve();f.deps.send=async req=>{f.sends.push(req);return answer;};const r=await runScheduledDispatch(f.deps);assert.equal(r.results[0].status,want);assert.equal(f.finishes[0].outcome.status,want);if(want!=='accepted'){assert.equal(f.sends.length,1);await runScheduledDispatch(f.deps);assert.equal(f.sends.length,1);}
 }
});

test('parallel invocation cannot duplicate a claimed message with atomic ledger; changed claim identity never sends',async()=>{
 const f=fixture();onlyService(f);await f.approve();await Promise.all([runScheduledDispatch(f.deps),runScheduledDispatch(f.deps)]);assert.equal(f.sends.length,3);assert.equal(new Set(f.sends.map(v=>v.claimId)).size,3);
 const g=fixture();onlyService(g);await g.approve();g.deps.claim=async()=>({status:'claimed',claimId:'wrong-claim',recipientId:outsider,senderId:owner,senderName:'Fixture Owner'});const r=await runScheduledDispatch(g.deps);assert.equal(r.results[0].reason,'claim_identity_changed');assert.equal(g.sends.length,0);
});

test('budget includes real prefix/signature and Unicode segment limit; exceeding per-person daily set holds before claims',async()=>{
 const f=fixture();onlyService(f);f.plan.messages[0].words='😀'.repeat(350);await f.approve();const r=await runScheduledDispatch(f.deps);assert.equal(r.results[0].reason,'sms_limit');assert.equal(f.claims.length,0);
 const g=fixture();onlyService(g);for(let i=4;i<13;i++){g.plan.source.appointments.push({id:`a${i}`,jobId:`WO-${i}`,recipientId:service,status:'scheduled',startUtc:`${day}T16:00:00Z`});g.plan.messages.push({recipientId:service,kind:'job',jobId:`WO-${i}`,appointmentId:`a${i}`,version:'v1',words:'Synthetic extra verified appointment.'});}await g.approve();assert.equal((await runScheduledDispatch(g.deps)).results[0].reason,'recipient_budget');assert.equal(g.claims.length,0);
});

test('reviewed private planner output meets runner contract without converting the wall schedule or inventing a shop ticket',async()=>{
 const {buildDispatchPlan}=await import('../../supabase/functions/cos-scheduled-dispatch/plan.ts');
 const f=fixture();
 const source={day,readAt:`${day}T13:00:00Z`,complete:true,latestReadOK:true,holiday:'working',approvedVersion:'review-1',people:[{id:service,name:'Fixture Service',role:'service',active:true,enrolled:true,pto:'working',teamId:'11'},{id:shop,name:'Fixture Shop',role:'it',active:true,enrolled:true,pto:'working',shopOnly:true}],appointments:[{appointmentId:'12',ticketId:'13',workOrder:'14',teamId:'11',recipientId:service,version:'job-1',start:`${day}T15:00:00Z`,end:`${day}T16:00:00Z`,kind:'service',status:'open',site:'Fictional Site',address:'123 Fictional Road',contact:{name:'Fixture Contact',phone:'202-555-0100'},scope:'Verify test fixture offline unit.',reviewedSteps:['Verify all onsite units operational.','Record photos and notes.'],priorNotes:[],assets:[{productId:'15',label:'Fixture unit',kind:'camera',power:'110v',custody:'onsite'}],power:'110v',customerGo:'missing',itRelease:'verified',access:'verified',billing:'review',loadout:[],photoLink:'https://secure1.mhelpdesk.com/fixture',mapLink:'https://maps.google.com/maps?q=fixture',linksTechAccessible:true,privateEvidenceVerified:true}],shop:{recipientId:shop,version:'shop-1',day,approved:true,units:['021','022'],materials:['fixture supplies']}};
 const preview=buildDispatchPlan(source,now,'Fixture');assert.equal(preview.sourceReady,true,preview.reasons.join('; '));assert.equal(preview.messages.length,3);
 f.plan.version=preview.version;f.plan.messages=preview.messages;f.plan.source.appointments=source.appointments.map(x=>({id:x.appointmentId,jobId:x.workOrder,recipientId:x.recipientId,status:'scheduled',startUtc:x.start}));
 await f.approve();const r=await runScheduledDispatch(f.deps);assert.equal(r.status,'complete');assert.equal(f.sends.length,3);assert.match(f.sends[0].message,/HOLD/);assert.match(f.sends[1].message,/HOLD - DO NOT DEPART/);assert.match(f.sends[2].message,/not an mHelp job/);assert.equal(f.claims[2].jobId,undefined);
});

 test('exact prior-day review can be revalidated at 7AM without another owner click; changed source cannot',async()=>{
 const f=fixture(); f.plan.source.readAt='2027-01-03T22:00:00Z';f.config.approval.approvedAt='2027-01-03T22:02:00Z';await f.approve();
 assert.equal((await runScheduledDispatch(f.deps)).reason,'source_stale');
 f.plan.source.readAt=`${day}T13:00:01Z`;assert.equal((await runScheduledDispatch(f.deps)).status,'complete');assert.equal(f.sends.length,4);
 const g=fixture();g.plan.source.readAt='2027-01-03T22:00:00Z';g.config.approval.approvedAt='2027-01-03T22:02:00Z';await g.approve();g.plan.source.readAt=`${day}T13:00:01Z`;g.plan.source.revision='different';assert.equal((await runScheduledDispatch(g.deps)).reason,'approval_missing');assert.equal(g.sends.length,0);
 });
