// Service home: "Before you leave the shop" (James, 27 Dec 2026: "a walk through so when a tech logs in you explain exactly
// what they need to do. Daily inventory checks and truck and trailer inspections"). It reads the Service home's own status
// (the same pills that say Completed Today) and writes nothing: Start presses the screen that already does each check.
import {cosIcon} from '../cos-look/icons.js';

const node = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };

// Is the one-time truck count due? true / false from the My truck button, 'unknown' until its first answer. No button, no count.
export function countDue(root = document) {
  const b = root.querySelector('#wlSvcHome [data-cos-my-truck]');
  return !b ? false : b.dataset.cosTruckCount === 'due' ? true : b.dataset.cosTruckCount ? false : 'unknown';
}

// done / todo / unknown for each daily check, from the Service home the app draws (#wlSvcHome).
// `sign`: how many units IT sent are not signed for yet (a number, or 'unknown' until the handoffs were read).
export function dayState(root = document, sign = 0) {
  const pill = sel => root.querySelector('#wlSvcHome ' + sel);
  const of = b => !b ? 'unknown' : b.classList.contains('complete') ? 'done' : /Checking/i.test(b.textContent) ? 'unknown' : 'todo';
  return {
    inspect: of(pill('[data-wl-svc="inspect"]')),
    inventory: of(pill('[data-wl-service-truck-inventory]')),
    count: countDue(root),
    sign
  };
}

// The day as steps, in the order they are done. `next` is the first step not done; null when all are done or not known yet.
export function todayPlan(state) {
  const steps = [], left = state.count === true || state.inspect !== 'done' || state.inventory !== 'done';
  // What IT sent is signed for first: a unit that is not signed for cannot be counted or checked (James, 28 Dec 2026: Josh sent
  // his whole check three times and was refused each time over two units he had not signed for).
  if (left && Number(state.sign) > 0) steps.push({key: 'sign', title: 'Sign for what IT sent', status: 'todo'});
  if (state.count === true) steps.push({key: 'count', title: 'Count your truck (one time)', status: 'todo'});
  steps.push({key: 'inspect', title: 'Inspect your truck and trailer', status: state.inspect});
  steps.push({key: 'inventory', title: 'Check your truck', status: state.inventory});
  // The truck count comes first, so nothing is offered until it is known whether one is due (28 Dec 2026).
  const counted = state.count !== 'unknown' && !(left && state.sign === 'unknown'), known = counted && steps.every(s => s.status !== 'unknown');
  // The next step is only offered once every step before it is known (a check still loading could be the one to do first).
  let next = null;
  if (counted) for (const s of steps) { if (s.status === 'unknown') break; if (s.status === 'todo') { next = s; break; } }
  return {steps, known, next, allDone: known && !next, text: STEP_TEXT, copy: SERVICE_COPY};
}

// What each step says, in as few words as possible: a title, three short lines, one button.
export const STEP_TEXT = {
  sign: {icon: 'signFor', title: 'Sign for what IT sent', go: 'Receive a unit',
    lines: ['Get each unit in your hands.', 'Check its number and look for damage.', 'Sign. Then it is on your truck.']},
  count: {icon: 'inventory', title: 'Count your truck', once: true, go: 'Start count',
    lines: ['List every unit on your truck.', 'Take a photo of each one.', 'You only do this once.']},
  inspect: {icon: 'truckCheck', title: 'Inspect your truck', go: 'Start inspection',
    lines: ['Walk around your truck and trailer.', 'Tap Yes or No for each check.', 'Something wrong? Stop and fix it first.']},
  inventory: {icon: 'inventory', title: 'Check your truck', go: 'Show my truck',
    lines: ['Look at the list of what is on your truck.', 'All there? Tap Yes, same truck.', 'Something changed? Tap No and pick what.']}
};
// Kept for the walkthrough's longer pages.
export const STEP_HELP = {
  count: STEP_TEXT.count.lines,
  inspect: ['Tap My truck, or Hino truck if you are taking the Hino.', 'Walk around it and answer each question Yes or No: fuel, tires, lights, mirrors, leaks, tools, cargo.',
    'Pulling a trailer? Say Yes and answer the trailer questions too.', 'Any No means stop. Fix it, then tap Yes. Cannot fix it? Tap Call Operations on that screen.'],
  inventory: ['It opens by itself when the inspection is done.', 'It shows the units, SIM cards and batteries on your truck. All there? Tap Yes, same truck.',
    'A unit changed? Tap No and pick what happened. A new unit needs a photo; the ones that stayed do not.', 'Short on something? Get it from IT before you leave.']
};

