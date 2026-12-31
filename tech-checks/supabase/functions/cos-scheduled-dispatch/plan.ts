// Private reviewed dispatch contract; deliberately NOT a provider mapper or a wall projection.
// A verified native source must satisfy this contract before a dispatch runner can use it.
import {inspectTechText} from '../cos-tech-text/smsPolicy.ts';
export type DispatchKind='service'|'swap'|'pickup'|'delivery'|'move'|'installation'|'inspection';
export type DispatchPerson={id:string;name:string;role:'service'|'it';active:boolean;enrolled:boolean;pto:'working'|'off'|'unknown';teamId?:string;shopOnly?:boolean};
export type Asset={productId:string;label:string;kind:'camera'|'stand'|'pole';power:'solar'|'110v'|'unknown';custody:'onsite'|'bring'|'remove'};
export type DispatchJob={appointmentId:string;ticketId:string;workOrder:string;teamId:string;recipientId:string;version:string;start:string;end:string;kind:DispatchKind;status:'open'|'return'|'closed'|'cancelled'|'ready_billing'|'ready_ops'|'unverified';site:string;address:string;contact:{name:string;phone:string}|null;scope:string;reviewedSteps:string[];ticketHold?:boolean;priorNotes:string[];assets:Asset[];power:'solar'|'110v'|'unknown';customerGo:'verified'|'missing'|'not_required'|'unknown';itRelease:'verified'|'missing'|'not_required'|'unknown';access:'verified'|'missing'|'unknown';billing:'customer_approved'|'nonbillable'|'review'|'unknown';loadout:string[];photoLink?:string;mapLink?:string;linksTechAccessible:boolean;privateEvidenceVerified:boolean;};
export type ShopPlan={recipientId:string;version:string;day:string;approved:boolean;units:string[];materials:string[];};
export type PrivateDispatchSource={day:string;readAt:string;complete:boolean;latestReadOK:boolean;holiday:'working'|'off'|'unknown';approvedVersion:string;people:DispatchPerson[];appointments:DispatchJob[];shop?:ShopPlan;};
export type DispatchMessage={recipientId:string;kind:'summary'|'job'|'shop_plan';jobId?:string;appointmentId?:string;version:string;words:string;recipientName:string;};
export type DispatchCard={recipientName:string;workOrder:string;site:string;time:string;hold:string[];words:string;ticketDescription:string;techSteps:string[];sendable:boolean};
export type DispatchPreview={day:string;version:string;sourceReady:boolean;reasons:string[];cards:DispatchCard[];messages:DispatchMessage[]};
const ID=/^[1-9]\d{0,14}$/;const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REV=/^[A-Za-z0-9_.:-]{1,80}$/;const DAY=/^\d{4}-\d{2}-\d{2}$/;
const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit'});
const dayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'});
const central=(d:Date)=>dayFmt.format(d);
const plain=(s:unknown,max=300):s is string=>typeof s==='string'&&s.trim().length>0&&s.length<=max&&!/[\u0000-\u001f\u007f<>]/.test(s)&&!/\b(?:password|passcode|gate code|lockbox|combo|secret|api.key|access token|credential)\b/i.test(s);
const phone=(s:unknown):s is string=>typeof s==='string'&&/^(?:\+1[ -]?)?\(?[2-9]\d{2}\)?[ -]?[2-9]\d{2}[ -]?\d{4}$/.test(s);
function checkedLink(value:string|undefined,kind:'photo'|'map'):boolean{
 if(!value)return false;try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||value.length>300)return false;
  if([...u.searchParams.keys()].some(k=>/token|key|auth|signature|password|secret|mhd_enc/i.test(k)))return false;
  if(kind==='photo')return u.hostname==='secure1.mhelpdesk.com'||(u.hostname==='cypressriveroasis2023-sudo.github.io'&&u.pathname.startsWith('/neon-oasis-game/tech-checks/'));
  return (u.hostname==='www.google.com'&&u.pathname.startsWith('/maps'))||u.hostname==='maps.google.com'||u.hostname==='maps.apple.com';
 }catch{return false;}
}
const jobTime=(j:DispatchJob)=>fmt.format(new Date(j.start))+'-'+fmt.format(new Date(j.end));
function jobEvidence(j:DispatchJob):string[]{
 const hold:string[]=[];
 if(j.ticketHold===true)hold.push('Ticket explicitly held by Ops');
 if(j.access!=='verified')hold.push('Confirm site access before travelling');
 if(j.power==='unknown')hold.push('Confirm exact unit power and stand type');
 if(j.power==='110v'&&j.customerGo!=='verified')hold.push('Written customer GO missing');
 if(['swap','delivery','installation'].includes(j.kind)&&j.itRelease!=='verified')hold.push('Exact tested IT-released equipment missing');
 if(j.itRelease==='missing'||j.itRelease==='unknown')hold.push('IT release or verified not-required status missing');
 if(j.status==='unverified')hold.push('Ticket status unverified');
 if(!j.assets.length||j.assets.some(a=>a.power==='unknown'))hold.push('Exact product ID / equipment disposition unverified');
 if(j.assets.some(a=>(a.kind==='stand'||a.kind==='pole')&&a.power!==j.power&&j.power!=='unknown'))hold.push('Stand/pole power does not match the unit; verify with Ops');
 if(!j.contact)hold.push('Site contact missing');
 if(!j.linksTechAccessible||!checkedLink(j.photoLink,'photo')||!checkedLink(j.mapLink,'map'))hold.push('Verified tech-accessible ticket photos or map missing');
 return [...new Set(hold)];
}
function jobSourceOK(j:DispatchJob):boolean{
 const start=new Date(j.start),end=new Date(j.end);
 return !!j.privateEvidenceVerified&&(j.ticketHold===undefined||typeof j.ticketHold==='boolean')&&ID.test(j.appointmentId)&&ID.test(j.ticketId)&&ID.test(j.workOrder)&&ID.test(j.teamId)&&UUID.test(j.recipientId)&&REV.test(j.version)&&
  Number.isFinite(+start)&&Number.isFinite(+end)&&+end>+start&&plain(j.site,120)&&plain(j.address,180)&&plain(j.scope,420)&&
  (!j.contact||(plain(j.contact.name,80)&&phone(j.contact.phone)))&&Array.isArray(j.reviewedSteps)&&j.reviewedSteps.length>=1&&j.reviewedSteps.length<=7&&j.reviewedSteps.every(step=>plain(step,300))&&Array.isArray(j.priorNotes)&&j.priorNotes.length<=4&&j.priorNotes.every(n=>plain(n,180))&&
  Array.isArray(j.loadout)&&j.loadout.length<=10&&j.loadout.every(n=>plain(n,80))&&Array.isArray(j.assets)&&j.assets.length<=14&&j.assets.every(a=>ID.test(a.productId)&&plain(a.label,60)&&['camera','stand','pole'].includes(a.kind)&&['solar','110v','unknown'].includes(a.power)&&['onsite','bring','remove'].includes(a.custody))&&
  ['service','swap','pickup','delivery','move','installation','inspection'].includes(j.kind)&&['open','return','closed','cancelled','ready_billing','ready_ops','unverified'].includes(j.status)&&
  ['solar','110v','unknown'].includes(j.power)&&['verified','missing','not_required','unknown'].includes(j.customerGo)&&['verified','missing','not_required','unknown'].includes(j.itRelease)&&['verified','missing','unknown'].includes(j.access)&&['customer_approved','nonbillable','review','unknown'].includes(j.billing);
}
/** Canonical short tech-facing steps. Same exact steps become the proposed mHelp description and SMS.
 * Internal approval, billing and prior-history proof remain in Owner review, not field instructions. */
