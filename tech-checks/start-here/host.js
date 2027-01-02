// Tech Check home: big tiles, one per job, for IT and Service techs. Each tile opens the screen that already
// does it (handoff desk, returns, My truck, Watchful setup), step by step. Nothing here writes anything:
// every save goes through those screens and the server checks it again.
import {transferClient} from '../transfers/client.js';
import {syncDailyGuide, syncInspectionQuestion} from './daily-guide.js?v=count-first-20261228';
import {canRecordReceipt,isPhoneSurface} from '../transfers/model.js';
import {ticketfreeClient} from '../ticketfree-returns/client.js';
import {wsClient} from '../watchful-setup/client.js';
import {truckClient} from '../truck-moves/client.js?v=truck-count-v1';
import {cosIcon} from '../cos-look/icons.js';
import {repairsClient, repairShelf, repairSteps} from './repairs.js?v=repair-shelf-20261224';
import {shelfClient, shelfStock, shelfShort} from './shelf.js?v=shelf-came-20261229';
import {sheet} from './sheet.js?v=shelf-wait-20261229';
import {openUnitPictures} from './field-view.js?v=snipers-20261231';
import {phoneAlerts, noticeSeen, noticeSeenAgain} from './alerts.js?v=alerts-20261226';
import {dayState, countDue, todayPlan, itPlan, IT_COPY, todayCard, paintToday, stepScreen, walkthrough} from './today.js?v=sign-first-20261228';
import {syncCountFirst, unitWatch, sameTruck} from './truck-check.js?v=sign-first-20261228';
import '../app-fresh.js?v=gold-20270101'; // a page left open since before an update loads the new version when someone comes back to it
import '../cos-look/service.js?v=gold-20270101'; // the COS look and icons on the rest of the home
import './inspection-no.js?v=inspection-no-20261229';

