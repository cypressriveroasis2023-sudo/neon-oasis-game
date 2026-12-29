// The Operations board (James Martin, 28 Dec 2026: "I would rather COS do everything and only vision or you help if we
// need to fix something"). Every piece of work COS knows about today, in four columns: Ready, In progress, Waiting on
// something, Complete. Each card has one owner, one next action and one time. Pure: it reads nothing. The facts are the
// same ones the Manager view and Needs you already read (needSources.ts), plus today's mHelp schedule and, on the board,
// what COS has already done for each down unit (boardActions.ts). Nothing here is made up: a card only says what a
// source said, and a source that could not be read is named.
import type {NeedSources} from './needsYou';
import type {Schedule} from './mhelpSchedule';
import type {TodayGo} from './managerToday';

export type OpsColumn = 'ready' | 'doing' | 'waiting' | 'done';
export const OPS_COLUMNS: {key: OpsColumn; label: string; empty: string}[] = [
  {key: 'ready', label: 'Ready', empty: 'Nothing waiting to start.'},
  {key: 'doing', label: 'In progress', empty: 'Nothing under way.'},
  {key: 'waiting', label: 'Waiting on something', empty: 'Nothing is stuck.'},
  {key: 'done', label: 'Complete', empty: 'Nothing finished yet today.'},
];
export type OpsCard = {id: string; col: OpsColumn; title: string; owner: string; next: string; when: string;
  /** The person must decide it: only these reach the manager. */ you: boolean; late: boolean; go: TodayGo;
  /** Read from a source older than it should be: shown, never trusted as current. */ stale?: boolean;
  /** Where the column came from the clock, not from mHelp's own status. */ unverified?: boolean;
  /** One short state shown as a tag, e.g. "Waiting on customer authorization". */ tag?: string};
/** What COS has done for one down unit (boardActions.unitDone), keyed by `k`: ticket, email, restart, noticket, none. */
export type OpsDone = {k: string; tone: string; text: string; wo?: string}[];
export type OpsSources = NeedSources & {schedule?: Schedule | null; done?: Record<string, OpsDone>};
export type OpsBoard = {cards: OpsCard[]; cols: Record<OpsColumn, OpsCard[]>; you: number; late: number; unread: string[]; stale: string[]};
/** mHelp's own ticket status, once the schedule carries it (draft #1075). Anything else is not known. */
type TicketStatus = 'ready_ops' | 'ready_billing' | 'closed' | 'cancelled' | 'open' | 'other' | 'unverified';
/** The saved mHelp schedule is read every 10 minutes; past this it is old. */
export const SCHEDULE_FRESH_MS = 30 * 60000;
/** How a down unit is powered, for the 110 V rule (Vision, 28 Dec 2026, from the company's practice): a 110 V unit needs the
 * customer's authorization before a tech is sent; a solar unit is sent once IT has checked it. Same test as the down-unit
 * emails (cos-down-unit-email/rules.ts classify): only a Sniper, CAM V or plain Spotter can be on mains, and the stands
 * mHelp lists at the same site decide. Not sure counts as 110 V, the careful way. */
