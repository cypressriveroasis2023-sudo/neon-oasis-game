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

let mounted = null, owner = '', scheduled = false;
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
    list.append(
      job('bringBack', 'Bring a unit back to the shop', 'Swap, pick up, or return unused', () => click('[data-cos-ticketfree-returns]')),
      job('signFor', 'Sign for a unit IT gave me', 'Check it and sign, step by step', () => {
        if (!click('[data-wl-service-truck-inventory]')) return;
        whenMounted('[data-techcheck-service-transfers]', () => startJob({kind: 'receipt'}));
      }),
      job('install', 'Camera tests', 'Start a camera test or resume your job', () => watchful('')),
      job('handOver', 'Give a unit to another tech', 'From my truck to theirs', () => click('[data-cos-my-truck]')),
    );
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

function sync() {
  const s = scope(), identity = s ? s.id + ':' + s.role : '';
  if (owner !== identity) { mounted?.remove(); mounted = null; owner = identity; }
  if (!s) return;
  const at = placeFor(s.role);
  if (!at) { mounted?.remove(); mounted = null; return; }
  if (!mounted) mounted = panelFor(s);
  if (at.before) { if (at.before.previousElementSibling !== mounted) at.before.before(mounted); }
  else if (at.first.firstElementChild !== mounted) at.first.prepend(mounted);
  // While a handoff form is open, the start screen folds away so the form is all the tech sees.
  mounted.hidden = Boolean((at.first || at.before.parentElement).querySelector('.tc-transfer form'));
}
if (typeof document !== 'undefined') {
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('./style.css?v=sh-v3', import.meta.url).href; document.head.append(css);
  const schedule = () => { if (scheduled) return; scheduled = true; queueMicrotask(() => { scheduled = false; sync(); }); };
  new MutationObserver(schedule).observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['class']});
  for (const e of ['techcheck:view-changed', 'techcheck:data-refreshed', 'pageshow']) window.addEventListener(e, schedule);
  schedule();
}
