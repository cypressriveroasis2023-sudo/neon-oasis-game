// SD report groups and the report file (James, 17 Dec 2026): "a button that gets me the report I need just for those
// Helios, and then the full report minus the Helios". The nightly SD check already reads every camera; this splits its
// one answer into Helios / all but Helios / everything, and writes the report as a PDF on the phone itself (red and
// black COS sheet look). Nothing is kept in COS: the file goes to the phone's share sheet or downloads.
// Pure: no DOM, no network. The board draws from sdTally / sdUnits; buildSdPdf returns the file's bytes.
import type {SdCamera, SdReport, SdScheduled, SdVerdict} from './sdCards';

export type SdGroup = 'all' | 'helios' | 'rest';
export const SD_GROUP_KEY = 'cos-sd-group';
export const SD_GROUPS: {key: SdGroup; label: string; noun: string; report: string; file: string}[] = [
  {key: 'helios', label: 'Helios', noun: 'Helios cameras', report: 'Helios SD card report', file: 'Helios'},
  {key: 'rest', label: 'All but Helios', noun: 'other cameras', report: 'SD card report, all but Helios', file: 'All but Helios'},
  {key: 'all', label: 'Everything', noun: 'cameras', report: 'SD card report, every unit', file: 'Everything'},
];
export const sdGroupOf = (v: unknown): SdGroup => v === 'helios' || v === 'rest' ? v : 'all';
export const sdGroupInfo = (g: SdGroup) => SD_GROUPS.find(x => x.key === g) || SD_GROUPS[2];
/* A Helios is a unit whose name starts with the word Helios ("HELIOS 012", "Helios012"). */
export const isHelios = (unit: string) => /^\s*helios(?![a-z])/i.test(String(unit || ''));
export const inSdGroup = (g: SdGroup, unit: string) => g === 'all' || (g === 'helios') === isHelios(unit);
export const sdGroupCameras = (cameras: SdRow[], g: SdGroup) => g === 'all' ? cameras : cameras.filter(x => inSdGroup(g, x.unit));

/* A live picture is a separate signal. A failed attempt warrants a playback test,
   but cannot establish a recording failure or replace an existing storage warning. */
export type SdMark = SdVerdict | 'novideo';
export type SdRow = Omit<SdCamera, 'verdict'> & {verdict: SdMark; videoOk: boolean | null; videoAt: string | null};
export type SdWallSeen = {id: number; ok: boolean; takenAt: string | null; triedAt: string | null; error: string | null};
export const SD_VIDEO_TRY_MS = 8 * 3600000, SD_VIDEO_PICTURE_MS = 6 * 3600000;
const centralDay = (iso: string) => new Date(iso).toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago'});
export function sdRows(cameras: SdCamera[], wall: SdWallSeen[] | null | undefined, now: number): SdRow[] {
  const seen = new Map<number, SdWallSeen>();
  for (const w of wall || []) if (w && typeof w.id === 'number') seen.set(w.id, w);
  return cameras.map((x): SdRow => {
    if (x.verdict === 'green' && !(x.recordedS != null && x.recordedS > 0)) {
      return {...x, verdict: 'amber', videoAt: null, videoOk: null, recordedS: null,
        reason: 'No recording duration supports this result.', todo: 'Verify the recording list and test playback.'};
    }
    const w = x.id ? seen.get(x.id) : undefined;
    const tried = w?.triedAt ? Date.parse(w.triedAt) : NaN, taken = w?.takenAt ? Date.parse(w.takenAt) : NaN;
    const fresh = tried <= now && now - tried < SD_VIDEO_TRY_MS, pictured = taken <= now && now - taken < SD_VIDEO_PICTURE_MS;
    const row: SdRow = {...x, videoOk: pictured ? true : null, videoAt: taken <= now ? w!.takenAt : null};
    if (!w || pictured || !fresh || w.ok !== false || x.placement === 'SHOP' || (x.verdict !== 'green' && x.verdict !== 'amber')) return row;
    if (/did not answer|password|offline/i.test(w.error || '')) return row;
    const picture = 'Live picture failed' + (w.error ? ' (' + w.error + ')' : '') + '. Last picture: ' + (row.videoAt ? centralDay(row.videoAt) : 'unknown') + '.';
    if (x.verdict === 'amber') return {...row, videoOk: false, reason: x.reason + ' ' + picture};
    return {...row, verdict: 'novideo', videoOk: false,
      reason: 'Recording list shows ' + sdHoursText(x.recordedS) + '. ' + picture,
      todo: 'Request a new live picture and test recorded playback. If either fails, ask IT to check the connection.'};
  });
}

