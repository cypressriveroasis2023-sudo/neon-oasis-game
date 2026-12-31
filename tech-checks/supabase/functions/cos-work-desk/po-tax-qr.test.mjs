import test from 'node:test';
import assert from 'node:assert/strict';
import {taxQrIntent,authorizeTaxQrDownload} from './po-tax-qr.mjs';
const now=Date.parse('2027-01-04T18:00:00Z');
const digest='a'.repeat(64);
function context(){return {now,
 config:{enabled:true,cosOrigin:'https://fixture.invalid',homeDepotVendorId:'vendor-1',approvedAssetVersion:'artifact-1',approvedAssetSha256:digest},
 reservation:{state:'issued',requestId:'request-1',staffId:'staff-1',number:7000,vendorId:'vendor-1',jobId:'job-1'},
 receipt:{state:'confirmed',requestId:'request-1',number:7000,rowReadbackMatched:true},
 recipient:{staffId:'staff-1',active:true,verified:true,test:false},vendor:{id:'vendor-1',active:true},
 purchase:{requestId:'request-1',jobId:'job-1',verified:true,taxTreatment:'texas_manufacturing_eligible',allItemsEligible:true,allInCostVerified:true,evidenceReceipt:'purchase-receipt'},
 exemption:{status:'active',source:'retailer_direct_confirmation',verifiedAt:'2027-01-04T17:00:00Z',evidenceReceipt:'active-receipt',assetVersion:'artifact-1'},
 asset:{sourceDate:'2026-12-29',sourceKind:'owner_approved_staff_attachment',privateOnly:true,importVerified:true,version:'artifact-1',sha256:digest,originalAttachmentMatched:true}}}
test('confirmed Home Depot eligible request gets only authenticated private COS route',()=>{
 const c=context(),r=taxQrIntent(c);
 assert.equal(r.state,'qr_link_ready');assert.equal(r.link,'https://fixture.invalid/staff/po/request-1/tax-exempt-qr');
 assert.ok(!r.link.includes(digest));
 assert.equal(authorizeTaxQrDownload({id:'staff-1',active:true,test:false},c).state,'private_attachment_allowed');
 assert.equal(authorizeTaxQrDownload({id:'staff-2',active:true,test:false},c).state,'denied');
 assert.equal(authorizeTaxQrDownload(null,c).state,'denied');
});
test('noneligible receipts, changed vendor, unconfirmed issuance or test staff fail',()=>{
 for(const mutate of [c=>c.purchase.taxTreatment='ordinary_taxable',c=>c.purchase.allItemsEligible=false,c=>c.vendor.id='other',c=>c.reservation.state='reserved',c=>c.receipt.rowReadbackMatched=false,c=>c.recipient.test=true]){
   const c=context();mutate(c);assert.equal(taxQrIntent(c).state,'hold_qr');
 }
});
test('stale, cancelled or nonretailer status and changed/unsafe artifact fail',()=>{
 for(const mutate of [c=>c.exemption.verifiedAt='2026-12-29T19:46:00Z',c=>c.exemption.status='inactive',c=>c.exemption.source='employee_note',c=>c.asset.privateOnly=false,c=>c.asset.sha256='b'.repeat(64),c=>c.asset.originalAttachmentMatched=false,c=>c.config.cosOrigin='http://fixture.invalid']){
   const c=context();mutate(c);assert.equal(taxQrIntent(c).state,'hold_qr');
 }
});