export type Power = '110' | 'solar' | 'unsure';
export function powerOf(name: string, standsAtSite: string[] = []): Power {
  const n = name.toUpperCase().replace(/\s+/g, ' ');
  if (!/^(SNIPER|CAM ?-?V|SPOTTER|SS HYBRID)/.test(n) || /^SOLAR/.test(n)) return 'solar';
  const solar = standsAtSite.filter(c => /solar/i.test(c)).length, mains = standsAtSite.filter(c => !/solar/i.test(c)).length;
  if (mains && solar) return 'unsure';
  if (solar) return 'solar';
  return '110';
}
export const CUSTOMER_OK = 'Waiting on customer authorization';
const ticketNo = (text: string) => (text.match(/#(\d{3,})/) || [])[1] || '';

const CT = 'America/Chicago';
const clock = (t: number) => new Date(t).toLocaleTimeString('en-US', {timeZone: CT, hour: 'numeric', minute: '2-digit'});
const dayOf = (t: number) => new Date(t).toLocaleDateString('en-CA', {timeZone: CT});
const first = (name: string) => name.trim().split(/\s+/)[0] || name;
const isTest = (name: string) => /^test\b/i.test(name.trim());
const waited = (h: number | null) => h == null ? '' : h >= 48 ? Math.round(h / 24) + ' days' : h >= 1 ? Math.floor(h) + ' h' : 'under an hour';
const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);

export function opsBoard(src: OpsSources, now = Date.now()): OpsBoard {
  const cards: OpsCard[] = [], unread: string[] = [], stale: string[] = [], today = dayOf(now);
  const add = (c: Omit<OpsCard, 'late'> & {late?: boolean}) => cards.push({late: false, ...c});

  // Down units with an open service call, by ticket number: the job card carries the unit, so one problem is one card.
  const downByTicket = new Map<string, {name: string; power?: Power; approved: boolean}>();
  const approvedFor = (done: OpsDone, n: string) => Boolean(n) && done.some(d => d.k === 'approved' && d.wo === n);
  for (const u of src.board?.downUnits ?? []) {
    const done = src.done?.[u.name] ?? [], t = done.find(d => d.k === 'ticket'), n = t ? (t.wo || ticketNo(t.text)) : '';
    if (n) downByTicket.set(n, {name: u.name, power: u.power, approved: approvedFor(done, n)});
  }
  // Vision, 28 Dec 7:29 PM: an open service ticket is NOT the customer's authorization. COS has no record of that approval yet,
  // so a 110 V unit stays Waiting on customer authorization until one exists. Four hours down asks for a follow-up, never a dispatch.
  const HOLD = 'Do not send the tech until the customer\u2019s approval is recorded.';
  const merged = new Set<string>();

  // Today's mHelp jobs. The column comes from mHelp's own ticket status where the schedule carries it; where it does not,
  // the clock places the card and the card says so. A past appointment is never taken as finished.
  if (src.schedule === null) unread.push('Today\u2019s mHelp schedule');
  else if (src.schedule) {
    const old = !src.schedule.readAt || now - src.schedule.readAt > SCHEDULE_FRESH_MS;
    if (old) stale.push('mHelp schedule' + (src.schedule.readAt ? ', last read ' + clock(src.schedule.readAt) : ', never read'));
    const seen = new Set<string>();
    for (const j of src.schedule.jobs) {
      const status = ((j as {ticketStatus?: TicketStatus}).ticketStatus ?? 'unverified') as TicketStatus;
      if (j.stage === 'withdrawn' || status === 'cancelled') continue;
      // Two appointments on one work order are one card.
      const key = j.ticket ? 'wo:' + j.ticket : 'job:' + j.id;
      if (seen.has(key)) continue; seen.add(key);
      const hit = j.ticket ? downByTicket.get(j.ticket) : undefined, unit = hit?.name;
      if (unit) merged.add(unit);
      const mains = Boolean(hit) && (hit!.power ?? powerOf(unit!)) !== 'solar' && !hit!.approved;
      const tech = j.tech || 'No tech assigned', what = [j.job, j.what].filter(Boolean).join(': ') || 'Job';
      const title = (unit ? unit + ' \u00b7 ' : '') + j.site + (j.ticket ? ' \u00b7 WO #' + j.ticket : ''), go: TodayGo = unit ? {unit} : {view: 'board'};
      const base = {id: key, title, go, stale: old};
      if (status === 'closed') add({...base, col: 'done', owner: tech, next: 'Closed in mHelp', when: 'Closed', you: false});
      else if (status === 'ready_billing') add({...base, col: 'waiting', owner: 'Billing', next: 'Ready for billing in mHelp', when: 'Bill it', you: false});
      else if (status === 'ready_ops') add({...base, col: 'waiting', owner: 'You', next: 'Ready for Ops review in mHelp: ' + what, when: 'Review it in mHelp', you: true});
      else if (mains) add({...base, col: 'waiting', owner: 'Customer', tag: CUSTOMER_OK, next: '110 V unit, service call open: ' + what + '. ' + HOLD, when: j.allDay ? 'Today' : 'Booked ' + clock(j.start), you: false})
      else if (j.stage === 'return') add({...base, col: 'waiting', owner: tech, next: 'Return trip needed: ' + what, when: 'Book the return in mHelp', you: false});
      else if (!j.tech) add({...base, col: 'ready', owner: 'Dispatch', next: 'Give this job a tech in mHelp: ' + what, when: j.allDay ? 'Today' : 'Starts ' + clock(j.start), you: false, late: !j.allDay && j.start < now});
      else if (status !== 'open' && j.stage === 'done') add({...base, col: 'doing', owner: tech, next: 'mHelp\u2019s job type says complete; the ticket status was not read, so it is not counted as finished: ' + what, when: 'Check it in mHelp', you: false, unverified: true});
      else if (!j.allDay && j.start <= now) add({...base, col: 'doing', owner: tech, next: (j.end < now ? 'Past its end time and not closed: ' : '') + what, when: (j.end < now ? 'Ended ' : 'Until ') + clock(j.end), you: false, late: j.end < now, unverified: status !== 'open'});
      else add({...base, col: 'ready', owner: tech, next: what, when: j.allDay ? 'Today' : 'Starts ' + clock(j.start), you: false});
    }
  }

  // Down units: the board's own list. What COS already did decides the column.
  const b = src.board;
  if (!b) unread.push('Fleet board (open it once so its count is current)');
  else for (const u of b.downUnits) {
    if (merged.has(u.name)) continue;
    const done = src.done?.[u.name] ?? [], ticket = done.find(d => d.k === 'ticket'), mail = done.find(d => d.k === 'email' && d.tone === 'done');
    const go: TodayGo = {unit: u.name}, title = u.name + ' is down', site = u.site ? u.site + '. ' : '', id = 'down:' + u.name;
    const when = 'Down since ' + (u.seen ? clock(u.seen) : 'unknown'), long = Boolean(u.seen && now - u.seen > 4 * 36e5);
    const power = u.power ?? powerOf(u.name), mains = power !== 'solar', unsure = power === 'unsure' ? ' (the site has 110 V and solar stands: check which)' : '';
    const why = u.why ? u.why.replace(/[.\s]*$/, '. ') : '';
    const follow = long ? ' Down over 4 hours: follow up with the customer.' : '';
    const wo = ticket ? (ticket.wo || ticketNo(ticket.text)) : '', ok = done.find(d => d.k === 'approved' && d.wo === wo);
    if (ticket && ok) add({id, col: 'doing', title, owner: 'Service', next: site + ticket.text + '. ' + ok.text + '. Put it on a route.', when, you: false, go});
    else if (ticket && !mains) add({id, col: 'doing', title, owner: 'Service', next: site + ticket.text, when, you: false, go});
    else if (ticket) add({id, col: 'waiting', title, owner: 'Customer', tag: CUSTOMER_OK,
      next: site + ticket.text + '. 110 V unit' + unsure + ': an open service call is not the customer\u2019s approval. ' + HOLD + ' Record it on the unit card under Customer approval.' + follow, when, you: false, late: long, go});
    else if (mains && mail) add({id, col: 'waiting', title, owner: 'Customer', tag: CUSTOMER_OK,
      next: site + mail.text + '. 110 V unit' + unsure + ': the customer checks the plug and outlet. If it stays down, get their approval in writing, then put it on a route.' + follow, when, you: false, late: long, go});
    else if (mains) add({id, col: 'ready', title, owner: 'IT',
      next: site + '110 V unit' + unsure + '. ' + why + 'Check the router, IP and cameras from COS, then ask the customer to check the plug and outlet. No tech until the customer authorizes the service call.', when, you: false, late: long, go});
    else if (mail) add({id, col: 'waiting', title, owner: 'IT', next: site + mail.text + '. Solar unit: no service call yet. Put it on a route if it stays down (no customer OK needed).', when, you: false, late: long, go});
    else add({id, col: 'ready', title, owner: 'IT', next: site + 'Solar unit. ' + why + 'Check the router, IP and cameras from COS. If it is still down, put it on a route: no customer OK needed.', when, you: false, late: long, go});
  }

  // Jobs and POs (the work desk).
  if (src.desk === null) unread.push('Jobs and POs');
  else if (src.desk) {
    const go: TodayGo = {workspace: 'Work Desk'};
    for (const j of src.desk.jobs) {
      const title = j.title + (j.unit ? ' \u00b7 ' + j.unit : '');
      if (j.status === 'done' && j.closed_at && dayOf(Date.parse(j.closed_at)) === today) add({id: 'desk:' + j.id, col: 'done', title, owner: j.tech, next: 'Finished', when: 'Closed ' + clock(Date.parse(j.closed_at)), you: false, go});
      if (j.status !== 'open') continue;
      if (j.helpOpen) add({id: 'desk:' + j.id, col: 'waiting', title, owner: 'You', next: first(j.tech) + ' asked: ' + j.helpOpen.need_text.slice(0, 160), when: 'Answer in Jobs and POs', you: true, go});
      else if (j.today?.result === 'done') add({id: 'desk:' + j.id, col: 'done', title, owner: j.tech, next: 'Reported done today', when: 'Today', you: false, go});
      else if (j.today) add({id: 'desk:' + j.id, col: 'doing', title, owner: j.tech, next: j.today.left_text ? 'Left: ' + j.today.left_text.slice(0, 160) : 'Worked on today, not finished', when: 'Carries to tomorrow', you: false, go});
      else add({id: 'desk:' + j.id, col: j.missed ? 'waiting' : 'ready', title, owner: j.tech, next: j.missed ? 'No report last workday: ' + first(j.tech) + ' reports on it today' : j.do_today.slice(0, 160),
        when: 'Report by the end of today', you: false, late: j.missed, go});
    }
    for (const p of src.desk.pos) {
      if (p.status === 'asked') add({id: 'po:' + p.id, col: 'waiting', title: 'PO for ' + p.vendor, owner: 'You', next: p.who + ' asks up to $' + p.amount_limit.toFixed(2) + ': ' + p.what.slice(0, 120), when: 'Approve or decline', you: true, go});
      else if (p.decided_at && dayOf(Date.parse(p.decided_at)) === today && p.status !== 'cancelled')
        add({id: 'po:' + p.id, col: 'done', title: 'PO for ' + p.vendor, owner: p.who, next: p.status === 'approved' ? 'Approved' + (p.po_number ? ', PO ' + p.po_number : '') : 'Declined', when: clock(Date.parse(p.decided_at)), you: false, go});
    }
  }

  // Trucks and handoffs (Tech Check).
  if (src.manager === null) unread.push('Trucks and handoffs');
  else if (src.manager) {
    const m = src.manager;
    for (const t of m.techs) {
      if (t.test) continue;
      const go: TodayGo = {section: 'trucks'}, title = t.name + '\u2019s truck';
      if (t.ready) add({id: 'truck:' + t.id, col: 'done', title, owner: t.name, next: 'Ready to leave the shop', when: t.inspection.at ? 'Inspected ' + clock(Date.parse(t.inspection.at)) : 'Today', you: false, go});
      else if (!t.inspection.done) add({id: 'truck:' + t.id, col: 'ready', title, owner: t.name, next: 'Morning inspection and truck check in Tech Check', when: 'Before leaving the shop', you: false, go});
      else add({id: 'truck:' + t.id, col: 'doing', title, owner: t.name, next: 'Inspection sent, the truck is not ready yet: finish every step in Tech Check', when: 'Before leaving the shop', you: false, go});
    }
    for (const x of m.exchanges ?? []) {
      if (isTest(x.to)) continue;
      const title = (x.items.join(', ') || 'Equipment') + ' to ' + x.to, go: TodayGo = {section: 'handoffs'};
      if (x.state === 'awaiting_service') add({id: 'hand:' + x.id, col: 'waiting', title, owner: x.to, next: first(x.to) + ' signs for it: Tech Check, Receive a unit', when: x.at ? 'Sent ' + clock(Date.parse(x.at)) : 'Waiting', you: false,
        late: Boolean(x.at && now - Date.parse(x.at) > 2 * 36e5), go});
      else if (x.state === 'discrepancy') add({id: 'hand:' + x.id, col: 'waiting', title, owner: 'IT', next: 'Came with a difference: read what ' + first(x.to) + ' wrote and settle it on the handoffs desk', when: 'Today', you: false, late: true, go});
    }
    const g = m.gaps;
    if (g) {
      for (const r of g.returns) add({id: 'ret:' + r.unit, col: 'ready', title: r.unit + ' came back', owner: 'IT', next: 'Check it in on Tech Check', when: r.hours != null ? 'Waiting ' + waited(r.hours) : 'Today', you: false, late: (r.hours ?? 0) > 24, go: {section: 'gaps'}});
      if (g.selftest && g.selftest.failed > 0) add({id: 'selftest', col: 'ready', title: 'Last night\u2019s handoff self-test failed', owner: 'IT', next: plural(g.selftest.failed, 'step') + ' failed' + (g.selftest.fails[0] ? ', first: ' + g.selftest.fails[0].step : ''), when: 'Before the techs start', you: false, late: true, go: {section: 'gaps'}});
    }
  }

  // Investigations: COS works them; only a question or a finished report needs the manager.
  if (src.cases === null) unread.push('Investigations');
  else for (const c of src.cases ?? []) {
    const go: TodayGo = {view: 'investigations'}, title = c.title || 'Investigation';
    if (c.status === 'queued' || c.status === 'running') add({id: 'case:' + c.id, col: 'doing', title, owner: 'COS', next: c.stage || 'Collecting footage', when: c.progress ? Math.round(c.progress) + '% done' : 'Working', you: false, go});
    else if (c.status === 'needs_input') add({id: 'case:' + c.id, col: 'waiting', title, owner: 'You', next: 'Answer: ' + (c.question || 'COS has a question'), when: 'Stopped until answered', you: true, go});
    else if (c.status === 'failed') add({id: 'case:' + c.id, col: 'waiting', title, owner: 'You', next: 'Stopped: start it again or cancel it', when: 'Stopped', you: true, go});
    else if (c.status === 'ready') add({id: 'case:' + c.id, col: 'waiting', title, owner: 'You', next: 'Read the report, then approve it', when: 'Ready for approval', you: true, go});
  }

  // Text replies COS could not act on, and holidays waiting for the OK: the manager's decisions.
  if (src.replies === null) unread.push('Text replies');
  else if (src.replies?.open.length) add({id: 'replies', col: 'waiting', title: plural(src.replies.open.length, 'text reply', 'text replies') + ' to read', owner: 'You', next: 'COS could not act on them by itself', when: 'Text customers, Replies', you: true, go: {workspace: 'Text customers'}});

  const cols = {ready: [], doing: [], waiting: [], done: []} as Record<OpsColumn, OpsCard[]>;
  // Late first, then the manager's own decisions, then in the order the sources gave.
  const rank = (c: OpsCard) => (c.late ? 0 : 2) + (c.you ? 0 : 1);
  for (const c of [...cards].sort((a, c2) => rank(a) - rank(c2))) cols[c.col].push(c);
  return {cards, cols, you: cards.filter(c => c.you).length, late: cards.filter(c => c.late && c.col !== 'done').length, unread, stale};
}
