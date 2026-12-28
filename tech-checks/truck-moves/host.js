// "My truck" for Service techs, on the phone: what is on my truck against the standard,
// units coming to me, units IT gave me, and giving a unit to another tech.
// One question per screen, big buttons. The server checks everything again.
import {truckClient, myUnits, STOCK, TYPES} from './client.js?v=truck-count-v1';
import {openTicketfreeReturns} from '../ticketfree-returns/host.js';
import {deviceDraft, transferJpeg} from '../transfers/client.js';
import {isPhoneSurface} from '../transfers/model.js';
import {createDailySignoff, newSignature, signatureJpeg, hasSignatureInk} from '../service-signoff-ui.js';
import {cosIcon} from '../cos-look/icons.js';

const node = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
const button = (text, run, cls = 'tm-big') => { const b = node('button', text, cls); b.type = 'button'; b.addEventListener('click', run); return b; };
const unitName = u => u.type + ' ' + u.tag;
const first = name => (name || '').split(' ')[0] || name;
// Serialize the same device draft across close/reopen so an older photo encoding never
// overwrites a newer step, and a completed handoff never comes back as a draft.
const draftOps = new Map();
function draftOperation(key, work) {
  const pending = (draftOps.get(key) || Promise.resolve()).catch(() => {}).then(work);
  draftOps.set(key, pending);
  const release = () => { if (draftOps.get(key) === pending) draftOps.delete(key); };
  pending.then(release, release);
  return pending;
}

const uuid = () => crypto.randomUUID();
const CHECKS = [
  ['number_matches', u => 'Does the unit say ' + unitName(u) + '?', 'Yes, it matches', 'No, different number'],
  ['no_damage', () => 'Is it free of damage?', 'No damage', 'Damaged'],
  ['all_parts', () => 'Is everything with it? (cables, mount, antenna)', 'All there', 'Something missing'],
];