// The walkthrough: one page at a time, Back and Next, and Start on the last page when something is left today.
export const WALKTHROUGH = [
  {icon: 'truckCheck', title: 'Your day in Tech Check', lines: ['Every work day, before you leave the shop, you do 2 checks on your phone:',
    '1. Inspect your truck and trailer.', '2. Check your truck.', 'Then you are ready for jobs.']},
  {icon: 'truckCheck', title: 'Check 1: Inspect your truck and trailer', lines: STEP_HELP.inspect},
  {icon: 'inventory', title: 'Check 2: Check your truck', lines: STEP_HELP.inventory},
  {icon: 'signFor', title: 'During the day', lines: ['IT sends you a unit: your phone tells you. Tap Receive a unit, check it and sign.',
    'Giving a unit to another tech, or bringing one back to IT: tap Move or return a unit.',
    'Stuck? Tap More tools, then How Tech Check works, to see this again.']}
];

// The words around the steps for each role: the card's heading, the done line and screen, and the walkthrough.
export const SERVICE_COPY = {
  heading: 'Before you leave the shop', doneLine: 'Daily checks done today. You are ready for jobs.',
  doneKicker: 'All done for today', doneTitle: 'You are ready for jobs',
  doneLines: ['Your truck is inspected and counted.', 'When IT sends you a unit, your phone tells you.', 'Tap Receive a unit to check it and sign.'],
  notYet: 'Do not leave the shop until every step is done.',
  dotsLabel: 'Your checks today', pages: WALKTHROUGH, startLabel: 'Start my checks'
};

