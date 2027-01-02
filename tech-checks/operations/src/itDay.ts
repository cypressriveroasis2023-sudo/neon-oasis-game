// My day for IT (James Martin, 1 Jan 2027, 11:26 AM CT: "I would like Victor to have the same look and feel when he
// opens his phone ... they can see what they need to do, what they need to send back and take in and things they
// haven't done to close jobs out"). This file is the list itself: pure, no reads.
// It is built from records only: what Tech Check has waiting for IT (cos-field-jobs it_day), the IT jobs James put on
// the work desk (cos-work-desk), and the SD check's own "COS tried and could not fix" units, sorted by the same
// sdIssues() the Owner's Home uses, so Victor's Cameras number is James's Could not fix number.
import {sdIssues, sdRows, sdNightsText, type SdIssueUnit} from './sdReport';
import type {SdReport} from './sdCards';
import type {DayMine, DeskJob} from './workDesk';

export type ItShop = {
  takeIn: {id: string; what: string; from: string; when: string; days: number; swap: string; note: string; review: boolean}[];
  unsigned: {what: string; to: string; when: string; days: number; why: string}[];
  differences: {what: string; to: string; when: string}[];
  trucks: {tech: string; type: string; why: string; ready: number}[];
  shelf: {family: string; ready: number}[];
  /** How many of each kind the shelf wants. An older server does not send it; the shelf never wants fewer than 2. */
  shelfWant?: number;
  shelfLow: {family: string; ready: number; want: number}[];
  notReady: {what: string; needs: string; note: string; when: string}[];
  repairs: {what: string; problem: string; from: string; when: string; days: number}[];
  asks: {id: string; job: string; text: string; tech: string; site: string; ticket: string; when: string}[];
};
export type ItGroup = 'late' | 'in' | 'out' | 'cams' | 'james';
export type ItFilter = 'all' | ItGroup;
export type ItAct = {kind: 'unit'; unit: string} | {kind: 'techcheck'} | {kind: 'shelf'} | {kind: 'work'};
export type ItCard = {id: string; group: ItGroup; title: string; where: string; pill: string; tag: string; detail: string; todo: string; late: boolean;
  primary: {label: string; act: ItAct} | null; second: {label: string; act: ItAct} | null};
export type ItSources = {
  /** What Tech Check has waiting for IT. null = could not be read, undefined = not there for this sign-in. */ shop?: ItShop | null;
  /** The IT jobs on the work desk. null = could not be read, undefined = the desk is not there. */ jobs?: DeskJob[] | null;
  /** His own schedule for today (the Owner sets it). null = could not be read, undefined = not there. */ mine?: DayMine | null;
  /** Last night's SD check. null = could not be read, undefined = not offered to this sign-in. */ sd?: SdReport | null;
};
export type ItDay = {cards: ItCard[]; counts: Record<ItFilter, number>; line: string; unread: string[]; good: {id: string; title: string; detail: string}[];
  /** Each kind on the shelf, with whether it has as many ready as the shelf wants. */ shelf: {family: string; ready: number; ok: boolean}[] | null; sdDay: string | null};

const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const first = (name: string) => name.trim().split(/\s+/)[0] || 'The tech';
const centralDay = (now: number) => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
const waited = (days: number) => days <= 0 ? '' : days === 1 ? 'Since yesterday' : 'Waiting ' + days + ' days';
const an = (word: string) => (/^[aeiou]/i.test(word) ? 'an ' : 'a ') + word;

function camCard(u: SdIssueUnit): ItCard {
  const access = u.kind === 'access';
  const todo = u.rows.map(x => x.todo).find(Boolean) || (access ? 'Fix the camera login on the unit card.' : 'Look at the unit card. If it needs hands on site, tell James.');
  return {id: 'cam:' + u.unit, group: 'cams', title: u.unit, where: u.customer || '', pill: access ? 'Camera login' : 'Not recording', tag: sdNightsText(u.nights), late: false,
    detail: u.cos?.text || 'COS could not get it recording again.', todo, primary: {label: 'Open unit', act: {kind: 'unit', unit: u.unit}}, second: null};
}

