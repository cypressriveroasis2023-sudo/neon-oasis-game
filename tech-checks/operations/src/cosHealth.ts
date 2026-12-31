// COS Health (More > COS Health). James Martin, 31 Dec 2026 ("Yes" to the COS cleanup): one screen that says whether
// each automatic job on the COS server ran when it was due, so nobody has to go and check. Everything here is pure:
// it reads the answer of Tech Check cos-health, works out when each job was last due from its own schedule, and sorts
// the jobs into what needs a look, what ran on time, what is waiting for its day and what is switched off.
// The server times are UTC (pg_cron runs on UTC); the screen shows Central time.

export type HealthJob = {id: number; name: string; schedule: string; active: boolean; target: string; lastStart: number | null;
  lastStatus: string; lastMessage: string; runs24: number; failed24: number; runsWindow: number};
export type ReplyGroup = {code: string; say: string; count: number; last: number | null};
export type HealthData = {at: number; windowHours: number; jobs: HealthJob[];
  replies: {since: number | null; total: number; ok: number; bad: number; groups: ReplyGroup[]}};

const text = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';
const count = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
const time = (v: unknown) => { if (typeof v !== 'string') return null; const t = Date.parse(v); return Number.isFinite(t) ? t : null; };

/** The cos-health answer, or null when it is not the shape this screen knows. */
export function parseHealth(raw: unknown): HealthData | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>, at = time(r.generatedAt);
  if (at === null || !Array.isArray(r.jobs)) return null;
  const jobs: HealthJob[] = [];
  for (const item of r.jobs) {
    if (!item || typeof item !== 'object') return null;
    const j = item as Record<string, unknown>, name = text(j.name, 120), schedule = text(j.schedule, 120);
    if (typeof j.id !== 'number' || !name || !schedule || typeof j.active !== 'boolean') return null;
    jobs.push({id: j.id, name, schedule, active: j.active, target: text(j.target, 80), lastStart: time(j.lastStart),
      lastStatus: text(j.lastStatus, 20), lastMessage: text(j.lastMessage, 160), runs24: count(j.runs24), failed24: count(j.failed24), runsWindow: count(j.runsWindow)});
  }
  const p = r.replies && typeof r.replies === 'object' ? r.replies as Record<string, unknown> : {};
  const groups: ReplyGroup[] = (Array.isArray(p.groups) ? p.groups : []).slice(0, 12).map(g => {
    const x = g && typeof g === 'object' ? g as Record<string, unknown> : {};
    return {code: text(x.code, 8), say: text(x.say, 120), count: count(x.count), last: time(x.last)};
  }).filter(g => g.count > 0);
  const hours = count(r.windowHours);
  return {at, windowHours: hours >= 1 && hours <= 168 ? hours : 48, jobs,
    replies: {since: time(p.since), total: count(p.total), ok: count(p.ok), bad: count(p.bad), groups}};
}

// ---- reading a schedule ------------------------------------------------------------------------------------------
export type Cron = {kind: 'seconds'; every: number}
  | {kind: 'cron'; minute: number[]; hour: number[]; dom: number[] | null; month: number[] | null; dow: number[] | null};

function field(src: string, low: number, high: number): number[] | null {
  const out = new Set<number>();
  for (const part of src.split(',')) {
    const m = /^(\*|\d{1,2}(?:-\d{1,2})?)(?:\/(\d{1,2}))?$/.exec(part);
    if (!m) return null;
    const step = m[2] ? Number(m[2]) : 1;
    let from = low, to = high;
    if (m[1] !== '*') { const [a, b] = m[1].split('-').map(Number); from = a; to = b === undefined ? (m[2] ? high : a) : b; }
    if (!step || from < low || to > high || from > to) return null;
    for (let v = from; v <= to; v += step) out.add(v);
  }
  return out.size ? [...out].sort((a, b) => a - b) : null;
}