// IT (James, 27 Dec 2026: "I want it to be for both IT and service so they know exactly what to do"). IT's day is what is
// waiting on them: units Service brought back, handoffs to follow up, and today's jobs. A step is done when nothing waits
// there (returns), when it was opened today with something in it (handoffs), or when it was opened today (jobs).
const plural = (n, one) => n + ' ' + one + (n === 1 ? '' : 's');
export function itText({returns = 0, awaiting = 0, review = 0} = {}) {
  return {
    returns: {icon: 'checkIn', title: 'Check in returns', go: 'Check in now',
      lines: [returns ? plural(returns, 'unit') + ' came back from Service.' : 'Nothing came back yet.',
        'Check each one: Pass or Needs repair.', 'Take the photos it asks for, then save.']},
    handoffs: {icon: 'signFor', title: 'Check your handoffs', go: 'Open my handoffs',
      lines: [awaiting ? awaiting + ' not signed by Service yet.' : 'Every handoff is signed.',
        review ? review + ' signed with a difference.' : 'No differences to look at.', 'Wrong tech? Open it and cancel it.']},
    jobs: {icon: 'ticket', title: 'Open today\u2019s jobs', go: 'Open my jobs',
      lines: ['See your jobs for today.', 'Tap Done or Not done on each one.', 'Need help? Tap Need manager help.']}
  };
}
export const IT_WALKTHROUGH = [
  {icon: 'checkIn', title: 'Your day in Tech Check', lines: ['You keep units moving between the shop and Service. Each day:',
    '1. Check in what Service brought back.', '2. Check your handoffs.', '3. Open today\u2019s jobs.']},
  {icon: 'outToTech', title: 'Sending a unit to a tech', lines: ['Tap Check out a unit (on a computer: Send to a Service tech).',
    'Pick the unit, who gets it and what it is for.', 'Answer each check: Pass or Not yet. Not yet means fix it first.',
    'Take the photo and sign. The tech\u2019s phone tells them.']},
  {icon: 'checkIn', title: 'When a unit comes back', lines: ['Your phone tells you. Tap Check in a return.',
    'Answer each check: Pass or Needs repair.', 'Pass puts it back on the shelf. Needs repair goes to Units in repair.',
    'Fixed one? More tools, Units in repair, put it back.']},
  {icon: 'signFor', title: 'Your handoffs', lines: ['Tap My handoffs to see what you sent.', 'Not signed yet: the tech signs on their phone.',
    'Sent to the wrong tech? Open it and tap Cancel this handoff.', 'Stuck? More tools, How Tech Check works.']}
];
export const IT_COPY = {
  heading: 'Start of your day', doneLine: 'All caught up. New returns show up here.',
  doneKicker: 'All caught up', doneTitle: 'Nothing is waiting on you',
  doneLines: ['Returns are checked in.', 'Your phone tells you when one comes back.', 'Tap Check out a unit to send one out.'],
  dotsLabel: 'Your steps today', pages: IT_WALKTHROUGH, startLabel: 'Start my steps'
};
// `known` is false until the handoff and return counts have been read.
export function itPlan({returns = 0, awaiting = 0, review = 0, handoffsSeen = false, jobsSeen = false, known = false} = {}) {
  const text = itText({returns, awaiting, review});
  const steps = [
    {key: 'returns', title: text.returns.title, status: !known ? 'unknown' : returns ? 'todo' : 'done'},
    {key: 'handoffs', title: text.handoffs.title, status: !known ? 'unknown' : (!(awaiting + review) || handoffsSeen) ? 'done' : 'todo'},
    {key: 'jobs', title: text.jobs.title, status: jobsSeen ? 'done' : 'todo'}
  ];
  const next = known ? steps.find(s => s.status === 'todo') || null : null;
  return {steps, known, next, allDone: known && !next, text, copy: IT_COPY};
}

// The card at the top of the Service home: a one-line progress strip and one Continue button. `start(key)` opens a step,
// `open()` shows the step screen, `explain()` opens the walkthrough.
export function todayCard({start, explain, open, label = SERVICE_COPY.heading}) {
  const card = node('section', '', 'sh-today'); card.dataset.shToday = '';
  card.setAttribute('aria-label', label);
  return Object.assign(card, {shStart: start, shExplain: explain, shOpen: open});
}

const STATUS_WORD = {done: 'Done', todo: 'To do', unknown: 'Checking'};
const howButton = card => { const b = node('button', '', 'sh-today-how'); b.type = 'button'; b.append(cosIcon('flag', 'cl-ico'), node('span', 'How it works')); b.onclick = () => card.shExplain(); return b; };

