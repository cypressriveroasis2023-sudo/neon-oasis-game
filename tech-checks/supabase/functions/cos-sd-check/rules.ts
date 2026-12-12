// Rules for the daily SD card check (pure; tested in rules_test.mjs).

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
/** Under this share of the day recorded is called abnormal (gaps). */
export const GAP_SHARE = 0.83;   // about 20 of 24 hours
/** SD card status codes seen on cards that record normally. */
export const SD_OK_STATUS = [3];

export const hours = (s: number) => { const h = s / 3600; return h >= 10 ? Math.round(h) + ' h' : (Math.round(h * 10) / 10) + ' h'; };

type Row = { reached: boolean; error?: string | null; placement?: string | null; sd_num?: number | null; sd_status?: number | null; recorded_s?: number | null; week_old?: boolean | null; total_mb?: number | null; days_held?: number | null };
const keeps = (d?: number | null) => typeof d === 'number' && d > 0 ? ' · keeps ' + d + ' days of video' : '';
export function judge(r: Row): { verdict: 'red' | 'amber' | 'green' | 'grey' | 'offline'; reason: string } {
  /* James, 11 Dec 2026: a camera that is offline is not "could not check". Unreached and not in the shop = Offline. */
  if (!r.reached) {
    const why = r.error && /refused/i.test(r.error) ? ' (sign-in refused)' : ' (camera or router down)';
    return r.placement === 'SHOP' ? { verdict: 'grey', reason: 'In the shop · could not reach the camera' }
      : { verdict: 'offline', reason: 'Offline' + (r.placement === 'FIELD' ? ' in the field' : '') + ': COS could not reach the camera' + why };
  }
  let v: 'red' | 'amber' | 'green' = 'green', why = '';
  const rec = r.recorded_s ?? 0;
  /* A camera with no card of its own can still list a full day (Spotters and Hybrids record to the unit's recorder),
     so a missing card is only a service call when there is no video either. */
  if (r.sd_num === 0 && rec === 0) { v = 'red'; why = 'No SD card and no video all day'; }
  else if (rec === 0) { v = 'red'; why = 'No video recorded all day'; }
  else if (r.sd_num === 0) { v = rec < FULL_DAY_S * GAP_SHARE ? 'amber' : 'green'; why = hours(rec) + ' recorded · no SD card in the camera (records to the unit recorder)'; }
  else if (r.sd_status != null && !SD_OK_STATUS.includes(r.sd_status)) { v = 'amber'; why = 'SD card reports status ' + r.sd_status + ' · ' + hours(rec) + ' recorded'; }
  else if (rec < FULL_DAY_S * GAP_SHARE) { v = 'amber'; why = 'Only ' + hours(rec) + ' of 24 h recorded'; }
  else if (r.week_old === false) { v = 'amber'; why = 'Nothing on the card from a week ago (card full early, too small, or replaced)' + keeps(r.days_held); }
  else why = hours(rec) + ' recorded' + (r.total_mb ? ' · ' + Math.round(r.total_mb / 1024) + ' GB card' : '') + keeps(r.days_held);
  if (v !== 'green' && r.placement === 'SHOP') return { verdict: 'grey', reason: 'In the shop · ' + why };
  return { verdict: v, reason: why };
}

/* Recorders (.19, James 11 Dec 2026: "Do it all"): the Spotters whose cameras record to a recorder's hard drive. One row
   per recorder; every channel that has a camera is judged, and the worst one sets the verdict. */
export type RecChan = { n: number; rec: number };
type RecRow = { placement?: string | null; hdd_num: number; hdd_status: number | null; total_mb: number | null; chans: RecChan[]; week_old: boolean | null; days_held?: number | null };
export function judgeRecorder(r: RecRow): { verdict: 'red' | 'amber' | 'green' | 'grey'; reason: string } {
  const list = (ns: RecChan[]) => ns.map(c => 'Cam ' + c.n).join(', ');
  const each = r.chans.length ? hours(Math.min(...r.chans.map(c => c.rec))) : '';
  let v: 'red' | 'amber' | 'green' = 'green', why = '';
  const zero = r.chans.filter(c => c.rec === 0), short = r.chans.filter(c => c.rec > 0 && c.rec < FULL_DAY_S * GAP_SHARE);
  if (r.hdd_num === 0) { v = 'red'; why = 'Recorder has no working hard drive'; }
  else if (!r.chans.length) { v = 'amber'; why = 'Recorder shows no cameras connected'; }
  else if (zero.length === r.chans.length) { v = 'red'; why = 'Recorder recorded nothing all day on any camera'; }
  else if (zero.length) { v = 'red'; why = list(zero) + ' recorded nothing all day (recorder) · the other cameras ' + hours(Math.min(...r.chans.filter(c => c.rec > 0).map(c => c.rec))) + '+'; }
  else if (r.hdd_status != null && !SD_OK_STATUS.includes(r.hdd_status)) { v = 'amber'; why = 'Recorder hard drive reports status ' + r.hdd_status + ' · ' + each + ' recorded'; }
  else if (short.length) { v = 'amber'; why = short.map(c => 'Cam ' + c.n + ' only ' + hours(c.rec)).join(', ') + ' of 24 h (recorder)'; }
  else if (r.week_old === false) { v = 'amber'; why = 'Nothing on the recorder drive from a week ago (drive small or replaced)' + keeps(r.days_held); }
  else why = r.chans.length + ' camera' + (r.chans.length === 1 ? '' : 's') + ' on the recorder · ' + each + ' each' + (r.total_mb ? ' · ' + Math.round(r.total_mb / 1024) + ' GB drive' : '') + keeps(r.days_held);
  if (v !== 'green' && r.placement === 'SHOP') return { verdict: 'grey', reason: 'In the shop · ' + why };
  return { verdict: v, reason: why };
}