const node = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
function job(icon, title, sub, fn, cls = '') {
  const b = node('button', '', 'sh-job ' + cls); b.type = 'button';
  b.append(cosIcon(icon, 'cl-ico sh-icon'), node('span', '', 'sh-text'));
  b.lastChild.append(node('strong', title), node('small', sub));
  b.addEventListener('click', e => { e.stopPropagation(); fn(); });
  return b;
}
// A big tile on the home: icon on top, a few big words, one short line, and a number when something waits.
function tile(key, icon, title, sub, fn, cls = '') {
  const b = node('button', '', 'sh-job sh-tile ' + cls); b.type = 'button'; b.dataset.shTile = key;
  const text = node('span', '', 'sh-text'), line = node('small', sub); line.dataset.shSub = sub;
  text.append(node('strong', title), line);
  const badge = node('span', '', 'sh-badge'); badge.hidden = true;
  b.append(cosIcon(icon, 'cl-ico sh-icon'), text, badge);
  b.addEventListener('click', e => { e.stopPropagation(); fn(); });
  return b;
}
// Show how many wait on a tile (0 puts its usual line back). Never a guess: no number until a read answers.
export function setWaiting(panel, key, count, line = '') {
  const b = panel?.querySelector('[data-sh-tile="' + key + '"]'); if (!b) return;
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0, badge = b.querySelector('.sh-badge'), sub = b.querySelector('small');
  // Change the page only when the number changed: this screen redraws on every change it sees.
  const shown = n ? String(n) : '';
  if (badge.textContent !== shown) badge.textContent = shown;
  if (badge.hidden !== !n) badge.hidden = !n;
  if (b.classList.contains('sh-hot') !== n > 0) b.classList.toggle('sh-hot', n > 0);
  const text = (n || line) && line ? line : sub.dataset.shSub;
  if (sub.textContent !== text) sub.textContent = text;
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
let phoneReceipt = null;
function clearPhoneReceipt() {
  if (phoneReceipt?.card) delete phoneReceipt.card.dataset.shReceiving;
  phoneReceipt = null;
}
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

// Service phone: the receipt desk alone, out of the card it shares with the daily truck check.
function openReceipt(s) {
  if (!click('#wlSvcHome [data-wl-service-truck-inventory]')) return;
  // The legacy button may authorize asynchronously before its inventory card exists.
  phoneReceipt = {actor:s.id, card:null, desk:null};
  sync();
}
const truckJob = task => document.querySelector('#wlSvcHome [data-cos-my-truck]')?.dispatchEvent(new CustomEvent('techcheck:truck-task', {detail: task}));

// A phone starts with three jobs. The other tools stay accessible after a deliberate choice.
function phonePanel(s, panel, list) {
  panel.dataset.shPhone = '';
  const forRole = selector => '#wlSvcHome ' + selector;
  const openChoices = (title, choices) => {
    const {body, done} = sheet(title);
    for (const [icon, label, detail, select] of choices) {
      body.append(job(icon, label, detail, () => { done(); select(); }));
    }
  };
  if (s.role === 'it') {
    list.append(
      tile('out', 'outToTech', 'Check out a unit', 'Truck stock, install or swap', () => startJob({kind: 'checkout'})),
      tile('in', 'checkIn', 'Check in a return', 'Receive a unit at the shop', () => checkInChoice(s)),
      tile('waiting', 'signFor', 'My handoffs', 'Review handoffs and follow up', () => {
        panel.dataset.shRecords = '';
        const host = panel.parentElement;
        host.querySelector('.tc-transfer')?.scrollIntoView({block: 'start'});
        host.querySelector('.tc-transfer h2')?.focus?.();
      })
    );
  } else {
    const dailyChoice = () => {
      const status = selector => document.querySelector(forRole(selector))?.querySelector('small')?.textContent || '';
      openChoices('Which daily check?', [
        ['truckCheck', 'Truck and trailer inspection', status('[data-wl-svc="inspect"]'), () => click(forRole('[data-wl-svc="inspect"]'))],
        ['inventory', 'Truck check', status('[data-wl-service-truck-inventory]'), () => click(forRole('[data-wl-service-truck-inventory]'))]
      ]);
    };
    const truckTask = task => document.querySelector(forRole('[data-cos-my-truck]'))?.dispatchEvent(
      new CustomEvent('techcheck:truck-task', {detail: task})
    );
    const moveChoice = () => openChoices('What do you need to do with this unit?', [
      ['handOver', 'Give a unit to another tech', 'Send from your truck', () => truckTask('give')],
      ['truck', 'Receive from another tech', 'Check and sign for the unit', () => truckTask('take')],
      ['inventory', 'Put a signed IT unit on my truck', 'Equipment you already received from IT', () => truckTask('add')],
      ['bringBack', 'Return a unit to IT', 'Swap, pickup or unused equipment', () => click(forRole('[data-cos-ticketfree-returns]'))]
    ]);
    list.append(
      tile('day', 'truckCheck', 'Start my day', 'Inspect and check truck stock', dailyChoice),
      tile('get', 'signFor', 'Receive a unit', 'Check and sign for equipment from IT', () => openReceipt(s)),
      tile('truck', 'handOver', 'Move or return a unit', 'Another truck or back to IT', moveChoice)
    );
  }
  // James, 17 Dec 2026: "big tiles that have the light behind them just like cos icons ... stupid simple". Four big
  // tiles, two across: the three jobs and More. Completed and the rarer tools live behind More.
  const link = (icon, title, run) => {
    const button = node('button', title); button.type = 'button'; button.prepend(cosIcon(icon));
    button.onclick = run; return button;
  };
  list.append(tile('more', 'whereIs', 'More tools', 'Completed, find a unit', () => {
    const choices = [['signFor', 'Completed', 'Everything you finished', () => void completed(s)],
      ['whereIs', 'Find a unit', 'Search handoffs, returns and setup', () => whereIs(s)]];
    if (s.role === 'service') choices.push(['truck', 'My truck stock and history', 'Review units and earlier moves', () => click(forRole('[data-cos-my-truck]'))],
      ['truckCheck', 'How Tech Check works', 'Your daily checks, step by step', () => explainDay()]);
    if (s.role === 'it') choices.push(['checkIn', 'How Tech Check works', 'Your day, step by step', () => explainDay()],
      ['signFor', 'Waiting on Service', 'Who still needs to sign', () => waitingOnService(s)],
      ['map', 'Fleet map & troubleshooting', 'The board, the map and camera fixes', () => click('#cosITDailyHost [data-cos-it-view="fleet"]')]);
    // Only once the database answers for it (the repair shelf is its own release).
    if (s.role === 'it' && repairRead?.actor === s.id && repairRead.available) choices.splice(2, 0, ['warning', 'Units in repair',
      repairRead.open ? repairRead.open + ' waiting to be fixed' : 'Nothing waiting', () => openRepairs(s)]);
    if (s.role === 'service' || document.querySelector('#cosITDailyHost [data-cos-watchful-setup]')) {
      // The walk test COS watches (James, 1 Jan 2027) is its own page; the longer setup form stays as the setup checklist.
      choices.push(['install', 'Camera test', 'Stand at each camera, COS checks it live', () => window.location.assign('./walk-test.html')],
        ['ticket', 'Camera setup checklist', 'The full setup form', () => watchful('')]);
    }
    // Phone alerts (James, 26 Dec 2026: a notification when a unit is sent to you, a text if you miss it).
    choices.push(['flag', 'Phone alerts', 'Get told when a unit is sent to you', () => void phoneAlerts({context: s.c, sheet})]);
    // My work (James, 23 Dec 2026: IT jobs on the phone and PO requests). Its own page on the same sign-in.
    choices.push(['ticket', 'My work', s.role === 'it' ? 'Today\u2019s jobs and PO requests' : 'Ask for a PO, see your PO numbers', () => window.location.assign('./my-work.html')]);
    openChoices('More Tech Check tools', choices);
  }, 'sh-more'));
  if (s.role === 'it') {
    const back = link('bringBack', 'Back to Tech Check', () => { delete panel.dataset.shRecords; panel.querySelector('[data-sh-tile="waiting"]')?.focus(); paintWaiting(); });
    back.className = 'sh-records-back'; panel.append(back);
  }
  return panel;
}
async function completed(s) {
  const {body} = sheet('Completed');
  body.append(node('p', 'Reading completed checks…', 'sh-note'));
  const reads = [transferClient(s.c).read().then(d => d.transfers.flatMap(t =>
    ['accepted', 'returned_review', 'returned_repair'].includes(t.state) ? [{
      title: (t.manifest || []).map(item => item.family + ' ' + item.unit_tag).join(' · '),
      detail: t.state === 'accepted' ? 'Signed for by ' + t.service_name : 'Checked back in by IT',
      at: t.updated_at || t.created_at
    }] : [])),
    ticketfreeClient(s.c).read().then(d => (d.returns || []).filter(r => ['checked_in', 'repair'].includes(r.state)).map(r => ({
      title: r.family + ' ' + r.unit_tag, detail: r.state === 'repair' ? 'Checked in for repair' : 'Returned to IT', at: r.received_at
    })))];
  if (s.role === 'service') reads.push(truckClient(s.c).read().then(d => d.recent.filter(m => m.state === 'accepted').map(m => ({
    title: m.type + ' ' + m.tag, detail: 'Signed truck transfer · ' + m.from + ' → ' + m.to, at: m.decidedAt
  }))));
  if (s.role === 'service') reads.push(s.c.db.rpc('service_daily_report_status_v1', {}).then(({data,error}) => {
    if (error) throw error;
    return (data || []).map(r => ({title: 'Daily truck check', detail: 'Inspection, inventory and photos saved', at: r.submitted_at}));
  }));
  const results = await Promise.allSettled(reads);
  if (!body.isConnected || scope()?.id !== s.id) return;
  const entries = results.flatMap(r => r.status === 'fulfilled' ? r.value : []).sort((a,b) => String(b.at || '').localeCompare(String(a.at || '')));
  body.replaceChildren();
  for (const entry of entries) {
    const card = node('article', '', 'sh-unit'); card.append(node('h3', entry.title), node('p', entry.detail));
    if (entry.at) card.append(node('small', when(entry.at) + ' Central'));
    body.append(card);
  }
  if (results.some(r => r.status === 'rejected')) body.append(node('p', 'Some completed records could not be read. Reopen Completed to retry.', 'sh-note'));
  else if (!entries.length) body.append(node('p', 'No completed checks in the current records.', 'sh-note'));
}

// The Service day guide (James, 27 Dec 2026): what to do after signing in, and Start on the next check.
function startStep(key) {
  if (ITSTEP[key]) return ITSTEP[key]();
  if (key === 'count') return truckJob('count');
  if (key === 'sign') return signNow();
  click('#wlSvcHome ' + (key === 'inspect' ? '[data-wl-svc="inspect"]' : '[data-wl-service-truck-inventory]'));
}
function explainDay() {
  const s = scope(), plan = planFor(s);
  walkthrough(sheet, plan.next ? () => startStep(plan.next.key) : null, plan.copy);
}
// IT's day (James, 27 Dec 2026: "for both IT and service so they know exactly what to do"): returns to check in, handoffs to
// follow up, today's jobs. Opening handoffs or jobs counts them as looked at for today on this phone.
const centralDay = () => new Date().toLocaleDateString('en-CA', {timeZone: 'America/Chicago'});
const seenKey = (s, step) => 'cos.itDay.' + step + '.' + (s?.id || '') + '.' + centralDay();
const seen = (s, step) => { try { return !!localStorage.getItem(seenKey(s, step)); } catch { return false; } };
const markSeen = step => { try { localStorage.setItem(seenKey(scope(), step), '1'); } catch {} };
const ITSTEP = {
  returns: () => checkInChoice(),
  handoffs: () => { markSeen('handoffs'); const t = mounted?.querySelector('[data-sh-tile="waiting"]'); if (t) t.click(); else waitingOnService(scope()); },
  jobs: () => { markSeen('jobs'); window.location.assign('./my-work.html'); }
};
function itCounts(s) {
  const c = handoffCounts?.role === 'it' && handoffCounts.actor === s.id ? handoffCounts : null;
  const launch = document.querySelector('#cosITDailyHost [data-cos-ticketfree-returns]');
  return {returns: launchNumber('#cosITDailyHost [data-cos-ticketfree-returns]', /\((\d+)\)/), awaiting: c?.awaiting || 0, review: c?.review || 0,
    handoffsSeen: seen(s, 'handoffs'), jobsSeen: seen(s, 'jobs'), known: !!(c && launch)};
}
// Units IT sent that this tech has not signed for. 'unknown' until the first answer; a read that failed does not hold the day up.
const toSignCount = s => handoffCounts?.role === 'service' && handoffCounts.actor === s?.id ? handoffCounts.toSign || 0 : serviceAnswered === s?.id ? 0 : 'unknown';
const signNow = () => { const s = scope(); if (!s) return; if (isPhoneSurface()) openReceipt(s); else if (click('#wlSvcHome [data-wl-service-truck-inventory]')) whenMounted('[data-techcheck-service-transfers]', () => startJob({kind: 'receipt'})); };
const planFor = s => s?.role === 'it' ? itPlan(itCounts(s)) : todayPlan(dayState(document, toSignCount(s)));
const firstName = s => String(s.c?.getProfile?.()?.full_name || '').trim().split(/\s+/)[0] || '';
// The step screen (James, 27 Dec 2026: "way better ... more obvious step by step ... simple day to day"). It opens by itself
// whenever the Service home is on screen and a daily check is left, so each check leads to the next; Not now puts it away
// until tomorrow (this phone), and the card's Next button brings it back. When the last check is done in this visit it says
// so once. Browser tests do not get it unless they ask (window.__COS_DAY_STEPS__), like the opening intro.
let dayLast = null;
const laterKey = s => 'cos.daySteps.later.' + (s.id || '') + '.' + new Date().toLocaleDateString('en-CA', {timeZone: 'America/Chicago'});
function showSteps(s, plan = planFor(s)) {
  if (!plan.known || (!plan.next && !plan.allDone)) return;
  stepScreen(plan, {start: startStep, firstName: firstName(s), later: () => { if (!plan.allDone) try { localStorage.setItem(laterKey(s), String(Date.now())); } catch {} }});
}
function autoSteps(s, plan) {
  if (!plan.known) return;
  const was = dayLast; dayLast = plan;
  if (navigator.webdriver && !window.__COS_DAY_STEPS__) return;
  // A step screen already up follows the day: it moves to the next step, or to Done, as soon as the home says so.
  const up = document.querySelector('[data-sh-day]');
  if (up) {
    if (up.dataset.shDay === (plan.allDone ? 'done' : plan.next?.key)) return;
    if (plan.allDone) { if (was && !was.allDone) showSteps(s, plan); else up.remove(); } else if (plan.next) showSteps(s, plan);
    return;
  }
  if (document.querySelector('dialog[open]')) return;
  // Only while this home is what the tech sees (an IT phone that shows COS full screen is not on it).
  if (document.body.classList.contains('cos-it-board-full') || !mounted || mounted.hidden || 'shRecords' in mounted.dataset || !mounted.getClientRects().length) return;
  if (s.role === 'service' && !document.querySelector('#wlSvcHome')?.getClientRects().length) return;
  if (plan.allDone) { if (was && !was.allDone) showSteps(s, plan); return; }
  // IT: away until tomorrow. Service: 15 minutes, because nobody leaves with a check open (James, 28 Dec 2026).
  try { const at = localStorage.getItem(laterKey(s)); if (at && (s.role === 'it' || Date.now() - Number(at) < 15 * 60000)) return; } catch {}
  showSteps(s, plan);
}

function cosSwitch(s, panel) {
  const group = node('div', '', 'sh-switch'); group.setAttribute('role', 'group'); group.setAttribute('aria-label', 'Tech Check or COS');
  const view = node('section', '', 'sh-cosview'); view.setAttribute('aria-label', 'COS unit pictures');
  let drawn = false, hid = [];
  // While COS is on, the rest of the Service screen folds away so COS is all the tech sees; it comes back as it was.
  const fold = on => {
    for (const [el, was] of hid) { if (was) el.style.setProperty('display', was[0], was[1]); else el.style.removeProperty('display'); }
    hid = [];
    if (!on) return;
    for (let at = panel; at && at.parentElement && !at.matches('#view-svc,#view-service,#appView,body'); at = at.parentElement) {
      for (const sib of at.parentElement.children) {
        if (sib === at || sib.matches('script,style,link,dialog')) continue;
        const v = sib.style.getPropertyValue('display');
        hid.push([sib, v ? [v, sib.style.getPropertyPriority('display')] : null]);
        sib.style.setProperty('display', 'none', 'important');
      }
    }
  };
  const pick = which => {
    for (const b of group.children) b.setAttribute('aria-pressed', String(b.dataset.shView === which));
    if (which === 'cos') {
      panel.dataset.shView = 'cos';
      if (!view.isConnected) panel.append(view);
      if (!drawn) { drawn = true; void openUnitPictures({context: s.c, sheet, into: view}); }
    } else delete panel.dataset.shView;
    fold(which === 'cos');
    panel.scrollIntoView?.({block: 'start'});
  };
  for (const [which, label, icon] of [['techcheck', 'Tech Check', 'truckCheck'], ['cos', 'COS', 'photo']]) {
    const b = node('button', label, 'sh-switch-b'); b.type = 'button'; b.dataset.shView = which; b.prepend(cosIcon(icon));
    b.setAttribute('aria-pressed', String(which === 'techcheck')); b.onclick = () => pick(which); group.append(b);
  }
  return group;
}

function panelFor(s) {
  const panel = node('section', '', 'sh-panel sh-board'); panel.dataset.cosStartHere = ''; panel.dataset.shRole = s.role;
  panel.setAttribute('aria-label', 'Tech Check');
  const head = node('div', '', 'sh-head');
  head.append(node('p', 'TECH CHECK', 'sh-kicker'), node('h2', isPhoneSurface() ? 'What do you need to do?' : 'Equipment in and out', 'sh-title'));
  // An IT tech's phone opens on COS and comes here from its Tech Check button; this is the way back (James, 23 Dec 2026).
  if (s.role === 'it' && isPhoneSurface()) {
    const cos = node('button', 'COS', 'sh-cos'); cos.type = 'button'; cos.dataset.shCos = ''; cos.prepend(cosIcon('map'));
    cos.setAttribute('aria-label', 'Back to COS');
    // Back to COS is back to My day, where the tech's list is (1 Jan 2027); the Fleet map button itself still opens the map.
    cos.onclick = () => { window.dispatchEvent(new CustomEvent('cos:it-back-to-cos')); click('#cosITDailyHost [data-cos-it-view="fleet"]'); };
    head.append(cos);
  }
  // Service opens on Tech Check, and a switch on top opens COS (James, 31 Dec 2026: "i want it to open tech check first
  // and then have a toggle to open up cos"). COS for Service is Unit pictures; the Tech Check side is untouched.
  if (s.role === 'service') head.append(cosSwitch(s, panel));
  panel.append(head);
  panel.append(todayCard({start: startStep, explain: explainDay, open: () => showSteps(s), label: s.role === 'it' ? IT_COPY.heading : undefined}));
  const list = node('div', '', 'sh-list sh-tiles'); panel.append(list);
  if (isPhoneSurface()) return phonePanel(s, panel, list);
  if (s.role === 'it') {
    list.append(
      tile('out-truck', 'outToTech', 'Send to a Service tech', 'Add equipment to their truck', () => startJob({kind: 'checkout', purpose: 'truck_replenishment'})),
      tile('out-install', 'outToSite', 'Send for an install', 'It goes to a job site', () => startJob({kind: 'checkout', purpose: 'installation'})),
      tile('in', 'checkIn', 'Check a unit in', 'Accept a truck or site return to the shop', () => checkInChoice(s), 'sh-wide sh-in'),
      tile('waiting', 'signFor', 'Waiting on Service', 'Sent, not signed yet', () => waitingOnService(s)),
      tile('where', 'whereIs', 'Where is a unit?', 'Type its number', () => whereIs(s), 'sh-where'),
      tile('alerts', 'flag', 'Phone alerts', 'Get told when a unit is sent to you', () => void phoneAlerts({context: s.c, sheet})),
    );
  } else {
    list.append(
      tile('get', 'signFor', 'Get a unit from IT', 'Check it and sign', () => {
        if (!click('[data-wl-service-truck-inventory]')) return;
        whenMounted('[data-techcheck-service-transfers]', () => startJob({kind: 'receipt'}));
      }, 'sh-wide'),
      tile('back', 'bringBack', 'Bring a unit back', 'Swap, pick up or unused', () => click('[data-cos-ticketfree-returns]')),
      tile('truck', 'truck', 'My truck', 'Add, return, or hand off equipment', () => click('[data-cos-my-truck]')),
      tile('walk', 'install', 'Camera test', 'Stand at each camera, COS checks it live', () => window.location.assign('./walk-test.html')),
      tile('tests', 'ticket', 'Camera setup checklist', 'The full setup form', () => watchful('')),
      tile('where', 'whereIs', 'Where is a unit?', 'Type its number', () => whereIs(s), 'sh-where'),
      tile('alerts', 'flag', 'Phone alerts', 'Get told when a unit is sent to you', () => void phoneAlerts({context: s.c, sheet})),
    );
  }
  return panel;
}

// ---- Numbers on the tiles. Each comes from a read that already exists; a failed read shows no number.
let handoffCounts = null, serviceRead = 0, serviceReading = false, serviceAnswered = '';
// My truck says when this tech's truck count is due (the 23 Dec 2026 restart); the home then leads with it.
// The My truck button carries the answer (it is read with this tech's own sign-in), so a home drawn later still sees it.
if (typeof window !== 'undefined') window.addEventListener('techcheck:truck-count', () => { paintWaiting(); sync(); });
function paintCount() {
  const list = mounted.querySelector('.sh-tiles'), due = countDue() === true, shown = list?.querySelector('[data-sh-tile="count"]');
  if (!list || due === Boolean(shown)) return;
  if (!due) return shown.remove();
  list.prepend(tile('count', 'inventory', 'Count my truck', 'Fresh start: list what is on your truck', () => truckJob('count'), 'sh-wide sh-hot'));
}
// For a check already on screen: the last answer stands while the app swaps the home (and its My truck button) for a new one.
let lastDue = false;
const countDueNow = () => { const due = countDue(), b = document.querySelector('#wlSvcHome [data-cos-my-truck]'); if (b && due !== 'unknown') lastDue = due; return lastDue; };
// The daily truck check: is each unit typed there on this tech's truck list? Read when the check opens and when something
// may have changed (a receipt signed, a unit taken); at most every 20 seconds while they type.
let truckRead = null;
async function readTruckList(force) {
  const s = scope(); if (!s || s.role !== 'service') return null;
  if (!force && truckRead?.actor === s.id && Date.now() - truckRead.at < 20000) return truckRead;
  const [truck, transfers] = await Promise.all([truckClient(s.c).read(), transferClient(s.c).read().then(d => d.transfers, () => [])]);
  if (scope()?.id !== s.id) return null;
  return truckRead = {actor: s.id, at: Date.now(), truck, toSign: transfers.filter(canRecordReceipt).flatMap(t => (t.manifest || []).map(i => ({type: i.family, tag: i.unit_tag, from: t.it_name})))};
}
const unitCheck = unitWatch({read: readTruckList, act: {
  sign: () => { const s = scope(); if (!s) return; if (isPhoneSurface()) openReceipt(s); else startJob({kind: 'receipt'}); },
  take: () => truckJob('take')
}});
const sameCheck = sameTruck({
  read: async () => {
    const [{data, error}, list] = await Promise.all([scope().c.db.rpc('truck_same_state_v1'), readTruckList(true).catch(() => null)]);
    if (error) throw error; return data && {...data, toSign: list?.toSign || []};
  },
  send: async ({id, units, sims, stock}) => {
    const {data, error} = await scope().c.db.rpc('truck_same_today_v1', {p_report: id, p_units: units, p_sims: sims, p_stock: stock});
    if (error) throw new Error(error.message || 'That did not save. Check your signal and tap Yes again.'); return data;
  },
  act: {
    sign: () => { const s = scope(); if (!s) return; if (isPhoneSurface()) openReceipt(s); else startJob({kind: 'receipt'}); },
    take: () => truckJob('take'), back: () => click('#wlSvcHome [data-cos-ticketfree-returns]')
  },
  done: saved => {
    void scope()?.c.db.functions?.invoke?.('service-daily-delivery', {body: {report_id: saved.id}})?.catch?.(() => {});
    click('#wlSvcTruckInventory [data-wl-home]'); window.dispatchEvent(new CustomEvent('techcheck:data-refreshed'));
  }
});
if (typeof window !== 'undefined') window.addEventListener('techcheck:handoffs-read', () => sameCheck.refresh());
if (typeof window !== 'undefined') window.addEventListener('techcheck:handoffs-read', e => { handoffCounts = e.detail || null; paintWaiting(); });
const launchNumber = (sel, pattern) => { const m = [...document.querySelectorAll(sel)].map(b => b.textContent.match(pattern)).find(Boolean); return m ? Number(m[1]) : 0; };
function paintWaiting() {
  const s = scope(); if (!s || !mounted) return;
  if (s.role === 'it') {
    const back = launchNumber('#cosITDailyHost [data-cos-ticketfree-returns]', /\((\d+)\)/);
    setWaiting(mounted, 'in', back, back ? back + ' brought back, waiting for you' : '');
    const c = handoffCounts?.role === 'it' && handoffCounts.actor === s.id ? handoffCounts : null;
    const n = c ? c.awaiting + c.review : 0;
    setWaiting(mounted, 'waiting', n, !c ? '' : n ? [c.awaiting ? c.awaiting + ' not signed yet' : '', c.review ? c.review + ' to review' : ''].filter(Boolean).join(' · ') : 'Nothing waiting');
    paintRepairs(s);
    const today = mounted.querySelector('[data-sh-today]');
    if (today) { const plan = planFor(s); paintToday(today, plan, firstName(s)); autoSteps(s, plan); }
  } else {
    const today = mounted.querySelector('[data-sh-today]');
    if (today) { const plan = planFor(s); paintToday(today, plan, firstName(s)); autoSteps(s, plan); }
    paintCount();
    const sign = launchNumber('#wlSvcHome [data-cos-my-truck]', /(\d+) to sign for/), short = launchNumber('#wlSvcHome [data-cos-my-truck]', /short (\d+)/);
    setWaiting(mounted, 'truck', sign, sign ? sign + ' ready to go on' : short ? 'Short ' + short + (short === 1 ? ' unit' : ' units') : '');
    // Today's daily check: the tile says Done today (the old line under the tiles is out of sight on a phone).
    const daily = document.querySelector('#wlSvcHome [data-daily-delivery-status]')?.textContent || '';
    const done = /Daily check completed/.test(daily), day = mounted.querySelector('[data-sh-tile="day"]');
    if (day && day.classList.contains('sh-done') !== done) day.classList.toggle('sh-done', done);
    setWaiting(mounted, 'day', 0, done ? 'Done today' : '');
    const c = handoffCounts?.role === 'service' && handoffCounts.actor === s.id ? handoffCounts : null;
    setWaiting(mounted, 'get', c ? c.toSign : 0, !c ? '' : c.toSign ? c.toSign + ' waiting for you to sign' : c.review ? c.review + ' with IT for review' : 'Nothing waiting');
  }
}
// IT: units waiting on a repair (James, 24 Dec 2026: a unit checked in with a Problem had no way back to the shelf).
// Shelf stock is read with it. Read when the home is drawn and after a check-in or a unit put back; no number, and no button, until the database answers.
let repairRead = null, repairAt = 0;
const openRepairs = s => void repairShelf({context: s.c, sheet, changed: () => void readRepairs('now')});
// No argument: only when this home has not read yet. 'event': something may have changed, at most every 15 seconds. 'now': a unit was just put back.
async function readRepairs(why = '') {
  const s = scope(); if (!s || s.role !== 'it' || !mounted) return;
  if (repairRead?.reading) { if (why === 'now') repairRead.again = true; return; }
  if (repairRead?.actor === s.id && (!why || (why === 'event' && Date.now() - repairAt < 15000))) return;
  const before = repairRead?.actor === s.id ? repairRead : null;
  repairRead = {actor: s.id, available: before?.available || false, open: before?.open || 0, reading: true}; repairAt = Date.now();
  try { const d = await repairsClient(s.c).read(); repairRead = {actor: s.id, available: true, open: d.open.length, again: repairRead.again}; }
  catch (e) { repairRead = {actor: s.id, available: before?.available && !e.missing || false, open: before?.open || 0, again: repairRead.again}; }
  if (scope()?.id === s.id) paintWaiting();
  if (repairRead.again) { repairRead.again = false; void readRepairs('now'); }
}
function paintRepairs(s) {
  const list = mounted.querySelector('.sh-tiles'), on = repairRead?.actor === s.id && repairRead.available, n = on ? repairRead.open : 0;
  if (!list) return;
  if (isPhoneSurface()) return setWaiting(mounted, 'more', n, n ? n + ' in repair' : '');
  const have = list.querySelector('[data-sh-tile="repairs"]');
  if (on && !have) list.querySelector('[data-sh-tile="where"]')?.before(tile('repairs', 'warning', 'Units in repair', 'Fixed one? Put it back on the shelf', () => openRepairs(s)));
  if (!on && have) have.remove();
  if (on) setWaiting(mounted, 'repairs', n, n ? n + ' waiting to be fixed' : 'Nothing waiting on a repair');
}
// IT's shelf (James, 28 Dec 2026): its tile is there once the database answers for it.
let shelfRead = null;
const openShelf = s => void shelfStock({context: s.c, sheet, checkIn: () => click('[data-cos-ticketfree-returns]'), job: (unit, intent) => startJob({kind: 'checkout', unit, intent}), changed: () => { void readShelf(true); window.dispatchEvent(new CustomEvent('techcheck:data-refreshed')); }});
async function readShelf(force = false) {
  const s = scope(); if (!s || s.role !== 'it' || !mounted || shelfRead?.reading) return;
  if (shelfRead?.actor === s.id && !force) return paintShelf(s);
  shelfRead = {actor: s.id, data: shelfRead?.actor === s.id ? shelfRead.data : null, reading: true};
  try { shelfRead = {actor: s.id, data: await shelfClient(s.c).read()}; } catch (e) { shelfRead = {actor: s.id, data: e.missing ? null : shelfRead.data}; }
  if (scope()?.id === s.id) paintShelf(s);
}
function paintShelf(s) {
  const list = mounted?.querySelector('.sh-tiles'); if (!list || shelfRead?.actor !== s.id || !shelfRead.data) return;
  if (!list.querySelector('[data-sh-tile="shelf"]')) list.prepend(tile('shelf', 'inventory', 'Shelf stock', 'See your shelf, add to it or take from it', () => openShelf(s), 'sh-wide'));
  const {ready, techs} = shelfRead.data, short = shelfShort(ready, techs);
  setWaiting(mounted, 'shelf', 0, ready.length + ' ready' + (short.length ? ' \u00b7 short on ' + short.map(k => k.type).join(', ') : ''));
}
// The Service home has no handoff list open, so its number is read here (their own handoffs only, at most once a minute).
async function readServiceWaiting(force = false) {
  const s = scope(); if (!s || s.role !== 'service' || !mounted || mounted.hidden || serviceReading || document.hidden || (!force && Date.now() - serviceRead < 60000)) return;
  serviceReading = true; serviceRead = Date.now();
  try {
    const d = await transferClient(s.c).read();
    if (scope()?.id !== s.id) return;
    handoffCounts = {role: 'service', actor: s.id, toSign: d.transfers.filter(canRecordReceipt).length, review: d.transfers.filter(t => t.state === 'discrepancy').length, awaiting: 0};
  } catch { if (handoffCounts?.actor !== s.id) handoffCounts = null; }
  finally { serviceReading = false; serviceAnswered = s.id; paintWaiting(); sync(); }
}

// IT: what Service has not signed for yet, and what came back with a difference. Reads only.
async function waitingOnService(s) {
  const {body} = sheet('Waiting on Service');
  body.append(node('p', 'Reading saved handoffs…', 'sh-note'));
  try {
    const d = await transferClient(s.c).read();
    const open = d.transfers.filter(t => ['awaiting_service', 'discrepancy'].includes(t.state));
    body.replaceChildren();
    if (!open.length) body.append(node('p', 'Nothing is waiting. Every handoff has been signed for.', 'sh-note'));
    for (const t of open) {
      const card = node('section', '', 'sh-unit');
      card.append(node('h3', (t.manifest || []).map(i => i.family + ' ' + i.unit_tag).join(' · ')),
        node('p', 'Now: ' + (TRANSFER_STEP[t.state] || (() => t.state))(t), 'sh-now'));
      const at = (t.events || []).map(e => e.signed_at).filter(Boolean).sort().pop() || t.updated_at || t.created_at;
      if (at) card.append(node('small', when(at) + ' Central'));
      card.append(node('p', t.state === 'awaiting_service'
        ? t.service_name + ' can sign on their phone. Open Tech Check and tap “Receive a unit”. To correct the recipient, open this handoff and tap “Cancel this handoff”.'
        : 'NEXT STEP: James reviews it and completes it, or you cancel it on its card and hand it over again.', 'sh-note'));
      body.append(card);
    }
  } catch (e) { body.replaceChildren(node('p', e.message || 'Handoffs could not be read. Close this and try again.', 'sh-note')); }
}

// One door for a unit that came back (James, 24 Dec 2026: an easy flow back and forth). IT sees what Service sent back; a unit
// that is not on that list is found from there by its handoff, so nobody has to know which kind of return it is before starting.
function checkInChoice() {
  if (!click('[data-cos-ticketfree-returns]')) startJob({kind: 'return'});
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
export function unitSteps(q, {transfers = [], returns = [], watchful = [], repaired = []} = {}) {
  const steps = repairSteps((family, tag) => unitMatches(q, family, tag), repaired);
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
    const [t, r, fixed] = await Promise.all([
      transferClient(s.c).read().then(d => d.transfers).catch(() => null),
      ticketfreeClient(s.c).read().then(d => d.returns || []).catch(() => null),
      // IT only; before the repair shelf exists, or for Service, there is simply nothing to add
      s.role === 'it' ? repairsClient(s.c).read().then(d => d.done).catch(() => []) : []]);
    data = {transfers: t || [], returns: r || [], repaired: fixed || [], partial: !t || !r};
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

// The app's own "Loading" and "could not load" screens in the daily check card have no way back and do not say that nothing
// is lost. Both get a Service Home button; on a slow signal the loading screen says so after a few seconds.
function loadingHelp(card) {
  const load = card.querySelector(':scope > .wl-tech-load');
  if (!load) return;
  if (!card.querySelector(':scope > [data-wl-home]')) {
    const home = node('button', '← SERVICE HOME', 'wl-back'); home.type = 'button'; home.dataset.wlHome = 'svc';
    card.prepend(home);
  }
  if (load.dataset.shHelp) return;
  load.dataset.shHelp = '1';
  const say = text => { const p = node('p', text, 'sh-load-note'); p.setAttribute('role', 'status'); load.after(p); };
  if (load.querySelector('.wl-tech-load-error')) say('Check your signal, then tap Retry. Your answers and photos are saved on this phone.');
  else setTimeout(() => { if (load.isConnected) say('Slow signal. Still trying. Your answers and photos are saved on this phone.'); }, 4000);
}

function sync() {
  const s = scope(), phone = isPhoneSurface(), identity = s ? s.id + ':' + s.role + ':' + phone : '';
  syncInspectionQuestion(document.getElementById('wlInspection'), s?.role === 'service' && phone);
  if (phoneReceipt && (!phone || s?.role !== 'service' || s.id !== phoneReceipt.actor)) clearPhoneReceipt();
  if (s?.role === 'service') {
    const card = document.getElementById('wlSvcTruckInventory');
    if (card && (card.style.display === 'none' || card.classList.contains('hidden'))) {
      if (phoneReceipt?.card === card) clearPhoneReceipt();
      delete card.dataset.shReceiving;
    } else if (card && phoneReceipt) {
      phoneReceipt.card = card;
      card.dataset.shReceiving = '';
      // Readiness can redraw the legacy card. Route the successor desk once too.
      const desk = card.querySelector('[data-techcheck-service-transfers]');
      if (desk && phoneReceipt.desk !== desk) {
        phoneReceipt.desk = desk;
        startJob({kind:'receipt'});
      }
    }
    if (card && phone && card.hasAttribute('data-sh-receiving') && !card.querySelector('[data-sh-exit-receipt]')) {
      const back = node('button', 'Back to Tech Check', 'wl-back'); back.type = 'button'; back.dataset.shExitReceipt = ''; back.dataset.wlHome = 'svc';
      back.onclick = clearPhoneReceipt;
      card.prepend(back);
    }
    if (card) {
      loadingHelp(card);
      // A one-time truck count that is due comes before the daily check (28 Dec 2026).
      { const n = toSignCount(s); syncCountFirst(card, countDueNow(), () => startStep('count'), {n: Number(n) || 0, go: signNow}); }
      sameCheck.attach(card, countDueNow());
      unitCheck.attach(card);
    }
    if (phone) syncDailyGuide(card);
  }
  if (owner !== identity) { mounted?.remove(); mounted = null; owner = identity; lastDue = false; truckRead = null; document.querySelectorAll('.sh-sheet[open]').forEach(d => d.close()); }
  if (!s) return;
  const at = placeFor(s.role);
  if (!at) { mounted?.remove(); mounted = null; return; }
  if (!mounted) { mounted = panelFor(s); if (s.role === 'it') { window.dispatchEvent(new CustomEvent('techcheck:handoffs-ask')); void readRepairs(); } }
  if (at.before) { if (at.before.previousElementSibling !== mounted) at.before.before(mounted); }
  else if (at.first.firstElementChild !== mounted) at.first.prepend(mounted);
  // While a handoff form is open, the start screen folds away so the form is all the tech sees.
  const desk = at.first?.querySelector('.tc-transfer');
  mounted.hidden = desk && phone ? desk.dataset.tcScreen !== 'home' : Boolean((at.first || at.before.parentElement).querySelector('.tc-transfer form'));
  paintWaiting(); void readServiceWaiting();
  // The tech has the home on screen: what waits for them counts as seen, so no text follows (at most every 30 s).
  if (s.role === 'it') void readShelf();
  if (!mounted.hidden) void noticeSeen(s.c, s.id);
}
if (typeof document !== 'undefined') {
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('./style.css?v=gold-20270101', import.meta.url).href; document.head.append(css);
  document.addEventListener('click', e => {
    if (phoneReceipt && e.target.closest?.('[data-sh-tile], [data-wl-home], [data-wl-service-truck-inventory]')) clearPhoneReceipt();
  }, true);
  const schedule = () => { if (scheduled) return; scheduled = true; queueMicrotask(() => { scheduled = false; sync(); }); };
  window.matchMedia('(max-width: 900px)').addEventListener('change', schedule);
  new MutationObserver(schedule).observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['class']});
  for (const e of ['techcheck:data-refreshed', 'techcheck:handoffs-read', 'pageshow']) window.addEventListener(e, noticeSeenAgain);
  for (const e of ['techcheck:view-changed', 'techcheck:data-refreshed', 'pageshow']) window.addEventListener(e, schedule);
  for (const e of ['techcheck:handoffs-read', 'techcheck:truck-count', 'techcheck:data-refreshed']) window.addEventListener(e, () => void unitCheck.check(true));
  for (const e of ['techcheck:data-refreshed', 'pageshow', 'online', 'techcheck:ticketfree-return-saved']) window.addEventListener(e, () => void readServiceWaiting(true));
  for (const e of ['techcheck:data-refreshed', 'pageshow', 'techcheck:ticketfree-return-saved', 'techcheck:handoffs-read']) window.addEventListener(e, () => void readRepairs('event'));
  document.addEventListener('visibilitychange', () => void readServiceWaiting(true));
  setInterval(() => { if (!document.hidden && scope()?.role === 'service') paintWaiting(); }, 60000);   // Not now runs out
  schedule();
}
