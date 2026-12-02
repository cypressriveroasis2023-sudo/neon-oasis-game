// "What are you doing?" — one start screen for IT and Service techs. Each job opens the screen that already
// does it (handoff desk, returns, My truck, Watchful setup), step by step. Nothing here writes anything:
// every save goes through those screens and the server checks it again.
import {transferClient} from '../transfers/client.js';
import {ticketfreeClient} from '../ticketfree-returns/client.js';
import {wsClient} from '../watchful-setup/client.js';
import {cosIcon} from '../cos-look/icons.js';
import '../cos-look/service.js?v=it-compact-20261201'; // the COS look and icons on the rest of the home

const node = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
function job(icon, title, sub, fn, cls = '') {
  const b = node('button', '', 'sh-job ' + cls); b.type = 'button';
  b.append(cosIcon(icon, 'cl-ico sh-icon'), node('span', '', 'sh-text'));
  b.lastChild.append(node('strong', title), node('small', sub));
  b.addEventListener('click', e => { e.stopPropagation(); fn(); });
  return b;
}
const startJob = detail => window.dispatchEvent(new CustomEvent('techcheck:start-job', {detail}));
const watchful = find => window.dispatchEvent(new CustomEvent('techcheck:watchful-start', {detail: {find}}));
// The app keeps hidden copies of some buttons; press the one the tech can see.
const click = sel => { const all = [...document.querySelectorAll(sel)]; const b = all.find(x => x.offsetParent !== null) || all[0]; if (b) { b.click(); return true; } return false; };
// Wait for a screen another script mounts (the handoff desk), then ask it for the job.
function whenMounted(sel, then, ms = 15000) {
  const t0 = Date.now();
  const tick = () => { if (document.querySelector(sel)) then(); else if (Date.now() - t0 < ms) setTimeout(tick, 150); };
  tick();
}

let mounted = null, owner = '', scheduled = false, completedDialog = null;
const scope = () => {
  const c = window.TechCheckContext, p = c?.getProfile?.(), id = c?.getSession?.()?.user?.id, role = c?.getRole?.();
  if (!id || p?.user_id !== id || p.active !== true || p.archived_at || !['service', 'it'].includes(role) || document.getElementById('appView')?.classList.contains('hidden') || document.body.classList.contains('owner-test-role-preview')) return null;
  return {c, id, role};
};
function placeFor(role) {
  // Service: above the home's button grid, full width (inside the grid it would get half a column).
  if (role === 'service') { const list = document.querySelector('#wlSvcHome .wl-service-action-list'); return list ? {before: list} : null; }
  // IT: the phone handoff desk lives in #cosITDailyHost; the start screen goes above it.
  const host = document.getElementById('cosITDailyHost');
  return host?.querySelector('.tc-transfer') ? {first: host} : null;
}

