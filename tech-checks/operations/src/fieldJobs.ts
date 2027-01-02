// Field jobs client (Home > Ready for your review). James Martin, 1 Jan 2027: a tech's job in COS instead of mHelp,
// every piece of equipment documented, and only he approves. Tech Check's cos-field-jobs on the Owner's own sign-in.
// This screen reads, approves and sends back; it writes nothing to mHelp and keeps nothing in the browser.
import {readParentAccessToken} from './cosPowerAlarms';
import type {ItShop} from './itDay';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-field-jobs';
export type Answer<T> = {ok: true; data: T} | {ok: false; error: string; status: number};
export type FieldStep = {key: string; n: number; title: string; short: string; kind: 'photo' | 'item' | 'parts' | 'tick'; state: 'todo' | 'open' | 'done' | 'skipped'; time: string; reasonText: string; note: string; said: string; flag: string; photos: {id: string; at: string}[]};
export type FieldJob = {id: string; day: string; ticket: string; kindWord: string; site: string; customer: string; address: string; start: string; position: number; of: number; gear: string[];
  status: 'assigned' | 'on_site' | 'review' | 'approved' | 'sent_back'; statusWord: string; tech: string; arrived: string; finished: string; techNote: string; backNote: string; decided: string; folder: string;
  steps: FieldStep[]; tally: {total: number; done: number; skipped: number; left: number; flags: number; photos: number}; verdict: string; flags: string[];
  equipment: {took: string[]; left: string[]; missing: string[]; unknown: string[]};
  /** What the tech asked for on this job (help from the manager, equipment from the shop). Absent from an older server. */
  asks?: FieldAsk[]};
export type FieldAsk = {id: string; kind: 'help' | 'equipment'; kindWord: string; text: string; time: string; answer: string; answered: string};

async function call<T>(body: Record<string, unknown>, fetcher: typeof fetch = fetch, token?: string | null): Promise<Answer<T>> {
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false, error: 'Sign in to COS to continue.', status: 401};
    const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.ok === false) return {ok: false, error: typeof j?.error === 'string' ? j.error.slice(0, 300) : `Jobs did not answer (${r.status}).`, status: r.status};
    return {ok: true, data: j as T};
  } catch { return {ok: false, error: 'No connection. Try again.', status: 0}; }
}
/** The Owner's list. null = it could not be read; undefined = it is not there for this sign-in (not deployed, or not the Owner). */
export async function readFieldJobs(f?: typeof fetch, t?: string | null): Promise<FieldJob[] | null | undefined> {
  const a = await call<{jobs: FieldJob[]}>({action: 'list'}, f, t);
  return a.ok ? (Array.isArray(a.data.jobs) ? a.data.jobs : null) : [401, 403, 404].includes(a.status) ? undefined : null;
}
/** What Tech Check has waiting for IT (My day for IT). null = it could not be read; undefined = it is not there for this
 * sign-in or on this server yet (an older function answers 400 or 403), which is not a failed read. */
export async function readItShop(f?: typeof fetch, t?: string | null): Promise<ItShop | null | undefined> {
  const a = await call<{it: ItShop}>({action: 'it_day'}, f, t);
  if (a.ok) return a.data.it && Array.isArray(a.data.it.takeIn) ? a.data.it : null;
  return [400, 401, 403, 404].includes(a.status) ? undefined : null;
}
export const fieldJobDetail = (id: string) => call<{job: FieldJob; copy: string}>({action: 'detail', id});
export const approveFieldJob = (id: string) => call<{job: FieldJob; copy: string}>({action: 'approve', id});
export const answerFieldAsk = (id: string, ask: string, answer: string) => call<{job: FieldJob}>({action: 'ask_answer', id, ask, answer});
export const sendBackFieldJob = (id: string, note: string) => call<{job: FieldJob}>({action: 'send_back', id, note});
export const fieldJobPhoto = async (id: string, photo: string): Promise<string | null> => { const a = await call<{jpeg: string}>({action: 'photo', id, photo}); return a.ok && typeof a.data.jpeg === 'string' ? 'data:image/jpeg;base64,' + a.data.jpeg : null; };
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || 'the tech';