/* One count for the tab, the group buttons and the report file, so the numbers agree everywhere. */
export type SdTally = Record<SdMark, number> & {cameras: number; units: number; eligible: number; need: number; unverified: number};
export function sdTally(cameras: SdRow[]): SdTally {
  const t: SdTally = {red: 0, novideo: 0, offline: 0, login: 0, amber: 0, green: 0, grey: 0, cameras: cameras.length, units: 0, eligible: 0, need: 0, unverified: 0};
  const units = new Set<string>();
  for (const x of cameras) {
    t[x.verdict] += 1; units.add(x.unit);
    if (x.verdict !== 'grey' && x.recordedS == null) t.unverified += 1;
  }
  t.units = units.size; t.need = t.red + t.novideo + t.login + t.offline + t.amber; t.eligible = t.need + t.green;
  return t;
}
/* ---------- What counts (James, 29 Dec 2026: "the sd card tab ... is showing issues all the time"; chose A) ----------
   Only a card or recording problem counts: no recording, missing hours with power on, a card warning, recorded with no
   picture. A unit that lost power or is offline is the Board's ("power"); a camera COS could not read is unknown, not
   failed ("access"). The tab counts units, not cameras, says how many nights in a row, and leaves a unit marked Tech
   scheduled out until its date. cos-sd-check rules.ts sdKind is the same rule (a test holds the two together). */
export type SdKind = 'card' | 'access' | 'power' | 'fixed' | 'ok';
export const SD_POWER_CAUSES = ['power', 'battery', 'unitcams', 'flickerunit'];
/* 30 Dec 2026: a card or access problem COS fixed by itself this morning is 'fixed' and leaves the count. */
export function sdKind(x: {verdict: string; cause?: string | null; recordedS?: number | null; fix?: {state?: string} | null}): SdKind {
  const k = sdBaseKind(x);
  return (k === 'card' || k === 'access') && x.fix?.state === 'fixed' ? 'fixed' : k;
}
function sdBaseKind(x: {verdict: string; cause?: string | null; recordedS?: number | null}): SdKind {
  if (x.verdict === 'green' || x.verdict === 'grey') return 'ok';
  if (x.verdict === 'offline') return 'power';
  if (x.verdict === 'login') return 'access';
  if (x.verdict === 'red' || x.verdict === 'novideo') return 'card';
  if (x.cause === 'cos') return 'ok';
  if (x.cause && SD_POWER_CAUSES.includes(x.cause)) return 'power';
  if (x.recordedS == null) return 'access';
  return 'card';
}
const KIND_RANK: Record<SdKind, number> = {card: 0, access: 1, power: 2, fixed: 3, ok: 4};
/* What COS did for the unit: 'physical' when any camera needs a person, else 'working' while COS is on it, else 'fixed'. */
export type SdCos = {state: 'physical' | 'working' | 'fixed'; text: string; at: string | null} | null;
export const SD_PHYSICAL = 'Somebody needs to physically look at this unit.';
export type SdIssueUnit = {unit: string; customer: string | null; kind: SdKind; nights: number | null; rows: SdRow[]; scheduled: SdScheduled | null; cos: SdCos};
export type SdIssues = {card: SdIssueUnit[]; access: SdIssueUnit[]; power: SdIssueUnit[]; later: SdIssueUnit[]; fixed: SdIssueUnit[]; passed: number; fresh: number; known: boolean; physical: number};
/* "Copy for mHelp" (James, 30 Dec 2026 8:09 AM: "A"): everything a person needs to book the visit in mHelp by hand,
   as plain text. COS never writes to mHelp. No IP addresses or passwords go in it. */
export function sdVisitText(u: SdIssueUnit, place: {site?: string | null; address?: string | null}, plain: string): string {
  const cams = u.rows.filter(x => !x.recorder).map(x => shortCam(u.unit, x.camera));
  const recorder = u.rows.some(x => x.recorder);
  const nights = u.nights && u.nights > 1 ? ' (' + u.nights + ' nights in a row)' : u.nights === 1 ? ' (new last night)' : '';
  const why = u.cos && u.cos.state === 'physical' && u.cos.text ? u.cos.text : '';
  const site = place.site || u.customer || '';
  const bring = recorder
    ? 'Check the recorder\'s power and hard drive; bring a spare drive if you have one.'
    : 'A spare SD card (same size or larger) and a spare camera cable.';
  return [
    'SD card visit: ' + u.unit,
    site ? 'Site: ' + site : '',
    'Address: ' + (place.address || 'not on record in COS'),
    'Problem: ' + plain + nights,
    why ? 'COS tried: ' + why : '',
    cams.length ? 'Cameras: ' + cams.join(', ') : recorder ? 'Device: recorder' : '',
    'Bring: ' + bring,
    'From COS SD check, ' + SD_PHYSICAL,
  ].filter(Boolean).join('\n');
}
/* Two weeks of video (James, 30 Dec 2026: "I definitely need at least 2 weeks of footage for all these cameras and NVR
   units"). cos-sd-check rules.ts keepKind / keepReport are the same rule; a test holds the two together.
   ok = 14 days or more; climbing = COS lowered its data in the last 16 days; filling = the card or recorder drive is not full yet;
   card = a full card that cannot get there (128 GB or smaller, or still short 16 days after COS lowered it): send a tech;
   lower = full and COS has not lowered its data yet. */
