// The manager's first screen (James Martin, 28 Dec 2026: "this should have the best view. should show everything i need to
// look at and everything needing my attention"). One list for the desk (the board's Manager tab) and the phone (ManagerPhone),
// so the two always say the same. Pure: it reads nothing. The facts come from needsYou.ts and the Manager snapshot.
import {managerWorkOrders, type WorkOrders} from './managerWorkOrders';
import {needList, type NeedItem, type NeedSources} from './needsYou';
import {shelfTally, type ManagerSnapshot, type ManagerTech} from './managerBridge';

export type TodayTone = 'bad' | 'warn' | 'info';
/** Exactly one is set: a unit's card, a board tab, a Manager section, or another COS screen. */
export type TodayGo = {unit?: string; view?: string; section?: string; workspace?: string};
export type TodayUnit = {name: string; site: string; why: string};
export type TodayRow = {id: string; tone: TodayTone; title: string; detail: string; todo: string; button: string; go: TodayGo; units?: TodayUnit[]};
export type TodayTile = {key: string; value: string; label: string; tone: 'bad' | 'warn' | 'ok' | 'none'; go: TodayGo};
export type TodayFact = {tone: 'ok' | 'bad' | 'warn' | 'none'; label: string; text: string};
export type TodayTruck = {id: string; name: string; ready: boolean; facts: TodayFact[]};
export type Today = {headline: string; act: number; rows: TodayRow[]; tiles: TodayTile[]; trucks: TodayTruck[]; unread: string[]; workOrders: WorkOrders};

const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const isTest = (name: string) => /^test\b/i.test(name.trim());
const clock = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'}) : '';
const waited = (iso: string | null, now: number) => { const h = iso ? (now - Date.parse(iso)) / 36e5 : 0; return h >= 48 ? Math.round(h / 24) + ' days' : h >= 1 ? Math.floor(h) + ' h' : ''; };
const RANK: Record<TodayTone, number> = {bad: 0, warn: 1, info: 2};

/** What each tech still has to sign for, oldest first. Test accounts are left out. */
function toSign(m: ManagerSnapshot) {
  const by = new Map<string, {units: string[]; since: string | null}>();
  for (const x of m.exchanges ?? []) if (x.state === 'awaiting_service' && !isTest(x.to)) {
    const have = by.get(x.to) ?? {units: [], since: null};
    have.units.push(...x.items); if (x.at && (!have.since || x.at < have.since)) have.since = x.at;
    by.set(x.to, have);
  }
  return by;
}
function truck(t: ManagerTech, sign: string[]): TodayTruck {
  const facts: TodayFact[] = [], i = t.inspection;
  facts.push(!i.done ? {tone: 'bad', label: 'Inspection', text: 'Not done today'}
    : !i.truck || i.trailer === 'not_done' ? {tone: 'bad', label: 'Inspection', text: 'Sent ' + clock(i.at) + ', but not every item passed'}
      : {tone: 'ok', label: 'Inspection', text: 'Done ' + clock(i.at) + (i.trailer === 'not_taking' ? ', no trailer' : ', trailer too')});
  if (sign.length) facts.push({tone: 'warn', label: 'To sign for', text: sign.join(', ')});
  // A unit already sent and only waiting for a signature is not something IT still has to find.
  const coming = (type: string) => sign.some(name => name.toLowerCase().startsWith(type.toLowerCase() + ' '));
  const gone = t.units.filter(u => u.status === 'missing' && !coming(u.type)).map(u => u.type), used = t.units.filter(u => u.status === 'used' && !coming(u.type)).map(u => u.type);
  if (gone.length + used.length) facts.push({tone: 'bad', label: 'Needs from IT', text: [...gone, ...used.map(u => u + ' (last one was used)')].join(', ')});
  const on = t.units.filter(u => u.status === 'assigned' && u.tag).map(u => u.type + ' ' + u.tag);
  if (on.length) facts.push({tone: 'ok', label: 'On the truck', text: on.join(', ')});
  const sims = t.sims.filter(s => s.status !== 'assigned').length, low = t.stock.filter(s => s.have < s.need);
  if (sims) facts.push({tone: 'bad', label: 'SIM cards', text: plural(sims, 'card') + ' short'});
  if (low.length) facts.push({tone: 'bad', label: 'Batteries', text: low.length === t.stock.length && low.every(s => s.have === 0) ? 'None counted' : low.map(s => s.label + ' ' + s.have + ' of ' + s.need).join(', ')});
  if (t.stockCheck.state === 'verify') facts.push({tone: 'warn', label: 'Truck check', text: 'Waiting on ' + t.name});
  else if (t.stockCheck.state === 'done') facts.push({tone: 'ok', label: 'Truck check', text: 'Done ' + clock(t.stockCheck.at)});
  return {id: t.id, name: t.name, ready: t.ready, facts};
}
/** Same kind and same words more than once: one row that counts them. */
function merged(items: NeedItem[], go: (i: NeedItem) => {go: TodayGo; button: string}): TodayRow[] {
  const groups = new Map<string, NeedItem[]>();
  for (const i of items) { const key = i.kind + '|' + i.title; groups.set(key, [...(groups.get(key) ?? []), i]); }
  return [...groups.values()].map(g => ({id: g[0].id, tone: g[0].tone, title: g.length > 1 ? g[0].title + ' (' + g.length + ')' : g[0].title,
    detail: g.map(i => i.detail).filter(Boolean).join('  \u2022  '), todo: g[0].todo, ...go(g[0])}));
}
const goFor = (i: NeedItem): {go: TodayGo; button: string} =>
  i.kind === 'case' ? {go: {view: 'investigations'}, button: 'Open Investigate'} : i.kind === 'fix' ? {go: {view: 'punch'}, button: 'Open the Fix list'}
    : i.kind === 'handoff' || i.kind === 'selftest' ? {go: {section: 'gaps'}, button: 'Open the handoff check'}
      : i.kind === 'down' ? {go: {view: 'board'}, button: 'Open the board'} : {go: {workspace: i.go.workspace}, button: i.go.label};

