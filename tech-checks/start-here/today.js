// Service home: "Before you leave the shop" (James, 27 Dec 2026: "a walk through so when a tech logs in you explain exactly
// what they need to do. Daily inventory checks and truck and trailer inspections"). It reads the Service home's own status
// (the same pills that say Completed Today) and writes nothing: Start presses the screen that already does each check.
import {cosIcon} from '../cos-look/icons.js';

const node = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };

// done / todo / unknown for each daily check, from the Service home the app draws (#wlSvcHome).
export function dayState(root = document) {
  const pill = sel => root.querySelector('#wlSvcHome ' + sel);
  const of = b => !b ? 'unknown' : b.classList.contains('complete') ? 'done' : /Checking/i.test(b.textContent) ? 'unknown' : 'todo';
  return {
    inspect: of(pill('[data-wl-svc="inspect"]')),
    inventory: of(pill('[data-wl-service-truck-inventory]')),
    count: pill('[data-cos-my-truck]')?.dataset.cosTruckCount === 'due'
  };
}

// The day as steps, in the order they are done. `next` is the first step not done; null when all are done or not known yet.
export function todayPlan(state) {
  const steps = [];
  if (state.count) steps.push({key: 'count', title: 'Count your truck (one time)', status: 'todo'});
  steps.push({key: 'inspect', title: 'Inspect your truck and trailer', status: state.inspect});
  steps.push({key: 'inventory', title: 'Count your truck stock', status: state.inventory});
  const known = steps.every(s => s.status !== 'unknown');
  // The next step is only offered once every step before it is known (a check still loading could be the one to do first).
  let next = null;
  for (const s of steps) { if (s.status === 'unknown') break; if (s.status === 'todo') { next = s; break; } }
  return {steps, known, next, allDone: known && !next};
}

// What each step says, in as few words as possible: a title, three short lines, one button.
export const STEP_TEXT = {
  count: {icon: 'inventory', title: 'Count your truck', once: true, go: 'Start count',
    lines: ['List every unit on your truck.', 'Take a photo of each one.', 'You only do this once.']},
  inspect: {icon: 'truckCheck', title: 'Inspect your truck', go: 'Start inspection',
    lines: ['Walk around your truck and trailer.', 'Tap Yes or No for each check.', 'Something wrong? Stop and fix it first.']},
  inventory: {icon: 'inventory', title: 'Count your truck stock', go: 'Start count',
    lines: ['Type each unit number on your truck.', 'Take the photos it asks for.', 'Count SIM cards and batteries, then sign.']}
};
// Kept for the walkthrough's longer pages.
export const STEP_HELP = {
  count: STEP_TEXT.count.lines,
  inspect: ['Tap My truck, or Hino truck if you are taking the Hino.', 'Walk around it and answer each question Yes or No: fuel, tires, lights, mirrors, leaks, tools, cargo.',
    'Pulling a trailer? Say Yes and answer the trailer questions too.', 'Any No means stop. Fix it, then tap Yes. Cannot fix it? Tap Call Operations on that screen.'],
  inventory: ['It opens by itself when the inspection is done.', 'Type each unit number on your truck and take the photos it asks for.',
    'Type the number on each SIM card, then count your batteries. It tells you if you are short.', 'Short on something? Get it from IT before you leave. Then sign your name and tap Complete.']
};

// The walkthrough: one page at a time, Back and Next, and Start on the last page when something is left today.
export const WALKTHROUGH = [
  {icon: 'truckCheck', title: 'Your day in Tech Check', lines: ['Every work day, before you leave the shop, you do 2 checks on your phone:',
    '1. Inspect your truck and trailer.', '2. Count your truck stock.', 'Then you are ready for jobs.']},
  {icon: 'truckCheck', title: 'Check 1: Inspect your truck and trailer', lines: STEP_HELP.inspect},
  {icon: 'inventory', title: 'Check 2: Count your truck stock', lines: STEP_HELP.inventory},
  {icon: 'signFor', title: 'During the day', lines: ['IT sends you a unit: your phone tells you. Tap Receive a unit, check it and sign.',
    'Giving a unit to another tech, or bringing one back to IT: tap Move or return a unit.',
    'Stuck? Tap More tools, then How Tech Check works, to see this again.']}
];

// The card at the top of the Service home: a one-line progress strip and one Continue button. `start(key)` opens a step,
// `open()` shows the step screen, `explain()` opens the walkthrough.
export function todayCard({start, explain, open}) {
  const card = node('section', '', 'sh-today'); card.dataset.shToday = '';
  card.setAttribute('aria-label', 'Before you leave the shop');
  return Object.assign(card, {shStart: start, shExplain: explain, shOpen: open});
}

const STATUS_WORD = {done: 'Done', todo: 'To do', unknown: 'Checking'};
const howButton = card => { const b = node('button', '', 'sh-today-how'); b.type = 'button'; b.append(cosIcon('flag', 'cl-ico'), node('span', 'How it works')); b.onclick = () => card.shExplain(); return b; };

