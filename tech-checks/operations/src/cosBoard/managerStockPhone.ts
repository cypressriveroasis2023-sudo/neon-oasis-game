import type {ManagerMove, ManagerSims, ManagerSnapshot, ManagerTruckStd, SimAddResult, TruckType} from '../managerBridge';

type Hooks = {
  simAdd(numbers: string[], carrier: string, note: string): Promise<{snapshot: ManagerSnapshot; result: SimAddResult}>;
  simMark(sim: string, status: string, note: string): Promise<ManagerSnapshot>;
  simRequire?(on: boolean): Promise<ManagerSnapshot>;
  truckStandard(type: TruckType, n: number): Promise<ManagerSnapshot>;
  truckExtraRemove(id: string, reason: string): Promise<ManagerSnapshot>;
};
type Page = 'home'|'groups'|'cards'|'card'|'mark'|'unlisted'|'numbers'|'carrier'|'note'|'confirmAdd'|
  'policy'|'policyConfirm'|'types'|'quantity'|'confirmQuantity'|'trucks'|'kinds'|'kind'|'remove'|'moves'|'result';
type Draft = {page: Page; group?: string; sim?: string; status?: string; unit?: TruckType; truck?: string; extra?: string; tag?: string; enabled?: boolean};
const statuses: Record<string,string> = {in_drawer:'In the drawer',in_unit:'In a unit',on_truck:'On a truck',bad:'Bad',deactivated:'Deactivated',removed:'Removed'};
const groups: Record<string,string[]> = {'In the drawer':['in_drawer'],'Out':['in_unit','on_truck'],'Bad or deactivated':['bad','deactivated']};
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') {
  const e=document.createElement(tag); e.textContent=text; if (cls) e.className=cls; return e;
}
function tile(label: string, action: () => void, description = '') {
  const button=el('button','','lk mg-phone-option'); button.type='button'; button.append(el('b',label));
  if(description)button.append(el('small',description)); button.onclick=action; return button;
}
function entry(label: string,value: string,onInput: (v:string)=>void,options:{multi?:boolean;max?:number;numeric?:boolean}={}) {
  const field=options.multi?el('textarea'):el('input');field.className='tin';field.value=value;field.setAttribute('aria-label',label);
  if(options.max)field.maxLength=options.max;
  if(options.numeric)field.inputMode='numeric';
  field.oninput=()=>onInput(field.value);
  const wrapper=el('label',label,'mgfield');wrapper.append(field);return wrapper;
}
const moveText=(m:ManagerMove)=>m.type+' '+m.tag+' · '+m.from+' → '+m.to+' · '+({waiting:'Waiting for signature',accepted:'Signed',refused:'Not taken',cancelled:'Cancelled'})[m.state];

