// Cameras Onsite service-call planning contract. Pure, no vendor writes.
// Call only with server-verified source snapshots, never trust caller-supplied proof.
const positive = v => typeof v==='string' && /^[1-9][0-9]{0,14}$/.test(v);
const same = (a,b)=>a.customerId===b.customerId&&a.siteId===b.siteId;
const validTime=x=>typeof x==='number'&&Number.isFinite(x);
const hold=(reason,extra={})=>({state:'hold',reason,...extra,canCreate:false});
const clean=s=>typeof s==='string'&&s.trim().length>0&&s.length<=2000&&!/[\u0000-\u001f\u007f]/.test(s);
export function planServiceCall(source,request,now=Date.now()){
 if(!source || source.complete!==true || !validTime(source.readAt) || source.readAt>now || now-source.readAt>120000) return hold('Refresh the complete mHelp equipment, open Jobs board, site history and schedule.');
 if(!clean(source.revision)||source.portalId!=='224643'||!positive(source.customerId)||!positive(source.siteId)||!Array.isArray(source.equipment)||!Array.isArray(source.jobs)||!Array.isArray(source.staff)||!Array.isArray(source.appointments))return hold('The current mHelp company or site is not verified.');
 if(!Array.isArray(request.productIds)||!request.productIds.length||new Set(request.productIds).size!==request.productIds.length||!request.productIds.every(positive))return hold('Select exact equipment from the current site.');
 const equipment=request.productIds.map(id=>source.equipment.filter(e=>e.productId===id&&e.active===true&&e.placement==='field'&&same(e,source)));
 if(equipment.some(e=>e.length!==1||!positive(e[0].equipmentId)||!clean(e[0].label)))return hold('Equipment identity or field assignment needs review.');
 const selected=equipment.map(x=>x[0]);
 if(new Set(selected.map(x=>x.equipmentId)).size!==selected.length)return hold('Duplicate equipment identity.');
 if(!clean(request.description)||!clean(request.initials)||!/^[A-Z]{1,6}$/.test(request.initials)||!/^\d{2}\/\d{2}\/\d{2}$/.test(request.date))return hold('Enter concise job instructions and verified operator initials/date.');
 // No reliance on the job-level Customer Equipment grid: it is intentionally empty.
 const jobs=source.jobs.filter(j=>same(j,source)&&j.type==='service');
 if(jobs.some(j=>!positive(j.id)||!positive(j.number)||!['open','new','closed','withdrawn'].includes(j.status))) return hold('The service history contains an unsupported identity or status.');
 const open=jobs.filter(j=>['open','new'].includes(j.status));
 // All open service calls at this exact site require review; do not assume prose or absent attached assets rules out duplicates.
 const matches=open.filter(j=>Array.isArray(j.relatedProductIds)&&j.relatedProductIds.some(x=>request.productIds.includes(x)));
 if(open.length && (!request.openReview || request.openReview.revision!==source.revision || !Array.isArray(request.openReview.reviewedIds) || !open.every(x=>request.openReview.reviewedIds.includes(x.id))))return hold('Review existing open service calls before creating a new one.',{open,matches});
 const reuse=request.openReview?.reuseId?open.find(j=>j.id===request.openReview.reuseId):null;
 if(request.openReview?.reuseId&&!reuse)return hold('Selected open job has changed; reread the board.');
 if(matches.length&&(!reuse||!matches.some(j=>j.id===reuse.id)))return hold('An open matching service call must be reused or resolved in mHelp.',{open,matches});
 const closed=jobs.filter(j=>j.status==='closed'&&validTime(j.completedAt)).sort((a,b)=>b.completedAt-a.completedAt);
 if(!reuse&&(!closed.length||closed[1]?.completedAt===closed[0].completedAt))return hold('No uniquely verified most recent completed service call.');
 const template=reuse?null:closed[0];
 if(template&&(!template.filesVerified||!Array.isArray(template.files)||new Set(template.files.map(f=>f.id)).size!==template.files.length||template.files.some(f=>!positive(f.id)||!clean(f.name)||!Number.isFinite(f.bytes)||f.bytes<1||f.bytes>20*1024*1024)))return hold('Original job pictures/files must be verified before copying.');
 if(template&&template.files.some(f=>f.safeToCopy!==true))return hold('Review source files before copying; no sensitive or unrelated attachments can move.');
 let schedule=null;
 if(request.appointment){
  const a=request.appointment,staff=source.staff.filter(s=>s.id===a.staffId&&s.active===true);
  if(staff.length!==1||!positive(a.staffId)||!validTime(a.start)||!validTime(a.end)||a.start<now||a.end<=a.start) return hold('Choose a verified active technician and valid time.');
  if(source.appointments.some(x=>!positive(x.staffId)||!validTime(x.start)||!validTime(x.end)||x.end<=x.start))return hold('Calendar has unverified appointment records.');
  if(source.appointments.some(x=>x.staffId===a.staffId&&x.start<a.end&&x.end>a.start&&x.jobId!==reuse?.id))return hold('That technician has an overlapping appointment.');
  schedule={staffId:a.staffId,start:a.start,end:a.end};
 }
 const notes=`Ops notes: ${request.description.trim()} / ${request.initials} ${request.date}`;
 const missing=[];
 if(!reuse && source.capabilities?.ticketCreate!==true)missing.push('ticket creation');
 if(!reuse && template.files.length && source.capabilities?.attachmentCopy!==true)missing.push('verified photo/file copying');
 if(schedule&&source.capabilities?.appointmentWrite!==true)missing.push('appointment creation');
 return {state:missing.length?'preview_only':'ready_for_confirmation',canCreate:missing.length===0,
  action:reuse?'reuse':'new',customerId:source.customerId,siteId:source.siteId,revision:source.revision,
  equipment:selected.map(({productId,equipmentId,label})=>({productId,equipmentId,label})),
  reuse:reuse?{id:reuse.id,number:reuse.number}:null,sourceTicket:template?{id:template.id,number:template.number,files:template.files.map(({id,name,bytes})=>({id,name,bytes}))}:null,
  notes,jobType:'*SERVICE CALL*',status:'Open: *Service calls*',customerEquipment:[],inheritTechNotes:false,inheritTimers:false,inheritBilling:false,schedule,missing};
}
