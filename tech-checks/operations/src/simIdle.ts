// Idle SIMs (More > Idle SIMs). James Martin, 23 Dec 2026, upgrade 7 of eight: the SIM cards COS is likely still
// paying for on routers that have gone dark. Pure: no reads here. Tech Check cos-sim-idle gives the facts (routers
// offline in every half-hour InHand pull for 14 days or more, where mHelp places each unit, routers on the InHand
// account that sit on no unit, the SIM drawer); this file sorts them into what to do.
//
// COS cannot see the carrier's bill. Nothing here says a SIM is active: it says the router is dark and where the unit
// is, and the screen says the rest is the vendor's list. A cost is printed only from a price James types himself.
import {buildSheetPdf, type ReportLogo, type Section, type SheetReport} from './ownerReport';

export type IdleRouter = {
  unit: string; serial: string; model?: string; carrier?: string; since: string; atLeast: boolean; inhandLast?: string;
  placement?: 'FIELD' | 'SHOP'; held: boolean; onMhelp: boolean; mhelpName?: string; site?: string; cameras: number;
  askedAt?: string; keptAt?: string; keptBy?: string; keptUntil?: string;
};
export type IdleUnlinked = {serial: string; name?: string; model?: string; lastSeen?: string; keptAt?: string; keptBy?: string; keptUntil?: string};
export type IdleData = {
  at: string; pullAt?: string; watchSince?: string; mhelpAt?: string; routers: IdleRouter[]; unlinked: IdleUnlinked[];
  other: {mofi: number; noSerial: number; watched: number; online: number};
  drawer: {inDrawer: number; onTruck: number; total: number; oldest?: string; carriers: Record<string, number>};
  canKeep: boolean;
};

const DAY = 864e5;
/** The server lists nothing once the newest good InHand pull is older than this, so an empty list then proves nothing. */
export const PULL_FRESH_MS = 75 * 6e4;
/** The server places a unit only from an mHelp list read in the last day. Older than that, "not on mHelp" proves nothing. */
export const MHELP_FRESH_MS = 24 * 36e5;
export const IDLE_DAYS = 14;
const SERIAL = /^[A-Z0-9-]{6,40}$/;
const str = (v: unknown, max = 120) => typeof v === 'string' && v.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim() ? v.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, max) : undefined;
const time = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : undefined;
const count = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
const obj = (v: unknown): Record<string, unknown> | null => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;

/** Reads the function's answer strictly: a row without a serial and a readable dark-since time is dropped, never guessed. */
export function parseIdle(json: unknown): IdleData | null {
  const j = obj(json);
  if (!j || !time(j.at) || !Array.isArray(j.routers) || !Array.isArray(j.unlinked)) return null;
  const keep = (r: Record<string, unknown>) => ({keptAt: time(r.keptAt), keptBy: str(r.keptBy, 80), keptUntil: time(r.keptUntil)});
  const routers: IdleRouter[] = [];
  for (const raw of j.routers) {
    const r = obj(raw); if (!r) continue;
    const serial = (str(r.serial, 40) || '').toUpperCase(), unit = str(r.unit), since = time(r.since);
    if (!SERIAL.test(serial) || !unit || !since) continue;
    routers.push({unit, serial, model: str(r.model, 60), carrier: str(r.carrier, 40), since, atLeast: r.atLeast !== false, inhandLast: time(r.inhandLast),
      placement: r.placement === 'FIELD' || r.placement === 'SHOP' ? r.placement : undefined, held: r.held === true, onMhelp: r.onMhelp === true,
      mhelpName: str(r.mhelpName), site: str(r.site), cameras: count(r.cameras), askedAt: time(r.askedAt), ...keep(r)});
  }
  const unlinked: IdleUnlinked[] = [];
  for (const raw of j.unlinked) {
    const r = obj(raw); if (!r) continue;
    const serial = (str(r.serial, 40) || '').toUpperCase();
    if (!SERIAL.test(serial)) continue;
    unlinked.push({serial, name: str(r.name), model: str(r.model, 60), lastSeen: time(r.lastSeen), ...keep(r)});
  }
  const o = obj(j.other) || {}, d = obj(j.drawer) || {}, carriers: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(d.carriers) || {})) { const name = str(k, 40); if (name && count(v)) carriers[name] = count(v); }
  return {at: time(j.at)!, pullAt: time(j.pullAt), watchSince: time(j.watchSince), mhelpAt: time(j.mhelpAt), routers, unlinked,
    other: {mofi: count(o.mofi), noSerial: count(o.noSerial), watched: count(o.watched), online: count(o.online)},
    drawer: {inDrawer: count(d.inDrawer), onTruck: count(d.onTruck), total: count(d.total), oldest: time(d.oldest), carriers}, canKeep: j.canKeep === true};
}

