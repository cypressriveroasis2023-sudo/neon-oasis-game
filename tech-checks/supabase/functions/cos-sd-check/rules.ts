// Rules for the daily SD card check (pure; tested in rules_test.mjs).
import { COS_WORDMARK_PNG } from "./email-wordmark.ts";

/** The Central (America/Chicago) calendar day of a moment, moved by `offset` days. */
export function centralDay(ms: number, offset = 0): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day + offset));
  return d.toISOString().slice(0, 10);
}
/** Central midnight of a day, as unix seconds. */
export function centralMidnight(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d);
  const off = (at: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(at)).map(x => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - at;
  };
  let g = wall - off(wall); g = wall - off(g);
  return Math.floor(g / 1000);
}
/** [start, end) of a Central day in unix seconds (23 or 25 hours on a clock-change day). */
export function dayWindow(day: string): [number, number] {
  const [y, m, d] = day.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return [centralMidnight(day), centralMidnight(next)];
}
/** The stretches of [b, e) with no recording, each at least minS long, oldest first, at most 24 (James, 17 Dec 2026:
 *  "COS should figure out on its own" why a camera recorded only part of the day: the gap times are what it matches
 *  against the router, the unit's other cameras and COS's own restarts). Returns [begin, end] in epoch seconds. */
export function gapsOf(segs: Array<{ b: number; e: number }>, b: number, e: number, minS = 600): Array<[number, number]> {
  const s = segs.map(x => [Math.max(b, x.b), Math.min(e, x.e)]).filter(([x, y]) => y > x).sort((p, q) => p[0] - q[0]);
  const out: Array<[number, number]> = [];
  let at = b;
  for (const [x, y] of s) { if (x - at >= minS) out.push([at, x]); at = Math.max(at, y); }
  if (e - at >= minS) out.push([at, e]);
  return out.slice(0, 24);
}
/** The short breaks (minS to under maxS long) between recordings, counted and added up. Most short recordings are not one
 *  long outage but hundreds of breaks of a few minutes (17 Dec 2026: Helios 010 lost 7 h, 24 min of it in breaks of 10 min
 *  or more): a card that stalls, or a camera that keeps restarting. */
export function holesOf(segs: Array<{ b: number; e: number }>, b: number, e: number, minS = 30, maxS = 600): { n: number; s: number } {
  const s = segs.map(x => [Math.max(b, x.b), Math.min(e, x.e)]).filter(([x, y]) => y > x).sort((p, q) => p[0] - q[0]);
  let n = 0, total = 0, at: number | null = null;
  for (const [x, y] of s) {
    if (at !== null && x - at >= minS && x - at < maxS) { n++; total += x - at; }
    at = at === null ? y : Math.max(at, y);
  }
  return { n, s: total };
}
/** Seconds covered by the segments inside [b, e), overlaps counted once. */
export function unionSeconds(segs: Array<{ b: number; e: number }>, b: number, e: number): number {
  const s = segs.map(x => [Math.max(b, x.b), Math.min(e, x.e)]).filter(([x, y]) => y > x).sort((p, q) => p[0] - q[0]);
  let total = 0, cur: number[] | null = null;
  for (const [x, y] of s) {
    if (!cur || x > cur[1]) { if (cur) total += cur[1] - cur[0]; cur = [x, y]; } else cur[1] = Math.max(cur[1], y);
  }
  if (cur) total += cur[1] - cur[0];
  return total;
}

export const FULL_DAY_S = 86400;
// Report a cumulative loss of 10 minutes or more, even across many short gaps.
export const GAP_SECONDS = 600;
/** SD card status codes seen on cards that record normally. */
export const SD_OK_STATUS = [3];

export const hours = (s: number) => {
  const h=Math.floor(s/3600), m=Math.floor(s%3600/60), sec=s%60;
  return [h?h+' h':'',m?m+' min':'',sec?sec+' s':''].filter(Boolean).join(' ') || '0 s';
};