export function openMyTruck(context, {onChange = () => {}, initialTask = ''} = {}) {
  const client = truckClient(context);
  const dialog = node('dialog', '', 'tm-dialog'), bar = node('div', '', 'tm-bar'), status = node('p', '', 'tm-status'), body = node('div', '', 'tm-body');
  const closeButton = button('✕', () => close(), 'tm-icon'); closeButton.setAttribute('aria-label', 'Close');
  const refresh = button('↻', () => void load(), 'tm-icon'); refresh.setAttribute('aria-label', 'Refresh');
  bar.append(node('div', 'CAMERAS ONSITE', 'tm-brand'), refresh, closeButton);
  dialog.append(bar, status, body); document.body.append(dialog);
  let alive = true, busy = false, data = null, flow = null, tally = null;
  const drafts = new Map();
  const draftKey = slot => 'truck-moves:v1:' + client.actor + ':' + slot;
  function remember(slot, state) {
    if (!valid()) return;
    // Keep the photo/condition/note, but require a fresh signature after reopening.
    const {signature, ...rest} = state;
    const snapshot = structuredClone(rest);
    drafts.set(slot, snapshot);
    const key = draftKey(slot);
    const update = (message) => {
      const output = body.querySelector('.tm-draft-status');
      if (valid() && flow?.slot === slot && flow?.snapshot === snapshot && output) output.textContent = message;
    };
    if (flow?.slot === slot) flow.snapshot = snapshot;
    update('Saving draft…');
    // Newer input supersedes queued snapshots; avoid encoding the same photos once per keystroke.
    return draftOperation(key, () => drafts.get(slot) === snapshot ? deviceDraft(key, snapshot) : undefined).then(
      () => update('Draft saved on this device.'),
      () => update('Draft could not be saved on this device. Keep this screen open to finish.'));
  }
  async function removeDraft(slot) {
    drafts.delete(slot);
    const key = draftKey(slot);
    try { await draftOperation(key, () => deviceDraft(key, undefined, true)); }
    catch { if (valid()) tell('This device could not remove the saved draft.', true); }
  }
  async function readDrafts() {
    const slots = ['give', ...data.coming.map(m => 'take:' + m.id)];
    let failed = false;
    await Promise.all(slots.map(async slot => {
      const key = draftKey(slot);
      try {
        const d = await draftOperation(key, () => deviceDraft(key));
        if (!valid() || drafts.has(slot)) return;
        if (d && Array.isArray(d.photos) && d.photos.every(p => p instanceof Blob)) drafts.set(slot, d);
      } catch { failed = true; }
    }));
    try {
      const key = draftKey('count'), d = await draftOperation(key, () => deviceDraft(key));
      if (valid() && !drafts.has('count') && d && Array.isArray(d.units) && d.units.every(u => u && u.photo instanceof Blob)) drafts.set('count', d);
    } catch { failed = true; }
    const g = drafts.get('give');
    if (g && (data.sent.some(m => m.id === g.move) || data.recent.some(m => m.id === g.move))) await removeDraft('give');
    return failed;
  }
  function draftStatus() {
    const message = node('p', '', 'tm-note tm-draft-status');
    message.setAttribute('aria-live', 'polite'); body.append(message);
  }
  const valid = () => alive && client.current() && dialog.isConnected;
  const tell = (text, error = false) => { if (!valid()) return; status.textContent = text; status.setAttribute('role', error ? 'alert' : 'status'); status.classList.toggle('tm-error', error); if (error) dialog.scrollTop = 0; };
  function close() { if (busy) return; alive = false; releasePhotoUrls(); dialog.close(); dialog.remove(); }
  dialog.addEventListener('cancel', e => { e.preventDefault(); if (busy) return; if (flow) { flow = null; render(); } else close(); });
  dialog.showModal();

  async function run(label, work) {
    if (busy) return; busy = true; tell(label);
    const buttons = [...dialog.querySelectorAll('button')].filter(b => !b.disabled);
    for (const b of buttons) b.disabled = true;
    try { const next = await work(); if (!valid()) return; if (next) data = next; onChange(); return true; }
    catch (e) { tell(e.message, true); return false; }
    finally { busy = false; if (valid()) for (const b of buttons) b.disabled = false; }
  }
  async function load(message = '') {
    if (busy) return;
    const prior = flow?.slot;
    let failed;
    if (!(await run('Loading your truck…', async () => {
      data = await client.read();
      try { tally = await client.countState(); } catch { tally = null; }
      failed = await readDrafts();
      if (tally && !tally.needed && drafts.has('count')) await removeDraft('count');
      return data;
    }))) return;
    if (!valid()) return;
    flow = null;
    const incoming = prior?.startsWith('take:') && data.coming.find(m => 'take:' + m.id === prior);
    if (prior === 'count' && tally?.needed) startCount(drafts.get('count'));
    else if (initialTask === 'count') { if (tally?.needed) startCount(drafts.get('count')); else render(); }
    else if (prior === 'give' && drafts.has('give')) startGive(drafts.get('give'));
    else if (incoming && drafts.has(prior)) startTake(incoming, drafts.get(prior));
    else if (initialTask === 'give' && myUnits(data).length && data.techs.length) startGive(drafts.get('give'));
    else render();
    tell(failed ? 'Saved drafts could not be read on this device.' : message, failed);
  }

  // ------------------------------------------------------------- home
  function releasePhotoUrls() {
    for (const image of body.querySelectorAll('img[data-draft-photo]')) URL.revokeObjectURL(image.src);
  }
  function addFromIt(u) {
    return run('Saving…', () => client.putFromIt(u.type, u.tag)).then(ok => {
      if (ok) { render(); tell(unitName(u) + ' is on your truck.'); }
    });
  }
  function showTask() {
    if (initialTask === 'give') {
      body.append(node('h1', 'Give a unit to another tech', 'tm-title'));
      if (myUnits(data).length && data.techs.length) body.append(button(drafts.has('give') ? 'Resume handoff' : 'Choose a unit', () => startGive(drafts.get('give')), 'tm-big tm-go'));
      else body.append(node('p', myUnits(data).length ? 'No receiving technician is available.' : 'There are no units available on your truck.'));
    } else if (initialTask === 'take') {
      body.append(node('h1', 'Which unit are you receiving?', 'tm-title'));
      for (const m of data.coming) body.append(button(unitName(m) + ' from ' + m.from, () => startTake(m, drafts.get('take:' + m.id)), 'tm-big tm-pick'));
      if (!data.coming.length) body.append(node('p', 'No units from another technician are waiting for you.'));
    } else {
      body.append(node('h1', 'Which signed unit are you adding?', 'tm-title'));
      for (const u of data.fromIt) body.append(button('Put ' + unitName(u) + ' on my truck', () => addFromIt(u), 'tm-big tm-go'));
      if (!data.fromIt.length) body.append(node('p', 'No signed IT units are waiting to go on your truck.'));
    }
    body.append(button('Back to Tech Check', close, 'tm-small'));
  }
  function render() {
    releasePhotoUrls();
    body.replaceChildren();
    if (!data) return;
    if (flow) { flow.render(); draftStatus(); return; }
    if (initialTask === 'count') return showCountDone();
    if (initialTask) return showTask();
    body.append(node('h1', 'My truck', 'tm-title'));
    if (tally?.needed) body.append(countCard());
    else if (tally?.countedAt) body.append(node('p', 'Truck counted ' + countDay(tally.countedAt) + '. ' + plural(tally.counted?.units.length || 0, 'unit') + ' listed.', 'tm-note tm-counted'));
    for (const m of data.coming) {
      const card = node('section', '', 'tm-card tm-alert');
      card.append(node('h2', first(m.from) + ' is giving you ' + unitName(m)), node('p', 'It goes on your truck when you check it and sign.'));
      const slot = 'take:' + m.id;
      const saved = drafts.get(slot);
      card.append(button(saved ? 'Resume check for ' + unitName(m) : 'Check it and sign', () => startTake(m, saved), 'tm-big tm-go'));
      if (saved) card.append(button('Discard draft for ' + unitName(m), async () => { await removeDraft(slot); if (valid()) render(); }, 'tm-small'));
      body.append(card);
    }
    for (const u of data.fromIt) {
      const card = node('section', '', 'tm-card tm-alert');
      card.append(node('h2', 'IT gave you ' + unitName(u)), node('p', 'You signed for it. Put it on your truck in the app.'));
      card.append(button('Put ' + unitName(u) + ' on my truck', () => addFromIt(u), 'tm-big tm-go'));
      body.append(card);
    }
    const grid = node('section', '', 'tm-grid');
    for (const k of data.kinds) {
      const short = k.have < k.required;
      const tile = node('div', '', 'tm-tile ' + (short ? 'tm-short' : 'tm-ok'));
      tile.setAttribute('aria-label', k.type + ': has ' + k.have + ' of ' + k.required);
      tile.append(node('div', k.type, 'tm-type'), node('div', String(k.have), 'tm-count'), node('div', 'of ' + k.required + ' needed', 'tm-need'));
      const tags = node('div', '', 'tm-tags');
      if (k.slot) tags.append(node('span', k.slot, 'tm-tag'));
      for (const x of k.extras) tags.append(node('span', x.tag + ' extra', 'tm-tag tm-extra'));
      if (!k.slot && !k.extras.length) tags.append(node('span', k.slotUsed ? 'Used in a swap — IT will restock' : 'None', 'tm-none'));
      tile.append(tags);
      if (short) tile.append(node('div', 'Short ' + (k.required - k.have), 'tm-flag'));
      grid.append(tile);
    }
    body.append(grid);
    if (data.held.length) {
      const card = node('section', '', 'tm-card');
      card.setAttribute('aria-label', 'Also with you');
      card.append(node('h2', 'Also with you'), node('p', 'You signed for these from IT. They are not part of the truck count.'));
      const tags = node('div', '', 'tm-tags');
      for (const u of data.held) tags.append(node('span', unitName(u), 'tm-tag'));
      card.append(tags);
      body.append(card);
    }
    const units = myUnits(data);
    const manage = node('section', '', 'tm-card');
    manage.append(node('h2', 'Manage truck equipment'), node('p', 'Add from IT, return unused equipment to the shop, or hand it to another tech.'));
    const receive = document.querySelector('[data-cos-start-here][data-sh-role="service"] [data-sh-tile="get"]');
    if (receive) manage.append(button('Add equipment from IT', () => { if (busy || !valid()) return; close(); receive.click(); }, 'tm-big tm-go'));
    manage.append(button('Return equipment to the shop', () => {
      if (busy || !valid()) return;
      close();
      openTicketfreeReturns(context, {startWithUnusedReturn:true,onSaved:onChange});
    }, 'tm-big tm-pick'));
    body.append(manage);
    const giveDraft = drafts.get('give');
    if (giveDraft) {
      const card = node('section', '', 'tm-card');
      card.append(node('h2', 'Unfinished handoff'), button('Resume handoff' + (giveDraft.unit ? ' for ' + unitName(giveDraft.unit) : ''), () => startGive(giveDraft), 'tm-big tm-go'),
        button('Discard handoff draft', async () => { await removeDraft('give'); if (valid()) render(); }, 'tm-small'));
      body.append(card);
    }
    const give = button('Give a unit to another tech', () => startGive(), 'tm-big tm-go');
    if (!units.length || !data.techs.length) { give.disabled = true; give.title = units.length ? 'No other Service tech is set up.' : 'No units on your truck.'; }
    if (!giveDraft) body.append(give);
    if (data.sent.length) {
      const sec = node('section', '', 'tm-card');
      sec.append(node('h2', 'Sent, waiting'));
      for (const m of data.sent) {
        const row = node('div', '', 'tm-row');
        row.append(node('p', unitName(m) + ' → ' + m.to + '. Still on your truck until ' + first(m.to) + ' signs.'));
        row.append(button('Cancel ' + unitName(m), () => run('Cancelling…', () => client.cancel(m.id)).then(ok => { if (ok) { render(); tell('Cancelled. ' + unitName(m) + ' stays on your truck.'); } }), 'tm-small'));
        sec.append(row);
      }
      body.append(sec);
    }
    if (data.recent.length) {
      const sec = node('section', '', 'tm-card tm-quiet');
      sec.append(node('h2', 'Last 3 days'));
      for (const m of data.recent) {
        const mine = m.fromId === client.actor;
        const what = m.state === 'accepted' ? (mine ? 'You gave ' + unitName(m) + ' to ' + m.to : m.from + ' gave you ' + unitName(m))
          : m.state === 'refused' ? (mine ? m.to + ' did not take ' + unitName(m) + (m.takeNote ? ': ' + m.takeNote : '') : 'You did not take ' + unitName(m))
          : (mine ? 'You cancelled ' + unitName(m) : m.from + ' cancelled ' + unitName(m));
        sec.append(node('p', what));
      }
      body.append(sec);
    }
  }

  // ------------------------------------------------------------- step frame
  function step(n, total, title, back) {
    body.replaceChildren();
    const head = node('div', '', 'tm-step');
    head.append(node('span', 'Step ' + n + ' of ' + total), button('‹ Back', back, 'tm-small tm-back'));
    body.append(head, node('h1', title, 'tm-title'));
  }
  function photoStep(state, label, onNext) {
    const input = node('input'); input.type = 'file'; input.accept = 'image/*'; input.setAttribute('capture', 'environment'); input.className = 'tm-file';
    input.setAttribute('aria-label', label);
    const take = node('label', '', 'tm-big tm-photo' + (state.photos.length ? ' tm-photo-took' : '')); take.append(cosIcon('photo'), node('span', state.photos.length ? 'Take another photo' : 'Take the photo'), input);
    input.addEventListener('change', async () => {
      if (busy) return; busy = true; tell('Saving the photo…');
      try {
        const files = [...input.files];
        if (state.photos.length + files.length > 8) throw new Error('Use no more than 8 photos.');
        const photos = await Promise.all(files.map(transferJpeg));
        if (!valid()) return;
        state.photos.push(...photos); tell('');
      }
      catch (e) { tell(e.message, true); } finally { busy = false; if (valid()) { render(); remember(flow.slot, state); } }
    });
    body.append(take);
    if (state.photos.length) {
      const row = node('div', '', 'tm-thumbs');
      for (const blob of state.photos) { const img = node('img'); img.alt = 'Photo'; img.dataset.draftPhoto = ''; img.src = URL.createObjectURL(blob); row.append(img); }
      body.append(row, node('p', state.photos.length + ' photo' + (state.photos.length > 1 ? 's' : '') + ' taken', 'tm-note'));
      body.append(button('Next', onNext, 'tm-big tm-go'));
    }
  }

  // ------------------------------------------------------------- count my truck (the restart)
  // James, 23 Dec 2026: "have the techs verify the units on the truck and all other equipment and start from the
  // beginning". The trucks were cleared in the app; each tech lists what is really on the truck, one thing per
  // screen: every unit with its own photo, SIM cards, batteries, then signs. That list is the new start.
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const countDay = at => { const d = new Date(at); return Number.isFinite(d.getTime()) ? d.toLocaleDateString('en-US', {timeZone: 'America/Chicago', month: 'short', day: 'numeric'}) : ''; };
  function countCard() {
    const card = node('section', '', 'tm-card tm-alert tm-count-card');
    const saved = drafts.get('count');
    card.append(node('h2', 'Count your truck'),
      node('p', 'The truck lists were cleared for a fresh start. List what is really on your truck: every unit with a photo, SIM cards and batteries. Then sign.'));
    card.append(button(saved ? 'Keep counting (' + plural(saved.units.length, 'unit') + ' so far)' : 'Start the count', () => startCount(saved), 'tm-big tm-go'));
    if (saved) card.append(button('Start the count over', async () => { await removeDraft('count'); if (valid()) render(); }, 'tm-small'));
    return card;
  }
  function showCountDone() {
    body.append(node('h1', tally?.needed ? 'Truck count' : 'Your truck count is in', 'tm-title'));
    if (tally?.needed) body.append(countCard());
    else if (tally?.counted) {
      const tags = node('div', '', 'tm-tags');
      for (const u of tally.counted.units) tags.append(node('span', unitName(u), 'tm-tag'));
      body.append(node('p', tally.counted.units.length ? 'On your truck:' : 'No camera units on your truck.'), tags,
        node('p', 'To change it, use Receive a unit or Move or return a unit.', 'tm-note'));
    } else body.append(node('p', 'There is no truck count to do right now.'));
    // Opened from the daily check (it asks for this count first): the big button goes on with it.
    if (!tally?.needed && document.querySelector('#wlSvcTruckInventory [data-wl-save-truck-inventory]')?.closest('#wlSvcTruckInventory').getClientRects().length) body.append(button('Go on with today\u2019s check', close, 'tm-big tm-go'));
    else body.append(button('Back to Tech Check', close, 'tm-small'));
  }
  function startCount(saved) {
    const slot = 'count';
    const c = {id: uuid(), units: [], sims: ['', '', ''], stock: {}, note: '', at: 'units', add: null, ...saved, signature: newSignature()};
    const redraw = () => { render(); remember(slot, c); };
    const total = 5;
    const simClean = v => String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
    const unitRows = () => {
      const list = node('div', '', 'tm-count-list');
      for (const u of c.units) {
        const row = node('div', '', 'tm-count-row');
        const img = node('img'); img.alt = 'Photo of ' + unitName(u); img.dataset.draftPhoto = ''; img.src = URL.createObjectURL(u.photo);
        const text = node('div', '', 'tm-count-text'); text.append(node('strong', unitName(u)));
        if (!u.known) text.append(node('small', 'Not on the COS list. James will see it.'));
        row.append(img, text, button('Take off', () => { c.units = c.units.filter(x => x.line !== u.line); redraw(); }, 'tm-small'));
        row.lastChild.setAttribute('aria-label', 'Take ' + unitName(u) + ' off the count');
        list.append(row);
      }
      return list;
    };
    const backToList = () => { c.add = null; redraw(); };
    function addUnit() {
      const a = c.add;
      if (!a.type) {
        step(1, total, 'What kind of unit?', backToList);
        const grid = node('div', '', 'tm-kinds');
        for (const type of TYPES) grid.append(button(type, () => { a.type = type; redraw(); }, 'tm-big tm-pick tm-kind'));
        body.append(grid);
      } else if (!a.checked) {
        step(1, total, 'What number is on the ' + a.type + '?', () => { a.type = ''; a.tag = ''; redraw(); });
        const input = node('input'); input.type = 'text'; input.inputMode = 'numeric'; input.autocomplete = 'off'; input.maxLength = 40; input.value = a.tag || ''; input.className = 'tm-number';
        input.placeholder = 'Like 012'; input.setAttribute('aria-label', a.type + ' number');
        const next = button('Next', () => check(), 'tm-big tm-go');
        const gate = () => { next.disabled = !input.value.trim() || /^[24]-$/.test(input.value.trim()); };
        input.addEventListener('input', () => { a.tag = input.value; a.problem = ''; gate(); });
        input.addEventListener('keydown', e => { if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); void check(); } });
        body.append(node('p', 'Read it off the unit itself, not from memory.', 'tm-note'), input);
        if (a.type === 'Sniper') {
          // Sniper 2-344 and Sniper 4-101 are the newer Snipers; the number pad has no dash, so the start of the number is a tap.
          const newer = node('div', '', 'tm-kinds'), plain = () => input.value.trim().replace(/^[24]-/, '');
          const paint = () => { for (const b of newer.children) b.setAttribute('aria-pressed', String(input.value.trim().startsWith(b.dataset.start))); };
          for (const start of ['2-', '4-']) {
            const b = button('It starts with ' + start, () => { a.tag = input.value = (input.value.trim().startsWith(start) ? '' : start) + plain(); a.problem = ''; gate(); paint(); input.focus(); }, 'tm-small');
            b.dataset.start = start; newer.append(b);
          }
          input.addEventListener('input', paint); paint();
          body.append(node('p', 'Newer Sniper? Tap how its number starts.', 'tm-note'), newer);
        }
        if (a.problem) body.append(node('p', a.problem, 'tm-card tm-alert'));
        body.append(next); gate();
        if (!isPhoneSurface()) input.focus();
        async function check() {
          let found = null;
          const ok = await run('Checking ' + a.type + ' ' + input.value.trim() + '…', async () => { found = await client.countCheck(a.type, input.value.trim()); });
          if (!valid() || !ok || !found) return;
          tell('');
          if (c.units.some(u => u.type === found.type && u.tag === found.tag)) a.problem = unitName(found) + ' is already in your count.';
          else if (found.blocked) a.problem = found.blocked;
          else { a.tag = found.tag; a.known = found.known; a.checked = true; a.sure = found.known; a.problem = ''; }
          redraw();
        }
      } else if (!a.sure) {
        step(1, total, 'Is ' + a.type + ' ' + a.tag + ' right?', () => { a.checked = false; redraw(); });
        body.append(node('p', 'COS does not have a ' + a.type + ' with the number ' + a.tag + '. Look at the unit again.', 'tm-card tm-alert'),
          button('Yes, the unit says ' + a.tag, () => { a.sure = true; redraw(); }, 'tm-big tm-go'),
          button('Fix the number', () => { a.checked = false; redraw(); }, 'tm-big tm-pick'));
      } else {
        step(1, total, 'Take a photo of ' + a.type + ' ' + a.tag, () => { a.checked = false; a.sure = false; redraw(); });
        body.append(node('p', 'Show the unit number in the photo.', 'tm-note'));
        const input = node('input'); input.type = 'file'; input.accept = 'image/*'; input.setAttribute('capture', 'environment'); input.className = 'tm-file';
        input.setAttribute('aria-label', 'Photo of ' + a.type + ' ' + a.tag);
        const take = node('label', '', 'tm-big tm-photo'); take.append(cosIcon('photo'), node('span', 'Take the photo'), input);
        input.addEventListener('change', async () => {
          if (busy || !input.files.length) return; busy = true; tell('Saving the photo…');
          try {
            const photo = await transferJpeg(input.files[0]);
            if (!valid()) return;
            c.units.push({line: uuid(), type: a.type, tag: a.tag, known: a.known === true, photo}); c.add = null;
            tell(a.type + ' ' + a.tag + ' is in your count.');
          } catch (e) { tell(e.message, true); }
          finally { busy = false; if (valid()) redraw(); }
        });
        body.append(take);
      }
    }
    flow = {slot, render() {
      if (c.at === 'units' && c.add) return addUnit();
      if (c.at === 'units') {
        step(1, total, 'Camera units on your truck', () => { flow = null; render(); });
        body.append(node('p', c.units.length ? plural(c.units.length, 'unit') + ' so far. Add every camera unit on the truck.' : 'Add every camera unit that is on your truck right now, one at a time.', 'tm-note'));
        if (c.units.length) body.append(unitRows());
        const add = button(c.units.length ? 'Add another unit' : 'Add a unit', () => { c.add = {type: '', tag: ''}; tell(''); redraw(); }, 'tm-big ' + (c.units.length ? 'tm-pick' : 'tm-go'));
        if (c.units.length >= 24) { add.disabled = true; add.title = 'Tell James about any more.'; }
        body.append(add);
        if (c.units.length) body.append(button('That is every unit. Next', () => { c.at = 'sims'; tell(''); redraw(); }, 'tm-big tm-go'));
        else body.append(button('No camera units on my truck', () => { c.at = 'sims'; tell(''); redraw(); }, 'tm-big tm-pick'));
      } else if (c.at === 'sims') {
        step(2, total, 'SIM cards on your truck', () => { c.at = 'units'; redraw(); });
        body.append(node('p', 'Type the long number printed on each spare SIM card. Leave a box empty if you have fewer than three.', 'tm-note'));
        const next = button('Next', () => { c.at = 'stock'; redraw(); }, 'tm-big tm-go');
        const warn = node('p', '', 'tm-note tm-warn'); warn.setAttribute('aria-live', 'polite');
        const gate = () => {
          const typed = c.sims.map(simClean).filter(Boolean), bad = typed.find(v => v.length < 8 || v.length > 24), twice = typed.find((v, i) => typed.indexOf(v) !== i);
          warn.textContent = bad ? 'SIM number ' + bad + ' is too short or too long. Type the whole number on the card.' : twice ? 'The same SIM number is in two boxes.' : '';
          next.disabled = Boolean(bad || twice);
        };
        c.sims.forEach((value, i) => {
          const label = node('label', 'SIM card ' + (i + 1), 'tm-field');
          const input = node('input'); input.type = 'text'; input.inputMode = 'numeric'; input.autocomplete = 'off'; input.maxLength = 30; input.value = value; input.className = 'tm-number';
          input.addEventListener('input', () => { c.sims[i] = input.value; gate(); remember(slot, c); });
          label.append(input); body.append(label);
        });
        body.append(warn, next); gate();
      } else if (c.at === 'stock') {
        step(3, total, 'Batteries on your truck', () => { c.at = 'sims'; redraw(); });
        body.append(node('p', 'Count each kind. Tap 0 if you have none.', 'tm-note'));
        const next = button('Next', () => { c.at = 'note'; redraw(); }, 'tm-big tm-go');
        const gate = () => { next.disabled = !STOCK.every(([key]) => Number.isInteger(c.stock[key])); };
        for (const [key, name] of STOCK) {
          const row = node('div', '', 'tm-stock');
          const input = node('input'); input.type = 'text'; input.inputMode = 'numeric'; input.maxLength = 3; input.className = 'tm-number'; input.setAttribute('aria-label', name);
          input.value = Number.isInteger(c.stock[key]) ? String(c.stock[key]) : '';
          const set = n => { c.stock[key] = Math.max(0, Math.min(999, n)); input.value = String(c.stock[key]); gate(); remember(slot, c); };
          input.addEventListener('input', () => { const v = input.value.replace(/\D/g, ''); if (v !== input.value) input.value = v; if (v === '') delete c.stock[key]; else c.stock[key] = Number(v); gate(); remember(slot, c); });
          const less = button('−', () => set((c.stock[key] || 0) - 1), 'tm-step-button'), more = button('+', () => set((Number.isInteger(c.stock[key]) ? c.stock[key] : -1) + 1), 'tm-step-button');
          less.setAttribute('aria-label', 'One fewer ' + name); more.setAttribute('aria-label', 'One more ' + name);
          const controls = node('div', '', 'tm-stock-set'); controls.append(less, input, more);
          row.append(node('strong', name), controls); body.append(row);
        }
        body.append(next); gate();
      } else if (c.at === 'note') {
        step(4, total, 'Anything else on the truck?', () => { c.at = 'stock'; redraw(); });
        const note = node('textarea'); note.rows = 4; note.maxLength = 500; note.value = c.note;
        note.placeholder = 'Optional. Other equipment, missing parts, or anything James should know.'; note.setAttribute('aria-label', 'Anything else on the truck');
        note.addEventListener('input', () => { c.note = note.value; remember(slot, c); });
        body.append(note, button('Next', () => { c.at = 'sign'; redraw(); }, 'tm-big tm-go'));
      } else {
        step(5, total, 'Check your count and sign', () => { c.at = 'note'; redraw(); });
        const sims = c.sims.map(simClean).filter(Boolean);
        const sum = node('div', '', 'tm-card tm-count-sum');
        sum.append(node('h2', plural(c.units.length, 'camera unit')));
        if (c.units.length) { const tags = node('div', '', 'tm-tags'); for (const u of c.units) tags.append(node('span', unitName(u), 'tm-tag')); sum.append(tags); }
        sum.append(node('p', plural(sims.length, 'SIM card') + (sims.length ? ': ending ' + sims.map(v => v.slice(-4)).join(', ') : '')),
          node('p', 'Batteries: ' + STOCK.map(([key, name]) => c.stock[key] + ' ' + name).join(' · ')));
        if (c.note.trim()) sum.append(node('p', 'Note: ' + c.note.trim()));
        body.append(sum);
        const sign = button('Sign and send my count', () => submitCount(), 'tm-big tm-go');
        const ready = () => { sign.disabled = !(c.signature.confirmed && (c.signature.method === 'typed' ? c.signature.typedName.trim() : hasSignatureInk(c.signature))); };
        body.append(createDailySignoff({state: c.signature, actorName: data.me.name, isBusy: () => busy, onChange: ready,
          statementText: 'I looked at my truck today. This list is every camera unit, SIM card and battery on it, and the photos show the units.',
          signatureGroup: 'tm-signature-count'}), sign);
        ready();
      }
    }};
    async function submitCount() {
      const same = v => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
      // Checked here first so no photo is sent for a count the server would refuse; the server checks it again.
      if (c.signature.method === 'typed' && same(c.signature.typedName) !== same(data.me.name)) return tell('Type your full name exactly as it shows: ' + data.me.name, true);
      const ok = await run('Sending your count…', async () => {
        if (c.signature.method === 'drawn' && !c.signature.blob) c.signature.blob = await signatureJpeg(c.signature);
        tally = await client.countSubmit({id: c.id, units: c.units, sims: c.sims.map(simClean).filter(Boolean),
          stock: Object.fromEntries(STOCK.map(([key]) => [key, c.stock[key]])), note: c.note.trim(), signature: c.signature});
        // Today's daily check fills in what was just counted (service-daily-report-host).
        window.dispatchEvent(new CustomEvent('techcheck:truck-counted', {detail: {actor: client.actor}}));
        await removeDraft(slot);
        return client.read();
      });
      if (ok && valid()) { flow = null; render(); tell('Your truck count is saved. ' + plural(c.units.length, 'unit') + ' on your truck.'); }
    }
    if (saved) redraw(); else render();
    tell('');
  }

  // ------------------------------------------------------------- give
  function startGive(saved) {
    const g = saved || {move: uuid(), unit: null, to: null, photos: [], note: '', at: 1};
    const slot = 'give';
    let notice = '';
    if (g.unit && !myUnits(data).some(u => u.type === g.unit.type && u.tag === g.unit.tag)) {
      g.unit = null; g.to = null; g.photos = []; g.note = ''; g.at = 1;
      notice = 'The saved unit is no longer on your truck. Select a current unit.';
    } else if (g.to) {
      const recipient = data.techs.find(t => t.id === g.to.id);
      if (recipient) g.to = recipient;
      else { g.to = null; g.at = 2; notice = 'The saved recipient is unavailable. Select a current technician.'; }
    }
    const redraw = () => { render(); remember(slot, g); };
    flow = {slot, render() {
      if (g.at === 1) {
        step(1, 4, 'Which unit are you giving?', () => { flow = null; render(); });
        for (const u of myUnits(data)) body.append(button(unitName(u) + (u.extra ? ' (extra)' : ''), () => { if (g.unit && unitName(g.unit) !== unitName(u)) { g.photos = []; g.note = ''; } g.unit = u; g.at = 2; redraw(); }, 'tm-big tm-pick'));
      } else if (g.at === 2) {
        step(2, 4, 'Who are you giving ' + unitName(g.unit) + ' to?', () => { g.at = 1; redraw(); });
        for (const t of data.techs) body.append(button(t.name, () => { g.to = t; g.at = 3; redraw(); }, 'tm-big tm-pick'));
      } else if (g.at === 3) {
        step(3, 4, 'Take a photo of ' + unitName(g.unit), () => { g.at = 2; redraw(); });
        body.append(node('p', 'Show the unit number in the photo.', 'tm-note'));
        photoStep(g, 'Photo of the unit you are giving', () => { g.at = 4; redraw(); });
      } else {
        step(4, 4, 'Send it', () => { g.at = 3; redraw(); });
        const sum = node('div', '', 'tm-summary');
        sum.append(node('div', unitName(g.unit), 'tm-count'), node('p', 'to ' + g.to.name));
        body.append(sum);
        const note = node('textarea'); note.rows = 2; note.maxLength = 500; note.value = g.note; note.placeholder = 'Note (optional), like where the unit is';
        note.setAttribute('aria-label', 'Note for ' + g.to.name); note.addEventListener('input', () => { g.note = note.value; remember(slot, g); });
        body.append(note, node('p', 'It stays on your truck until ' + first(g.to.name) + ' checks it and signs.', 'tm-note'));
        body.append(button('Send to ' + first(g.to.name), () => run('Sending…', async () => {
          const next = await client.give({move: g.move, to: g.to.id, type: g.unit.type, tag: g.unit.tag, photos: g.photos, note: g.note});
          await removeDraft(slot); return next;
        }).then(ok => { if (ok && valid()) { flow = null; render(); tell('Sent. ' + first(g.to.name) + ' has to check ' + unitName(g.unit) + ' and sign.'); } }), 'tm-big tm-go'));
      }
    }};
    if (saved) redraw(); else render();
    tell(notice);
  }

  // ------------------------------------------------------------- take
  function startTake(m, saved) {
    const slot = 'take:' + m.id;
    const t = {checks: {}, photos: [], note: '', at: 1, refusing: false, ...saved, signature: newSignature()};
    const redraw = () => { render(); remember(slot, t); };
    const problems = () => CHECKS.filter(([k]) => t.checks[k] === 'problem').length;
    const total = 5;
    flow = {slot, render() {
      if (t.refusing) {
        step(1, 1, "Don't take " + unitName(m), () => { t.refusing = false; redraw(); });
        const why = node('textarea'); why.rows = 3; why.maxLength = 500; why.value = t.note; why.placeholder = 'Why? For example: the number says 017, not 007';
        why.setAttribute('aria-label', 'Why you are not taking it'); why.addEventListener('input', () => { t.note = why.value; remember(slot, t); });
        body.append(why, node('p', 'It stays on ' + first(m.from) + "'s truck. " + first(m.from) + ' gets your reason.', 'tm-note'));
        body.append(button("Send: I'm not taking it", () => run('Sending…', async () => { const next = await client.refuse(m.id, t.note); await removeDraft(slot); return next; }).then(ok => { if (ok && valid()) { flow = null; render(); tell('Sent. ' + unitName(m) + ' stays on ' + first(m.from) + "'s truck."); } }), 'tm-big tm-stop'));
        return;
      }
      const refuse = () => button("Don't take it", () => { t.refusing = true; redraw(); }, 'tm-big tm-stop');
      if (t.at === 1) {
        step(1, total, first(m.from) + ' is giving you ' + unitName(m), () => { flow = null; render(); });
        if (m.note) body.append(node('p', first(m.from) + ' wrote: ' + m.note, 'tm-card'));
        const pics = node('div', '', 'tm-thumbs'); body.append(pics);
        for (const p of m.photos.slice(0, 3)) client.photoUrl(p).then(url => { if (!valid()) return; const img = node('img'); img.alt = first(m.from) + "'s photo"; img.src = url; pics.append(img); }).catch(() => {});
        body.append(node('p', 'Find the unit and look at it before you go on.', 'tm-note'), button('I have it in front of me', () => { t.at = 2; redraw(); }, 'tm-big tm-go'), refuse());
      } else if (t.at === 2) {
        const oneAtATime = Boolean(initialTask) || isPhoneSurface();
        const question = Math.max(0, Math.min(CHECKS.length - 1, Number(t.question) || 0));
        step(2, total, oneAtATime ? unitName(m) : 'Check the unit', () => {
          if (oneAtATime && question) t.question = question - 1;
          else t.at = 1;
          redraw();
        });
        for (const [key, ask, yes, no] of oneAtATime ? [CHECKS[question]] : CHECKS) {
          const q = node('fieldset', '', 'tm-check'); q.append(node('legend', ask(m)));
          const pick = v => () => { t.checks[key] = v; redraw(); };
          const a = button(yes, pick('pass'), 'tm-big tm-choice' + (t.checks[key] === 'pass' ? ' tm-on' : '')); a.setAttribute('aria-pressed', String(t.checks[key] === 'pass'));
          const b = button(no, pick('problem'), 'tm-big tm-choice tm-bad' + (t.checks[key] === 'problem' ? ' tm-on' : '')); b.setAttribute('aria-pressed', String(t.checks[key] === 'problem'));
          q.append(a, b); body.append(q);
        }
        if (t.checks.number_matches === 'problem') {
          body.append(node('p', "The number doesn't match, so don't take it.", 'tm-card tm-alert'), refuse());
        } else if (oneAtATime && question < CHECKS.length - 1) {
          if (t.checks[CHECKS[question][0]]) body.append(button('Next', () => { t.question = question + 1; redraw(); }, 'tm-big tm-go'));
        } else if (CHECKS.every(([k]) => t.checks[k])) {
          body.append(button('Next', () => { t.at = 3; redraw(); }, 'tm-big tm-go'));
        }
      } else if (t.at === 3) {
        step(3, total, 'Take a photo of ' + unitName(m), () => { t.at = 2; redraw(); });
        body.append(node('p', problems() ? 'Show the problem in the photo.' : 'Show the unit number in the photo.', 'tm-note'));
        photoStep(t, 'Photo of the unit you are taking', () => { t.at = 4; redraw(); });
      } else if (t.at === 4) {
        step(4, total, problems() ? 'Write what is wrong' : 'Anything to add?', () => { t.at = 3; redraw(); });
        const note = node('textarea'); note.rows = 3; note.maxLength = 500; note.value = t.note;
        note.placeholder = problems() ? 'Required: what is damaged or missing' : 'Optional'; note.setAttribute('aria-label', 'Note');
        const next = button('Next', () => { t.at = 5; redraw(); }, 'tm-big tm-go');
        const gate = () => { next.disabled = problems() > 0 && t.note.trim().length < 5; };
        note.addEventListener('input', () => { t.note = note.value; gate(); remember(slot, t); });
        body.append(note, next); gate();
      } else {
        step(5, total, 'Sign for ' + unitName(m), () => { t.at = 4; redraw(); });
        const sign = button('Sign and put it on my truck', () => submitTake(), 'tm-big tm-go');
        const ready = () => { sign.disabled = !(t.signature.confirmed && (t.signature.method === 'typed' ? t.signature.typedName.trim() : hasSignatureInk(t.signature))); };
        body.append(createDailySignoff({state: t.signature, actorName: data.me.name, isBusy: () => busy, onChange: ready,
          statementText: 'I have ' + unitName(m) + ' in my hands. I checked it, and I am taking it onto my truck from ' + m.from + '.',
          signatureGroup: 'tm-signature-' + m.id}), sign);
        ready();
      }
    }};
    async function submitTake() {
      const ok = await run('Saving your signature…', async () => {
        if (t.signature.method === 'drawn' && !t.signature.blob) t.signature.blob = await signatureJpeg(t.signature);
        const next = await client.take({move: m.id, checks: t.checks, photos: t.photos, signature: t.signature, note: t.note});
        await removeDraft(slot); return next;
      });
      if (ok && valid()) { flow = null; render(); tell(unitName(m) + ' is on your truck.'); }
    }
    if (saved) redraw(); else render();
    tell('');
  }

  void load();
  return () => { busy = false; close(); };
}