export type IdleGroupKey = 'shop' | 'gone' | 'unlinked' | 'check' | 'field' | 'asked' | 'kept';
export type IdleRow = {
  key: string; serial: string; title: string; unit?: string; carrier?: string; model?: string; days: number;
  /** The one line that says how long it has been dark and how COS knows. */
  dark: string; sub?: string; kept?: string; asked?: string; group: IdleGroupKey;
};
export type IdleGroup = {key: IdleGroupKey; title: string; say: string; todo: string; rows: IdleRow[]; counts: boolean; tone: 'bad' | 'warn' | 'info'};
export type IdleReport = {
  madeAt: number; headline: string; summary: string; toDecide: number; stale: string; monthly: number | null;
  facts: {label: string; value: string; bad?: boolean}[]; groups: IdleGroup[]; notes: string[]; carriers: [string, number][];
};

const TZ = 'America/Chicago';
const fmtDay = new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric', timeZone: TZ});
const fmtYear = new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ});
const yearOf = (ms: number) => new Intl.DateTimeFormat('en-US', {year: 'numeric', timeZone: TZ}).format(new Date(ms));
/** "Nov 26", or "Sep 24, 2024" when it is not this year. */
export const idleDay = (iso: string, now: number) => { const ms = Date.parse(iso); return (yearOf(ms) === yearOf(now) ? fmtDay : fmtYear).format(new Date(ms)); };
const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many);
const daysSince = (iso: string, now: number) => Math.max(0, Math.floor((now - Date.parse(iso)) / DAY));
export const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
/** A price a person typed: 0.01 to 999.99 dollars, else nothing. */
export const readPrice = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\$?\s*\d{1,3}(\.\d{1,2})?\s*$/.test(v) ? Number(v.replace(/[$\s]/g, '')) : NaN;
  return Number.isFinite(n) && n > 0 && n < 1000 ? Math.round(n * 100) / 100 : null;
};

const GROUPS: Record<IdleGroupKey, Omit<IdleGroup, 'rows'>> = {
  shop: {key: 'shop', title: 'In the shop, router dark', counts: true, tone: 'bad',
    say: 'mHelp has the unit in the shop and its router has not been online.',
    todo: 'Going back out soon? Tap Keep. If not, open the unit and email the vendor to cancel the SIM.'},
  gone: {key: 'gone', title: 'Not on mHelp any more', counts: true, tone: 'bad',
    say: 'COS has a router for this unit, but mHelp does not list the unit.',
    todo: 'If the unit is retired, cancel its SIM. If it was renamed, fix the router link first.'},
  unlinked: {key: 'unlinked', title: 'On the InHand account, on no unit', counts: true, tone: 'bad',
    say: 'InHand still lists the router. COS has it on no unit, and it has been dark a long time.',
    todo: 'Give the serial to the vendor and ask if its line is still active. Cancel it, or tap Keep if it is a spare.'},
  check: {key: 'check', title: 'Placement not confirmed', counts: false, tone: 'warn',
    say: 'mHelp\u2019s record is on hold or unclear, so COS will not place the unit.',
    todo: 'Clear the hold in mHelp or on the Fix list first. Then it lands in the right list here.'},
  field: {key: 'field', title: 'In the field and dark', counts: false, tone: 'warn',
    say: 'mHelp has the unit on a customer site. That is a repair, not a SIM to cancel.',
    todo: 'Send a tech. It is on the Fleet board\u2019s down list.'},
  asked: {key: 'asked', title: 'Cancel already emailed', counts: false, tone: 'info',
    say: 'A SIM cancellation went to the vendor from COS for this unit.',
    todo: 'Nothing to do unless the vendor has not confirmed.'},
  kept: {key: 'kept', title: 'Kept on purpose', counts: false, tone: 'info',
    say: 'You chose to keep these SIMs. Each one comes back to the list after 90 days.',
    todo: 'Tap Stop keeping to put one back on the list now.'},
};
const ORDER: IdleGroupKey[] = ['shop', 'gone', 'unlinked', 'check', 'field', 'asked', 'kept'];

/** How long it has been dark, and what that rests on. */
function darkLine(r: IdleRouter, now: number, watchSince?: string): {dark: string; sub?: string} {
  const days = daysSince(r.since, now), since = Date.parse(r.since), last = r.inhandLast ? Date.parse(r.inhandLast) : NaN;
  if (Number.isFinite(last) && last >= since - 1000) return {dark: `Dark ${plural(days, 'day')}. InHand last saw it connect ${idleDay(r.since, now)}.`};
  const before = Number.isFinite(last) ? `InHand\u2019s last connection before that: ${idleDay(r.inhandLast!, now)}.` : undefined;
  if (!r.atLeast) return {dark: `Dark ${plural(days, 'day')}, since ${idleDay(r.since, now)}.`, sub: before};
  const fromWatch = watchSince && Math.abs(Date.parse(watchSince) - since) < 6e4;
  return {dark: `Dark at least ${plural(days, 'day')}: not online once since ${fromWatch ? 'COS began watching on' : 'it was linked on'} ${idleDay(r.since, now)}.`, sub: before};
}