/** pg_cron's two shapes: "N seconds", or the five usual fields. null means COS could not read it. */
export function readSchedule(schedule: string): Cron | null {
  const s = schedule.trim(), sec = /^(\d{1,2}) seconds?$/.exec(s);
  if (sec) return Number(sec[1]) >= 1 && Number(sec[1]) <= 59 ? {kind: 'seconds', every: Number(sec[1])} : null;
  const f = s.split(/\s+/);
  if (f.length !== 5) return null;
  const minute = field(f[0], 0, 59), hour = field(f[1], 0, 23), dom = field(f[2], 1, 31), month = field(f[3], 1, 12);
  const days = field(f[4], 0, 7);
  if (!minute || !hour || !dom || !month || !days) return null;
  const dow = [...new Set(days.map(d => d % 7))].sort((a, b) => a - b);
  return {kind: 'cron', minute, hour, dom: f[2] === '*' ? null : dom, month: f[3] === '*' ? null : month, dow: f[4] === '*' ? null : dow};
}

const DAY = 86_400_000;
function dayRuns(c: Extract<Cron, {kind: 'cron'}>, dayStart: number): boolean {
  const d = new Date(dayStart);
  if (c.month && !c.month.includes(d.getUTCMonth() + 1)) return false;
  const onDom = !c.dom || c.dom.includes(d.getUTCDate()), onDow = !c.dow || c.dow.includes(d.getUTCDay());
  return c.dom && c.dow ? onDom || onDow : onDom && onDow;   // the cron rule: with both set, either one runs it
}
/** The last time the schedule said "run" at or before `now`, looking back `days` days. */
export function lastDue(c: Cron, now: number, days = 8): number | null {
  if (c.kind === 'seconds') return now;
  const today = Math.floor(now / DAY) * DAY;
  for (let back = 0; back <= days; back++) {
    const day = today - back * DAY;
    if (!dayRuns(c, day)) continue;
    for (let h = c.hour.length - 1; h >= 0; h--) for (let m = c.minute.length - 1; m >= 0; m--) {
      const t = day + c.hour[h] * 3_600_000 + c.minute[m] * 60_000;
      if (t <= now) return t;
    }
  }
  return null;
}
/** The next time the schedule says "run" after `now`, looking ahead a little over a year. */
export function nextDue(c: Cron, now: number): number | null {
  if (c.kind === 'seconds') return now + c.every * 1000;
  const today = Math.floor(now / DAY) * DAY;
  for (let ahead = 0; ahead <= 400; ahead++) {
    const day = today + ahead * DAY;
    if (!dayRuns(c, day)) continue;
    for (const h of c.hour) for (const m of c.minute) {
      const t = day + h * 3_600_000 + m * 60_000;
      if (t > now) return t;
    }
  }
  return null;
}

// ---- words -------------------------------------------------------------------------------------------------------
const CT = 'America/Chicago';
const n = (v: number) => v.toLocaleString('en-US');
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', {timeZone: CT, hour: 'numeric', minute: '2-digit'});
const dayOf = (ms: number) => new Date(ms).toLocaleDateString('en-US', {timeZone: CT, weekday: 'short', month: 'short', day: 'numeric'});
/** "today 5:31 PM", or "Sat, Jan 2, 7:05 AM" on another day (Central time). */
export function when(ms: number, now: number): string {
  if (dayOf(ms) === dayOf(now) && Math.abs(ms - now) < DAY) return 'today ' + clock(ms);
  const year = (t: number) => new Date(t).toLocaleDateString('en-US', {timeZone: CT, year: 'numeric'});
  return dayOf(ms) + (year(ms) === year(now) ? '' : ' ' + year(ms)) + ', ' + clock(ms);
}
export function ago(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 90) return 'just now';
  if (s < 5400) return Math.round(s / 60) + ' minutes ago';
  if (s < 129_600) return Math.round(s / 3600) + ' hours ago';
  return when(ms, now);
}

const WORDS: Record<string, string> = {cos: 'COS', mhelp: 'mHelp', sd: 'SD', nvr: 'NVR', vrm: 'VRM', inhand: 'InHand', star4live: 'Star4Live',
  techcheck: 'Tech Check', av: 'AV', it: 'IT', watchful: 'Watchful', avigilon: 'Avigilon', helios: 'Helios', newyear: 'New Year', christmas: 'Christmas',
  '5m': '(5 min)', '60s': '(60 sec)', '7d': '(7 days)', '30d': '(30 days)', v1: ''};