/** `sd` is the SD tab's own number where the board has it; leave it out where it does not. */
export function managerToday(src: NeedSources, now = Date.now(), sd?: number | null): Today {
  const list = needList(src, now), rows: TodayRow[] = [], tiles: TodayTile[] = [], m = src.manager ?? null;
  const b = src.board && !list.unread.some(u => u.startsWith('Fleet board')) ? src.board : null;
  if (b) {
    tiles.push({key: 'down', value: String(b.down), label: b.down === 1 ? 'unit down' : 'units down', tone: b.down ? 'bad' : 'ok', go: {view: 'board'}});
    if (b.down) rows.push({id: 'down', tone: 'bad', title: plural(b.down, 'unit is', 'units are') + ' down', detail: '', todo: 'Tap a unit for what it likely needs and what to bring.', button: 'See them on the board', go: {view: 'board'},
      units: b.downUnits.map(u => ({name: u.name, site: u.site, why: u.why ?? ''}))});
  }
  let trucks: TodayTruck[] = [];
  if (m) {
    const sign = toSign(m), real = m.techs.filter(t => !t.test);
    trucks = real.map(t => truck(t, sign.get(t.name)?.units ?? [])).sort((a, c) => Number(a.ready) - Number(c.ready) || a.name.localeCompare(c.name));
    const not = trucks.filter(t => !t.ready), ready = trucks.length - not.length;
    if (trucks.length) tiles.push({key: 'trucks', value: ready + ' of ' + trucks.length, label: 'trucks ready', tone: not.length ? 'bad' : 'ok', go: {section: 'trucks'}});
    if (not.length) rows.push({id: 'trucks', tone: 'bad', title: plural(not.length, 'truck is', 'trucks are') + ' not ready',
      detail: not.map(t => { const f = t.facts.filter(x => x.tone === 'bad' && x.label !== 'SIM cards' && x.label !== 'Batteries').map(x => x.label === 'Inspection' ? 'inspection ' + x.text.toLowerCase() : 'needs ' + x.text), w = t.facts.find(x => x.label === 'To sign for');
        return t.name + ': ' + ([...(w ? ['has to sign for ' + w.text] : []), ...f].join('; ') || 'stock check not done'); }).join('  \u2022  '),
      todo: 'They should not leave the shop until their truck says ready.', button: 'Open the trucks', go: {section: 'trucks'}});
    const open = [...sign.values()].reduce((n, s) => n + s.units.length, 0);
    if (m.exchanges) tiles.push({key: 'sign', value: String(open), label: open === 1 ? 'unit waiting for a signature' : 'units waiting for a signature', tone: open ? 'warn' : 'ok', go: {section: 'handoffs'}});
    for (const [name, s] of sign) rows.push({id: 'sign:' + name, tone: 'warn', title: name + ' has not signed for ' + plural(s.units.length, 'unit'), detail: s.units.join(', ') + (waited(s.since, now) ? ', waiting ' + waited(s.since, now) : ''),
      todo: 'Ask ' + name.split(' ')[0] + ' to open Tech Check and tap Receive a unit.', button: 'Open the handoffs', go: {section: 'handoffs'}});
    for (const x of m.exchanges ?? []) if (x.state === 'discrepancy' && !isTest(x.to)) rows.push({id: 'diff:' + x.id, tone: 'bad', title: (x.items.join(', ') || 'A handoff') + ' came with a problem', detail: x.from + ' to ' + x.to,
      todo: 'Read what ' + x.to.split(' ')[0] + ' wrote, then settle it on the handoffs desk.', button: 'Open the handoffs', go: {section: 'handoffs'}});
    if (m.shelf) {
      const s = shelfTally(m.shelf), short = s.short.reduce((n, k) => n + k.short, 0);
      tiles.push({key: 'shelf', value: String(s.ready), label: s.ready === 1 ? 'unit ready on the shelf' : 'units ready on the shelf', tone: short ? 'warn' : 'ok', go: {section: 'shelf'}});
      if (short) rows.push({id: 'shelf', tone: 'warn', title: s.ready ? 'The shelf is short ' + plural(short, 'unit') : 'The shelf is empty', detail: 'IT needs to get ready: ' + s.short.map(k => k.short + ' ' + k.type).join(', '),
        todo: 'Ask IT to test them and add them to Shelf stock.', button: 'Open the shelf', go: {section: 'shelf'}});
    }
  }
  if (src.cases) { const n = src.cases.filter(c => ['needs_input', 'failed', 'ready'].includes(c.status)).length; tiles.push({key: 'cases', value: String(n), label: n === 1 ? 'investigation waiting on you' : 'investigations waiting on you', tone: n ? 'warn' : 'ok', go: {view: 'investigations'}}); }
  if (typeof sd === 'number') {
    tiles.push({key: 'sd', value: String(sd), label: 'SD card checks to do', tone: sd ? 'warn' : 'ok', go: {view: 'sd'}});
    if (sd) rows.push({id: 'sd', tone: 'warn', title: plural(sd, 'camera') + ' did not pass the SD card check', detail: 'From last night\u2019s recording check.', todo: 'Open SD cards: each one says who does it and what to do.', button: 'Open SD cards', go: {view: 'sd'}});
  }
  // Everything else the Needs you list knows. What is said above in better words is not said twice.
  const said = (i: NeedItem) => i.kind === 'down' || i.kind === 'truck' || i.id.startsWith('late:') && Boolean(m?.exchanges);
  rows.push(...merged(list.items.filter(i => !said(i)), goFor));
  rows.sort((a, c) => RANK[a.tone] - RANK[c.tone]);
  const workOrders=managerWorkOrders(src.schedule,m,now);
  if(src.schedule!==undefined&&!workOrders.fresh)list.unread.push('MHelp work order schedule');
  const act = rows.filter(r => r.tone !== 'info').length+workOrders.rows.filter(w=>w.tone==='warn'||w.tone==='bad').length;
  return {act, rows, tiles, trucks, workOrders, unread: list.unread, headline: act ? plural(act, 'thing needs', 'things need') + ' you' : list.unread.length ? 'Nothing found, but not everything could be read' : 'Nothing needs you right now'};
}
