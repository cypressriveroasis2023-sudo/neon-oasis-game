import {itemName,itemReason,reasonLabel} from './batch-model.js?v=simple-20261020';
import {INTAKE_CHECKS,INTAKE_QUESTIONS,INTAKE_HINTS} from './model.js?v=one-tap-20261224';

export const phoneReturnView=()=>window.matchMedia('(max-width: 900px)').matches;

function text(root,tag,value) {
 const element=document.createElement(tag);
 element.textContent=value;
 root.append(element);
 return element;
}
function action(root,label,run,primary=false) {
 const button=text(root,'button',label);
 button.type='button';
 button.className=primary?'cos-ticketfree-primary':'cos-return-option';
 button.onclick=run;
 return button;
}
function showTitle(root,title,context) {
 if(context)text(root,'small',context);
 const heading=text(root,'h2',title);
 heading.tabIndex=-1;
 heading.focus({preventScroll:true});
}
function returnList(root,items,truck) {
 const list=document.createElement('ul');
 for(const item of items){
  const installed=truck.find(t=>t.equipment_key===item.usedKey);
  text(list,'li',itemName(item)+' · '+reasonLabel(itemReason(item))+(item.usedKey?' · Installed '+(installed?itemName(installed):item.usedKey):''));
 }
 root.append(list);
}
// The catalogue, exact equipment IDs, photo processing and batch submission are shared
// with desktop. This view changes only how the technician moves between questions.
export function serviceReturnSteps(root,{draft,data,mode,render,choose,goHome,appendNotes,appendPhotos,resetUnit,submit,tell}) {
 const items=draft.items;
 const names=items.map(itemName).join(', ');
 const used=data.truck.find(t=>t.equipment_key===draft.pendingUsedKey);
 const context=names|| (used?'Installed '+itemName(used):reasonLabel(mode));
 const set=step=>{tell('');draft.phoneStep=step;render();};
 const step=items.length?(draft.phoneStep||'review'):'start';
 const selectNext=()=>choose(mode==='swap'&&!draft.pendingUsedKey?'used':'returned');
 const back=fn=>{const b=action(root,'Back',fn);b.classList.add('cos-return-back');return b;};
 if(step==='start'){
  showTitle(root,mode==='swap'&&!used?'Which unit did you install?':'Which unit are you bringing back?',context);
  action(root,mode==='swap'&&!used?'Choose from my truck':'Choose equipment',selectNext,true);
  back(used?()=>{draft.pendingUsedKey='';render();}:goHome);
  return;
 }
 if(step==='photos'){
  showTitle(root,'Can you add a photo of the return?',context);
  appendPhotos(root);
  action(root,'Continue',()=>{if(!draft.photos.length)return tell('Add at least one photo of the equipment you are bringing back.',true);set('notes');},true);
  back(()=>set('review'));return;
 }
 if(step==='notes'){
  showTitle(root,'Anything IT should know?',context);appendNotes(root);
  action(root,'Continue',()=>set('send'),true);back(()=>set('photos'));return;
 }
 if(step==='send'){
  showTitle(root,'Send this return to IT?',context);returnList(root,items,data.truck);
  text(root,'p',draft.photos.length+' photo(s) attached'+(draft.notes?' · '+draft.notes:''));
  action(root,mode==='swap'?'Save swap':mode==='pickup'?'Save pickup':'Save return',submit,true);back(()=>set('notes'));return;
 }
 if(step==='edit'){
  showTitle(root,'Which unit do you want to edit?',context);
  for(const item of items)action(root,itemName(item),()=>{draft.choiceId=item.id;set('edit-one');});
  back(()=>set('review'));return;
 }
 if(step==='edit-one'){
  const item=items.find(entry=>entry.id===draft.choiceId);
  if(item){
   showTitle(root,'What needs changing?',itemName(item));
   action(root,'Change returned equipment',()=>choose('returned',item));
   if(itemReason(item)==='swap')action(root,'Change installed equipment',()=>choose('used',item));
   if(items.length>1)root.append(resetUnit(item,itemName(item)));
   back(()=>set('review'));return;
  }
 }
 showTitle(root,'Is the return list correct?',context);
 returnList(root,items,data.truck);
 action(root,'Continue',()=>{
  const incomplete=items.find(i=>itemReason(i)==='swap'&&!i.usedKey);
  if(incomplete){choose('used',incomplete);return;}
  set('photos');
 },true);
 if(mode!=='batch')action(root,mode==='swap'?'Add another swap':'Add another unit',()=>{draft.pendingUsedKey='';choose(mode==='swap'?'used':'returned');});
 action(root,'Edit a unit',()=>set('edit'));
}
// Persist the current question in the same unit-scoped device draft as the answers.
export function intakeSteps(root,{draft,name,save,render,appendNotes,appendPhotos,reset,queue,submit,tell}) {
 const keys=['received',...INTAKE_CHECKS.map(([key])=>key),'disposition','notes','photos','review'];
 const key=keys.includes(draft.phoneStep)?draft.phoneStep:'received';
 const index=keys.indexOf(key);
 const go=next=>{tell('');draft.phoneStep=next;save().catch(e=>tell(e.message,true));render();};
 const next=()=>go(keys[index+1]);
 if(draft.request){
  showTitle(root,'Verify this saved check-in?',name);
  action(root,'Retry and verify check-in',submit,true);
  action(root,'Back to return queue',queue);
  return;
 }
 if(key==='received'){
  showTitle(root,'Have you physically received this unit?',name);
  action(root,'Yes, I have the unit',()=>{draft.received=true;next();},true);
  action(root,'I don’t have it',()=>{draft.received=false;queue();});
 }else if(key==='disposition'){
  showTitle(root,'Where should this unit go?',name);
  const pick=(label,value)=>action(root,label,()=>{draft.disposition=value;next();});
  if(draft.needsReview)pick('Unit ID review','review');
  else{
   if(INTAKE_CHECKS.every(([k])=>draft.checks[k]===true))pick('Ready Shop inventory','ready');
   pick('Needs repair','repair');
  }
 }else if(key==='notes'){
  showTitle(root,draft.disposition==='repair'?'What needs repair?':'Anything else to record?',name);
  appendNotes(root);
  action(root,'Continue',()=>{if(draft.disposition==='repair'&&!draft.notes.trim())return tell('Describe the problem before sending the unit to repair.',true);next();},true);
 }else if(key==='photos'){
  showTitle(root,'Can you add a photo of the unit as it arrived?',name);
  appendPhotos(root);
  action(root,'Continue',()=>{if(!draft.photos.length)return tell('Take at least one photo of the unit as it arrived before checking it in.',true);next();},true);
 }else if(key==='review'){
  showTitle(root,'Complete this IT check-in?',name);
  const destination={ready:'Ready Shop inventory',repair:'Needs repair',review:'Unit ID review'}[draft.disposition];
  text(root,'p',[destination,draft.photos.length+' photo(s)',draft.notes].filter(Boolean).join(' · '));
  action(root,'Complete IT check-in',submit,true);
 }else{
  // One tap per check, in the same words as the handoff desk: the question is the heading, Pass or Problem answers it and goes on.
  const [,label]=INTAKE_CHECKS[index-1];
  showTitle(root,INTAKE_QUESTIONS[key]||label,name+' · check '+index+' of '+INTAKE_CHECKS.length);
  const two=document.createElement('div');two.className='cos-return-two';two.setAttribute('role','group');two.setAttribute('aria-label',INTAKE_QUESTIONS[key]||label);root.append(two);
  for(const [choice,result] of [['Pass',true],['Problem',false]]){
   const b=action(two,choice,()=>{draft.checks[key]=result;if(!result&&draft.disposition==='ready')draft.disposition='';next();});
   b.classList.add(result?'cos-return-yes':'cos-return-no');
   if(typeof draft.checks[key]==='boolean')b.setAttribute('aria-pressed',String(draft.checks[key]===result));
  }
  if(INTAKE_HINTS[key])text(root,'small',INTAKE_HINTS[key]).className='cos-return-hint';
 }
 if(index>0)action(root,'Back',()=>go(keys[index-1])).classList.add('cos-return-back');
 root.append(reset());
}
