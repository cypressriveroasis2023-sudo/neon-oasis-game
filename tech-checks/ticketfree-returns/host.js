import {ticketfreeClient} from './client.js?v=simple-20261020';
import {batchDraft,prepareBatch,reasonLabel,savedReturnReason} from './batch-model.js?v=simple-20261020';
import {servicePicker} from './service-picker.js?v=one-tap-20261224';
import {phoneReturnView,intakeSteps} from './phone-steps.js';
import {INTAKE_CHECKS,INTAKE_QUESTIONS,INTAKE_HINTS,stateLabel,freshDraft,assertIntake} from './model.js?v=one-tap-20261224';
import {deviceDraft,transferJpeg} from '../transfers/client.js';
const node=(tag,text='',cls='')=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(text,run,cls='')=>{const b=node('button',text,cls);b.type='button';b.addEventListener('click',run);return b;};
const stamp=value=>value?new Date(value).toLocaleString():'';
function labeled(text,control){const l=node('label',text);l.append(control);return l;}
function choose(options,value='',label='') {
 const s=node('select');if(label)s.setAttribute('aria-label',label);
 for(const [v,t] of options){const o=node('option',t);o.value=v;s.append(o);}s.value=value;return s;
}
export function openTicketfreeReturns(context,{onSaved=()=>{},startWithUnusedReturn=false}={}) {
 const client=ticketfreeClient(context),dialog=node('dialog','','cos-ticketfree-dialog'),title=node('div','CAMERAS ONSITE','cos-simple-brand'),status=node('p','','cos-ticketfree-status'),body=node('div'),toolbar=node('div','','cos-ticketfree-toolbar');
 let alive=true,generation=0,data=null,draft=null,draftKey='',busy=false,saveChain=Promise.resolve();
 const valid=()=>alive&&client.current()&&dialog.isConnected;
 const tell=(text,error=false)=>{if(!valid())return;status.textContent=text;status.setAttribute('role',error?'alert':'status');if(error)dialog.scrollTop=0;};
 const keep=()=>{const snapshot=structuredClone(draft),key=draftKey;saveChain=saveChain.catch(()=>{}).then(()=>deviceDraft(key,snapshot));return saveChain;};
 function resetButton(item=null,name='') {
  const control=button('Start over',()=>void startOver(item,name),'cos-ticketfree-start-over');
  if(item)control.setAttribute('aria-label','Start over for '+name);
  return control;
 }
 async function startOver(item=null,name='') {
  if(busy||refresh.disabled||!draft||draft.request||!valid())return;
  const previous=draft,key=draftKey;
  const receiving=previous.kind==='receive';
  const individual=!receiving&&previous.items.length>1;
  if(individual&&(!item||!previous.items.some(entry=>entry.id===item.id)))return;
  const record=receiving?data.returns.find(r=>r.id===previous.returnId):null;
  const selection=receiving?null:previous.items[0]||data.truck.find(t=>t.equipment_key===previous.pendingUsedKey);
  const unit=record?unitName(record.returned_key,record.family,record.unit_tag):selection&&(selection.name||selection.family+' '+selection.unit_tag);
  const label=(receiving?'this IT check-in':'this Service return')+(unit?' for '+unit:'');
  const message=individual
   ? 'Start over for '+name+'? This removes its equipment selections. Other units and shared notes and photos will stay.'
   : 'Start over? This clears the unfinished selections, answers, notes, and photos in '+label+'. Submitted work will not change.';
  if(!window.confirm(message))return;
  busy=true;
  const controls=[...dialog.querySelectorAll('button,input,select,textarea')].map(n=>[n,n.disabled]);
  for(const [n] of controls)n.disabled=true;
  try {
   await saveChain.catch(()=>{});
   if(!valid()||draft!==previous||draftKey!==key)return;
   const next=individual
    ? {...previous,items:previous.items.filter(entry=>entry.id!==item.id),simpleStep:'form',phoneStep:'review',choiceTarget:null,choiceId:null,pendingUsedKey:'',query:'',page:0}
    : receiving?freshDraft('receive',previous.returnId):batchDraft(freshDraft('submit'),data.equipment);
   if(receiving){
    next.returnRevision=previous.returnRevision;
    next.needsReview=previous.needsReview;
    if(next.needsReview)next.disposition='review';
   }
   if(individual)await deviceDraft(key,next);
   else await deviceDraft(key,null,true);
   if(!valid()||draft!==previous||draftKey!==key)return;
   draft=next;render();dialog.scrollTop=0;tell(individual?'Cleared '+name+'. Other units and shared notes and photos were kept.':'Started over. Submitted work was not changed.');
   body.querySelector('h2,h3')?.setAttribute('tabindex','-1');
   body.querySelector('h2,h3')?.focus({preventScroll:true});
  }catch(e){tell('Could not clear the draft. Your work was kept. Try again.',true);}
  finally{busy=false;for(const [n,wasDisabled] of controls)if(n.isConnected)n.disabled=wasDisabled;}
 }
 const dismiss=()=>{alive=false;generation++;dialog.close();dialog.remove();};
 async function close(){
  if(busy)return;
  if(!draft){dismiss();return;}
  busy=true;dialog.inert=true;
  try{await keep();if(valid())dismiss();}
  catch(e){tell('Could not save this draft on the device. Keep this check open and retry.',true);}
  finally{busy=false;dialog.inert=false;}
 }
 const refresh=button('Refresh',()=>void load());
 refresh.textContent='↻';refresh.setAttribute('aria-label','Refresh');const closeButton=button('✕',close);closeButton.setAttribute('aria-label','Close');toolbar.append(title,refresh,closeButton);dialog.append(toolbar,status,body);document.body.append(dialog);
 dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.showModal();
 async function load(message='') {
  const rev=++generation;tell('Loading saved truck and return records…');refresh.disabled=true;
  try{const next=await client.read();if(!valid()||rev!==generation)return;data=next;
   if(client.role==='service'&&!draft){
    draftKey='ticketfree:submit:'+client.actor;
    const saved=await deviceDraft(draftKey);
    if(!valid()||rev!==generation)return;
    draft=batchDraft(saved||freshDraft('submit'),data.equipment);
    if(startWithUnusedReturn&&(!saved||!saved.simpleStep||saved.simpleStep==='home')&&!draft.request&&!draft.items.length&&!draft.notes&&!draft.photos.length&&!draft.pendingUsedKey){
     draft.simpleMode='truck_return';draft.simpleStep=phoneReturnView()?'choose':'form';draft.choiceTarget='returned';
    }
    startWithUnusedReturn=false;
   }
   render();dialog.scrollTop=0;tell(message||'');
  }catch(e){tell(e.message,true);}finally{if(valid())refresh.disabled=false;}
 }
 function section(label,parent=body){const s=node('section','','cos-ticketfree-section');if(label)s.append(node('h3',label));parent.append(s);return s;}
 function render() {
  if(!valid()||!data)return;body.replaceChildren();
  const inProgress=draft&&(draft.kind==='receive'||draft.items?.length||draft.simpleStep&&draft.simpleStep!=='home');
  const closeLabel=phoneReturnView()&&inProgress?'Save & close':'Close';
  closeButton.setAttribute('aria-label',closeLabel);if(closeButton.textContent!== (closeLabel==='Close'?'✕':closeLabel))closeButton.textContent=closeLabel==='Close'?'✕':closeLabel;
  if(draft?.kind==='receive'){renderIntake();return;}
  if(client.role==='service'){renderService();if((draft.simpleStep||(!draft.items.length?'home':'form'))==='home'){const history=node('details','','cos-simple-details');history.append(node('summary','My returns ('+data.pending_count+')'));body.append(history);renderReturns(history);}return;}
  body.append(node('h2','Equipment coming back'));renderReturns();
 }
 function renderService() {
  const root=section('');
  servicePicker(root,{data,draft,save:keep,redraw:render,appendEvidence:appendNotes,appendPhotos,submit:()=>void submit(),tell,resetUnit:resetButton});
   const hasProgress=(draft.simpleStep&&draft.simpleStep!=='home')||draft.items.length||draft.notes||draft.photos.length;
   if(!draft.request&&draft.items.length<=1&&hasProgress)root.append(resetButton());
 }
 function appendNotesPhotos(fields) {appendNotes(fields);appendPhotos(fields);}
 function appendNotes(fields) {
  const notes=node('textarea');notes.rows=3;notes.maxLength=2000;notes.value=draft.notes;notes.placeholder=draft.kind==='receive'?'Intake notes; required when repair is needed':'Location or condition notes (optional)';notes.oninput=()=>{draft.notes=notes.value;void keep().catch(e=>tell(e.message,true));};fields.append(labeled('Notes',notes));
 }
 function appendPhotos(fields) {
  const photos=node('input');photos.type='file';photos.accept='image/*';photos.multiple=true;photos.setAttribute('capture','environment');photos.setAttribute('aria-label','Add equipment photos');
  photos.onchange=async()=>{if(busy)return;busy=true;dialog.inert=true;const rev=generation;try{for(const file of photos.files){if(draft.photos.length>=8)throw new Error('Use no more than eight photos.');const jpeg=await transferJpeg(file);if(!valid()||rev!==generation)return;draft.photos.push(jpeg);}await keep();if(valid()){render();tell('Photos kept in this device draft until submission.');}}catch(e){tell(e.message,true);}finally{busy=false;dialog.inert=false;}};
  // One big camera button, as on the handoff desk; the browser's own file box stays underneath and is what takes the photo.
  photos.classList.add('cos-return-file');
  const take=button(draft.photos.length?'Take another photo':'Take the photo',()=>{if(!busy&&!photos.disabled)photos.click();},'cos-return-take'+(draft.photos.length?' cos-return-took':''));take.dataset.tcPhoto='';
  fields.append(labeled(draft.kind==='receive'?'Photos (required — at least one of the unit as it arrived)':'Photos (required — at least one of what you are bringing back)',photos),take,node('small',draft.photos.length+' photo(s) in this draft'));
  if(draft.photos.length)fields.append(button('Clear draft photos',()=>{draft.photos=[];void keep();render();}));
 }
 function findHandoff() {if(refresh.disabled||busy||draft||!valid())return;dismiss();window.dispatchEvent(new CustomEvent('techcheck:start-job',{detail:{kind:'return'}}));}
 function renderReturns(parent=body) {
  const pending=data.returns.filter(r=>r.state==='waiting_it'),review=data.returns.filter(r=>r.state==='identity_review'),recent=data.returns.filter(r=>!['waiting_it','identity_review'].includes(r.state));
  const s=section(client.role==='service'?'Waiting for IT ('+data.pending_count+')':'',parent);
  if(!pending.length){
   s.append(node('p','No equipment is waiting for IT check-in.'));
   if(client.role==='it'||client.role==='owner'){
    s.append(node('p','If Service just brought a unit back from a site or truck, ask them to save the return in Tech Check. Then refresh this list. If IT previously handed this unit over, look up the original handoff instead.'),
     button('Refresh Service returns',()=>{if(!refresh.disabled&&valid())void load();}),
     button('Find an earlier IT handoff',()=>findHandoff()));
   }
  }
  for(const r of pending)s.append(returnCard(r));
  // The unit in IT's hands is not one of these: go to the handoff it left on, from here.
  if(pending.length&&(client.role==='it'||client.role==='owner'))s.append(button('Not on this list? Find the handoff',()=>findHandoff(),'cos-return-other'));
  if(review.length){const held=section('Received — Unit ID review ('+review.length+')',parent);for(const r of review)held.append(returnCard(r));}
  if(recent.length){const details=node('details','','cos-simple-details');details.append(node('summary','Recent check-ins'));parent.append(details);for(const r of recent.slice(0,30))details.append(returnCard(r));}
 }
 // The card names a unit the way the picker did (mHelp's own name), so two units that share a family and number do not read the same.
 const unitName=(key,family,tag)=>(key&&data?.equipment?.find(e=>e.equipment_key===key)?.name)||family+' '+tag;
 function returnCard(r,allowAction=true) {
  const card=node('article','','cos-ticketfree-return cos-simple-it-card');card.dataset.returnId=r.id;
  card.append(node('small',reasonLabel(savedReturnReason(r)),'cos-simple-badge'),node('h3',unitName(r.returned_key,r.family,r.unit_tag)),node('p','From '+r.service_tech_name));
  if(r.used_key)card.append(node('p','Installed: '+unitName(r.used_key,r.used_family,r.used_tag),'cos-simple-installed'));
  if(allowAction&&client.role!=='service'&&r.state==='waiting_it')card.append(button('Receive & inspect',()=>void beginIntake(r),'cos-ticketfree-primary cos-simple-receive'));
  else card.append(node('span',stateLabel(r.state)));
  if(r.identity_state==='needs_review')card.append(node('p','IT must verify this unit ID before it becomes available.'));
  const details=node('details','','cos-simple-details');details.append(node('summary','Details'),node('small','Sent '+stamp(r.submitted_at)));
  if(r.notes)details.append(node('p',r.notes));
  if(r.received_at)details.append(node('small','Received by '+r.it_tech_name+' · '+stamp(r.received_at)));
  if(r.intake_notes)details.append(node('p',r.intake_notes));
  if(r.photos?.length)details.append(button('View return photos',()=>void showPhotos(r.photos,details)));
  card.append(details);return card;
 }
 async function showPhotos(paths,card) {
  try{for(const path of paths){const url=await client.photoUrl(path);if(!valid()||!card.isConnected)return;const image=node('img');image.alt='Saved equipment return evidence';image.src=url;image.loading='lazy';card.append(image);}}catch(e){tell(e.message,true);}
 }
 async function beginIntake(r) {
  if(busy)return;const rev=++generation;
  try{draftKey='ticketfree:receive:'+client.actor+':'+r.id;const saved=await deviceDraft(draftKey);if(!valid()||rev!==generation)return;draft=saved||freshDraft('receive',r.id);draft.returnRevision=r.revision;draft.needsReview=r.identity_state==='needs_review';if(draft.needsReview)draft.disposition='review';render();dialog.scrollTop=0;tell('Confirm physical receipt, then record condition.');}catch(e){tell(e.message,true);}
 }
 function renderIntake() {
  const r=data.returns.find(x=>x.id===draft.returnId);if(!r){tell('This return is no longer in the queue. Refresh before continuing.',true);return;}
  const name=unitName(r.returned_key,r.family,r.unit_tag);
  if(phoneReturnView()){
   const queue=async()=>{if(busy)return;const current=draft;try{await keep();if(valid()&&draft===current){draft=null;draftKey='';render();}}catch(e){tell(e.message,true);}};
   intakeSteps(section(''),{draft,name,save:keep,render,appendNotes,appendPhotos,reset:resetButton,queue,submit:()=>void submit(),tell});
   return;
  }
  const s=section('Check in '+name);s.append(returnCard(r,false));
  const form=node('form'),fields=node('fieldset');fields.disabled=Boolean(draft.request);
  if(draft.request)s.append(node('p','Retry this saved receipt to verify it before starting another check-in.','cos-ticketfree-warning'));
  for(const [key,label] of INTAKE_CHECKS){const question=INTAKE_QUESTIONS[key]||label;const select=choose([['','Choose Pass or Problem'],['true','Pass'],['false','Problem']],typeof draft.checks[key]==='boolean'?String(draft.checks[key]):'',question);
   select.onchange=()=>{if(select.value==='')delete draft.checks[key];else draft.checks[key]=select.value==='true';void keep();};fields.append(labeled(question,select));if(INTAKE_HINTS[key])fields.append(node('small',INTAKE_HINTS[key],'cos-return-hint'));}
  const received=node('input');received.type='checkbox';received.checked=draft.received;received.onchange=()=>{draft.received=received.checked;void keep();};fields.append(labeled('I have physically received and verified this unit.',received));
  const disposition=choose(draft.needsReview?[['review','Received — Unit ID review required']]:[['','Choose inventory destination'],['ready','Ready Shop inventory'],['repair','Needs repair — not available stock']],draft.disposition,'Inventory destination');disposition.onchange=()=>{draft.disposition=disposition.value;void keep();};fields.append(labeled('Inventory destination',disposition));appendNotesPhotos(fields);
  if(!draft.request)form.append(resetButton());
   form.append(fields,button(draft.request?'Retry and verify check-in':'Complete IT check-in',()=>void submit(),'cos-ticketfree-primary'));
  form.onsubmit=e=>{e.preventDefault();void submit();};s.append(form,button('Back to return queue',()=>{void keep();draft=null;draftKey='';render();}));
 }
 async function submit() {
  if(busy||!draft||!valid())return;busy=true;const originalDraft=draft,rev=generation;
  const controls=[...dialog.querySelectorAll('button,input,select,textarea')].map(n=>[n,n.disabled]);for(const [n]of controls)n.disabled=true;
  try{
   client.assert();
   if(!draft.request){
    if(!draft.photos.length)throw new Error(draft.kind==='receive'?'Take at least one photo of the unit as it arrived before checking it in.':'Take at least one photo of the equipment you are bringing back before saving.');
    if(draft.kind==='submit')draft.request=await prepareBatch(draft,client);
    else {
     assertIntake(draft);
     const paths=await client.paths(draft.id,draft.photos);
     draft.request={p_request_id:draft.id,p_return_id:draft.returnId,p_revision:draft.returnRevision,p_received:draft.received,p_disposition:draft.disposition,p_checks:draft.checks,p_notes:draft.notes,p_photos:paths};
    }
    if(!valid()||rev!==generation)return;
    await keep();
   }
   tell('Saving this equipment movement…');
   const result=draft.kind==='submit'?await client.submitBatch(draft.request,draft.photos):await client.submit(draft.kind,draft.request,draft.photos);
   if(!valid()||rev!==generation)return;
   const swaps=draft.kind==='submit'?draft.request.p_items.filter(i=>i.used_key).length:0;
   const message=draft.kind==='submit'?result.results.length+' unit(s) sent to IT.'+(swaps?' '+swaps+' installed replacement(s) removed from available truck inventory.':' Waiting for physical check-in.'):stateLabel(result.state)+'. Saved in COS.';
   await saveChain;
   await deviceDraft(draftKey,null,true);client.assert();draft=null;draftKey='';onSaved(result);await load(message);
  }catch(e){if(valid()&&draft===originalDraft){if(e.rejected){draft.request=null;await keep().catch(()=>{});}render();tell(e.message+(draft.request?' The same request is retained for a safe retry.':''),true);}}
  finally{busy=false;for(const [n,disabled]of controls)if(n.isConnected)n.disabled=disabled;}
 }
 void load();
 return ()=>{if(draft&&!busy)void keep().catch(()=>{});dismiss();};
}
let mounted=null,owner='',closePanel=null,scheduled=false,lastCountAt=0,countBusy=false;
const scope=()=>{
 const c=window.TechCheckContext,p=c?.getProfile?.(),id=c?.getSession()?.user?.id,role=c?.getRole?.();
 if(!id||p?.user_id!==id||p.active!==true||p.archived_at||!['service','it','owner'].includes(role)||document.getElementById('appView')?.classList.contains('hidden')||document.body.classList.contains('owner-test-role-preview'))return null;
 return {c,id,role};
};
function sync() {
 const s=scope(),identity=s?s.id+':'+s.role:'';
 if(owner!==identity){closePanel?.();closePanel=null;mounted?.remove();mounted=null;owner=identity;lastCountAt=0;}
 if(!s)return;
 const target=s.role==='service'?document.querySelector('#wlSvcHome .wl-service-action-list')||document.getElementById('wlSvcTruckInventory'):document.getElementById('cosITDailyHost');
 if(!target)return;
 if(!mounted?.isConnected||mounted.parentElement!==target){mounted?.remove();mounted=button(s.role==='service'?'Equipment swaps & returns':'Returned by Service — Check In',()=>{
   closePanel?.();closePanel=openTicketfreeReturns(s.c,{onSaved:()=>{lastCountAt=0;void updateCount();window.dispatchEvent(new CustomEvent('techcheck:ticketfree-return-saved'));}});
  },'cos-ticketfree-launch');mounted.dataset.cosTicketfreeReturns='';target.prepend(mounted);}
 if(s.role!=='service')void updateCount();
}
async function updateCount() {
 const s=scope(),button=mounted,id=owner;
 if(!s||s.role==='service'||!button?.isConnected||countBusy||Date.now()-lastCountAt<60000||document.hidden)return;
 countBusy=true;lastCountAt=Date.now();
 try{const data=await ticketfreeClient(s.c).read();if(owner===id&&button.isConnected)button.textContent='Returned by Service ('+data.pending_count+') — Check In';}
 catch{if(owner===id&&button.isConnected)button.title='Return count could not refresh. Open the queue to retry.';}
 finally{countBusy=false;}
}
function schedule(){if(scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;sync();});}
if(typeof document!=='undefined'){
 const css=node('link');css.rel='stylesheet';css.href=new URL('./style.css?v=one-tap-20261224',import.meta.url).href;document.head.append(css);
 new MutationObserver(schedule).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});
 for(const event of ['techcheck:view-changed','techcheck:data-refreshed','pageshow','online'])window.addEventListener(event,schedule);
 document.addEventListener('visibilitychange',()=>{lastCountAt=0;schedule();});
 setInterval(()=>void updateCount(),60000);schedule();
}