/** Sorts the facts into what to do. `price` is dollars a month for one line, typed by James; without it no money is printed. */
export function idleReport(data: IdleData, now: number, price: number | null = null): IdleReport {
  const rows: IdleRow[] = [];
  const keptText = (k: {keptAt?: string; keptBy?: string; keptUntil?: string}) => k.keptAt && k.keptUntil && Date.parse(k.keptUntil) > now
    ? `Kept ${idleDay(k.keptAt, now)}${k.keptBy ? ' by ' + k.keptBy : ''}. Back on the list ${idleDay(k.keptUntil, now)}.` : undefined;
  const mhelp = data.mhelpAt ? Date.parse(data.mhelpAt) : NaN, mhelpOld = !Number.isFinite(mhelp) || now - mhelp > MHELP_FRESH_MS;
  for (const r of data.routers) {
    const kept = keptText(r), asked = r.askedAt ? `Cancel emailed ${idleDay(r.askedAt, now)}.` : undefined;
    const group: IdleGroupKey = asked ? 'asked' : kept ? 'kept' : r.held || mhelpOld ? 'check' : !r.onMhelp ? 'gone' : r.placement === 'FIELD' ? 'field' : r.placement === 'SHOP' ? 'shop' : 'check';
    const line = darkLine(r, now, data.watchSince);
    const where = group === 'field' && r.site ? r.site : undefined;
    rows.push({key: r.serial, serial: r.serial, title: r.mhelpName || r.unit, unit: r.mhelpName || r.unit, carrier: r.carrier, model: r.model,
      days: daysSince(r.since, now), dark: line.dark, sub: [where, line.sub].filter(Boolean).join(' \u00b7 ') || undefined, kept, asked, group});
  }
  for (const u of data.unlinked) {
    const kept = keptText(u), named = u.name && u.name.toUpperCase() !== u.serial ? u.name : undefined;
    const days = u.lastSeen ? daysSince(u.lastSeen, now) : Number.MAX_SAFE_INTEGER;
    rows.push({key: u.serial, serial: u.serial, title: named ? named + ' (InHand\u2019s name)' : 'Router ' + u.serial, model: u.model, days,
      dark: u.lastSeen ? `Last on InHand ${idleDay(u.lastSeen, now)}, ${plural(days, 'day')} ago.` : 'InHand has no connection on record for it.',
      kept, group: kept ? 'kept' : 'unlinked'});
  }
  const natural = new Intl.Collator('en', {numeric: true, sensitivity: 'base'});
  const groups = ORDER.map(key => ({...GROUPS[key], rows: rows.filter(r => r.group === key).sort((a, b) => b.days - a.days || natural.compare(a.title, b.title))})).filter(g => g.rows.length);
  const n = (key: IdleGroupKey) => groups.find(g => g.key === key)?.rows.length || 0;
  const toDecide = groups.filter(g => g.counts).reduce((sum, g) => sum + g.rows.length, 0);

  const pull = data.pullAt ? Date.parse(data.pullAt) : NaN;
  const stale = [!Number.isFinite(pull) ? 'COS has no good InHand reading on record, so it cannot say which routers are dark.'
    : now - pull > PULL_FRESH_MS ? `The InHand feed is behind (last good reading ${idleDay(data.pullAt!, now)}). Routers on units are left off until it catches up.` : '',
    !mhelpOld || !data.routers.length ? '' : Number.isFinite(mhelp) ? `mHelp\u2019s list is behind (last read ${idleDay(data.mhelpAt!, now)}), so COS will not say which units are in the shop.`
      : 'COS has no mHelp list on record, so it will not say which units are in the shop.'].filter(Boolean).join(' ');
  const monthly = price && toDecide ? Math.round(price * toDecide * 100) / 100 : null;
  const headline = stale && !toDecide ? 'The router feed is behind, so this list is not complete'
    : toDecide ? `${plural(toDecide, 'SIM')} to decide on` : 'No idle SIMs to decide on';
  const parts: string[] = [];
  if (n('shop')) parts.push(`${n('shop')} on shop units`);
  if (n('gone')) parts.push(`${n('gone')} on units mHelp no longer lists`);
  if (n('unlinked')) parts.push(`${n('unlinked')} on routers tied to no unit`);
  const summary = toDecide ? parts.join(', ') + '. Each router has been dark ' + IDLE_DAYS + ' days or more.'
    + (monthly ? ` Up to ${money(monthly)} a month if every line is still active.` : '')
    : stale ? '' : 'No router on a shop or retired unit has been dark ' + IDLE_DAYS + ' days or more.';

  const tally = new Map<string, number>();
  for (const r of rows) if (GROUPS[r.group].counts) tally.set(r.carrier || 'Carrier not read', (tally.get(r.carrier || 'Carrier not read') || 0) + 1);
  const facts = [
    {label: 'To decide', value: String(toDecide), bad: toDecide > 0},
    {label: 'Dark in the field', value: String(n('field'))},
    {label: 'Kept or cancel sent', value: String(n('kept') + n('asked'))},
    {label: 'Spare in the drawer', value: String(data.drawer.inDrawer)},
  ];
  const notes = [
    'COS cannot see the carrier\u2019s bill. A dark router means the SIM is not being used; only the vendor\u2019s list says whether the line is still active.',
    `Dark means offline in every InHand reading (one each half hour) for ${IDLE_DAYS} days or more.`
      + (data.watchSince ? ` COS began keeping those readings on ${idleDay(data.watchSince, now)}, so "at least" is counted from that day.` : ''),
    `${plural(data.other.watched, 'router')} watched, ${data.other.online} online now.`
      + (data.other.mofi ? ` ${plural(data.other.mofi, 'MoFi or Cradlepoint router')} ${data.other.mofi === 1 ? 'is' : 'are'} not on InHand, so COS cannot watch ${data.other.mofi === 1 ? 'it' : 'them'}.` : '')
      + (data.other.noSerial ? ` ${plural(data.other.noSerial, 'unit')} ${data.other.noSerial === 1 ? 'has' : 'have'} no router serial on record.` : ''),
    data.drawer.total ? `SIM drawer: ${data.drawer.inDrawer} in the drawer, ${data.drawer.onTruck} on trucks`
      + (data.drawer.oldest ? `, listed since ${idleDay(data.drawer.oldest, now)}` : '') + '. COS does not know whether a spare card is activated.' : 'The SIM drawer list is empty.',
  ];
  return {madeAt: now, headline, summary, toDecide, stale, monthly, facts, groups, notes, carriers: [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))};
}

