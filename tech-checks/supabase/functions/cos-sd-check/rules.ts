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

type Row = { reached: boolean; error?: string | null; placement?: string | null; sd_num?: number | null; sd_status?: number | null; recorded_s?: number | null; week_old?: boolean | null; total_mb?: number | null; days_held?: number | null; day_s?: number };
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

type Report = { day: string; counts: Record<string, number>; cameras: Array<{ unit: string; camera: string; placement: string | null; customer: string | null; verdict: string; reason: string; todo?: string | null; daysHeld?: number | null; recorder?: boolean; found?: string | null }> };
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
export function mailFor(rep: Report, to: string[], sched: Sched = null): SdMail {
  const c = rep.counts;
  const reportLink = BOARD + encodeURIComponent(rep.day);
  const when = new Date(rep.day + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const specs = [
    ['red', 'Service review first', 'No usable recording was listed for at least one camera, or storage was reported missing.', '#ff6767'],
    ['offline', 'Unit offline', 'COS could not check storage while the unit was offline.', '#ffbc65'],
    ['login', 'Check access', 'COS could not read all recordings or storage details.', '#f9ce7e'],
    ['amber', 'Recording, storage or incomplete check', 'Review missing time of 10 minutes or more, storage warnings and unverified checks. Confirm playback before dispatch.', '#f9ce7e'],
  ];
  const sections = specs.map(([key, title, summary, color]) => {
    const by = new Map<string, typeof rep.cameras>();
    for (const x of rep.cameras.filter(x => x.verdict === key)) {
      const identity = JSON.stringify([x.unit, x.customer, x.placement]);
      by.set(identity, [...(by.get(identity) ?? []), x]);
    }
    const units = [...by.values()].map(rows => [rows[0].unit, rows] as const);
    return { key, title, summary, color, units };
  });
  const stops = sections[0].units.length;
  const work = (n: number, label: string) => n + ' ' + label + (n === 1 ? '' : 's');
  const redLabel = stops + (stops === 1 ? ' unit needs service review' : ' units need service review');
  const longWhen = when + ', ' + rep.day.slice(0, 4);
  const health = (c.field ?? 0) + ' field devices · ' + (c.green || 0) + ' passed · ' + (c.unverified || 0) + ' unverified · ' + (c.grey || 0) + ' outside field totals' +
    (c.notChecked ? ' · ' + c.notChecked + ' not checked' : '');
  const kept = rep.cameras.filter(x => x.placement === 'FIELD' && typeof x.daysHeld === 'number' && x.daysHeld > 0);
  const short = kept.filter(x => x.daysHeld! < 7).sort((a, b) => a.daysHeld! - b.daysHeld!);
  const retention = 'Estimated from sampled recording times. ' + (kept.length ? short.length + ' of ' + kept.length + ' measured entries showed less than 7 days.' : 'No retention measurements available.') + (c.underWeek ? ' ' + c.underWeek + ' otherwise normal entries are flagged for short retention.' : '') + (short.length || c.underWeek ? ' Preserve needed footage before it rolls off.' : '');
  const gaps = (sched?.cameras ?? []).filter(x => x.verdict === 'gap');
  const gapHeading = gaps.length ? work(gaps.length, 'camera schedule gap') : 'No schedule gaps listed';
  const gapSummary = sched?.counts ? (sched.counts.match || 0) + ' match · ' + (sched.counts.extra || 0) + ' detect outside armed hours · ' + (sched.counts.unlinked || 0) + ' not linked' : '';
  const gapText = (x: typeof gaps[number]) => x.camera + (x.site ? ' | ' + x.site : '') + ': ' + Math.round(x.gapMin / 6) / 10 + ' h/week missing' +
    (x.gaps?.length ? ' · ' + x.gaps.slice(0, 2).join('; ') : '');
  const evidenceNote = 'Recording search is not a playback test. Passing allows less than 10 minutes of missing time in the Central day. No camera settings were changed.';
  const actionLabel = (x: Report['cameras'][number]) => x.recorder ? 'Recorder' : 'Camera';
  // what COS found about a short recording (17 Dec 2026): its fix is the next step, said once per unit
  const nextSteps = (key: string, rows: typeof rep.cameras) => [...new Set(rows.map(x => x.todo ? x.todo : guidance(key, x.recorder ? 'recorder' : x.todo)))];
  const line = (x: Report['cameras'][number]) => actionLabel(x) + ' ' + x.camera + ': ' + x.reason + (x.found ? '. COS found: ' + x.found : '');
  const titleFor = (unit: string, rows: typeof rep.cameras) =>
    unit + (rows[0]?.customer ? ' | ' + rows[0].customer : '') + (rows[0]?.placement ? '' : ' | placement unverified');
  const overview = [redLabel, (c.offline || 0) + ' offline', (c.login || 0) + ' need access checks', (c.amber || 0) + ' need review, including incomplete checks'];
  const body = [
    'CAMERAS ONSITE', 'Daily recording & storage check', longWhen + ' (Central)', '', ...overview, health, '',
    ...sections.flatMap(({ key, title, summary, units }) => [title.toUpperCase(), summary,
      ...(units.length ? units.flatMap(([unit, rows]) => [titleFor(unit, rows),
        ...rows.map(x => '  • ' + line(x)),
        ...nextSteps(key, rows).map(t => '  Next: ' + t), '']) : ['None listed.', '']),
      ...(key === 'red' && units.length ? [NO_VISIT, ''] : [])]),
    'VIDEO RETENTION', retention, ...short.slice(0, 40).map(x => '  • ' + x.camera + (x.customer ? ' | ' + x.customer : '') + ': ' + x.daysHeld + ' days'),
    ...(short.length > 40 ? ['See COS for the rest.'] : []), '',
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
    sections.map(({ key, title, summary, color, units }) => deck(title, summary,
      units.length ? units.map(([unit, rows]) => '<div style="margin:0 0 10px;padding:12px;background:#22242c;border-left:3px solid '+color+'">'+
        '<p style="margin:0;font-size:15px;font-weight:bold;color:#fff;overflow-wrap:anywhere">'+h(titleFor(unit, rows))+'</p>'+
        list(rows.map(x => info(line(x)))) +
        nextSteps(key, rows).map(t => mutedLine('Next: '+t)).join('')+'</div>').join('') +
        (key === 'red' ? mutedLine(NO_VISIT) : '') : mutedLine('None listed.'), color)).join('')+
    deck('Video retention', retention, short.length ? list(short.slice(0, 40).map(x => info(x.camera + (x.customer ? ' | ' + x.customer : '') + ': ' + x.daysHeld + ' days'))) + (short.length > 40 ? mutedLine('See COS for the rest.') : '') : '', '#e3b75f')+
    (sched?.counts ? deck('Central Station schedule', gapHeading + ' · ' + gapSummary, list(gaps.map(x => info(gapText(x)))), '#e3b75f') : '')+
    '<tr><td style="padding:22px 18px;color:#fff"><a href="'+h(reportLink)+'" style="display:inline-block;padding:12px 16px;background:#f7c76b;color:#191511;font-weight:bold;text-decoration:none;border-radius:6px">Open SD report</a>'+
    mutedLine('Sign in to COS as Owner or IT to see this recording day.')+mutedLine(evidenceNote)+'</td></tr></table></td></tr></table></body></html>';
  const summary = stops ? stops + ' service review' + (stops === 1 ? '' : 's')
    : (c.amber||0)+(c.login||0)+(c.offline||0) + ' need review';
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
