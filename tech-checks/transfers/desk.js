import {CHECKOUT_INTENT,SIM_CHECKS,checkoutSimRule,transferPurposeForIntent} from './checkout-sim-policy.js';
import '../tech-check-rules.js';
import {createPhoneGuide,guideHandoffAmendment} from './phone-guide.js';
import {matchesEquipment,equipmentHold,equipmentEligible} from './equipment-search.js';
import {createDailySignoff,newSignature,signatureJpeg,hasSignatureInk} from '../service-signoff-ui.js';
import {normalizeManifest,receiptDifferences,latestReceiptEvent,canRecordReceipt,TRANSFER_STATEMENT,INTAKE_CHECKS,INTAKE_QUESTIONS,INTAKE_HINTS,RECEIPT_EYE_CHECKS,transferTitle,TRANSFER_PURPOSES,transferPurposeLabel,hasTransferPurpose,installationBatteryPlan,checkWords,withSolarCheck} from './model.js';
import {transferClient,deviceDraft,transferJpeg} from './client.js';
const element=(tag,text='',className='')=>{const n=document.createElement(tag);n.textContent=text;if(className)n.className=className;return n;};
const button=(text,fn,secondary=false)=>{const b=element('button',text,secondary?'tc-secondary':'');b.type='button';b.onclick=fn;return b;};
const label=(text,input)=>{const l=element('label',text);l.append(input);return l;};
const number=value=>value===''?NaN:Number(value);
// Two big buttons answer a yes / no select. The select stays in the form: it is what gets checked and saved.
const twoWay=(pick,yes,no)=>{const row=element('div','','tc-two');const make=(text,value,kind)=>{const b=button(text,()=>{if(pick.disabled)return;pick.value=value;pick.removeAttribute('aria-invalid');pick.dispatchEvent(new Event('change',{bubbles:true}));sync();},true);b.classList.add(kind);return b;};const a=make(yes,'true','tc-two-yes'),b=make(no,'false','tc-two-no');const sync=()=>{a.setAttribute('aria-pressed',String(pick.value==='true'));b.setAttribute('aria-pressed',String(pick.value==='false'));};pick.classList.add('tc-two-select');pick.addEventListener('change',sync);sync();row.append(a,b);return row;};
const lines=value=>String(value||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
// Same rule as the database: a note that says something is still needed.
const noteSaysNeeded=value=>{const t=String(value||'').trim().toLowerCase();if(/^(n\/?a|none|no notes?|-|\.)?$/.test(t))return false;return /\b(need|needs|needed|missing|broken|bad|replace|replaced|waiting|pending|without|lost|cracked|dead|damaged)\b|not (working|installed|charged|programmed|online|recording)|no (sim|sd|battery|batteries|power|video|signal)/.test(t);};
const TRANSFER_FAMILIES=['Sniper','Ranger','Spotter','Solar Spotter','Recon 2','Helios'];
const noExtraParts=value=>/^(?:none|n\/?a|no(?:\s+additional|\s+extra)?\s+parts?)\.?$/i.test(String(value||'').trim());
const parts=value=>noExtraParts(value)?[]:lines(value).map((line,index)=>{const match=line.match(/^(.+?)\s*(?:\|\s*|:\s*|\s+[x×]\s*)(\d+)$/i);if(!match||!match[1].trim())throw new Error('Additional parts, line '+(index+1)+': use part name | quantity (example: SD card | 1). Leave this field blank or enter N/A if there are no extra parts.');return {name:match[1].trim(),quantity:number(match[2])};});
const itemInput=(item,purpose)=>({equipment_key:item.equipment_key,family:item.family,unit_tag:item.unit_tag,sims:lines(item.simText),battery_count:purpose==='truck_replenishment'?null:number(item.batteryText),battery_configuration:purpose==='truck_replenishment'?null:installationBatteryPlan(item.family,item.batteryConfiguration).configuration||null,parts:parts(item.partsText)});
const expectedText=(item,purpose)=>`${item.family} ${item.unit_tag}\nSIM: ${item.sims.join(', ')||'None listed'}${purpose==='truck_replenishment'?'':'\nUnit batteries: '+item.battery_count+(item.battery_configuration?' · '+installationBatteryPlan(item.family,item.battery_configuration).description:'')}\nParts: ${item.parts.map(p=>p.name+' × '+p.quantity).join(', ')||'None listed'}`;
const differenceLabel={family:'Unit family',unit_tag:'Unit number',sims:'SIM numbers',battery_count:'Batteries / battery boxes',battery_configuration:'Installation battery setup',parts:'Additional parts',item:'Equipment'};
const differenceValue=value=>Array.isArray(value)?value.map(v=>typeof v==='object'?v.name+' × '+v.quantity:v).join(', ')||'None':String(value??'None');
const eyeProblem=field=>RECEIPT_EYE_CHECKS.find(c=>'check:'+c.field===field)?.problem;
const differenceText=diff=>String(diff.field).startsWith('check:')?(eyeProblem(String(diff.field))?'Service marked a Problem: '+eyeProblem(String(diff.field))+'.':'Service marked a check as Problem: '+String(diff.field).slice(6).replace(/_ok$/,'').replaceAll('_',' ')+'.'):(differenceLabel[diff.field]||diff.field)+': IT sent '+differenceValue(diff.expected)+'; receipt records '+differenceValue(diff.actual)+'.';
function input(type,value,changed){const n=document.createElement(type==='textarea'?'textarea':'input');if(type!=='textarea')n.type=type;n.value=value??'';n.addEventListener('input',()=>changed(n.value));return n;}
function loadStyle(){if(document.querySelector('[data-transfer-style]'))return;const l=document.createElement('link');l.rel='stylesheet';l.href=new URL('./desk.css?v=shelf-solar-20261228',import.meta.url).href;l.dataset.transferStyle='';document.head.append(l);}
// Mounts inside the original TechCheck page, using its current account and database.
export function mountTransferDesk(root,context,{role='it',onUnavailable=null}={}){
 loadStyle();root.classList.add('tc-transfer');root.setAttribute('aria-label',role==='it'?'IT equipment check in and check out':'Equipment received from IT');
 const client=transferClient(context),urls=new Set();let disposed=false,data=null,simPolicy=false,drawerSims=null,contract=null,draft=null,storageKey='',busy=false,pending=0,statusNode=null,revision=0;
 const picker={query:'',selected:''};
 const phone=window.matchMedia('(max-width: 900px)');
 let draftWrites=Promise.resolve(),phoneGuide=null,revealAmendmentField=null;
 const checkoutIntent=()=>draft.checkoutIntent||draft.purpose;
 const simRule=item=>checkoutSimRule(checkoutIntent(),item);
 const fieldSimIssue=(item,index)=>{const rule=simRule(item);return rule.error?{detail:item.family+' '+item.unit_tag+': '+rule.error,control:fieldFor(index,rule.field)}:null;};
 // What the shelf test already answered for this unit (James, 28 Dec 2026: do not ask IT the same checks twice). No SIM in a swap: the SIM check does not count.
 const shelfChecks=item=>draft?.kind==='checkout'&&item.shelf?Object.fromEntries(Object.entries(item.shelf.checks).filter(([field,ok])=>ok===true&&!(item.simIncluded===false&&SIM_CHECKS.includes(field)))):{};
 const shelfPhoto=item=>item.shelf?.photo===true&&draft.photos.some(p=>p.equipment_key===item.equipment_key&&p.kind==='unit');
 const current=()=>!disposed&&client.current()&&root.isConnected;
 const guard=()=>{client.assert();if(disposed||!root.isConnected)throw new Error('This transfer screen is no longer active.');};
 const message=(text,error=false)=>{if(!current())return;if(!statusNode?.isConnected){statusNode=element('p','','tc-status');root.append(statusNode);}statusNode.textContent=text;statusNode.setAttribute('role',error?'alert':'status');};

 // The big tiles on the home show how many handoffs wait; they get the numbers from this read, not a second one.
 const announce=()=>{try{window.dispatchEvent(new CustomEvent('techcheck:handoffs-read',{detail:{role,actor:client.actor,awaiting:data.transfers.filter(t=>t.state==='awaiting_service').length,review:data.transfers.filter(t=>t.state==='discrepancy').length,toSign:data.transfers.filter(canRecordReceipt).length}}));}catch{}};
 const showSubmitError=(detail,control=null)=>{
  if(!current())return;
  let alert=root.querySelector('[data-transfer-submit-error]');
  if(!alert){alert=element('p','','tc-submit-error');alert.setAttribute('role','alert');alert.dataset.transferSubmitError='';const submit=root.querySelector('button[type=submit]');if(submit)submit.before(alert);else root.append(alert);}
  alert.textContent=detail;
  if(control?.isConnected&&revealAmendmentField)revealAmendmentField(control);
  if(control?.isConnected&&draft?.guided){const key=control.closest('[data-g]')?.dataset.g;if(key&&key!==draft.gstep){draft.gstep=key;if(phoneGuide)phoneGuide.show();else applyStep();}}
  if(control?.isConnected){control.setAttribute('aria-invalid','true');control.scrollIntoView({block:'center'});const target=control.closest('.tc-phone-native-choice')?.nextElementSibling?.querySelector('button')||control;target.focus({preventScroll:true});}
  else alert.scrollIntoView({block:'center'});
 };
 const hasProblem=item=>Object.values(item?.checks||{}).includes(false);
 // Service answers what eyes can see: the right unit and no damage (transfers/model.js RECEIPT_EYE_CHECKS).
 // IT's bench checks are IT's own, signed at checkout; the database accepts these two answers for a receipt.
 const receiptChecks=(item,expected)=>{
  const name=((expected?.family||item.family||'')+' '+(expected?.unit_tag||item.unit_tag||'')).trim()||'this unit';
  return RECEIPT_EYE_CHECKS.map(c=>({kind:'bool',field:c.field,label:c.ask(name)}));
 };
 function serviceChecks(group,item,expected,transfer){
  const steps=receiptChecks(item,expected,transfer);if(!steps.length)return;
  // a draft saved on this phone before 24 Dec 2026 may still hold answers to IT's list: they are not asked any more
  for(const key of Object.keys(item.checks||{}))if(!steps.some(step=>step.field===key))delete item.checks[key];
  const box=element('div','','tc-service-checks');
  box.append(element('strong','Look at the unit before you sign'),element('small','Pick Problem for anything that is not right and say what is wrong in Notes. IT or James will review it.'));
  for(const step of steps){
   const caption=step.label.replaceAll('{UNIT}',expected?.unit_tag||item.unit_tag).replaceAll('2026 Unit Tracker','2027 Unit Tracker');
   const pick=element('select');pick.required=true;pick.dataset.serviceCheck=step.field;
   pick.append(new Option('Choose Pass or Problem',''),new Option('Pass','true'),new Option('Problem','false'));
   pick.value=item.checks[step.field]===undefined?'':String(item.checks[step.field]);
   pick.onchange=()=>{const before=hasProblem(item);item.checks[step.field]=pick.value===''?undefined:pick.value==='true';changed();if(before!==hasProblem(item)&&transfer)render(transfer);};
   box.append(label(caption,pick),twoWay(pick,'Pass','Problem'));
  }
  group.append(box);
 }
 const fieldFor=(index,field)=>root.querySelector('[data-transfer-item="'+index+'"][data-transfer-field="'+field+'"]');
 const needsPhoto=item=>item.requirePhoto===true||(draft?.kind==='receipt'&&hasProblem(item))||!(draft?.kind==='receipt'&&draft.purpose==='truck_replenishment'&&item.receiptMode!=='difference'&&item.receivedAsListed===true);
 function validateBeforeSubmit(){
  if(!draft||draft.request)return null;
  if(draft.kind==='checkout'&&draft.checkoutIntent==='swap'&&!simPolicy)return {detail:'Swap SIM rules could not be verified. Refresh before sending; your draft is kept.'};
  const form=root.querySelector('form');
  if(!form)return null;
  if(draft.kind==='cancel'&&!String(draft.notes||'').trim())return {detail:'Write why you are cancelling before you sign.',control:form.querySelector('textarea')};
  const invalid=[...form.querySelectorAll('input,select,textarea')].find(control=>control.willValidate&&!control.checkValidity());
  if(invalid?.dataset.transferField==='receivedAsListed'){const item=draft.items[Number(invalid.dataset.transferItem)];return {detail:'Confirm that you received '+item.family+' '+item.unit_tag+' as listed, or report what is different or missing.',control:invalid};}
  if(invalid){
   const caption=invalid.getAttribute('aria-label')||invalid.closest('label')?.firstChild?.textContent?.trim()||'required field';
   return {detail:invalid.type==='checkbox'?'Finish the required equipment check before sending. Every required check must pass; report failed checks instead of marking them as passed.':'Complete '+caption+' before sending.',control:invalid};
  }
  if(draft.kind==='checkout'&&!draft.items.some(item=>!item.missing))return {detail:'Add at least one equipment unit to this handoff.'};
  if(draft.kind==='checkout'&&noteSaysNeeded(draft.notes)&&draft.noteReady!==true)return {detail:'Your note says something is still needed. Fix it before handing over, or tick "This note is only information — the equipment is ready".'};
  if(draft.kind==='receipt'&&noteSaysNeeded(draft.notes)&&draft.noteReady!==true&&!draft.items.some(i=>i.missing||i.receiptMode==='difference'||Object.values(i.checks||{}).includes(false)))return {detail:'Your note says something is wrong or missing. Mark that check as Problem, or tick "This note is only information — the equipment is ready".'};
  if(draft.kind==='receipt'&&!String(draft.notes||'').trim()&&draft.items.some(item=>!item.missing&&Object.values(item.checks||{}).includes(false)))return {detail:'You marked a check as Problem. Write in Notes what is wrong before you sign.'};
  if(!['return','cancel'].includes(draft.kind)&&!hasTransferPurpose(draft.purpose))return {detail:'IT / Owner must choose whether this handoff is for truck replenishment or installation before it can be signed.'};
  for(let index=0;index<draft.items.length;index++){
   const item=draft.items[index];if(item.missing)continue;
   if(draft.kind==='receipt'&&item.receiptMode!=='difference'&&!item.receivedAsListed)return {detail:'Confirm that you received '+item.family+' '+item.unit_tag+' as listed, or report what is different or missing.',control:fieldFor(index,'receivedAsListed')};
   if(simPolicy&&draft.kind==='checkout'){const issue=fieldSimIssue(item,index);if(issue)return issue;}
   try{parts(item.partsText);}catch(error){return {detail:error.message,control:fieldFor(index,'partsText')};}
   if(draft.kind==='checkout'&&draft.purpose==='installation'){
    const plan=installationBatteryPlan(item.workflow_type||item.family,item.batteryConfiguration),count=number(item.batteryText);
    if(!plan.configuration)return {detail:'Choose the installation battery setup for '+item.family+' '+item.unit_tag+'.',control:fieldFor(index,'batteryConfiguration')};
    if(count<plan.minimum||plan.exact&&count!==plan.count)return {detail:item.family+' '+item.unit_tag+' requires '+plan.description+'. Verify the actual count.',control:fieldFor(index,'batteryText')};
   }
   if(needsPhoto(item)&&!draft.photos.some(photo=>photo.equipment_key===item.equipment_key))return {detail:'Add the required equipment photo for '+item.family+' '+item.unit_tag+' before sending.',control:root.querySelector('[data-transfer-photo="'+index+'"]')};
  }
  if(!draft.signature.confirmed)return {detail:'Sign and check the accuracy confirmation before sending.',control:form.querySelector('.cos-daily-signoff input[type=checkbox]')};
  if(draft.signature.method==='drawn'&&!hasSignatureInk(draft.signature))return {detail:'Draw your signature, or select Type signature and enter your account name.',control:form.querySelector('.cos-signature-canvas')};
  return null;
 }
 const reset=()=>{phoneGuide=null;revealAmendmentField=null;for(const url of urls)URL.revokeObjectURL(url);urls.clear();root.replaceChildren();statusNode=null;delete root.dataset.tcScreen;};
 const persist=()=>{
  guard();
  const key=storageKey,snapshot=structuredClone(draft);
  const write=draftWrites.then(()=>deviceDraft(key,snapshot));
  draftWrites=write.catch(()=>{});
  return write;
 };
 const invalidate=()=>{if(draft?.signature)draft.signature.confirmed=false;const c=root.querySelector('.cos-daily-signoff input[type=checkbox]');if(c)c.checked=false;};
 const changed=()=>{invalidate();updateReceiptReview();persist().catch(e=>message(e.message,true));};
 function updateReceiptReview(){
  const review=root.querySelector('[data-receipt-comparison]');if(!review||draft?.kind!=='receipt')return;
  review.hidden=draft.items.every(item=>item.receiptMode!=='difference'&&!item.missing);
  if(review.hidden)return;
  review.replaceChildren(element('h2','Before you sign'));
  try{
   if(draft.items.some(item=>!item.missing&&item.receiptMode!=='difference'&&!item.receivedAsListed))throw new Error('Confirm receipt first.');
   const transfer=data.transfers.find(t=>t.id===draft.transferId),items=normalizeManifest(draft.items.filter(i=>!i.missing).map(item=>itemInput(item,draft.purpose)),{allowEmpty:true,purpose:draft.purpose,requirePlan:false}),differences=receiptDifferences(transfer.manifest,items,{purpose:draft.purpose});
   if(differences.length){review.append(element('p','These details differ from IT’s handoff. Your receipt will be saved for IT / Owner review. Record what you actually received.'));const list=element('ul');for(const diff of differences)list.append(element('li',differenceText(diff)));review.append(list);}
   else review.append(element('p','Your entries match IT’s handoff. Sign only after you have physically checked the equipment.'));
  }catch{review.append(element('p','Complete the received-equipment details above to compare them with IT’s handoff.'));}
 }
 function heading(text,detail){root.append(element('small','CAMERAS ONSITE · TECHCHECK'),element('h1',text));if(detail)root.append(element('p',detail));}
 async function load(notice=''){
  const turn=++revision;reset();heading(role==='it'?'Equipment handoffs':'Equipment received from IT');message('Reading your saved handoffs…');
  try{const [result,rules,sims,policy]=await Promise.all([client.read(),contract?Promise.resolve(contract):fetch(new URL('./checklist-contract.json',import.meta.url)).then(r=>{if(!r.ok)throw new Error('Equipment checks unavailable.');return r.json();}),role==='it'&&client.simDrawer?client.simDrawer():Promise.resolve(null),Promise.resolve().then(()=>context.db.rpc('techcheck_checkout_sim_policy_v1')).catch(()=>null)]);guard();if(turn!==revision)return;if(result.role!==role)throw new Error('Your current role does not match this screen.');data=result;simPolicy=policy?.data===1;drawerSims=sims;contract=rules;announce();home(notice);if(pendingJob)runJob(pendingJob);}
  catch(e){if(current()&&turn===revision){if(onUnavailable){onUnavailable(e.reason||'unavailable');return;}message('Handoffs unavailable. '+e.message+' Saved handoff status could not be verified.',true);root.append(button('Retry handoffs',()=>load()));}}
 }
 function home(notice=''){
  reset();draft=null;root.dataset.tcScreen='home';heading(role==='it'?'Check equipment. Hand it over.':'Equipment received from IT',role==='it'?'Check only the equipment being transferred. Service completes their own truck inventory.':'Physically verify the equipment assigned to you. IT sending it does not mean you accepted it.');
  if(role==='it'){const actions=element('div','','tc-actions');const out=button('Check Out / Hand Off',()=>start('checkout')),back=button('Check In / Return',()=>chooseReturns(),true);out.dataset.tcCheckout='';back.dataset.tcReturn='';actions.append(out,back);root.append(actions);}
  const relevant=data.transfers.filter(t=>role==='it'||['awaiting_service','discrepancy','accepted'].includes(t.state));
  root.append(element('h2',role==='it'?'Handoffs and returns':'Your equipment handoffs'));
  if(!relevant.length)root.append(element('p','No handoffs in the current saved view.'));
  for(const t of relevant){const c=element('article','','tc-card');c.append(element('h3',t.manifest.map(i=>i.family+' '+i.unit_tag).join(' · ')),element('strong',transferPurposeLabel(t.purpose),'tc-purpose'),element('p',`${t.it_name} → ${t.service_name}`),element('strong',transferTitle(t.state)),element('small','Handoff '+t.id,'tc-handoff-id'));
   const receipt=latestReceiptEvent(t);
   if(!hasTransferPurpose(t.purpose)&&['awaiting_service','discrepancy'].includes(t.state))c.append(element('p','IT / Owner must record whether this equipment is for truck replenishment or installation. Service can confirm receipt after that purpose is saved.','tc-purpose-note'));
   if(t.can_classify_purpose){const b=button('Choose handoff purpose',()=>classifyPurpose(t),true);b.dataset.tcPurpose='';c.append(b);}
   if(client.owner()&&receipt&&['awaiting_service','discrepancy'].includes(t.state))c.append(button('Complete as Owner',()=>ownerResolve(t)));
   if(role==='it'){
    const homeRevision=revision;void deviceDraft(client.actor+':purpose:'+t.id).then(savedPurpose=>{if(!current()||homeRevision!==revision||!c.isConnected||!savedPurpose?.request)return;c.append(button('Verify saved purpose update',()=>classifyPurpose(t),true));}).catch(()=>{});
   }
   if(canRecordReceipt(t)&&receipt)c.append(element('p','The handoff purpose has been clarified. Your earlier signed receipts are preserved. Confirm what you received under the purpose shown above.','tc-purpose-note'));
   if(receipt){
    const saved=element('section','','tc-receipt-saved');saved.setAttribute('aria-label','Saved Service receipt');saved.append(element('strong',canRecordReceipt(t)?'Earlier Service receipt saved':t.state==='discrepancy'?'Receipt saved — needs review':'Service receipt saved'),element('p',t.state==='discrepancy'?'The receipt is complete and saved. IT / Owner must review the differences. Do not submit this handoff again.':canRecordReceipt(t)?'These are the original receipt details. A new confirmation is required for the clarified purpose.':'The signed receipt is saved below.'),element('small','Latest receipt: '+new Date(receipt.signed_at).toLocaleString('en-US',{timeZone:'America/Chicago',hour12:false})+' Central'));
    if(!canRecordReceipt(t)&&receipt.snapshot?.differences?.length){const list=element('ul');for(const diff of receipt.snapshot.differences)list.append(element('li',differenceText(diff)));saved.append(list);}
    c.append(saved);
    if(role==='service'){
     const homeRevision=revision;void deviceDraft(client.actor+':receipt:'+t.id).then(savedDraft=>{if(!current()||homeRevision!==revision||!c.isConnected||!savedDraft?.request||!(t.events||[]).some(event=>event.kind==='receipt'&&event.id===savedDraft.request.p_request_id))return;c.append(button('Verify saved submission',()=>start('receipt',t),true));}).catch(()=>{});
    }
   }else if(t.state==='discrepancy')c.append(element('p','This handoff needs IT / Owner review. Reload to check its saved receipt details before continuing.'));
   if(role==='service'&&canRecordReceipt(t)){const b=button('Verify equipment received',()=>start('receipt',t));b.dataset.tcReceive='';c.append(b);}
   if(role==='service'&&t.state==='accepted'&&t.purpose==='installation')for(const i of t.manifest){const w=button('Set up '+i.family+' '+i.unit_tag+' at the site (Watchful setup)',()=>window.dispatchEvent(new CustomEvent('techcheck:watchful-start',{detail:{find:i.family+' '+i.unit_tag}})));w.dataset.watchfulNext='';c.append(w);}
   if(role==='it'&&t.state==='accepted'){const b=button('Check in this handoff',()=>start('return',t));b.dataset.tcCheckin='';c.append(b);}
   if(role==='it'&&['awaiting_service','discrepancy'].includes(t.state)){const b=button('Cancel this handoff',()=>start('cancel',t),true);b.dataset.tcCancel='';c.append(b);}
   const details=element('details');details.append(element('summary','Saved checks, notes and evidence'));
   for(const e of t.events||[]){const block=element('div');block.append(element('p',`${e.actor_name} · ${e.kind} · ${new Date(e.signed_at).toLocaleString('en-US',{timeZone:'America/Chicago',hour12:false})} Central`),element('p',e.snapshot?.notes||''));
    if(e.report_url){const link=element('a',e.kind==='purpose_amendment'?'Open purpose update report':'Open signed handoff report');link.href=e.report_url;link.target='_blank';link.rel='noopener noreferrer';block.append(link);}
    if(e.delivery)block.append(element('small',e.delivery==='sent'?'Report saved in Drive and emailed':e.delivery==='review'?'Report delivery needs IT review':'Report delivery pending'));
    if(e.snapshot?.differences?.length)block.append(element('pre',JSON.stringify(e.snapshot.differences,null,2),'tc-expected'));
    for(const p of e.photos||[]){const v=button('View '+(p.kind==='signature'?'signature':'equipment photo'),async()=>{try{const url=await client.photoUrl(p.path);guard();const a=element('a','Open saved photo');a.href=url;a.target='_blank';a.rel='noopener noreferrer';block.append(a);}catch(err){message(err.message,true);}},true);v.dataset.tcPhoto='';block.append(v);}details.append(block);
   }c.append(details);root.append(c);
  }
  const reload=button('Reload handoffs',()=>load(),true);reload.dataset.tcReload='';root.append(reload,element('p','Signed handoff reports and photos save to TechCheck Drive. Delivery retries automatically.','tc-draft-note'));
  if(notice)message(notice);
 }
 async function classifyPurpose(transfer){
  if(busy)return;const turn=++revision,key=client.actor+':purpose:'+transfer.id;
  try{
   let saved=await deviceDraft(key);guard();if(turn!==revision)return;
   const state=saved||{id:crypto.randomUUID(),purpose:'',reason:'',revision:transfer.revision,items:transfer.manifest.map(item=>({...item,batteryText:'',batteryConfiguration:installationBatteryPlan(item.family).configuration})),request:null};
   if(!state.request&&state.revision!==transfer.revision){await deviceDraft(key,undefined,true);await load('The handoff changed. Review its latest saved details before choosing its purpose.');return;}
   const remember=()=>deviceDraft(key,state).catch(error=>message(error.message,true));
   const paint=()=>{
    reset();heading('Choose handoff purpose','This saves an audited purpose update. Service must give a new confirmation; earlier signatures and receipts stay in the history.');root.append(button('Back to handoffs',()=>load(),true));
    if(state.request){root.append(element('p','This purpose update may already be saved. Retry the same update to verify it.'),button('Retry same purpose update',()=>save()));return;}
    const form=element('form');form.noValidate=true;form.setAttribute('aria-label','Handoff purpose update');form.onsubmit=event=>{event.preventDefault();void save();};
    const purpose=element('select');purpose.required=true;purpose.setAttribute('aria-label','What is this equipment for?');purpose.append(new Option('Choose the handoff purpose',''));for(const [value,caption] of Object.entries(TRANSFER_PURPOSES))purpose.append(new Option(caption,value));purpose.value=state.purpose;purpose.onchange=()=>{state.purpose=purpose.value;void remember();paint();};form.append(label('What is this equipment for?',purpose));
    for(let index=0;index<state.items.length;index++){
     const item=state.items[index],group=element('fieldset');group.append(element('legend',item.family+' '+item.unit_tag),element('pre',expectedText(item,'truck_replenishment'),'tc-expected'));
     if(state.purpose==='installation'){
      const plan=installationBatteryPlan(item.family,item.batteryConfiguration);
      if(plan.selectable){const setup=element('select');setup.required=true;setup.setAttribute('aria-label','Installation battery setup '+(index+1));setup.append(new Option('Choose installation battery setup',''));for(const option of plan.options)setup.append(new Option(option.label,option.value));setup.value=item.batteryConfiguration;setup.onchange=()=>{item.batteryConfiguration=setup.value;void remember();};group.append(label('Installation battery setup',setup));}
      else group.append(element('p','Required installation package: '+plan.description));
      const count=input('number',item.batteryText,value=>{item.batteryText=value;void remember();});count.required=true;count.min='0';count.max='9999';count.step='1';count.setAttribute('aria-label','Installation battery quantity '+(index+1));group.append(label('Installation battery quantity',count));
     }
     form.append(group);
    }
    if(state.purpose==='truck_replenishment')form.append(element('p','Service will confirm the equipment received. Spare batteries remain in the separate daily truck inventory.','tc-purpose-note'));
    const reason=input('textarea',state.reason,value=>{state.reason=value;void remember();});reason.required=true;reason.maxLength=2000;reason.setAttribute('aria-label','Reason for purpose update');form.append(label('Reason for purpose update',reason));const submit=element('button','Save purpose & request confirmation');submit.type='submit';form.append(submit);root.append(form);
    if(phone.matches)revealAmendmentField=guideHandoffAmendment(form,state,transfer,remember,showSubmitError);
   };
   const save=async()=>{
    if(busy)return;
    if(!state.request){
     const invalid=[...root.querySelectorAll('input,select,textarea')].find(control=>control.willValidate&&!control.checkValidity());if(invalid){showSubmitError('Complete '+(invalid.getAttribute('aria-label')||'the required field')+'.',invalid);return;}
     if(!hasTransferPurpose(state.purpose)||!state.reason.trim()){showSubmitError('Choose a purpose and record why it is being clarified.');return;}
     try{
      const items=state.items.map(item=>{const plan=installationBatteryPlan(item.family,item.batteryConfiguration),count=number(item.batteryText);if(state.purpose==='installation'&&(!plan.configuration||!Number.isInteger(count)||count<plan.minimum||plan.exact&&count!==plan.count))throw new Error(item.family+' '+item.unit_tag+' requires '+plan.description+'.');return {...item,battery_count:state.purpose==='truck_replenishment'?null:count,battery_configuration:state.purpose==='truck_replenishment'?null:plan.configuration};});
      state.request={p_request_id:state.id,p_transfer_id:transfer.id,p_expected_revision:state.revision,p_purpose:state.purpose,p_items:normalizeManifest(items,{purpose:state.purpose}),p_reason:state.reason.trim()};await deviceDraft(key,state);
     }catch(error){showSubmitError(error.message);return;}
    }
    busy=true;const controls=[...root.querySelectorAll('button,input,select,textarea')];for(const control of controls)control.disabled=true;
    try{guard();if(!navigator.onLine)throw new Error('Offline. Reconnect and retry the same purpose update.');await client.classify(state.request);guard();await deviceDraft(key,undefined,true);guard();await load('Purpose saved. Service must confirm receipt under the recorded purpose. Earlier signed receipts are unchanged.');}
    catch(error){if(current()){if(error.rejected){state.request=null;await deviceDraft(key,state).catch(()=>{});}paint();showSubmitError(error.message);}}
    finally{busy=false;for(const control of controls)if(control.isConnected)control.disabled=false;}
   };
   paint();
  }catch(error){message(error.message,true);}
 }
 async function ownerResolve(transfer){
  if(busy||!client.owner())return;
  const receipts=(transfer.events||[]).filter(event=>event.kind==='receipt');
  if(!receipts.length){message('No signed Service receipt is available for Owner completion.',true);return;}
  const turn=++revision,key=client.actor+':owner-resolution:'+transfer.id;
  try{
   let saved=await deviceDraft(key);guard();if(turn!==revision)return;
   const latest=latestReceiptEvent(transfer),state=saved||{id:crypto.randomUUID(),revision:transfer.revision,purpose:transfer.purpose||'truck_replenishment',receiptEventId:latest?.id||receipts.at(-1).id,reason:'',confirmed:false,request:null};
   if(!state.request&&state.revision!==transfer.revision){await deviceDraft(key,undefined,true);await load('The handoff changed. Review its latest saved receipt before completing it as Owner.');return;}
   const remember=()=>deviceDraft(key,state).catch(error=>message(error.message,true));
   const paint=()=>{
    reset();heading('Complete handoff as Owner','Review the saved Service receipt and equipment photo. This records your Owner decision; it does not replace or copy Josh’s or IT’s signature.');root.append(button('Back to handoffs',()=>load(),true));
    if(state.request){root.append(element('p','This Owner completion may already be saved. Retry the exact same completion to verify the result.'),button('Retry same Owner completion',()=>save()));return;}
    const form=element('form');form.noValidate=true;form.setAttribute('aria-label','Owner handoff completion');form.onsubmit=event=>{event.preventDefault();void save();};
    const purpose=element('select');purpose.required=true;purpose.setAttribute('aria-label','Owner handoff purpose');
    for(const [value,caption] of Object.entries(TRANSFER_PURPOSES)){const option=new Option(caption,value);if(transfer.purpose&&transfer.purpose!==value)option.disabled=true;if(!transfer.purpose&&value==='installation')option.disabled=true;purpose.append(option);}
    purpose.value=state.purpose;purpose.onchange=()=>{state.purpose=purpose.value;state.confirmed=false;void remember();paint();};form.append(label('Handoff purpose',purpose));
    if(!transfer.purpose)form.append(element('p','Legacy receipt: Truck replenishment can be completed from the saved equipment receipt. Installation still requires an existing Installation purpose and verified battery package.','tc-purpose-note'));
    const receiptSelect=element('select');receiptSelect.required=true;receiptSelect.setAttribute('aria-label','Signed Service receipt');
    for(const event of receipts)receiptSelect.append(new Option((event.actor_name||transfer.service_name)+' · '+new Date(event.signed_at).toLocaleString('en-US',{timeZone:'America/Chicago',hour12:false})+' Central',event.id));
    receiptSelect.value=state.receiptEventId;receiptSelect.onchange=()=>{state.receiptEventId=receiptSelect.value;state.confirmed=false;void remember();paint();};form.append(label('Signed Service receipt to use',receiptSelect));
    const selected=receipts.find(event=>event.id===state.receiptEventId)||latest||receipts.at(-1),actual=selected?.snapshot?.actual||[];
    const received=element('section');received.append(element('h2','Service recorded'));
    for(const item of actual)received.append(element('pre',expectedText(item,state.purpose),'tc-expected'));
    if(selected?.snapshot?.differences?.length){const list=element('ul');for(const diff of selected.snapshot.differences)list.append(element('li',differenceText(diff)));received.append(list);}
    for(const photo of selected?.photos||[]){if(photo.kind!=='unit')continue;received.append(button('View saved equipment photo',async()=>{try{const url=await client.photoUrl(photo.path);guard();const a=element('a','Open saved equipment photo');a.href=url;a.target='_blank';a.rel='noopener noreferrer';received.append(a);}catch(error){message(error.message,true);}},true));}
    received.dataset.ownerEvidence='';form.append(received);
    const confirmed=element('input');confirmed.type='checkbox';confirmed.required=true;confirmed.checked=state.confirmed===true;confirmed.setAttribute('aria-label','I reviewed the saved equipment photo and confirm the exact unit identity');confirmed.onchange=()=>{state.confirmed=confirmed.checked;void remember();};form.append(label('I reviewed the saved Service equipment photo and confirm it shows the exact unit number recorded in this receipt.',confirmed));
    const reason=input('textarea',state.reason,value=>{state.reason=value;void remember();});reason.required=true;reason.minLength=5;reason.maxLength=2000;reason.setAttribute('aria-label','Owner resolution reason');form.append(label('Owner resolution reason',reason));
    form.append(element('p','Completing this handoff will accept the saved equipment receipt under your Owner account. Original checkout and Service receipt records remain unchanged.','tc-purpose-note'));
    const submit=element('button','Complete handoff as Owner');submit.type='submit';form.append(submit);root.append(form);
    if(phone.matches)revealAmendmentField=guideHandoffAmendment(form,state,transfer,remember,showSubmitError);
   };
   const save=async()=>{
    if(busy)return;
    if(!state.request){
     const invalid=[...root.querySelectorAll('input,select,textarea')].find(control=>control.willValidate&&!control.checkValidity());if(invalid){showSubmitError('Complete '+(invalid.getAttribute('aria-label')||'the required field')+'.',invalid);return;}
     state.request={p_request_id:state.id,p_transfer_id:transfer.id,p_expected_revision:state.revision,p_purpose:state.purpose,p_receipt_event_id:state.receiptEventId,p_identity_confirmed:state.confirmed===true,p_reason:state.reason.trim()};await deviceDraft(key,state);
    }
    busy=true;const controls=[...root.querySelectorAll('button,input,select,textarea')];for(const control of controls)control.disabled=true;
    try{guard();if(!navigator.onLine)throw new Error('Offline. Reconnect and retry the same Owner completion.');await client.ownerResolve(state.request);guard();await deviceDraft(key,undefined,true);guard();await load('Owner completion saved. The handoff is accepted under your Owner account; the original IT and Service signatures remain unchanged.');}
    catch(error){if(current()){if(error.rejected){state.request=null;await deviceDraft(key,state).catch(()=>{});}paint();showSubmitError(error.message);}}
    finally{busy=false;for(const control of controls)if(control.isConnected)control.disabled=false;}
   };
   paint();
  }catch(error){message(error.message,true);}
 }
 function chooseReturns(guided=false){reset();heading('Check In / Return','Choose a handoff accepted by Service. Returns remain held for inventory review or repair.');root.append(button('Back',()=>home(),true));const rows=data.transfers.filter(t=>t.state==='accepted');if(!rows.length)root.append(element('p','No accepted handoffs are available for return.'));for(const t of rows)root.append(button(t.service_name+' · '+t.manifest.map(i=>i.family+' '+i.unit_tag).join(', '),()=>start('return',t,{guided})));}
 // From the shelf page, for a job: the unit and its purpose are already picked. An unfinished handoff of another kind is kept, never mixed.
 function addShelfUnit({unit,intent}){
  const e=data.equipment.find(i=>i.equipment_key===unit);
  if(!equipmentEligible(e)){home(e?equipmentHold(e):'That unit is not free in the shop any more.');return false;}
  const already=draft.items.find(i=>i.equipment_key===unit);if(already){already.fromShelf=true;return true;}
  if(draft.items.length&&checkoutIntent()!==intent){home('You have an unfinished handoff. Open Check out a unit and finish it first, then send '+e.family+' '+e.unit_tag+'.');return false;}
  if(!draft.items.length)draft.gstep='who';// the shelf page already asked what it is for
  draft.checkoutIntent=simPolicy?intent:undefined;draft.purpose=transferPurposeForIntent(intent);
  const plan=installationBatteryPlan(e.workflow_type||e.family);
  draft.items.push({placement_evidence:e.placement_evidence,equipment_key:e.equipment_key,family:e.family,unit_tag:e.unit_tag,workflow_type:e.workflow_type,simText:'',batteryText:plan.count===0?'0':'',batteryConfiguration:plan.configuration,partsText:'',checks:{},missing:false,fromShelf:true});
  return true;
 }
 // The shelf is read again each time this handoff opens: a unit taken off the shelf since then is checked in full.
 async function carryShelf(turn){
  const own=draft,from=own.items.filter(i=>i.fromShelf);if(own.kind!=='checkout'||!from.length)return;
  let ready=null;try{const {data:shelf,error}=await context.db.rpc('shelf_v1');if(!error&&Array.isArray(shelf?.ready))ready=shelf.ready;}catch{}
  guard();if(turn!==revision||!ready)return;
  for(const item of from){
   const unit=ready.find(r=>r.key===item.equipment_key);
   if(item.shelf&&item.shelf.id!==unit?.id){if(item.shelf.photo)own.photos=own.photos.filter(p=>p.equipment_key!==item.equipment_key);delete item.shelf;}
   if(!unit){delete item.fromShelf;continue;}
   if(!unit.checks||typeof unit.checks!=='object')continue;
   item.shelf=item.shelf||{id:unit.id,checks:unit.checks,by:unit.tested_by,at:unit.tested_at,photo:false};
   if(item.shelf.photo||own.photos.some(p=>p.equipment_key===item.equipment_key))continue;
   try{const got=await fetch(await client.photoUrl(unit.photo));if(!got.ok)throw new Error();const blob=new Blob([await got.arrayBuffer()],{type:'image/jpeg'});if(!blob.size)throw new Error();own.photos.push({equipment_key:item.equipment_key,kind:'unit',blob});item.shelf.photo=true;}catch{/* No picture: the photo is asked for as before. */}
   guard();if(turn!==revision)return;
  }
 }
 async function start(kind,transfer=null,opts={}){
  if(busy)return;const turn=++revision;storageKey=client.actor+':'+kind+':'+(transfer?.id||'new');
  try{await draftWrites;const saved=await deviceDraft(storageKey);guard();if(turn!==revision)return;
   if(kind==='receipt'&&!canRecordReceipt(transfer)&&(!saved?.request||!(transfer.events||[]).some(event=>event.kind==='receipt'&&event.id===saved.request.p_request_id))){home('This handoff already needs IT / Owner review. Check the saved receipt below; do not submit it again.');return;}
   const purpose=transfer?.purpose||'';
   draft=saved||{kind,id:crypto.randomUUID(),transferId:transfer?.id||null,revision:transfer?.revision||0,serviceActor:transfer?.service_actor||'',purpose,items:(kind==='cancel'?[]:transfer?.manifest||[]).map(i=>initialItem(i,kind,purpose)),photos:[],signature:newSignature(),notes:'',request:null};
   if(transfer&&draft.revision!==transfer.revision&&!draft.request){
    reset();heading('Handoff changed','Your unsent draft refers to an older revision. Review the latest saved details before recording what you actually received.');
    root.append(element('small','Handoff '+transfer.id+' · current revision '+transfer.revision));
    for(const item of transfer.manifest)root.append(element('pre',expectedText(item,transfer.purpose),'tc-expected'));
    root.append(button('Discard stale draft and review latest handoff',async()=>{if(busy)return;try{guard();await deviceDraft(storageKey,undefined,true);guard();draft=null;await load('The old unsent draft was discarded. Review the latest handoff and verify the equipment yourself.');}catch(error){message(error.message,true);}},true),button('Back to handoffs',()=>load(),true));
    return;
   }
   if(!draft.request){
    if(opts.guided===true&&!draft.desktopGuide)draft.guided=true;
    if(opts.guided===true&&kind==='checkout'&&hasTransferPurpose(opts.purpose)&&!draft.items.length&&!draft.purpose)draft.purpose=opts.purpose;
    if(opts.unit&&kind==='checkout'&&!addShelfUnit(opts))return;
    if(kind==='checkout')await carryShelf(turn);
    if(turn!==revision)return;
    syncGuideLayout();
   }
   await persist();render(transfer);
  }catch(e){message(e.message,true);}
 }
 function originalEvidence(group,transfer,item,expected=item){
  const event=(transfer?.events||[]).find(event=>event.kind==='checkout');
  const photo=(event?.photos||[]).find(photo=>photo.kind==='unit'&&photo.equipment_key===item.equipment_key);
  const fallback=()=>{if(!group.isConnected||group.querySelector('[data-add-current-photo]')||item.requirePhoto)return;const add=button('Add a current equipment photo',()=>{item.requirePhoto=true;changed();render(transfer);},true);add.dataset.addCurrentPhoto='';const note=element('small','The original IT photo is unavailable. Add a current equipment photo to complete the receipt.');if(phoneGuide){const key=group.dataset.gf+'-receipt';for(const n of [note,add]){n.dataset.g=key;n.classList.toggle('g-on',draft.gstep===key);}}group.append(note,add);};
  if(!photo){queueMicrotask(fallback);return;}
  const evidence=element('figure','','tc-evidence tc-original-evidence');evidence.append(element('figcaption','Original IT handoff photo — provided by '+transfer.it_name));group.append(evidence);
  void client.photoUrl(photo.path).then(url=>{if(!current()||!evidence.isConnected)return;const img=element('img');img.alt='Original IT handoff photo for '+expected.family+' '+expected.unit_tag;img.onerror=fallback;img.src=url;evidence.prepend(img);}).catch(fallback);
 }
 function photoField(group,item,index){
  const photoInput=element('input');photoInput.type='file';photoInput.accept='image/*';photoInput.setAttribute('capture','environment');photoInput.classList.add('tc-photo-input');photoInput.setAttribute('aria-label','Equipment photo '+(index+1));photoInput.dataset.transferPhoto=String(index);
  const preview=element('div','','tc-evidence'),old=draft.photos.find(p=>p.equipment_key===item.equipment_key);const words=element('span','Take the photo'),take=button('',()=>{if(!photoInput.disabled)photoInput.click();});take.append(words);take.classList.add('tc-photo-take');take.dataset.tcPhoto='';const show=blob=>{const url=URL.createObjectURL(blob);urls.add(url);const img=element('img');img.alt='Saved equipment photo';img.src=url;preview.replaceChildren(img);words.textContent='Take it again';take.classList.add('tc-photo-done');photoInput.removeAttribute('aria-invalid');};if(old)show(old.blob);
  photoInput.onchange=async()=>{if(busy||!photoInput.files[0])return;const ownerDraft=draft,formRevision=revision;pending++;photoInput.disabled=true;try{const blob=await transferJpeg(photoInput.files[0]);guard();if(draft!==ownerDraft||formRevision!==revision)return;draft.photos=draft.photos.filter(p=>p.equipment_key!==item.equipment_key).concat({equipment_key:item.equipment_key,kind:'unit',blob});invalidate();await persist();show(blob);root.querySelector('[data-transfer-submit-error]')?.remove();message(draft.guided?'Photo saved.':'Photo saved in this device draft.');}catch(e){message(e.message,true);}finally{pending--;photoInput.disabled=false;photoInput.value='';}};
  group.append(label('Equipment photo — required',photoInput),take,preview);
 }
 function initialItem(i,kind,purpose){
  return {...i,simText:i.sims.join('\n'),batteryText:kind==='receipt'&&purpose==='truck_replenishment'?'':String(i.battery_count??''),
   batteryConfiguration:i.battery_configuration||installationBatteryPlan(i.family).configuration,partsText:i.parts.map(p=>p.name+' | '+p.quantity).join('\n'),
   receiptMode:'as_listed',receivedAsListed:false,checks:{},missing:false};
 }
 function restartPhoneDraft(index,transfer){
  if(busy||pending||!draft||draft.request)return;
  const item=draft.items[index],single=draft.items.length<=1;
  if(item){
   const source=transfer?.manifest.find(i=>i.equipment_key===item.equipment_key);
   if(draft.kind!=='checkout'&&!source)return;
   if(draft.kind==='checkout')draft.items.splice(index,1);
   else draft.items[index]=initialItem(source,draft.kind,draft.purpose);
   draft.photos=draft.photos.filter(p=>p.equipment_key!==item.equipment_key);
  }
  if(single){draft.notes='';delete draft.noteReady;}
  if(draft.kind==='checkout'&&single){draft.purpose='';delete draft.checkoutIntent;draft.serviceActor='';}
  draft.signature=newSignature();picker.query='';picker.selected='';
  draft.gstep=draft.kind==='checkout'?(single?'purpose':'units'):item?'u'+index+'-receipt':'notes';
  changed();render(transfer);root.scrollIntoView({block:'start'});
 }
 function removeCheckoutUnit(item,transfer){
  if(busy||draft?.kind!=='checkout'||draft.request||!draft.items.includes(item))return;
  if(!window.confirm('Remove '+item.family+' '+item.unit_tag+' from this unfinished handoff? Its draft answers and photos will be cleared.'))return;
  draft.items=draft.items.filter(entry=>entry!==item);
  draft.photos=draft.photos.filter(photo=>photo.equipment_key!==item.equipment_key);
  draft.gstep='units';changed();render(transfer);
 }
 function render(transfer){
  reset();heading({checkout:'Check Out / Hand Off',receipt:'Verify equipment received',return:'Check In / Return',cancel:'Cancel this handoff'}[draft.kind],draft.kind==='cancel'?'Use this when it went to the wrong tech, or the unit is not going out after all. The unit goes back to the Shop list. The signed record is kept.':'');root.append(button(phone.matches&&!draft.request?'Save and exit':'Back to handoffs',async()=>{
   if(busy||pending){message('Wait for the current save to finish.',true);return;}
   try{if(!draft.request)await persist();await load();}catch(error){message(error.message,true);}
  },true));
  if(draft.request){root.append(element('p','This submission may already be saved. Retry exactly the same submission to verify it; do not create a duplicate.'),button('Retry same submission',()=>complete(transfer)));return;}
  const form=element('form');form.noValidate=true;form.setAttribute('aria-label','Equipment transfer form');form.onsubmit=e=>{e.preventDefault();if(phoneGuide&&draft.gstep!=='confirm'){phoneGuide.next();return;}void complete(transfer);};
  if(draft.kind==='checkout'){
   const purpose=element('select');purpose.required=true;purpose.setAttribute('aria-label','What is this equipment for?');purpose.append(new Option('Choose the handoff purpose',''));for(const [value,caption] of Object.entries(simPolicy?CHECKOUT_INTENT:TRANSFER_PURPOSES))purpose.append(new Option(caption,value));purpose.value=simPolicy?checkoutIntent():draft.purpose;purpose.onchange=()=>{if(phone.matches&&draft.items.length&&purpose.value!==checkoutIntent()&&!window.confirm('Change the purpose for every unit in this handoff and redo its preparation checks?')){purpose.value=checkoutIntent();return;}draft.checkoutIntent=simPolicy?purpose.value:undefined;draft.purpose=transferPurposeForIntent(purpose.value);for(const item of draft.items){item.checks={};delete item.simIncluded;item.batteryText=draft.purpose==='installation'&&installationBatteryPlan(item.workflow_type||item.family).count===0?'0':'';item.batteryConfiguration=installationBatteryPlan(item.workflow_type||item.family).configuration;}changed();render(transfer);};const preset=draft.guided===true&&hasTransferPurpose(draft.purpose);const purposeLabel=label('What is this equipment for?',purpose);if(preset&&!simPolicy&&!phone.matches)purposeLabel.classList.add('tc-g-quiet');form.append(purposeLabel);
   if(draft.purpose==='truck_replenishment')form.append(element('p',preset?'A spare for their truck.':'Truck replenishment — add these units to the truck. Spare batteries are counted separately in the daily truck inventory.','tc-purpose-note'));
   if(draft.purpose==='installation')form.append(element('p',simPolicy?(checkoutIntent()==='swap'?'For a replacement at a site. Say whether a new SIM is going with each unit.':'For a new install. A SIM is required for each unit.'):(preset?'For an install at a job site.':'Installation — prepare the equipment and its required installation battery package.'),'tc-purpose-note'));
   const recipient=element('select');recipient.required=true;recipient.setAttribute('aria-label','Receiving Service technician');recipient.append(new Option('Choose Service technician',''));for(const tech of data.technicians)recipient.append(new Option(tech.name,tech.id));recipient.value=draft.serviceActor;recipient.onchange=()=>{draft.serviceActor=recipient.value;changed();};form.append(label(draft.guided?'Which Service tech gets it?':'Hand off to',recipient));
   const search=element('input');search.type='search';search.setAttribute('aria-label','Search equipment');search.placeholder='Unit number, name or keywords';search.value=picker.query;
   const equipment=element('select');equipment.setAttribute('aria-label','Select equipment');equipment.onchange=()=>{picker.selected=equipment.value;if(draft.guided&&equipment.value)addUnit();};
   const results=element('p');results.setAttribute('role','status');results.setAttribute('aria-live','polite');
   const holds=element('ul');holds.setAttribute('aria-label','Equipment hold reasons');
   const filter=()=>{
    const matches=data.equipment.filter(item=>matchesEquipment(item,picker.query));
    equipment.replaceChildren(new Option(matches.length?(draft.guided?'Tap here to pick the unit':'Choose a saved Shop unit'):'No matching equipment',''));holds.replaceChildren();
    for(const item of matches){const name=item.unit_name||item.family+' '+item.unit_tag,reason=equipmentHold(item);const option=new Option(name+(reason?' · '+reason:''),item.equipment_key);option.disabled=!equipmentEligible(item);equipment.append(option);if(reason&&picker.query.trim())holds.append(element('li',name+' — '+reason));}
    if(!matches.some(item=>item.equipment_key===picker.selected&&equipmentEligible(item)))picker.selected='';
    equipment.value=picker.selected;
    const open=matches.filter(equipmentEligible).length;results.textContent=draft.guided?(!matches.length?'Nothing matches. Try another number.':!open?'That unit cannot go out right now. The reason is below.':picker.query.trim()?open+(open===1?' unit you can pick':' units you can pick'):''):matches.length+' matching units · '+open+' available. '+(!matches.length?'Try another number or name.':'Held units cannot be selected.');
   };
   search.oninput=()=>{picker.query=search.value;filter();};search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();equipment.focus();}};filter();
   const clear=button('Clear equipment search',()=>{picker.query='';search.value='';filter();search.focus();},true);clear.classList.add('tc-g-quiet-button');form.append(label(draft.guided?'Type the unit number':'Search equipment',search),clear,results,holds);
   const addUnit=()=>{if(!hasTransferPurpose(draft.purpose))return message('Choose the handoff purpose first.',true);const e=data.equipment.find(i=>i.equipment_key===equipment.value);if(!equipmentEligible(e))return message(e?equipmentHold(e):'Select an available Shop unit.',true);if(draft.items.some(i=>i.equipment_key===e.equipment_key))return message('That unit is already included.',true);if(draft.items.length>=20)return message('Use at most 20 units.',true);const plan=installationBatteryPlan(e.workflow_type||e.family);draft.items.push({placement_evidence:e.placement_evidence,equipment_key:e.equipment_key,family:e.family,unit_tag:e.unit_tag,workflow_type:e.workflow_type,simText:'',batteryText:draft.purpose==='installation'&&plan.count===0?'0':'',batteryConfiguration:plan.configuration,partsText:'',checks:{},missing:false});if(draft.guided){picker.selected='';picker.query='';}changed();render(transfer);};const add=button('Add unit to handoff',addUnit,true);add.classList.add('tc-g-quiet-button');form.append(label(draft.guided?'Pick the unit':'Equipment',equipment),add);
  }else{
   form.append(element('strong',transferPurposeLabel(draft.purpose),'tc-purpose'),element('p',`${transfer.it_name} → ${transfer.service_name}`),element('small','Handoff '+transfer.id,'tc-handoff-id'));
   if(draft.kind==='cancel')for(const item of transfer.manifest)form.append(element('pre',expectedText(item,draft.purpose||'truck_replenishment'),'tc-expected'));
   if(draft.purpose==='truck_replenishment'&&draft.kind!=='cancel')form.append(element('p','Confirm the equipment you received. Spare batteries are counted separately in your daily truck inventory.','tc-purpose-note'));
   if(draft.purpose==='installation'&&draft.kind==='receipt')form.append(element('p','Look at the unit and at what IT sent before you sign.','tc-purpose-note'));
  }
  draft.items.forEach((item,index)=>{
   const expected=transfer?.manifest.find(i=>i.equipment_key===item.equipment_key),group=element('fieldset');group.dataset.itemIndex=String(index);group.append(element('legend',(expected?.family||item.family)+' '+(expected?.unit_tag||item.unit_tag)));
   const simpleReceipt=draft.kind==='receipt',install=draft.purpose==='installation',asListed=simpleReceipt&&item.receiptMode!=='difference';
   // "As listed" means exactly what IT sent, so the saved receipt carries IT's own list (an older draft on a phone may hold blanks).
   const listed=()=>{item.family=expected.family;item.unit_tag=expected.unit_tag;item.simText=expected.sims.join('\n');item.partsText=expected.parts.map(p=>p.name+' | '+p.quantity).join('\n');if(install){item.batteryText=String(expected.battery_count??'');item.batteryConfiguration=expected.battery_configuration||item.batteryConfiguration;}};
   if(asListed&&expected)listed();
   if(expected)group.append(element('pre','IT sent:\n'+expectedText(expected,draft.purpose),'tc-expected'));
   if(simpleReceipt){
    if(!install)originalEvidence(group,transfer,item,expected);
    if(asListed){
     const confirm=element('input');confirm.type='checkbox';confirm.required=true;confirm.checked=item.receivedAsListed===true;confirm.dataset.transferItem=String(index);confirm.dataset.transferField='receivedAsListed';confirm.onchange=()=>{item.receivedAsListed=confirm.checked;item.missing=false;changed();};group.append(label('I received this equipment as listed',confirm));
     group.append(button('Something is different or missing',()=>{item.receiptMode='difference';item.receivedAsListed=false;item.family='';item.unit_tag='';item.simText='';item.partsText='';if(install)item.batteryText='';changed();render(transfer);},true));
    }else group.append(element('p','Record what you actually received. The differences will be saved for IT / Owner review.'),button('Receive this equipment as listed',()=>{item.receiptMode='as_listed';item.receivedAsListed=false;item.missing=false;listed();changed();render(transfer);},true));
   }
   if(draft.kind==='receipt'&&!asListed){const missing=element('input');missing.type='checkbox';missing.checked=item.missing;missing.onchange=()=>{item.missing=missing.checked;changed();render(transfer);};const missingLabel=label('I did not receive this item',missing);missingLabel.dataset.missingChoice='';group.append(missingLabel);}
   if(draft.kind==='receipt'&&!item.missing)serviceChecks(group,item,expected,transfer);
   if(asListed&&(install||item.requirePhoto||hasProblem(item))){if(!install&&!item.requirePhoto){const note=element('p','You marked a Problem. Take a photo that shows it.','tc-purpose-note');note.dataset.photoNote='';group.append(note);}photoField(group,item,index);}
   if(!item.missing&&!asListed){
    const usePolicy=simPolicy&&draft.kind==='checkout';
    const swapping=usePolicy&&checkoutIntent()==='swap';
    const inputs=[['family','Unit family / name','text'],['unit_tag','Unit number','text']];
    if(swapping){
     const sim=element('select');sim.required=true;sim.dataset.transferItem=String(index);sim.dataset.transferField='simIncluded';
     sim.setAttribute('aria-label','Is a SIM included for '+item.family+' '+item.unit_tag+'?');
     sim.append(new Option('Choose Yes or No',''),new Option('Yes — a SIM is included','yes'),new Option('No — no SIM is included','no'));
     sim.value=item.simIncluded===true?'yes':item.simIncluded===false?'no':'';
     sim.onchange=()=>{item.simIncluded=sim.value==='yes'?true:sim.value==='no'?false:undefined;if(item.simIncluded===false)item.simText='';for(const field of SIM_CHECKS)delete item.checks[field];changed();render(transfer);};
     group.append(label('Is a SIM included for this swap?',sim));
    }
    if((!swapping||item.simIncluded===true)&&!(phone.matches&&draft.guided&&draft.kind==='checkout'&&simPolicy&&checkoutIntent()==='truck_replenishment'&&!item.recordStockSIM&&!lines(item.simText).length))inputs.push(['simText',usePolicy?(checkoutIntent()==='truck_replenishment'?'SIM numbers (optional)':'SIM numbers (required, one per line)'):'Exact SIM numbers (one per line; blank only when none)','textarea']);

    if(draft.purpose!=='truck_replenishment')inputs.push(['batteryText','Batteries / battery boxes on this unit','number']);
    inputs.push(['partsText','Additional parts (one per line: name | quantity)','textarea']);
    if(draft.purpose==='installation'){
     const plan=installationBatteryPlan(expected?.family||item.workflow_type||item.family,item.batteryConfiguration);
     if(plan.selectable){const configuration=element('select');configuration.required=true;configuration.setAttribute('aria-label','Installation battery setup '+(index+1));configuration.dataset.transferItem=String(index);configuration.dataset.transferField='batteryConfiguration';configuration.append(new Option('Choose installation battery setup',''));for(const option of plan.options)configuration.append(new Option(option.label,option.value));configuration.value=item.batteryConfiguration;configuration.disabled=draft.kind==='return';configuration.onchange=()=>{item.batteryConfiguration=configuration.value;changed();render(transfer);};group.append(label('Installation battery setup',configuration));}
     else{const note=element('p','Required installation package: '+plan.description,'tc-purpose-note');note.dataset.batteryNote='';group.append(note);}
    }
    const plain=draft.guided?{family:'What kind of unit is it?',simText:draft.kind==='checkout'?'SIM card number (pick it above, or type it)':'SIM card number',batteryText:'How many batteries / battery boxes?',partsText:'Extra parts (optional)'}:{};
    for(const [field,caption,type] of inputs){
     if(field==='family'&&draft.kind==='receipt'){const OTHER='__other__';const pick=element('select');pick.required=true;pick.setAttribute('aria-label',caption+' '+(index+1));pick.dataset.transferItem=String(index);pick.dataset.transferField=field;pick.append(new Option('Choose the unit type',''));for(const f of TRANSFER_FAMILIES)pick.append(new Option(f,f));pick.append(new Option('Something else (type it)',OTHER));const typed=String(item.family||'').trim(),known=TRANSFER_FAMILIES.find(f=>f.toLowerCase()===typed.toLowerCase());if(known&&known!==item.family)item.family=known;const other=Boolean(typed&&!known)||item.familyOther===true;pick.value=other?OTHER:(known||'');group.append(label(plain[field]||caption,pick));if(other){const box=input('text',known?'':item.family,value=>{item.family=value;changed();});box.required=true;box.setAttribute('aria-label','Other unit type '+(index+1));group.append(label('What unit type did you receive?',box));}pick.onchange=()=>{if(pick.value===OTHER){item.familyOther=true;item.family='';}else{item.familyOther=false;item.family=pick.value;}changed();render(transfer);};continue;}
     const n=input(type,item[field],value=>{item[field]=value;if(usePolicy&&field==='simText'&&checkoutIntent()==='truck_replenishment')for(const f of SIM_CHECKS)delete item.checks[f];changed();});if(usePolicy&&field==='simText'&&checkoutIntent()==='truck_replenishment')n.addEventListener('change',()=>render(transfer));n.setAttribute('aria-label',caption+' '+(index+1));n.dataset.transferItem=String(index);n.dataset.transferField=field;if(['family','unit_tag','batteryText'].includes(field))n.required=true;if(draft.kind==='return')n.readOnly=true;if(type==='number'){n.min='0';n.max='9999';n.step='1';}const fieldLabel=label(plain[field]||(field==='partsText'?'Additional parts (optional — name | quantity, or N/A for none)':caption),n);if(draft.guided&&draft.kind!=='receipt'&&(field==='family'||field==='unit_tag'))fieldLabel.classList.add('tc-g-quiet');group.append(fieldLabel);if(field==='partsText')group.append(element('small',draft.guided?'One per line, like: SD card x 1. Leave blank if there are none.':'Example: SD card | 1. Leave blank if no additional parts.'));if(field==='simText'&&draft.guided&&draft.kind!=='return')group.append(element('small',usePolicy&&checkoutIntent()!=='truck_replenishment'?'Enter the actual card number. Do not enter N/A.':'One per line. Leave blank if there is no SIM.'));
     if(phone.matches&&draft.guided&&usePolicy&&checkoutIntent()==='truck_replenishment'&&field==='partsText'){
      const addSim=button(lines(item.simText).length?'Edit optional SIM':'Include a SIM (optional)',()=>{
       item.recordStockSIM=true;draft.gstep='u'+index+'-simText';persist().catch(e=>message(e.message,true));render(transfer);
      },true);
      addSim.dataset.optionalStockSim='';group.append(addSim);
     }
     if(draft.kind==='checkout'&&field==='simText'&&Array.isArray(drawerSims)){
      const inUse=new Set(draft.items.flatMap(i=>lines(i.simText)).map(v=>String(v).replace(/[^0-9A-Za-z]/g,'').toUpperCase()));
      const pick=element('select');pick.setAttribute('aria-label','Pick a SIM from the drawer '+(index+1));
      pick.append(new Option(drawerSims.length?'Pick a SIM from the drawer ('+drawerSims.length+' in the drawer)':'The SIM drawer is empty — ask James to add cards',''));
      for(const c of drawerSims)if(!inUse.has(c.sim))pick.append(new Option('…'+c.sim.slice(-6)+' · '+c.sim+(c.carrier?' · '+c.carrier:''),c.sim));
      pick.onchange=()=>{if(!pick.value)return;item.simText=[...lines(item.simText).filter(v=>!/^N\/?A$/i.test(String(v).trim())),pick.value].join('\n');changed();render(transfer);};
      if(draft.guided){const pickerLabel=label('Pick the SIM from the drawer',pick);pickerLabel.dataset.phoneSim='';fieldLabel.before(pickerLabel,element('small','Picking a SIM fills in its number below.'));}else group.append(label('SIM from the drawer',pick),element('small','Picking a SIM adds its full number above. A SIM handed over here leaves the drawer list.'));
     }
     if(draft.kind==='receipt'&&field==='batteryText')group.append(element('small','Count batteries of the required installation type shown above. If that type was not received, enter 0 and explain the difference in Notes.'));
    }
    const skippedBatteryChecks=['delivery_batteries_charged_ok','helios_battery_box_installed_ok','helios_battery_120v_charged_ok'];
    const fields=draft.kind==='checkout'?(withSolarCheck(window.TechCheckRules.itChecklist({equipment_type:item.workflow_type,purpose:draft.purpose==='installation'?'DELIVERY':'BACKUP',unit_tag:item.unit_tag,required_battery_count:installationBatteryPlan(item.workflow_type,item.batteryConfiguration).minimum??0},1),{...item,unit_name:data.equipment.find(e=>e.equipment_key===item.equipment_key)?.unit_name}).filter(s=>s.kind==='bool'&&shelfChecks(item)[s.field]!==true&&(draft.purpose!=='truck_replenishment'||!skippedBatteryChecks.includes(s.field))&&(!simPolicy||!simRule(item).skipChecks||!SIM_CHECKS.includes(s.field)))):draft.kind==='return'?INTAKE_CHECKS.filter(field=>draft.purpose!=='truck_replenishment'||field!=='batteries_ok').map(field=>({field,label:INTAKE_QUESTIONS[field]||field.replaceAll('_',' '),hint:INTAKE_HINTS[field]||''})):[];
    if(draft.kind==='checkout'){const note=element('small',draft.purpose==='installation'?'Installation preparation checks. Service verifies the received installation package.':'Truck replenishment equipment checks. Daily truck inventory records spare batteries separately.');note.dataset.checkCaption='';group.append(note);if(item.shelf){const done=element('div','','tc-shelf-done');done.dataset.shelfDone='';done.append(element('strong','Tested on the shelf'),element('p','By '+item.shelf.by+' on '+new Date(item.shelf.at).toLocaleDateString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric'})+'. Only the job questions are left.'+(shelfPhoto(item)?' The shelf photo goes with it.':'')));group.append(done);}}
    for(const step of fields){let caption=step.label.replaceAll('{UNIT}',item.unit_tag).replaceAll('2026 Unit Tracker','2027 Unit Tracker');if(draft.purpose==='truck_replenishment'&&item.workflow_type==='Ranger'&&step.field==='functions_ok')caption='Do the camera, MPPT, router and all required functions work correctly?';if(draft.purpose==='installation'&&item.workflow_type==='Ranger'&&step.field==='delivery_batteries_charged_ok')caption='Is the required LiFePO4 battery charged and ready with this Ranger?';caption=checkWords(item.unit_tag,caption);if(draft.kind==='return'){const n=element('select');n.required=true;n.append(new Option('Choose Pass or Problem',''),new Option('Pass','true'),new Option('Problem','false'));n.value=item.checks[step.field]===undefined?'':String(item.checks[step.field]);n.onchange=()=>{item.checks[step.field]=n.value===''?undefined:n.value==='true';changed();};const checkLabel=label(caption,n);checkLabel.dataset.check=step.field;group.append(checkLabel,twoWay(n,'Pass','Problem'));if(step.hint){const hint=element('small',step.hint,'tc-check-hint');hint.dataset.checkHint=step.field;group.append(hint);}}else{const n=element('input');n.type='checkbox';n.required=true;n.checked=item.checks[step.field]===true;n.onchange=()=>{item.checks[step.field]=n.checked;changed();};const checkLabel=label(caption,n);checkLabel.dataset.check=step.field;group.append(checkLabel);}}
    if(!shelfPhoto(item))photoField(group,item,index);
   }
   if(draft.kind==='checkout'){const remove=button('Remove unit',()=>removeCheckoutUnit(item,transfer),true);remove.dataset.removeUnit='';group.append(remove);}form.append(group);
  });
  const notes=input('textarea',draft.notes,value=>{draft.notes=value;changed();});notes.maxLength=2000;notes.setAttribute('aria-label',draft.kind==='cancel'?'Why are you cancelling?':'Transfer notes');if(draft.kind==='cancel')notes.required=true;const notesLabel=label(draft.kind==='cancel'?'Why are you cancelling? (required)':'Notes / problems / missing parts',notes);if(draft.kind==='receipt'&&draft.purpose==='truck_replenishment'){const optional=element('details');optional.append(element('summary','Add a note (optional)'),notesLabel);form.append(optional);}else form.append(notesLabel);
  if(draft.kind==='checkout'||draft.kind==='receipt'){
   const box=element('div','','tc-note-ready');box.dataset.noteReady='';
   const sync=()=>{const problem=draft.kind==='receipt'&&draft.items.some(i=>i.missing||i.receiptMode==='difference'||Object.values(i.checks||{}).includes(false));box.hidden=!noteSaysNeeded(draft.notes)||problem;};
   const ok=element('input');ok.type='checkbox';ok.checked=draft.noteReady===true;ok.onchange=()=>{draft.noteReady=ok.checked;changed();};
   box.append(element('p',draft.kind==='checkout'?'Your note says something is still needed. Fix it before handing over, or confirm:':'Your note says something is wrong or missing. Mark that check as Problem, or confirm:','tc-purpose-note'),label('This note is only information — the equipment is ready',ok));
   notes.addEventListener('input',sync);form.addEventListener('change',sync);sync();form.append(box);
  }
  if(draft.kind==='receipt'){const review=element('section','','tc-receipt-comparison');review.dataset.receiptComparison='';review.setAttribute('aria-label','Receipt comparison');form.append(review);}
  const name=context.getProfile()?.full_name||context.getProfile()?.username||'';
  form.append(createDailySignoff({state:draft.signature,actorName:name,statementText:TRANSFER_STATEMENT,isBusy:()=>busy,onChange:()=>persist().catch(e=>message(e.message,true))}));
  const submit=element('button',draft.kind==='checkout'?'Sign & send handoff':draft.kind==='cancel'?'Sign & cancel handoff':draft.kind==='return'?'Sign & record return':draft.purpose==='truck_replenishment'?'Sign & confirm received':'Sign & verify received equipment');submit.type='submit';form.append(submit);root.append(form,element('p','A saved transfer does not update permanent truck stock, physical Field/Shop placement, or camera health.','tc-draft-note'));
  updateReceiptReview();
  if(phone.matches&&draft.guided){
   phoneGuide=createPhoneGuide({form,draft,transfer,needsPhoto,actorName:name,simRule,parts,installationBatteryPlan,hasSignatureInk,
    technicianName:data.technicians?.find(t=>t.id===draft.serviceActor)?.name||transfer?.service_name,
    purposeLabel:CHECKOUT_INTENT[checkoutIntent()]||transferPurposeLabel(draft.purpose),
    locked:()=>busy||pending>0||Boolean(draft.request),persist:()=>persist().catch(e=>message(e.message,true)),
    showError:showSubmitError, restart:index=>restartPhoneDraft(index,transfer),removeUnit:item=>removeCheckoutUnit(item,transfer)});
  }else if(draft.guided)guide(form,transfer);
 }
 async function complete(transfer){
  if(busy)return;const issue=validateBeforeSubmit();if(issue){showSubmitError(issue.detail,issue.control);return;}busy=true;const controls=[...root.querySelectorAll('button,input,select,textarea')].map(n=>[n,n.disabled]);for(const [n] of controls)n.disabled=true;
  try{
   guard();if(pending)throw new Error('Wait for the photo to finish saving.');if(!navigator.onLine)throw new Error('Offline. Your draft stays on this device; reconnect and retry.');
   let photos;
   if(!draft.request){
    const items=normalizeManifest(draft.items.filter(i=>!i.missing).map(item=>({...itemInput(item,draft.purpose),...(simPolicy&&draft.kind==='checkout'?{sims:simRule(item).sims}:{})})),{allowEmpty:['receipt','cancel'].includes(draft.kind),purpose:draft.purpose,requirePlan:draft.kind==='checkout'});
    if(draft.kind==='checkout')for(const item of items){const proof=draft.items.find(i=>i.equipment_key===item.equipment_key)?.placement_evidence;if(proof)item.placement_evidence=proof;}
    if(!draft.signature.confirmed)throw new Error('Sign and confirm the accuracy statement.');
    const name=context.getProfile()?.full_name||context.getProfile()?.username||'';const sig={method:draft.signature.method,name:draft.signature.method==='typed'?draft.signature.typedName:name,confirmed:true};
    if(sig.name.trim().replace(/\s+/g,' ').toLowerCase()!==name.trim().replace(/\s+/g,' ').toLowerCase())throw new Error('Use the name on your signed-in account.');
    photos=draft.photos.filter(p=>draft.items.some(i=>!i.missing&&i.equipment_key===p.equipment_key&&needsPhoto(i)));
    if(draft.items.some(i=>!i.missing&&needsPhoto(i)&&!photos.some(p=>p.equipment_key===i.equipment_key)))throw new Error('Photograph each received or transferred unit.');
    if(sig.method==='drawn'){const blob=draft.signature.blob||await signatureJpeg(draft.signature);photos=photos.concat({kind:'signature',equipment_key:'',blob});}
    const paths=await client.paths(draft.id,photos);guard();if(sig.method==='drawn')sig.path=paths.find(p=>p.kind==='signature').path;
    draft.request={p_request_id:draft.id,p_transfer_id:draft.transferId||draft.id,p_kind:draft.kind,p_expected_revision:draft.revision,p_service_actor:draft.serviceActor,p_items:items,p_checks:{...Object.fromEntries(draft.items.map(i=>[i.equipment_key,{...i.checks,...shelfChecks(i),...(simPolicy&&draft.kind==='checkout'&&checkoutIntent()==='swap'?{sim_included:i.simIncluded}:{})}])),...(simPolicy&&draft.kind==='checkout'?{_checkout_intent:checkoutIntent()}:{}),...((draft.kind==='checkout'||draft.kind==='receipt')&&draft.noteReady===true&&noteSaysNeeded(draft.notes)?{_note_ready:true}:{})},p_signature:sig,p_photos:paths,p_notes:draft.notes,...(hasTransferPurpose(draft.purpose)?{p_purpose:draft.purpose}:{})};draft.submissionPhotos=photos;await persist();
   }else photos=draft.submissionPhotos;
   const result=await client.submit(draft.request,photos,(n,total)=>message(`Saving evidence ${n} of ${total}…`));guard();
   await deviceDraft(storageKey,null,true).catch(()=>{});guard();
   await load(result.state==='cancelled'?'Handoff cancelled. The unit is back on the Shop list and can be handed over again.':result.replayed&&transfer?.purpose_revision&&result.purpose_revision!==transfer.purpose_revision?'Earlier receipt verified and saved. Review the current handoff purpose; any new confirmation is shown below.':result.state==='discrepancy'?'Receipt saved. IT / Owner must review the differences. You do not need to submit it again.':transferTitle(result.state)+'. Saved in COS; check the saved report below for delivery status.'+(role==='service'&&result.state==='accepted'&&draft?.purpose==='installation'?' Next: at the site, tap "Set up … at the site" below.':''));
  }catch(e){if(current()){if(e.unavailable&&onUnavailable){onUnavailable(e.reason||'unavailable');return;}if(e.receiptRecorded){await load(e.message);return;}if(e.rejected&&draft){draft.request=null;draft.submissionPhotos=null;await persist().catch(()=>{});if(draft.kind==='receipt'){await load(e.message);return;}render(transfer);}else if(draft?.request)render(transfer);showSubmitError(e.message);}}
  finally{busy=false;for(const [n,disabled] of controls)if(n.isConnected)n.disabled=disabled;}
 }
 // ---- Step by step: the same form, one part per screen, with Back and Next. Same fields, same checks, same signing.
 let guideState=null;
 const stepName=(key,form)=>{
  if(key==='who')return hasTransferPurpose(draft.purpose)?'Who gets it?':'What is it for, and who gets it?';
  if(key==='units')return 'Which unit?';
  if(key==='notes')return 'Anything to note?';
  if(key==='sign')return draft.kind==='checkout'?'Sign and send':draft.kind==='return'?'Sign the check-in':'Sign for it';
  const [u,part]=key.split('-'),legend=form.querySelector('fieldset[data-gf="'+u+'"] > legend')?.textContent||'Unit';
  return legend+' — '+({details:'the unit',checks:'checks',photo:'photo'}[part]||part);
 };
 function guide(form,transfer){
  form.classList.add('tc-guided');
  const tag=(n,key)=>{n.dataset.g=key;};
  let fieldIndex=0;
  for(const c of [...form.children]){
   if(c.tagName==='FIELDSET'){
    const u='u'+fieldIndex++;c.dataset.gf=u;let phase='details';
    for(const k of [...c.children]){
     if(k.tagName==='LEGEND')continue;
     if(k.querySelector?.('input[data-transfer-photo]')||k.classList.contains('tc-photo-take')||(k.classList.contains('tc-evidence')&&!k.classList.contains('tc-original-evidence')&&k.previousElementSibling?.dataset.g===u+'-photo')){tag(k,u+'-photo');continue;}
     if(k.classList.contains('tc-service-checks')){tag(k,u+'-checks');continue;}
     if(draft.kind==='checkout'&&k.tagName==='SMALL'&&/checks\./.test(k.textContent))phase='checks';
     if(draft.kind==='return'&&k.dataset?.check)phase='checks';
     if(k.tagName==='BUTTON'&&k.textContent==='Remove unit'){tag(k,u+'-details');continue;}
     tag(k,u+'-'+phase);
    }
    continue;
   }
   if(c.matches('.cos-daily-signoff,button[type=submit]')){tag(c,'sign');continue;}
   if(c.matches('.tc-note-ready,.tc-receipt-comparison,details')||c.querySelector?.('textarea[aria-label="Transfer notes"]')){tag(c,'notes');continue;}
   if(draft.kind==='checkout')tag(c,c.querySelector?.('select[aria-label="What is this equipment for?"],select[aria-label="Receiving Service technician"]')||c.classList.contains('tc-purpose-note')?'who':'units');
  }
  const keys=[];for(const n of form.querySelectorAll('[data-g]'))if(!keys.includes(n.dataset.g))keys.push(n.dataset.g);
  const order=k=>k==='who'?0:k==='units'?1:k==='notes'?8e3:k==='sign'?9e3:10+Number(k.slice(1,k.indexOf('-')))*10+({details:0,checks:1,photo:2}[k.split('-')[1]]??3);
  keys.sort((a,b)=>order(a)-order(b));
  const nav=element('div','','tc-guide');nav.setAttribute('aria-label','Step by step');
  const count=element('small','','tc-guide-count'),name=element('h2','','tc-guide-name'),bar=element('div','','tc-guide-bar'),fill=element('div');bar.append(fill);
  const added=element('ul','','tc-guide-added');
  nav.append(count,bar,name,added);
  if(draft.kind==='checkout'&&draft.items.length){
   const edit=element('details','','tc-edit-handoff-units');
   edit.append(element('summary','Edit units ('+draft.items.length+')'),element('p','Only this unfinished handoff changes.'));
   const add=button('Add another unit',()=>{if(busy||draft.request)return;draft.gstep='units';edit.open=false;persist().catch(()=>{});applyStep();form.querySelector('input[aria-label="Search equipment"]')?.focus();},true);
   edit.append(add);
   for(const item of draft.items)edit.append(button('Remove '+item.family+' '+item.unit_tag,()=>removeCheckoutUnit(item,transfer),true));
   nav.append(edit);
  }
  form.prepend(nav);
  const moves=element('div','','tc-guide-moves');
  const back=button('‹ Back',()=>go(-1),true),next=button('Next ›',()=>go(1));next.classList.add('tc-guide-next');
  moves.append(back,next);
  const all=button('Show everything on one page',()=>{draft.guided=false;persist().catch(()=>{});render(transfer);},true);all.classList.add('tc-guide-all');
  form.append(moves,all);
  form.addEventListener('change',e=>{if(e.target?.checkValidity?.()!==false)root.querySelector('[data-transfer-submit-error]')?.remove();});
  guideState={form,keys,count,name,fill,added,back,next};
  if(!keys.includes(draft.gstep))draft.gstep=keys[0];
  applyStep();
 }
 function applyStep(){
  const g=guideState;if(!g||!g.form.isConnected)return;
  const at=Math.max(0,g.keys.indexOf(draft.gstep)),key=g.keys[at],u=key.startsWith('u')?key.slice(0,key.indexOf('-')):'';
  for(const n of g.form.querySelectorAll('[data-g]'))n.classList.toggle('g-on',n.dataset.g===key);
  for(const n of g.form.querySelectorAll('fieldset[data-gf]'))n.classList.toggle('g-on',n.dataset.gf===u);
  g.count.textContent='Step '+(at+1)+' of '+g.keys.length;g.name.textContent=stepName(key,g.form);g.fill.style.width=Math.round((at+1)/g.keys.length*100)+'%';
  g.added.replaceChildren();if(key==='units'){for(const i of draft.items)g.added.append(element('li','✓ '+i.family+' '+i.unit_tag+' added'));if(draft.items.length)g.added.append(element('li','Another unit? Pick it too. Done? Tap Next.','tc-guide-hint'));}
  g.back.hidden=at===0;g.next.hidden=at===g.keys.length-1;
  root.querySelector('[data-transfer-submit-error]')?.remove();
 }
 function stepProblem(key){
  const g=guideState;
  for(const n of g.form.querySelectorAll('[data-g="'+key+'"]')){
   const bad=[...n.querySelectorAll('input,select,textarea')].concat(n.matches('input,select,textarea')?[n]:[]).find(c=>c.willValidate&&!c.checkValidity());
   if(bad?.dataset.transferField==='receivedAsListed')return {detail:'Same as what IT sent? Tick the box. Not the same? Tap "Something is different or missing".',control:bad};
   if(bad){const shown=bad.closest('label')?.firstChild?.textContent?.trim();const caption=(shown&&shown.length<=60?shown:'')||bad.getAttribute('aria-label')||shown||'this';return {detail:bad.type==='checkbox'?'Tick or answer every line on this screen before you go on. If something is not right, say so in the notes instead of ticking it.':'Answer "'+caption.replace(/\s\d+$/,'')+'" before you go on.',control:bad};}
  }
  if(key==='units'&&draft.kind==='checkout'&&!draft.items.length)return {detail:'Type the unit number, then pick the unit.',control:g.form.querySelector('input[aria-label="Search equipment"]')};
  if(key.endsWith('-photo')){const index=Number(key.slice(1,key.indexOf('-'))),item=draft.items[index];if(item&&!item.missing&&needsPhoto(item)&&!draft.photos.some(p=>p.equipment_key===item.equipment_key))return {detail:'Take the photo of '+item.family+' '+item.unit_tag+' before you go on.',control:g.form.querySelector('[data-transfer-photo="'+index+'"]')};}
  if(key.endsWith('-details')&&draft.kind!=='return'){const index=Number(key.slice(1,key.indexOf('-'))),item=draft.items[index];if(item&&simPolicy&&draft.kind==='checkout'){const issue=fieldSimIssue(item,index);if(issue)return issue;}if(item)try{parts(item.partsText);}catch(e){return {detail:e.message,control:fieldFor(index,'partsText')};}}
  return null;
 }
 function go(step){
  const g=guideState;if(!g||busy)return;const at=g.keys.indexOf(draft.gstep);
  if(step>0){const issue=stepProblem(draft.gstep);if(issue){showSubmitError(issue.detail,issue.control);return;}}
  draft.gstep=g.keys[Math.min(g.keys.length-1,Math.max(0,at+step))];persist().catch(()=>{});applyStep();
  g.form.scrollIntoView({block:'start'});
 }
 // The start screen asks for a job by name; it opens here, step by step.
 let pendingJob=null;
 function runJob(job){
  if(!current())return;if(!data){pendingJob=job;return;}pendingJob=null;
  if(role==='it'&&job.kind==='checkout')return void start('checkout',null,{guided:true,purpose:job.purpose,unit:job.unit,intent:job.intent});
  if(role==='it'&&job.kind==='return')return chooseReturns(true);
  if(role==='service'&&job.kind==='receipt'){
   const waiting=data.transfers.filter(canRecordReceipt);
   if(waiting.length===1)return void start('receipt',waiting[0],{guided:true});
   reset();heading(waiting.length?'Which one are you signing for?':'Nothing from IT is waiting for you',waiting.length?'Pick the equipment IT handed you.':'When IT hands you equipment, it shows here.');
   if(!waiting.length && phone.matches){
    const refresh=button('Check for new handoffs',async()=>{
     refresh.disabled=true;
     refresh.textContent='Checking for handoffs…';
     try {
      const result=await client.read();
      if(!current() || !refresh.getClientRects().length)return;
      if(result.role!==role)throw new Error('Your account changed. Reopen Tech Check.');
      data=result;
      announce();
      runJob({kind:'receipt'});
     } catch(error) {
      if(current() && refresh.getClientRects().length)message('Could not check for new handoffs. '+error.message,true);
     } finally {
      refresh.disabled=false;
      refresh.textContent='Check for new handoffs';
     }
    });
    root.append(refresh);
   }
   root.append(button('Back',()=>home(),true));
   for(const t of waiting)root.append(button(t.it_name+' → you · '+t.manifest.map(i=>i.family+' '+i.unit_tag).join(', ')+' · '+transferPurposeLabel(t.purpose),()=>start('receipt',t,{guided:true})));
   root.scrollIntoView({block:'start'});
  }
 }
 function syncGuideLayout(){
  // A narrow window must use the phone flow. Remember the original desktop
  // presentation and step so rotation, resizing and print previews are reversible.
  if(phone.matches){
   if(!draft.desktopGuide){
    draft.desktopGuide={guided:draft.guided===true,step:draft.gstep||null};
    draft.gstep=draft.phoneStep||draft.gstep;
   }
   draft.guided=true;
  }else if(draft.desktopGuide){
   draft.phoneStep=draft.gstep;
   draft.guided=draft.desktopGuide.guided;
   draft.gstep=draft.desktopGuide.step;
   delete draft.desktopGuide;
  }
 }
 const onLayoutChange=()=>{
  if(!draft||draft.request||busy||pending||!root.querySelector('form'))return;
  syncGuideLayout();
  render(data.transfers.find(t=>t.id===draft.transferId));
 };
 phone.addEventListener('change',onLayoutChange);
 const onJob=e=>runJob(e.detail||{});
 const onAsk=()=>{if(current()&&data)announce();};
 window.addEventListener('techcheck:start-job',onJob);window.addEventListener('techcheck:handoffs-ask',onAsk);
 void load();
 return ()=>{phone.removeEventListener('change',onLayoutChange);window.removeEventListener('techcheck:start-job',onJob);window.removeEventListener('techcheck:handoffs-ask',onAsk);disposed=true;revision++;for(const u of urls)URL.revokeObjectURL(u);urls.clear();root.replaceChildren();};
}