// Draw the card for this plan. Changes the page only when the plan changed (the home redraws on every change it sees).
export function paintToday(card, plan, firstName = '') {
  const sig = JSON.stringify([plan.steps.map(s => s.key + s.status), firstName]);
  if (card.dataset.shSig === sig) return;
  card.dataset.shSig = sig;
  card.classList.toggle('sh-today-done', plan.allDone);
  card.replaceChildren();
  if (plan.allDone) {
    const line = node('p', '', 'sh-today-line');
    line.append(cosIcon('signFor', 'cl-ico sh-today-ok'), node('span', 'Daily checks done today. You are ready for jobs.'));
    card.append(line, howButton(card));
    return;
  }
  const head = node('div', '', 'sh-today-head');
  const done = plan.steps.filter(s => s.status === 'done').length;
  head.append(node('h3', 'Before you leave the shop'), node('span', done + ' of ' + plan.steps.length + ' done', 'sh-today-count'));
  const list = node('ol', '', 'sh-today-steps');
  plan.steps.forEach((s, i) => {
    const li = node('li', '', 'sh-today-step sh-' + s.status); li.dataset.step = s.key;
    if (plan.next?.key === s.key) li.classList.add('sh-now');
    const num = node('span', s.status === 'done' ? '' : String(i + 1), 'sh-today-num');
    if (s.status === 'done') num.setAttribute('aria-label', 'Done');
    li.append(num, node('span', STEP_TEXT[s.key].title, 'sh-today-title'), node('span', STATUS_WORD[s.status], 'sh-today-state'));
    list.append(li);
  });
  const row = node('div', '', 'sh-today-row');
  if (plan.next) {
    const go = node('button', '', 'sh-today-go'); go.type = 'button'; go.dataset.shTodayGo = plan.next.key;
    go.append(cosIcon(STEP_TEXT[plan.next.key].icon, 'cl-ico'), node('span', 'Next: ' + STEP_TEXT[plan.next.key].title));
    go.onclick = () => card.shOpen();
    row.append(go);
  }
  row.append(howButton(card));
  card.append(head, list, row);
}

// The step screen: the whole phone, one thing to do. A row of numbered dots on top (done ones ticked), the step's icon,
// its name, three short lines and one big button. `start(key)` opens the check; `later()` closes the screen for now.
export function stepScreen(plan, {start, later, firstName = ''}) {
  document.querySelector('[data-sh-day]')?.remove();
  const box = node('div', '', 'sh-day'); box.dataset.shDay = plan.allDone ? 'done' : plan.next.key;
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  const inner = node('div', '', 'sh-day-inner');
  const dots = node('ol', '', 'sh-day-dots'); dots.setAttribute('aria-label', 'Your checks today');
  plan.steps.forEach((s, i) => {
    const d = node('li', '', 'sh-day-dot sh-' + s.status + (plan.next?.key === s.key ? ' sh-now' : ''));
    const n = node('span', s.status === 'done' ? '' : String(i + 1), 'sh-day-n'); if (s.status === 'done') n.setAttribute('aria-label', 'Done');
    d.append(n, node('span', STEP_TEXT[s.key].title, 'sh-day-dl')); dots.append(d);
  });
  const close = () => box.remove();
  let title, lines, go, icon, kicker;
  if (plan.allDone) {
    kicker = 'All done for today'; icon = 'signFor'; title = 'You are ready for jobs';
    lines = ['Your truck is inspected and counted.', 'When IT sends you a unit, your phone tells you.', 'Tap Receive a unit to check it and sign.'];
    go = 'Go to my home';
  } else {
    const t = STEP_TEXT[plan.next.key], at = plan.steps.indexOf(plan.next) + 1;
    kicker = t.once ? 'One time only' : 'Step ' + at + ' of ' + plan.steps.length;
    if (at === 1 && firstName && !t.once) kicker = 'Hi ' + firstName + '. ' + kicker;
    icon = t.icon; title = t.title; lines = t.lines; go = t.go;
  }
  const big = node('div', '', 'sh-day-ico'); big.append(cosIcon(icon, 'cl-ico'));
  const h = node('h2', title, 'sh-day-title'); h.id = 'sh-day-title'; box.setAttribute('aria-labelledby', h.id);
  const ul = node('ul', '', 'sh-day-lines'); for (const t of lines) ul.append(node('li', t));
  const btn = node('button', go, 'sh-day-go'); btn.type = 'button';
  btn.onclick = () => { close(); if (!plan.allDone) start(plan.next.key); else later(); };
  inner.append(dots, node('p', kicker, 'sh-day-kicker'), big, h, ul, btn);
  if (!plan.allDone) { const l = node('button', 'Not now', 'sh-day-later'); l.type = 'button'; l.onclick = () => { close(); later(); }; inner.append(l); }
  box.append(inner); document.body.append(box);
  btn.focus({preventScroll: true});
  return box;
}

// The walkthrough sheet, a page at a time. `sheet` is the home's own dialog maker. `startNext` is null when nothing is left.
export function walkthrough(sheet, startNext) {
  const {body, done} = sheet('How Tech Check works');
  let page = 0;
  const draw = () => {
    const p = WALKTHROUGH[page];
    body.replaceChildren();
    const box = node('div', '', 'sh-walk'); box.dataset.shWalkPage = String(page + 1);
    box.append(node('small', (page + 1) + ' of ' + WALKTHROUGH.length, 'sh-walk-count'));
    const h = node('h3', p.title); h.tabIndex = -1; h.prepend(cosIcon(p.icon, 'cl-ico sh-walk-ico'));
    const ul = node('ul', '', 'sh-walk-lines'); for (const t of p.lines) ul.append(node('li', t));
    const nav = node('div', '', 'sh-walk-nav');
    if (page > 0) { const b = node('button', 'Back', 'sh-walk-back'); b.type = 'button'; b.onclick = () => { page--; draw(); }; nav.append(b); }
    const last = page === WALKTHROUGH.length - 1;
    const n = node('button', !last ? 'Next' : startNext ? 'Start my checks' : 'Got it', 'sh-walk-next'); n.type = 'button';
    n.onclick = () => { if (!last) { page++; draw(); } else { done(); startNext?.(); } };
    nav.append(n);
    box.append(h, ul, nav); body.append(box);
    h.focus({preventScroll: true});
  };
  draw();
}