function panelFor(s) {
  const panel = node('section', '', 'sh-panel'); panel.dataset.cosStartHere = '';
  panel.setAttribute('aria-label', 'What are you doing?');
  const head = node('div', '', 'sh-head');
  head.append(node('p', 'START HERE', 'sh-kicker'), node('h2', 'What are you doing?', 'sh-title'));
  panel.append(head);
  const list = node('div', '', 'sh-list'); panel.append(list);
  if (s.role === 'it') {
    list.append(
      job('outToTech', 'Check a unit OUT to a Service tech', 'A spare for their truck', () => startJob({kind: 'checkout', purpose: 'truck_replenishment'})),
      job('outToSite', 'Check a unit OUT for an install', 'It goes to a job site', () => startJob({kind: 'checkout', purpose: 'installation'})),
      job('checkIn', 'Check a unit IN', 'A unit came back to the shop', () => checkInChoice(s), 'sh-in'),
    );
  } else {
    panel.classList.add('sh-service-home');
    panel.setAttribute('aria-label', 'Service Tech home');
    head.replaceChildren(node('p', 'SERVICE TECH', 'sh-kicker'), node('h2', 'Before you leave', 'sh-title'));
    const checks = node('div', '', 'sh-day');
    const tools = [
      ['1', 'Truck inspection', 'Walk around and check the truck.', "[data-wl-svc='inspect']"],
      ['2', 'Trailer inspection', 'Only when taking a trailer.', '[data-wl-service-trailer-inspection]'],
      ['3', 'Truck inventory', 'Count stock. Add photos and sign.', '[data-wl-service-truck-inventory]'],
    ];
    for (const [num, title, note, selector] of tools) {
      const action = job(num === '2' ? 'trailer' : 'checkIn', title, note,
        () => click('#wlSvcHome '+selector), 'sh-check');
      action.dataset.checkSource=selector;
      action.append(node('span', 'Checking…', 'sh-state'));
      checks.append(action);
    }
    const daily = node('p', '', 'sh-daily');
    head.after(checks, daily, node('h2','Field work','sh-title sh-field-title'));
    const startReturn = mode => window.dispatchEvent(new CustomEvent('techcheck:service-return-start', {detail:{mode}}));
    list.append(
      job('bringBack', 'Swap a unit', 'Choose the replacement and the unit coming back.', () => startReturn('swap')),
      job('checkIn', 'Pick up or return a unit', 'Choose a pickup or unused return. Add a photo.', () => startReturn('')),
      job('install', 'Field test', 'Choose the unit. Start or resume a test.', () => watchful('')),
      job('install', 'Test a returned unit', 'Open a checked-in unit in the camera test.', () => testReturned(s)),
      job('whereIs', 'Completed', 'See saved receipts and what’s still waiting.', () => completed(s)),
    );
    const more = node('details', '', 'sh-service-more');
    more.append(node('summary', 'More tools'),
      job('signFor', 'Sign for a unit IT gave me', 'Open your handoff and sign for the equipment.', () => {
        if (!click('[data-wl-service-truck-inventory]')) return;
        whenMounted('[data-techcheck-service-transfers]', () => startJob({kind:'receipt'}));
      }),
      job('handOver','My Truck','Hand a unit to another tech or see your truck.', () => click('[data-cos-my-truck]')),
      job('whereIs','Where is a unit?','Search the unit number and see its last saved step.', () => whereIs(s)));
    panel.append(more);
    return panel;
  }
  list.append(job('whereIs', 'Where is a unit?', 'Type its number and see its last step', () => whereIs(s), 'sh-where'));
  return panel;
}

function sheet(titleText) {
  const d = node('dialog', '', 'sh-sheet');
  const bar = node('div', '', 'sh-bar'), close = node('button', '✕', 'sh-close'); close.type = 'button'; close.setAttribute('aria-label', 'Close');
  close.onclick = () => { d.close(); d.remove(); };
  bar.append(node('h2', titleText), close);
  const body = node('div', '', 'sh-body');
  d.append(bar, body); d.addEventListener('click', e => e.stopPropagation()); d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
  return {d, body, done: () => { d.close(); }};
}

async function checkInChoice(s) {
  const {body, done} = sheet('Check a unit IN');
  const waiting = node('small', 'Checking how many are waiting…');
  body.append(job('bringBack', 'A Service tech brought it back', 'Swap, pick-up or unused return', () => { done(); click('[data-cos-ticketfree-returns]'); }),
    waiting,
    job('checkIn', 'A unit IT handed over is coming back', 'Close out that handoff', () => { done(); startJob({kind: 'return'}); }));
  try { const d = await ticketfreeClient(s.c).read(); waiting.textContent = d.pending_count ? d.pending_count + ' brought back and waiting for you' : 'Nothing brought back is waiting right now'; }
  catch { waiting.textContent = ''; }
}