export type KeepKind = 'ok' | 'climbing' | 'filling' | 'card' | 'lower';
export const KEEP_DAYS = 14, KEEP_WAIT_DAYS = 16, KEEP_FULL_SHARE = 0.2, KEEP_SMALL_MB = 130 * 1024;
export type KeepRow = {placement?: string | null; daysHeld?: number | null; freeMb?: number | null; totalMb?: number | null; recorder?: boolean; loweredAt?: string | null};
export function keepKind(x: KeepRow, now: number): KeepKind | null {
  if (x.placement !== 'FIELD' || typeof x.daysHeld !== 'number' || !(x.daysHeld > 0)) return null;
  if (x.daysHeld >= KEEP_DAYS) return 'ok';
  const at = Date.parse(x.loweredAt ?? ''), since = Number.isFinite(at) ? (now - at) / 864e5 : null;
  if (since != null && since >= 0 && since < KEEP_WAIT_DAYS) return 'climbing';
  const full = typeof x.totalMb === 'number' && x.totalMb > 0 && typeof x.freeMb === 'number' ? x.freeMb / x.totalMb <= KEEP_FULL_SHARE : null;
  if (full === false) return 'filling';
  if (since != null && since >= 0) return 'card';
  if (!x.recorder && typeof x.totalMb === 'number' && x.totalMb > 0 && x.totalMb <= KEEP_SMALL_MB) return 'card';
  return 'lower';
}
export const KEEP_ORDER: KeepKind[] = ['card', 'lower', 'climbing', 'filling', 'ok'];
export const KEEP_WORDS: Record<KeepKind, string> = {card: 'Needs a bigger card', lower: 'COS can still lower', climbing: 'Lowered, climbing to 14 days', filling: 'Still filling the card', ok: '14 days or more'};
export type KeepUnit = {unit: string; customer: string | null; kind: KeepKind; rows: SdRow[]};
export function keepReport(rows: SdRow[], now: number) {
  const counts: Record<KeepKind, number> = {ok: 0, climbing: 0, filling: 0, card: 0, lower: 0};
  const units = new Map<string, KeepUnit>();
  let ready = 0;
  for (const x of rows) {
    const k = keepKind(x, now); if (!k) continue;
    counts[k]++;
    if (k === 'climbing') ready = Math.max(ready, Date.parse(x.loweredAt!) + KEEP_DAYS * 864e5);
    if (k === 'ok') continue;
    const u = units.get(x.unit) ?? {unit: x.unit, customer: x.customer ?? null, kind: k, rows: []};
    if (KEEP_ORDER.indexOf(k) < KEEP_ORDER.indexOf(u.kind)) u.kind = k;
    u.rows.push(x); units.set(x.unit, u);
  }
  const list = [...units.values()].map(u => ({...u, rows: u.rows.filter(x => keepKind(x, now) === u.kind)}))
    .sort((a, b) => KEEP_ORDER.indexOf(a.kind) - KEEP_ORDER.indexOf(b.kind) || a.unit.localeCompare(b.unit, 'en', {numeric: true}));
  const measured = Object.values(counts).reduce((a, b) => a + b, 0);
  return {counts, measured, units: list, readyBy: ready ? new Date(ready).toISOString().slice(0, 10) : null};
}
export const keepGb = (mb: number | null | undefined) => typeof mb === 'number' && mb > 0 ? Math.round(mb / 1024) + ' GB' : '';
/** One device's line: "Cam 2 keeps 4.2 days on a 118 GB card". */
export const keepLine = (unit: string, x: SdRow) => (x.recorder ? 'Recorder' : shortCam(unit, x.camera)) + ' keeps ' + x.daysHeld + ' day' + (x.daysHeld === 1 ? '' : 's')
  + (x.totalMb && !x.recorder ? ' on a ' + keepGb(x.totalMb) + ' card' : '');