/** Everything for the screen. The sources and `now` are handed in, so the same inputs always give the same day. */
export function itDay({shop: shopAll, jobs, sd: sdAll, mine}: ItSources, now = Date.now()): ItDay {
  // A shop tech (Teddy, 1 Jan 2027) has his own list and the work James gives him, not IT's returns, shelf and cameras.
  const shopTech = mine?.kind === 'shop', shop = shopTech ? undefined : shopAll, sd = shopTech ? undefined : sdAll;
  const cards: ItCard[] = [], unread: string[] = [], good: ItDay['good'] = [];
  const techCheck = (label: string) => ({label, act: {kind: 'techcheck'} as ItAct}), shelfGo = {label: 'Open the shelf', act: {kind: 'shelf'} as ItAct};

  if (shop === null) unread.push('What the shop has waiting (returns, handoffs, the shelf)');
  else if (shop) {
    // Not closed out: a handoff a tech signed with a difference stays open until IT settles it.
    for (const [i, d] of shop.differences.entries()) cards.push({id: 'diff:' + i, group: 'late', title: `${first(d.to)} signed for ${d.what} with a difference`, where: 'Signed ' + d.when, pill: 'Difference to settle', tag: '', late: true,
      detail: 'What the tech received is not what the handoff says.', todo: 'Open the handoff in Tech Check and settle it.', primary: techCheck('Open Tech Check'), second: null});
    // Take in: what Service brought back, oldest first, then the units still in repair.
    for (const r of shop.takeIn) cards.push({id: 'in:' + r.id, group: 'in', title: `${r.what} from ${first(r.from)}`, where: 'Sent back ' + r.when, pill: r.review ? 'Check the number first' : 'Waiting for check-in', tag: waited(r.days), late: r.days >= 2,
      detail: [r.swap, r.note ? `${first(r.from)} wrote: "${r.note}"` : ''].filter(Boolean).join(' \u00b7 '),
      todo: r.review ? 'The number the tech typed did not match. Read the plate, then check it in.' : 'Check it in: the six checks and a photo.', primary: techCheck('Check it in'), second: null});
    for (const [i, q] of shop.repairs.entries()) cards.push({id: 'repair:' + i, group: 'in', title: q.what + ' is in repair', where: ['Since ' + q.when, q.from ? 'came from ' + first(q.from) : ''].filter(Boolean).join(' \u00b7 '), pill: 'In repair', tag: waited(q.days), late: q.days >= 7,
      detail: q.problem ? `Problem: "${q.problem}"` : '', todo: 'Fix it, then put it back on the shelf under Units in repair.', primary: techCheck('Open Tech Check'), second: null});
    // Send out: what the techs asked for, a truck with a gap, a shelf kind running low, and units waiting on a part.
    for (const a of shop.asks) cards.push({id: 'ask:' + a.id, group: 'out', title: `${first(a.tech)} needs equipment from the shop`, where: [a.site, a.ticket ? 'Ticket #' + a.ticket : '', 'asked ' + a.when].filter(Boolean).join(' \u00b7 '), pill: 'A tech asked', tag: '', late: false,
      detail: `"${a.text}"`, todo: 'Get it ready and hand it off in Tech Check.', primary: techCheck('Open Tech Check'), second: null});
    for (const [i, t] of shop.trucks.entries()) cards.push({id: 'truck:' + i, group: 'out', title: `${first(t.tech)} needs ${an(t.type)}`, where: `For ${first(t.tech)}'s truck \u00b7 ${t.why}`, pill: t.ready ? 'Ready on the shelf' : 'None ready', tag: '', late: false,
      detail: t.ready ? `The shelf has ${t.ready} ready.` : `No ${t.type} is ready on the shelf.`, todo: t.ready ? 'Check one out to the truck.' : `Test ${an(t.type)} onto the shelf first, then check it out.`, primary: t.ready ? techCheck('Check one out') : shelfGo, second: t.ready ? shelfGo : null});
    for (const s of shop.shelfLow) cards.push({id: 'shelf:' + s.family, group: 'out', title: `Shelf is low: ${s.family}`, where: `${s.ready} of ${s.want} ready`, pill: s.ready ? 'Low' : 'None ready', tag: '', late: false,
      detail: '', todo: `Test ${s.want - s.ready} more onto the shelf.`, primary: shelfGo, second: null});
    for (const [i, w] of shop.notReady.entries()) cards.push({id: 'wait:' + i, group: 'out', title: `${w.what} is not ready yet`, where: 'On the shelf list since ' + w.when, pill: 'Waiting on a part', tag: '', late: false,
      detail: [w.needs ? 'Needs: ' + w.needs : '', w.note ? `"${w.note}"` : ''].filter(Boolean).join(' \u00b7 '), todo: 'When it has what it needs, test it onto the shelf.', primary: shelfGo, second: null});
    for (const [i, u] of shop.unsigned.entries()) good.push({id: 'unsigned:' + i, title: `${first(u.to)} has not signed for ${u.what}`, detail: ['sent ' + u.when, u.why].filter(Boolean).join(' \u00b7 ')});
  }

  // From James: the IT jobs on the work desk. One with no report for the last workday is not closed out.
  if (jobs === null) unread.push('Your jobs from James');
  else if (jobs) {
    const open = jobs.filter(j => j.status === 'open').sort((a, b) => Number(b.missed) - Number(a.missed) || a.created_at.localeCompare(b.created_at));
    for (const j of open) {
      const answer = j.last?.help_answer ? `James answered: "${j.last.help_answer}"` : '';
      const where = [j.unit, j.carried ? 'carried over' : 'new today'].filter(Boolean).join(' \u00b7 ');
      if (j.today) { good.push({id: 'job:' + j.id, title: 'Reported today: ' + j.title, detail: j.today.result === 'done' ? 'Done' : 'Not done. Left: ' + j.today.left_text}); continue; }
      if (j.missed) cards.push({id: 'job:' + j.id, group: 'late', title: j.title, where, pill: 'No report sent', tag: '', late: true,
        detail: ['No report came in for the last workday.', answer].filter(Boolean).join(' '), todo: 'Send your report, even if it is not done.', primary: {label: 'Send my report', act: {kind: 'work'}}, second: null});
      else cards.push({id: 'job:' + j.id, group: 'james', title: j.title, where, pill: j.carried ? 'Carried over' : 'Today', tag: '', late: false,
        detail: [j.problem, answer].filter(Boolean).join(' '), todo: j.do_today, primary: {label: 'Report on it', act: {kind: 'work'}}, second: j.unit ? {label: 'Open unit', act: {kind: 'unit', unit: j.unit}} : null});
    }
    for (const j of jobs.filter(x => x.status === 'done' && x.closed_at && centralDay(Date.parse(x.closed_at)) === centralDay(now))) good.push({id: 'done:' + j.id, title: 'Finished today: ' + j.title, detail: ''});
  }

  // Cameras: the SD check's own "a person has to look" units, the same ones as the Owner's Could not fix.
  let sdDay: string | null = null;
  if (sd === null) unread.push('SD card check');
  else if (sd) {
    sdDay = sd.day;
    const issues = sdIssues(sdRows(sd.cameras, null, now), sd as never, centralDay(now));
    for (const u of [...issues.access, ...issues.card]) if (u.cos?.state === 'physical') cards.push(camCard(u));
  }

  const n = (g: ItGroup) => cards.filter(c => c.group === g).length;
  const counts: Record<ItFilter, number> = {late: n('late'), in: n('in'), out: n('out'), cams: n('cams'), james: n('james'), all: cards.length};
  const old = cards.filter(c => c.late).length;
  const line = (counts.all ? plural(counts.all, 'thing needs', 'things need') + ' you today.' + (old ? ' ' + (old === 1 ? '1 is' : old + ' are') + ' left over.' : '')
    : unread.length ? 'Nothing found so far.' : 'Nothing is waiting on you right now.');
  if (mine === null) unread.push('Your schedule for today');
  const want = Math.max(2, Math.floor(Number(shop?.shelfWant)) || 0);
  return {cards, counts, line, unread, good, shelf: shop ? shop.shelf.map(s => ({...s, ok: s.ready >= want})) : null, sdDay};
}

export const IT_GROUPS: {key: ItGroup; title: string; note: string; tile: string; none: string}[] = [
  {key: 'late', title: 'Not closed out', note: 'Left over. Finish these first.', tile: 'Not closed', none: 'Nothing is left over.'},
  {key: 'in', title: 'Take in', note: 'Equipment techs brought back. Check it in.', tile: 'Take in', none: 'Nothing is waiting for check-in.'},
  {key: 'out', title: 'Send out', note: 'What the techs and the shelf need from you.', tile: 'Send out', none: 'No truck or tech is waiting on equipment, and the shelf is stocked.'},
  {key: 'cams', title: 'Cameras COS could not fix', note: 'COS tried. A person has to look.', tile: 'Cameras', none: 'Nothing COS tried is left unfixed.'},
  {key: 'james', title: 'From James', note: 'Jobs he put on your list.', tile: 'From James', none: 'No job from James is waiting on a report.'},
];