type Row = { reached: boolean; error?: string | null; storage_unread?: boolean; placement?: string | null; sd_num?: number | null; sd_status?: number | null; recorded_s?: number | null; week_old?: boolean | null; total_mb?: number | null; days_held?: number | null; day_s?: number };
const keeps = (d?: number | null) => typeof d === 'number' && d > 0 ? ' · estimated retention ' + d + ' days' : '';
export function judge(r: Row): { verdict: 'red' | 'amber' | 'green' | 'grey' | 'offline'; reason: string } {
  /* James, 11 Dec 2026: a camera that is offline is not "could not check". Unreached and not in the shop = Offline. */
  if (!r.reached) {
    const why = r.error && /refused/i.test(r.error) ? ' (sign-in refused)' : ' (camera or router down)';
    return r.placement === 'SHOP' ? { verdict: 'grey', reason: 'In the shop · could not reach the camera' }
      : { verdict: 'offline', reason: 'Offline' + (r.placement === 'FIELD' ? ' in the field' : '') + ': COS could not reach the camera' + why };
  }
  let v: 'red' | 'amber' | 'green' = 'green', why = '';
  const rec = r.recorded_s, day=r.day_s ?? FULL_DAY_S;
  /* v30 (29 Dec 2026): the card page would not answer but the recording list did. Judge on the recordings alone. */
  if (r.storage_unread && rec!=null && Number.isInteger(rec) && rec>=0 && rec<=day) {
    const note = 'card details not readable';
    if (rec === 0) { v = 'red'; why = 'No recordings listed for this day · ' + note; }
    else if (day-rec >= GAP_SECONDS) { v = 'amber'; why = hours(day-rec) + ' missing from ' + hours(day) + ' · ' + hours(rec) + ' listed · ' + note; }
    else why = hours(rec) + ' recorded · ' + note;
    return r.placement === 'SHOP' ? { verdict: 'grey', reason: 'In the shop · ' + why } : { verdict: v, reason: why };
  }
  if (rec==null || rec<0 || rec>day || !Number.isInteger(rec) || r.sd_num==null || (r.sd_num>0 && r.sd_status==null)) {
    return {verdict:r.placement==='SHOP'?'grey':'amber',reason:'Recording or storage check incomplete'};
  }
  /* A camera with no card of its own can still list a full day (Spotters and Hybrids record to the unit's recorder),
     so a missing card is only a service call when there is no video either. */
  if (r.sd_num === 0 && rec === 0) { v = 'red'; why = 'No SD card reported and no recordings listed'; }
  else if (rec === 0) { v = 'red'; why = 'No recordings listed for this day'; }
  else if (r.sd_num === 0) { v = 'amber'; why = hours(rec) + ' listed · no local SD card reported. Verify the recording destination.'; }
  else if (r.sd_status != null && !SD_OK_STATUS.includes(r.sd_status)) { v = 'amber'; why = 'SD card reports status ' + r.sd_status + ' · ' + hours(rec) + ' recorded'; }
  else if (day-rec >= GAP_SECONDS) { v = 'amber'; why = hours(day-rec) + ' missing from ' + hours(day) + ' · ' + hours(rec) + ' listed'; }
  else if (r.days_held != null && r.days_held > 0 && r.days_held < 7) { v = 'amber'; why = 'Estimated retention under a week' + keeps(r.days_held); }
  else why = hours(rec) + ' recorded' + (r.total_mb ? ' · ' + Math.round(r.total_mb / 1024) + ' GB card' : '') + keeps(r.days_held);
  if (r.placement === 'SHOP') return { verdict: 'grey', reason: 'In the shop · ' + why };
  return { verdict: v, reason: why };
}

/* Recorders (.19, James 11 Dec 2026: "Do it all"): the Spotters whose cameras record to a recorder's hard drive. One row
   per recorder; every channel that has a camera is judged, and the worst one sets the verdict. */
export type RecChan = { n: number; rec: number };
type RecRow = { placement?: string | null; hdd_num: number; hdd_status: number | null; total_mb: number | null; chans: RecChan[]; week_old: boolean | null; days_held?: number | null; day_s?: number };
export function judgeRecorder(r: RecRow): { verdict: 'red' | 'amber' | 'green' | 'grey'; reason: string } {
  const list = (ns: RecChan[]) => ns.map(c => 'Cam ' + c.n).join(', ');
  const each = r.chans.length ? hours(Math.min(...r.chans.map(c => c.rec))) : '';
  let v: 'red' | 'amber' | 'green' = 'green', why = '';
  const day = r.day_s ?? FULL_DAY_S;
  const zero = r.chans.filter(c => c.rec === 0), short = r.chans.filter(c => c.rec > 0 && day - c.rec >= GAP_SECONDS);
  if (r.hdd_num === 0) { v = 'red'; why = 'Recorder reports no local hard drive'; }
  else if (!r.chans.length) { v = 'amber'; why = 'Recorder shows no cameras connected'; }
  else if (zero.length === r.chans.length) { v = 'red'; why = 'No recordings listed on any recorder channel'; }
  else if (zero.length) { v = 'red'; why = list(zero) + ' had no recordings listed · other channels ' + hours(Math.min(...r.chans.filter(c => c.rec > 0).map(c => c.rec))) + '+'; }
  else if (r.hdd_status != null && !SD_OK_STATUS.includes(r.hdd_status)) { v = 'amber'; why = 'Recorder hard drive reports status ' + r.hdd_status + ' · ' + each + ' recorded'; }
  else if (short.length) { v = 'amber'; why = short.map(c => 'Cam ' + c.n + ' missing ' + hours(day-c.rec)).join(', ') + ' of ' + hours(day); }
  else if (r.days_held != null && r.days_held > 0 && r.days_held < 7) { v = 'amber'; why = 'Estimated recorder retention under a week' + keeps(r.days_held); }
  else why = r.chans.length + ' camera' + (r.chans.length === 1 ? '' : 's') + ' on the recorder · ' + each + ' minimum' + (r.total_mb ? ' · ' + Math.round(r.total_mb / 1024) + ' GB drive' : '') + keeps(r.days_held);
  if (r.placement === 'SHOP') return { verdict: 'grey', reason: 'In the shop · ' + why };
  return { verdict: v, reason: why };
}