// Draw the card for this plan. Changes the page only when the plan changed (the home redraws on every change it sees).
export function paintToday(card, plan, firstName = '') {
  const text = plan.text || STEP_TEXT, copy = plan.copy || SERVICE_COPY;
  const sig = JSON.stringify([plan.steps.map(s => s.key + s.status), firstName, copy.heading, plan.next && text[plan.next.key].title]);
  if (card.dataset.shSig === sig) return;
  card.dataset.shSig = sig;
  card.classList.toggle('sh-today-done', plan.allDone);
  card.replaceChildren();
  if (plan.allDone) {
    const line = node('p', '', 'sh-today-line');
    line.append(cosIcon('signFor', 'cl-ico sh-today-ok'), node('span', copy.doneLine));
    card.append(line, howButton(card));
    return;
  }
  const head = node('div', '', 'sh-today-head');
  const done = plan.steps.filter(s => s.status === 'done').length;
  head.append(node('h3', copy.heading), node('span', done + ' of ' + plan.steps.length + ' done', 'sh-today-count'));
  const list = node('ol', '', 'sh-today-steps');
  plan.steps.forEach((s, i) => {
    const li = node('li', '', 'sh-today-step sh-' + s.status); li.dataset.step = s.key;
    if (plan.next?.key === s.key) li.classList.add('sh-now');
    const num = node('span', s.status === 'done' ? '' : String(i + 1), 'sh-today-num');
    if (s.status === 'done') num.setAttribute('aria-label', 'Done');
    li.append(num, node('span', text[s.key].title, 'sh-today-title'), node('span', STATUS_WORD[s.status], 'sh-today-state'));
    list.append(li);
  });
  const row = node('div', '', 'sh-today-row');
  if (plan.next) {
    const go = node('button', '', 'sh-today-go'); go.type = 'button'; go.dataset.shTodayGo = plan.next.key;
    go.append(cosIcon(text[plan.next.key].icon, 'cl-ico'), node('span', 'Next: ' + text[plan.next.key].title));
    go.onclick = () => card.shOpen();
    row.append(go);
  }
  row.append(howButton(card));
  card.append(head, list, row);
  if (copy.notYet) card.append(node('p', copy.notYet, 'sh-not-yet'));
}

// The step screen: the whole phone, one thing to do. A row of numbered dots on top (done ones ticked), the step's icon,
// its name, three short lines and one big button. `start(key)` opens the check; `later()` closes the screen for now.
export function stepScreen(plan, {start, later, firstName = ''}) {
  document.querySelector('[data-sh-day]')?.remove();
  const text = plan.text || STEP_TEXT, copy = plan.copy || SERVICE_COPY;
  const box = node('div', '', 'sh-day'); box.dataset.shDay = plan.allDone ? 'done' : plan.next.key;
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  const inner = node('div', '', 'sh-day-inner');
  const dots = node('ol', '', 'sh-day-dots'); dots.setAttribute('aria-label', copy.dotsLabel);
  plan.steps.forEach((s, i) => {
    const d = node('li', '', 'sh-day-dot sh-' + s.status + (plan.next?.key === s.key ? ' sh-now' : ''));
    const n = node('span', s.status === 'done' ? '' : String(i + 1), 'sh-day-n'); if (s.status === 'done') n.setAttribute('aria-label', 'Done');
    d.append(n, node('span', text[s.key].title, 'sh-day-dl')); dots.append(d);
  });
  const close = () => box.remove();
  let title, lines, go, icon, kicker;
  if (plan.allDone) {
    kicker = copy.doneKicker; icon = 'signFor'; title = copy.doneTitle; lines = copy.doneLines;
    go = 'Go to my home';
  } else {
    const t = text[plan.next.key], at = plan.steps.indexOf(plan.next) + 1;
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
  if (!plan.allDone && copy.notYet) inner.append(node('p', copy.notYet, 'sh-not-yet'));
  if (!plan.allDone) { const l = node('button', 'Not now', 'sh-day-later'); l.type = 'button'; l.onclick = () => { close(); later(); }; inner.append(l); }
  box.append(inner); document.body.append(box);
  btn.focus({preventScroll: true});
  return box;
}

// The walkthrough sheet, a page at a time. `sheet` is the home's own dialog maker. `startNext` is null when nothing is left.
export function walkthrough(sheet, startNext, copy = SERVICE_COPY) {
  const WALKTHROUGH = copy.pages;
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
    const n = node('button', !last ? 'Next' : startNext ? copy.startLabel : 'Got it', 'sh-walk-next'); n.type = 'button';
    n.onclick = () => { if (!last) { page++; draw(); } else { done(); startNext?.(); } };
    nav.append(n);
    box.append(h, ul, nav); body.append(box);
    h.focus({preventScroll: true});
  };
  draw();
}