/** The to-decide list as plain text, for an email asking the vendor which lines are still active. Serials only: no addresses. */
export function idleListText(report: IdleReport): string {
  const out = ['Routers dark ' + IDLE_DAYS + ' days or more (Cameras Onsite). Please confirm which of these lines are still active.', ''];
  for (const g of report.groups) if (g.counts) {
    out.push(g.title + ' (' + g.rows.length + ')');
    for (const r of g.rows) out.push([r.serial, r.unit || 'no unit', r.carrier || 'carrier not read', r.dark].join(' | '));
    out.push('');
  }
  return out.join('\n').trim();
}

const isoDay = (ms: number) => new Intl.DateTimeFormat('en-CA', {timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(ms));
export const idleFileName = (r: {madeAt: number}) => 'COS_Idle_SIMs_' + isoDay(r.madeAt) + '.pdf';
/** The same list on the red and black COS sheet. */
export function buildIdlePdf({report, by = '', logo}: {report: IdleReport; by?: string; logo?: ReportLogo | null}): Uint8Array {
  const sections: Section[] = [{key: 'numbers', title: 'Idle SIMs', asOf: 'Routers dark ' + IDLE_DAYS + ' days or more', facts: report.facts,
    lines: report.carriers.map(([name, count]) => ({text: `${name}: ${count}`})), note: report.monthly ? `Up to ${money(report.monthly)} a month, ${money(report.monthly * 12)} a year, if every line to decide on is still active.` : undefined}];
  for (const g of report.groups) sections.push({key: g.key, title: `${g.title}: ${g.rows.length}`, asOf: g.say, facts: [],
    lines: g.rows.map(r => ({text: `${r.unit || r.title} \u00b7 ${r.serial}${r.carrier ? ' \u00b7 ' + r.carrier : ''}`, sub: [r.dark, r.sub, r.kept, r.asked].filter(Boolean).join(' '), bad: g.tone === 'bad'})), note: g.todo});
  sections.push({key: 'how', title: 'How this was counted', asOf: '', facts: [], lines: [], note: report.notes.join(' ')});
  const sheet: SheetReport = {madeAt: report.madeAt, headline: report.headline, summary: report.summary, sections};
  return buildSheetPdf({title: 'IDLE SIMS', range: 'As of ' + fmtYear.format(new Date(report.madeAt)), footer: 'Idle SIMs \u00b7 routers dark ' + IDLE_DAYS + ' days or more', docTitle: 'Cameras Onsite idle SIMs ' + isoDay(report.madeAt), report: sheet, by, logo});
}