export function managerStockPhone(hooks:Hooks,redraw:()=>void,update:(snapshot:ManagerSnapshot)=>void,splitNumbers:(s:string)=>string[]) {
  let trail: Draft[]=[{page:'home'}], error='', busy=false, result='',numbers='',carrier='',note='',quantity='';
  const current=()=>trail[trail.length-1];
  function reset(){trail=[{page:'home'}];error='';result='';numbers='';carrier='';note='';quantity='';}
  function next(page:Page, patch:Partial<Draft>={}){if(busy)return;trail.push({...current(),page,...patch});error='';redraw();}
  function back(){if(busy||trail.length<2)return false;trail.pop();error='';redraw();return true;}
  function alert(message:string){error=message;redraw();}
  async function save(action:()=>Promise<ManagerSnapshot>, message:()=>string){
    if(busy)return;const requested=trail;busy=true;error='';redraw();
    try{const snapshot=await action();update(snapshot);if(trail!==requested)return;const saved=message();reset();result=saved;trail.push({page:'result'});}
    catch(e){if(trail===requested)error=e instanceof Error?e.message:'The change could not be saved.';}
    finally{busy=false;redraw();}
  }
  const choice=(label:string,page:Page,patch:Partial<Draft>={},description='')=>tile(label,()=>next(page,patch),description);
  const addCount=()=>splitNumbers(numbers).length;
  function simScreen(d:ManagerSims,body:HTMLElement):string{
    const p=current(),card=d.cards.find(c=>c.sim===p.sim);
    const matching=(label:string)=>d.cards.filter(c=>groups[label]?.includes(c.status));
    if(p.page==='home'){
      body.append(choice('Find a SIM','groups',{},matching('In the drawer').length+' in the drawer'),tile('Add SIM cards',()=>{numbers='';carrier='';note='';next('numbers');}));
      if(hooks.simRequire)body.append(choice('Drawer policy','policy',{},d.requireListed?'Listed SIM required':'Any SIM allowed'));
      if(d.notListed.length)body.append(choice('Unlisted handoffs','unlisted',{},String(d.notListed.length)));
      return 'What do you need to do with SIMs?';
    }
    if(p.page==='groups'){
      for(const label of Object.keys(groups))body.append(choice(label,'cards',{group:label},String(matching(label).length)));
      return 'Which SIMs do you want to see?';
    }
    if(p.page==='cards'){
      const rows=matching(p.group||'');if(!rows.length)body.append(el('p','No SIMs in this group.'));
      if(rows.length) {
        const list=el('div','','mg-phone-list');
        const draw=(q:string)=>{
          const cards=rows.filter(c=>!q||c.sim.toLowerCase().includes(q.toLowerCase()));
          list.replaceChildren(...cards.slice(0,8).map(c=>choice(c.sim,'card',{sim:c.sim},[c.carrier,c.location].filter(Boolean).join(' · '))));
          if(cards.length>8)list.append(el('p','Showing 8 of '+cards.length+'. Enter more digits to narrow the list.'));
          if(!cards.length)list.append(el('p','No matching SIMs.'));
        };
        if(rows.length>8)body.append(entry('Search SIM digits','',draw));draw('');body.append(list);
      }
      return 'Which SIM do you need?';
    }
    if(p.page==='unlisted'){
      for(const row of d.notListed)body.append(el('p',row.sim+' · '+row.detail));
      return 'Which handoffs used an unlisted SIM?';
    }
    if(p.page==='card'||p.page==='mark'){
      if(!card){body.append(el('p','This SIM is no longer listed.'));return 'SIM unavailable';}
      if(p.page==='card'){
        body.append(el('p',[statuses[card.status],card.carrier,card.location,card.note,card.by,card.at?new Date(card.at).toLocaleString('en-US',{timeZone:'America/Chicago'}):''].filter(Boolean).join(' · ')));
        const options=card.status==='in_drawer'?[['bad','Mark bad'],['removed','Remove']]:[['in_drawer','Back in drawer'],['bad','Mark bad'],['deactivated','Deactivated']];
        for(const [status,label] of options)body.append(tile(label,()=>{note='';next('mark',{status});}));
        return 'What do you need to do with '+card.sim+'?';
      }
      const status=p.status!;
      if(status!=='in_drawer')body.append(entry('Reason',note,v=>{note=v;},{max:300}));
      body.append(tile('Save SIM status',()=>{
        if(status!=='in_drawer'&&!note.trim())return alert('Write why first.');
        void save(()=>hooks.simMark(card.sim,status,note.trim()),()=>card.sim+' · '+statuses[status]);
      }));
      return status==='in_drawer'?'Return '+card.sim+' to the drawer?':'Why should '+card.sim+' be marked '+statuses[status].toLowerCase()+'?';
    }
    if(p.page==='numbers'){
      body.append(entry('SIM numbers',numbers,v=>{numbers=v;},{multi:true}),tile('Next',()=>{
        if(addCount()<1)return alert('Enter at least one SIM number.');
        if(addCount()>500)return alert('Add at most 500 at a time.');next('carrier');
      }));
      return 'Which SIM numbers are you adding?';
    }
    if(p.page==='carrier'){body.append(entry('Carrier (optional)',carrier,v=>{carrier=v;},{max:40}),choice('Next','note'));return 'Which carrier are these SIMs from?';}
    if(p.page==='note'){body.append(entry('Note (optional)',note,v=>{note=v;},{max:300}),choice('Next','confirmAdd'));return 'Is there a note to keep?';}
    if(p.page==='confirmAdd'){
      body.append(el('p',splitNumbers(numbers).join(', ')),...(carrier?[el('p',carrier)]:[]),...(note?[el('p',note)]:[]),
        tile('Add to drawer',()=>{let summary='';void save(async()=>{
          const {snapshot,result:r}=await hooks.simAdd(splitNumbers(numbers),carrier.trim(),note.trim());
          summary=r.added.length+' added.'+(r.already.length?' '+r.already.length+' already listed.':'')+(r.bad.length?' Invalid entries: '+r.bad.join(', ')+'.':'');
          return snapshot;
        },()=>summary);}));
      return 'Add '+addCount()+' SIM '+(addCount()===1?'entry':'entries')+' to the drawer?';
    }
    if(p.page==='policy'){
      body.append(el('p',d.requireListed?'A handoff requires a free SIM listed in the drawer.':'Any SIM can be handed over. Unlisted SIMs are recorded.'),
        choice(d.requireListed?'Turn off':'Turn on','policyConfirm',{enabled:!d.requireListed}));
      return 'SIMs must come from the drawer: '+(d.requireListed?'On':'Off');
    }
    if(p.page==='policyConfirm'){
      const on=p.enabled===true;
      body.append(el('p',on?'IT cannot hand over a unit with a SIM that is not on the drawer list or is already in use.':'IT can hand over an unlisted SIM.'),
        ...(on&&d.notListed.length?[el('p',d.notListed.length+' recent unlisted SIM '+(d.notListed.length===1?'handoff.':'handoffs.'))]:[]),
        tile(on?'Yes, turn it on':'Yes, turn it off',()=>void save(()=>hooks.simRequire!(on),()=>on?'Drawer policy is on.':'Drawer policy is off.')));
      return on?'Require a listed SIM for handoff?':'Allow unlisted SIMs for handoff?';
    }
    return 'SIM drawer';
  }
  function standardScreen(d:ManagerTruckStd,body:HTMLElement):string{
    const p=current(),truck=d.trucks.find(t=>t.id===p.truck),kind=truck?.kinds.find(k=>k.type===p.unit);
    if(p.page==='home'){
      body.append(choice('Set a truck standard','types'),choice('Review a truck','trucks'),choice('Recent transfers','moves'));
      return 'What do you need to check?';
    }
    if(p.page==='types'){
      for(const row of d.standard)body.append(tile(row.type,()=>{quantity=String(row.required);next('quantity',{unit:row.type});},row.required+' on every truck'));
      return 'Which equipment standard?';
    }
    if(p.page==='quantity'){
      body.append(entry('Required quantity',quantity,v=>{quantity=v;},{numeric:true,max:2}),tile('Next',()=>{
        if(!/^(?:[0-9]|10)$/.test(quantity.trim()))return alert('Enter a whole number from 0 to 10.');next('confirmQuantity');
      })); return 'How many '+p.unit+' units should every truck carry?';
    }
    if(p.page==='confirmQuantity'){
      body.append(el('p','Current standard: '+d.standard.find(k=>k.type===p.unit)?.required),tile('Save standard',()=>void save(()=>hooks.truckStandard(p.unit!,Number(quantity)),()=>'Each truck now carries '+Number(quantity)+' '+p.unit+'.')));
      return 'Set every truck to '+Number(quantity)+' '+p.unit+'?';
    }
    if(p.page==='trucks'){
      for(const t of d.trucks){const missing=t.kinds.filter(k=>k.have<k.required).map(k=>k.type);body.append(choice(t.name,'kinds',{truck:t.id},missing.length?'Short: '+missing.join(', '):'Meets standard'));}
      return 'Which truck?';
    }
    if(p.page==='kinds'){
      if(!truck){body.append(el('p','This truck is no longer listed.'));return 'Truck unavailable';}
      for(const k of truck.kinds)body.append(choice(k.type,'kind',{unit:k.type},k.have+' of '+k.required));
      for(const m of truck.waiting)body.append(el('p',moveText(m)));
      return 'Which equipment on '+truck.name+'’s truck?';
    }
    if(p.page==='kind'){
      if(!truck||!kind){body.append(el('p','This equipment is no longer listed.'));return 'Equipment unavailable';}
      body.append(el('p',kind.have+' of '+kind.required+' required. Assigned unit: '+(kind.slot||'None')+'.'));
      for(const x of kind.extras)body.append(tile('Take '+x.tag+' off',()=>{note='';next('remove',{extra:x.id,tag:x.tag});},'Extra '+kind.type));
      return truck.name+' · '+kind.type;
    }
    if(p.page==='remove'){
      if(!kind?.extras.some(x=>x.id===p.extra)){body.append(el('p','The extra is no longer on this truck.'));return 'Equipment unavailable';}
      body.append(entry('Reason',note,v=>{note=v;},{max:300}),tile('Take it off',()=>{
        if(note.trim().length<10)return alert('Write why (at least 10 characters).');
        void save(()=>hooks.truckExtraRemove(p.extra!,note.trim()),()=>p.unit+' '+p.tag+' removed from '+truck?.name+'’s truck.');
      }));return 'Why are you removing '+p.unit+' '+p.tag+' from '+truck?.name+'’s truck?';
    }
    if(p.page==='moves'){
      const moves=d.moves.filter(m=>m.state!=='waiting').slice(0,5);
      body.append(...(moves.length?moves.map(m=>el('p',[moveText(m),m.note,m.at?new Date(m.at).toLocaleString('en-US',{timeZone:'America/Chicago'}):''].filter(Boolean).join(' · '))):[el('p','No recent transfers.')]));
      return 'Recent transfers';
    }
    return 'Truck standards';
  }
  return {
    reset,back,hasBack:()=>trail.length>1,busy:()=>busy,
    render(section:'sim'|'standard',snapshot:ManagerSnapshot) {
      const box=el('div','','box mg-phone-flow');box.id=section==='sim'?'mgSimBox':'mgStdBox';
      const body=el('div','','mg-phone-list');let title:string;
      if(current().page==='result'){title='Saved';body.append(el('p',result),tile(section==='sim'?'SIM drawer':'Truck standards',()=>{reset();redraw();}));}
      else if(section==='sim'&&snapshot.sims)title=simScreen(snapshot.sims,body);
      else if(section==='standard'&&snapshot.standard)title=standardScreen(snapshot.standard,body);
      else{title=section==='sim'?'SIM drawer':'Truck standards';body.append(el('p','These records could not be read.'));}
      const heading=el('h3',title);heading.tabIndex=-1;box.append(heading,body);
      if(error){const alert=el('p',error,'note');alert.setAttribute('role','alert');box.append(alert);}
      if(busy){for(const c of box.querySelectorAll('button,input,textarea'))(c as HTMLButtonElement).disabled=true;const msg=el('p','Saving…');msg.setAttribute('role','status');box.append(msg);}
      return box;
    }
  };
}
