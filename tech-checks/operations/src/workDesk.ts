// Work desk client (More > Jobs and POs). James Martin, 23 Dec 2026, "Okay let's do all upgrades" (2: IT jobs on the
// phone, 3: PO requests). Tech Check's cos-work-desk on the person's own COS sign-in: the Owner assigns jobs, answers
// help requests and approves POs here; techs use the My work page. Nothing is kept in the browser.
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-work-desk';
export type Answer<T> = {ok: true; data: T} | {ok: false; error: string; status: number};
export type DeskReport = {id: string; day: string; result: 'done' | 'not_done'; did: string; left_text: string; need_manager: boolean; need_text: string; help_answered_at: string | null; help_answer: string | null};
export type DeskJob = {id: string; tech_id: string; tech: string; title: string; problem: string; do_today: string; unit: string; status: 'open' | 'done' | 'cancelled'; created_at: string; closed_at: string | null;
  last: DeskReport | null; today: DeskReport | null; missed: boolean; carried: boolean; helpOpen: DeskReport | null};
export type DeskPo = {id: string; who: string; vendor: string; what: string; amount_limit: number; unit: string; status: 'asked' | 'approved' | 'declined' | 'cancelled'; po_number: number | null; decided_at: string | null; decision_note: string | null; created_at: string; line: string};
export type DeskJobs = {today: string; role: string; jobs: DeskJob[]; techs: {id: string; name: string}[]};

async function call<T>(body: Record<string, unknown>, fetcher: typeof fetch = fetch, token?: string | null): Promise<Answer<T>> {
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false, error: 'Sign in to COS to continue.', status: 401};
    const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.ok === false) return {ok: false, error: typeof j?.error === 'string' ? j.error.slice(0, 300) : `The work desk did not answer (${r.status}).`, status: r.status};
    return {ok: true, data: j as T};
  } catch { return {ok: false, error: 'No connection. Try again.', status: 0}; }
}
export const readDeskJobs = (f?: typeof fetch, t?: string | null) => call<DeskJobs>({action: 'jobs'}, f, t);
export const readDeskPos = (f?: typeof fetch, t?: string | null) => call<{role: string; pos: DeskPo[]}>({action: 'pos'}, f, t);
export const saveDeskJob = (job: {id?: string; tech_id: string; title: string; problem: string; do_today: string; unit: string}) => call<{id: string}>({action: 'job_save', ...job});
export const cancelDeskJob = (id: string) => call<{}>({action: 'job_cancel', id});
export const answerDeskHelp = (report_id: string, answer: string) => call<{}>({action: 'help_answer', report_id, answer});
export const decideDeskPo = (id: string, approve: boolean, note = '') => call<{status: string; po_number: number | null}>({action: 'po_decide', id, approve, note});

/** Both lists at once, for the Needs you screen. null = the desk could not be read; undefined = it is not there yet. */
export async function readDesk(f?: typeof fetch, t?: string | null): Promise<{jobs: DeskJob[]; pos: DeskPo[]} | null | undefined> {
  const [jobs, pos] = await Promise.all([readDeskJobs(f, t), readDeskPos(f, t)]);
  if (jobs.ok && pos.ok) return {jobs: jobs.data.jobs, pos: pos.data.pos};
  // Before the function is deployed the address answers 404: the desk is simply not there, which is not a failed read.
  return [jobs, pos].some(a => !a.ok && a.status === 404) ? undefined : null;
}

export const money = (n: number) => '$' + n.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
export const dayWords = (day: string) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', {timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric'});
/** Jobs by tech, the tech with something waiting on the Owner first; inside a tech, help first, then missed, then the rest. */
export function jobsByTech(jobs: DeskJob[]): {tech: string; open: DeskJob[]; closed: DeskJob[]; help: number; missed: number}[] {
  const rank = (j: DeskJob) => j.helpOpen ? 0 : j.missed ? 1 : j.today ? 3 : 2;
  const groups = new Map<string, DeskJob[]>();
  for (const j of jobs) groups.set(j.tech, [...(groups.get(j.tech) ?? []), j]);
  return [...groups.entries()].map(([tech, list]) => {
    const open = list.filter(j => j.status === 'open').sort((a, b) => rank(a) - rank(b) || a.created_at.localeCompare(b.created_at));
    return {tech, open, closed: list.filter(j => j.status !== 'open').sort((a, b) => (b.closed_at ?? '').localeCompare(a.closed_at ?? '')), help: open.filter(j => j.helpOpen).length, missed: open.filter(j => j.missed).length};
  }).sort((a, b) => b.help - a.help || b.missed - a.missed || a.tech.localeCompare(b.tech));
}
export function jobProblem(f: {tech_id: string; title: string; do_today: string; problem: string}): string | null {
  if (!f.tech_id) return 'Pick the tech.';
  if (f.title.trim().length < 3) return 'Give the job a short title.';
  if (f.do_today.trim().length < 3) return 'Say what to do today.';
  if (f.do_today.length > 1000 || f.problem.length > 1000) return 'Each box takes up to 1000 characters.';
  return null;
}

// ---- The daily schedule (James Martin, 1 Jan 2027): the Owner sets each IT or shop tech's lines; the tech crosses them off on My day.
export type DayLine = {id: string; title: string; detail: string; at: string; once: boolean; late: boolean; done: boolean; doneAt: string};
export type DayMine = {day: string; kind: 'it' | 'shop'; lines: DayLine[]};
export type DayTask = {id: string; title: string; detail: string; at: string; at_time: string; days: number[] | null; on_day: string | null};
export type DayPerson = {id: string; name: string; test: boolean; kind: 'it' | 'shop'; lines: DayLine[]; tasks: DayTask[]};
export type DayForm = {tech_id: string; title: string; detail: string; at_time: string; days: number[]; on_day: string};
const notThere = (status: number) => [400, 401, 403, 404].includes(status);
/** My own lines today. null = could not be read; undefined = not there for this sign-in, or an older server. */
export async function readMyDay(f?: typeof fetch, t?: string | null): Promise<DayMine | null | undefined> {
  const a = await call<DayMine>({action: 'day'}, f, t);
  return a.ok ? (Array.isArray(a.data.lines) ? a.data : null) : notThere(a.status) ? undefined : null;
}
export const tickMyDay = (id: string, done: boolean) => call<{}>({action: 'day_tick', id, done});
export async function readDayAll(f?: typeof fetch, t?: string | null): Promise<DayPerson[] | null | undefined> {
  const a = await call<{people: DayPerson[]}>({action: 'day_all'}, f, t);
  return a.ok ? (Array.isArray(a.data.people) ? a.data.people : null) : notThere(a.status) ? undefined : null;
}
export const saveDayTask = (x: DayForm) => call<{id: string}>({action: 'day_save', tech_id: x.tech_id, title: x.title, detail: x.detail, at_time: x.at_time, ...(x.on_day ? {on_day: x.on_day} : {days: x.days})});
export const removeDayTask = (id: string) => call<{}>({action: 'day_remove', id});
const DAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function repeatWords(t: {days: number[] | null; on_day: string | null}): string {
  if (t.on_day) return 'One time, ' + dayWords(t.on_day);
  const d = [...(t.days ?? [])].sort(), k = d.join('');
  return k === '12345' ? 'Every workday' : k === '1234567' ? 'Every day' : 'Every ' + d.map(x => DAY[x]).join(', ');
}
/** Which tab Jobs and POs opens on next (Home's schedule line asks for the schedule). */
let wanted: 'day' | null = null;
export const wantDeskTab = (t: 'day') => { wanted = t; };
export const takeDeskTab = () => { const t = wanted; wanted = null; return t; };