/* Copy for mHelp for a bigger card: unit, site, address, what each camera keeps, what to bring. No IPs or passwords. */
export function keepVisitText(u: KeepUnit, place: {site?: string | null; address?: string | null}): string {
  const cams = u.rows.filter(x => !x.recorder);
  const recorder = u.rows.some(x => x.recorder);
  return [
    'Bigger SD card visit: ' + u.unit,
    (place.site || u.customer) ? 'Site: ' + (place.site || u.customer) : '',
    'Address: ' + (place.address || 'not on record in COS'),
    'Problem: keeps less than 14 days of video. ' + u.rows.map(x => keepLine(u.unit, x)).join('; ') + '.',
    u.rows.some(x => x.loweredAt) ? 'COS already lowered the data, and it is still short.' : '',
    'Bring: ' + (cams.length ? cams.length + ' x 512 GB microSD card' + (cams.length === 1 ? '' : 's') + (recorder ? ', and a larger hard drive for the recorder' : '') : 'a larger hard drive for the recorder') + '.',
    'Save any footage the customer needs before swapping the card.',
    'From the COS SD check: Two weeks of video.',
  ].filter(Boolean).join('\n');
}
export function sdCos(rows: Array<{fix?: SdRow['fix']}>): SdCos {
  const p = rows.find(x => x.fix?.state === 'physical')?.fix;
  if (p) return {state: 'physical', text: p.why || '', at: p.at};
  const w = rows.find(x => x.fix && !['fixed', 'physical', 'skipped'].includes(x.fix.state))?.fix;
  if (w) return {state: 'working', text: w.note || (w.state === 'restarting' ? 'COS restarted it and is checking it again.' : 'COS is checking it now.'), at: w.at};
  const f = rows.find(x => x.fix?.state === 'fixed')?.fix;
  return f ? {state: 'fixed', text: f.note || 'COS fixed it.', at: f.at} : null;
}
/* Field units only. A unit takes its worst kind; its rows are the cameras of that kind; nights is the longest run. */
export function sdIssues(rows: SdRow[], report: {scheduled?: SdScheduled[]; followups?: boolean} | null, today: string): SdIssues {
  const sched = new Map((report?.scheduled || []).filter(x => x.until >= today).map(x => [x.unit, x]));
  const by = new Map<string, SdIssueUnit & {all: SdRow[]}>();
  for (const x of rows) {
    if (x.placement !== 'FIELD') continue;
    const k = sdKind(x);
    let u = by.get(x.unit);
    if (!u) { u = {unit: x.unit, customer: x.customer, kind: k, nights: null, rows: [], all: [], scheduled: sched.get(x.unit) || null, cos: null}; by.set(x.unit, u); }
    u.all.push(x);
    if (KIND_RANK[k] < KIND_RANK[u.kind]) u.kind = k;
    if (!u.customer && x.customer) u.customer = x.customer;
  }
  const out: SdIssues = {card: [], access: [], power: [], later: [], fixed: [], passed: 0, fresh: 0, known: report?.followups === true, physical: 0};
  for (const u of by.values()) {
    if (u.kind === 'ok') { out.passed += 1; continue; }
    u.rows = u.all.filter(x => sdKind(x) === u.kind);
    for (const x of u.rows) if (typeof x.nights === 'number') u.nights = Math.max(u.nights ?? 0, x.nights);
    u.cos = sdCos(u.rows);
    const {all: _all, ...unit} = u;
    if (u.kind === 'card' && u.scheduled) out.later.push(unit);
    else out[u.kind].push(unit);
  }
  const visit = (u: SdIssueUnit) => u.cos?.state === 'physical' ? 0 : 1;
  const order = (a: SdIssueUnit, b: SdIssueUnit) => visit(a) - visit(b) || (a.nights ?? 99) - (b.nights ?? 99) || natural.compare(a.unit, b.unit);
  for (const list of [out.card, out.access, out.power, out.later, out.fixed]) list.sort(order);
  out.fresh = out.card.filter(u => u.nights === 1).length;
  out.physical = [...out.card, ...out.access].filter(u => u.cos?.state === 'physical').length;
  return out;
}
export const sdNightsText = (n: number | null | undefined) => n == null ? '' : n <= 1 ? 'New last night' : n >= 61 ? 'Over 60 nights' : n + ' nights in a row';
/* The one sentence at the top, the same on the tab, in the file and on the manager's screens. */
export function sdIssueHeadline(i: SdIssues): {count: string; rest: string; ok: boolean; sub: string} {
  const n = i.card.length;
  const sub = [i.physical ? i.physical + ' need someone on site' : '', i.fixed.length ? i.fixed.length + ' fixed by COS' : '',
    i.known && n && i.fresh ? i.fresh + ' new last night' : '', i.later.length ? i.later.length + ' Tech scheduled' : ''].filter(Boolean).join(' · ');
  if (!n) return {count: '', rest: 'No card or recording problems', ok: true, sub};
  return {count: String(n), rest: n === 1 ? ' unit has a card or recording problem' : ' units have a card or recording problem', ok: false, sub};
}

/* The order jobs are done in: verify missing storage or recordings first, then picture issues, the login, getting it online, then the ones to look at. */
export const SD_RANK: Record<SdMark, number> = {red: 0, novideo: 1, login: 2, offline: 3, amber: 4, green: 5, grey: 6};
export const SD_JOBS: SdMark[] = ['red', 'novideo', 'login', 'offline', 'amber'];
export const SD_WORDS: Record<SdMark, string> = {red: 'Priority', novideo: 'No picture', offline: 'Offline', login: 'Access', amber: 'Review', grey: 'Excluded', green: 'Passed'};