/** A job's own name in plain words: "cos-camera-pulse-60s" reads "Camera pulse (60 sec)". */
export function jobTitle(name: string): string {
  const words = name.replace(/^cos-/, '').split('-').map((w, i) => w in WORDS ? WORDS[w] : i === 0 ? w[0]?.toUpperCase() + w.slice(1) : w).filter(Boolean);
  return words.join(' ') || name;
}
/** How often a job is meant to run, in a few words. */
export function cadence(c: Cron | null, now = Date.now()): string {
  if (!c) return 'Schedule not read';
  if (c.kind === 'seconds') return 'Every ' + c.every + ' seconds';
  if (c.month || c.dom) return 'Set dates only';
  const perDay = c.minute.length * c.hour.length;
  let often = perDay === 1440 ? 'every minute' : perDay + ' times a day';
  if (perDay === 1) { const t = nextDue({...c, dow: null}, now); often = 'once a day' + (t ? ', ' + clock(t) : ''); }
  else if (c.hour.length < 24) often += ', set hours';
  if (c.dow) return (c.dow.join() === '1,2,3,4,5' ? 'Weekdays, ' : 'Set days, ') + often;
  return often[0].toUpperCase() + often.slice(1);
}

// ---- the judgment ------------------------------------------------------------------------------------------------
export type JobState = 'failed' | 'late' | 'ok' | 'waiting' | 'off';
export type JobRow = {id: number; raw: string; title: string; state: JobState; cadence: string; line: string; sub: string};
/** A job has this long after its minute before the screen calls it late. */
export const GRACE_MS = 180_000;

export function judge(job: HealthJob, now: number, windowHours: number): JobRow {
  const c = readSchedule(job.schedule);
  const row = (state: JobState, line: string, sub = ''): JobRow =>
    ({id: job.id, raw: job.name, title: jobTitle(job.name), state, cadence: cadence(c, now), line, sub});
  const runs = job.runs24 ? n(job.runs24) + (job.runs24 === 1 ? ' run' : ' runs') + ' in 24 hours' + (job.failed24 ? ', ' + n(job.failed24) + ' did not start' : '') : '';
  if (!job.active) return row('off', 'Switched off.', job.lastStart ? 'Last ran ' + ago(job.lastStart, now) + '.' : '');
  if (!c) return row('waiting', 'COS could not read this schedule (' + job.schedule + ').', job.lastStart ? 'Last ran ' + ago(job.lastStart, now) + '.' : '');
  let due: number | null;
  if (c.kind === 'seconds') {
    const limit = Math.max(c.every * 3000, GRACE_MS);
    if (job.lastStart === null || now - job.lastStart > limit) return row('late', job.lastStart ? 'Has not run since ' + when(job.lastStart, now) + '.' : 'Has not run in the last 2 days.', runs);
    due = job.lastStart;
  } else {
    due = lastDue(c, now);
    if (due === null || now - due > (windowHours - 1) * 3_600_000) {
      const next = nextDue(c, now);
      return row('waiting', next ? 'Next run ' + when(next, now) + '.' : 'No run date found in the next year.', job.lastStart ? 'Last ran ' + ago(job.lastStart, now) + '.' : 'Not due in the last ' + Math.round(windowHours / 24) + ' days.');
    }
    if (job.lastStart === null || job.lastStart < due - 90_000) {
      if (now - due <= GRACE_MS) return row('ok', 'Due now.', runs);
      return row('late', 'Was due ' + when(due, now) + (job.lastStart ? ' and has not run.' : ' and has no run on record.'),
        job.lastStart ? 'Last ran ' + ago(job.lastStart, now) + '. A changed schedule clears at its next run.' : 'A job added after that time shows here until its first run.');
    }
  }
  if (job.lastStatus === 'failed') return row('failed', 'The last run did not start' + (job.lastMessage ? ': ' + job.lastMessage : '.'), runs);
  return row('ok', 'Ran ' + ago(job.lastStart ?? due, now) + '.', runs);
}

