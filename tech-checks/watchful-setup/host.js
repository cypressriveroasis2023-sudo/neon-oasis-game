// Watchful setup check: proves every camera on a unit sends an event to Watchful before the unit goes live.
// Phone first: one question per screen, big buttons, and a "Do the next step" button so nobody has to hunt.
// Service, IT and the owner do the steps; IT or the owner check Watchful's camera count and sign off.
// The server checks every rule again; nothing here can skip one.
import {deviceDraft, transferJpeg} from '../transfers/client.js';
import {cosIcon, withIcon} from '../cos-look/icons.js';
import {wsClient} from './client.js?v=ws-v2';
import * as M from './model.js?v=ws-v2';
import {teamWatchfulPaused} from './team-visibility.js';
import * as S from './signal-model.js?v=ws-v2';

const node = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
const button = (text, run, cls = 'ws-big') => { const b = node('button', text, cls); b.type = 'button'; b.addEventListener('click', run); return b; };
const first = name => (name || '').split(' ')[0] || name || 'someone';
const KINDS = [['new', 'New install', 'Going out to a site for the first time'],
  ['reinstall', 'Re-install', 'Moved to a new site, or swapped'],
  ['recommission', 'Re-check a unit already out there', 'Bring a unit that is already live up to the standard']];
const RESULT_ICON = {done: '✓', na: '–', waived: '✓', cannot_complete: '!', pending: '○'};

