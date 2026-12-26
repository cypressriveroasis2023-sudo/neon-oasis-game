// Work desk client (More > Jobs and POs). James Martin, 23 Dec 2026, "Okay let's do all upgrades" (2: IT jobs on the
// phone, 3: PO requests). Tech Check's cos-work-desk on the person's own COS sign-in: the Owner assigns jobs, answers
// help requests and approves POs here; techs use the My work page. Nothing is kept in the browser.
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-work-desk';
export type Answer<T> = {ok: true; data: T} | {ok: false; error: string; status: number};
export type DeskReport = {id: string; day: string; result: 'done' | 'not_done'; found_text?: string; did: string; left_text: string; need_manager: boolean; need_text: string; help_answered_at: string | null; help_answer: string | null};
export type DeskJob = {id: string; tech_id: string; tech: string; title: string; problem: string; do_today: string; unit: string; status: 'open' | 'done' | 'cancelled'; created_at: string; closed_at: string | null; auto?: boolean; auto_note?: string | null; back_at?: string | null; sent_back_at?: string | null; sent_back_note?: string | null; sent_back_by_cos?: boolean; auto_closed?: boolean; review_note?: string | null; needs_owner_at?: string | null; needs_owner_why?: string | null; ready?: boolean;
  last: DeskReport | null; today: DeskReport | null; missed: boolean; carried: boolean; helpOpen: DeskReport | null};
export type DeskPo = {id: string; who: string; vendor: string; what: string; amount_limit: number; unit: string; status: 'asked' | 'approved' | 'declined' | 'cancelled'; po_number: number | null; decided_at: string | null; decision_note: string | null; created_at: string; line: string};
export type DeskJobs = {today: string; role: string; jobs: DeskJob[]; techs: {id: string; name: string}[]; inMhelp?: {unit: string; customer: string | null; ticket: string; since: string | null}[]};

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
export const closeDeskJob = (id: string) => call<{}>({action: 'job_close', id});
export const sendBackDeskJob = (id: string, note: string) => call<{}>({action: 'job_send_back', id, note});
export const reopenDeskJob = (id: string, note: string) => call<{}>({action: 'job_reopen', id, note});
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
  const rank = (j: DeskJob) => j.helpOpen || j.needs_owner_at ? 0 : j.missed ? 1 : j.today ? 3 : 2;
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