/** An error answer in plain words: the message inside the JSON, or a web page's title, not the raw text. */
export function plainAnswer(say: string): string {
  const inside = /"(?:error|message|msg)"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(say);
  if (inside && inside[1].trim()) return inside[1].replace(/\\(.)/g, '$1').trim();
  const title = /<title>([^<]*)<\/title>/i.exec(say);
  if (title && title[1].trim()) return title[1].trim();
  return say.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

export type HealthGroup = {key: 'look' | 'ok' | 'waiting' | 'off'; title: string; say: string; tone: 'bad' | 'good' | 'info'; rows: JobRow[]};
export type HealthAnswer = {key: string; title: string; sub: string};
export type HealthReport = {madeAt: number; headline: string; summary: string; facts: {label: string; value: string; bad?: boolean}[];
  groups: HealthGroup[]; answers: HealthAnswer[]; answersSay: string; notes: string[]};

export function healthReport(data: HealthData): HealthReport {
  const now = data.at, rows = data.jobs.map(j => judge(j, now, data.windowHours));
  const pick = (...states: JobState[]) => rows.filter(r => states.includes(r.state)).sort((a, b) => a.title.localeCompare(b.title));
  const look = pick('failed', 'late'), ok = pick('ok'), waiting = pick('waiting'), off = pick('off');
  const on = data.jobs.filter(j => j.active).length, runs = data.jobs.reduce((s, j) => s + j.runs24, 0), bad = data.replies.bad;
  const groups: HealthGroup[] = [
    {key: 'look', title: 'Needs a look', tone: 'bad', rows: look, say: 'These were due and did not run, or their last run did not start.'},
    {key: 'ok', title: 'Running on time', tone: 'good', rows: ok, say: 'Each of these ran when its schedule said to.'},
    {key: 'waiting', title: 'Waiting for their day', tone: 'info', rows: waiting, say: 'Holiday and set-day jobs that were not due in the last ' + Math.round(data.windowHours / 24) + ' days.'},
    {key: 'off', title: 'Switched off', tone: 'info', rows: off, say: 'Kept on the server but not running.'},
  ];
  const since = data.replies.since ? 'since ' + when(data.replies.since, now) : 'in the last 6 hours';
  return {
    madeAt: now,
    headline: look.length ? n(look.length) + (look.length === 1 ? ' automatic job needs a look' : ' automatic jobs need a look')
      : ok.length ? 'All ' + n(ok.length) + ' jobs that were due ran on time' : 'No job was due in the last ' + Math.round(data.windowHours / 24) + ' days',
    summary: n(on) + ' jobs are switched on. Together they ran ' + n(runs) + ' times in the last 24 hours.',
    facts: [
      {label: 'Jobs switched on', value: n(on)},
      {label: 'Need a look', value: n(look.length), bad: look.length > 0},
      {label: 'Runs in 24 hours', value: n(runs)},
      {label: 'Error answers, about 6 hours', value: n(bad), bad: bad > 0},
    ],
    groups: groups.filter(g => g.rows.length > 0),
    answers: data.replies.groups.map((g, i) => ({key: g.code + ':' + i, title: plainAnswer(g.say) || 'No message came back',
      sub: n(g.count) + (g.count === 1 ? ' time' : ' times') + (g.code === 'none' ? ', no answer in time' : ', code ' + g.code) + (g.last ? ', last ' + when(g.last, now) : '')})),
    answersSay: data.replies.total ? n(data.replies.ok) + ' of ' + n(data.replies.total) + ' calls answered OK ' + since + '. ' + (bad ? n(bad) + ' came back with an error:' : 'None came back with an error.')
      : 'COS made no outside calls it kept a record of.',
    notes: [
      'A job is "on time" when the server started it at the minute its schedule said. Jobs get 3 minutes before they count as late.',
      'A started job can still get an error from Star4Live, Watchful, mHelp or a camera. Those answers are listed above, kept for about 6 hours.',
      'COS cannot yet tie an error answer to the job that got it. That needs a small change to how jobs are started, held until the New Year\u2019s holiday run is finished.',
      'This screen only reads. It changes no job and no schedule.',
    ],
  };
}