// ---- Where is a unit? Reads what COS already has; writes nothing.
const norm = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const when = t => t ? new Date(t).toLocaleString('en-US', {timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : '';
const TRANSFER_STEP = {
  awaiting_service: t => 'Checked out by ' + t.it_name + ' to ' + t.service_name + ' — waiting for them to check it and sign',
  accepted: t => 'With ' + t.service_name + ' — signed for it' + (t.purpose === 'installation' ? ' (for an install)' : t.purpose === 'truck_replenishment' ? ' (truck spare)' : ''),
  discrepancy: t => t.service_name + ' signed with a difference — IT or James to review',
  returned_review: () => 'Back at the shop — inventory review',
  returned_repair: () => 'Back at the shop — needs repair',
  cancelled: () => 'Handoff cancelled',
};
const RETURN_STEP = {
  waiting_it: r => 'Brought back by ' + (r.service_tech_name || 'Service') + ' — waiting for IT to check it in',
  checked_in: r => 'Checked in by ' + (r.it_tech_name || 'IT') + ' — ready',
  repair: r => 'Checked in by ' + (r.it_tech_name || 'IT') + ' — needs repair',
  identity_review: () => 'Brought back — IT is confirming which unit it is',
};
export function unitMatches(q, family, tag) {
  const k = norm(q); if (!k || (k.length < 2 && !/^\d+$/.test(k))) return false;
  const full = norm(family) + norm(tag), t = norm(tag), digits = t.replace(/\D/g, '');
  // a bare number: that unit number exactly (zeros in front do not matter); words and numbers: the name
  if (/^\d+$/.test(k)) return t === k || (/^\d+$/.test(t) && Number(t) === Number(k)) || (digits !== t && Number(digits) === Number(k) && /^\D*\d+$/.test(t));
  return full === k || t === k || full.endsWith(k) || (k.length >= 4 && full.includes(k));
}
export function unitSteps(q, {transfers = [], returns = [], watchful = []} = {}) {
  const steps = [];
  for (const t of transfers) for (const i of t.manifest || []) if (unitMatches(q, i.family, i.unit_tag)) {
    const at = (t.events || []).map(e => e.signed_at).filter(Boolean).sort().pop() || t.updated_at || t.created_at || '';
    steps.push({unit: i.family + ' ' + i.unit_tag, at, text: (TRANSFER_STEP[t.state] || (() => t.state))(t)});
  }
  for (const r of returns) if (unitMatches(q, r.family, r.unit_tag))
    steps.push({unit: r.family + ' ' + r.unit_tag, at: r.received_at || r.submitted_at || '', text: (RETURN_STEP[r.state] || (() => r.state))(r)});
  for (const u of watchful) if (unitMatches(q, '', u.key) || unitMatches(q, '', u.label)) {
    if (u.signedOff) steps.push({unit: u.label, at: '', text: 'Live — Watchful setup signed off by the office', live: true});
    if (u.openCheck) steps.push({unit: u.label, at: '', text: 'Watchful setup check open — being set up', open: u.openCheck});
  }
  steps.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return steps;
}
function whereIs(s) {
  const {body} = sheet('Where is a unit?');
  const input = node('input', '', 'sh-input'); input.type = 'search'; input.placeholder = 'Unit number, like 236 or Sniper 001';
  input.setAttribute('aria-label', 'Unit number'); input.autocomplete = 'off';
  const out = node('div', '', 'sh-out');
  body.append(input, out);
  let data = null, seq = 0, timer = 0;
  const load = async () => {
    if (data) return data;
    const [t, r] = await Promise.all([
      transferClient(s.c).read().then(d => d.transfers).catch(() => null),
      ticketfreeClient(s.c).read().then(d => d.returns || []).catch(() => null)]);
    data = {transfers: t || [], returns: r || [], partial: !t || !r};
    return data;
  };
  const search = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = input.value.trim(), mine = ++seq;
      if (norm(q).length < 2) { out.replaceChildren(node('p', 'Type at least 2 letters or numbers.', 'sh-note')); return; }
      out.replaceChildren(node('p', 'Looking…', 'sh-note'));
      try {
        const [d, w] = await Promise.all([load(), wsClient(s.c).findUnits(q).catch(() => [])]);
        if (mine !== seq) return;
        const steps = unitSteps(q, {...d, watchful: w || []});
        out.replaceChildren();
        if (!steps.length) out.append(node('p', 'No handoff, return or setup check found for "' + q + '".', 'sh-note'));
        const byUnit = new Map(); for (const st of steps) { if (!byUnit.has(st.unit)) byUnit.set(st.unit, []); byUnit.get(st.unit).push(st); }
        for (const [unit, list] of byUnit) {
          const card = node('section', '', 'sh-unit'); card.append(node('h3', unit));
          const now = list[0]; card.append(node('p', 'Now: ' + now.text, 'sh-now' + (now.live ? ' sh-live' : '')));
          if (now.at) card.append(node('small', when(now.at) + ' Central'));
          if (list.length > 1) { const ol = node('ol', '', 'sh-history'); for (const st of list.slice(1)) ol.append(node('li', st.text + (st.at ? ' · ' + when(st.at) : ''))); card.append(ol); }
          out.append(card);
        }
        if (d.partial) out.append(node('p', 'Some records could not be read just now; this may not be the full story.', 'sh-note'));
        if (s.role === 'service') out.append(node('p', 'You see your own handoffs. IT sees every unit.', 'sh-note'));
      } catch (e) { if (mine === seq) out.replaceChildren(node('p', e.message, 'sh-note')); }
    }, 300);
  };
  input.addEventListener('input', search);
  setTimeout(() => input.focus(), 50);
}