type Report = { day: string; counts: Record<string, number>; cameras: Array<{ unit: string; camera: string; placement: string | null; customer: string | null; verdict: string; reason: string; todo?: string | null; daysHeld?: number | null; recorder?: boolean; found?: string | null; cause?: string | null; recordedS?: number | null; nights?: number | null; fix?: SdFix | null; loweredAt?: string | null; freeMb?: number | null; totalMb?: number | null }>;
  scheduled?: { unit: string; until: string; note?: string | null; by?: string | null }[]; followups?: boolean };

/* What kind of problem a row is (29 Dec 2026, James: "It's showing issues all the time"). Only 'card' counts as an SD
   card or recording problem; power and offline are the Board's, 'access' is COS not being able to read the camera.
   The COS board's src/sdReport.ts sdKind is the same rule; a test in the board holds the two together. */
export type SdKind = 'card' | 'access' | 'power' | 'fixed' | 'ok';
/** What COS did about it this morning (cos_sd_autofix_read_v1, 30 Dec 2026). 'fixed' takes a card or access problem out of
 *  the count; 'physical' means somebody needs to physically look at the unit; anything else is still being worked on. */
export type SdFix = { state?: string; note?: string | null; why?: string | null; restartedAt?: string | null; at?: string | null };
export const SD_POWER_CAUSES = ['power', 'battery', 'unitcams', 'flickerunit'];
export function sdKind(x: { verdict: string; cause?: string | null; recordedS?: number | null; fix?: SdFix | null }): SdKind {
  const k = baseKind(x);
  return (k === 'card' || k === 'access') && x.fix?.state === 'fixed' ? 'fixed' : k;
}
function baseKind(x: { verdict: string; cause?: string | null; recordedS?: number | null }): SdKind {
  if (x.verdict === 'green' || x.verdict === 'grey') return 'ok';
  if (x.verdict === 'offline') return 'power';
  if (x.verdict === 'login') return 'access';
  if (x.verdict === 'red' || x.verdict === 'novideo') return 'card';
  if (x.cause === 'cos') return 'ok';
  if (x.cause && SD_POWER_CAUSES.includes(x.cause)) return 'power';
  if (x.recordedS == null) return 'access';
  return 'card';
}
const KIND_RANK: Record<SdKind, number> = { card: 0, access: 1, power: 2, fixed: 3, ok: 4 };
/** A unit somebody needs to physically look at: COS tried what it can and it did not work. */
export const physicalOf = (rows: Array<{ fix?: SdFix | null }>) => rows.find(x => x.fix?.state === 'physical')?.fix ?? null;
export const workingOf = (rows: Array<{ fix?: SdFix | null }>) => rows.find(x => x.fix && !['fixed', 'physical', 'skipped'].includes(String(x.fix.state)))?.fix ?? null;
/** One line per unit: its worst kind, its longest run of nights, and whether it is Tech scheduled. */
export function sdUnitsByKind(rep: Report) {
  const sched = new Map((rep.scheduled ?? []).map(x => [x.unit, x]));
  const by = new Map<string, { unit: string; customer: string | null; kind: SdKind; nights: number | null; rows: Report['cameras']; scheduled: typeof rep.scheduled extends (infer T)[] | undefined ? T | null : null }>();
  for (const x of rep.cameras) {
    if (x.placement !== 'FIELD') continue;
    const k = sdKind(x);
    let u = by.get(x.unit);
    if (!u) { u = { unit: x.unit, customer: x.customer, kind: k, nights: null, rows: [], scheduled: (sched.get(x.unit) ?? null) as any }; by.set(x.unit, u); }
    if (KIND_RANK[k] < KIND_RANK[u.kind]) u.kind = k;
    if (k !== 'ok') { u.rows.push(x); if (typeof x.nights === 'number') u.nights = Math.max(u.nights ?? 0, x.nights); }
    if (!u.customer && x.customer) u.customer = x.customer;
  }
  for (const u of by.values()) u.rows = u.rows.filter(x => sdKind(x) === u.kind);
  return [...by.values()].filter(u => u.kind !== 'ok')
    .sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || Number(!physicalOf(a.rows)) - Number(!physicalOf(b.rows))
      || (a.nights ?? 99) - (b.nights ?? 99) || a.unit.localeCompare(b.unit, 'en', { numeric: true }));
}
/* Two weeks of video (James, 30 Dec 2026: "I definitely need at least 2 weeks of footage for all these cameras and NVR
   units"). What each field device's days of video mean, from last night's sampled oldest recording, how full the card is,
   and whether COS lowered its data (app_private.rec_encode_changes, cos_sd_lowered_v1). The COS board's src/sdReport.ts
   keepKind is the same rule; a test in the board holds the two together.
     ok        14 days or more
     climbing  COS lowered its data in the last 16 days; the old footage needs ~14 days to roll off before it shows
     filling   the card or recorder drive is not full yet (over 20% free), so the days still grow by themselves
     card      a full card that cannot get there: 128 GB or smaller, or still short 16 days after COS lowered it. Send a tech
     lower     full and COS has not lowered its data yet (COS can do it from the office) */