export function openWatchful(context, {onChange = () => {}, start = null, find = ''} = {}) {
  let prefill = String(find || '').trim(); // a unit to look up straight away (from a handoff card)
  const client = wsClient(context);
  const dialog = node('dialog', '', 'ws-dialog'), bar = node('div', '', 'ws-bar'), status = node('p', '', 'ws-status'), body = node('div', '', 'ws-body');
  const back = button('‹', () => goBack(), 'ws-icon'); back.setAttribute('aria-label', 'Back');
  const closeButton = button('✕', () => close(), 'ws-icon'); closeButton.setAttribute('aria-label', 'Close');
  bar.append(back, node('div', 'WATCHFUL SETUP CHECK', 'ws-brand'), closeButton);
  dialog.append(bar, status, body); document.body.append(dialog);
  dialog.addEventListener('click', e => e.stopPropagation());
  let alive = true, busy = false, screen = null, flash = ''; const history = [];
  const valid = () => alive && client.current() && dialog.isConnected;
  const tell = (text, kind = '') => {
    if (!valid()) return;
    status.textContent = text; status.className = 'ws-status' + (kind ? ' ws-' + kind : '');
    status.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    if (kind === 'error') dialog.scrollTop = 0;
  };
  function close() { if (busy && valid()) return; alive = false; dialog.close(); dialog.remove(); }
  dialog.addEventListener('cancel', e => { e.preventDefault(); goBack(); });
  dialog.showModal();

  async function run(label, work) {
    if (busy) return undefined; busy = true; tell(label);
    for (const b of dialog.querySelectorAll('button, input, textarea, select')) b.disabled = true;
    try { const out = await work(); if (!valid()) return undefined; tell(''); if (flash) { tell(flash, 'ok'); flash = ''; } onChange(); return out === undefined || out === null || out === '' ? true : out; }
    catch (e) { tell(e.message, 'error'); return undefined; }
    finally { busy = false; if (valid()) for (const b of dialog.querySelectorAll('button, input, textarea, select')) b.disabled = false; }
  }
  // screens are functions; go() pushes, goBack() pops
  function show(fn) { screen = fn; body.replaceChildren(); dialog.scrollTop = 0; fn(); back.hidden = !history.length; }
  function go(fn) { if (screen) history.push(screen); tell(''); show(fn); }
  function goBack() { if (busy) return; tell(''); const prev = history.pop(); if (prev) show(prev); else close(); }
  // a message that survives the next screen's loading
  function home(message = '') { history.length = 0; flash = message; show(homeScreen); if (message) tell(message, 'ok'); }

  const title = (text, small = '') => { if (small) body.append(node('p', small, 'ws-kicker')); body.append(node('h1', text, 'ws-title')); };
  const note = (text, cls = '') => body.append(node('p', text, 'ws-note ' + cls));
  const card = (cls = '') => { const c = node('section', '', 'ws-card ' + cls); body.append(c); return c; };
  function photoButton(label, onFile, cls = 'ws-big ws-photo') {
    const input = node('input'); input.type = 'file'; input.accept = 'image/*'; input.setAttribute('capture', 'environment'); input.className = 'ws-file';
    input.setAttribute('aria-label', label);
    const wrap = node('label', '', cls); wrap.append(withIcon(node('span', label), 'photo'), input);
    input.addEventListener('change', () => { const f = input.files?.[0]; input.value = ''; if (f) onFile(f); });
    return wrap;
  }
  // r5 §10: every upload says "cover any password, token or IP" and needs the tick before the camera opens
  function coveredPhoto(label, onFile, cls = 'ws-big ws-photo') {
    const box = node('div', '', 'ws-cover');
    const l = node('label', '', 'ws-checkrow ws-cover-tick'); const cb = node('input'); cb.type = 'checkbox';
    l.append(cb, node('span', S.COVER_TICK));
    const btn = photoButton(label, f => onFile(f, true), cls);
    const input = btn.querySelector('input');
    const sync = () => { input.disabled = !cb.checked; btn.classList.toggle('ws-locked', !cb.checked); };
    cb.addEventListener('change', sync); sync();
    box.append(withIcon(node('p', 'Cover any password, token or IP before you take it.', 'ws-warn'), 'warning'), l, btn);
    return box;
  }
  const badge = key => { const a = current?.signal?.assumptions?.[key]; if (!a || a.confirmed) return null; const b = node('span', a.label, 'ws-badge-amber'); b.title = a.text; return b; };
  function thumbs(paths) {
    const row = node('div', '', 'ws-thumbs');
    for (const p of paths.slice(0, 6)) {
      const a = node('a', '', 'ws-thumb'); a.target = '_blank'; a.rel = 'noopener'; a.append(cosIcon('photo', 'cl-inline')); a.setAttribute('aria-label', 'Photo');
      client.photoUrl(p).then(url => { if (!valid()) return; a.href = url; const img = node('img'); img.alt = 'Photo'; img.src = url; a.replaceChildren(img); }).catch(() => {});
      row.append(a);
    }
    return row;
  }
  function textBox(placeholder, value = '', rows = 2, max = 500) {
    const t = node('textarea'); t.rows = rows; t.maxLength = max; t.placeholder = placeholder; t.value = value; t.setAttribute('aria-label', placeholder);
    return t;
  }
  function field(labelText, input) { const l = node('label', '', 'ws-field'); l.append(node('span', labelText), input); return l; }
  function bar_(pct) { const b = node('div', '', 'ws-progress'); const f = node('div'); f.style.width = Math.max(0, Math.min(100, pct)) + '%'; b.append(f); b.setAttribute('role', 'progressbar'); b.setAttribute('aria-valuenow', String(pct)); return b; }

  // ================================================================ home
  let homeData = null, localStart = null, localError = '';
  const localKey = 'watchful-setup:v1:' + client.role + ':' + client.actor;
  // Serialize reads and writes across closing/reopening the panel on this device.
  const queueLocal = (task) => {
    const next = (localQueues.get(localKey) || Promise.resolve()).catch(() => {}).then(task);
    localQueues.set(localKey, next);
    const free = () => { if (localQueues.get(localKey) === next) localQueues.delete(localKey); };
    next.then(free, free);
    return next;
  };
  let localStep = '', equipmentId = '', equipmentDirty = false;
  const loadLocal = key => queueLocal(() => deviceDraft(key)).catch(() => { localError = 'Saved drafts on this device could not be read.'; return null; });
  const saveLocal = () => {
    if (!valid()) return;
    const value = localStep && (start_.query || start_.unit) ? {step:localStep, form:structuredClone(start_)} : null;
    if (value) {
      localStart = value;
      void queueLocal(() => deviceDraft(localKey, value)).catch(localFailed);
    }
    if (equipmentId && draft && equipmentDirty) {
      const key = localKey + ':' + equipmentId, snapshot = structuredClone(draft);
      void queueLocal(() => deviceDraft(key, snapshot)).catch(localFailed);
    }
  };
  function localFailed() {
    localError = 'This device could not save the draft. Keep this screen open and retry.';
    tell(localError, 'error');
  }
  function clearLocal(key) { return queueLocal(() => deviceDraft(key, null, true)).catch(localFailed); }
  function startStep(key) { localStep = key; saveLocal(); }
  function startCameraTest() {
    Object.assign(start_, newStart());
    if (localStart?.step) { Object.assign(start_, localStart.form); localStep = localStart.step; }
    else localStep = 'unit';
    const steps = {unit:findUnitScreen, type:typeScreen, site:siteScreen, kind:kindScreen, ticket:ticketScreen};
    const path = ['unit','type','site','kind','ticket'];
    const desired = localStep;
    go(steps.unit);
    for (const k of path.slice(1, path.indexOf(desired) + 1)) go(steps[k]);
  }
  function homeScreen() {
    title('Watchful setup check');
    note('Every camera has to prove it sends an event to Watchful before a unit goes live. This walks you through it one step at a time.');
    const list = node('div'); body.append(list);
    const paint = d => {
      list.replaceChildren();
      const me = d.me;
      const actions = node('section', '', 'ws-card ws-tools');
      actions.append(withIcon(button(localStart?.step ? 'Resume my job' : 'Start camera test', startCameraTest, 'ws-big ws-go'), 'add'));
      if (localStart?.step) actions.append(button('Discard setup draft', () => go(discardStartScreen), 'ws-small'));
      if (!me.canOffice) {
        actions.append(withIcon(button(localStart?.step ? 'My saved camera jobs' : 'Resume my job', () => { jobsFilter.status = 'open'; go(jobsScreen); }, 'ws-big ws-quietbtn'), 'ticket'));
      }
      list.append(actions);
      if (localError) list.append(node('p', localError, 'ws-bad'));
      const mine = d.open.filter(c => c.status === 'returned');
      for (const c of mine) list.append(checkCard(c, 'Sent back: ' + (c.returnedReason || 'see the steps marked'), 'ws-alert'));
      if (me.canOffice && d.waiting.length) {
        list.append(node('h2', 'Waiting for your office check', 'ws-h2'));
        for (const c of d.waiting) list.append(checkCard(c, 'Sent by ' + (c.techSignedBy || 'the tech') + '. Check Watchful\'s camera count and sign off.', 'ws-alert'));
      }
      const open = d.open.filter(c => c.status !== 'returned');
      if (open.length) { list.append(node('h2', 'In progress', 'ws-h2')); for (const c of open) list.append(checkCard(c)); }
      if (!me.canOffice && d.waiting.length) { list.append(node('h2', 'With the office', 'ws-h2')); for (const c of d.waiting) list.append(checkCard(c)); }
      if (me.canOffice) {
        const tools = node('section', '', 'ws-card ws-tools'); tools.append(node('h2', 'Office'));
        tools.append(withIcon(button('Review and sign off', () => { jobsFilter.status = 'awaiting_office'; go(jobsScreen); }, 'ws-big'), 'ticket'),
          withIcon(button('Daily Signal Check', () => go(dailyScreen), 'ws-big ws-go'), 'watchful'),
          withIcon(button('Imports: InHand, mHelp, Watchful', () => go(importsScreen), 'ws-big'), 'upload'),
          withIcon(button('All Signal Jobs', () => go(jobsScreen), 'ws-big'), 'ticket'),
          withIcon(button('Missed-alarm packets', () => go(packetsScreen), 'ws-big'), 'flag'),
          withIcon(button('Settings and things to confirm', () => go(settingsScreen), 'ws-big ws-quietbtn'), 'warning'));
        list.append(tools);
      }
      if (me.canOffice && d.quiet) {
        const q = d.quiet, bad = q.quiet + q.neverSent;
        const b = button('Quiet cameras' + (bad ? ' — ' + bad + ' need a look' : '') + (q.unknown ? ' · ' + q.unknown + ' unknown' : ''), () => go(quietScreen), 'ws-big ' + (bad ? 'ws-warnbtn' : ''));
        list.append(withIcon(b, 'watchful'));
      }
      if (d.recent.length) {
        const c = node('section', '', 'ws-card ws-quiet'); c.append(node('h2', 'Done and live'));
        for (const r of d.recent) c.append(node('p', '✓ ' + r.unitLabel + ' — signed off by ' + (r.officeSignedBy || 'the office') + ', ' + M.formatCT(r.officeSignedAt)));
        list.append(c);
      }
      if (!d.open.length && !d.waiting.length) list.append(node('p', 'No checks open right now.', 'ws-note'));
    };
    void run('Loading camera tests…', async () => {
      let timeout;
      try {
        const load = client.jobs().then(async jobs => [jobs, await client.home(), await loadLocal(localKey)]);
        const [jobs, readyHome, saved] = await Promise.race([load, new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Camera tests took too long to load.')), 12000);
        })]);
        if (!Array.isArray(jobs) || !readyHome?.me || !Array.isArray(readyHome.open) || !Array.isArray(readyHome.waiting)
          || !Array.isArray(readyHome.recent)) throw new Error('Camera tests returned incomplete data.');
        homeData = readyHome;
        localStart = saved;
        return homeData;
      } finally { clearTimeout(timeout); }
    }).then(ok => {
      if (!valid() || screen !== homeScreen) return;
      if (ok) {
        paint(homeData);
        if (prefill && !localStart?.step) startCameraTest();
      } else {
        list.replaceChildren(node('p', 'Camera tests couldn’t load. Check your connection, then try again.', 'ws-note'),
          button('Try again', () => home(), 'ws-big ws-go'));
        tell('Camera tests aren’t available right now.', 'error');
      }
    });
  }
  function checkCard(c, line = '', cls = '') {
    const box = node('section', '', 'ws-card ' + cls);
    const head = node('div', '', 'ws-row'); head.append(node('h2', c.unitLabel), node('span', c.statusText, 'ws-chip ws-chip-' + c.status));
    box.append(head, node('p', (c.trigger ? S.triggerLabel(c.trigger) + (c.ticket ? ' · mHelp #' + c.ticket : '') + ' · ' : '') + c.unitType + (c.site ? ' · ' + c.site : ''), 'ws-sub'));
    if (c.total) { box.append(bar_(Math.round(100 * (c.done + c.passed) / (c.total + c.cameras)))); box.append(node('p', c.done + ' of ' + c.total + ' steps · ' + c.passed + ' of ' + c.cameras + ' cameras walk-tested', 'ws-sub')); }
    if (line) box.append(node('p', line));
    box.append(button(c.status === 'awaiting_office' && homeData?.me.canOffice ? 'Check it' : 'Open ' + c.unitLabel, () => openCheck(c.id), 'ws-big ws-go'));
    return box;
  }

  // ================================================================ start: unit, type, site, why
  const newStart = () => ({query:'', unit: null, type: '', site: '', trigger: '', ticket: '', positions: []});
  const start_ = newStart();
  function chooseStartUnit(unit) {
    if (start_.unit?.key !== unit.key) Object.assign(start_, newStart(), {query:start_.query});
    start_.unit = unit;
    start_.type ||= unit.suggestedType || '';
    go(typeScreen);
  }
  function discardStartScreen() {
    title('Discard the setup draft?');
    note('This only discards the unfinished setup on this device. It won’t cancel a saved job.');
    body.append(button('Keep my draft', goBack, 'ws-big ws-go'), button('Discard draft', async () => {
      const discarded = await run('Discarding…', () => queueLocal(() => deviceDraft(localKey, null, true)));
      if (!discarded) return;
      localStep = ''; localStart = null; Object.assign(start_, newStart()); home();
    }, 'ws-big'));
  }
  function findUnitScreen() {
    startStep('unit'); title('Which unit?', 'Step 1 of 5');
    const input = node('input'); input.type = 'search'; input.placeholder = 'Type the unit number, like 236 or SS003'; input.className = 'ws-input';
    input.setAttribute('aria-label', 'Unit number'); input.autocomplete = 'off';
    body.append(input);
    const results = node('div'); body.append(results);
    let timer = 0, seq = 0;
    const search = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const q = input.value.trim(), mine = ++seq;
        if (q.length < 2) { results.replaceChildren(node('p', 'Type at least 2 letters or numbers.', 'ws-note')); return; }
        try {
          const found = await client.findUnits(q);
          if (mine !== seq || !valid()) return;
          results.replaceChildren();
          for (const u of found) {
            const b = button('', () => {
              if (u.openCheck) { openCheck(u.openCheck); return; }
              chooseStartUnit(u);
            }, 'ws-big ws-pick');
            b.append(node('strong', u.label), node('span', (u.suggestedType || u.family || '') + (u.openCheck ? ' · check open — continue it' : u.signedOff ? ' · checked before' : ''), 'ws-pick-sub'));
            results.append(b);
          }
          const typed = q.toUpperCase();
          // Not finding a unit is normal for a new or recommissioned one (its cameras are not in COS's camera list yet).
          results.append(node('p', found.length ? 'Not the right one?' : '"' + q + '" is not in the camera list yet. That is normal for a new unit. Tap below to set it up; you pick its cameras on the next screens.', 'ws-note'));
          results.append(button(found.length ? 'Use "' + typed + '" exactly as typed' : 'Set up ' + typed, () => chooseStartUnit({key: typed, label: q, cameras: []}), 'ws-big' + (found.length ? '' : ' ws-go')));
        } catch (e) { if (mine === seq) tell(e.message, 'error'); }
      }, 300);
    };
    input.addEventListener('input', () => { start_.query = input.value; saveLocal(); search(); });
    input.value = prefill || start_.query;
    if (prefill) { start_.query = prefill; prefill = ''; saveLocal(); }
    if (input.value) search();
    setTimeout(() => { if (input.isConnected) input.focus(); }, 50);
  }
  function typeScreen() {
    startStep('type'); title('What kind of unit is ' + start_.unit.label + '?', 'Step 2 of 5');
    if (start_.unit.suggestedType) note('COS has it as a ' + start_.unit.suggestedType + '. Tap it if that is right.');
    const types = homeData?.types || ['Spotter (NVR trailer)', 'Solar Spotter (SS)', 'Helios', 'Ranger', 'Sniper', 'CAM V / RSU', 'Recon II (Reconeyez)', 'Recon (Reconeyez)', 'Wall-E'];
    const ordered = start_.unit.suggestedType ? [start_.unit.suggestedType, ...types.filter(t => t !== start_.unit.suggestedType)] : types;
    for (const t of ordered) body.append(button(t + (t === start_.unit.suggestedType ? '  ✓ COS says' : ''), () => { start_.type = t; go(siteScreen); }, 'ws-big ws-pick' + (t === start_.unit.suggestedType ? ' ws-on' : '')));
  }
  function siteScreen() {
    startStep('site'); title('What site is it at?', 'Step 3 of 5');
    const input = node('input'); input.className = 'ws-input'; input.placeholder = 'Site name, like District West Phase 3'; input.value = start_.site; input.maxLength = 120;
    input.setAttribute('aria-label', 'Site name');
    input.addEventListener('input', () => { start_.site = input.value; saveLocal(); });
    body.append(input, node('p', 'Use the same name the site has in Watchful. Leave it empty if the unit is still in the shop.', 'ws-note'));
    body.append(button('Next', () => { start_.site = input.value.trim(); go(kindScreen); }, 'ws-big ws-go'));
  }
  // r5 §3: why the unit is being touched decides the steps
  function kindScreen() {
    startStep('kind'); title('Why are you touching ' + start_.unit.label + '?', 'Step 4 of 5');
    for (const [k, label, sub, steps] of S.TRIGGERS) {
      const b = button('', () => { start_.trigger = k; start_.positions = []; go(ticketScreen); }, 'ws-big ws-pick');
      b.append(node('strong', label), node('span', sub + ' — ' + steps, 'ws-pick-sub')); body.append(b);
    }
  }
  function ticketScreen() {
    startStep('ticket'); title('The mHelp ticket', 'Step 5 of 5');
    note(S.triggerLabel(start_.trigger) + ' on ' + start_.unit.label + '. Every Signal Job is filed with its mHelp ticket.');
    const t = node('input'); t.className = 'ws-input'; t.inputMode = 'text'; t.placeholder = 'mHelp ticket number, like 48213'; t.maxLength = 20; t.value = start_.ticket;
    t.setAttribute('aria-label', 'mHelp ticket number'); body.append(t);
    t.addEventListener('input', () => { start_.ticket = t.value; saveLocal(); });
    let picks = null;
    if (start_.trigger === 'swap' || start_.trigger === 'change') {
      body.append(node('p', start_.trigger === 'swap' ? 'Which cameras were swapped (or are on the swapped NVR / router)?' : 'Which cameras did the change touch?', 'ws-q'));
      const n = Math.max((start_.unit.cameras || []).length, 4);
      picks = node('div', '', 'ws-picks');
      for (let i = 1; i <= Math.min(n + 2, 16); i++) {
        const cam = (start_.unit.cameras || [])[i - 1];
        const l = node('label', '', 'ws-checkrow'); const cb = node('input'); cb.type = 'checkbox'; cb.value = String(i); cb.checked = start_.positions.includes(i);
        l.append(cb, node('span', 'Camera ' + i + (cam ? ' — ' + cam.name : ''))); picks.append(l);
      }
      picks.addEventListener('change', () => { start_.positions = [...picks.querySelectorAll('input:checked')].map(x => +x.value); saveLocal(); });
      body.append(picks);
    }
    body.append(button('Start the job', () => {
      start_.ticket = t.value.trim();
      if (picks) start_.positions = [...picks.querySelectorAll('input:checked')].map(x => +x.value);
      if (!start_.ticket) return tell('Type the mHelp ticket number first.', 'error');
      if (picks && !start_.positions.length) return tell('Tick at least one camera.', 'error');
      begin();
    }, 'ws-big ws-go'));
  }
  async function begin() {
    const chk = await run('Starting the job…', () => client.signalStart({unit: start_.unit.key, label: start_.unit.label, site: start_.site, type: start_.type,
      trigger: start_.trigger, ticket: start_.ticket, positions: start_.positions}));
    if (!chk) return;
    localStep = ''; localStart = null; await clearLocal(localKey);
    if (!valid()) return;
    history.length = 0; homeData = null;
    if (chk.signal?.trigger === 'pickup') { current = chk; show(overviewScreen); return; }
    if (chk.status === 'draft' || !chk.selection.cameras.length) startEquipment(chk); else { current = chk; show(overviewScreen); }
  }

  // ================================================================ open a check
  let current = null;
  async function openCheck(id) {
    const chk = await run('Opening…', () => client.check(id));
    if (!chk) return;
    current = chk;
    if (chk.status === 'awaiting_office' && chk.canOffice) go(officeScreen);
    else if (chk.signal?.trigger === 'pickup' || ['live', 'closed', 'cancelled'].includes(chk.status)) go(overviewScreen);
    else if (chk.status === 'draft' || !chk.selection.cameras.length) startEquipment(chk);
    else go(overviewScreen);
  }
  const refresh = async () => { current = await client.check(current.id); return current; };

  // ================================================================ equipment
  let draft = null, options = null;
  async function startEquipment(chk) {
    current = chk;
    const unit = start_.unit && start_.unit.key === chk.unitKey ? start_.unit : ((await run('Loading…', () => client.findUnits(chk.unitKey))) || []).find(u => u.key === chk.unitKey) || {key: chk.unitKey, label: chk.unitLabel, cameras: []};
    options = await run('Loading the models…', () => client.options(chk.unitType));
    if (!options) return;
    equipmentId = chk.id;
    const saved = await loadLocal(localKey + ':' + chk.id);
    if (!valid()) return;
    equipmentDirty = Boolean(saved?.cameras?.length);
    draft = equipmentDirty ? saved : M.prefill(unit, options, chk.unitType);
    // COS already says: cameras but no recorder (a standalone Solar Spotter) -> straight to the cameras
    const camerasOnly = options.hasRecorder && !draft.recorderFromCos && (unit.cameras || []).length > 0;
    go(equipmentDirty ? (!draft.noRecorder && !draft.system && !draft.recorder && draft.recorderNotOnFile ? recorderNotOnFileScreen : camerasScreen) : !options.hasRecorder || camerasOnly ? camerasScreen : draft.recorder && draft.recorderFromCos ? recorderScreen : recorderPickScreen);
  }
  function equipChanged() { equipmentDirty = true; saveLocal(); }
  async function keepSetupPhoto(file, apply, redraw) {
    const photo = await run('Preparing photo…', () => transferJpeg(file));
    if (!photo || !valid()) return;
    apply(photo); equipChanged(); show(redraw);
  }
  const noRecorderButton = () => button('This unit has no recorder (cameras only)', () => { draft.noRecorder = true; draft.recorder = null; draft.recorderNotOnFile = '';
    draft.cameras = draft.cameras.map(c => c.role === 'camera_on_nvr_channel' ? {...c, role: 'camera_standalone', model: null} : c); equipChanged(); go(camerasScreen); }, 'ws-big ws-quietbtn');
  function recorderScreen() {
    title('The recorder (NVR)', current.unitLabel);
    const c = card('ws-cos'); c.append(node('p', 'COS has this recorder on file as'), node('div', draft.recorder.model, 'ws-model'));
    body.append(node('p', 'Look at the label on the recorder. Does it say ' + draft.recorder.model + '?', 'ws-q'));
    body.append(button('Yes, the label says ' + draft.recorder.model, () => { draft.noRecorder = false; equipChanged(); go(camerasScreen); }, 'ws-big ws-go'));
    body.append(button('No, it says something else', () => { draft.recorder = null; equipChanged(); go(recorderPickScreen); }, 'ws-big'));
    body.append(noRecorderButton());
  }
  function recorderPickScreen() {
    title('Which recorder model is it?', current.unitLabel);
    note('Read the model off the label on the recorder.');
    for (const m of options.choices.nvr || []) body.append(button(m.model, () => { draft.recorder = m; draft.noRecorder = false; draft.recorderNotOnFile = '';
      draft.cameras = draft.cameras.map(c => c.role === 'camera_standalone' && !c.fromCos ? {...c, role: 'camera_on_nvr_channel', model: null} : c); equipChanged(); go(camerasScreen); }, 'ws-big ws-pick'));
    body.append(button('Not on the list', () => go(recorderNotOnFileScreen), 'ws-big'));
    if (draft.recorderFromCos && !draft.recorder) note('COS has "' + draft.recorderFromCos + '" on file for this unit, which is not on the list. Check the label.');
    body.append(noRecorderButton());
  }
  function recorderNotOnFileScreen() {
    title('Type the recorder model exactly', current.unitLabel);
    note('Type it exactly as printed on the label, then take a photo of the label. The office adds it to the list; until then the general standard is used.');
    const input = node('input'); input.className = 'ws-input'; input.value = draft.recorderNotOnFile || draft.recorderFromCos || ''; input.maxLength = 60; input.placeholder = 'Model on the label';
    input.setAttribute('aria-label', 'Recorder model on the label');
    body.append(input);
    input.addEventListener('input', () => { draft.recorderNotOnFile = input.value; equipChanged(); });
    if (draft.recorderLabelFile) body.append(node('p', '✓ Label photo taken', 'ws-good'));
    body.append(photoButton(draft.recorderLabelFile ? 'Take the label photo again' : 'Take a photo of the label', f => void keepSetupPhoto(f, photo => { draft.recorderLabelFile = photo; draft.recorderLabelPath = null; draft.recorderNotOnFile = input.value; }, recorderNotOnFileScreen)));
    body.append(button('Next', () => { draft.recorderNotOnFile = input.value.trim(); draft.recorder = null; draft.noRecorder = false;
      if (!draft.recorderNotOnFile) return tell('Type the model first.', 'error');
      if (!draft.recorderLabelFile) return tell('Take a photo of the label first.', 'error'); equipChanged(); go(camerasScreen); }, 'ws-big ws-go'));
  }
  const rowChoices = row => {
    const ch = options.choices;
    if (draft.system) return [draft.system];
    if (row.role === 'ip_speaker') return ch.speaker || [];
    if (!draft.noRecorder) return ch.nvr_channel || [];
    return [...(ch.standalone || []), ...(ch.ptz || []), ...(ch.speaker || [])];
  };
  function camerasScreen() {
    title(draft.system ? 'Cameras on ' + current.unitLabel : draft.noRecorder ? 'The cameras' : 'Cameras plugged into the recorder', current.unitLabel);
    if (draft.system) note(draft.system.brand + ': nothing to set on the device here. Never log in to it. Just list the cameras so each one gets a walk test.');
    else note('One row per camera. Check each model against its label. Tap a row to change it.');
    if (options.hasRecorder && draft.noRecorder && !draft.system) body.append(button('This unit has a recorder (NVR)', () => { draft.noRecorder = false; equipChanged(); go(recorderPickScreen); }, 'ws-small ws-quietbtn'));
    draft.cameras.forEach((c, i) => {
      const box = card(c.model ? '' : 'ws-alert');
      const head = node('div', '', 'ws-row'); head.append(node('h2', M.roleWord(c.role) + ' ' + (i + 1)));
      if (draft.cameras.length > 1) head.append(button('Remove', () => { draft.cameras.splice(i, 1); equipChanged(); show(camerasScreen); }, 'ws-small'));
      box.append(head);
      const name = node('input'); name.className = 'ws-input'; name.value = c.name; name.maxLength = 80; name.setAttribute('aria-label', 'Camera ' + (i + 1) + ' name in Watchful');
      name.addEventListener('input', () => { c.name = name.value; equipChanged(); });
      box.append(field('Name (as it shows in Watchful)', name));
      const model = c.model ? c.model.model : c.notOnFile ? c.notOnFile + ' (not on the list' + (c.labelFile ? ', label photo taken' : ', label photo needed') + ')' : 'Pick the model';
      box.append(node('p', 'Model: ' + model + (c.fromCos && c.model ? '  ✓ from COS' : ''), c.model ? 'ws-sub' : 'ws-bad'));
      if (!draft.system) box.append(button(c.model ? 'Change model' : 'Pick the model', () => { rowEdit = i; go(rowModelScreen); }, 'ws-big'));
    });
    if (!draft.system || draft.cameras.length < 8) body.append(button('+ Add a camera', () => {
      const n = draft.cameras.length + 1, role = draft.system ? draft.system.role : draft.noRecorder ? 'camera_standalone' : 'camera_on_nvr_channel';
      draft.cameras.push({position: n, role, model: draft.system || null, notOnFile: '', name: current.unitLabel + (draft.noRecorder || draft.system ? ' Cam ' : ' ch') + n}); equipChanged(); show(camerasScreen);
    }, 'ws-big ws-quietbtn'));
    body.append(button('Next: check the list', () => { try { checkDraft(); go(confirmScreen); } catch (e) { tell(e.message, 'error'); } }, 'ws-big ws-go'));
  }
  // same checks as the save, minus photos still waiting to upload
  function checkDraft() {
    const copy = {...draft, recorderLabelPath: draft.recorderLabelPath || (draft.recorderLabelFile ? 'pending' : null),
      cameras: draft.cameras.map(c => ({...c, labelPath: c.labelPath || (c.labelFile ? 'pending' : null)}))};
    M.selectionPayload(copy);
  }
  let rowEdit = 0;
  function rowModelScreen() {
    const c = draft.cameras[rowEdit];
    title('Which model is ' + (c.name || M.roleWord(c.role) + ' ' + (rowEdit + 1)) + '?', current.unitLabel);
    note('Read it off the label on the camera.');
    for (const m of rowChoices(c)) body.append(button(m.model + (m.role === 'camera_ptz' ? '  (PTZ)' : m.role === 'ip_speaker' ? '  (IP speaker)' : ''),
      () => { c.model = m; c.role = m.role; c.notOnFile = ''; c.labelFile = null; c.labelPath = null; equipChanged(); goBack(); }, 'ws-big ws-pick' + (c.model?.id === m.id ? ' ws-on' : '')));
    body.append(button('Not on the list', () => go(rowNotOnFileScreen), 'ws-big'));
  }
  function rowNotOnFileScreen() {
    const c = draft.cameras[rowEdit];
    title('Type the camera model exactly', c.name);
    note('Type it exactly as printed on the label, then take a photo of the label. The office adds it to the list; until then the general camera standard is used.');
    const input = node('input'); input.className = 'ws-input'; input.value = c.notOnFile || ''; input.maxLength = 60; input.placeholder = 'Model on the label';
    input.setAttribute('aria-label', 'Camera model on the label'); body.append(input);
    const kind = node('select'); kind.className = 'ws-input'; kind.setAttribute('aria-label', 'What kind of camera');
    for (const [v, t] of [['camera_standalone', 'Fixed camera'], ['camera_ptz', 'PTZ camera (moves)'], ['camera_on_nvr_channel', 'Camera on a recorder channel'], ['ip_speaker', 'IP speaker']]) {
      const o = node('option', t); o.value = v; o.selected = c.role === v; kind.append(o);
    }
    body.append(field('What kind is it?', kind));
    input.addEventListener('input', () => { c.notOnFile = input.value; equipChanged(); });
    kind.addEventListener('change', () => { c.role = kind.value; equipChanged(); });
    if (c.labelFile) body.append(node('p', '✓ Label photo taken', 'ws-good'));
    body.append(photoButton(c.labelFile ? 'Take the label photo again' : 'Take a photo of the label', f => void keepSetupPhoto(f, photo => { c.labelFile = photo; c.labelPath = null; c.notOnFile = input.value; c.role = kind.value; }, rowNotOnFileScreen)));
    body.append(button('Save this camera', () => {
      c.notOnFile = input.value.trim(); c.role = kind.value;
      if (!c.notOnFile) return tell('Type the model first.', 'error');
      if (!c.labelFile) return tell('Take a photo of the label first.', 'error');
      c.model = null; equipChanged(); history.pop(); goBack();
    }, 'ws-big ws-go'));
  }
  function confirmScreen() {
    title('Is this right?', current.unitLabel);
    const c = card();
    if (draft.system) c.append(node('p', 'System: ' + draft.system.brand + ' (Watchful side only)'));
    else if (draft.noRecorder) c.append(node('p', 'No recorder: cameras only'));
    else c.append(node('p', 'Recorder: ' + (draft.recorder?.model || draft.recorderNotOnFile + ' (not on the list)')));
    for (const [i, cam] of draft.cameras.entries()) c.append(node('p', (i + 1) + '. ' + cam.name + ' — ' + (cam.model?.model || cam.notOnFile + ' (not on the list)')));
    const n = draft.cameras.filter(x => x.role !== 'ip_speaker').length;
    note('Watchful should end up showing ' + n + ' camera' + (n === 1 ? '' : 's') + ' for this unit. The checklist is built from these models.');
    body.append(button('Yes, build the checklist', async () => {
      const chk = await run('Saving and building the checklist…', () => client.saveSelection(current.id, draft));
      if (!chk) return;
      equipmentDirty = false; const key = localKey + ':' + equipmentId; equipmentId = ''; await clearLocal(key);
      if (!valid()) return;
      current = chk; history.length = 0; show(overviewScreen); tell('Checklist ready. Tap "Do the next step" and follow along.', 'ok');
    }, 'ws-big ws-go'));
    body.append(button('Change something', () => goBack(), 'ws-big'));
  }

  // ================================================================ checklist overview
  function overviewScreen() {
    const chk = current, p = M.progress(chk), next = S.signalNext(chk, M.nextStep(chk)), sg = chk.signal || {};
    const head = node('div', '', 'ws-row'); head.append(node('h1', chk.unitLabel, 'ws-title'), node('span', chk.statusText, 'ws-chip ws-chip-' + chk.status));
    body.append(head);
    if (sg.trigger) body.append(node('p', S.triggerLabel(sg.trigger) + ' · mHelp ticket ' + (sg.ticket || '—') + (sg.scope?.length ? ' · cameras ' + sg.scope.join(', ') : ''), 'ws-job-line'));
    body.append(node('p', chk.unitType + (chk.site ? ' · ' + chk.site : '') + ' · started by ' + chk.startedBy, 'ws-sub'));
    body.append(bar_(p.percent), node('p', p.done + ' of ' + p.total + ' steps done · ' + p.walked + ' of ' + p.cameras + ' cameras walk-tested', 'ws-sub'));
    if (chk.status === 'returned') { const c = card('ws-alert'); c.append(node('h2', 'The office sent this back'), node('p', chk.returnedReason || '')); c.append(node('p', 'Only the steps marked ↩ need doing again. Then walk-test again and send it back.', 'ws-sub')); }
    if (chk.status === 'awaiting_office') card('ws-cos').append(node('p', 'Sent to the office' + (chk.techSignedBy ? ' by ' + chk.techSignedBy : '') + '. IT or the owner checks Watchful\'s camera count and signs off.'));
    if (chk.status === 'live') card('ws-good-card').append(node('p', '✓ Done and live. Signed off by ' + chk.officeSignedBy + ', ' + M.formatCT(chk.officeSignedAt) + '.'));
    if (chk.status === 'closed') card('ws-good-card').append(node('p', '✓ Pickup closed by ' + chk.officeSignedBy + ', ' + M.formatCT(chk.officeSignedAt) + '.'));
    if (M.allItems(chk).some(i => i.standardStatus === 'UNCONFIRMED') && chk.notices?.standard_unconfirmed) {
      const d = node('details', '', 'ws-amber'); d.append(withIcon(node('summary', 'Some settings are not confirmed yet — tap to read why'), 'warning'), node('p', chk.notices.standard_unconfirmed.body));
      d.append(node('p', 'Do them anyway; they count. The walk test is what proves the camera works.')); body.append(d);
    }
    const nextLabel = {equipment: 'Pick the equipment', item: 'Do the next step', walk: 'Walk test the cameras', submit: 'Send it to the office', stuck: 'A step needs the owner',
      blocked: 'See what is left', office: 'Check it and sign off', rec: 'Step 7: check recording on ' + (next.camera?.name || 'the next camera'),
      site: next.key === 'removed_in_watchful' ? 'Record the removal in Watchful' : 'Record that the old site is clear', waiting: '', done: '', cancelled: ''}[next.kind];
    if (nextLabel) body.append(button('▶ ' + nextLabel, () => doNext(), 'ws-big ws-go ws-next'));
    // r5 records: step 7 per camera, the Move / Pickup screenshot
    const recCams = S.camerasNeeding(chk, 7);
    if (recCams.length || sg.trigger === 'move' || sg.trigger === 'pickup') {
      const r = card(); r.append(node('h2', sg.trigger === 'pickup' ? 'Pickup' : 'Step 7 and site records'));
      if (sg.trigger === 'move' || sg.trigger === 'pickup') {
        const key = sg.trigger === 'move' ? 'old_site_cleared' : 'removed_in_watchful', last = S.latestStep(chk, key);
        r.append(node('p', (last?.result === 'pass' ? '✓ ' : '○ ') + (sg.trigger === 'move' ? 'The old site in Watchful no longer lists this unit' : 'Unit disarmed / removed in Watchful')
          + (last ? ' — ' + last.by + ', ' + M.formatCT(last.at) : ''), last?.result === 'pass' ? 'ws-good' : ''));
        if (sg.trigger === 'pickup' && badge('pickup_who_removes')) r.append(badge('pickup_who_removes'));
        if (chk.canEdit) r.append(button(last ? 'Record it again' : 'Record it', () => { siteKey = key; go(siteProofScreen); }, 'ws-big'));
      }
      for (const c of recCams) {
        const last = S.latestStep(chk, 'rec_playback', c.id);
        const row = node('div', '', 'ws-cam ' + (last?.result === 'pass' ? 'ws-cam-pass' : last ? 'ws-cam-fail' : ''));
        row.append(node('strong', 'Step 7 · ' + c.name), node('span', last ? ({pass: '✓ Recording 24/7, playback OK', fail: '✗ Failed', cant_check: '! Can\'t check'}[last.result]) + ' — ' + last.by + ', ' + M.formatCT(last.at) : 'Not done yet', 'ws-sub'));
        if (chk.canEdit) row.append(button(last ? 'Record step 7 again' : 'Record step 7', () => { recCam = c.id; go(recScreen); }, 'ws-big' + (last ? '' : ' ws-go')));
        r.append(row);
      }
    }
    for (const s of chk.sections) {
      const d = node('details', '', 'ws-section'); const items = s.items, open = items.filter(i => i.result === 'pending' && i.standardStatus !== 'PLACEHOLDER').length;
      // open only where the next step is (or every section that has a step sent back)
      d.open = chk.status === 'returned' ? items.some(i => i.reopened && i.result === 'pending')
        : (next.kind === 'item' || next.kind === 'stuck') ? items.some(i => i.id === next.item.id) : false;
      d.append(node('summary', s.title + (open ? ' — ' + open + ' to do' : ' — done ✓')));
      for (const it of items) {
        const row = button('', () => { itemId = it.id; go(itemScreen); }, 'ws-item ws-item-' + (it.standardStatus === 'PLACEHOLDER' ? 'grey' : it.result) + (it.reopened ? ' ws-reopened' : ''));
        const stepNo = sg.itemSteps?.[it.id];
        row.append(node('span', it.standardStatus === 'PLACEHOLDER' ? '·' : it.reopened && it.result === 'pending' ? '↩' : RESULT_ICON[it.result], 'ws-item-icon'),
          node('span', (stepNo ? 'Step ' + stepNo + ' · ' : '') + it.title + (it.value ? ': ' + it.value : ''), 'ws-item-title'),
          node('span', M.photoNeeded(chk, it) ? 'photo needed' : it.standardStatus === 'PLACEHOLDER' ? 'pending standard' : it.standardStatus === 'UNCONFIRMED' ? 'unconfirmed' : '', 'ws-item-tag'));
        d.append(row);
      }
      body.append(d);
    }
    if (chk.selection.cameras.some(c => c.walk)) {
      const w = card(); w.append(node('h2', 'Steps 8–9: walk test in Watchful'));
      for (const c of chk.selection.cameras.filter(c => c.walk)) w.append(node('p', (c.walk.passed ? '✓ ' : c.walk.waived ? '✓ waived — ' : '○ ') + c.name + (c.walk.failed ? ' (' + c.walk.failed + ' tries with no event)' : '')));
      for (const c of chk.selection.cameras.filter(c => c.outOfScope)) w.append(node('p', '– ' + c.name + ': not part of this ' + S.triggerLabel(sg.trigger) + ' job', 'ws-sub'));
      if (chk.canEdit) w.append(button('Open the walk test', () => go(walkScreen), 'ws-big'));
    }
    if (chk.canEdit && chk.blockers.length) {
      const d = node('details', '', 'ws-section'); d.append(node('summary', 'What is left before it can go to the office (' + chk.blockers.length + ')'));
      for (const b of chk.blockers) d.append(node('p', '• ' + b, 'ws-sub'));
      body.append(d);
    }
    const me = chk.me;
    body.append(withIcon(button('Job PDF', () => go(reportScreen), 'ws-big ws-quietbtn'), 'ticket'));
    if (['draft', 'in_progress', 'returned', 'awaiting_office'].includes(chk.status) && me.canTech) {
      body.append(button('Cancel this check', () => go(cancelScreen), 'ws-small ws-quietbtn'));
    }
  }
  function doNext() {
    const next = S.signalNext(current, M.nextStep(current));
    if (next.kind === 'rec') { recCam = next.camera.id; return go(recScreen); }
    if (next.kind === 'site') { siteKey = next.key; return go(siteProofScreen); }
    if (next.kind === 'equipment') return startEquipment(current);
    if (next.kind === 'item' || next.kind === 'stuck') { itemId = next.item.id; return go(itemScreen); }
    if (next.kind === 'walk') return go(walkScreen);
    if (next.kind === 'submit' || next.kind === 'blocked') return go(submitScreen);
    if (next.kind === 'office') return go(officeScreen);
  }
  function cancelScreen() {
    title('Cancel the check on ' + current.unitLabel + '?');
    note('Everything done so far is kept in the history. The unit is not changed anywhere.');
    const why = textBox('Why? For example: unit went back to the shop'); body.append(why);
    body.append(button('Yes, cancel it', async () => { if (await run('Cancelling…', () => client.cancel(current.id, why.value))) home('Cancelled.'); }, 'ws-big ws-stop'));
  }

  // ================================================================ one step
  let itemId = null;
  function itemScreen() {
    const chk = current, it = M.allItems(chk).find(i => i.id === itemId);
    if (!it) return home();
    const can = M.editable(chk, it);
    const stepNo = chk.signal?.itemSteps?.[it.id];
    title(it.title, (stepNo ? 'Step ' + stepNo + ' · ' : '') + it.section + ' · ' + it.code);
    if (stepNo === 5 && badge('watchful_email_values')) { const b = node('p', '', 'ws-sub'); b.append(badge('watchful_email_values'), node('span', ' Watchful\'s email values are our 11/18 standard, not yet confirmed in writing by Watchful.')); body.append(b); }
    if ((stepNo === 3 || stepNo === 4) && badge('model_event_rule')) { const b = node('p', '', 'ws-sub'); b.append(badge('model_event_rule'), node('span', ' Proven only on some models: the walk test is the real proof.')); body.append(b); }
    if (it.standardStatus === 'PLACEHOLDER') {
      card('ws-grey').append(node('p', 'Pending standard. Nothing to do here yet: this step is filled in once the Watchful event check is confirmed.'));
      body.append(button('Next', () => advance(), 'ws-big ws-go')); return;
    }
    const st = card('ws-standard'); st.append(node('p', 'What it should be', 'ws-kicker'), node('p', it.standard || '', 'ws-std'));
    if (it.standardStatus === 'UNCONFIRMED') st.append(node('span', 'Standard unconfirmed', 'ws-badge-amber'));
    if (it.instructions) note(it.instructions, it.evidence === 'never' ? 'ws-bad' : '');
    if (it.help) { const d = node('details', '', 'ws-help'); d.append(node('summary', 'What working units have'), node('p', it.help)); body.append(d); }
    if (it.reopened && it.returnedNote) card('ws-alert').append(node('p', 'Office: ' + it.returnedNote));
    if (it.result !== 'pending') {
      const what = {done: 'Done', na: 'Doesn\'t apply', cannot_complete: 'Can\'t do it', waived: 'Waived by the owner'}[it.result];
      card('ws-cos').append(node('p', what + (it.value ? ': ' + it.value : '') + (it.doneBy ? ' — ' + it.doneBy + ', ' + M.formatCT(it.doneAt) : '') + (it.reason ? '. Why: ' + it.reason : '') + (it.waivedReason ? '. Owner: ' + it.waivedReason : '')));
    }
    const noteBox = textBox('Note (optional)', it.note || '');
    if (can) {
      if (it.valueType !== 'none' && it.options?.length) {
        body.append(node('p', it.valueType === 'hours' ? 'What is the arming schedule set to?' : 'What is it set to?', 'ws-q'));
        for (const o of it.options) body.append(button(o, () => save('done', {value: o}), 'ws-big ws-pick' + (it.value === o ? ' ws-on' : '')));
      } else body.append(button(it.result === 'done' ? '✓ Done (tap to save again)' : '✓ Done — it is set like this', () => save('done'), 'ws-big ws-go'));
    }
    if (it.evidence === 'never') body.append(withIcon(node('p', 'Do not photograph this field.', 'ws-bad ws-q'), 'noPhoto'));
    else if (it.evidence !== 'optional' || it.photos.length) {
      const need = M.photoNeeded(chk, it);
      const covered = it.evidence === 'required' && !it.photos.length && it.result === 'done' && !need;
      body.append(node('p', it.evidence === 'required' ? (covered ? 'Photo: covered by the same screenshot on another step' : 'Photo needed') : 'Photo (recommended)', 'ws-q'));
      if (it.photos.length) body.append(thumbs(it.photos.map(p => p.path)));
      if (can) {
        body.append(coveredPhoto(it.photos.length ? 'Add another photo' : 'Take the photo', async (f, covered) => {
          const out = await run('Uploading the photo…', () => client.signalPhoto(chk.id, it.id, f, covered));
          if (out) { current = out; show(itemScreen); tell('Photo saved.', 'ok'); if (it.result === 'done') setTimeout(() => valid() && screen === itemScreen && advance(), 700); }
        }));
      }
    }
    if (can) {
      body.append(field('Note', noteBox));
      const more = node('details', '', 'ws-help'); more.append(node('summary', 'Doesn\'t apply, or can\'t do it?'));
      const why = textBox('Why? (needed)');
      more.append(why, button('Doesn\'t apply here', () => save('na', {reason: why.value}), 'ws-big'), button('I can\'t do it', () => save('cannot_complete', {reason: why.value}), 'ws-big ws-stop'));
      if (it.result !== 'pending') more.append(button('Undo — mark it not done', () => save('pending'), 'ws-small'));
      body.append(more);
    }
    if (chk.me.isOwner && it.result === 'cannot_complete') {
      const w = textBox('Owner: why is it OK to waive this?'); body.append(w);
      body.append(button('Waive this step (owner)', async () => { const out = await run('Saving…', () => client.waiveItem(it.id, w.value)); if (out) { current = out; show(itemScreen); } }, 'ws-big ws-stop'));
    }
    body.append(button('Back to the list', () => { history.length = 0; show(overviewScreen); }, 'ws-small'));
    async function save(result, {value = null, reason = null} = {}) {
      const out = await run('Saving…', () => client.setItem(it.id, result, {value, reason, note: noteBox.value || null}));
      if (!out) return;
      current = out;
      const fresh = M.allItems(current).find(i => i.id === it.id);
      if (result === 'done' && fresh && M.photoNeeded(current, fresh)) { show(itemScreen); tell('Saved. Now take the photo.', 'ok'); return; }
      tell('Saved.', 'ok'); advance();
    }
  }
  function advance() {
    const next = S.signalNext(current, M.nextStep(current));
    history.length = 0; screen = overviewScreen;
    if (next.kind === 'item' && next.item.id !== itemId) { itemId = next.item.id; history.push(overviewScreen); show(itemScreen); }
    else if (next.kind === 'rec') { recCam = next.camera.id; history.push(overviewScreen); show(recScreen); tell('Checklist steps done. Now step 7: recording.', 'ok'); }
    else if (next.kind === 'site') { siteKey = next.key; history.push(overviewScreen); show(siteProofScreen); }
    else if (next.kind === 'walk') { history.push(overviewScreen); show(walkScreen); tell('All steps done. Now the walk test.', 'ok'); }
    else if (next.kind === 'submit') { history.push(overviewScreen); show(submitScreen); }
    else show(overviewScreen);
  }

  // ================================================================ walk test
  function walkScreen() {
    const chk = current, cams = chk.selection.cameras.filter(c => c.walk), tm = chk.testMode;
    title('Walk test', chk.unitLabel);
    note('This proves each camera really sends an event to Watchful. Settings alone are not proof.');
    const s1 = card(tm.on ? 'ws-good-card' : ''); s1.append(node('h2', '1. Put the site in Test mode in Watchful'));
    if (tm.on) s1.append(node('p', '✓ Test mode on — ' + tm.onBy + ', ' + M.formatCT(tm.onAt)));
    else if (chk.canEdit) {
      s1.append(node('p', 'So test events don\'t page the monitoring center. Then screenshot Watchful showing Test mode is on.'));
      if (badge('test_mode_not_worked')) { const b = node('p', '', 'ws-sub'); b.append(badge('test_mode_not_worked'), node('span', ' Test mode keeping alerts from the monitoring center is not confirmed with Watchful / Becklar yet.')); s1.append(b); }
      s1.append(coveredPhoto('Screenshot: Test mode is ON', async (f, covered) => { const out = await run('Saving…', () => client.signalTestMode(chk.id, true, f, covered)); if (out) { current = out; show(walkScreen); tell('Test mode recorded. Now walk each camera.', 'ok'); } }));
    }
    const s2 = card(); s2.append(node('h2', '2. Walk in front of each camera'));
    for (const c of cams) {
      const row = node('div', '', 'ws-cam ' + (c.walk.passed ? 'ws-cam-pass' : c.walk.waived ? 'ws-cam-pass' : c.walk.failed ? 'ws-cam-fail' : ''));
      row.append(node('strong', c.name), node('span', c.walk.passed ? '✓ Watchful got it' : c.walk.waived ? '✓ Waived by the owner: ' + (c.walk.waivedReason || '') : c.walk.failed ? c.walk.failed + ' tries, no event yet' : 'Not tested yet', 'ws-sub'));
      if (!c.walk.passed && !c.walk.waived && chk.canEdit) row.append(button(tm.on ? 'Test ' + c.name : 'Turn on Test mode first', () => { camId = c.id; go(cameraWalkScreen); }, 'ws-big' + (tm.on ? ' ws-go' : '')));
      if (!c.walk.passed && !c.walk.waived && chk.me.isOwner) row.append(button('Owner: waive this camera', () => { camId = c.id; go(waiveWalkScreen); }, 'ws-small'));
      s2.append(row);
    }
    const allPassed = cams.every(c => c.walk.passed || c.walk.waived);
    const s3 = card(allPassed && tm.everOn && !tm.on ? 'ws-good-card' : ''); s3.append(node('h2', '3. Take Watchful out of Test mode'));
    if (tm.everOn && !tm.on) s3.append(node('p', '✓ Test mode off' + (tm.offAt ? ', ' + M.formatCT(tm.offAt) : '')));
    else if (tm.on && allPassed && chk.canEdit) s3.append(coveredPhoto('Screenshot: Test mode is OFF', async (f, covered) => { const out = await run('Saving…', () => client.signalTestMode(chk.id, false, f, covered)); if (out) { current = out; history.length = 0; screen = overviewScreen; history.push(overviewScreen); show(submitScreen); } }));
    else s3.append(node('p', tm.on ? 'Do this after every camera has passed.' : 'After the cameras pass.', 'ws-sub'));
  }
  let camId = null;
  function cameraWalkScreen() {
    const c = current.selection.cameras.find(x => x.id === camId);
    title('Walk test: ' + c.name, current.unitLabel);
    const mins = current.signal?.walkWindowMin || 5;
    const how = card(); how.append(node('p', '1. Walk into this camera\'s view — inside its intrusion area.'), node('p', '2. In Watchful, watch for an alert with a picture on ' + c.name + '. Give it up to ' + mins + ' minutes.'));
    if (badge('walk_window')) how.append(badge('walk_window'));
    // S4: the walk-test window timer (screen only; the alert time itself is what is saved)
    const clock = node('p', '', 'ws-timer'); how.append(clock);
    let left = 0, tick = 0;
    how.append(button('Start the ' + mins + '-minute timer', () => {
      clearInterval(tick); left = mins * 60;
      const paint = () => { if (!valid() || !clock.isConnected) return clearInterval(tick); clock.textContent = left > 0 ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + ' left' : 'Time is up: if no alert came, record "Nothing".'; left--; if (left < -1) clearInterval(tick); };
      paint(); tick = setInterval(paint, 1000);
    }, 'ws-small'));
    if (c.walk.checkSettings) {
      const w = card('ws-alert'); w.append(node('h2', '3 tries with no event'), node('p', 'Check this camera\'s settings against the checklist before trying again.'));
      w.append(node('p', 'This camera is "Not reaching Watchful". Go back over steps 3–5 for it (event rule, Email ticked, mail settings).'));
      w.append(button('Show this camera\'s steps 3–5', () => { const it = M.allItems(current).find(i => i.cameraId === c.id && [3, 4, 5].includes(current.signal?.itemSteps?.[i.id])) || M.allItems(current).find(i => i.cameraId === c.id && /^[NC][1-4]$/.test(i.code)) || M.allItems(current).find(i => i.cameraId === c.id); if (it) { itemId = it.id; go(itemScreen); } }, 'ws-big'));
      const log = S.latestStep(current, 'event_log', c.id);
      w.append(node('p', log ? '✓ Event log saved — ' + log.by + ', ' + M.formatCT(log.at) : 'Save the camera / NVR event log for the test time: a screenshot showing the event and whether the email was sent. Watchful needs it to trace this.', log ? 'ws-good' : 'ws-q'));
      w.append(coveredPhoto(log ? 'Add another event-log screenshot' : 'Screenshot the event log', async (f, covered) => {
        const out = await run('Saving…', () => client.signalStep(current.id, c.id, 'event_log', 'fail', f, covered, 'Event log after failed walk tests'));
        if (out) { current = out; show(cameraWalkScreen); tell('Event log saved. James decides whether to send Watchful a miss report.', 'ok'); }
      }));
    }
    body.append(button('✓ Watchful got the event', () => go(eventTimeScreen), 'ws-big ws-go'));
    body.append(button('✗ Nothing after ' + mins + ' minutes', async () => {
      const out = await run('Saving the try…', () => client.signalWalk(current.id, c.id, false, null, null, false, null, false));
      if (out) { current = out; show(cameraWalkScreen); tell('Saved. Try again — every try is kept.', 'ok'); }
    }, 'ws-big ws-stop'));
    if (c.walk.attempts.length) {
      const d = node('details', '', 'ws-help'); d.append(node('summary', 'Tries so far (' + c.walk.attempts.length + ')'));
      const ids = Object.fromEntries((current.signal?.walk?.[c.id]?.alerts || []).map(a => [a.no, a.alertId]));
      for (const a of c.walk.attempts) d.append(node('p', '#' + a.no + ' ' + (a.received ? '✓ alert ' + (ids[a.no] || '(no alert ID)') + ' at ' + M.formatCT(a.eventTime) : '✗ no alert') + ' — ' + a.by + ', ' + M.formatCT(a.at)));
      body.append(d);
    }
  }
  function eventTimeScreen() {
    const c = current.selection.cameras.find(x => x.id === camId), now = M.ctNowInputs();
    title('The alert in Watchful', c.name);
    note('Copy the alert ID and the time from the Watchful alert for ' + c.name + ' (Central time).');
    const aid = node('input'); aid.className = 'ws-input'; aid.placeholder = 'Alert ID, like A-5489909'; aid.maxLength = 12; aid.autocapitalize = 'characters'; aid.setAttribute('aria-label', 'Alert ID');
    body.append(field('Alert ID (step 8)', aid));
    const date = node('input'); date.type = 'date'; date.value = now.date; date.className = 'ws-input'; date.setAttribute('aria-label', 'Event date');
    const time = node('input'); time.type = 'time'; time.value = now.time; time.className = 'ws-input'; time.setAttribute('aria-label', 'Event time');
    body.append(field('Date', date), field('Time', time));
    const nl = node('label', '', 'ws-checkrow ws-step9'); const names = node('input'); names.type = 'checkbox';
    nl.append(names, node('span', 'Step 9: the alert names this unit and this camera — not another camera, not "unnamed"')); body.append(nl);
    body.append(node('p', 'Then screenshot the Watchful alert so it shows the picture, the time and the camera name.', 'ws-q'));
    body.append(coveredPhoto('Screenshot the alert and save', async (f, covered) => {
      let iso; try { iso = M.ctToIso(date.value, time.value); } catch (e) { tell(e.message, 'error'); return; }
      if (!/^A-?\d{1,9}$/i.test(aid.value.trim())) return tell('Type the alert ID first, like A-5489909.', 'error');
      if (!names.checked) return tell('Tick step 9 first. If the alert names another camera or "unnamed", go back and record "Nothing", then fix the name.', 'error');
      const out = await run('Saving…', () => client.signalWalk(current.id, c.id, true, iso, f, covered, aid.value.trim(), true));
      if (!out) return;
      current = out; history.pop(); history.pop(); show(walkScreen); tell('✓ ' + c.name + ' passed.', 'ok');
    }, 'ws-big ws-photo ws-go'));
  }
  function waiveWalkScreen() {
    const c = current.selection.cameras.find(x => x.id === camId);
    title('Waive the walk test for ' + c.name + '?');
    note('Only for a camera that cannot be tested now, like one physically missing and on order. The camera stays flagged "walk test waived" until it passes.');
    const why = textBox('Why? (needed)'); body.append(why);
    body.append(button('Waive it', async () => { const out = await run('Saving…', () => client.waiveWalk(c.id, why.value)); if (out) { current = out; goBack(); } }, 'ws-big ws-stop'));
  }

  // ================================================================ send to the office
  function submitScreen() {
    const chk = current;
    title('Send it to the office', chk.unitLabel);
    if (chk.blockers.length) {
      const c = card('ws-alert'); c.append(node('h2', chk.blockers.length + ' thing' + (chk.blockers.length === 1 ? '' : 's') + ' left'));
      for (const b of chk.blockers) c.append(node('p', '• ' + b));
      body.append(button('▶ Do the next one', () => { history.length = 0; screen = overviewScreen; doNext(); }, 'ws-big ws-go'));
      return;
    }
    card('ws-good-card').append(node('p', '✓ Every step is done and every camera passed the walk test.'));
    note('The office (IT or the owner) checks that Watchful shows every camera sending events, then signs it off. After you send it, it is locked for you.');
    body.append(button('Send to the office', async () => {
      const out = await run('Sending…', () => client.submit(chk.id));
      if (out) { current = out; home('Sent to the office. Thanks!'); }
    }, 'ws-big ws-go'));
  }

  // ================================================================ office check
  function officeScreen() {
    const chk = current, count = chk.selection.cameras.filter(c => !c.isSpeaker).length, sg = chk.signal || {};
    title('Office check: ' + chk.unitLabel, chk.unitType + (chk.site ? ' · ' + chk.site : ''));
    if (sg.trigger) body.append(node('p', S.triggerLabel(sg.trigger) + ' · mHelp ticket ' + (sg.ticket || '—'), 'ws-job-line'));
    const s = card(); s.append(node('p', 'Sent by ' + (chk.techSignedBy || 'the tech') + '.'));
    if (chk.selection.cameras.some(c => c.walk)) s.append(node('p', 'Walk tests (steps 8–9):'));
    for (const c of chk.selection.cameras.filter(c => c.walk)) {
      const last = c.walk.attempts.filter(a => a.received).pop();
      const id = (sg.walk?.[c.id]?.alerts || []).filter(a => a.alertId).pop()?.alertId;
      const row = node('div', '', 'ws-cam ws-cam-pass'); row.append(node('strong', c.name), node('span', c.walk.waived ? 'Waived: ' + (c.walk.waivedReason || '') : '✓ alert ' + (id || '?') + ' at ' + M.formatCT(last?.eventTime) + ' · names this camera', 'ws-sub'));
      if (last?.photo) row.append(thumbs([last.photo])); s.append(row);
    }
    for (const c of S.camerasNeeding(chk, 7)) {
      const last = S.latestStep(chk, 'rec_playback', c.id);
      s.append(node('p', (last?.result === 'pass' ? '✓ ' : '✗ ') + 'Step 7 · ' + c.name + (last ? ': ' + last.result.replace('_', ' ') + ' — ' + last.by : ': not done')));
    }
    // §5.3: the office opens every proof and confirms no token, password or full IP is visible
    const ev = sg.evidence || [];
    const r = card(ev.some(e => !e.officeOk) ? 'ws-alert' : 'ws-good-card');
    const left = ev.filter(e => !e.officeOk);
    r.append(node('h2', 'Check every photo: ' + (ev.length - left.length) + ' of ' + ev.length + ' checked'));
    r.append(node('p', 'Open each one. If a token, password or full IP shows, send the job back. Unchecked photos block sign-off and stay out of the job PDF.', 'ws-sub'));
    for (const e of ev) {
      const row = node('div', '', 'ws-proof ' + (e.officeOk ? 'ws-cam-pass' : ''));
      row.append(thumbs([e.path]), node('span', e.kind.replace('_', ' ') + ' · ' + e.by + ', ' + M.formatCT(e.at) + (e.covered ? ' · tech ticked "covered"' : ' · no "covered" tick'), 'ws-sub'));
      if (e.officeOk) row.append(node('span', '✓ checked by ' + e.officeOkBy, 'ws-good'));
      else row.append(button('✓ No token, password or full IP', async () => { const out = await run('Saving…', () => client.redactionOk(chk.id, [e.id])); if (out) { current = out; show(officeScreen); } }, 'ws-small'));
      r.append(row);
    }
    if (left.length > 1) r.append(button('✓ I opened all ' + left.length + ': none shows a token, password or full IP', async () => {
      const out = await run('Saving…', () => client.redactionOk(chk.id, left.map(e => e.id))); if (out) { current = out; show(officeScreen); } }, 'ws-big'));
    const notOnFile = chk.selection.cameras.filter(c => !c.modelId);
    if (notOnFile.length || chk.selection.recorderNotOnFile) {
      const w = card('ws-alert'); w.append(node('h2', 'Model not on file'), node('p', 'The owner has to match these to a model before sign-off.'));
      if (chk.selection.recorderNotOnFile) w.append(node('p', 'Recorder: ' + chk.selection.recorderNotOnFile));
      for (const c of notOnFile) { w.append(node('p', c.name + ': ' + c.notOnFile)); if (c.labelPhoto) w.append(thumbs([c.labelPhoto])); }
      if (chk.me.isOwner) w.append(button('Match the models (owner)', () => go(mapModelsScreen), 'ws-big'));
    }
    body.append(button('Look through every step and photo', () => go(overviewScreen), 'ws-big'));
    if (sg.trigger === 'pickup') {
      body.append(button('Close the pickup', async () => { const out = await run('Closing…', () => client.closePickup(chk.id)); if (out) { current = out; home('✓ Pickup of ' + chk.unitLabel + ' closed.'); } }, 'ws-big ws-go'));
      body.append(button('Send it back to the tech', () => go(sendBackScreen), 'ws-big ws-stop'));
      return;
    }
    const q = card('ws-standard');
    q.append(node('h2', 'Watchful\'s camera count'), node('p', 'In Watchful, open the site overview card. What does "Cameras sending events" say for this unit? If the site has other units, use this unit\'s numbers from Components → Feeds.'));
    q.append(node('p', 'COS has ' + count + ' camera' + (count === 1 ? '' : 's') + ' on this unit (speakers not counted). Both numbers must be ' + count + '.', 'ws-q'));
    const x = node('input'); x.type = 'number'; x.inputMode = 'numeric'; x.min = '0'; x.className = 'ws-input ws-num'; x.setAttribute('aria-label', 'Cameras sending events');
    const y = node('input'); y.type = 'number'; y.inputMode = 'numeric'; y.min = '0'; y.className = 'ws-input ws-num'; y.setAttribute('aria-label', 'Cameras in Watchful');
    const pair = node('div', '', 'ws-pair'); pair.append(x, node('span', 'of', 'ws-of'), y); q.append(pair);
    let shot = null, shotCovered = false;
    const shotState = node('p', '', 'ws-sub'); q.append(shotState);
    q.append(coveredPhoto('Screenshot of that card', (f, covered) => { shot = f; shotCovered = covered; shotState.textContent = '✓ Screenshot ready'; }));
    let override = null;
    if (chk.iAmTechSigner) {
      if (chk.me.isOwner) { override = textBox('You did the tech steps too. Owner: why is it OK to sign off yourself? (needed)'); q.append(override); }
      else q.append(node('p', 'You did the tech steps, so someone else has to do the office check.', 'ws-bad'));
    }
    q.append(button('Sign off — the unit is live', async () => {
      const xi = parseInt(x.value, 10), yi = parseInt(y.value, 10);
      if (!Number.isFinite(xi) || !Number.isFinite(yi)) return tell('Enter both numbers from Watchful.', 'error');
      if (xi !== yi || yi !== count) return tell('The numbers don\'t match (' + xi + ' of ' + yi + ', COS has ' + count + '). Send it back to the tech and say what is wrong: a camera missing in Watchful, an extra feed, or a camera not sending.', 'error');
      if (!shot) return tell('Take the screenshot of the card first.', 'error');
      if (left.length) return tell('Check every photo first (' + left.length + ' left).', 'error');
      const out = await run('Signing off…', () => client.signalSignOff(chk.id, xi, yi, shot, shotCovered, override?.value));
      if (out) { current = out; home('✓ ' + chk.unitLabel + ' is signed off and live.'); }
    }, 'ws-big ws-go'));
    body.append(button('Send it back to the tech', () => go(sendBackScreen), 'ws-big ws-stop'));
  }
  function sendBackScreen() {
    const chk = current;
    title('Send it back', chk.unitLabel);
    note('Pick the steps the tech has to redo. Only those open up again; then they walk-test again.');
    const picked = new Set();
    for (const s of chk.sections) {
      const d = node('details', '', 'ws-section'); d.append(node('summary', s.title));
      for (const it of s.items.filter(i => i.standardStatus !== 'PLACEHOLDER')) {
        const l = node('label', '', 'ws-checkrow'); const cb = node('input'); cb.type = 'checkbox';
        cb.addEventListener('change', () => cb.checked ? picked.add(it.id) : picked.delete(it.id));
        l.append(cb, node('span', it.title + (it.value ? ': ' + it.value : ''))); d.append(l);
      }
      body.append(d);
    }
    const why = textBox('What is wrong? The tech sees this. (needed)', '', 3); body.append(why);
    body.append(button('Send it back', async () => {
      const out = await run('Sending back…', () => client.sendBack(chk.id, why.value, [...picked]));
      if (out) { current = out; home('Sent back to ' + first(chk.techSignedBy) + '.'); }
    }, 'ws-big ws-stop'));
  }
  let mapOptions = null;
  async function mapModelsScreen() {
    const chk = current;
    title('Match the models', chk.unitLabel);
    if (!mapOptions) { mapOptions = await run('Loading…', () => client.options(chk.unitType)); if (!mapOptions) return; return show(mapModelsScreen); }
    const why = textBox('Note for the record, like: label read as ALI-PB50-LUAIS-D'); body.append(why);
    const list = (target, role) => Object.values(mapOptions.choices).flat().filter(m => m.role === role);
    if (chk.selection.recorderNotOnFile) {
      body.append(node('h2', 'Recorder: "' + chk.selection.recorderNotOnFile + '" is…', 'ws-h2'));
      for (const m of list(null, 'nvr')) body.append(button(m.model, async () => { const out = await run('Saving…', () => client.mapModel(chk.id, null, m.id, why.value)); if (out) { current = out; show(mapModelsScreen); } }, 'ws-big ws-pick'));
    }
    for (const c of chk.selection.cameras.filter(c => !c.modelId)) {
      body.append(node('h2', c.name + ': "' + c.notOnFile + '" is…', 'ws-h2'));
      for (const m of list(c, c.role)) body.append(button(m.model, async () => { const out = await run('Saving…', () => client.mapModel(chk.id, c.id, m.id, why.value)); if (out) { current = out; show(mapModelsScreen); } }, 'ws-big ws-pick'));
    }
    if (!chk.selection.recorderNotOnFile && !chk.selection.cameras.some(c => !c.modelId)) { card('ws-good-card').append(node('p', '✓ All models matched.')); body.append(button('Back to the office check', () => goBack(), 'ws-big ws-go')); }
    else note('A model not in these lists has to be added to the catalog first (ask Claude / the admin).');
  }

  // ================================================================ quiet cameras (IT and owner)
  let quietData = null, quietTabNow = 'quiet';
  function quietScreen() {
    title('Quiet cameras');
    note('From the last-event times in Watchful. A camera with no event in ' + (quietData?.quietDays || 7) + ' days is Quiet. No reading means Unknown — not a fault with the camera.');
    const box = node('div'); body.append(box);
    const paint = () => {
      box.replaceChildren();
      const d = quietData; if (!d) return;
      if (d.lastImport) box.append(node('p', 'Last import: ' + M.formatCT(d.lastImport.at) + ' by ' + (d.lastImport.by || '?') + ' — ' + d.lastImport.matched + ' of ' + d.lastImport.rows + ' cameras matched.', 'ws-sub'));
      else box.append(node('p', 'No Watchful list imported yet.', 'ws-bad'));
      box.append(withIcon(button('Import the Watchful last-event list', () => go(importScreen), 'ws-big ws-go'), 'upload'));
      if (d.unmatched.length) box.append(withIcon(button(d.unmatched.length + ' Watchful name' + (d.unmatched.length === 1 ? '' : 's') + ' to match', () => go(unmatchedScreen), 'ws-big ws-warnbtn'), 'link'));
      const tabs = node('div', '', 'ws-tabs');
      for (const [k, label] of M.QUIET_TABS) {
        const n = M.quietTab(d.cameras, k).length;
        const t = button(label + ' ' + n, () => { quietTabNow = k; paint(); }, 'ws-tab' + (quietTabNow === k ? ' ws-on' : ''));
        t.setAttribute('aria-pressed', String(quietTabNow === k)); tabs.append(t);
      }
      box.append(tabs);
      const rows = M.quietTab(d.cameras, quietTabNow);
      if (!rows.length) box.append(node('p', 'None.', 'ws-note'));
      for (const c of rows.slice(0, 200)) {
        const k = node('section', '', 'ws-card ' + (c.status === 'quiet' || c.status === 'never_sent' ? 'ws-alert' : ''));
        k.append(node('h2', c.camera), node('p', c.unit + (c.site ? ' · ' + c.site : '') + (c.model ? ' · ' + c.model : ''), 'ws-sub'));
        k.append(node('p', c.lastEvent ? 'Last event ' + M.formatCT(c.lastEvent) + (c.daysQuiet != null ? ' — ' + c.daysQuiet + ' days before the reading' : '') : (c.note || 'No event recorded')));
        if (c.note && c.lastEvent) k.append(node('p', c.note, 'ws-sub'));
        if (c.flags) k.append(withIcon(node('p', c.flags, 'ws-amber-text'), 'flag'));
        if (c.legacy) k.append(node('p', 'Legacy: not checklisted', 'ws-sub'));
        if (c.alert?.ackNote) k.append(withIcon(node('p', c.alert.ackBy + ': ' + c.alert.ackNote, 'ws-good'), 'person'));
        if (c.alert) k.append(button(c.alert.ackNote ? 'Update who is on it' : 'I\'m on it / who is on it', () => { ackFor = c; go(ackScreen); }, 'ws-small'));
        k.append(button(c.placement === 'field' ? 'Unit is in the shop / testing' : 'Unit is back in the field', () => { placeTarget = c; go(placementScreen); }, 'ws-small ws-quietbtn'));
        box.append(k);
      }
    };
    paint();
    run('Loading…', async () => { quietData = await client.quiet(); }).then(ok => { if (ok && screen === quietScreen) paint(); });
  }
  let ackFor = null, placeTarget = null;
  function ackScreen() {
    title('Who is on ' + ackFor.camera + '?');
    note('This does not hide the camera. It shows the team someone is on it. It closes by itself when Watchful shows a new event.');
    const t = textBox('For example: Josh heading out Monday', ackFor.alert?.ackNote || ''); body.append(t);
    body.append(button('Save', async () => { if (await run('Saving…', () => client.ack(ackFor.alert.id, t.value))) { quietData = null; goBack(); } }, 'ws-big ws-go'));
  }
  function placementScreen() {
    const c = placeTarget;
    title('Where is ' + c.unit + '?');
    note('Units in the shop, testing or burn-in are never counted as quiet or as an outage. This changes nothing in mHelp, VCC or Watchful.');
    const why = textBox('Note (optional)'); body.append(why);
    for (const [v, t] of [['field', 'In the field (watch it)'], ['shop', 'In the shop'], ['test', 'Testing'], ['burn_in', 'Burn-in']])
      body.append(button(t + (c.placement === v ? '  ✓ now' : ''), async () => { if (await run('Saving…', () => client.placement(c.unitKey, v, why.value || null))) { quietData = null; goBack(); } }, 'ws-big ws-pick' + (c.placement === v ? ' ws-on' : '')));
  }
  function importScreen() {
    title('Import the Watchful list');
    note('A CSV with columns: site, unit, camera, last event (time), read time. Times without a zone are read as Central time. Rows are never dropped: names that don\'t match go to the matching list.');
    const now = M.ctNowInputs();
    const date = node('input'); date.type = 'date'; date.value = now.date; date.className = 'ws-input';
    const time = node('input'); time.type = 'time'; time.value = now.time; time.className = 'ws-input';
    body.append(field('When was the Watchful list read? Date', date), field('Time', time));
    const file = node('input'); file.type = 'file'; file.accept = '.csv,text/csv'; file.className = 'ws-input'; file.setAttribute('aria-label', 'CSV file');
    body.append(field('The CSV file', file));
    const out = node('div'); body.append(out);
    body.append(button('Import', async () => {
      const f = file.files?.[0]; if (!f) return tell('Pick the CSV file first.', 'error');
      let parsed, readAt;
      try { readAt = M.ctToIso(date.value, time.value); parsed = M.importRows(await f.text()); } catch (e) { return tell(e.message, 'error'); }
      if (parsed.problems.length) { out.replaceChildren(node('p', 'Fix these rows in the file, then import again:', 'ws-bad'), ...parsed.problems.slice(0, 20).map(p => node('p', p, 'ws-sub'))); return tell(parsed.problems.length + ' row(s) could not be read.', 'error'); }
      const r = await run('Importing ' + parsed.rows.length + ' rows…', () => client.importRows(readAt, parsed.rows));
      if (r) { quietData = null; flash = 'Imported ' + r.rows + ' rows: ' + r.matched + ' matched, ' + r.unmatched + ' to match by hand.'; goBack(); }
    }, 'ws-big ws-go'));
  }
  function unmatchedScreen() {
    title('Match Watchful names');
    note('Watchful names often add things like " - Cam 001". Match each one once; later imports use the match.');
    for (const [i, u] of (quietData?.unmatched || []).entries()) {
      const k = card(); k.append(node('h2', u.camera), node('p', u.unit + (u.site ? ' · ' + u.site : '') + (u.lastEvent ? ' · last event ' + M.formatCT(u.lastEvent) : ''), 'ws-sub'));
      k.append(button('Match it', () => { matchRow = i; go(matchScreen); }, 'ws-big'));
    }
  }
  let matchRow = 0;
  function matchScreen() {
    const u = quietData.unmatched[matchRow];
    title('Which camera is "' + u.camera + '"?', u.unit);
    const words = u.unit.toLowerCase().split(/\s+/).filter(w => w.length > 1);
    const near = quietData.cameras.filter(c => words.some(w => (c.unit + ' ' + c.unitKey).toLowerCase().includes(w)));
    for (const c of (near.length ? near : quietData.cameras).slice(0, 40))
      body.append(button(c.camera + ' — ' + c.unit, async () => { if (await run('Matching…', () => client.mapName(u, c.id, null))) { quietData = null; history.pop(); goBack(); } }, 'ws-big ws-pick'));
    const d = node('details', '', 'ws-help'); d.append(node('summary', 'It is on a unit that has not been checked yet'));
    const key = node('input'); key.className = 'ws-input'; key.placeholder = 'COS unit, like SPOTTER 236'; key.value = u.unit; key.setAttribute('aria-label', 'COS unit');
    d.append(node('p', 'The camera is watched now and shows "Legacy: not checklisted" until the unit gets a Watchful setup check.'), key,
      button('Watch it as a camera on that unit', async () => { if (await run('Saving…', () => client.mapName(u, null, key.value))) { quietData = null; history.pop(); goBack(); } }, 'ws-big'));
    body.append(d);
  }

  // ================================================================ r5: step 7, Move / Pickup records (S3)
  let recCam = null, siteKey = null;
  function recScreen() {
    const c = current.selection.cameras.find(x => x.id === recCam);
    if (!c) return home();
    title('Step 7: recording', c.name);
    const how = card('ws-standard');
    how.append(node('p', 'What it should be', 'ws-kicker'), node('p', 'Recording mode is continuous (24/7), and the SD card or drive plays back 1 minute from earlier today.', 'ws-std'));
    note('Open playback on the recorder or camera, play 1 minute from earlier today, and screenshot it with the timestamp showing.');
    const why = textBox('Note (needed for Fail or Can\'t check)');
    body.append(coveredPhoto('✓ Pass: screenshot the playback', async (f, covered) => {
      const out = await run('Saving…', () => client.signalStep(current.id, c.id, 'rec_playback', 'pass', f, covered, why.value || null));
      if (out) { current = out; tell('Step 7 saved for ' + c.name + '.', 'ok'); advance(); }
    }, 'ws-big ws-photo ws-go'));
    const more = node('details', '', 'ws-help'); more.append(node('summary', 'Fail, or can\'t check?'), why,
      button('✗ Fail', async () => { const out = await run('Saving…', () => client.signalStep(current.id, c.id, 'rec_playback', 'fail', null, false, why.value)); if (out) { current = out; show(recScreen); } }, 'ws-big ws-stop'),
      button('! Can\'t check', async () => { const out = await run('Saving…', () => client.signalStep(current.id, c.id, 'rec_playback', 'cant_check', null, false, why.value)); if (out) { current = out; show(recScreen); } }, 'ws-big'));
    body.append(more);
    body.append(button('Back to the list', () => { history.length = 0; show(overviewScreen); }, 'ws-small'));
  }
  function siteProofScreen() {
    const pickup = siteKey === 'removed_in_watchful';
    title(pickup ? 'Pickup: removed in Watchful' : 'Move: the old site is clear', current.unitLabel);
    note(pickup ? 'In Watchful, show the unit disarmed / removed from the site. Screenshot it.' : 'In Watchful, open the OLD site and show it no longer lists this unit. Screenshot it.');
    if (pickup && badge('pickup_who_removes')) body.append(badge('pickup_who_removes'));
    const why = textBox('Note (needed if you can\'t do it)');
    body.append(coveredPhoto('✓ Screenshot and save', async (f, covered) => {
      const out = await run('Saving…', () => client.signalStep(current.id, null, siteKey, 'pass', f, covered, why.value || null));
      if (out) { current = out; tell('Saved.', 'ok'); advance(); }
    }, 'ws-big ws-photo ws-go'));
    const more = node('details', '', 'ws-help'); more.append(node('summary', 'Can\'t do it?'), why,
      button('! Can\'t check', async () => { const out = await run('Saving…', () => client.signalStep(current.id, null, siteKey, 'cant_check', null, false, why.value)); if (out) { current = out; show(siteProofScreen); } }, 'ws-big'));
    body.append(more);
  }

  // ================================================================ S6: the job PDF (print or save as PDF; nothing is posted anywhere)
  async function printable(titleText, html) {
    const w = window.open('', '_blank');
    if (!w) return tell('Allow pop-ups to open the printable page.', 'error');
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>' + titleText.replace(/[<&]/g, '') + '</title><link rel="stylesheet" href="'
      + new URL('./style.css?v=ws-v5', import.meta.url).href + '"></head><body class="rp-page">' + html
      + '<p class="rp-noprint"><button onclick="print()">Print / Save as PDF</button></p></body></html>');
    w.document.close();
  }
  async function signedUrls(paths) { const out = {}; for (const p of paths) { try { out[p] = await client.photoUrl(p); } catch { out[p] = ''; } } return out; }
  function reportScreen() {
    title('Job PDF', current.unitLabel);
    note('One page per job: steps, proof thumbnails, alert IDs and both sign-offs. Download it and attach it to the mHelp ticket. COS does not post to mHelp.');
    const box = node('div', '', 'ws-report'); body.append(box);
    let html = '';
    run('Building…', async () => {
      const r = await client.report(current.id);
      const paths = [...r.items.flatMap(i => i.photos || []), ...r.steps.map(s => s.photo).filter(Boolean), ...r.walkTests.map(w => w.photo).filter(Boolean)].map(p => p.path);
      const urls = await signedUrls(paths);
      html = S.reportHtml(r, p => urls[p] || '');
      return true;
    }).then(ok => { if (ok && screen === reportScreen) { box.innerHTML = html; body.append(button('Open the printable page (Save as PDF)', () => printable('Signal Job ' + current.unitLabel, html), 'ws-big ws-go')); } });
  }

  // ================================================================ S1: Signal Jobs list
  let jobsData = null, jobsFilter = {status: 'open', trigger: '', text: ''};
  function jobsScreen() {
    title('Signal Jobs');
    const tabs = node('div', '', 'ws-tabs'); body.append(tabs);
    const trig = node('select'); trig.className = 'ws-input'; trig.setAttribute('aria-label', 'Why');
    for (const [v, t] of [['', 'Every reason'], ...S.TRIGGERS.map(x => [x[0], x[1]])]) { const o = node('option', t); o.value = v; o.selected = jobsFilter.trigger === v; trig.append(o); }
    const text = node('input'); text.className = 'ws-input'; text.placeholder = 'Site, unit or tech'; text.value = jobsFilter.text; text.setAttribute('aria-label', 'Site, unit or tech');
    body.append(trig, text);
    const list = node('div'); body.append(list);
    const groups = [['open', 'Open', j => ['draft', 'in_progress'].includes(j.status)], ['awaiting_office', 'Awaiting office', j => j.status === 'awaiting_office'],
      ['returned', 'Sent back', j => j.status === 'returned'], ['live', 'Live / closed', j => ['live', 'closed'].includes(j.status)], ['all', 'All', () => true]];
    const paint = () => {
      tabs.replaceChildren(); list.replaceChildren();
      const d = jobsData || [];
      const match = j => (!jobsFilter.trigger || j.trigger === jobsFilter.trigger)
        && (!jobsFilter.text || [j.site, j.unitLabel, j.startedBy, j.techSignedBy].join(' ').toLowerCase().includes(jobsFilter.text.toLowerCase()));
      for (const [k, label, f] of groups) { const n = d.filter(j => f(j) && match(j)).length; const t = button(label + ' ' + n, () => { jobsFilter.status = k; paint(); }, 'ws-tab' + (jobsFilter.status === k ? ' ws-on' : '')); tabs.append(t); }
      const rows = d.filter(j => groups.find(g => g[0] === jobsFilter.status)[2](j) && match(j));
      list.append(node('p', rows.length + ' unit' + (rows.length === 1 ? '' : 's') + ' / ' + rows.reduce((n, j) => n + (j.cameras || 0), 0) + ' cameras', 'ws-sub'));
      for (const j of rows.slice(0, 100)) list.append(checkCard(j));
      if (!rows.length) list.append(node('p', 'None.', 'ws-note'));
    };
    trig.addEventListener('change', () => { jobsFilter.trigger = trig.value; paint(); });
    text.addEventListener('input', () => { jobsFilter.text = text.value; paint(); });
    paint();
    run('Loading…', async () => { jobsData = await client.jobs(); }).then(ok => { if (ok && screen === jobsScreen) paint(); });
  }

  // ================================================================ S7: Daily Signal Check
  let dailyData = null, dailyRun = null;
  const BUCKET_CLASS = {X: 'ws-b-x', D: 'ws-b-d', A: 'ws-b-a', B: 'ws-b-b', C: 'ws-b-c', E: 'ws-b-e'};
  function dailyScreen() {
    title('Daily Signal Check');
    const box = node('div'); body.append(box);
    const paint = () => {
      box.replaceChildren();
      const d = dailyData; if (!d) return;
      const k = d.check;
      if (!k) { box.append(node('p', 'No check has run yet. Import InHand, mHelp and Watchful, then run it.', 'ws-note')); }
      else {
        const head = node('section', '', 'ws-card ws-cos'); box.append(head);
        head.append(node('p', 'Checked ' + M.formatCT(k.run.at) + (k.run.manual ? ' by ' + k.run.by : ' (scheduled)') + (k.run.status !== 'ok' ? ' · some readings are missing or old: those units are Unknown' : ''), 'ws-sub'));
        head.append(node('p', k.summaryLine, 'ws-summary'));
        head.append(node('p', 'Readings — InHand: ' + (k.run.inhandReadAt ? M.formatCT(k.run.inhandReadAt) : 'none') + ' · Watchful: ' + (k.run.watchfulReadAt ? M.formatCT(k.run.watchfulReadAt) : 'none')
          + ' · mHelp: ' + (k.run.mhelpReadAt ? M.formatCT(k.run.mhelpReadAt) : 'none'), 'ws-sub'));
        const changed = k.units.filter(u => u.changed !== 'same');
        if (changed.length) {
          const c = node('details', '', 'ws-section'); c.open = true;
          c.append(node('summary', 'Changed since the last check: ' + changed.filter(u => u.changed === 'new').length + ' new, ' + changed.filter(u => u.changed === 'cleared').length + ' cleared'));
          for (const u of changed) c.append(node('p', (u.changed === 'new' ? '● new: ' : '✓ cleared: ') + u.unit + ' — ' + S.BUCKETS[u.bucket], 'ws-sub'));
          box.append(c);
        }
        if (k.soon.length) {
          const c = node('details', '', 'ws-section ws-amber'); c.append(node('summary', 'Going quiet soon (passes ' + d.check.quietDays + ' days within 24 hours): ' + k.soon.length));
          for (const x of k.soon) c.append(node('p', x.unit + ' · ' + x.camera + ' — last event ' + M.formatCT(x.lastEvent), 'ws-sub'));
          box.append(c);
        }
        for (const b of S.BUCKET_ORDER) {
          const units = k.units.filter(u => u.bucket === b);
          const sec = node('section', '', 'ws-bucket ' + BUCKET_CLASS[b]);
          sec.append(node('h2', b + '. ' + S.BUCKETS[b] + ' — ' + S.unitsFirst(k.units, b)));
          for (const u of units) {
            const det = node('details', '', 'ws-unit'); det.open = b === 'B' && units.length <= 6;
            det.append(node('summary', u.unit + (u.site ? ' · ' + u.site : '') + (u.changed === 'new' ? '  ● new' : '')));
            det.append(node('p', u.reason, 'ws-sub'));
            if (u.routerState) det.append(node('p', 'InHand router: ' + (u.routerState === 'connected' ? 'reporting' : u.routerState === 'not_connected' ? 'not reporting' : 'no state') + (u.routerReadAt ? ' at ' + M.formatCT(u.routerReadAt) : ''), 'ws-sub'));
            for (const c of u.cameraRows) {
              const row = node('div', '', 'ws-camrow ws-st-' + c.state);
              row.append(node('strong', c.camera), node('span', S.STATE_TEXT[c.state] + (c.health === 'failing' ? ' · health probe failing (FYI)' : ''), 'ws-chip'));
              row.append(node('p', c.lastEvent ? 'Last event ' + M.formatCT(c.lastEvent) + ' · from ' + S.sourceText(c.source) + (c.daysQuiet != null ? ' · ' + c.daysQuiet + ' days before the reading' : '') : (c.note || 'No event on record'), 'ws-sub'));
              if (c.note && c.lastEvent) row.append(node('p', c.note, 'ws-sub'));
              if (c.ack) row.append(withIcon(node('p', c.ack.by + ': ' + c.ack.note, 'ws-good'), 'person'));
              if (['not_reaching', 'never_sent', 'unknown'].includes(c.state)) row.append(button('I\'m on it', () => { ackTarget = {unit: u.unitKey, camera: c.id, name: c.camera}; go(signalAckScreen); }, 'ws-small'));
              det.append(row);
            }
            if (u.ack) det.append(withIcon(node('p', u.ack.by + ': ' + u.ack.note, 'ws-good'), 'person'));
            if (b !== 'E' && b !== 'X') det.append(button('I\'m on ' + u.unit, () => { ackTarget = {unit: u.unitKey, camera: null, name: u.unit}; go(signalAckScreen); }, 'ws-small'));
            sec.append(det);
          }
          if (!units.length) sec.append(node('p', 'None.', 'ws-sub'));
          box.append(sec);
        }
        if (d.unmatchedRouters.length) box.append(button(d.unmatchedRouters.length + ' InHand router name' + (d.unmatchedRouters.length === 1 ? '' : 's') + ' to match', () => go(importsScreen), 'ws-big ws-warnbtn'));
        if (d.runs.length > 1) {
          const pick = node('select'); pick.className = 'ws-input'; pick.setAttribute('aria-label', 'Earlier checks');
          for (const r of d.runs) { const o = node('option', M.formatCT(r.at) + (r.status !== 'ok' ? ' (' + r.status + ')' : '')); o.value = r.id; o.selected = r.id === k.run.id; pick.append(o); }
          pick.addEventListener('change', () => { dailyRun = pick.value; load(); });
          box.append(field('What COS knew on an earlier day', pick));
        }
      }
      box.append(button('▶ Run the check now', async () => { const out = await run('Checking…', () => client.runCheck()); if (out) { dailyData = out; dailyRun = null; paint(); tell('Checked.', 'ok'); } }, 'ws-big ws-go'));
      box.append(node('p', 'The check only reads. It never changes a unit and never emails anyone. Missing or old data is Unknown, never a fault. Shop, test and burn-in units are never outages.', 'ws-note'));
    };
    const load = () => run('Loading…', async () => { dailyData = await client.daily(dailyRun); }).then(ok => { if (ok && screen === dailyScreen) paint(); });
    paint(); load();
  }
  let ackTarget = null;
  function signalAckScreen() {
    title('Who is on ' + ackTarget.name + '?');
    note('This does not hide it. It shows the team someone is on it, and clears by itself when the next check finds it OK.');
    const t = textBox('For example: Teddy heading out Monday'); body.append(t);
    body.append(button('Save', async () => { if (await run('Saving…', () => client.signalAck(ackTarget.unit, ackTarget.camera, t.value))) { dailyData = null; goBack(); } }, 'ws-big ws-go'));
  }

  // ================================================================ S8: imports (CSV now; the approved reader uses the same allowlists)
  function importsScreen() {
    title('Imports');
    note('Only the allowed columns are kept. Everything else (serials, SIM numbers, IPs, MACs, anything) is dropped on this phone before anything is sent. Names that look like serials are blanked.');
    const box = node('div'); body.append(box);
    let kind = 'inhand';
    const kinds = [['inhand', 'InHand router status', 'router_name, unit_name, connection_state (connected / not_connected), last_seen_at, read_at'],
      ['placement', 'mHelp placement', 'unit_name, placement (field / shop / test / burn_in / archived), read_at'],
      ['watchful', 'Watchful last events', 'site, unit (or feed), camera, last event, health_probe (optional), read_at']];
    const paint = () => {
      box.replaceChildren();
      const tabs = node('div', '', 'ws-tabs');
      for (const [k, label] of kinds) tabs.append(button(label, () => { kind = k; paint(); }, 'ws-tab' + (kind === k ? ' ws-on' : '')));
      box.append(tabs);
      const last = dailyData?.lastImports?.[kind];
      box.append(node('p', last ? 'Last import: read ' + M.formatCT(last.readAt) + ' — ' + last.rows + ' rows, ' + last.matched + ' matched, ' + last.unmatched + ' unmatched, ' + last.rejected + ' rejected' : 'Nothing imported yet.', 'ws-sub'));
      box.append(node('p', 'Columns: ' + kinds.find(x => x[0] === kind)[2], 'ws-note'));
      const now = M.ctNowInputs();
      const date = node('input'); date.type = 'date'; date.value = now.date; date.className = 'ws-input'; date.setAttribute('aria-label', 'Read date');
      const time = node('input'); time.type = 'time'; time.value = now.time; time.className = 'ws-input'; time.setAttribute('aria-label', 'Read time');
      const file = node('input'); file.type = 'file'; file.accept = '.csv,text/csv'; file.className = 'ws-input'; file.setAttribute('aria-label', 'CSV file');
      box.append(field('When was it read? Date', date), field('Time (Central)', time), field('The CSV file', file));
      box.append(button('Import', async () => {
        const f = file.files?.[0]; if (!f) return tell('Pick the CSV file first.', 'error');
        let cut, readAt, sha;
        try { readAt = M.ctToIso(date.value, time.value); const text = await f.text(); sha = await S.sha256Hex(text); cut = S.cutRows(kind, text); } catch (e) { return tell(e.message, 'error'); }
        const lines = [];
        if (cut.dropped.length) lines.push('Dropped before sending: ' + cut.dropped.join(', '));
        if (cut.rejected.length) lines.push(cut.rejected.length + ' row(s) left out: ' + cut.rejected.slice(0, 12).map(r => 'row ' + r.row + ' (' + r.reason + ')').join(', '));
        if (!cut.rows.length) return tell(['No usable rows in the file.', ...lines].join('\n'), 'error');
        const r = await run('Importing ' + cut.rows.length + ' rows…', () => client.signalImport(kind, readAt, sha, cut.rows, cut.dropped));
        if (r) { flash = [(r.repeat ? 'Already imported: ' : 'Imported: ') + r.rows + ' rows, ' + r.matched + ' matched, ' + r.unmatched + ' to match, ' + r.rejected + ' rejected.', ...lines].join('\n'); dailyData = null; void reload(); }
      }, 'ws-big ws-go'));
      const routers = dailyData?.unmatchedRouters || [];
      if (routers.length) {
        const c = card(); c.append(node('h2', 'Match InHand routers to units'));
        c.append(node('p', 'By name only. A router still named by its serial is never stored: rename it to the unit name in InHand.', 'ws-sub'));
        for (const r of routers) {
          const row = node('div', '', 'ws-cam'); const k = node('input'); k.className = 'ws-input'; k.placeholder = 'COS unit, like SPOTTER 236'; k.setAttribute('aria-label', 'Unit for ' + r);
          row.append(node('strong', r), k, button('Match it', async () => { if (await run('Saving…', () => client.mapRouter(r, k.value))) { dailyData = null; void reload(); } }, 'ws-small'));
          c.append(row);
        }
        box.append(c);
      }
    };
    const reload = () => run('Loading…', async () => { dailyData = await client.daily(null); }).then(ok => { if (ok && screen === importsScreen) paint(); });
    paint(); if (!dailyData) reload();
  }

  // ================================================================ S9: missed-alarm packets (export only; no send button)
  let packetsData = null, packetId = null;
  function packetsScreen() {
    title('Missed-alarm packets');
    note('Everything Watchful asked for to trace a real miss, in one place. COS never emails Watchful, Becklar or customers: James decides and sends.');
    body.append(withIcon(button('New packet', () => go(packetNewScreen), 'ws-big ws-go'), 'add'));
    const list = node('div'); body.append(list);
    const paint = () => { list.replaceChildren(); for (const p of packetsData || []) list.append(button(p.unitKey + ' · ' + p.camera + ' · ' + M.formatCT(p.nvrEventTime), () => { packetId = p.id; go(packetScreen); }, 'ws-big ws-pick')); };
    paint(); run('Loading…', async () => { packetsData = await client.packets(); }).then(ok => { if (ok && screen === packetsScreen) paint(); });
  }
  function packetNewScreen() {
    title('New missed-alarm packet');
    const unit = node('input'); unit.className = 'ws-input'; unit.placeholder = 'Unit, like SOLARSPOTTER 007'; unit.setAttribute('aria-label', 'Unit');
    const site = node('input'); site.className = 'ws-input'; site.placeholder = 'Site'; site.setAttribute('aria-label', 'Site');
    const cam = node('input'); cam.className = 'ws-input'; cam.placeholder = 'Camera, as named in Watchful'; cam.setAttribute('aria-label', 'Camera');
    const now = M.ctNowInputs();
    const date = node('input'); date.type = 'date'; date.value = now.date; date.className = 'ws-input'; date.setAttribute('aria-label', 'NVR date');
    const time = node('input'); time.type = 'time'; time.value = now.time; time.className = 'ws-input'; time.setAttribute('aria-label', 'NVR time');
    const notes = textBox('What happened (no passwords, tokens or IPs)', '', 3, 2000);
    body.append(unit, site, cam, field('Exact time from the NVR: date', date), field('Time (Central)', time), notes);
    body.append(button('Create', async () => {
      let iso; try { iso = M.ctToIso(date.value, time.value); } catch (e) { return tell(e.message, 'error'); }
      const p = await run('Saving…', () => client.packetNew({unit: unit.value, site: site.value, camera: cam.value, nvrTime: iso, notes: notes.value}));
      if (p) { packetsData = null; packetId = p.id; history.pop(); show(packetScreen); }
    }, 'ws-big ws-go'));
  }
  function packetScreen() {
    const p = (packetsData || []).find(x => x.id === packetId);
    if (!p) { run('Loading…', async () => { packetsData = await client.packets(); }).then(ok => { if (ok && screen === packetScreen && (packetsData || []).some(x => x.id === packetId)) show(packetScreen); }); return; }
    title('Missed alarm: ' + p.camera, p.unitKey + (p.site ? ' · ' + p.site : ''));
    const c = card(); c.append(node('p', 'NVR time: ' + M.formatCT(p.nvrEventTime)));
    c.append(node('p', p.lastJob ? 'Last Signal Job: ' + S.triggerLabel(p.lastJob.trigger) + ', signed ' + M.formatCT(p.lastJob.signedAt) + ' (tech ' + (p.lastJob.tech || '—') + ', office ' + (p.lastJob.office || '—') + '), alert IDs ' + (p.lastJob.alertIds || []).join(', ') : 'No Signal Job on file for this unit.'));
    c.append(node('p', p.dailyThatDay ? 'Daily Check that day: ' + S.STATE_TEXT[p.dailyThatDay.state] + (p.dailyThatDay.lastEvent ? ', last event ' + M.formatCT(p.dailyThatDay.lastEvent) + ' from ' + S.sourceText(p.dailyThatDay.source) : '') : 'No Daily Check for this camera that day.'));
    c.append(node('p', 'SMTP username: ' + p.smtpUsername, 'ws-sub'));
    if (p.notes) c.append(node('p', p.notes));
    for (const [k, label] of [['camera_log', 'The camera\'s own event log (screenshot showing the event and the email send result)'], ['event_image', 'The image or clip of the event']]) {
      const files = p.files.filter(f => f.kind === k);
      body.append(node('p', (files.length ? '✓ ' : '○ ') + label, 'ws-q'));
      if (files.length) body.append(thumbs(files.map(f => f.path)));
      body.append(coveredPhoto(files.length ? 'Add another' : 'Add it', async (f, covered) => { const out = await run('Uploading…', () => client.packetFile(p.id, k, f, covered)); if (out) { packetsData = (packetsData || []).map(x => x.id === out.id ? out : x); show(packetScreen); } }));
    }
    body.append(button('Packet PDF', async () => {
      const urls = await signedUrls(p.files.map(f => f.path));
      const esc = t => String(t ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
      printable('Missed alarm ' + p.unitKey, '<article class="rp"><header class="rp-head"><div class="rp-mark">COS</div><div><h1>Missed alarm — ' + esc(p.unitKey) + ' · ' + esc(p.camera) + '</h1><p>'
        + esc(p.site || '') + ' · NVR time ' + esc(M.formatCT(p.nvrEventTime)) + '</p></div></header>' + [...c.querySelectorAll('p')].map(x => '<p>' + esc(x.textContent) + '</p>').join('')
        + p.files.map(f => '<span class="rp-photo"><img src="' + esc(urls[f.path]) + '" alt=""><small>' + esc(f.kind.replace('_', ' ')) + ' · SHA-256 ' + esc(f.sha256) + '</small></span>').join('') + '</article>');
    }, 'ws-big'));
  }

  // ================================================================ S10: settings and the things to confirm before go-live
  let settingsData = null;
  function settingsScreen() {
    title('Settings');
    const box = node('div'); body.append(box);
    const paint = () => {
      box.replaceChildren(); const d = settingsData; if (!d) return;
      const g = d.global, own = d.me.isOwner;
      const num = (label, v, min, max) => { const i = node('input'); i.type = 'number'; i.min = String(min); i.max = String(max); i.value = String(v); i.className = 'ws-input'; i.disabled = !own; i.setAttribute('aria-label', label); box.append(field(label, i)); return i; };
      const qd = num('Quiet days N (a camera with no event for longer is "not reaching Watchful")', g.quietDays, 1, 365);
      const sh = num('Stale-data hours (older readings are Unknown)', g.staleHours, 1, 720);
      const ww = num('Walk-test window, minutes', g.walkWindowMin, 1, 60);
      const ct = node('input'); ct.type = 'time'; ct.value = g.checkTime; ct.className = 'ws-input'; ct.disabled = !own; ct.setAttribute('aria-label', 'Daily check time'); box.append(field('Daily check time (Central)', ct));
      if (d.sites.length) box.append(node('p', 'Per-site quiet days: ' + d.sites.map(s => s.site + ' ' + s.quietDays).join(', '), 'ws-sub'));
      if (own) box.append(button('Save', async () => { const out = await run('Saving…', () => client.saveSettings({quietDays: +qd.value, staleHours: +sh.value, walkWindowMin: +ww.value, checkTime: ct.value})); if (out) { settingsData = out; paint(); tell('Saved.', 'ok'); } }, 'ws-big ws-go'));
      box.append(node('h2', 'To confirm before go-live', 'ws-h2'));
      for (const a of d.assumptions) {
        const k = node('section', '', 'ws-card'); const h = node('div', '', 'ws-row');
        h.append(node('span', a.confirmed ? 'CONFIRMED' : a.label, a.confirmed ? 'ws-chip ws-chip-live' : 'ws-badge-amber')); k.append(h, node('p', a.text));
        if (a.confirmed) k.append(node('p', a.by + ', ' + M.formatCT(a.at) + ': ' + a.note, 'ws-sub'));
        else if (own) { const t = textBox('Who confirmed it and how'); k.append(t, button('Mark confirmed', async () => { const out = await run('Saving…', () => client.confirm(a.key, t.value)); if (out) { settingsData = out; paint(); } }, 'ws-small')); }
        box.append(k);
      }
    };
    run('Loading…', async () => { settingsData = await client.settings(); }).then(ok => { if (ok && screen === settingsScreen) paint(); });
  }

  // ---------------------------------------------------------------- go
  if (start) openCheck(start); else home();
  return close;
}

