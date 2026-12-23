// The Idle SIMs screen's one read and its one small save (More > Idle SIMs). Tech Check cos-sim-idle checks the
// caller's own sign-in: Owner and IT read, only the Owner keeps a SIM. Nothing is sent to InHand, a carrier or a vendor.
import {readParentAccessToken} from './cosPowerAlarms';
import {parseIdle, type IdleData} from './simIdle';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-sim-idle';
export type IdleAnswer<T> = {ok: true; data: T} | {ok: false; error: string; status: number};

async function call(body: Record<string, unknown>, fetcher: typeof fetch = fetch): Promise<IdleAnswer<unknown>> {
  try {
    const access = await readParentAccessToken();
    if (!access) return {ok: false, error: 'Sign in to COS to continue.', status: 401};
    const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(30000)});
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) return {ok: false, error: typeof j?.error === 'string' ? j.error.slice(0, 200) : r.status === 404 ? 'Idle SIMs is not switched on yet.' : `The idle SIM list did not answer (${r.status}).`, status: r.status};
    return {ok: true, data: j};
  } catch { return {ok: false, error: 'No connection. Try again.', status: 0}; }
}

export async function readIdle(fetcher?: typeof fetch): Promise<IdleAnswer<IdleData>> {
  const r = await call({action: 'read'}, fetcher);
  if (!r.ok) return r;
  const data = parseIdle(r.data);
  return data ? {ok: true, data} : {ok: false, error: 'The idle SIM list came back in a shape COS does not know.', status: 200};
}
export async function keepSim(serial: string, keep: boolean, unit = '', fetcher?: typeof fetch): Promise<IdleAnswer<{kept: boolean; until?: string}>> {
  const r = await call({action: 'keep', serial, keep, unit}, fetcher);
  if (!r.ok) return r;
  const j = r.data as {kept?: unknown; until?: unknown};
  return {ok: true, data: {kept: j.kept === true, until: typeof j.until === 'string' ? j.until : undefined}};
}
