// The daily truck check knows the truck (28 Dec 2026: a new tech answered all 36 screens, took 19 photos, and only then was
// told, one unit at a time, that a unit had not been handed to him).
//   1. A one-time truck count that is due comes first: the check shows that, and nothing else, until it is in.
//   2. A unit number that is not on this tech's truck list is said on its own screen, with the button that fixes it, and all
//      of them are listed again above Complete.
// This file only reads. The server still decides when the check is sent.
import {cosIcon} from '../cos-look/icons.js';

const node = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
const press = (text, run, cls) => { const b = node('button', text, cls); b.type = 'button'; b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); run(); }); return b; };
const clean = v => String(v ?? '').trim().toLowerCase();
const bare = v => clean(v).replace(/^0+(?=.)/, '');

// ---- 1. The truck count first
// `sign`: {n, go}: units IT sent that are not signed for yet. They come before the count.
export function syncCountFirst(card, due, start, sign = null) {
  if (!card) return;
  const mode = sign?.n > 0 ? 'sign' : 'count';
  let shown = card.querySelector(':scope > [data-sh-count-first]');
  // Only over the check itself: not while it loads, not over "do the inspection first".
  const save = card.querySelector('[data-wl-save-truck-inventory]');
  if (due === true && save) {
    if (!('shCountGate' in card.dataset)) card.dataset.shCountGate = '';
    if (shown?.dataset.shCountFirst === mode) return;
    shown?.remove();
    const typed = [...card.querySelectorAll('[data-wl-truck-unit-entry], [data-wl-truck-sim-entry]')].some(i => i.value.trim());
    const box = node('section', '', 'sh-first'); box.dataset.shCountFirst = mode; box.dataset.shVisible = '';
    const ico = node('div', '', 'sh-first-ico'); ico.append(cosIcon(mode === 'sign' ? 'signFor' : 'inventory', 'cl-ico'));
    const title = node('h2', mode === 'sign' ? 'Sign for what IT sent first' : 'Count your truck first'); title.id = 'sh-first-title'; box.setAttribute('aria-labelledby', title.id);
    const list = node('ul');
    for (const t of mode === 'sign' ? [sign.n === 1 ? 'One unit is waiting for your signature.' : sign.n + ' units are waiting for your signature.', 'Check each one and sign.', 'Then you count your truck.'] : ['List every unit on your truck, one photo each.', 'IT does not have to send them to you.',
      typed ? 'What you typed here is saved. Then you come right back.' : 'Then you come right back here.']) list.append(node('li', t));
    box.append(node('p', mode === 'sign' ? 'Do this first' : 'One time only', 'sh-first-kicker'), ico, title, list,
      mode === 'sign' ? press('Receive a unit', sign.go, 'sh-first-go') : press('Start count', start, 'sh-first-go'));
    const home = card.querySelector(':scope > [data-wl-home]');
    if (home) home.after(box); else card.prepend(box);
    return;
  }
  if (!shown && !('shCountGate' in card.dataset)) return;
  shown?.remove(); delete card.dataset.shCountGate;
  // The count is in: read the truck again, so the numbers just counted are already in the boxes.
  if (due === false && shown && save && card.getClientRects().length) card.querySelector('[data-wl-service-truck-refresh]')?.click();
}