// ================================================================ the big button on each home screen
// The button shows only once the server answers, so this file can be published before the
// database change is applied: until then nobody sees a button that would only show an error.
const localQueues = new Map();
let mounted = null, owner = '', closePanel = null, scheduled = false, counting = false, lastCount = 0, ready = false, lastProbe = 0;
function placeFor(role) {
  if (role === 'service') return {el: document.querySelector('#wlSvcHome [data-cos-start-here]') ? null : document.querySelector('#wlSvcHome .wl-service-action-list'), how: 'prepend'};
  if (role === 'it') {
    // On a phone IT works in the daily screen (Check out / check in, Fleet map): the button sits under its two view buttons.
    const daily = document.querySelector('#cosITDailyHost nav.cos-it-handoff-actions[aria-label="IT daily views"]');
    if (daily && daily.getClientRects().length) return {el: daily, how: 'after'};
    const ws = document.querySelector('#wlItHome .wl-it-command-workspace');
    return ws ? {el: ws, how: 'before'} : {el: document.getElementById('wlItHome'), how: 'prepend'};
  }
  // The Owner opens it from More (In use) in the COS app, which asks this page through COS_WATCHFUL_OPEN;
  // it also stays under the Tech Check page header. James (11/29): no button floating over the Board.
  const view = document.getElementById('view-owner'), page = document.getElementById('ownerRouteView');
  if (role === 'owner' && view && !view.classList.contains('hidden') && ['today', 'units', 'review'].includes(view.dataset.ownerRoute) && page) {
    const header = page.querySelector('.ownerAppPageHeader'); return header ? {el: header, how: 'after'} : {el: page, how: 'prepend'};
  }
  return {el: null};
}
const scope = () => {
  const c = window.TechCheckContext, p = c?.getProfile?.(), id = c?.getSession()?.user?.id, role = c?.getRole?.();
  if (!id || p?.user_id !== id || p.active !== true || p.archived_at || !['service', 'it', 'owner'].includes(role) || document.getElementById('appView')?.classList.contains('hidden')) return null;
  return {c, id, role};
};
function sync() {
  const s = scope(), identity = s ? s.id + ':' + s.role : '';
  if (owner !== identity) { closePanel?.(); closePanel = null; mounted?.remove(); mounted = null; owner = identity; lastCount = 0; ready = false; lastProbe = 0; }
  if (!s || teamWatchfulPaused(s.role)) return;
  if (!ready) { void count(); return; }
  const at = placeFor(s.role);
  if (!at.el) { mounted?.remove(); mounted = null; return; }
  const inPlace = mounted?.isConnected && (at.how === 'prepend' ? mounted.parentElement === at.el : at.how === 'before' ? mounted.nextElementSibling === at.el : mounted.previousElementSibling === at.el);
  if (!inPlace) {
    mounted?.remove();
    mounted = document.createElement('button'); mounted.type = 'button'; mounted.className = 'ws-launch'; mounted.dataset.cosWatchfulSetup = '';
    mounted.textContent = 'Watchful setup check';
    mounted.addEventListener('click', e => { e.stopPropagation(); closePanel?.(); closePanel = openWatchful(s.c, {onChange: () => { lastCount = 0; }}); });
    if (at.how === 'prepend') at.el.prepend(mounted); else if (at.how === 'before') at.el.before(mounted); else at.el.after(mounted);
  }
  void count();
}
async function count() {
  const s = scope();
  if (!s || teamWatchfulPaused(s.role) || counting || document.hidden) return;
  if (!ready && Date.now() - lastProbe < 600000 && lastProbe) return;
  if (ready && (!mounted?.isConnected || Date.now() - lastCount < 60000)) return;
  counting = true; lastCount = lastProbe = Date.now();
  try {
    const c = wsClient(s.c);
    // r5: the screens need the r5 database change too, so the button waits for both (no button that only shows errors)
    if (!ready) await c.jobs();
    const d = await c.home();
    if (!ready) { ready = true; counting = false; lastCount = 0; sync(); return; }
    const b = mounted; if (!b) return;
    const back = d.open.filter(c => c.status === 'returned').length, waiting = d.me.canOffice ? d.waiting.length : 0, open = d.open.length;
    const quiet = d.quiet ? d.quiet.quiet + d.quiet.neverSent : 0;
    const bits = [back && back + ' sent back', waiting && waiting + ' to sign off', !back && open && open + ' open', quiet && quiet + ' quiet'].filter(Boolean);
    b.textContent = 'Watchful setup check' + (bits.length ? ' — ' + bits.join(' · ') : '');
    b.classList.toggle('ws-launch-alert', Boolean(back || waiting));
  } catch { /* not available yet (or no signal): no button until the server answers */ }
  finally { counting = false; }
}
if (typeof document !== 'undefined') {
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('./style.css?v=ws-v5', import.meta.url).href; document.head.append(css);
  const schedule = () => { if (scheduled) return; scheduled = true; queueMicrotask(() => { scheduled = false; sync(); }); };
  new MutationObserver(schedule).observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'data-owner-route']});
  for (const e of ['techcheck:view-changed', 'techcheck:data-refreshed', 'pageshow', 'online']) window.addEventListener(e, () => { lastCount = 0; schedule(); });
  document.addEventListener('visibilitychange', () => { lastCount = 0; schedule(); });
  // Another screen (a handoff card, the start screen) can open the check, looking up a unit: one way in, the same screens.
  // The COS app (More > In use > Watchful setup check) runs in a frame of this page and asks for it by message.
  // It answers COS_WATCHFUL_OPENED once the panel is open; without an answer the app opens this page with ?watchful=1.
  const openWhenSignedIn = async (reply) => {
    for (let i = 0; i < 40 && !scope(); i++) await new Promise(r => setTimeout(r, 250));
    const s = scope(); if (!s) return false;
    if (teamWatchfulPaused(s.role)) return true;
    closePanel?.(); closePanel = openWatchful(s.c, {onChange: () => { lastCount = 0; }});
    try { reply?.postMessage({type: 'COS_WATCHFUL_OPENED'}, location.origin); } catch { /* frame gone */ }
    return true;
  };
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || e.data?.type !== 'COS_WATCHFUL_OPEN') return;
    void openWhenSignedIn(e.source);
  });
  if (new URLSearchParams(location.search).get('watchful') === '1') {
    const u = new URL(location.href); u.searchParams.delete('watchful');
    try { history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch { /* keep the address */ }
    void (async () => { for (let i = 0; i < 8 && !(await openWhenSignedIn(null)); i++); })();
  }
  window.addEventListener('techcheck:watchful-start', e => {
    const s = scope(); if (!s || teamWatchfulPaused(s.role)) return;
    closePanel?.(); closePanel = openWatchful(s.c, {find: e.detail?.find || '', onChange: () => { lastCount = 0; }});
  });
  setInterval(() => void count(), 60000); schedule();
}
