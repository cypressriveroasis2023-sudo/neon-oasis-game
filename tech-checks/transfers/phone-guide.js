// Each step uses the transfer form's original controls and validation.
// The list step of a receipt, while its one answer is on the screen.
const LIST_QUESTION = 'Did you get everything IT sent?';
export function markPhoneSteps(form, draft) {
  const titles = new Map();
  const groups = new Map();
  const tag = (node, key, title) => {
    node.dataset.g = key;
    if (!titles.has(key)) titles.set(key, title);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(node);
  };
  const caption = node => node.firstChild?.textContent?.trim() || '';
  for (const node of form.children) {
    if (node.tagName === 'FIELDSET') {
      const index = Number(node.dataset.itemIndex);
      const prefix = 'u' + index + '-';
      node.dataset.gf = 'u' + index;
      // The list step: with the one answer on screen it asks about the list; once a difference is being written up it asks what came.
      const listTitle = node.querySelector('[data-transfer-field="receivedAsListed"]') ? LIST_QUESTION : 'Did you receive this unit as listed?';
      let last = 'receipt';
      let lastTitle = listTitle;
      for (const child of node.children) {
        if (child.tagName === 'LEGEND') continue;
        const set = (key, title) => { last = key; lastTitle = title; tag(child, prefix + key, title); };
        if (child.classList.contains('tc-service-checks')) {
          for (const row of child.children) {
            const check = row.querySelector('[data-service-check]');
            if (check) {
              last = 'check-' + check.dataset.serviceCheck;
              lastTitle = caption(row) || 'How did this check go?';
              tag(row, prefix + last, lastTitle);
            } else if (row.classList.contains('tc-two')) tag(row, prefix + last, lastTitle);
            else row.hidden = true;
          }
          continue;
        }
        if (child.matches('.tc-g-quiet,.tc-g-quiet-button,[data-phone-omit]')) { child.hidden = true; continue; }
        if (child.matches('label:has([data-transfer-photo]),.tc-photo-take,.tc-evidence:not(.tc-original-evidence),[data-photo-note]')) {
          set('photo', 'Can you photograph this unit?'); continue;
        }
        if (child.matches('[data-check-hint]')) { tag(child, prefix + last, lastTitle); continue; }
        if (draft.kind==='return' && !child.dataset.check && !child.classList.contains('tc-two')) {
          if(child.tagName==='PRE')set('receipt','Is this the unit you are checking in?');
          else child.hidden=true;
          continue;
        }
        // Tested on the shelf already: said once, above the first question that is still left for this unit.
        if (child.matches('[data-shelf-done]')) {
          let next = child.nextElementSibling; while (next && !next.dataset.check) next = next.nextElementSibling;
          if (next) tag(child, prefix + 'check-' + next.dataset.check, caption(next)); else child.hidden = true;
          continue;
        }
        if (child.matches('[data-check-caption]')) { child.hidden = true; continue; }
        if (child.dataset.check) { set('check-' + child.dataset.check, caption(child) || (draft.kind === 'checkout' ? 'Does this check pass?' : 'How did this check go?')); continue; }
        if (child.matches('[data-optional-stock-sim]')) { set('partsText','Are any extra parts included?'); continue; }
        if (child.matches('[data-phone-sim]')) { set('simText', 'Which SIM goes with this unit?'); continue; }
        if (child.matches('[data-battery-note]')) { set('batteryText', 'How many batteries go with this unit?'); continue; }
        const field = child.querySelector('[data-transfer-field]')?.dataset.transferField;
        if (field) {
          const label = {family:'Which type of unit did you receive?',unit_tag:'What is the unit number?',simIncluded:'Does a SIM go with this swap?',simText:'Which SIM goes with this unit?',batteryConfiguration:'Which battery setup goes with this unit?',batteryText:'How many batteries go with this unit?',partsText:'Are any extra parts included?',receivedAsListed:listTitle}[field];
          set(field === 'receivedAsListed' ? 'receipt' : field, label || caption(child));
          continue;
        }
        if (child.classList.contains('tc-original-evidence') || child.matches('pre,[data-receipt-choice]')) { set('receipt',listTitle); continue; }
        if (child.matches('[data-missing-choice]')) { set('missing','Is the unit missing?'); continue; }
        if (child.matches('button[data-remove-unit]')) { child.hidden = true; continue; }
        if (child.tagName === 'SMALL' || child.classList.contains('tc-two') || child.tagName === 'LABEL') tag(child, prefix + last, lastTitle);
        else tag(child, prefix + 'receipt', listTitle);
      }
      continue;
    }
    if (node.matches('.cos-daily-signoff')) {
      for (const part of node.children) {
        const final = part.matches('label:has(input[type=checkbox])');
        if (part === node.lastElementChild || part === node.children[2]) tag(part,'confirm','Ready to submit?');
        else if (final) tag(part,'confirm','Ready to submit?');
        else tag(part,'signature','Can you sign for this work?');
      }
    } else if (node.matches('button[type=submit],.tc-receipt-comparison')) tag(node,'confirm','Ready to submit?');
    else if (node.matches('[data-note-ready]')) tag(node,'note-ready','Is the equipment ready?');
    else if (node.matches('details') || node.querySelector('textarea[aria-label="Transfer notes"],textarea[aria-label="Why are you cancelling?"]')) tag(node,'notes',draft.kind === 'cancel' ? 'Why are you cancelling this handoff?' : 'Anything to note?');
    else if (node.querySelector('select[aria-label="Receiving Service technician"]')) tag(node,'who','Who will receive it?');
    else if (node.querySelector('select[aria-label="What is this equipment for?"]') || node.classList.contains('tc-purpose-note') && draft.kind === 'checkout') tag(node,'purpose','What is this unit for?');
    else if (draft.kind === 'checkout') tag(node,'units','Which unit are you checking out?');
    else tag(node,'confirm','Ready to submit?');
  }
  const keys = [...titles.keys()];
  const position = key => {
    if (key === 'purpose') return 0;
    if (key === 'who') return 1;
    if (key === 'units') return 2;
    if (/^u\d+-/.test(key)) {
      const [, unit, field] = /^u(\d+)-(.+)$/.exec(key);
      const order = ['receipt','missing','family','unit_tag','simIncluded','simText','batteryConfiguration','batteryText','partsText'];
      const ix = order.indexOf(field);
      return 10 + Number(unit)*1000 + (ix >= 0 ? ix : field === 'photo' ? 950 : 100 + keys.indexOf(key));
    }
    return 30000 + ['notes','note-ready','signature','confirm'].indexOf(key);
  };
  keys.sort((a,b) => position(a)-position(b));
  return {titles, activeKeys:() => keys.filter(key => groups.get(key).some(node => !node.hidden && !node.classList.contains('tc-g-quiet')))};
}