type Report = { day: string; counts: Record<string, number>; cameras: Array<{ unit: string; camera: string; placement: string | null; customer: string | null; verdict: string; reason: string; todo?: string | null; daysHeld?: number | null; recorder?: boolean }> };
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
export function mailFor(rep: Report, to: string[], sched: Sched = null): { to: string[]; subject: string; body: string } {
  const c = rep.counts, when = new Date(rep.day + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const group = (verdict: string) => {
    const by = new Map<string, typeof rep.cameras>();
    for (const x of rep.cameras.filter(x => x.verdict === verdict)) { const k = x.unit; by.set(k, [...(by.get(k) || []), x]); }
    return [...by.entries()].map(([unit, cams]) => '  ' + unit + (cams[0].customer ? ' — ' + cams[0].customer : '') + (cams[0].placement ? '' : ' (placement not matched in mHelp)') + '\n'
      + cams.map(x => '      ' + x.camera + ': ' + x.reason).join('\n')
      // one "What to do" per unit when every camera has the same one, else per camera
      + (() => { const t = [...new Set(cams.map(x => x.todo).filter(Boolean))]; return t.length ? '\n' + t.map(x => '      What to do: ' + x).join('\n') : ''; })());
  };
  const red = group('red'), off = group('offline'), login = group('login'), amber = group('amber'), grey = group('grey');
  const lines = [
    'SD card check for ' + when + ' (Central)', '',
    (c.red || 0) + ' service call' + (c.red === 1 ? '' : 's') + ' · ' + (c.offline || 0) + ' offline · ' + (c.login || 0) + ' online but COS could not get in · ' + (c.amber || 0) + ' to look at · ' + (c.green || 0) + ' good · ' + (c.grey || 0) + ' in the shop'
      + (c.notChecked ? ' · ' + c.notChecked + ' not checked yet' : ''), '',
    'SERVICE CALLS (no card, or no video all day):', ...(red.length ? red : ['  None']), '',
    'OFFLINE (Star4Live shows these offline too, so the card could not be read):', ...(off.length ? off : ['  None']), '',
    'ONLINE, BUT COS COULD NOT GET IN (the camera is up; COS could not read its card):', ...(login.length ? login : ['  None']), '',
    'LOOK AT (part of the day missing, or a card or drive problem):', ...(amber.length ? amber : ['  None']), '',
    'IN THE SHOP OR NOT IN USE: ' + (c.grey || 0) + ' cameras, nothing to do.',
    // James, 12 Dec 2026: under a week of video is one quiet line, not "look at"
    ...(c.underWeek ? ['HOLD UNDER A WEEK OF VIDEO: ' + c.underWeek + ' record all day, but the card or drive fills in a few days and overwrites. Nothing to do now.'] : []),
    ...keptLines(rep),
    ...scheduleLines(sched), '',
    'Full list: COS board, SD cards tab.',
    'Read-only check: COS signed in to each camera and read its card and recording list. Nothing on the cameras was changed.',
  ];
  const gapN = sched?.counts?.gap || 0;
  return { to, subject: 'SD cards ' + when + ': ' + (c.red || 0) + ' service call' + (c.red === 1 ? '' : 's') + ', ' + (c.amber || 0) + ' to look at' + (gapN ? ', ' + gapN + ' schedule gap' + (gapN === 1 ? '' : 's') : ''), body: lines.join('\n') };
}

const EMAIL = /^[^\s@<>",]+@[^\s@<>",]+\.[A-Za-z]{2,}$/;
export function rawEmail(m: { to: string[]; subject: string; body: string }, sender: string, id: string): string {
  const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
  const to = m.to.filter(e => EMAIL.test(e)).join(', ');
  if (!to) throw new Error('no_recipient');
  const head = 'From: "James Martin" <' + sender + '>\r\nTo: ' + to + '\r\nSubject: =?UTF-8?B?' + b64(m.subject.replace(/[\r\n]/g, ' ')) + '?=\r\n'
    + 'Message-ID: <cos-sd-' + id.replace(/[^A-Za-z0-9-]/g, '') + '@camerasonsite.com>\r\nMIME-Version: 1.0\r\n'
    + 'Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n';
  const body = b64(m.body.replace(/\r?\n/g, '\r\n')).replace(/.{1,76}/g, '$&\r\n');
  return b64(head + body).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