// ---- 2. Is this unit on my truck list?
// truck is what My truck reads (truckClient.read); toSign is [{type, tag, from}] from IT, not signed for yet.
//   mine: on the truck (slot, extra, or signed for and on its way in) · sign: IT sent it, sign first · take: another tech is
//   giving it · missing: nobody handed it over · unknown: nothing typed, or the truck could not be read.
export function unitAnswer(type, typed, truck, toSign = []) {
  const want = clean(typed);
  if (!want || !truck) return {state: 'unknown'};
  // The number as typed; else the same number without zeros in front (14 for 014), only when that is one unit.
  const pick = list => {
    const exact = list.find(x => clean(x.tag) === want); if (exact) return exact;
    const near = list.filter(x => bare(x.tag) === bare(want)); return near.length === 1 ? near[0] : null;
  };
  const kind = truck.kinds.find(k => k.type === type), of = list => list.filter(x => x.type === type);
  const mine = pick([...(kind?.slot ? [{tag: kind.slot}] : []), ...(kind?.extras || []), ...of(truck.fromIt)]);
  if (mine) return {state: 'mine', tag: mine.tag};
  const sign = pick(of(toSign)); if (sign) return {state: 'sign', tag: sign.tag, from: sign.from || ''};
  const take = pick(of(truck.coming)); if (take) return {state: 'take', tag: take.tag, from: take.from || ''};
  return {state: 'missing', tag: String(typed).trim(), have: kind?.slot || kind?.extras?.[0]?.tag || ''};
}

const first = name => String(name || '').split(' ')[0];
function note(type, a, act) {
  const box = node('div', '', 'sh-unit-note'), name = type + ' ' + a.tag;
  if (a.state === 'sign') box.append(node('strong', 'IT sent you ' + name + '.'), node('p', 'Sign for it first. Then it is on your truck.'), press('Sign for it now', act.sign, 'sh-note-go'));
  else if (a.state === 'take') box.append(node('strong', (first(a.from) || 'Another tech') + ' is giving you ' + name + '.'), node('p', 'Check it and sign first. Then it is on your truck.'), press('Check it and sign', act.take, 'sh-note-go'));
  else box.append(node('strong', name + ' is not on your truck list.'),
    node('p', a.have ? 'Your list says ' + type + ' ' + a.have + '. Read the number on the unit again.' : 'Read the number on the unit again.'),
    node('p', 'Number is right? Ask IT to send it to you, then tap Receive a unit and sign.'));
  return box;
}

// Keeps the notes under the unit boxes and the list above Complete in step with what is typed.
// read(force) → {truck, toSign} or null; act: {sign(), take()}.
export function unitWatch({read, act}) {
  let card = null, seq = 0, timer = 0;
  const fields = () => card ? [...card.querySelectorAll('[data-wl-truck-unit-entry]')] : [];
  const listBox = () => card?.querySelector(':scope > [data-sh-unit-fixes]');
  async function check(force = false) {
    const mine = ++seq, at = card;
    if (!at?.isConnected || !fields().some(i => i.value.trim())) { paint(null); return; }
    let data = null; try { data = await read(force); } catch { data = null; }
    if (mine === seq && at === card && at.isConnected) paint(data);
  }
  function paint(data) {
    const all = [];
    for (const input of fields()) {
      const type = input.dataset.wlTruckUnitEntry, a = data ? unitAnswer(type, input.value, data.truck, data.toSign) : {state: 'unknown'};
      // Typed without its zeros: write the number the way the unit list has it (not while the tech is still typing).
      if (a.state === 'mine' && a.tag !== input.value.trim() && document.activeElement !== input) { input.value = a.tag; input.dispatchEvent(new Event('input', {bubbles: true})); }
      const bad = ['sign', 'take', 'missing'].includes(a.state), sig = bad ? JSON.stringify(a) : '';
      const holder = input.closest('[data-wl-truck-entry-card]'), old = holder?.querySelector(':scope > .sh-unit-note');
      if (bad) all.push([type, a]);
      if (!holder || (old?.dataset.sig || '') === sig) continue;
      old?.remove();
      if (bad) { const n = note(type, a, act); n.dataset.sig = sig; n.setAttribute('role', 'status'); holder.append(n); }
    }
    const box = listBox(); if (!box) return;
    const sig = JSON.stringify(all);
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig; box.hidden = !all.length; box.replaceChildren();
    if (all.length) box.append(node('h3', all.length === 1 ? 'Fix this unit before you send' : 'Fix these ' + all.length + ' units before you send'), ...all.map(([type, a]) => note(type, a, act)));
  }
  return {
    // Called on every redraw: takes the card once, puts the list above Complete, and checks what is already typed.
    attach(next) {
      const save = next?.querySelector('[data-wl-save-truck-inventory]');
      if (!save) { card = null; seq++; return; }
      if (card === next && listBox()) return;
      card = next;
      const box = node('section', '', 'sh-unit-fixes'); box.dataset.shUnitFixes = ''; box.hidden = true; box.setAttribute('role', 'status');
      save.before(box);
      for (const input of fields()) {
        input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => void check(), 500); });
        // Not at once: leaving the box is often the tap on Next, and a note appearing then moves Next from under the thumb.
        input.addEventListener('change', () => { clearTimeout(timer); timer = setTimeout(() => void check(), 400); });
      }
      void check(true);
    },
    check
  };
}

