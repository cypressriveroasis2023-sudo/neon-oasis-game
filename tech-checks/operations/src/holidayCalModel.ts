// Holiday calendar: pure helpers for the screen (tested by tests/holiday-calendar.test.mjs).
// James Martin, 20 Dec 2026: "I want to build an area with a calendar where we can set holidays through out the year".
// The dates COS fills in match Tech Check's holiday-cal rules.ts: monitoring 6 PM the night before to 7 AM the morning
// after; form email 21 days before, reminder 7 days before, answers due 5 days before.

export type HolidayCounts = {sites: number; sent: number; left_out: number; answered: number; waiting: number; closed: number; normal: number; own_times: number};
export type Holiday = {
  label: string; name: string; holiday_date: string; start_local: string; end_local: string; send_on: string; reminder_on: string; answer_by: string;
  status: string; legacy: boolean; cameras_on: boolean; prepared_at: string | null; notified_ready_at: string | null; approved_by: string | null; approved_at: string | null;
  sent_at: string | null; reminded_at: string | null; apply_report_at: string | null; restore_report_at: string | null; window_text: string; notes: string | null;
  counts?: HolidayCounts;
  channel?: string | null;   // 'text': the form and the reminder go by text message (James, 23 Dec 2026); anything else is email
  practice?: boolean | null; // a practice run: one test site, the Owner's phone, the lab unit (James, 24 Dec 2026)
  last_tick_at?: string | null;
};
export type HolidayCoverageTarget = {key:string; unit:string; name:string; channel:number; state:'verified'|'attention'|'pending'|'restored'; reason:string; verified_at:string|null; restored_at:string|null};
export type HolidayCoverage = {phase:'active'|'ended'|'future'|'unknown'; window:{start:string;end:string}|null; watchful:{matched:boolean;at:string|null;reason:string};targets:HolidayCoverageTarget[];unknown:{unit:string;reason:string}[];manual:string[];complete:boolean};
export type HolidayCoverageTotals = {expected:number;verified:number;attention:number;pending:number;restored:number;unknownUnits:number;manualUnits:number;sitesComplete:number;sitesNotComplete:number;source_complete:boolean};
export type HolidaySite = {
  coverage?: HolidayCoverage | null;
  site: string; status: string; contacts: string[]; sent_at: string | null; note: string | null; units: string[];
  answer: {choice: string; text: string; by: string | null; email: string | null; at: string} | null;
  own: {start?: string; end?: string; christmas?: (string | null)[]; newyear?: (string | null)[]} | null;
  watchful: {action: string; at: string} | null; cameras: {total: number; on: number; back: number} | null;
  texted?: number | null;    // people at the site who got the form by text
};
/** True when this holiday asks its customers by text. */
export const byText = (h: {channel?: string | null}) => h.channel === 'text';
/** The camera switch and its times (Christmas / New Year: its own jobs; a calendar holiday: cameras_on). */
export type HolidayCameras = {on: boolean; some: boolean; switches: {what: string; when: string; retry: string}[]};
export type CheckMark = 'ok' | 'warn' | 'bad' | 'info' | 'later';
/** A read-only Check now: each site's badge and lines (lines start with ✅ / ⚠️ / ❌). */
export type HolidayCheck = {at: string; by: string | null; pending: boolean; runs: number; expected: number;
  totals: Record<CheckMark, number>; sites: Record<string, {mark: CheckMark; lines: string[]}>; other: string[]};
/** A site put back to normal now (James, 21 Dec 2026): who, when, and what the cameras, recorders and Watchful answered. */
export type HolidayPutback = {at: string; by: string; previous: string | null; pending: boolean; mark: CheckMark; lines: string[]};
export type HolidayDetail = {coverage?: HolidayCoverageTotals; holiday: Holiday; sites: HolidaySite[]; cameras?: HolidayCameras; check?: HolidayCheck | null; putbacks?: Record<string, HolidayPutback>};
/** A site can be put back while its answer closes it and the holiday has not ended yet (its own times included). */
export const canPutBack = (s: HolidaySite, h: Holiday, today: string) => !!s.answer && s.answer.choice !== 'normal' && s.status !== 'removed'
  && h.status !== 'cancelled' && h.status !== 'done' && today <= h.end_local.slice(0, 10);