export function createPhoneGuide({form,draft,transfer,needsPhoto,actorName,simRule,parts,installationBatteryPlan,
  hasSignatureInk,technicianName,purposeLabel,locked,persist,showError,restart,removeUnit}) {
  const make = (type, text, className) => {
    const el = document.createElement(type); el.textContent = text;
    if (className) el.className = className;
    return el;
  };
  const action = (text, fn, secondary=false) => {
    const b = make('button',text,secondary?'tc-secondary':'tc-guide-next');
    b.type = 'button'; b.onclick = fn; return b;
  };
  form.classList.add('tc-guided','tc-phone-guide');
  const {titles,activeKeys} = markPhoneSteps(form,draft);
  const header = make('div','','tc-guide');
  const count = make('small','','tc-guide-count');
  const heading = make('h2','','tc-guide-name');
  heading.tabIndex = -1;
  const context = make('p','','tc-phone-context');
  header.append(count,context,heading); form.prepend(header);
  if(draft.kind==='checkout' && draft.items.length){
    const edit=make('details','');
    edit.dataset.g='units';edit.append(make('summary','Edit selected units ('+draft.items.length+')'));
    for(const item of draft.items)edit.append(action('Remove '+labelFor(item),()=>{if(!locked())removeUnit(item);},true));
    header.after(edit);
  }
  const moves = make('div','','tc-guide-moves');
  const previous = action('Back',() => move(-1),true);
  const forward = action('Next',() => move(1));
  const startOver = action('Start over',() => chooseRestart(),true);
  const choice = make('section','','tc-phone-restart');
  choice.hidden = true;
  const review = make('div','','tc-phone-review');
  review.dataset.g = 'confirm';
  const signoff = form.querySelector('.cos-daily-signoff');
  signoff.before(review);
  moves.append(previous,forward); form.append(moves,startOver,choice);

  // Short, fixed lists are easier to answer with a thumb than an iOS select sheet.
  for(const select of form.querySelectorAll('[data-g="purpose"] select,[data-g="who"] select,[data-transfer-field="simIncluded"],[data-transfer-field="batteryConfiguration"]')){
    const options=[...select.options].filter(option=>option.value&&!option.disabled);
    if(select.disabled||!options.length||options.length>8)continue;
    const label=select.closest('label'),choices=make('div','','tc-phone-options');
    choices.dataset.g=label.dataset.g;
    choices.setAttribute('role','group');choices.setAttribute('aria-label','Answer options');
    const buttons=new Map();
    const sync=()=>{for(const [value,b] of buttons)b.setAttribute('aria-pressed',String(value===select.value));};
    for(const option of options){
      const b=action(option.text,()=>{
        if(locked()||select.value===option.value)return;
        select.value=option.value;select.dispatchEvent(new Event('change',{bubbles:true}));sync();
        // James, 17 Dec 2026: one thing at a time, easy steps. A step that only asks this one question goes on by itself.
        const key=choices.dataset.g;
        // (Choosing a purpose redraws the form, so press Next on the form now on the screen, still on this question.)
        if(['purpose','who'].includes(key))setTimeout(()=>{
          const f=form.isConnected?form:document.querySelector('.tc-transfer form.tc-phone-guide');
          const on=f?.querySelector('.tc-phone-options.g-on');
          if(on?.dataset.g===key&&on.querySelector('[aria-pressed="true"]'))f.querySelector('.tc-guide-moves .tc-guide-next')?.click();
        },260);
      },true);
      b.dataset.option=option.value;
      buttons.set(option.value,b);choices.append(b);
    }
    sync();select.addEventListener('change',sync);select.tabIndex=-1;select.setAttribute('aria-hidden','true');
    label.after(choices);label.classList.add('tc-phone-native-choice');
  }

  // James, 24 Dec 2026: an easy flow back and forth. A check shows its own question as the heading and two big answers;
  // a tap answers it and goes on by itself. The form's own tick or Pass / Problem control stays underneath and is what is saved.
  const goOnFrom = key => setTimeout(() => {
    const f = form.isConnected ? form : document.querySelector('.tc-transfer form.tc-phone-guide');
    const on = f?.querySelector('.tc-check-tiles.g-on');
    if (on?.dataset.g === key && on.querySelector('.tc-goes-on[aria-pressed="true"]')) f.querySelector('.tc-guide-moves .tc-guide-next')?.click();
  }, 260);
  for (const native of form.querySelectorAll('label[data-check][data-g],.tc-service-checks label[data-g]:has([data-service-check])')) {
    const key = native.dataset.g, control = native.querySelector('input[type=checkbox],select');
    if (!control) continue;
    let tiles = native.nextElementSibling?.classList.contains('tc-two') ? native.nextElementSibling : null;
    if (tiles) {
      // Service's receipt and IT's check-in already have Pass / Problem: either answer goes on (a Problem is written up on the note step).
      for (const b of tiles.querySelectorAll('button')) { b.classList.add('tc-goes-on'); b.addEventListener('click', () => { if (!locked() && control.value !== '') goOnFrom(key); }); }
    } else {
      // IT's check-out tick: Pass goes on; Not yet stays here, because a unit cannot be handed over with a check that fails.
      const match = /^u(\d+)-check-(.+)$/.exec(key), item = match ? draft.items[Number(match[1])] : null;
      let answered = control.checked || item?.checks?.[match[2]] === false;
      tiles = make('div','','tc-two');
      const hold = make('p','Fix it first. Your answers are saved on this phone. Come back and tap Pass when it is right.','tc-check-hold');
      hold.dataset.g = key;
      const sync = () => {
        yes.setAttribute('aria-pressed',String(control.checked));
        no.setAttribute('aria-pressed',String(answered && !control.checked));
        hold.hidden = !(answered && !control.checked);
      };
      const answer = value => {
        if (locked()) return;
        answered = true; control.checked = value; control.removeAttribute('aria-invalid');
        control.dispatchEvent(new Event('change',{bubbles:true})); sync();
        if (value) { form.querySelector('[data-transfer-submit-error]')?.remove(); goOnFrom(key); }
      };
      const yes = action('Pass',() => answer(true),true), no = action('Not yet',() => answer(false),true);
      yes.classList.add('tc-two-yes','tc-goes-on'); no.classList.add('tc-two-no');
      control.addEventListener('change',sync);
      tiles.append(yes,no); native.after(tiles); tiles.after(hold); sync();
    }
    tiles.dataset.g = key; tiles.classList.add('tc-check-tiles');
    tiles.setAttribute('role','group'); tiles.setAttribute('aria-label',titles.get(key) || 'Answer');
    native.classList.add('tc-phone-native-choice'); control.tabIndex = -1;
  }

  // The list step is one tap too: everything IT sent is here, or something is different (which opens the boxes, as before).
  // The form's own tick and button stay underneath; the tick is what is saved.
  for (const native of form.querySelectorAll('label[data-g]:has([data-transfer-field="receivedAsListed"])')) {
    const key = native.dataset.g, control = native.querySelector('input[type=checkbox]');
    const other = native.nextElementSibling?.tagName === 'BUTTON' ? native.nextElementSibling : null;
    if (!control || !other) continue;
    const tiles = make('div','','tc-two');
    const sync = () => yes.setAttribute('aria-pressed',String(control.checked));
    const yes = action('Yes, all here',() => {
      if (locked()) return;
      control.checked = true; control.removeAttribute('aria-invalid');
      control.dispatchEvent(new Event('change',{bubbles:true})); sync();
      form.querySelector('[data-transfer-submit-error]')?.remove(); goOnFrom(key);
    },true);
    const no = action(other.textContent,() => { if (!locked()) other.click(); },true);
    yes.classList.add('tc-two-yes','tc-goes-on'); no.classList.add('tc-two-no');
    control.addEventListener('change',sync);
    tiles.append(yes,no); other.after(tiles); sync();
    tiles.dataset.g = key; tiles.classList.add('tc-check-tiles','tc-list-tiles');
    tiles.setAttribute('role','group'); tiles.setAttribute('aria-label',titles.get(key) || LIST_QUESTION);
    native.classList.add('tc-phone-native-choice'); other.classList.add('tc-phone-native-choice'); control.tabIndex = -1;
  }

  function labelFor(item) {
    const sent = transfer?.manifest.find(entry => entry.equipment_key === item.equipment_key);
    return (sent?.family || item.family || '') + ' ' + (sent?.unit_tag || item.unit_tag || item.equipment_key);
  }
  function show() {
    const keys = activeKeys();
    if (!keys.includes(draft.gstep)) draft.gstep = keys[0];
    const key = draft.gstep, position = keys.indexOf(key);
    const unitMatch = /^u(\d+)-/.exec(key);
    const item = unitMatch ? draft.items[Number(unitMatch[1])] : draft.items.length === 1 ? draft.items[0] : null;
    for (const node of form.querySelectorAll('[data-g]')) node.classList.toggle('g-on',node.dataset.g === key);
    for (const node of form.querySelectorAll('[data-gf]')) node.classList.toggle('g-on',node.dataset.gf === (unitMatch?'u'+unitMatch[1]:''));
    signoff.hidden = !['signature','confirm'].includes(key);
    count.textContent = 'Step '+(position+1)+' of '+keys.length;
    heading.textContent = titles.get(key);
    heading.classList.toggle('tc-guide-long',heading.textContent.length > 64);
    const checkKeys = unitMatch && /-check-/.test(key) ? keys.filter(k => k.startsWith('u'+unitMatch[1]+'-check-')) : [];
    const checkAt = checkKeys.length > 1 ? ' · check '+(checkKeys.indexOf(key)+1)+' of '+checkKeys.length : '';
    context.textContent = key === 'units' && draft.items.length ? 'Selected: '+draft.items.map(labelFor).join(', ') : item ? labelFor(item)+checkAt : '';
    context.hidden = !context.textContent;
    if(key==='confirm'){
      review.replaceChildren(make('p',[purposeLabel,technicianName].filter(Boolean).join(' · ')));
      const list=make('ul','');
      for(const unit of draft.items){
        const details=[labelFor(unit)];
        if(unit.missing)details.push('Missing');
        else{
          const numbers=String(unit.simText||'').split(/\r?\n/).map(n=>n.trim()).filter(Boolean);
          if(numbers.length)details.push('SIM ending '+numbers.map(n=>n.slice(-6)).join(', '));
          else if(draft.kind==='checkout')details.push('No SIM');
          if(draft.purpose==='installation'&&unit.batteryText!=='')details.push('Batteries: '+unit.batteryText);
          if(unit.shelf&&draft.kind==='checkout')details.push('Tested on the shelf by '+unit.shelf.by);
          if(Object.values(unit.checks||{}).includes(false))details.push('Problem reported');
        }
        list.append(make('li',details.join(' · ')));
      }
      if(list.children.length)review.append(list);
    }
    previous.hidden = position === 0;
    // A check is answered by its tile, which goes on by itself; Next is only there to walk forward again through a check already answered.
    const tiles = form.querySelector('.tc-check-tiles[data-g="'+key+'"]');
    forward.hidden = key === 'confirm' || Boolean(tiles && !tiles.querySelector('.tc-goes-on[aria-pressed="true"]'));
  }
  function errorFor(key) {
    if (locked()) return ['Wait for the current save to finish.'];
    const field = form.querySelector('[data-g="'+key+'"]');
    const controls = [...form.querySelectorAll('[data-g="'+key+'"] input,[data-g="'+key+'"] select,[data-g="'+key+'"] textarea')];
    const invalid = controls.find(control => control.willValidate && !control.checkValidity());
    if(invalid?.dataset.transferField==='receivedAsListed')return ['Tap Yes, all here. If something is not the same, tap Something is different or missing.',invalid];
    if (invalid) return [invalid.type === 'checkbox' ? (form.querySelector('.tc-check-tiles[data-g="'+key+'"]') ? 'Tap Pass when this check passes. If it does not pass, fix it first: your answers are saved.' : 'Confirm this check before continuing. If the unit fails, leave the draft open until the issue is resolved.') : 'Answer this question before continuing.',invalid];
    if(key==='note-ready' && draft.noteReady!==true) return ['Correct the note or confirm that the equipment is ready.',field?.querySelector('input')];
    if(key==='notes'&&draft.kind==='receipt'&&draft.items.some(i=>!i.missing&&Object.values(i.checks||{}).includes(false))&&!draft.notes?.trim())return ['Describe the problem before continuing.',field?.querySelector('textarea')];
    if (key === 'units' && !draft.items.length) return ['Choose an available unit.',form.querySelector('[aria-label="Select equipment"]')];
    if (key === 'signature') {
      if (draft.signature.method === 'drawn' && !hasSignatureInk(draft.signature)) return ['Draw your signature or choose Type signature.',form.querySelector('canvas')];
      const normal = text => String(text||'').trim().replace(/\s+/g,' ').toLowerCase();
      if (draft.signature.method === 'typed' && normal(draft.signature.typedName) !== normal(actorName)) return ['Enter the name on your signed-in account.',form.querySelector('[aria-label="Type your full name"]')];
    }
    const match = /^u(\d+)-(.+)$/.exec(key);
    if (!match) return null;
    const item = draft.items[Number(match[1])], which = match[2];
    const input = controls.find(c=>!c.disabled) || field?.querySelector('input,select,textarea');
    if (which === 'photo' && needsPhoto(item) && !draft.photos.some(photo=>photo.equipment_key===item.equipment_key)) return ['Take the required photo of '+labelFor(item)+'.',input];
    if (draft.kind === 'checkout' && (which === 'simIncluded' || which === 'simText')) {
      const rule = simRule(item);
      if (rule.error && rule.field === which) return [rule.error,input];
    }
    if (which === 'partsText') {
      try { parts(item.partsText); } catch (error) { return [error.message,input]; }
    }
    if (draft.kind === 'checkout' && which === 'batteryText') {
      const plan = installationBatteryPlan(item.workflow_type||item.family,item.batteryConfiguration), n = Number(item.batteryText);
      if (n < plan.minimum || plan.exact && n !== plan.count) return ['This unit requires '+plan.description+'. Check the quantity.',input];
    }
    return null;
  }
  function move(direction) {
    if (!choice.hidden) return;
    const keys = activeKeys();
    if (direction > 0) {
      const problem = errorFor(draft.gstep);
      if (problem) { showError(...problem); return; }
    }
    form.querySelector('[data-transfer-submit-error]')?.remove();
    const target = keys[Math.min(keys.length-1,Math.max(0,keys.indexOf(draft.gstep)+direction))];
    draft.gstep = target; persist(); show(); heading.focus();
  }
  function chooseRestart() {
    if (locked()) {showError('Wait for the current save to finish.');return;}
    const match = /^u(\d+)-/.exec(draft.gstep);
    const index = match ? Number(match[1]) : draft.items.length === 1 ? 0 : null;
    choice.hidden = false;
    for (const el of form.children) if (el !== choice) el.classList.add('tc-restart-hidden');
    function cancel() {
      choice.hidden = true;
      for (const el of form.children) el.classList.remove('tc-restart-hidden');
      startOver.focus();
    }
    function confirm(i) {
      const item = draft.items[i], name = item ? labelFor(item) : 'this draft';
      const prompt = make('h2','Start over on '+name+'?');
      choice.replaceChildren(prompt,make('p',item ? 'Clear the unfinished answers and photos for this unit.' : 'Clear this unfinished check and return to the first question.'),
        action('Yes, start over',() => restart(i)),action('Keep working',cancel,true));
      choice.querySelector('button').focus();
    }
    if (index === null && draft.items.length > 1) {
      choice.replaceChildren(make('h2','Which unit do you want to start over?'));
      draft.items.forEach((item,i)=>choice.append(action(labelFor(item),()=>confirm(i),true)));
      choice.append(action('Keep working',cancel,true)); choice.querySelector('button').focus();
    } else confirm(index);
  }
  show();
  return {show,next:() => move(1)};
}