export function actionSteps(j:DispatchJob):string[]{
 return [...j.reviewedSteps];
}
function holdText(hold:string[]):string{
 const missing: string[]=[];
 if(hold.some(h=>/customer GO/.test(h)))missing.push('customer authorization');
 if(hold.some(h=>/IT release|IT-released equipment/.test(h)))missing.push('ready equipment');
 if(hold.some(h=>/access/.test(h)))missing.push('site access');
 if(hold.some(h=>/stand|power|product ID|equipment disposition/.test(h)))missing.push('correct equipment details');
 if(hold.some(h=>/contact/.test(h)))missing.push('site contact');
 if(hold.some(h=>/photos|map/.test(h)))missing.push('ticket/map information');
 return `HOLD - DO NOT DEPART. Waiting on ${missing.length?[...new Set(missing)].join(', '):'Ops release'}. Wait for updated instructions. No site work or equipment changes.`;
}
export function proposedTicketDescription(j:DispatchJob,hold:string[]):string{
 const steps=actionSteps(j);
 return [j.scope,j.address,j.contact?`${j.contact.name}: ${j.contact.phone}`:'Contact not verified',...(hold.length?[holdText(hold),'After Ops release:']:[]),...steps.map((s,i)=>`${i+1}. ${s}`)].join('\n');
}
function wordsFor(j:DispatchJob,hold:string[]):string{
 const head=[`#${j.workOrder} ${j.site} - ${jobTime(j)}`,`${j.kind.toUpperCase()} | ${hold.length?'HOLD - DO NOT DEPART':'ACTIVE'}`,`Address: ${j.address}`,j.contact?`Contact: ${j.contact.name} ${j.contact.phone}`:'Contact: not verified',`Scope: ${j.scope}`];
 const asset=j.assets.map(a=>`${a.label} A#${a.productId} (${a.custody})`).join('; ');
 if(hold.length)return [...head,holdText(hold)].join('\n');
 if(asset)head.push('Equipment: '+asset);
 if(j.loadout.length)head.push('Bring: '+j.loadout.join(', '));
 head.push(...actionSteps(j).map((s,i)=>`${i+1}. ${s}`));
 if(checkedLink(j.photoLink,'photo'))head.push('Ticket/photos: '+j.photoLink);
 if(checkedLink(j.mapLink,'map'))head.push('Map: '+j.mapLink);
 return head.join('\n');
}
/** Nothing is inferred from dates, names, a wall board, or unverified tickets. A known HOLD can be texted only after a complete private source and exact binding are verified. */
export function buildDispatchPlan(source:PrivateDispatchSource,now:Date,sender:string,mode:'execute'|'review'='execute'):DispatchPreview{
 const reasons:string[]=[],cards:DispatchCard[]=[],messages:DispatchMessage[]=[];
 const out:DispatchPreview={day:source.day,version:source.approvedVersion,sourceReady:false,reasons,cards,messages};
 const requested=new Date(source.day+'T12:00:00Z'),today=new Date(Number.isFinite(+now)?central(now)+'T12:00:00Z':'');
 const dayAllowed=mode==='review'?Number.isFinite(+requested)&&requested.toISOString().slice(0,10)===source.day&&+requested>=+today&&+requested<=+today+7*86400_000:central(now)===source.day;
 if(!DAY.test(source.day)||!Number.isFinite(+now)||!dayAllowed||!source.complete||!source.latestReadOK||!REV.test(source.approvedVersion)||!Number.isFinite(Date.parse(source.readAt))||Date.parse(source.readAt)>+now||+now-Date.parse(source.readAt)>15*60*1000)reasons.push('Complete current private mHelp schedule and exact ticket evidence required.');
 if(source.holiday!=='working')reasons.push('Company holiday/workday state not confirmed working.');
 if(!Array.isArray(source.people)||!Array.isArray(source.appointments)||source.appointments.length>60){reasons.push('Source roster or complete appointment count missing.');return out;}
 if(source.people.some(p=>!UUID.test(p.id)||!plain(p.name,80)||!['service','it'].includes(p.role))||new Set(source.people.map(p=>p.id)).size!==source.people.length)reasons.push('Staff identity roster incomplete or duplicate.');
 const bound=source.people.filter(p=>p.teamId);if(new Set(bound.map(p=>p.teamId)).size!==bound.length)reasons.push('Duplicate team binding; review before dispatch.');
 if(new Set(source.appointments.map(j=>j.appointmentId)).size!==source.appointments.length||new Set(source.appointments.map(j=>j.ticketId)).size!==source.appointments.length)reasons.push('Duplicate appointment or work order; review before sending.');
 const route=new Map<string,DispatchCard[]>();
 const routeJobs=new Map<string,DispatchJob[]>();
 for(const j of [...source.appointments].sort((a,b)=>a.start.localeCompare(b.start))){
  if(['closed','cancelled','ready_billing','ready_ops'].includes(j.status)){if(!j.privateEvidenceVerified||!ID.test(j.appointmentId)||!ID.test(j.ticketId)||!ID.test(j.workOrder))reasons.push('Excluded task status lacks verified ticket evidence.');continue;}
  const p=source.people.find(p=>p.id===j.recipientId&&p.teamId===j.teamId&&p.role==='service'&&!p.shopOnly);
  const verified=jobSourceOK(j)&&central(new Date(j.start))===source.day&&!!p&&p.active&&p.enrolled&&p.pto==='working';
  if(!verified){reasons.push(`Work order ${ID.test(j.workOrder)?'#'+j.workOrder:'unverified'} lacks a complete private source or exact active working tech binding.`);cards.push({recipientName:p?.name||'Unverified assignee',workOrder:ID.test(j.workOrder)?j.workOrder:'Unverified',site:plain(j.site,120)?j.site:'Unverified site',time:'Unverified',hold:['Private ticket/identity evidence missing'],words:'HOLD - no dispatch message generated until the exact private ticket and assignee are verified.',ticketDescription:'No suggested work until the private ticket and assignee are verified.',techSteps:[],sendable:false});continue;}
  const hold=jobEvidence(j),words=wordsFor(j,hold),budget=inspectTechText(words,sender);
  // Source completeness is distinct from known missing GO/IT proof; HOLD never authorizes departure.
  const card={recipientName:p!.name,workOrder:j.workOrder,site:j.site,time:jobTime(j),hold,words,ticketDescription:proposedTicketDescription(j,hold),techSteps:actionSteps(j),sendable:budget.ok};cards.push(card);
  if(!budget.ok)reasons.push(`#${j.workOrder} exceeds the SMS budget; review concise instructions, never truncate.`);
  if(!route.has(p!.id)){route.set(p!.id,[]);routeJobs.set(p!.id,[]);}route.get(p!.id)!.push(card);routeJobs.get(p!.id)!.push(j);
  if(budget.ok)messages.push({recipientId:p!.id,recipientName:p!.name,kind:'job',jobId:j.workOrder,appointmentId:j.appointmentId,version:j.version,words});
 }
 for(const [id,list] of route){const jobs=routeJobs.get(id)!;const name=list[0].recipientName;let overlap=false;for(let i=1;i<jobs.length;i++)if(Date.parse(jobs[i].start)<Date.parse(jobs[i-1].end))overlap=true;
  if(overlap)reasons.push(`${name}: overlapping appointment slots; review before dispatch.`);
  const words=['Good morning '+name+'. Your COS route for '+source.day+':',...list.map((c,i)=>`${i+1}. ${c.time} #${c.workOrder} ${c.site} - ${c.hold.length?'HOLD (do not depart)':'Active'}`),'Read each job message, upload photos/notes before closing, and tell Ops if anything changes.'].join('\n');
  if(!inspectTechText(words,sender).ok)reasons.push(`${name}: route summary exceeds SMS budget.`);else messages.unshift({recipientId:id,recipientName:name,kind:'summary',version:source.approvedVersion,words});}
 if(source.shop){const s=source.shop,p=source.people.find(x=>x.id===s.recipientId&&x.role==='it'&&x.shopOnly===true);const d=Number(source.day.slice(-2));const expected=source.day>='2027-01-04'&&source.day<='2027-01-08'?[String(21+2*(d-4)).padStart(3,'0'),String(22+2*(d-4)).padStart(3,'0')]:[];
  if(!p||!p.active||!p.enrolled||p.pto!=='working'||!s.approved||s.day!==source.day||!REV.test(s.version)||s.units.join(',')!==expected.join(',')||expected.length!==2||!s.materials.every(m=>plain(m,80)))reasons.push('Shop plan not approved or exact working shop recipient/units missing.');else{const words=[`Good morning ${p.name}. Shop plan ${source.day} (not an mHelp job).`,'AM: Helios stands. Verify correct solar stand/pole type, clean work area and equipment, take plate/photos.','PM: Helios '+s.units.join(' and ')+'. Two units only; test, clean, verify charged batteries and supplies.','Supplies: '+s.materials.join(', ')+'.','By 4 PM: log each completed unit/stand, battery readiness, supplies used/needed, pictures, open issues and sign-off.'].join('\n');if(inspectTechText(words,sender).ok)messages.push({recipientId:p.id,recipientName:p.name,kind:'shop_plan',version:s.version,words});else reasons.push('Shop message exceeds SMS budget.');}}
 out.sourceReady=!reasons.length; if(!out.sourceReady){out.messages=[];for(const c of cards)c.sendable=false;}return out;
}
