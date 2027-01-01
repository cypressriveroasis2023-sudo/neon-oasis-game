// DRAFT: Home Depot QR link gate. No private artifact path, tax ID, credentials or public URL in repository.
const FRESH_MS=24*60*60*1000; // conservative COS policy, not an exemption-law claim
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9:_-]{1,120}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hold=reason=>({state:'hold_qr',reason});
function fresh(v,now){const t=Date.parse(v??'');return Number.isFinite(t)&&t<=now&&now-t<=FRESH_MS}
function origin(v){try{const u=new URL(v);return u.protocol==='https:'&&u.origin===v&&u.pathname==='/'&&!u.username&&!u.password?v:null}catch{return null}}
// Context MUST be derived from server-verified vendor catalog, exact issuance/readback and current recipient,
// never a free-text "Home Depot" or client-provided tax-exempt checkbox.
export function taxQrIntent({reservation,receipt,recipient,vendor,purchase,exemption,asset,config,now=Date.now()}){
 if(config?.enabled!==true||!origin(config.cosOrigin)||!id(config.homeDepotVendorId))return hold('disabled_or_unverified_origin');
 if(!reservation||reservation.state!=='issued'||!id(reservation.requestId)||!id(reservation.staffId)||
   !recipient||recipient.staffId!==reservation.staffId||recipient.active!==true||recipient.verified!==true||recipient.test!==false||
   !receipt||receipt.state!=='confirmed'||receipt.requestId!==reservation.requestId||receipt.number!==reservation.number||
   receipt.rowReadbackMatched!==true)return hold('issuance_or_recipient_unverified');
 if(!vendor||vendor.id!==config.homeDepotVendorId||reservation.vendorId!==vendor.id||vendor.active!==true)return hold('not_verified_home_depot');
 // Exemption applies only after documented purchase-specific eligibility, not all store transactions.
 if(!purchase||purchase.requestId!==reservation.requestId||purchase.jobId!==reservation.jobId||
   purchase.verified!==true||purchase.taxTreatment!=='texas_manufacturing_eligible'||
   purchase.allItemsEligible!==true||purchase.allInCostVerified!==true||!id(purchase.evidenceReceipt))return hold('purchase_tax_eligibility_unverified');
 // Direct current vendor evidence, not an old activation date alone.
 if(!exemption||exemption.status!=='active'||!['retailer_authenticated_portal','retailer_direct_confirmation'].includes(exemption.source)||
   !fresh(exemption.verifiedAt,now)||!id(exemption.evidenceReceipt)||exemption.assetVersion!==asset?.version)return hold('current_exemption_unverified');
 if(!asset||asset.sourceDate!=='2026-12-29'||asset.sourceKind!=='owner_approved_staff_attachment'||
   asset.privateOnly!==true||asset.importVerified!==true||!id(asset.version)||!hash(asset.sha256)||
   asset.originalAttachmentMatched!==true||asset.version!==config.approvedAssetVersion||
   asset.sha256!==config.approvedAssetSha256)return hold('private_artifact_unverified');
 return {state:'qr_link_ready',requestId:reservation.requestId,staffId:reservation.staffId,
  link:config.cosOrigin+'/staff/po/'+encodeURIComponent(reservation.requestId)+'/tax-exempt-qr',
  assetVersion:asset.version,sha256:asset.sha256};
}
// Private endpoint authorization must rerun same facts on every retrieval, even if link was sent.
export function authorizeTaxQrDownload(authenticatedActor,context){
 const intent=taxQrIntent(context);
 if(intent.state!=='qr_link_ready'||!authenticatedActor||authenticatedActor.id!==intent.staffId||
   authenticatedActor.active!==true||authenticatedActor.test!==false)return {state:'denied'};
 return {state:'private_attachment_allowed',assetVersion:intent.assetVersion,sha256:intent.sha256,cacheControl:'private, no-store'};
}