export type SdUnit = {unit: string; customer: string | null; placement: string | null; worst: SdMark; good: number; cameras: SdRow[]};
const natural = new Intl.Collator('en', {numeric: true, sensitivity: 'base'});
export function sdUnits(cameras: SdRow[]): SdUnit[] {
  const by = new Map<string, SdUnit>();
  for (const x of cameras) {
    let u = by.get(x.unit);
    if (!u) { u = {unit: x.unit, customer: x.customer, placement: x.placement, worst: x.verdict, good: 0, cameras: []}; by.set(x.unit, u); }
    u.cameras.push(x);
    if (x.verdict === 'green') u.good += 1;
    if (SD_RANK[x.verdict] < SD_RANK[u.worst]) u.worst = x.verdict;
    if (!u.customer && x.customer) u.customer = x.customer;
  }
  const list = [...by.values()];
  for (const u of list) u.cameras.sort((a, b) => SD_RANK[a.verdict] - SD_RANK[b.verdict] || natural.compare(a.camera, b.camera));
  return list.sort((a, b) => SD_RANK[a.worst] - SD_RANK[b.worst] || natural.compare(a.unit, b.unit));
}
/* "Helios 001 / Cam 001" under the heading HELIOS 001 reads "Cam 001". A name that is only the unit stays whole. */
export function shortCam(unit: string, camera: string): string {
  const flat = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const want = flat(unit); let i = 0, seen = '';
  while (i < camera.length && seen.length < want.length) { seen += flat(camera[i]); i += 1; }
  if (!want || seen !== want) return camera.trim();
  const rest = camera.slice(i).replace(/^[\s/_\-.:]+/, '').trim();
  return rest || camera.trim();
}
// Show elapsed hours and minutes. Never round 23 h 30 min up to a complete day.
export function sdHoursText(s: number | null) {
  if (s == null || !Number.isFinite(s) || s < 0) return '-';
  if (s > 0 && s < 60) return '<1 min';
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return s % 3600 === 0 ? h + ' h' : h + ':' + String(m).padStart(2, '0');
}
// In Chicago, changes of offset occur after midnight and before noon.
// Compare the UTC-noon local hours surrounding the recording day's transition.
const centralHour = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', hour: 'numeric', hourCycle: 'h23'});
export function sdDayHours(day: string) {
  const noon = Date.parse(day + 'T12:00:00Z');
  return 24 + Number(centralHour.format(noon - 86400000)) - Number(centralHour.format(noon));
}
const centralDate = new Intl.DateTimeFormat('sv-SE', {timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'});
export function sdWarnings(report: SdReport, now: number, cached = false, historical = false): string[] {
  const warnings: string[] = [];
  if (cached) warnings.push('Refresh failed. Showing a saved report.');
  const today = Date.parse(centralDate.format(now) + 'T00:00:00Z');
  if (!historical && Date.parse(report.day + 'T00:00:00Z') !== today - 86400000) warnings.push('This report does not cover yesterday in Central time.');
  const checked = Date.parse(report.checkedAt || '');
  if (!Number.isFinite(checked) || checked > now || centralDate.format(checked) <= report.day) warnings.push('The check time could not be verified.');
  const c = report.counts;
  if (c.notChecked) warnings.push('Fleet checks without results: ' + c.notChecked + '.');
  if (c.red + c.offline + c.login + c.amber + c.green + c.grey !== report.cameras.length) warnings.push('The fleet totals do not match the rows received.');
  return warnings;
}
export const sdGbText = (mb: number) => mb >= 1024 ? (mb / 1024 >= 100 ? Math.round(mb / 1024) : Math.round(mb / 102.4) / 10) + ' GB' : Math.round(mb) + ' MB';
/* The one sentence at the top, the same on the tab and in the file. */
export function sdHeadline(t: SdTally, g: SdGroup): {count: string; rest: string; ok: boolean} {
  const noun = g === 'helios' ? 'Helios checks' : g === 'rest' ? 'other checks' : 'checks';
  if (!t.eligible) return {count: '', rest: 'No eligible ' + noun + ' in this report', ok: false};
  return {count: t.green + ' of ' + t.eligible, rest: ' ' + noun + ' passed', ok: !t.need};
}
export const sdReportFileName = (g: SdGroup, day: string) => 'COS SD report - ' + sdGroupInfo(g).file + ' - ' + day + '.pdf';

/* ---------- the PDF: written by hand so nothing new is loaded on the phone ---------- */
const W_REG = [278,278,355,556,556,889,667,222,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,222,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const W_BOLD = [278,333,474,556,556,889,722,278,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,278,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
/* the few marks outside plain ASCII the report uses, as WinAnsi codes with their widths */
const EXTRA: Record<string, [number, number]> = {'·': [0xb7, 278], '’': [0x92, 250], '‘': [0x91, 250], '–': [0x96, 556], '—': [0x97, 1000], '×': [0xd7, 584], '°': [0xb0, 400], '“': [0x93, 333], '”': [0x94, 333], '…': [0x85, 1000], 'é': [0xe9, 556], 'ñ': [0xf1, 556]};
const clean = (s: string) => String(s ?? '').replace(/\s+/g, ' ').trim();
function widthOf(text: string, size: number, bold: boolean): number {
  const table = bold ? W_BOLD : W_REG; let w = 0;
  for (const ch of text) { const c = ch.charCodeAt(0); w += c >= 32 && c <= 126 ? table[c - 32] : EXTRA[ch] ? EXTRA[ch][1] : 556; }
  return w * size / 1000;
}
function pdfText(text: string): string {
  let out = '';
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if (ch === '\\' || ch === '(' || ch === ')') out += '\\' + ch;
    else if (c >= 32 && c <= 126) out += ch;
    else if (EXTRA[ch]) out += '\\' + EXTRA[ch][0].toString(8).padStart(3, '0');
    else out += '?';
  }
  return out;
}
function fit(text: string, max: number, size: number, bold: boolean): string {
  if (widthOf(text, size, bold) <= max) return text;
  let t = text;
  while (t.length > 1 && widthOf(t + '...', size, bold) > max) t = t.slice(0, -1);
  return t.trimEnd() + '...';
}
function wrap(text: string, max: number, size: number, bold: boolean): string[] {
  const lines: string[] = []; let line = '';
  for (const word of clean(text).split(' ')) {
    const next = line ? line + ' ' + word : word;
    if (widthOf(next, size, bold) <= max || !line) line = next; else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines.map(l => fit(l, max, size, bold));
}

/* The text measures above, for other COS report files written the same way (the owner report, 23 Dec 2026). */
export const pdfMeasure = {widthOf, pdfText, fit, wrap, clean};

type Rgb = [number, number, number];
const INK: Rgb = [0.09, 0.1, 0.12], MUTE: Rgb = [0.42, 0.45, 0.5], RED: Rgb = [0.8, 0.09, 0.15], WHITE: Rgb = [1, 1, 1], BAND: Rgb = [15 / 255, 26 / 255, 43 / 255], HAIR: Rgb = [0.82, 0.84, 0.87], WASH: Rgb = [0.95, 0.955, 0.965], BLACK: Rgb = [0.05, 0.05, 0.06];
const PAGE_W = 612, PAGE_H = 792, M = 36, INNER = PAGE_W - 2 * M, BOTTOM = PAGE_H - 46;
const num = (v: number) => (Math.round(v * 100) / 100).toString();

export type SdPdfLogo = {jpeg: Uint8Array; width: number; height: number};
export type SdPdfInput = {report: SdReport; group: SdGroup; logo?: SdPdfLogo | null; wall?: SdWallSeen[] | null; now?: number; cached?: boolean; historical?: boolean};

export function buildSdPdf({report, group, logo, wall, now = Date.now(), cached, historical}: SdPdfInput): Uint8Array {
  const info = sdGroupInfo(group);
  const cameras = sdGroupCameras(sdRows(report.cameras, wall, now), group), tally = sdTally(cameras), units = sdUnits(cameras);
  const day = new Date(report.day + 'T12:00:00Z').toLocaleDateString('en-US', {weekday: 'long', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'});
  const checked = report.checkedAt && Number.isFinite(Date.parse(report.checkedAt))
    ? new Date(report.checkedAt).toLocaleString('en-US', {weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago'}) + ' Central' : null;
  const title = info.report.toUpperCase();

  const pages: string[][] = []; let ops: string[] = []; let y = 0;
  const fill = (c: Rgb) => ops.push(c.map(num).join(' ') + ' rg');
  const rect = (x: number, top: number, w: number, h: number, c: Rgb) => { fill(c); ops.push([x, PAGE_H - top - h, w, h].map(num).join(' ') + ' re f'); };
  const text = (s: string, x: number, base: number, size: number, bold = false, c: Rgb = INK, align: 'l' | 'r' | 'c' = 'l') => {
    if (!s) return;
    const w = align === 'l' ? 0 : widthOf(s, size, bold), tx = align === 'r' ? x - w : align === 'c' ? x - w / 2 : x;
    fill(c); ops.push('BT /' + (bold ? 'F2' : 'F1') + ' ' + num(size) + ' Tf ' + num(tx) + ' ' + num(PAGE_H - base) + ' Td (' + pdfText(s) + ') Tj ET');
  };
  const newPage = (first: boolean) => {
    ops = []; pages.push(ops);
    if (first) {
      rect(0, 0, PAGE_W, 96, BAND);
      if (logo) ops.push('q ' + num(68 * logo.width / logo.height) + ' 0 0 68 ' + M + ' ' + num(PAGE_H - 14 - 68) + ' cm /Im1 Do Q');
      else { text('CAMERAS', M, 46, 22, true, [1, 0.2, 0.25]); text('ONSITE', M, 70, 22, true, WHITE); }
      text(fit(title, 320, 16, true), PAGE_W - M, 46, 16, true, WHITE, 'r');
      text('Recordings for ' + day, PAGE_W - M, 63, 9.5, false, [0.78, 0.82, 0.88], 'r');
      text('Cameras Onsite nightly SD card check', PAGE_W - M, 77, 8, false, [0.6, 0.66, 0.74], 'r');
      rect(0, 96, PAGE_W, 5, RED); y = 122;
    } else {
      rect(0, 0, PAGE_W, 30, BAND); text(title, M, 19.5, 9.5, true, WHITE); text('Recordings for ' + day, PAGE_W - M, 19.5, 8.5, false, [0.78, 0.82, 0.88], 'r');
      rect(0, 30, PAGE_W, 2.5, RED); y = 52;
    }
  };
  const room = (need: number, again?: () => void) => { if (y + need > BOTTOM) { newPage(false); if (again) again(); } };
  const section = (label: string) => { room(54); rect(M, y, INNER, 18, BLACK); rect(M, y, 5, 18, RED); text(label, M + 13, y + 12.5, 9, true, WHITE); y += 26; };

  newPage(true);
  /* the answer (29 Dec 2026: only card or recording problems count, one line per unit) */
  const issues = sdIssues(cameras, report, centralDate.format(now)), head = sdIssueHeadline(issues);
  text(head.count + head.rest + '.', M, y + 4, 15, true, head.ok ? INK : RED); y += 20;
  for (const warning of sdWarnings(report, now, cached, historical)) { text(warning, M, y, 9.5, true, RED); y += 13; }
  if (head.sub) { text(head.sub + '.', M, y, 9.5, false, MUTE); y += 13; }
  text((checked ? 'Last read ' + checked + '. ' : '') + 'COS checked recording lists. Playback was not tested.', M, y, 8.5, false, MUTE); y += 14;
  const tiles: [string, number, boolean][] = [['CARD PROBLEMS', issues.card.length, true], ['NEED SOMEONE ON SITE', issues.physical, true], ['FIXED BY COS', issues.fixed.length, false],
    ['COULD NOT READ', issues.access.length, false], ['NOT A CARD PROBLEM', issues.power.length, false], ['UNITS PASSED', issues.passed, false]];
  const tw = (INNER - 5 * 6) / 6;
  tiles.forEach(([label, n, bad], i) => {
    const x = M + i * (tw + 6), hot = bad && n > 0;
    rect(x, y, tw, 46, WASH); rect(x, y, tw, 3, hot ? RED : BLACK);
    text(String(n), x + 7, y + 27, 19, true, hot ? RED : INK); text(label, x + 7, y + 39, 6.1, true, MUTE);
  });
  y += 62;

  /* card or recording problems, unit by unit, with what to do */
  section('CARD OR RECORDING PROBLEMS (' + issues.card.length + ' UNIT' + (issues.card.length === 1 ? '' : 'S') + ')');
  if (!issues.card.length) { text('No card or recording problems for these units.', M, y + 2, 10, false, INK); y += 18; }
  for (const u of issues.card) {
    room(30);
    text(fit(u.unit + (u.customer ? '  ·  ' + u.customer : ''), INNER - 120, 10.5, true), M, y + 3, 10.5, true, INK);
    if (issues.known && u.nights != null) text(sdNightsText(u.nights).toUpperCase(), PAGE_W - M, y + 3, 8.5, true, u.nights === 1 ? RED : MUTE, 'r');
    y += 14;
    /* 30 Dec 2026: what COS did this morning comes first; a visit is in red */
    if (u.cos && u.cos.state !== 'fixed') {
      const ls = wrap((u.cos.state === 'physical' ? SD_PHYSICAL + ' ' : 'COS is working on it: ') + u.cos.text, INNER - 10, 9, true);
      room(ls.length * 11 + 2); for (const l of ls) { text(l, M, y + 1, 9, true, u.cos.state === 'physical' ? RED : INK); y += 11; }
    }
    const told = new Set<string>();
    for (const x of u.rows) {
      const why = wrap(shortCam(u.unit, x.camera) + ': ' + (x.reason || ''), INNER - 10, 9, false);
      const found = x.found ? wrap('COS found: ' + x.found, INNER - 10, 8.5, false) : [];
      const todo = x.todo && !told.has(x.todo) ? wrap('What to do: ' + x.todo, INNER - 10, 8.5, false) : []; if (x.todo) told.add(x.todo);
      room(why.length * 11 + found.length * 10.5 + todo.length * 10.5 + 4);
      for (const l of why) { text(l, M, y + 1, 9, false, INK); y += 11; }
      for (const l of found) { text(l, M, y + 1, 8.5, false, INK); y += 10.5; }
      for (const l of todo) { text(l, M, y + 1, 8.5, false, MUTE); y += 10.5; }
    }
    rect(M, y + 2, INNER, 0.6, HAIR); y += 9;
  }
  y += 6;
  /* the rest, one line a unit: not counted as card problems */
  const brief = (label: string, list: SdIssueUnit[], line: (u: SdIssueUnit) => string) => {
    if (!list.length) return;
    section(label + ' (' + list.length + ')');
    for (const u of list) {
      const ls = wrap(u.unit + (u.customer ? ' · ' + u.customer : '') + (issues.known && u.nights != null ? ' · ' + sdNightsText(u.nights) : '') + ': ' + line(u), INNER - 10, 8.8, false);
      room(ls.length * 10.5 + 4); for (const l of ls) { text(l, M, y + 1, 8.8, false, INK); y += 10.5; }
    }
    y += 8;
  };
  brief('FIXED BY COS THIS MORNING', issues.fixed, u => u.cos ? u.cos.text : 'Recording again.');
  brief('TECH SCHEDULED', issues.later, u => 'until ' + u.scheduled!.until + (u.scheduled!.note ? ' · ' + u.scheduled!.note : ''));
  brief('COS COULD NOT READ', issues.access, u => u.cos && u.cos.state !== 'fixed' ? (u.cos.state === 'physical' ? SD_PHYSICAL + ' ' : 'COS is working on it: ') + u.cos.text : (u.nights ?? 0) >= 3 ? 'COS has tried ' + u.nights + ' nights. IT: check the camera\'s Storage page and the COS account.' : (u.rows[0]?.reason || 'Unknown'));
  brief('NOT A CARD PROBLEM: POWER OR OFFLINE', issues.power, u => u.rows[0]?.reason || 'Lost power or offline');

  /* every camera, unit by unit */
  const cols: [string, number, 'l' | 'r'][] = [['UNIT', 78, 'l'], ['CAMERA', 100, 'l'], ['SITE', 112, 'l'], ['RECORDED', 44, 'r'], ['CARD', 44, 'r'], ['FREE', 42, 'r'], ['KEEPS', 34, 'r'], ['PHOTO', 32, 'r'], ['STATUS', 54, 'r']];
  const tableHead = () => {
    rect(M, y, INNER, 15, WASH); let x = M;
    for (const [label, w, a] of cols) { text(label, a === 'r' ? x + w - 4 : x + 4, y + 10.2, 6.8, true, MUTE, a); x += w; }
    y += 15;
  };
  room(80); rect(M, y, INNER, 18, BLACK); rect(M, y, 5, 18, RED);
  text('ALL ENTRIES (' + tally.cameras + ' ON ' + tally.units + ' UNIT' + (tally.units === 1 ? '' : 'S') + ')', M + 13, y + 12.5, 9, true, WHITE); y += 20;
  tableHead();
  let band = false, recorders = 0;
  for (const u of [...units].sort((a, b) => natural.compare(a.unit, b.unit))) {
    band = !band;
    [...u.cameras].sort((a, b) => natural.compare(a.camera, b.camera)).forEach((x, i) => {
      room(13, tableHead);
      if (band) rect(M, y, INNER, 13, [0.975, 0.977, 0.982]);
      const bad = SD_RANK[x.verdict] <= SD_RANK.amber; if (x.recorder && x.totalMb) recorders += 1;
      const cells = [i === 0 || y < 70 ? u.unit : '', shortCam(u.unit, x.camera), x.placement === 'SHOP' ? 'In the shop' : x.customer || (x.placement ? '' : 'Not matched in mHelp'), sdHoursText(x.recordedS),
        x.totalMb ? sdGbText(x.totalMb) + (x.recorder ? '*' : '') : '-', x.totalMb && !x.recorder && x.freeMb != null ? sdGbText(x.freeMb) : '-', x.daysHeld != null ? x.daysHeld + ' d' : '-', x.videoOk === true ? 'Yes' : x.videoOk === false ? 'NO' : '-',
        x.verdict === 'green' ? 'OK' : x.verdict === 'grey' ? 'Excluded' : SD_WORDS[x.verdict]];
      let cx = M;
      cols.forEach(([, w, a], k) => {
        const boldCell = k === 0 || (k === 8 && bad) || (k === 7 && x.videoOk === false), value = fit(clean(cells[k]), w - 8, 7.8, boldCell);
        text(value, a === 'r' ? cx + w - 4 : cx + 4, y + 9.2, 7.8, boldCell, k === 8 ? (bad ? RED : x.verdict === 'grey' ? MUTE : INK) : k === 7 && x.videoOk === false ? RED : k === 2 ? MUTE : INK, a); cx += w;
      });
      y += 13;
    });
  }
  y += 8;
  const notes = ['Recorded shows listed time (hours:minutes) out of ' + sdDayHours(report.day) + ' hours Central. Passing allows less than 10 minutes missing in total. Keeps estimates the age of the oldest recording found.',
    'Photo shows a live picture within six hours (Yes), a failed picture request (NO), or no confirmation (-). A picture cannot verify recorded playback.',
    ...(recorders ? ['* A recorder: the size is its hard drive, which runs full and records over itself, so free space is left out.'] : []),
    ...(tally.grey ? ['Shop units are not counted as problems. A shop unit that is switched off shows "-".'] : [])];
  for (const n of notes) for (const l of wrap(n, INNER, 7.8, false)) { room(11); text(l, M, y + 2, 7.8, false, MUTE); y += 10.5; }

  /* footers, now that the page count is known */
  pages.forEach((p, i) => {
    ops = p; rect(M, PAGE_H - 34, INNER, 0.6, HAIR);
    text('Cameras Onsite  ·  ' + info.report + '  ·  ' + report.day, M, PAGE_H - 22, 7.5, false, MUTE);
    text('Page ' + (i + 1) + ' of ' + pages.length, PAGE_W - M, PAGE_H - 22, 7.5, false, MUTE, 'r');
  });

  /* ---------- write the file ---------- */
  const chunks: Uint8Array[] = []; let size = 0; const offsets: number[] = [];
  const latin = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i += 1) b[i] = s.charCodeAt(i) & 0xff; return b; };
  const push = (b: Uint8Array | string) => { const bytes = typeof b === 'string' ? latin(b) : b; chunks.push(bytes); size += bytes.length; };
  const obj = (n: number, body: string, stream?: Uint8Array) => {
    offsets[n] = size; push(n + ' 0 obj\n' + body + '\n');
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  const imageId = logo ? 5 : 0, firstPage = logo ? 6 : 5, total = firstPage + pages.length * 2 - 1;
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_, i) => (firstPage + i * 2 + 1) + ' 0 R').join(' ') + '] >>');
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  if (logo) obj(5, '<< /Type /XObject /Subtype /Image /Width ' + logo.width + ' /Height ' + logo.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + logo.jpeg.length + ' >>', logo.jpeg);
  pages.forEach((p, i) => {
    const body = latin(p.join('\n')), c = firstPage + i * 2;
    obj(c, '<< /Length ' + body.length + ' >>', body);
    obj(c + 1, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PAGE_W + ' ' + PAGE_H + '] /Contents ' + c + ' 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >>' + (imageId ? ' /XObject << /Im1 ' + imageId + ' 0 R >>' : '') + ' >> >>');
  });
  const xref = size;
  push('xref\n0 ' + (total + 1) + '\n0000000000 65535 f \n');
  for (let n = 1; n <= total; n += 1) push(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
  push('trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R /Info << /Title (' + pdfText(info.report + ' ' + report.day) + ') /Producer (COS) >> >>\nstartxref\n' + xref + '\n%%EOF\n');
  const out = new Uint8Array(size); let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
