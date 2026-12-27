// Owner-only, disposable Helios practice. This does not impersonate a technician.
// The only backend operations are narrow reads of the known practice fixture.
// No live forms, storage, equipment, notifications, or production RPCs are mounted.
const TICKET='TEST-HELIOS012-20261226';
const PREP='e8e70e2f-3381-4f71-a198-7f53ad7ff428';
const ITEM='7adeb73b-d825-4bc6-aed1-b8e25616fe5b';
const TEST_IDENTITIES={it:['ittech','Test IT'],service:['service','Test Service']};
const context=()=>window.TechCheckContext;
const owner=()=>{
  const c=context(),id=c?.getSession()?.user?.id,p=c?.getProfile?.(),app=document.getElementById('appView');
  return id&&c.getRole()==='owner'&&p?.user_id===id&&p.active===true&&!p.archived_at&&
    app&&!app.classList.contains('hidden')&&c.getEffectiveRole?.()==='owner'&&
    !document.body.classList.contains('owner-test-role-preview')?id:null;
};
const exact=(rows,fn)=>Array.isArray(rows)&&rows.length===1&&fn(rows[0])?rows[0]:null;
async function verifyPractice(id) {
  if(!id||owner()!==id)return false;
  const db=context().db;
  const [p,i,t,a]=await Promise.all([
    db.from('prep_tickets').select('id,ticket_no,is_test').eq('id',PREP).eq('ticket_no',TICKET).eq('is_test',true),
    db.from('prep_items').select('id,prep_ticket_id,equipment_type,purpose').eq('prep_ticket_id',PREP),
    db.from('profiles').select('user_id,username,full_name,role,active,archived_at').in('username',['ittech','service']).eq('active',true).is('archived_at',null),
    db.from('job_assignments').select('prep_ticket_id,ticket_no,assigned_role,assignee_user_id,created_from').eq('prep_ticket_id',PREP).eq('ticket_no',TICKET).eq('created_from','owner_test_center')
  ]);
  if([p,i,t,a].some(r=>r.error)||owner()!==id)return false;
  if(!exact(p.data,r=>r.id===PREP&&r.ticket_no===TICKET&&r.is_test===true)||
    !exact(i.data,r=>r.id===ITEM&&r.prep_ticket_id===PREP&&r.equipment_type==='Helios'&&r.purpose==='DELIVERY'))return false;
  if(!Array.isArray(t.data)||t.data.length!==2||!Array.isArray(a.data)||a.data.length!==2)return false;
  return Object.entries(TEST_IDENTITIES).every(([role,[username,name]])=>{
    const matches=t.data.filter(r=>r.role===role&&r.username===username&&r.full_name===name&&r.active===true&&!r.archived_at&&r.user_id&&r.user_id!==id);
    return matches.length===1&&a.data.filter(r=>r.prep_ticket_id===PREP&&r.ticket_no===TICKET&&r.assigned_role===role&&r.assignee_user_id===matches[0].user_id&&r.created_from==='owner_test_center').length===1;
  })&&t.data[0].user_id!==t.data[1].user_id;
}
const node=(tag,text,cls)=>{
 const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;
};
const control=(text,fn,cls)=>{const b=node('button',text,cls);b.type='button';b.onclick=fn;return b;};
const yard=[
 'MPPT updated and tested','Battery box charged and charging verified','Cerbo updated and online',
 'PV cables connected','Internal switch set to PV','Victron Bluetooth verification','Updates and status verified',
 'Solar charging verified','PTZ wrapped for transport','Alibi visibility verified separately'
];
const receipt=['Exact unit 012 received (sample only)','Battery box and equipment received','Unit/stand plate and photos recorded','Truck and spare equipment inspection recorded','No damage or exception'];
const closeout=['Unit and stand identification verified','Installation photos, camera views and surroundings verified','IT checkout and field evidence reviewed','Other onsite units checked','Complete notes and any return trip recorded'];
let current=null,queued=false;
function openPractice(trigger){
  if(current||!owner())return;
  const id=owner(),dlg=node('dialog',null,'cos-owner-practice');
  dlg.setAttribute('aria-labelledby','cosPracticeTitle');
  const title=node('h2','Owner practice: Helios 012');title.id='cosPracticeTitle';
  const header=node('header',null,'practice-header'),brand=node('div');const logo=node('img');logo.src=new URL('./operations/dist/resources/company-logo-poster.webp',import.meta.url).href;logo.alt='Cameras Onsite';logo.className='practice-logo';brand.append(logo,title);header.append(brand,control('Close',()=>dlg.close()));
  const body=node('div',null,'practice-body');body.append(node('p','Checking the exact TEST ticket and dedicated test identities…'));
  dlg.append(header,node('p','TEST ONLY • simulated evidence • no real job, equipment, message, photo or signature changes','practice-warning'),body);
  document.body.append(dlg);dlg.showModal();current={id,dlg};
  dlg.addEventListener('close',()=>{current=null;dlg.remove();if(trigger.isConnected)trigger.focus();},{once:true});
  void (async()=>{
    let allowed=false;
    try{allowed=await verifyPractice(id);}catch{}
    if(current?.dlg!==dlg||owner()!==id){dlg.close();return;}
    if(!allowed){body.replaceChildren(node('p','Practice unavailable. Exact TEST ticket, item or dedicated IT/Service assignment could not be verified. No production workflow opened.','practice-error'));return;}
    const rules=window.TechCheckRules;
    if(!rules?.itChecklist||!rules?.itReady||rules.heliosFieldChecklist?.length!==13){body.replaceChildren(node('p','Practice rules unavailable. No changes made.','practice-error'));return;}
    const item={equipment_type:'Helios',purpose:'DELIVERY',unit_tag:'012',battery_count:1};
    const steps=rules.itChecklist(item,1);
    const flags={},phases=['IT preparation','Service receipt','Service yard test','Service field installation','Owner review'];
    let phase=0,fieldIndex=0,done=false;
    const checks=steps.filter(s=>s.kind==='bool');
    const error=node('p','', 'practice-error');error.setAttribute('role','status');
    const safe=fn=>()=>{if(owner()!==id||current?.dlg!==dlg){dlg.close();return;}fn();};
    function verifyPhase(){
      if(phase===0){
        const record={...item,unit_tag:flags.tag||'',battery_count:Number(flags.battery),...Object.fromEntries(checks.map(s=>[s.field,flags[s.field]===true])),delivery_batteries_charged_ok:flags.helios_battery_120v_charged_ok===true};
        return record.unit_tag==='012'&&record.battery_count===1&&rules.itReady(record)&&flags.itPhoto&&flags.itAttest;
      }
      if(phase===1)return receipt.every((_,i)=>flags['receipt'+i])&&flags.receiptAttest;
      if(phase===2)return yard.every((_,i)=>flags['yard'+i])&&flags.yardPhoto&&flags.yardAttest;
      if(phase===3)return fieldIndex===rules.heliosFieldChecklist.length&&flags.sitePhotos&&flags.fieldNotes&&flags.fieldAttest;
      return closeout.every((_,i)=>flags['review'+i]);
    }
    const checkbox=(key,label)=>{
      const wrap=node('label',null,'practice-check');const input=node('input');input.type='checkbox';input.checked=flags[key]===true;
      input.onchange=()=>{if(owner()!==id){dlg.close();return;}flags[key]=input.checked;error.textContent='';};
      wrap.append(input,node('span',label));return wrap;
    };
    const value=(key,label,type)=>{
      const wrap=node('label',label,'practice-value');const input=node('input');input.type=type;input.value=flags[key]??'';
      if(type==='number'){input.min='0';input.max='9';}input.oninput=()=>{flags[key]=input.value;error.textContent='';};wrap.append(input);return wrap;
    };
    function render(){
      if(owner()!==id||current?.dlg!==dlg){dlg.close();return;}
      const section=node('section');section.append(node('small',TICKET),node('h3',done?'Practice completed':phases[phase]));
      if(done){section.append(node('p','All simulated gates passed. This is NOT a real installation, IT release, signature or closeout. No production records changed.'),control('Restart practice',safe(()=>{for(const key of Object.keys(flags))delete flags[key];phase=0;fieldIndex=0;done=false;render();}),'practice-primary'));body.replaceChildren(section);return;}
      section.append(node('p','Step '+(phase+1)+' of '+phases.length+' · Owner remains signed in.'));
      if(phase===0){
        section.append(value('tag','Sample unit number (012)','text'),value('battery','Sample internal battery box count (1)','number'));
        for(const s of checks)section.append(checkbox(s.field,s.label));
        section.append(checkbox('itPhoto','Synthetic unit photo fixture supplied'),checkbox('itAttest','Confirm synthetic IT handoff attestation (not a signature)'));
      }else if(phase===1){
        receipt.forEach((s,i)=>section.append(checkbox('receipt'+i,s)));section.append(checkbox('receiptAttest','Confirm synthetic Service receipt attestation (not a signature)'));
      }else if(phase===2){
        yard.forEach((s,i)=>section.append(checkbox('yard'+i,s)));section.append(checkbox('yardPhoto','Synthetic yard / MPPT / battery evidence supplied'),checkbox('yardAttest','Confirm synthetic yard attestation (not a signature)'));
      }else if(phase===3){
        if(fieldIndex<rules.heliosFieldChecklist.length){
          const step=rules.heliosFieldChecklist[fieldIndex];
          section.append(node('p','Field step '+(fieldIndex+1)+' of '+rules.heliosFieldChecklist.length),node('h4',step.label),
            control('Simulate verified check',safe(()=>{fieldIndex++;render();}),'practice-primary'),
            control('Not verified — hold',safe(()=>{error.textContent='HOLD: required field evidence is missing.';})));
        } else section.append(checkbox('sitePhotos','Synthetic unit/stand plate, site and final view photos supplied'),checkbox('fieldNotes','Synthetic notes and IT verification recorded'),checkbox('fieldAttest','Confirm synthetic field sign-off (not a signature)'));
      }else closeout.forEach((s,i)=>section.append(checkbox('review'+i,s)));
      error.textContent='';section.append(error);
      const next=['Simulate IT release','Simulate Service receipt','Simulate yard approval','Submit simulated field closeout','Finish practice'][phase];
      section.append(control(next,safe(()=>{
        if(!verifyPhase()){error.textContent='HOLD: complete every required check, identity and synthetic evidence item first.';return;}
        if(phase===4)done=true;else phase++;render();}),'practice-primary'));
      body.replaceChildren(section);
    }
    render();
  })();
}
function sync(){
  const id=owner();
  if(current&&current.id!==id)current.dlg.close();
  const rows=document.querySelectorAll('.ownerTestWorkflowRow');
  for(const row of rows){
    const header=row.querySelector('header b'),actions=row.querySelector('.ownerTestWorkflowActions'),existing=row.querySelector('[data-owner-practice-button]');
    const eligible=id&&header?.textContent?.trim()==='MHelpDesk #'+TICKET&&actions;
    if(!eligible){existing?.remove();continue;}
    if(existing)continue;
    const button=control('ISOLATED IT → SERVICE PRACTICE',()=>openPractice(button),'primary');
    button.dataset.ownerPracticeButton='';actions.append(button);
  }
}
function schedule(){if(queued)return;queued=true;queueMicrotask(()=>{queued=false;sync();});}
new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
for(const e of ['techcheck:data-refreshed','techcheck:view-changed','pageshow'])window.addEventListener(e,schedule);
window.addEventListener('pagehide',()=>current?.dlg.close());
schedule();