export type KeepKind = 'ok' | 'climbing' | 'filling' | 'card' | 'lower';
export const KEEP_DAYS = 14, KEEP_WAIT_DAYS = 16, KEEP_FULL_SHARE = 0.2, KEEP_SMALL_MB = 130 * 1024;
export type KeepRow = { placement?: string | null; daysHeld?: number | null; freeMb?: number | null; totalMb?: number | null; recorder?: boolean; loweredAt?: string | null };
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
/** Counts and the units behind each kind (a unit takes its worst camera), and the day the newest lowering should show 14 days. */
export function keepReport<T extends KeepRow & { unit: string; camera: string; customer?: string | null }>(rows: T[], now: number) {
  const counts: Record<KeepKind, number> = { ok: 0, climbing: 0, filling: 0, card: 0, lower: 0 };
  const units = new Map<string, { unit: string; customer: string | null; kind: KeepKind; rows: T[] }>();
  let ready = 0;
  for (const x of rows) {
    const k = keepKind(x, now); if (!k) continue;
    counts[k]++;
    if (k === 'climbing') ready = Math.max(ready, Date.parse(x.loweredAt!) + KEEP_DAYS * 864e5);
    if (k === 'ok') continue;
    const u = units.get(x.unit) ?? { unit: x.unit, customer: x.customer ?? null, kind: k, rows: [] as T[] };
    if (KEEP_ORDER.indexOf(k) < KEEP_ORDER.indexOf(u.kind)) u.kind = k;
    u.rows.push(x); units.set(x.unit, u);
  }
  const list = [...units.values()].map(u => ({ ...u, rows: u.rows.filter(x => keepKind(x, now) === u.kind) }))
    .sort((a, b) => KEEP_ORDER.indexOf(a.kind) - KEEP_ORDER.indexOf(b.kind) || a.unit.localeCompare(b.unit, 'en', { numeric: true }));
  const measured = Object.values(counts).reduce((a, b) => a + b, 0);
  return { counts, measured, units: list, readyBy: ready ? new Date(ready).toISOString().slice(0, 10) : null };
}
export const keepGb = (mb: number | null | undefined) => typeof mb === 'number' && mb > 0 ? Math.round(mb / 1024) + ' GB' : '';
export const nightsText = (n: number | null | undefined) => n == null ? '' : n <= 1 ? 'New last night' : n >= 61 ? 'Over 60 nights in a row' : n + ' nights in a row';
/** The morning email. Grouped by unit so a service call reads as one stop. */
/** The schedule check's part of the morning email: Watchful armed but the camera not detecting, per camera. */
export type Sched = { counts: { gap: number; extra: number; match: number; unlinked: number }; cameras: { unit: string; camera: string; site: string | null; verdict: string; gapMin: number; gaps: string[] }[] } | null;
export function scheduleLines(s: Sched): string[] {
  if (!s || !s.counts) return [];
  const c = s.counts, gaps = (s.cameras || []).filter(x => x.verdict === 'gap');
  const hrs = (m: number) => (m >= 600 ? Math.round(m / 60) : Math.round(m / 6) / 10) + ' h';
  return ['', 'WATCHFUL vs CAMERA SCHEDULE (Watchful armed but the camera is not detecting):',
    ...(gaps.length ? gaps.map(x => '  ' + x.camera + (x.site ? ' — ' + x.site : '') + ': ' + hrs(x.gapMin) + ' a week missing, e.g. ' + x.gaps.slice(0, 2).join('; ')) : ['  None']),
    '  ' + (c.match || 0) + ' cameras match Watchful · ' + (c.extra || 0) + ' detect more than Watchful (daytime events only) · ' + (c.unlinked || 0) + ' not linked to a Watchful site yet'];
}
/** Days of video each card or drive really holds (12 Dec 2026, James: accurate footage answers for customers). */
export function keptLines(rep: Report): string[] {
  const k = rep.cameras.filter(x => typeof x.daysHeld === 'number' && x.daysHeld! > 0);
  if (!k.length) return [];
  const n = (lo: number, hi: number) => k.filter(x => x.daysHeld! >= lo && x.daysHeld! < hi).length;
  const short = k.filter(x => x.daysHeld! < 7).sort((a, b) => a.daysHeld! - b.daysHeld!);
  return ['', 'DAYS OF VIDEO KEPT (oldest recording still on the card or drive): ' + n(0, 3) + ' under 3 days · ' + n(3, 7) + ' 3 to 7 · ' + n(7, 14) + ' 7 to 14 · ' + n(14, 1e9) + ' 14 or more',
    ...short.slice(0, 40).map(x => '  ' + x.camera + (x.customer ? ' — ' + x.customer : '') + ': ' + x.daysHeld + ' days')];
}
/** Render one model into both mail formats. Counts use unit stops only where clearly labeled. */
export type SdMail = { to: string[]; subject: string; body: string; html?: string };
const BOARD = 'https://cypressriveroasis2023-sudo.github.io/neon-oasis-game/tech-checks/?fleetDashboard=1&sdReport=';
const h = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const NO_VISIT = 'Check for an open service ticket before scheduling a visit.';
const guidance = (verdict: string, todo?: string | null): string => {
  if (verdict === 'red') {
    if (/recorder/i.test(todo ?? '')) return 'Check the affected channel and recorder storage, then test recorded playback.';
    return 'Check recording settings and storage status, then test recorded playback. Save needed footage before replacing or formatting storage.';
  }
  if (verdict === 'offline') return 'Check connectivity and power first. Storage could not be verified.';
  if (verdict === 'login') return 'Check COS access and retry playback. Storage could not be verified.';
  return 'Test playback in the reported gap and check the recording and storage status.';
};
const headingStyle = 'margin:0 0 5px;font-size:20px;line-height:26px;color:#fff';
const muted = 'color:#c7ccd4;font-size:14px;line-height:21px';
export function mailFor(rep: Report, to: string[], sched: Sched = null, now = Date.now()): SdMail {
  const c = rep.counts;
  const reportLink = BOARD + encodeURIComponent(rep.day);
  const when = new Date(rep.day + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  /* v30 (29 Dec 2026): one line per unit, and only card or recording problems are counted. Power and offline units are the
     Board's; COS-could-not-read units say how many nights COS has tried; Tech scheduled units wait for their date. */
  const all = sdUnitsByKind(rep);
  const card = all.filter(u => u.kind === 'card' && !u.scheduled), later = all.filter(u => u.kind === 'card' && u.scheduled);
  const access = all.filter(u => u.kind === 'access'), power = all.filter(u => u.kind === 'power'), fixed = all.filter(u => u.kind === 'fixed');
  const fresh = card.filter(u => u.nights === 1).length;
  const known = rep.followups === true;
  const plural = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many);
  const cardLabel = card.length ? plural(card.length, 'unit has', 'units have') + ' a card or recording problem' + (known && card.length ? ' (' + fresh + ' new last night)' : '') : 'No card or recording problems';
  /* v31 (30 Dec 2026): what COS did this morning, before anyone looks. */
  const cosLine = (u: typeof all[number]) => { const p = physicalOf(u.rows), w = workingOf(u.rows);
    return p ? 'Somebody needs to physically look at this unit. ' + (p.why ?? '') : w ? 'COS is working on it: ' + (w.note ?? 'checking it now.') : ''; };
  const accessTodo = (u: typeof all[number]) => cosLine(u) ? cosLine(u) : (u.nights ?? 0) >= 3
    ? 'COS has tried ' + u.nights + ' nights. IT: open the camera\'s web page, Storage: check the SD card is in and the COS account may read it.'
    : 'COS tries again tonight.';
  const longWhen = when + ', ' + rep.day.slice(0, 4);
  const health = (c.field ?? 0) + ' field devices · ' + (c.green || 0) + ' passed · ' + (c.unverified || 0) + ' unverified · ' + (c.grey || 0) + ' outside field totals' +
    (c.notChecked ? ' · ' + c.notChecked + ' not checked' : '');
  /* 30 Dec 2026: the two-week goal. Each field device's days against 14, what is being done, and who goes out. */
  const keep = keepReport(rep.cameras, now), kc = keep.counts;
  const readyText = keep.readyBy ? new Date(keep.readyBy + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';
  const twoWeeks = keep.measured ? [kc.ok + ' of ' + keep.measured + ' measured field devices keep 14 days or more.',
    kc.climbing ? kc.climbing + ' climbing after COS lowered their data' + (readyText ? ' (should show 14 days by about ' + readyText + ')' : '') + '.' : '',
    kc.filling ? kc.filling + ' still filling their card.' : '',
    kc.card ? kc.card + ' need a bigger card: send a tech.' : '',
    kc.lower ? kc.lower + ' COS can still lower from the office.' : ''].filter(Boolean).join(' ') : 'No days-of-video readings last night.';
  const camDays = (x: Report['cameras'][number]) => (x.recorder ? 'Recorder ' : '') + x.camera + ' keeps ' + x.daysHeld + ' days' + (x.totalMb && !x.recorder ? ' on a ' + keepGb(x.totalMb) + ' card' : '');
  const cardUnits = keep.units.filter(u => u.kind === 'card'), lowerUnits = keep.units.filter(u => u.kind === 'lower');
  const keepTitle = (u: typeof cardUnits[number]) => u.unit + (u.customer ? ' | ' + u.customer : '');
  const CARD_NEXT = 'Send a tech with a 512 GB card for each camera listed (Copy for mHelp on the SD tab). Save needed footage before swapping.';
  const gaps = (sched?.cameras ?? []).filter(x => x.verdict === 'gap');
  const work = (n: number, label: string) => n + ' ' + label + (n === 1 ? '' : 's');
  const gapHeading = gaps.length ? work(gaps.length, 'camera schedule gap') : 'No schedule gaps listed';
  const gapSummary = sched?.counts ? (sched.counts.match || 0) + ' match · ' + (sched.counts.extra || 0) + ' detect outside armed hours · ' + (sched.counts.unlinked || 0) + ' not linked' : '';
  const gapText = (x: typeof gaps[number]) => x.camera + (x.site ? ' | ' + x.site : '') + ': ' + Math.round(x.gapMin / 6) / 10 + ' h/week missing' +
    (x.gaps?.length ? ' · ' + x.gaps.slice(0, 2).join('; ') : '');
  const evidenceNote = 'Recording search is not a playback test. Passing allows less than 10 minutes of missing time in the Central day. No camera settings were changed.';
  const actionLabel = (x: Report['cameras'][number]) => x.recorder ? 'Recorder' : 'Camera';
  const nextSteps = (rows: Report['cameras']) => [...new Set(rows.map(x => x.todo ? x.todo : guidance(x.verdict, x.recorder ? 'recorder' : x.todo)))];
  const line = (x: Report['cameras'][number]) => actionLabel(x) + ' ' + x.camera + ': ' + x.reason + (x.found ? '. COS found: ' + x.found : '');
  const titleFor = (u: typeof all[number]) => u.unit + (u.customer ? ' | ' + u.customer : '') + (known && u.nights != null ? ' | ' + nightsText(u.nights) : '');
  const short1 = (u: typeof all[number]) => titleFor(u) + ': ' + (u.rows[0]?.reason ?? '');
  const overview = [cardLabel, plural(access.length, 'unit', 'units') + ' COS could not read', plural(power.length, 'unit', 'units') + ' off power or offline (not a card problem, see the Board)',
    ...(fixed.length ? [plural(fixed.length, 'unit', 'units') + ' fixed by COS this morning'] : []),
    ...(later.length ? [plural(later.length, 'unit', 'units') + ' Tech scheduled'] : [])];
  type Section = { key: string; title: string; summary: string; color: string; units: typeof all; full: boolean; next: (u: typeof all[number]) => string[] };
  const sections: Section[] = [
    { key: 'card', title: 'Card or recording problems', summary: 'No recording, missing hours with power on, a card warning, or recorded with no picture. COS tries to fix each one itself first.', color: '#ff6767', units: card, full: true, next: u => cosLine(u) ? [cosLine(u)] : nextSteps(u.rows) },
    { key: 'access', title: 'COS could not read', summary: 'COS could not read storage or recordings, so these are unknown, not failed.', color: '#f9ce7e', units: access, full: false, next: u => [accessTodo(u)] },
    { key: 'power', title: 'Not a card problem', summary: 'The unit lost power or is offline, so nothing could record. Follow these on the Board.', color: '#9aa7bd', units: power, full: false, next: () => [] },
    ...(fixed.length ? [{ key: 'fixed', title: 'Fixed by COS this morning', summary: 'COS checked or restarted these and they are recording again. It checks them again tonight.', color: '#3fd27f', units: fixed, full: false,
      next: (u: typeof all[number]) => [String(u.rows.find(x => x.fix?.note)?.fix?.note ?? '')].filter(Boolean) }] : []),
    ...(later.length ? [{ key: 'later', title: 'Tech scheduled', summary: 'Marked in COS. Left out of the count until the date shown.', color: '#7fb0ff', units: later, full: false,
      next: (u: typeof all[number]) => ['Tech scheduled until ' + u.scheduled!.until + (u.scheduled!.note ? ' · ' + u.scheduled!.note : '')] }] : []),
  ];
  const body = [
    'CAMERAS ONSITE', 'Daily recording & storage check', longWhen + ' (Central)', '', ...overview, health, '',
    ...sections.flatMap(({ key, title, summary, units, full, next }) => [title.toUpperCase(), summary,
      ...(units.length ? units.flatMap(u => full
        ? [titleFor(u), ...u.rows.map(x => '  • ' + line(x)), ...next(u).map(t => '  ' + (/^(COS |Somebody)/.test(t) ? '' : 'Next: ') + t), '']
        : ['  • ' + short1(u), ...next(u).map(t => '    ' + t)]) : ['None listed.']),
      ...(key === 'card' && units.length ? [NO_VISIT] : []), '']),
    'TWO WEEKS OF VIDEO', twoWeeks,
    ...(cardUnits.length ? ['Needs a bigger card (send a tech):', ...cardUnits.slice(0, 30).flatMap(u => ['  • ' + keepTitle(u) + ': ' + u.rows.map(camDays).join('; ')]), '  ' + CARD_NEXT] : []),
    ...(lowerUnits.length ? ['COS can still lower:', ...lowerUnits.slice(0, 30).map(u => '  • ' + keepTitle(u) + ': ' + u.rows.map(camDays).join('; '))] : []),
    ...(keep.units.length > 60 ? ['See COS for the rest.'] : []), '',
    ...(sched?.counts ? ['CENTRAL STATION SCHEDULE', gapHeading, gapSummary, ...gaps.map(gapText), ''] : []),
    'Open the dated COS SD report:', reportLink, evidenceNote
  ].join('\n');
  const deck = (title: string, subtitle: string, content: string, accent: string) =>
    '<tr><td style="padding:20px 18px;border-top:3px solid '+ accent +';background:#17181e">' +
    '<h2 style="'+headingStyle+'">'+h(title)+'</h2><p style="margin:0 0 12px;'+muted+'">'+h(subtitle)+'</p>'+ content +'</td></tr>';
  const mutedLine = (s: string) => '<p style="margin:6px 0;'+muted+'">'+h(s)+'</p>';
  const info = (s: string) => '<li style="margin:0 0 5px;overflow-wrap:anywhere">'+h(s)+'</li>';
  const list = (ls: string[]) => '<ul style="padding-left:17px;margin:6px 0;color:#f1f2f4;font-size:14px;line-height:21px">'+ls.join('')+'</ul>';
  const html = '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>'+
    '<body style="margin:0;background:#0b0d12;color:#f4f4f5;font:16px Arial,sans-serif">'+
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#0b0d12"><tr><td style="padding:12px 8px" align="center">'+
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#121318;text-align:left">'+
    '<tr><td style="padding:22px 18px;border-top:4px solid #e23534;background:#111820">'+
    '<img src="cid:cos-sd-wordmark@camerasonsite.com" alt="Cameras Onsite" width="220" height="78" style="display:block;max-width:100%;height:auto;color:#fff;font-size:21px;font-weight:bold">'+
    '<h1 style="margin:16px 0 6px;color:#fff;font-size:26px;line-height:30px">Daily recording &amp; storage check</h1>'+
    '<p style="margin:0;color:#f7c76b;font-size:14px">'+h(longWhen)+' · Central time</p></td></tr>'+
    deck('At a glance', health, list(overview.map(info)), '#e23534') +
    sections.map(({ key, title, summary, color, units, full, next }) => deck(title, summary,
      units.length ? (full ? units.map(u => '<div style="margin:0 0 10px;padding:12px;background:#22242c;border-left:3px solid '+color+'">'+
        '<p style="margin:0;font-size:15px;font-weight:bold;color:#fff;overflow-wrap:anywhere">'+h(titleFor(u))+'</p>'+
        list(u.rows.map(x => info(line(x)))) +
        next(u).map(t => /^Somebody needs/.test(t) ? '<p style="margin:8px 0 4px;color:#ff8a8a;font-weight:bold;font-size:15px">'+h(t)+'</p>' : mutedLine((/^COS /.test(t) ? '' : 'Next: ')+t)).join('')+'</div>').join('')
        : list(units.map(u => info(short1(u) + (next(u).length ? ' · ' + next(u).join(' ') : ''))))) +
        (key === 'card' ? mutedLine(NO_VISIT) : '') : mutedLine('None listed.'), color)).join('')+
    deck('Two weeks of video', twoWeeks,
      (cardUnits.length ? '<p style="margin:8px 0 4px;color:#ff8a8a;font-weight:bold;font-size:15px">Needs a bigger card: send a tech</p>' +
        list(cardUnits.slice(0, 30).map(u => info(keepTitle(u) + ': ' + u.rows.map(camDays).join('; ')))) + mutedLine(CARD_NEXT) : '') +
      (lowerUnits.length ? '<p style="margin:8px 0 4px;color:#f9ce7e;font-weight:bold;font-size:15px">COS can still lower</p>' +
        list(lowerUnits.slice(0, 30).map(u => info(keepTitle(u) + ': ' + u.rows.map(camDays).join('; ')))) : ''), '#e3b75f')+
    (sched?.counts ? deck('Central Station schedule', gapHeading + ' · ' + gapSummary, list(gaps.map(x => info(gapText(x)))), '#e3b75f') : '')+
    '<tr><td style="padding:22px 18px;color:#fff"><a href="'+h(reportLink)+'" style="display:inline-block;padding:12px 16px;background:#f7c76b;color:#191511;font-weight:bold;text-decoration:none;border-radius:6px">Open SD report</a>'+
    mutedLine('Sign in to COS as Owner or IT to see this recording day.')+mutedLine(evidenceNote)+'</td></tr></table></td></tr></table></body></html>';
  const summary = card.length ? plural(card.length, 'card problem', 'card problems') + (known ? ' (' + fresh + ' new)' : '') : 'No card problems';
  const subject = (c.notChecked ? 'INCOMPLETE | ' : '') + 'Cameras Onsite SD Report | ' + when + ' | ' + summary;
  return { to, subject, body, html };
}

const EMAIL = /^[^\s@<>",]+@[^\s@<>",]+\.[A-Za-z]{2,}$/;
export function rawEmail(m: SdMail, sender: string, id: string): string {
  const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
  const wrap = (s: string) => (s.match(/.{1,76}/g) ?? []).join('\r\n');
  const enc = (s: string) => wrap(b64(s.replace(/\r?\n/g, '\r\n')));
  const to = m.to.filter(e => EMAIL.test(e)).join(', ');
  if (!to) throw new Error('no_recipient');
  const safeId = id.replace(/[^A-Za-z0-9-]/g, '');
  const alt = 'cos-sd-alternative-' + safeId, related = 'cos-sd-related-' + safeId;
  const subject = m.subject.replace(/[\r\n]/g, ' ');
  const foldedSubject = /^[\x20-\x7e]+$/.test(subject) ? subject : '=?UTF-8?B?' + b64(subject) + '?=';
  const head = 'From: "James Martin" <' + sender + '>\r\nTo: ' + to + '\r\nSubject: ' + foldedSubject + '\r\n'
    + 'Message-ID: <cos-sd-' + safeId + '@camerasonsite.com>\r\nMIME-Version: 1.0\r\n';
  const part = (kind: string, value: string) => 'Content-Type: text/' + kind + '; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + enc(value) + '\r\n';
  const mime = m.html ? 'Content-Type: multipart/alternative; boundary="' + alt + '"\r\n\r\n'
    + '--' + alt + '\r\n' + part('plain', m.body)
    + '--' + alt + '\r\nContent-Type: multipart/related; type="text/html"; boundary="' + related + '"\r\n\r\n'
    + '--' + related + '\r\n' + part('html', m.html)
    + '--' + related + '\r\nContent-Type: image/png\r\nContent-Transfer-Encoding: base64\r\nContent-ID: <cos-sd-wordmark@camerasonsite.com>\r\nContent-Disposition: inline\r\n\r\n'
    + wrap(COS_WORDMARK_PNG) + '\r\n--' + related + '--\r\n--' + alt + '--\r\n' : part('plain', m.body);
  return b64(head + mime).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
