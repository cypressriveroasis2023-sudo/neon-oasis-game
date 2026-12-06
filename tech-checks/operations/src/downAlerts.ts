// Down alerts (James, 6 Dec 2026): what the down-unit email watch knows right now, for the COS Board's Down alerts tab.
// Tech Check's cos-down-alerts answers Owner and IT only, checked against their own sign-in. Read only.
// Best-effort: when it cannot be read, the tab stays hidden and the board is unchanged.
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-down-alerts';
export type DownAlertsResult = {ok: true; data: Record<string, unknown>} | {ok: false; status: number};

export async function readDownAlerts(fetcher: typeof fetch = fetch, token?: string | null): Promise<DownAlertsResult> {
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false, status: 401};
    const response = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify({action: 'read'}), cache: 'no-store'});
    if (response.status !== 200) return {ok: false, status: response.status};
    const data = await response.json();
    if (!data || typeof data !== 'object' || (data as any).contract !== 'COS_DOWN_ALERTS_V1') return {ok: false, status: 502};
    return {ok: true, data: data as Record<string, unknown>};
  } catch { return {ok: false, status: 0}; }
}