// ---- 3. Same truck as yesterday? (James, 28 Dec 2026: no typing and no photos for what stays on the truck; only what changed.)
// One screen in place of the long check: the units, SIM cards and batteries COS has for this truck, and Yes. A database without
// it, or a read that fails, leaves the long check as it is.
const STOCK = [['recon_battery_qty', 'Recon batteries', 25], ['agm_12v_110ah_qty', 'AGM 12V 110Ah', 4], ['litime_12v_100ah_qty', 'LiTime 12V 100Ah', 2], ['battery_12v_35ah_qty', '12V 35Ah', 4]];
const simClean = v => String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
// What still has to be fixed before Yes, in plain words.
export function sameProblems(state) {
  const sent = state.toSign || [];
  const out = sent.map(u => 'IT sent you ' + u.type + ' ' + u.tag + '. Sign for it first.');
  out.push(...state.units.filter(u => !u.tag && !sent.some(x => x.type === u.type)).map(u => 'No ' + u.type + ' on your truck. Ask IT to send you one, then tap Receive a unit.'));
  const sims = state.sims.map(simClean);
  if (sims.some(v => v.length < 8 || v.length > 24)) out.push('Type the number on all three SIM cards.');
  else if (new Set(sims).size < 3) out.push('The same SIM number is there twice.');
  for (const [key, name, need] of STOCK) if (!(Number(state.stock[key]) >= need)) out.push(name + ': you need ' + need + '. Get more from IT, then change the count.');
  return out;
}
export function sameTruck({read, send, act, done}) {
  let card = null, seq = 0, off = false;
  async function open(at) {
    const turn = ++seq; let state, failed = null;
    if (!at.querySelector(':scope > [data-sh-same]')) say(at, 'Loading your truck\u2026');
    try { state = await read(); } catch (e) { failed = e; }
    if (turn !== seq || at !== card || !at.isConnected) return;
    // Only a database without this check goes to the long one; a weak signal is tried again.
    if (failed && !(failed.code === 'PGRST202' || /could not find the function/i.test(failed.message || ''))) { say(at, 'Your truck did not load. Check your signal.', () => void open(at)); return; }
    if (!state?.units) { off = true; close(at); return; }
    draw(at, state);
  }
  function say(at, text, again) {
    at.querySelector(':scope > [data-sh-same]')?.remove(); at.dataset.shSameGate = '';
    const box = node('section', '', 'sh-first sh-same'); box.dataset.shSame = ''; box.dataset.shVisible = ''; box.append(node('p', text, 'sh-load-note'));
    if (again) box.append(press('Try again', again, 'sh-first-go'));
    const home = at.querySelector(':scope > [data-wl-home]'); if (home) home.after(box); else at.prepend(box);
  }
  function close(at) { at.querySelector(':scope > [data-sh-same]')?.remove(); delete at.dataset.shSameGate; }
  function draw(at, state) {
    const id = crypto.randomUUID();
    at.querySelector(':scope > [data-sh-same]')?.remove(); at.dataset.shSameGate = '';
    const box = node('section', '', 'sh-first sh-same'); box.dataset.shSame = ''; box.dataset.shVisible = '';
    const title = node('h2', 'Is this still on your truck?'); title.id = 'sh-same-title'; box.setAttribute('aria-labelledby', title.id);
    const units = node('div', '', 'sh-same-list');
    for (const u of state.units) {
      const row = node('div', '', 'sh-same-row' + (u.tag ? '' : ' sh-same-missing')); row.append(node('span', u.type), node('strong', u.tag || 'None')); units.append(row);
    }
    const edit = (open) => {
      const d = node('details', '', 'sh-same-edit'); d.open = open; return d;
    };
    const fields = [], problems = node('div', '', 'sh-same-problems'), go = press('Yes, same truck', submit, 'sh-first-go'), status = node('p', '', 'sh-load-note'); status.setAttribute('role', 'status');
    const field = (label, value, set) => { const l = node('label', label), i = node('input'); i.type = 'text'; i.inputMode = 'numeric'; i.autocomplete = 'off'; i.value = value; i.addEventListener('input', () => { set(i.value); paint(); }); l.append(i); fields.push(i); return l; };
    const simBox = edit(state.sims.some(v => !v)), simSum = node('summary'); simBox.append(simSum, ...state.sims.map((v, n) => field('SIM card ' + (n + 1), v, x => { state.sims[n] = x; })));
    const stockBox = edit(STOCK.some(([k, , need]) => !(state.stock[k] >= need))), stockSum = node('summary');
    stockBox.append(stockSum, ...STOCK.map(([k, name, need]) => field(name + ' (need ' + need + ')', state.stock[k] ?? 0, x => { state.stock[k] = /^\d{1,3}$/.test(x.trim()) ? Number(x) : NaN; })));
    function paint() {
      const left = sameProblems(state);
      simSum.textContent = 'SIM cards: ' + (state.sims.every(v => simClean(v)) ? state.sims.map(v => simClean(v).slice(-4)).join(', ') : 'type the numbers') + ' · Change';
      stockSum.textContent = 'Batteries: ' + STOCK.map(([k]) => Number.isFinite(state.stock[k]) ? state.stock[k] : '?').join(', ') + ' · Change';
      problems.replaceChildren(...left.map(t => node('p', t)), ...(state.toSign?.length ? [press('Sign for it now', act.sign, 'sh-note-go')] : [])); problems.hidden = !left.length; go.disabled = left.length > 0;
    }
    const swap = press('No, a unit changed', () => { swap.hidden = true; more.hidden = false; }, 'sh-same-no');
    const more = node('div', '', 'sh-same-more'); more.hidden = true;
    more.append(node('p', 'What happened?'), press('IT gave me a new unit', act.sign, 'sh-same-no'), press('Another tech gave me a unit', act.take, 'sh-same-no'), press('I am giving a unit back to IT', act.back, 'sh-same-no'));
    async function submit() {
      go.disabled = true; status.textContent = 'Saving\u2026';
      try { const saved = await send({id, units: state.units, sims: state.sims.map(simClean), stock: state.stock}); status.textContent = 'Saved.'; done(saved); }
      catch (e) { status.textContent = e.message || 'That did not save. Check your signal and tap Yes again.'; go.disabled = false; if (/just changed/.test(status.textContent)) void open(at); }
    }
    box.append(title, units, simBox, stockBox, problems, go, status, swap, more); paint();
    const home = at.querySelector(':scope > [data-wl-home]'); if (home) home.after(box); else at.prepend(box);
  }
  return {
    // `due`: the one-time truck count comes first and has the screen.
    attach(next, due) {
      const save = next?.querySelector('[data-wl-save-truck-inventory]');
      if (!save) { card = null; seq++; if (next) close(next); return; }
      if (due || off) { if (next.querySelector(':scope > [data-sh-same]')) close(next); card = null; return; }
      if (card === next && (next.querySelector(':scope > [data-sh-same]') || next.dataset.shSameSave === save.dataset.shSameId)) return;
      card = next; save.dataset.shSameId = next.dataset.shSameSave = String(Date.now()) + Math.random(); void open(next);
    },
    refresh() { if (card?.isConnected && card.querySelector(':scope > [data-sh-same]')) void open(card); }
  };
}
