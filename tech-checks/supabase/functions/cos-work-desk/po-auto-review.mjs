// Isolated, default-off PO vacation policy rehearsal. Not imported by the live work desk.
// Adapter authority is intentionally unimplemented: see PO vacation release gates.
// Monetary values are integer cents; all context is hydrated by a trusted server, never the SMS or client.
const MAX_PO_CENTS = 25000, MAX_DAY_CENTS = 50000;
const ID = /^[a-zA-Z0-9:_-]{1,120}$/;
const text = v => typeof v === 'string' && v.trim().length > 0;
const id = v => typeof v === 'string' && ID.test(v);
const cents = v => Number.isSafeInteger(v) && v >= 0;
const hold = reason => ({state:'hold', reason});
const dayParts = new Intl.DateTimeFormat('en-US', {timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short'});
export function centralDate(now) {
  const p=Object.fromEntries(dayParts.formatToParts(now).map(x=>[x.type,x.value]));
  return {day:p.year+'-'+p.month+'-'+p.day, weekday:p.weekday};
}
// No client-supplied "verified" booleans are accepted. Caller must load canonical facts from server sources.
export function eligibility(r, facts, policy, now) {
  if (policy?.enabled !== true) return hold('disabled');
  const {day,weekday}=centralDate(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(policy.firstDay||'') || !/^\d{4}-\d{2}-\d{2}$/.test(policy.lastDay||'') ||
      day < policy.firstDay || day > policy.lastDay || ['Sat','Sun'].includes(weekday)) return hold('outside_approved_workday');
  if (!r || !id(r.id) || r.status !== 'asked' || !id(r.askedBy)) return hold('not_waiting');
  const staff=facts?.staff, job=facts?.job, vendor=facts?.vendor;
  if (!staff || staff.active !== true || staff.test !== false || staff.id !== r.askedBy ||
      !['service','it','shop'].includes(staff.role) || !Array.isArray(policy.staffIds) || !policy.staffIds.includes(staff.id)) return hold('staff_unverified');
  if (staff.smsVerified!==true || !id(staff.smsRecipientId)) return hold('staff_sms_unverified');
  if (!job || job.id !== r.jobId || job.siteId !== r.siteId || !id(job.id) || !id(job.siteId) ||
      !Array.isArray(job.assigneeIds) || !job.assigneeIds.includes(staff.id) || job.status !== 'open' ||
      job.materialPurchaseAuthorized !== true) return hold('job_unverified');
  if (!vendor || vendor.id !== r.vendorId || !id(vendor.id) || vendor.active !== true ||
      !Array.isArray(policy.vendorIds) || !policy.vendorIds.includes(vendor.id)) return hold('vendor_unapproved');
  if (!Array.isArray(r.lines) || !r.lines.length || r.lines.length>40 ||
      !Array.isArray(policy.materialIds) || !policy.materialIds.length ||
      !Array.isArray(facts.catalogItems)) return hold('material_evidence_missing');
  const items=new Map(facts.catalogItems.map(item=>[item.id,item]));
  let total=0;
  const lineKeys=new Set();
  for (const line of r.lines) {
    const item=items.get(line?.materialId);
    if (!item || !id(item.id) || !text(item.label) || item.routine !== true ||
        item.category!=='routine_job_material' || !policy.materialIds.includes(item.id)) return hold('material_manual_or_exempt');
    if (lineKeys.has(item.id)) return hold('duplicate_material_line');
    lineKeys.add(item.id);
    if (!Number.isSafeInteger(line.qty) || line.qty<1 || !cents(line.unitCents) || line.unitCents===0 ||
        !id(line.priceEvidenceId) || !Array.isArray(facts.verifiedPriceEvidence) ||
        !facts.verifiedPriceEvidence.some(p=>p.id===line.priceEvidenceId && p.vendorId===vendor.id &&
          p.materialId===item.id && p.qty===line.qty && p.unitCents===line.unitCents && p.current===true)) return hold('quantity_or_price_unverified');
    total+=line.qty*line.unitCents;
    if (!Number.isSafeInteger(total)) return hold('invalid_amount');
  }
  if (!cents(r.taxCents) || !cents(r.feesCents) || !cents(r.shippingCents) ||
      !cents(r.discountCents) || !cents(r.amountCents) || facts?.allInCostVerified!==true ||
      facts?.paymentType!=='approved_existing_method') return hold('missing_all_in_cost');
  total += r.taxCents+r.feesCents+r.shippingCents-r.discountCents;
  if (!Number.isSafeInteger(total) || total<=0 || total!==r.amountCents) return hold('amount_mismatch');
  if (total>MAX_PO_CENTS) return hold('per_po_limit');
  // Stable content fingerprint for same employee+job+vendor+line items even if a fresh request ID is submitted.
  // Prices intentionally not part of duplicate key: changing a price cannot evade review.
  const fingerprint=JSON.stringify([staff.id,job.id,job.siteId,vendor.id,
    r.lines.map(l=>[l.materialId,l.qty]).sort((a,b)=>a[0].localeCompare(b[0]))]);
  return {state:'eligible',requestId:r.id,staffId:staff.id,jobId:job.id,siteId:job.siteId,
    vendorId:vendor.id,recipientId:staff.smsRecipientId,day,total,fingerprint};
}
// Tracker snapshot is an authority receipt only when issued by the trusted adapter, not browser input.
// No Sheets compare-and-set exists: manual allocator and tracker edit controls must share the same lock/cutover.
export function verifyTracker(t, day) {
  if (!t || t.writerExclusive!==true || t.manualAllocatorUnified!==true || t.sentMailReconciled!==true ||
      t.fresh!==true || t.year!==Number(day.slice(0,4)) || !id(t.revision) ||
      !Number.isInteger(t.nextNumber) || t.nextNumber<=0 || t.counterAgrees!==true ||
      !Array.isArray(t.numberedRows)) return hold('tracker_authority_unverified');
  const nums=t.numberedRows.map(row=>row.number);
  if (new Set(nums).size!==nums.length || nums.some(n=>!Number.isInteger(n)||n<=0)) return hold('duplicate_tracker_number');
  const chosen=t.numberedRows.find(row=>row.number===t.nextNumber);
  if (!chosen || chosen.vacant!==true || !id(chosen.rowId) ||
      t.numberedRows.some(row=>row.vacant!==true && row.number>=t.nextNumber)) return hold('tracker_number_unavailable');
  return {state:'verified',number:chosen.number,rowId:chosen.rowId,revision:t.revision};
}
// All these operations occur in the adapter's single durable allocator lock, shared by manual/automatic PO paths.
// Lock includes fresh staff/job/vendor/price evidence lookup and reservation budget update. No actual adapter exists.
// Retry never creates a new PO after uncertain external write. Reservation stays counted until reviewed resolution.
export async function reviewAndReserve(requestId, policy, now, port) {
  if (policy?.enabled!==true) return hold('disabled');
  return port.withAllocatorLock(async lock=>{
    if (lock?.exclusive!==true) return hold('allocator_unverified');
    const previous=await lock.findReservation(requestId);
    if (previous) return {state:'existing',reservation:previous};
    const loaded=await lock.loadVerifiedRequest(requestId);
    if (!loaded || loaded.request?.id!==requestId) return hold('request_unverified');
    const check=eligibility(loaded.request,loaded.facts,policy,now);
    if (check.state!=='eligible') return check;
    if (await lock.hasActiveFingerprint(check.fingerprint) || await lock.hasPotentialSplit(check.staffId,check.jobId,check.vendorId,loaded.request.lines.map(l=>l.materialId),check.day)) return hold('duplicate_or_split_review');
    // Sum all active reservations, including uncertain outcomes and already-issued manual POs. Never count a retry twice.
    const used=await lock.totalReservedAndIssuedCents(check.staffId,check.day);
    if (!cents(used)) return hold('daily_total_unverified');
    if (used+check.total>MAX_DAY_CENTS) return hold('daily_limit');
    const tracker=verifyTracker(await lock.readTrackerAuthority(),check.day);
    if (tracker.state!=='verified') return tracker;
    const reservation=await lock.reserveOnce({...check,...tracker,state:'reserved'});
    if (!reservation || reservation.requestId!==check.requestId || reservation.number!==tracker.number ||
        reservation.total!==check.total || reservation.recipientId!==check.recipientId ||
        reservation.state!=='reserved') return hold('allocation_unverified');
    return {state:'reserved',reservation};
  });
}
// Confirmation requires an exact private durable receipt from the tracker publisher; no sends occur here.
// Caller may enqueue only one SMS key, after verified row readback and a fresh exact staff recipient match.
export function notificationIntent(reservation,receipt,recipient) {
  if (!reservation || !['reserved','issued'].includes(reservation.state) ||
      !receipt || receipt.state!=='confirmed' || receipt.requestId!==reservation.requestId ||
      receipt.number!==reservation.number || receipt.rowId!==reservation.rowId ||
      receipt.staffId!==reservation.staffId || receipt.vendorId!==reservation.vendorId ||
      receipt.jobId!==reservation.jobId || receipt.total!==reservation.total ||
      receipt.rowReadbackMatched!==true || !id(receipt.receiptId) ||
      !recipient || recipient.active!==true || recipient.test!==false || recipient.verified!==true ||
      recipient.staffId!==reservation.staffId || recipient.id!==reservation.recipientId) return hold('allocation_or_recipient_unverified');
  return {state:'ready_for_private_outbox', key:'po-issued:'+reservation.requestId, recipientId:recipient.id,
    number:reservation.number,totalCents:reservation.total,jobId:reservation.jobId,receiptId:receipt.receiptId};
}
