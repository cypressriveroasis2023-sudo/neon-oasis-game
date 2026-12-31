// COS Health's one read (More > COS Health). Tech Check cos-health checks the caller's own sign-in: an active Owner or
// IT account reads it. Nothing is changed anywhere: no job, no schedule, no camera.
import {readParentAccessToken} from './cosPowerAlarms';
import {parseHealth, type HealthData} from './cosHealth';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-health';
export type HealthRead = {ok: true; data: HealthData} | {ok: false; error: string; status: number};

export async function readHealth(fetcher: typeof fetch = fetch): Promise<HealthRead> {
  try {
    const access = await readParentAccessToken();
    if (!access) return {ok: false, error: 'Sign in to COS to continue.', status: 401};
    const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify({action: 'read'}), cache: 'no-store', signal: AbortSignal.timeout(30000)});
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) return {ok: false, error: typeof j?.error === 'string' ? j.error.slice(0, 200) : r.status === 404 ? 'COS Health is not switched on yet.' : `COS Health did not answer (${r.status}).`, status: r.status};
    const data = parseHealth(j);
    return data ? {ok: true, data} : {ok: false, error: 'COS Health came back in a shape COS does not know.', status: 200};
  } catch { return {ok: false, error: 'No connection. Try again.', status: 0}; }
}
