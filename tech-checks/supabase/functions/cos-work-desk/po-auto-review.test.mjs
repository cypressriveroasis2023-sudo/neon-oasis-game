// Isolated fake-adapter rehearsal; no live database, Sheets, SMS, or network access.
import test from 'node:test';
import assert from 'node:assert/strict';
import {eligibility,verifyTracker,reviewAndReserve,notificationIntent} from './po-auto-review.mjs';
const now=new Date('2027-01-04T18:00:00Z');
const policy={enabled:true,firstDay:'2027-01-04',lastDay:'2027-01-08',staffIds:['employee-1'],vendorIds:['vendor-1'],materialIds:['sand-1','bracket-1','wire-1']};
function fixture(id='request-1',materialId='sand-1',n=20000){
 const request={id,askedBy:'employee-1',status:'asked',jobId:'job-1',siteId:'site-1',vendorId:'vendor-1',
  lines:[{materialId,qty:1,unitCents:n-1000,priceEvidenceId:'price-1'}],taxCents:1000,feesCents:0,shippingCents:0,discountCents:0,amountCents:n};
 const facts={staff:{id:'employee-1',role:'service',active:true,test:false,smsVerified:true,smsRecipientId:'sms-1'},
  job:{id:'job-1',siteId:'site-1',status:'open',assigneeIds:['employee-1'],materialPurchaseAuthorized:true},
  vendor:{id:'vendor-1',active:true},allInCostVerified:true,paymentType:'approved_existing_method',
  catalogItems:[{id:materialId,label:'Sample material',routine:true,category:'routine_job_material'}],
  verifiedPriceEvidence:[{id:'price-1',vendorId:'vendor-1',materialId,qty:1,unitCents:n-1000,current:true}]};
 return {request,facts};
}
const tracker={writerExclusive:true,manualAllocatorUnified:true,sentMailReconciled:true,fresh:true,year:2027,revision:'rev-1',nextNumber:5001,counterAgrees:true,numberedRows:[{number:5000,vacant:false,rowId:'row-0'},{number:5001,vacant:true,rowId:'row-1'},{number:5002,vacant:true,rowId:'row-2'},{number:5003,vacant:true,rowId:'row-3'}]};
const check=(mutate,p=policy,d=now)=>{const f=fixture();mutate?.(f);return eligibility(f.request,f.facts,p,d)};
test('eligible verified job and all-in amount within approved limits',()=>assert.equal(check().state,'eligible'));
test('default disabled, vacation bounds and Central workday',()=>{
 assert.equal(check(null,{}).reason,'disabled');
 assert.equal(check(null,policy,new Date('2027-01-04T03:00:00Z')).reason,'outside_approved_workday');
 assert.equal(check(null,policy,new Date('2027-01-09T06:01:00Z')).reason,'outside_approved_workday');
});
test('exact authenticated staff only, no test or inactive profiles',()=>{
 for(const mutate of [f=>f.facts.staff.test=true,f=>f.facts.staff.active=false,f=>f.facts.staff.id='other',f=>f.request.askedBy='other']) assert.equal(check(mutate).reason,'staff_unverified');
 assert.equal(check(f=>f.facts.staff.smsVerified=false).reason,'staff_sms_unverified');
});
test('exact assigned current job and site, purchase authorization',()=>{
 for(const mutate of [f=>f.facts.job.assigneeIds=['other'],f=>f.facts.job.siteId='other',f=>f.facts.job.status='closed',f=>f.facts.job.materialPurchaseAuthorized=false]) assert.equal(check(mutate).reason,'job_unverified');
});
test('unapproved vendor and nonroutine/exempt categories hold',()=>{
 assert.equal(check(f=>f.facts.vendor.id='other').reason,'vendor_unapproved');
 for(const c of ['gas','diesel','blue_def','hotel','meal','formal_vendor_order']) assert.equal(check(f=>f.facts.catalogItems[0].category=c).reason,'material_manual_or_exempt');
});
test('quantity, price evidence, full cost, payment type and cap',()=>{
 assert.equal(check(f=>f.request.lines[0].qty=2).reason,'quantity_or_price_unverified');
 assert.equal(check(f=>f.facts.verifiedPriceEvidence=[]).reason,'quantity_or_price_unverified');
 assert.equal(check(f=>f.facts.allInCostVerified=false).reason,'missing_all_in_cost');
 assert.equal(check(f=>f.request.feesCents=500).reason,'amount_mismatch');
 assert.equal(check(f=>f.facts.paymentType='unknown').reason,'missing_all_in_cost');
 const a=fixture('big','sand-1',25001); assert.equal(eligibility(a.request,a.facts,policy,now).reason,'per_po_limit');
 const b=fixture('edge','sand-1',25000); assert.equal(eligibility(b.request,b.facts,policy,now).state,'eligible');
});
test('tracker year/unique number/counter, exclusive lock and mail evidence hold',()=>{
 assert.equal(verifyTracker(tracker,'2027-01-04').state,'verified');
 for (const key of ['writerExclusive','manualAllocatorUnified','sentMailReconciled','fresh','counterAgrees']) assert.equal(verifyTracker({...tracker,[key]:false},'2027-01-04').reason,'tracker_authority_unverified');
 assert.equal(verifyTracker({...tracker,year:2026},'2027-01-04').reason,'tracker_authority_unverified');
 assert.equal(verifyTracker({...tracker,numberedRows:[...tracker.numberedRows,tracker.numberedRows[1]]},'2027-01-04').reason,'duplicate_tracker_number');
 assert.equal(verifyTracker({...tracker,nextNumber:5000},'2027-01-04').reason,'tracker_number_unavailable');
});
// Fake mutex / fake authority: proof of orchestrator contract, not a production atomicity claim.
function fakePort(records){
 let tail=Promise.resolve(), n=5001;
 const reservations=new Map();
 const lock={exclusive:true,
  findReservation:async id=>reservations.get(id),
  loadVerifiedRequest:async id=>records[id],
  hasActiveFingerprint:async fp=>[...reservations.values()].some(r=>r.fingerprint===fp),
  hasPotentialSplit:async (s,j,v,ids,d)=>[...reservations.values()].some(r=>r.staffId===s&&r.jobId===j&&r.vendorId===v&&r.day===d&&ids.some(id=>r.materialIds.includes(id))),
  totalReservedAndIssuedCents:async (s,d)=>[...reservations.values()].filter(r=>r.staffId===s&&r.day===d).reduce((a,r)=>a+r.total,0),
  readTrackerAuthority:async()=>({...tracker,nextNumber:n,numberedRows:tracker.numberedRows.map(r=>({...r,vacant:r.number>=n}))}),
  reserveOnce:async r=>{const value={...r,materialIds:records[r.requestId].request.lines.map(l=>l.materialId)};reservations.set(r.requestId,value);n++;return value;}};
 return {reservations,lock,withAllocatorLock:async fn=>{let release;const prior=tail;tail=new Promise(r=>release=r);await prior;try{return await fn(lock)}finally{release()}}};
}
test('concurrent requests serialize, idempotency and daily cap include reserved amounts',async()=>{
 const port=fakePort({a:fixture('a','sand-1',25000),b:fixture('b','bracket-1',25000),c:fixture('c','wire-1',10000)});
 const results=await Promise.all(['a','a','b','c'].map(id=>reviewAndReserve(id,policy,now,port)));
 assert.deepEqual(results.map(x=>x.state),['reserved','existing','reserved','hold']);
 assert.equal(results[3].reason,'daily_limit');
 assert.equal(port.reservations.size,2);
 assert.notEqual(results[0].reservation.number,results[2].reservation.number);
});
test('duplicate or split quantities across same job/vendor/material held',async()=>{
 const port=fakePort({a:fixture('a','sand-1',10000),b:fixture('b','sand-1',20000)});
 assert.equal((await reviewAndReserve('a',policy,now,port)).state,'reserved');
 assert.equal((await reviewAndReserve('b',policy,now,port)).reason,'duplicate_or_split_review');
});
test('unverified lock and missing daily totals fail closed',async()=>{
 const port=fakePort({a:fixture('a')});
 port.lock.exclusive=false; assert.equal((await reviewAndReserve('a',policy,now,port)).reason,'allocator_unverified');
 port.lock.exclusive=true; port.lock.totalReservedAndIssuedCents=async()=>null;
 assert.equal((await reviewAndReserve('a',policy,now,port)).reason,'daily_total_unverified');
});
test('private notification only after exact verified tracker readback and current verified recipient',async()=>{
 const port=fakePort({a:fixture('a')});
 const r=(await reviewAndReserve('a',policy,now,port)).reservation;
 const receipt={state:'confirmed',requestId:r.requestId,number:r.number,rowId:r.rowId,staffId:r.staffId,vendorId:r.vendorId,jobId:r.jobId,total:r.total,rowReadbackMatched:true,receiptId:'receipt-1'};
 const recipient={id:r.recipientId,staffId:r.staffId,active:true,test:false,verified:true};
 assert.equal(notificationIntent(r,null,recipient).reason,'allocation_or_recipient_unverified');
 assert.equal(notificationIntent(r,{...receipt,rowReadbackMatched:false},recipient).state,'hold');
 assert.equal(notificationIntent(r,receipt,{...recipient,id:'other'}).state,'hold');
 assert.equal(notificationIntent(r,receipt,{...recipient,test:true}).state,'hold');
 const intent=notificationIntent(r,receipt,recipient); assert.equal(intent.state,'ready_for_private_outbox');
 assert.deepEqual(notificationIntent(r,receipt,recipient),intent);assert.equal(intent.key,'po-issued:a');
});