async function testReturned(s) {
  const {d,body,done}=sheet('Test a returned unit');
  completedDialog=d;
  body.append(node('p','Reading saved check-ins…','sh-note'));
  try {
    const data=await ticketfreeClient(s.c).read();
    if(!d.open || scope()?.id!==s.id) return;
    const seen=new Set();
    const recent=(data.returns||[]).filter(q=>['checked_in','repair'].includes(q.state))
      .sort((a,b)=>String(b.received_at||'').localeCompare(String(a.received_at||'')));
    body.replaceChildren(node('p','This opens the existing camera test. It does not change the return or mark the equipment ready.','sh-note'));
    for(const q of recent) {
      const unit=q.family+' '+q.unit_tag, key=q.equipment_key||unit;
      if(seen.has(key)) continue;
      seen.add(key);
      body.append(job('install',unit,(RETURN_STEP[q.state])(q),()=>{done();watchful(unit);}));
      if(seen.size>=30) break;
    }
    if(!seen.size) body.append(node('p','No completed check-ins on your account yet. After IT checks a return in, it will appear here.','sh-note'));
  } catch {
    if(d.open && scope()?.id===s.id) body.replaceChildren(node('p','Check-ins could not be read. Close and reopen to retry.','sh-note'));
  }
}

async function completed(s) {
  const {d, body} = sheet('Completed');
  completedDialog=d;
  const active = () => d.isConnected && scope()?.id === s.id && scope()?.role === 'service';
  const daily = node('p', document.querySelector('#wlSvcHome [data-daily-delivery-status]')?.textContent || 'Daily report status is not available yet.', 'sh-note');
  body.append(daily, node('p','Reading saved receipts…','sh-note'));
  const [returns, transfers, camera] = await Promise.allSettled([ticketfreeClient(s.c).read(), transferClient(s.c).read(), wsClient(s.c).home()]);
  if (!active()) { d.close(); return; }
  const content = node('div', '', 'sh-list');
  const add = (title, rows, empty) => {
    content.append(node('h3',title));
    if (!rows.length) content.append(node('p',empty,'sh-note'));
    for (const [title,detail,at] of rows) {
      const card=node('article','','sh-unit');
      card.append(node('h3',title),node('p',detail,'sh-now'));
      if(at) card.append(node('small',when(at)+' Central'));
      content.append(card);
    }
  };
  const r=returns.status==='fulfilled' ? (returns.value.returns || []) : [];
  const t=transfers.status==='fulfilled' ? (transfers.value.transfers || []) : [];
  const retRow=q=>[q.family+' '+q.unit_tag,(RETURN_STEP[q.state]||(()=>q.state))(q),q.received_at||q.submitted_at];
  add('Completed check-ins', r.filter(q=>['checked_in','repair'].includes(q.state)).slice(0,30).map(retRow),
    returns.status==='rejected'?'Return receipts could not be read. Close and reopen to retry.':'No saved check-ins yet.');
  add('Signed handoffs', t.filter(q=>['accepted','discrepancy','returned_review','returned_repair'].includes(q.state)).slice(0,30).flatMap(q=>(q.manifest||[]).map(i=>[i.family+' '+i.unit_tag,(TRANSFER_STEP[q.state]||(()=>q.state))(q),q.updated_at||q.created_at])),
    transfers.status==='rejected'?'Handoff receipts could not be read. Close and reopen to retry.':'No signed handoffs yet.');
  const cameraDone=camera.status==='fulfilled' && Array.isArray(camera.value?.recent) ? camera.value.recent : null;
  add('Signed-off camera tests', (cameraDone || []).filter(q=>q.officeSignedAt).slice(0,30).map(q=>[q.unitLabel,'Signed off by '+(q.officeSignedBy||'the office'),q.officeSignedAt]),
    cameraDone?'No signed-off camera tests yet.':'Camera test receipts could not be read. Close and reopen to retry.');
  const pending=r.filter(q=>['waiting_it','identity_review'].includes(q.state));
  if(pending.length) add('Waiting for IT',pending.slice(0,30).map(retRow),'');
  body.replaceChildren(daily,content);
}
function serviceChecks(panel, home) {
  for (const action of panel.querySelectorAll('[data-check-source]')) {
    const raw=home.querySelector(action.dataset.checkSource);
    const label=raw?.querySelector('small')?.textContent || 'Checking…';
    const state=action.querySelector('.sh-state');
    if(state.textContent!==label) state.textContent=label;
    action.classList.toggle('sh-done',Boolean(raw?.classList.contains('complete')));
    action.disabled=!raw || raw.disabled;
  }
  const daily=panel.querySelector('.sh-daily');
  const message=home.querySelector('[data-daily-delivery-status]')?.textContent || '';
  if(daily.textContent!==message) daily.textContent=message;
}

