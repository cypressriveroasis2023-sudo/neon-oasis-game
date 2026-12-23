// Alarm report (More > Alarm report). James Martin, 23 Dec 2026, upgrade 5 of eight: "The daily Becklar and Watchful
// numbers on a page, with false alarms totaled by who caused them. One tap sends Mike his copy."
// It is the 24-hour manager report he approved on 11 Nov 2026, built by COS instead of by hand. Two sources:
//   Watchful: every alert in the window and each site's armed hours (Tech Check cos-alarm-report, read only).
//   Becklar:  the "Detailed Activity" PDF Becklar emails every morning, read on this device.
// Pure: no network, no clock of its own. A source that could not be read is named and left out, never printed as zero.
// Who was on site is the operator's wording in the closing note, not a confirmed identity. PINs, code words and the
// names given with them are never read into the report.
import type {BoardCount} from './needsYou';
import {buildSheetPdf, type Fact, type Line, type ReportLogo, type Section} from './ownerReport';

/* ---------- time, always US Central (every Watchful site of ours is on Central time) ---------- */
const TZ = 'America/Chicago';
const parts = (ms: number, tz = TZ) => {
  const p = new Intl.DateTimeFormat('en-US', {timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short'}).formatToParts(new Date(ms));
  const n = (t: string) => Number(p.find(x => x.type === t)?.value ?? 0);
  return {y: n('year'), mo: n('month'), d: n('day'), h: n('hour'), mi: n('minute'), s: n('second'), wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.find(x => x.type === 'weekday')?.value ?? '')};
};
/** A Central wall-clock time as an instant (daylight saving handled). */
export function centralMs(y: number, mo: number, d: number, h = 0, mi = 0, s = 0): number {
  const want = Date.UTC(y, mo - 1, d, h, mi, s);
  let ms = want;
  for (let i = 0; i < 3; i += 1) { const p = parts(ms); ms += want - Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s); }
  return ms;
}
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', {timeZone: TZ, hour: 'numeric', minute: '2-digit'});
const dayClock = (ms: number) => new Date(ms).toLocaleString('en-US', {timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short'}) + ' ' + clock(ms);
const longDay = (ms: number) => { const p = new Intl.DateTimeFormat('en-GB', {timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long'}).formatToParts(new Date(ms)); const g = (t: string) => p.find(x => x.type === t)?.value ?? ''; return g('weekday') + ' ' + g('day') + ' ' + g('month'); };
const weekday = (ms: number) => new Date(ms).toLocaleDateString('en-US', {timeZone: TZ, weekday: 'long'});
const isoDay = (ms: number) => { const p = parts(ms); return p.y + '-' + String(p.mo).padStart(2, '0') + '-' + String(p.d).padStart(2, '0'); };
/** The newest finished 7 AM to 7 AM Central day: the window Becklar's morning file covers. */
export function lastWindow(now: number): {begin: number; end: number} {
  const p = parts(now);
  let end = centralMs(p.y, p.mo, p.d, 7);
  if (end > now) { const y = parts(end - 86400000 + 3600000); end = centralMs(y.y, y.mo, y.d, 7); }
  const b = parts(end - 86400000 + 3600000);
  return {begin: centralMs(b.y, b.mo, b.d, 7), end};
}
export const windowText = (w: {begin: number; end: number}) => dayClock(w.begin) + ' to ' + dayClock(w.end) + ' Central';

/* ---------- the Becklar "Detailed Activity" file ---------- */
/** One piece of text from the PDF: x from the left, y from the bottom (PDF points), w its width when known. */
export type TextItem = {x: number; y: number; s: string; w?: number};
export type BecklarRow = {at: number; xmit: string; action: string; initials: string; signal: string; comment: string};
export type BecklarSite = {name: string; rows: BecklarRow[]};
export type BecklarFile = {begin: number; end: number; sites: BecklarSite[]; rows: number};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const STAMP = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4}) (\d{2}):(\d{2}):(\d{2})$/;
const stampMs = (s: string): number | null => { const m = STAMP.exec(s.trim()); if (!m) return null; const mo = MONTHS.indexOf(m[1].toLowerCase()); return mo < 0 ? null : centralMs(+m[3], mo + 1, +m[2], +m[4], +m[5], +m[6]); };
const COLS = [['date', /^date$/i], ['xmit', /^xmit#?$/i], ['action', /^event\b.*action$/i], ['initials', /^initials$/i], ['signal', /^signal$/i], ['area', /^area$/i], ['point', /^point$/i], ['desc', /^point description$/i], ['comment', /^comment$/i]] as const;
type Col = typeof COLS[number][0];
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Reads the file's text into sites and rows. Throws when the pages are not a Becklar Detailed Activity report. */
export function readBecklar(pages: TextItem[][]): BecklarFile {
  let begin = 0, end = 0, titled = false, rows = 0;
  const sites: BecklarSite[] = [];
  let heads: {key: Col; x: number}[] = [], site: BecklarSite | null = null, open = false, pending: string[] = [], last: Record<Col, string> | null = null, lastSite: BecklarSite | null = null;
  const colOf = (x: number): Col => heads.find(h => h.x >= x - 2)?.key ?? 'comment';
  const flush = () => {
    if (!last || !lastSite) { last = null; return; }
    const at = stampMs(last.date);
    if (at !== null) { lastSite.rows.push({at, xmit: squash(last.xmit), action: squash(last.action), initials: squash(last.initials), signal: squash(last.signal), comment: squash(last.comment)}); rows += 1; }
    last = null;
  };
  for (const page of pages) {
    const items = page.filter(i => i && typeof i.s === 'string' && i.s.trim() && Number.isFinite(i.x) && Number.isFinite(i.y)).slice().sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: TextItem[][] = [];
    for (const it of items) { const l = lines[lines.length - 1]; if (l && Math.abs(l[0].y - it.y) <= 2.2) l.push(it); else lines.push([it]); }
    for (const raw of lines) {
      raw.sort((a, b) => a.x - b.x);
      // Pieces that touch are one cell (pdf.js sometimes splits the last word of a line off).
      const runs: {x: number; s: string; end: number}[] = [];
      for (const it of raw) {
        const w = it.w ?? it.s.length * 4.1, prev = runs[runs.length - 1];
        if (prev && it.x - prev.end < 5) { prev.s += (it.x - prev.end > 0.4 ? ' ' : '') + it.s; prev.end = it.x + w; } else runs.push({x: it.x, s: it.s, end: it.x + w});
      }
      const whole = squash(runs.map(r => r.s).join(' '));
      if (/^Detailed Activity Report$/i.test(whole)) { titled = true; continue; }
      const span = /^([A-Z][a-z]{2} \d{1,2}, \d{4} \d{2}:\d{2}:\d{2}) - ([A-Z][a-z]{2} \d{1,2}, \d{4} \d{2}:\d{2}:\d{2})$/.exec(whole);
      if (span) { const a = stampMs(span[1]), b = stampMs(span[2]); if (a !== null && b !== null && b > a) { begin = a; end = b; } continue; }
      if (/\bPage \d+ of \d+$/i.test(whole)) continue;
      if (/^Total Events \d+$/i.test(whole)) { flush(); open = false; site = null; continue; }
      const labels = runs.map(r => squash(r.s));
      if (labels.some(l => /^xmit#?$/i.test(l)) && labels.some(l => /^comment$/i.test(l))) {
        flush();
        heads = runs.flatMap(r => { const c = COLS.find(([, re]) => re.test(squash(r.s))); return c ? [{key: c[0], x: r.x}] : []; }).sort((a, b) => a.x - b.x);
        if (pending.length || !site) {
          const name = squash(pending[0] ?? 'Site not named').replace(/\s*\(W\)$/i, '').slice(0, 120);
          site = sites.find(s => s.name === name) ?? null;
          if (!site) { site = {name, rows: []}; sites.push(site); }
        }
        pending = []; open = true; continue;
      }
      const first = runs[0];
      if (open && site && heads.length && stampMs(first.s) !== null && runs.length > 1) {
        flush();
        last = {date: '', xmit: '', action: '', initials: '', signal: '', area: '', point: '', desc: '', comment: ''}; lastSite = site;
        for (const r of runs) { const c = r === first ? 'date' : colOf(r.x); last[c] += (last[c] ? ' ' : '') + r.s; }
        continue;
      }
      if (stampMs(whole) !== null) continue;                       // the print time in the page footer
      if (open && last) { for (const r of runs) { const c = colOf(r.x); last[c] += (last[c] ? ' ' : '') + r.s; } continue; }
      if (!open) pending.push(whole);
    }
  }
  flush();
  if (!titled || !sites.length) throw new Error('This is not a Becklar Detailed Activity report.');
  if (!begin) { const all = sites.flatMap(s => s.rows.map(r => r.at)); begin = Math.min(...all); end = Math.max(...all); }
  return {begin, end, sites: sites.filter(s => s.rows.length), rows};
}

/* ---------- what the operator's closing note says ---------- */
export type Group = 'employees' | 'guards' | 'customer' | 'lights' | 'weather' | 'traffic' | 'animal' | 'other' | 'none';
export const GROUP_LABEL: Record<Group, string> = {employees: 'Employees / workers', guards: 'Guards / security', customer: 'Customer / authorised vehicle',
  lights: 'Lights / shadows', weather: 'Weather', traffic: 'Passing traffic / vehicles', animal: 'Spiderweb / animal', other: 'Other', none: 'No reason written'};
const PEOPLE: Group[] = ['employees', 'guards', 'customer'];
// Long stems match as prefixes: the file's text sometimes loses the space after a word ending in "y" ("securityseen").
const RULES: [Group, RegExp][] = [
  ['guards', /\b(guard|security|patrol|officers?\b)/],
  ['employees', /\b(personnel|employee|worker|staff\b|crews?\b|ppe\b|vests?\b|hard ?hat|uniform|contractor|construction|working\b|vend[eo]r|cleaning|cleaners?\b|janitor|maintenance|landscap|deliver|technician|techs?\b|forklift|unloading|loading|shift\b)/],
  ['customer', /\b(customer|owners?\b|tenant|resident|authori[sz]ed|gate access|gate code|key ?holder|managers?\b|known vehicle|expected|belongs?\b)/],
  ['weather', /\b(rain|wind\b|windy|wind\/|weather|storm|thunder|fog|snow|lightning|mist\b|debris|leaves\b|flag\b|tarp|blowing)/],
  ['lights', /\b(lights?\b|light\/|shadow|headlight|glare|reflect|sun\b|sunlight|sunrise|sunset|ir\b|flash)/],
  ['animal', /\b(animal|cats?\b|dogs?\b|birds?\b|bugs?\b|insect|moths?\b|spider|webs?\b|deer\b|raccoon|possum|opossum|rabbit|coyote)/],
  ['traffic', /\b(traffic|roadway|passing|passed|passer|pedestrian|cars?\b|vehicle|trucks?\b|semi\b|suvs?\b|vans?\b|sedan|trains?\b|street|road\b|drove|driving|walking by|walked by|bikes?\b|bicycl|motorcycl|parked)/],
];
/** The group an operator's closing note falls in. Words only: it is the operator's call, not a confirmed identity. */
export function classify(note: string): Group {
  const t = squash(String(note ?? '')).toLowerCase();
  if (!t) return 'none';
  for (const [g, re] of RULES) if (re.test(t)) return g;
  return 'other';
}

/* ---------- when it happened against the armed hours ---------- */
export type Schedule = {id: string; name: string; armed: Record<string, string[]>};
export type When = 'after' | 'before' | 'middle' | 'always' | 'none' | 'outside' | 'unknown';
export const WHEN_LABEL: Record<When, string> = {after: 'First 3 hrs after arming', before: 'Last 2 hrs before disarm', middle: 'Middle of armed period',
  always: 'Site is armed all day', none: 'Site has no schedule set', outside: 'Outside armed hours', unknown: 'Armed hours not read'};
const WHEN_SHORT: Record<When, string> = {after: 'after arming', before: 'before disarm', middle: 'mid', always: 'armed all day', none: 'no schedule set', outside: 'outside hours', unknown: 'hours not read'};
const WEEK = 7 * 1440;
function armedSpans(s: Schedule): [number, number][] {
  const out: [number, number][] = [];
  for (let d = 0; d < 7; d += 1) for (const seg of s.armed?.[String(d)] ?? []) {
    const m = /^(\d{2}):(\d{2})(?::(\d{2}))?-(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(seg); if (!m) continue;
    const a = +m[1] * 60 + +m[2], b = (+m[4] === 23 && +m[5] === 59) ? 1440 : +m[4] * 60 + +m[5];
    if (b > a) out.push([d * 1440 + a, d * 1440 + b]);
  }
  out.sort((x, y) => x[0] - y[0]);
  const merged: [number, number][] = [];
  for (const sp of out) { const l = merged[merged.length - 1]; if (l && sp[0] <= l[1]) l[1] = Math.max(l[1], sp[1]); else merged.push([sp[0], sp[1]]); }
  if (merged.length > 1 && merged[0][0] === 0 && merged[merged.length - 1][1] === WEEK) { const tail = merged.pop()!; merged[0] = [tail[0] - WEEK, merged[0][1]]; }
  return merged;
}
/** Where an alarm falls in the site's armed hours (the weekly schedule Watchful showed COS that morning). */
export function timing(at: number, s: Schedule | undefined): When {
  if (!s) return 'unknown';
  const spans = armedSpans(s);
  if (!spans.length) return 'none';
  if (spans.length === 1 && spans[0][1] - spans[0][0] >= WEEK) return 'always';
  const p = parts(at), m = p.wd * 1440 + p.h * 60 + p.mi;
  for (const [a, b] of spans) for (const x of [m, m - WEEK, m + WEEK]) if (x >= a && x < b) return x - a < 180 ? 'after' : b - x <= 120 ? 'before' : 'middle';
  return 'outside';
}

/* ---------- the report ---------- */
export type WatchfulAlert = {ref: string; site: string; siteId: string; at: string; status: string; closed: boolean; closedBy: string; person: boolean; outcome: string; note: string; done: string[]};
export type Contact = {name: string; phone: string};
export type AlarmSources = {
  window: {begin: number; end: number};
  /** null = Watchful could not be read. */
  watchful: {alerts: WatchfulAlert[]; complete: boolean; note?: string} | null;
  schedules: Schedule[] | null;
  /** null = no Becklar file was read. */
  becklar: BecklarFile | null;
  /** Who to call, by Watchful site id. A site not listed here prints "not listed in Watchful". */
  contacts?: Record<string, Contact[]> | null;
  board?: BoardCount | null;
};
export type AlarmReport = {begin: number; end: number; range: string; madeAt: number; headline: string; summary: string; sections: Section[]; missing: string[];
  /** The sites with the most people alarms that have a Watchful id, for the who-to-call read. */
  callSites: string[]; bullets: string[]; hasBecklar: boolean; hasWatchful: boolean};

const norm = (s: string) => s.toUpperCase().replace(/\(LIVE\)|\(W\)/g, '').replace(/[^A-Z0-9]/g, '');
const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const pct = (n: number, of: number) => of ? Math.round(n * 100 / of) + '%' : '0%';
const TEST_SITE = /\b(test|burn[ -]?in)\b/i;
const SECRET = /\b(pin|code ?word|pass ?code|password)\b/i;
type Handling = {site: string; siteId: string; at: number; note: string; group: Group; when: When};
const tally = <K extends string>(list: K[]) => { const m = new Map<K, number>(); for (const k of list) m.set(k, (m.get(k) ?? 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]); };

export function alarmReport(src: AlarmSources, now = Date.now()): AlarmReport {
  const {begin, end} = src.window, range = windowText(src.window), missing: string[] = [];
  const inWindow = (ms: number) => ms >= begin && ms <= end;
  const wf = src.watchful ? src.watchful.alerts.filter(a => inWindow(Date.parse(a.at))) : null;
  const byRef = new Map((src.watchful?.alerts ?? []).map(a => [a.ref, a]));
  const sched = new Map((src.schedules ?? []).map(s => [s.id, s])), schedByName = new Map((src.schedules ?? []).map(s => [norm(s.name), s]));
  const file = src.becklar;
  if (!wf) missing.push('Watchful alerts');
  else if (!src.watchful!.complete) missing.push('part of the Watchful alert list');
  if (!src.schedules) missing.push('armed hours');
  if (!file) missing.push('the Becklar activity file');

  // Operator closings. With Becklar's file they are its closing rows (one alert can be handled several times);
  // without it, the Watchful alerts a person closed with a written reason.
  const handlings: Handling[] = [];
  const dispatches: {site: string; at: number; alertAt: number; notes: string[]}[] = [];
  const loss = new Map<string, number>();
  let reached = new Set<string>(), talkdowns = 0, events = 0;
  const place = (name: string, ref: string) => {
    const a = ref ? byRef.get(ref) : undefined, s = a ? sched.get(a.siteId) : schedByName.get(norm(name));
    return {site: a?.site || name, siteId: a?.siteId || s?.id || '', schedule: s};
  };
  if (file) for (const site of file.sites) {
    let ev: {ref: string; at: number} | null = null, open: typeof dispatches[number] | null = null, openUntil = 0;
    for (const r of site.rows) {
      if (!inWindow(r.at)) continue;
      if (open && r.at > openUntil) open = null;                   // one dispatch: everything at the site for 45 minutes after it
      if (/video event/i.test(r.action)) { const ref = /\b(A-\d+)\b/.exec(r.comment)?.[1] ?? ''; ev = {ref, at: r.at}; events += 1; if (ref) reached.add(ref); else reached.add(site.name + '|' + r.at); continue; }
      if (/video loss/i.test(r.action)) { loss.set(site.name, (loss.get(site.name) ?? 0) + 1); continue; }
      if (/talk-?down/i.test(r.action)) talkdowns += 1;
      const secret = SECRET.test(r.action) || SECRET.test(r.signal) || /\bname:/i.test(r.comment);
      if (/agency dispatched|dispatch made|police dispatched/i.test(r.action) && !/not asap/i.test(r.action)) {
        if (!open) { open = {site: place(site.name, ev?.ref ?? '').site, at: r.at, alertAt: ev?.at ?? r.at, notes: []}; dispatches.push(open); }
        openUntil = r.at + 45 * 60000;
      }
      if (open && r.comment && !secret && !/^new alert\b/i.test(r.comment) && open.notes.length < 6) open.notes.push(r.comment);
      if (/^(full clear|disregard|per previous action)/i.test(r.action)) {
        const p = place(site.name, ev?.ref ?? ''), at = ev?.at ?? r.at, note = secret ? '' : r.comment;
        handlings.push({site: p.site, siteId: p.siteId, at, note, group: classify(note), when: src.schedules ? timing(at, p.schedule) : 'unknown'});
      }
    }
  } else if (wf) {
    reached = new Set(wf.filter(a => a.person).map(a => a.ref));
    for (const a of wf) {
      if (!a.person || !a.closed) continue;
      const at = Date.parse(a.at);
      handlings.push({site: a.site, siteId: a.siteId, at, note: a.note, group: classify(a.note), when: src.schedules ? timing(at, sched.get(a.siteId)) : 'unknown'});
    }
  }
  const noted = handlings.filter(h => h.group !== 'none'), people = noted.filter(h => PEOPLE.includes(h.group)), rest = noted.filter(h => !PEOPLE.includes(h.group));
  const open = wf ? wf.filter(a => !a.closed) : [], openTest = open.filter(a => TEST_SITE.test(a.site));
  const wfPolice = wf ? wf.filter(a => a.done.includes('police')) : [];
  const police = file ? dispatches.length : wfPolice.length;

  const sections: Section[] = [];
  const facts: Fact[] = [];
  if (wf) facts.push({label: 'Watchful alerts', value: String(wf.length)});
  if (file || wf) facts.push({label: file ? 'Reached Becklar operator' : 'Handled by a person', value: String(reached.size)});
  if (wf) facts.push({label: 'Never closed in Watchful', value: String(open.length), bad: open.length > 0});
  if (file || wf) facts.push({label: plural(police, 'Police dispatch', 'Police dispatches').replace(/^\d+ /, ''), value: String(police), bad: police > 0});
  sections.push({key: 'numbers', title: 'Last 24 hours', asOf: range, facts, lines: [],
    note: [file ? plural(events, 'alarm signal') + ' reached Becklar; operators closed ' + plural(handlings.length, 'handling') + ', ' + noted.length + ' with a written reason.' : '',
      openTest.length ? openTest.length + ' of the ' + open.length + ' never closed are on test or burn-in sites.' : ''].filter(Boolean).join(' ') || undefined});

  if (file || wf) {
    const who = tally(people.map(h => h.group)), when = tally(people.map(h => h.when));
    const lines: Line[] = [];
    for (const [g, n] of who) lines.push({text: GROUP_LABEL[g] + ': ' + n + ' (' + pct(n, people.length) + ')'});
    const timed = !!src.schedules;
    if (timed) when.forEach(([w, n], i) => lines.push({text: WHEN_LABEL[w] + ': ' + n + ' (' + pct(n, people.length) + ')', sub: i ? undefined : 'When it happened, against the armed hours in Watchful'}));
    const change = people.filter(h => h.when === 'after' || h.when === 'before').length;
    sections.push({key: 'people', title: 'False alarms caused by people who belong on site', asOf: 'From the operator closing note', lines,
      facts: [{label: 'People alarms', value: String(people.length), bad: people.length > 0}, {label: 'Of closings with a reason', value: pct(people.length, noted.length)},
        {label: 'At arming or disarm time', value: !timed ? 'Not read' : people.length ? pct(change, people.length) : '0%'}, {label: 'Sites', value: String(new Set(people.map(h => h.site)).size)}],
      note: !people.length ? 'No closing note in this window said the people seen belong on site.'
        : !timed ? 'The armed hours could not be read, so when these happened against arming and disarm is not shown.'
        : change * 2 >= people.length ? 'Read: ' + pct(change, people.length) + ' of these came at shift change, people still on site after the system arms or arriving before it disarms. Those are schedule fixes, not camera fixes.'
        : 'Read: most of these were not at arming or disarm time, so a schedule change alone will not clear them.'});

    const causes = tally(rest.map(h => h.group));
    const worst = tally(rest.map(h => h.site))[0];
    sections.push({key: 'rest', title: 'Everything else the operators cleared', asOf: plural(rest.length, 'closing') + ' with a reason', facts: [],
      lines: causes.map(([g, n]) => ({text: GROUP_LABEL[g] + ': ' + n + ' (' + pct(n, rest.length) + ')'})),
      note: !rest.length ? 'Nothing else was closed with a reason.' : worst && worst[1] >= 5 && worst[1] * 4 >= rest.length ? worst[0] + ' alone is ' + worst[1] + ' of these.' : undefined});
  }

  // Where the people alarms came from, and who to call.
  const bySite = new Map<string, Handling[]>();
  for (const h of people) bySite.set(h.site, [...(bySite.get(h.site) ?? []), h]);
  const top = [...bySite.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).slice(0, 10);
  const callSites = [...new Set(top.map(([, hs]) => hs.find(h => h.siteId)?.siteId ?? '').filter(Boolean))];
  if (top.length) {
    const mix = (list: string[]) => tally(list).map(([k, n]) => k + ' ' + n).join(', ');
    sections.push({key: 'sites', title: 'Where the people alarms came from, and who to call', asOf: 'Top ' + top.length + ' of ' + plural(bySite.size, 'site'), facts: [],
      lines: top.map(([name, hs]) => {
        const times = hs.map(h => h.at).sort((a, b) => a - b), id = hs.find(h => h.siteId)?.siteId ?? '';
        const who = src.contacts && id ? (src.contacts[id] ?? []).filter(c => c.name || c.phone).slice(0, 2) : null;
        const call = who === null ? '' : who.length ? 'CALL: ' + who.map(c => squash(c.name + ' ' + c.phone)).join(' / ') : 'CALL: not listed in Watchful, see the Stages call list';
        return {text: hs.length + ' \u00b7 ' + name, bad: hs.length >= 10,
          sub: mix(hs.map(h => h.group === 'employees' ? 'employees' : h.group === 'guards' ? 'guard' : 'customer / authorised')) + ' | ' + (src.schedules ? mix(hs.map(h => WHEN_SHORT[h.when])) + ' | ' : '')
            + (times.length > 1 && times[times.length - 1] - times[0] > 60000 ? clock(times[0]) + ' to ' + clock(times[times.length - 1]) : clock(times[0])) + (call ? ' \u00b7 ' + call : '')};
      }), note: src.contacts ? undefined : 'Who to call was not read from Watchful for this report.'});
  }

  if (file || wf) {
    const lines: Line[] = file
      ? dispatches.map(d => ({text: d.site + ' \u00b7 police dispatched ' + dayClock(d.at), bad: true,
          sub: ('Alarm ' + clock(d.alertAt) + '. ' + [...new Set(d.notes)].join(' / ')).slice(0, 360)}))
      : wfPolice.map(a => ({text: a.site + ' \u00b7 police called, alert ' + dayClock(Date.parse(a.at)), bad: true, sub: squash([a.outcome, a.note].filter(Boolean).join('. ')).slice(0, 360) || undefined}));
    sections.push({key: 'police', title: 'Police dispatch and outcome', asOf: file ? 'From the Becklar activity file' : 'From Watchful', facts: [], lines,
      note: [lines.length ? '' : 'No police dispatch in this window.', file && talkdowns ? 'Talk-down used ' + plural(talkdowns, 'time') + '.' : ''].filter(Boolean).join(' ') || undefined});
  }

  if (wf) {
    const sites = tally(open.map(a => a.site)), shown = sites.filter(([, n]) => n >= 2).slice(0, 12), others = sites.length - shown.length;
    sections.push({key: 'open', title: 'Never closed in Watchful: ' + open.length, asOf: 'Alerts still open at ' + clock(now), facts: [],
      lines: shown.map(([name, n]) => ({text: name + ': ' + n, bad: n >= 5,
        sub: tally(open.filter(a => a.site === name).map(a => a.status || 'no status')).map(([s, k]) => s + ' ' + k).join(', ') + (TEST_SITE.test(name) ? ' \u00b7 test or burn-in site' : '')})),
      note: !open.length ? 'Every alert in this window is closed.' : others > 0 ? (shown.length ? 'The rest are spread over ' : 'They are spread over ') + plural(others, 'site') + ', 1 each.' : undefined});
  }

  if (file && loss.size) {
    const list = [...loss.entries()].sort((a, b) => b[1] - a[1]);
    sections.push({key: 'loss', title: 'Camera video loss signals', asOf: 'From the Becklar activity file',
      facts: [{label: 'Video loss signals', value: String(list.reduce((n, [, k]) => n + k, 0)), bad: true}, {label: 'Sites', value: String(list.length)}],
      lines: list.slice(0, 10).map(([name, n]) => ({text: name + ': ' + n})), more: list.length > 10 ? 'and ' + plural(list.length - 10, 'more site') + '.' : undefined,
      note: 'Becklar received a video loss signal from a camera at these sites. Check them against the Fleet board.'});
  }

  if (src.board && now - src.board.at < 20 * 60000 && src.board.downUnits.length) {
    sections.push({key: 'down', title: 'Units down at ' + clock(src.board.at), asOf: 'From the Fleet board', facts: [],
      lines: src.board.downUnits.slice(0, 12).map(u => ({text: u.name + (u.site ? ' \u00b7 ' + u.site : ''), sub: u.seen ? 'Last seen ' + dayClock(u.seen) : undefined})),
      more: src.board.downUnits.length > 12 ? 'and ' + plural(src.board.downUnits.length - 12, 'more unit') + '.' : undefined});
  }

  sections.push({key: 'how', title: 'How this was counted, and what is not verified', asOf: '', facts: [], lines: [], note: [
    'Sources: ' + [wf ? 'the Watchful alert list' : '', src.schedules ? 'the armed hours Watchful showed COS this morning' : '', file ? 'the Becklar Detailed Activity report emailed this morning' : ''].filter(Boolean).join(', ') + '. Stages was not opened.',
    'Who was on site comes from the wording of the operator\u2019s closing note (personnel, PPE, security, vendor, gate access). It is the operator\u2019s call, not a confirmed identity. Notes rarely name the customer, so that group is the least certain.',
    file ? 'One alert can be handled several times. People counts are closings, not alerts.' : 'Without the Becklar file, counts are Watchful alerts a person closed, and police dispatches are the ones recorded in Watchful.',
    'Armed hours are the weekly schedule. Temporary disarms and holiday changes during the night are not included.',
    'No PINs, code words or gate codes are in this report.',
  ].join(' ')});

  const W = wf ? wf.length : 0;
  const headline = wf ? plural(W, 'Watchful alert') + ', ' + reached.size + (file ? ' reached a Becklar operator, ' : ' handled by a person, ') + open.length + ' never closed.'
    : file ? plural(events, 'alarm signal') + ' reached Becklar, ' + plural(handlings.length, 'operator closing') + '.' : 'The alarm numbers could not be read.';
  const summary = noted.length ? people.length + ' of ' + plural(noted.length, 'closing') + ' with a reason (' + pct(people.length, noted.length) + ') were people the operator said belong on site. '
    + (police ? plural(police, 'police dispatch', 'police dispatches') + '.' : 'No police dispatch.') : (file || wf) ? 'No closing in this window had a written reason.' : '';

  const bullets: string[] = [];
  if (wf) bullets.push(plural(W, 'Watchful alert') + ', ' + reached.size + (file ? ' reached a Becklar operator, ' : ' were handled by a person, ') + open.length + (open.length === 1 ? ' was' : ' were') + ' never closed in Watchful.');
  if (noted.length) {
    const change = people.filter(h => h.when === 'after' || h.when === 'before').length;
    bullets.push(people.length ? pct(people.length, noted.length) + ' of what the operators cleared with a reason was people who belong on site (' + people.length + ' of ' + noted.length + ')' + (change * 2 >= people.length ? ', mostly at shift change.' : '.')
      : 'None of the ' + noted.length + ' closings with a reason were people who belong on site.');
  }
  if (file || wf) {
    const where = file ? [...new Set(dispatches.map(d => d.site))] : [...new Set(wfPolice.map(a => a.site))];
    bullets.push(!police ? 'No police dispatch.' : (police === 1 ? 'One police dispatch' : police + ' police dispatches') + ', at ' + where.slice(0, 4).join(', ') + (where.length > 4 ? ' and ' + (where.length - 4) + ' more' : '') + '.');
  }
  if (top[0] && top[0][1].length >= 5) bullets.push(top[0][0] + ' had the most people alarms (' + top[0][1].length + ').');
  const worstOpen = tally(open.filter(a => !TEST_SITE.test(a.site)).map(a => a.site))[0];
  if (worstOpen && worstOpen[1] >= 5) bullets.push(worstOpen[0] + ' had ' + worstOpen[1] + ' alerts left open.');
  if (missing.length) bullets.push('Not in this report: ' + missing.join(', ') + '.');

  return {begin, end, range, madeAt: now, headline, summary, sections, missing, callSites, bullets, hasBecklar: !!file, hasWatchful: !!wf};
}

/* ---------- Mike's copy ---------- */
export const MAIL_MAX = 3000;
export const alarmFileName = (r: {end: number}) => 'COS_Manager_Report_24hr_' + isoDay(r.end) + '.pdf';
export const alarmSubject = (r: {end: number}) => 'Alarm report - last 24 hours - ' + longDay(r.end);
/** The email body James reviews before it goes, in the shape of the one he approved on 11 Nov 2026. No sign-off: COS adds his signature once. */
export const alarmMailBody = (r: AlarmReport) => 'Mike,\n\nAttached is the alarm report for the last 24 hours (' + weekday(r.begin) + ' ' + clock(r.begin) + ' to ' + weekday(r.end) + ' ' + clock(r.end) + ').\n\n'
  + r.bullets.map(b => '* ' + b).join('\n');
export const cleanMail = (v: unknown) => typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, MAIL_MAX) : '';

export const buildAlarmPdf = ({report, by = '', logo}: {report: AlarmReport; by?: string; logo?: ReportLogo | null}): Uint8Array =>
  buildSheetPdf({title: 'MANAGER REPORT', range: 'Last 24 hours \u00b7 ' + report.range, footer: 'Manager report \u00b7 last 24 hours \u00b7 ' + report.range,
    docTitle: 'Cameras Onsite manager report, last 24 hours, to ' + isoDay(report.end), report, by, logo});