/** A stored instant (UTC) as Central-time words, e.g. "Sun Dec 20, 10:41 PM". */
export function centralWords(instant: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'})
    .formatToParts(new Date(instant)).map(x => [x.type, x.value]));
  return timeWords(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`);
}
/** The words at the top of a check. */
export function checkWords(c: HolidayCheck): string {
  if (c.pending) return 'Checking every camera and Watchful site now. This takes a minute or two…';
  const parts = [c.totals.ok && `${c.totals.ok} good`, c.totals.later && `${c.totals.later} at their own time or by hand`, c.totals.warn && `${c.totals.warn} to watch`, c.totals.bad && `${c.totals.bad} problem${c.totals.bad === 1 ? '' : 's'}`, c.totals.info && `${c.totals.info} not closed (nothing to switch)`].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Nothing to check yet.';
}

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (day: string, n: number) => iso(new Date(Date.parse(day + 'T12:00:00Z') + n * DAY));
export const weekday = (day: string) => new Date(Date.parse(day + 'T12:00:00Z')).getUTCDay();

/** n-th (1-based) weekday (0 = Sunday) of a month; n = -1 is the last one. */
function nth(year: number, month: number, dow: number, n: number): string {
  if (n > 0) { const first = new Date(Date.UTC(year, month, 1, 12)); const shift = (dow - first.getUTCDay() + 7) % 7; return iso(new Date(Date.UTC(year, month, 1 + shift + 7 * (n - 1), 12))); }
  const last = new Date(Date.UTC(year, month + 1, 0, 12)); const back = (last.getUTCDay() - dow + 7) % 7; return iso(new Date(Date.UTC(year, month + 1, -back, 12)));
}
/** Easter Sunday (Gregorian, anonymous algorithm). */
function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${pad(month)}-${pad(day)}`;
}
/** The usual US holidays a construction site closes for, for one year. */
export function usHolidays(year: number): {name: string; date: string}[] {
  return [
    {name: "New Year's Day", date: `${year}-01-01`},
    {name: 'Martin Luther King Jr. Day', date: nth(year, 0, 1, 3)},
    {name: "Presidents' Day", date: nth(year, 1, 1, 3)},
    {name: 'Good Friday', date: addDays(easter(year), -2)},
    {name: 'Easter', date: easter(year)},
    {name: 'Memorial Day', date: nth(year, 4, 1, -1)},
    {name: 'Juneteenth', date: `${year}-06-19`},
    {name: 'Independence Day', date: `${year}-07-04`},
    {name: 'Labor Day', date: nth(year, 8, 1, 1)},
    {name: 'Columbus Day', date: nth(year, 9, 1, 2)},
    {name: 'Veterans Day', date: `${year}-11-11`},
    {name: 'Thanksgiving', date: nth(year, 10, 4, 4)},
    {name: 'Day after Thanksgiving', date: addDays(nth(year, 10, 4, 4), 1)},
    {name: 'Christmas Eve', date: `${year}-12-24`},
    {name: 'Christmas', date: `${year}-12-25`},
    {name: "New Year's Eve", date: `${year}-12-31`},
  ];
}
/** The next date of a named US holiday on or after today. */
export function nextHoliday(name: string, today: string): string | null {
  const y = Number(today.slice(0, 4));
  for (const year of [y, y + 1]) { const h = usHolidays(year).find(x => x.name === name); if (h && h.date >= today) return h.date; }
  return null;
}

