// Camera walk tests client (Home). James Martin, 1 Jan 2027: the result of each test, with its pictures, comes to him.
// Tech Check's cos-walk-test on the Owner's own sign-in. Reads, and marks a test as looked at; nothing else.
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-walk-test';
export type WalkCam = {key: string; n: number; name: string; state: string; tone: 'good' | 'bad' | 'warn' | 'open'; said: string; alarm: string; alarmState: string; note: string; photo: string};
export type WalkTest = {id: string; unit: string; customer: string; tech: string; status: 'open' | 'sent' | 'looked'; day: string; started: string; finished: string; site: string; note: string; folder: string; cams: WalkCam[];
  tally: {total: number; good: number; bad: number; skipped: number; left: number; alarms: number; noAlarm: number}};
type Answer<T> = {ok: true; data: T} | {ok: false; error: string; status: number};
async function call<T>(body: Record<string, unknown>, fetcher: typeof fetch = fetch, token?: string | null): Promise<Answer<T>> {
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false, error: 'Sign in to COS to continue.', status: 401};
    const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.ok === false) return {ok: false, error: typeof j?.error === 'string' ? j.error.slice(0, 300) : `Camera tests did not answer (${r.status}).`, status: r.status};
    return {ok: true, data: j as T};
  } catch { return {ok: false, error: 'No connection. Try again.', status: 0}; }
}
/** Sent tests, newest first. null = could not be read; undefined = not there for this sign-in or server. */
export async function readWalkTests(f?: typeof fetch, t?: string | null): Promise<WalkTest[] | null | undefined> {
  const a = await call<{tests: WalkTest[]}>({action: 'list'}, f, t);
  return a.ok ? (Array.isArray(a.data.tests) ? a.data.tests : null) : [400, 401, 403, 404].includes(a.status) ? undefined : null;
}
export const walkTest = (id: string) => call<{test: WalkTest}>({action: 'get', id});
export const lookedWalkTest = (id: string) => call<{test: WalkTest}>({action: 'looked', id});
export const walkPhoto = async (id: string, photo: string): Promise<string | null> => { const a = await call<{jpeg: string}>({action: 'photo', id, photo}); return a.ok && typeof a.data.jpeg === 'string' ? 'data:image/jpeg;base64,' + a.data.jpeg : null; };
/** One line that only says what was saved. */
export function walkLine(t: WalkTest): string {
  const y = t.tally, out = [`${y.good} of ${y.total} cameras good`];
  if (y.bad) out.push(`${y.bad} did not show the tech`);
  if (y.skipped) out.push(`${y.skipped} not tested`);
  if (y.noAlarm) out.push(`no alarm from ${y.noAlarm}`);
  else if (y.alarms) out.push(`${y.alarms} ${y.alarms === 1 ? 'alarm' : 'alarms'} came in`);
  return out.join(', ') + '.';
}
export const walkOk = (t: WalkTest) => t.tally.good === t.tally.total && !t.tally.noAlarm;