// ------------------------------------------------------------- the big button on the Service home
let mounted = null, owner = '', closePanel = null, scheduled = false, counting = false, lastCount = 0;
// The last answer for this tech. The app draws the Service home twice at sign-in and again on every refresh, and each time
// this button is new. It has to say the same thing at once: on 28 Dec 2026 the new one said nothing for a minute, so
// "Count my truck" was gone, the day started with the inspection, and neither tech was asked to count.
let known = null;
const scope = () => {
  const c = window.TechCheckContext, p = c?.getProfile?.(), id = c?.getSession()?.user?.id;
  if (!id || p?.user_id !== id || p.active !== true || p.archived_at || c.getRole?.() !== 'service' || document.getElementById('appView')?.classList.contains('hidden')) return null;
  return {c, id};
};
function sync() {
  const s = scope(), identity = s ? s.id : '';
  if (owner !== identity) { closePanel?.(); closePanel = null; mounted?.remove(); mounted = null; owner = identity; lastCount = 0; known = null; }
  if (!s) return;
  const target = document.querySelector('#wlSvcHome .wl-service-action-list');
  if (!target) return;
  if (!mounted?.isConnected || mounted.parentElement !== target) {
    mounted?.remove();
    mounted = button('My truck', () => { closePanel?.(); closePanel = openMyTruck(s.c, {onChange: () => { lastCount = 0; void count(); }}); }, 'tm-launch');
    mounted.dataset.cosMyTruck = '';
    mounted.addEventListener('techcheck:truck-task', e => {
      if (!['give', 'take', 'add', 'count'].includes(e.detail) || scope()?.id !== s.id) return;
      closePanel?.();
      closePanel = openMyTruck(s.c, {initialTask:e.detail,onChange:() => { lastCount = 0; void count(); }});
    });
    target.prepend(mounted);
    paintLaunch();
  }
  void count();
}
// What the button says, from the last answer. data-cos-truck-count is what the home and the daily check read: due / no,
// and nothing at all until the first answer (so nobody is sent to the wrong first step while it is still being read).
function paintLaunch() {
  const b = mounted;
  if (!b?.isConnected || known?.id !== owner) return;
  const {due, waiting, short} = known, text = 'My truck' + (due ? ' — count your truck' : waiting ? ' — ' + waiting + ' to sign for' : short ? ' — short ' + short : '');
  if (b.textContent !== text) b.textContent = text;
  b.classList.toggle('tm-launch-alert', waiting > 0 || due);
  if (b.dataset.cosTruckCount !== (due ? 'due' : 'no')) { b.dataset.cosTruckCount = due ? 'due' : 'no'; window.dispatchEvent(new CustomEvent('techcheck:truck-count', {detail: {actor: owner, due}})); }
}
async function count() {
  const s = scope();
  if (!s || !mounted?.isConnected || counting || Date.now() - lastCount < 60000 || document.hidden) return;
  counting = true; lastCount = Date.now();
  try {
    const client = truckClient(s.c);
    const [d, t] = await Promise.all([client.read().catch(() => null), client.countState().catch(() => null)]);
    if (scope()?.id !== s.id || owner !== s.id) return;
    const before = known?.id === s.id ? known : {due: false, waiting: 0, short: 0};
    known = {id: s.id, due: t ? t.needed : before.due,
      waiting: d ? d.coming.length + d.fromIt.length : before.waiting, short: d ? d.kinds.filter(k => k.have < k.required).length : before.short};
    if (!t || !d) lastCount = Date.now() - 45000;                 // a read that failed is tried again in 15 seconds, not 60
    paintLaunch();
  } finally { counting = false; }
}
if (typeof document !== 'undefined') {
  const css = node('link'); css.rel = 'stylesheet'; css.href = new URL('./style.css?v=sniper-2-4-20261228', import.meta.url).href; document.head.append(css);
  const schedule = () => { if (scheduled) return; scheduled = true; queueMicrotask(() => { scheduled = false; sync(); }); };
  new MutationObserver(schedule).observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['class']});
  for (const e of ['techcheck:view-changed', 'techcheck:data-refreshed', 'pageshow', 'online', 'techcheck:ticketfree-return-saved']) window.addEventListener(e, () => { lastCount = 0; schedule(); });
  document.addEventListener('visibilitychange', () => { lastCount = 0; schedule(); });
  setInterval(() => void count(), 60000); schedule();
}