export function defaultsFor(day: string, today: string) {
  let send = addDays(day, -21), reminder = addDays(day, -7), answerBy = addDays(day, -5);
  if (send < today) send = today;
  if (reminder < send) reminder = send;
  if (answerBy < reminder) answerBy = reminder;
  return {start_local: `${addDays(day, -1)}T18:00:00`, end_local: `${addDays(day, 1)}T07:00:00`, send_on: send, reminder_on: reminder, answer_by: answerBy};
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dayWords = (day: string) => `${DOW[weekday(day)]} ${MON[+day.slice(5, 7) - 1]} ${+day.slice(8, 10)}`;
export const monthWords = (month: string) => `${MONTH[+month.slice(5, 7) - 1]} ${month.slice(0, 4)}`;
export function timeWords(local: string) {
  const h = +local.slice(11, 13), m = local.slice(14, 16);
  return `${dayWords(local.slice(0, 10))}, ${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The weeks shown for a month (Sunday first), as 'YYYY-MM-DD'. */
export function monthGrid(month: string): string[] {
  const first = month + '-01';
  const start = addDays(first, -weekday(first));
  const last = addDays(addDays(first, 32).slice(0, 8) + '01', -1);
  const end = addDays(last, 6 - weekday(last));
  const days: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  return days;
}
export const moveMonth = (month: string, n: number) => { const y = +month.slice(0, 4), m = +month.slice(5, 7) - 1 + n; const d = new Date(Date.UTC(y, m, 1, 12)); return iso(d).slice(0, 7); };

/** Which days a holiday's monitoring window touches (for shading the calendar). */
export function windowDays(h: Pick<Holiday, 'start_local' | 'end_local'>): string[] {
  const out: string[] = [];
  for (let d = h.start_local.slice(0, 10); d <= h.end_local.slice(0, 10); d = addDays(d, 1)) out.push(d);
  return out;
}

export type Phase = {word: string; tone: 'grey' | 'gold' | 'blue' | 'green' | 'red'; next: string};

// ---- A practice run (James Martin, 24 Dec 2026: a trial "on you only": one test site, his phone, the lab unit).
export type PracticeRow = {what: string; state: 'done' | 'now' | 'wait'; note: string};
/** 'YYYY-MM-DDTHH:MM:SS' wall time moved by minutes (text only, no time zone involved). */
export const shiftLocal = (local: string, minutes: number) => new Date(Date.parse(local.slice(0, 19) + 'Z') + minutes * 60_000).toISOString().slice(0, 19);
/** The practice as a checklist: what has happened, what is happening, what comes next and when. */
/** " at 12:31 PM" in Central time, or nothing when the time cannot be read. */
const atWords = (iso: string | null | undefined) => { const ms = Date.parse(String(iso ?? '')); return Number.isFinite(ms) ? ` at ${new Date(ms).toLocaleTimeString('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'})}` : ''; };
export function practiceRows(h: Holiday, site: HolidaySite | null): PracticeRow[] {
  const started = h.status === 'approved' || h.status === 'done', a = site?.answer ?? null, cams = site?.cameras ?? null;
  const closed = !!a && a.choice !== 'normal', over = h.status === 'done';
  const rows: PracticeRow[] = [];
  const add = (what: string, done: boolean, note: string, waitNote?: string) => {
    const earlier = rows.every(r => r.state === 'done');
    rows.push({what, state: done ? 'done' : earlier && started && !over ? 'now' : 'wait', note: done || (earlier && started) ? note : waitNote ?? note});
  };
  add('Text to your phone', !!site?.sent_at, site?.sent_at ? `Sent${atWords(site.sent_at)}. It carries this site’s real answer link.` : started ? 'Going out now.' : 'Goes when you start the practice.');
  add('Your answer', !!a, a ? `${a.text}${atWords(a.at) ? ` Saved${atWords(a.at)}.` : ''}` : 'Open the link in the text and pick Closed.', 'Then you answer on the link, like a customer.');
  if (a && !closed) { rows.push({what: 'Nothing to switch', state: 'done', note: 'You picked No change, so Watchful and the cameras stay as they are.'}); }
  else {
    add('Watchful', !!site?.watchful, site?.watchful ? `Holiday entry ${site.watchful.action.replace(/_/g, ' ')} on the test site${atWords(site.watchful.at)}.` : 'COS puts the 24-hour entry on the test site’s Watchful calendar.');
    add('Cameras on 24-hour', !!cams && cams.total > 0 && cams.on === cams.total, cams && cams.total ? `${cams.on} of ${cams.total} cameras switched and read back.` : `The lab unit switches from about ${timeWords(shiftLocal(h.start_local, -30))}.`);
    add('Cameras back to normal', !!cams && cams.total > 0 && cams.back === cams.total, cams && cams.total && cams.back ? `${cams.back} of ${cams.total} cameras back on the test site’s normal schedule.` : `COS puts them back from about ${timeWords(shiftLocal(h.end_local, -30))}.`);
    add('Reports in your email', !!h.restore_report_at, h.restore_report_at ? 'Both reports sent to you only.' : h.apply_report_at ? 'The cameras-on report is sent. The back-to-normal report follows.' : 'One when the cameras are on, one when they are back. To you only.');
  }
  add('Practice closed', over, over ? 'Finished. Nothing is left switched.' : 'COS closes it once everything is back.');
  return rows;
}
/** Where a holiday is, in plain words, and what happens next. */
export function phaseOf(h: Holiday, today: string): Phase {
  const c = h.counts;
  if (h.practice && h.status !== 'cancelled') {
    if (h.status === 'done') return {word: 'Practice done', tone: 'grey', next: 'The practice is finished. No customer was contacted.'};
    if (h.status === 'approved') return {word: 'Practice running', tone: 'blue', next: `Cameras go to 24-hour about ${timeWords(shiftLocal(h.start_local, -30))} and come back about ${timeWords(shiftLocal(h.end_local, -30))}. No customer is contacted.`};
    return {word: 'Practice', tone: 'gold', next: 'Ready. One test site, your phone, the lab unit. No customer is contacted. Press Start the practice.'};
  }
  if (h.legacy) return {word: 'Running', tone: 'green', next: 'Run by the Christmas and New Year jobs set up on Dec 10.'};
  if (h.status === 'cancelled') return {word: 'Cancelled', tone: 'grey', next: 'Nothing was sent.'};
  if (h.status === 'done') return {word: 'Done', tone: 'grey', next: c ? `${c.answered} of ${c.sites} sites answered; cameras back to normal.` : 'Finished.'};
  if (h.status === 'approved') {
    if (!h.sent_at) return {word: 'Approved', tone: 'blue', next: `Form ${byText(h) ? 'texts' : 'emails'} go out ${dayWords(h.send_on)}, reminder ${dayWords(h.reminder_on)}.`};
    if (today <= h.answer_by) return {word: byText(h) ? 'Texts sent' : 'Emails sent', tone: 'blue', next: `${c?.answered ?? 0} of ${c?.sites ?? 0} sites answered. ${h.reminded_at ? 'Reminder sent.' : `Reminder goes ${dayWords(h.reminder_on)}.`}`};
    if (today < h.start_local.slice(0, 10)) return {word: 'Answers in', tone: 'green', next: `${c?.answered ?? 0} of ${c?.sites ?? 0} sites answered. Watchful is set; cameras switch on their own.`};
    return {word: 'Under way', tone: 'green', next: 'Cameras switch at each site\u2019s own times and come back on their own. You get a report.'};
  }
  if (h.prepared_at) return {word: 'Needs your OK', tone: 'gold', next: `${c?.sites ?? 0} sites ready. Press Approve and send; nothing goes to customers before that.`};
  return {word: 'Planned', tone: 'grey', next: `COS builds the ${byText(h) ? 'site' : 'email'} list ${dayWords(addDays(h.send_on, -2))} and asks for your OK.`};
}

export const choiceWords = (s: HolidaySite) => !s.answer ? (s.status === 'sent' ? 'Waiting' : s.status === 'removed' ? 'Left out' : 'Not sent yet')
  : s.answer.choice === 'normal' ? 'No change' : s.own ? 'Own times' : 'Closed';

/** Same rule as the server (holiday-cal/rules.ts MIN_NOTICE_DAYS): customers need time to answer. */
export const MIN_NOTICE_DAYS = 4;
type FormLike = {label?: string; name: string; holiday_date: string; start_local: string; end_local: string; send_on: string};
/** What stops this holiday from being saved, in plain words, or null. Two holidays on the same days would both
 *  write Watchful and the cameras, so an overlap (Christmas included) is refused here and on the server. */
export function formProblem(f: FormLike, all: Pick<Holiday, 'label' | 'name' | 'status' | 'start_local' | 'end_local'>[], today: string): string | null {
  const s = f.start_local.slice(0, 16), e = f.end_local.slice(0, 16);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(e)) return 'Pick when monitoring starts and ends.';
  if (e <= s) return 'Monitoring has to end after it starts.';
  if (s.slice(0, 10) < addDays(today, MIN_NOTICE_DAYS)) return `Too soon: monitoring has to start at least ${MIN_NOTICE_DAYS} days from today, so customers have time to answer.`;
  const clash = all.find(h => h.status !== 'cancelled' && h.label !== f.label && s < h.end_local.slice(0, 16) && h.start_local.slice(0, 16) < e);
  if (clash) return `These days overlap ${clash.name} (${dayWords(clash.start_local.slice(0, 10))} to ${dayWords(clash.end_local.slice(0, 10))}). Pick other days.`;
  return null;
}
/** True when a holiday is added too late for the 3-week form email: it then goes as soon as James approves. */
export const lateAdd = (f: Pick<FormLike, 'holiday_date' | 'send_on'>, today: string) => f.send_on === today && addDays(f.holiday_date, -21) < today;

/** The verification tiles open a list of every camera in that group across all sites (James, 24 Dec 2026: "the full
 *  list of changed cameras"; built 29 Dec on the #1024 evidence). "hand" is units IT sets by hand or COS can't read. */
export type CoverGroup = 'attention' | 'verified' | 'pending' | 'restored' | 'hand';
export type CoverRow = {key: string; site: string; name: string; reason: string; at: string | null};
export const COVER_GROUPS: {key: CoverGroup; label: string}[] = [
  {key: 'attention', label: 'Needs attention'}, {key: 'verified', label: 'Verified matching'},
  {key: 'pending', label: 'Not started'}, {key: 'restored', label: 'Restored'}, {key: 'hand', label: 'By hand or unknown'}];
export function coverRows(sites: HolidaySite[]): Record<CoverGroup, CoverRow[]> {
  const out: Record<CoverGroup, CoverRow[]> = {attention: [], verified: [], pending: [], restored: [], hand: []};
  for (const s of sites) {
    const c = s.coverage; if (!c) continue;
    for (const t of c.targets) out[t.state]?.push({key: s.site + '|' + t.key, site: s.site, name: t.name, reason: t.reason,
      at: t.state === 'restored' ? t.restored_at : t.verified_at});
    c.manual.forEach(u => out.hand.push({key: s.site + '|m|' + u, site: s.site, name: u, reason: 'IT sets by hand. Not read back here.', at: null}));
    c.unknown.forEach((u, i) => out.hand.push({key: s.site + '|u|' + u.unit + i, site: s.site, name: u.unit, reason: u.reason, at: null}));
  }
  const byName = (a: CoverRow, b: CoverRow) => a.site.localeCompare(b.site) || a.name.localeCompare(b.name);
  (Object.keys(out) as CoverGroup[]).forEach(k => out[k].sort(byName));
  return out;
}
/** Why a site is not confirmed complete, in plain words (a bar that said "0 channels need attention" read as a false alarm). */
export function coverWhy(c: HolidayCoverage): {words: string; red: boolean} {
  const n = c.targets.filter(t => t.state === 'attention').length;
  if (n) return {words: `${n} ${n === 1 ? 'channel needs' : 'channels need'} attention`, red: true};
  const why: string[] = [];
  if (c.manual.length) why.push(`${c.manual.length} ${c.manual.length === 1 ? 'unit' : 'units'} IT sets by hand, not read back`);
  if (c.unknown.length) why.push(`${c.unknown.length} ${c.unknown.length === 1 ? 'unit' : 'units'} not on COS's camera list`);
  if (!c.targets.length && !c.manual.length && !c.unknown.length) why.push("no camera on COS's list for this site");
  if (!c.complete) why.push('a source did not answer');
  return {words: 'Not confirmed: ' + (why.join(' · ') || 'check the site'), red: false};
}