// Retrospective amendments and Owner resolutions have different permissions and
// payloads from unit handoffs. Keep their original form and submit handlers.
export function guideHandoffAmendment(form, state, transfer, remember, showError) {
  const fields=[...form.querySelectorAll('label')].map(label=>label.querySelector('input,select,textarea')).filter(Boolean);
  const submit=form.querySelector('button[type="submit"]');
  const steps=fields.map(control=>({key:control.getAttribute('aria-label'),control,label:control.closest('label')}));
  steps.push({key:'Review and submit',control:submit,label:submit});
  const keys=steps.map(step=>step.key);
  const header=document.createElement('div'),count=document.createElement('small'),name=document.createElement('h2');
  header.className='tc-guide';count.className='tc-guide-count';name.className='tc-guide-name';name.tabIndex=-1;
  header.append(count,name);form.prepend(header);
  const buttons=document.createElement('div');
  buttons.className='tc-guide-moves';
  const back=document.createElement('button'),next=document.createElement('button');
  back.type='button';back.textContent='Back';back.className='tc-secondary';
  next.type='button';next.textContent='Next';next.className='tc-guide-next';
  buttons.append(back,next);form.append(buttons);
  const review=document.createElement('p');review.textContent=transfer.manifest.map(i=>i.family+' '+i.unit_tag).join(' · ');
  submit.before(review);
  const evidence=form.querySelector('[data-owner-evidence]');
  const confirmed=fields.find(control=>control.type==='checkbox');
  const notes=[...form.children].filter(node=>node.classList.contains('tc-purpose-note'));
  const show=(key=state.phoneStep,focus=false)=>{
    const index=Math.max(0,keys.indexOf(key)),step=steps[index];
    state.phoneStep=step.key;
    for(const other of steps)other.label.hidden=other!==step;
    for(const group of form.querySelectorAll('fieldset'))group.hidden=!group.contains(step.control);
    if(evidence)evidence.hidden=step.control!==confirmed;
    review.hidden=step.control!==submit;
    for(const note of notes)note.hidden=!(note.previousElementSibling===step.label||index===steps.length-1);
    count.textContent='Step '+(index+1)+' of '+steps.length;
    name.textContent=step.control===confirmed?'Does the photo match this exact unit?':step.control===submit?'Ready to submit?':step.key;
    back.hidden=index===0;next.hidden=step.control===submit;
    if(focus)name.focus();
  };
  const move=direction=>{
    const index=keys.indexOf(state.phoneStep),control=steps[index].control;
    if(direction>0&&control.willValidate&&!control.checkValidity()){
      showError('Complete '+state.phoneStep+' before continuing.',control);return;
    }
    form.querySelector('[data-transfer-submit-error]')?.remove();
    show(keys[Math.max(0,Math.min(keys.length-1,index+direction))],true);remember();
  };
  back.onclick=()=>move(-1);next.onclick=()=>move(1);
  form.addEventListener('submit',event=>{
    if(state.phoneStep===steps.at(-1).key)return;
    event.preventDefault();event.stopImmediatePropagation();move(1);
  },true);
  show();
  return control=>{
    const step=steps.find(step=>step.control===control);
    if(step)show(step.key);
  };
}