function sync() {
  const s = scope(), identity = s ? s.id + ':' + s.role : '';
  if (owner !== identity) { if(completedDialog?.open) completedDialog.close(); completedDialog=null; mounted?.remove(); mounted = null; owner = identity; }
  if (!s) return;
  const at = placeFor(s.role);
  if (!at) { mounted?.remove(); mounted = null; return; }
  if (!mounted) mounted = panelFor(s);
  if (at.before) { if (at.before.previousElementSibling !== mounted) at.before.before(mounted); }
  else if (at.first.firstElementChild !== mounted) at.first.prepend(mounted);
  if(s.role==='service') serviceChecks(mounted,at.before.parentElement);
  // While a handoff form is open, the start screen folds away so the form is all the tech sees.
  mounted.hidden = Boolean((at.first || at.before.parentElement).querySelector('.tc-transfer form'));
}
if (typeof document !== 'undefined') {
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('./style.css?v=sh-service-home-v1', import.meta.url).href; document.head.append(css);
  const schedule = () => { if (scheduled) return; scheduled = true; queueMicrotask(() => { scheduled = false; sync(); }); };
  new MutationObserver(schedule).observe(document.body, {subtree: true, childList: true, characterData:true, attributes: true, attributeFilter: ['class']});
  for (const e of ['techcheck:view-changed', 'techcheck:data-refreshed', 'pageshow']) window.addEventListener(e, schedule);
  schedule();
}
