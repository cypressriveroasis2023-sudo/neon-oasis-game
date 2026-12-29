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

/** A 110 V customer's approval to service a unit, recorded against one mHelp work order (28 Dec 2026). Owner and IT. */
export type ApprovalInput = {workOrder: string; unit: string; contact: string; on: string; how: 'email' | 'call' | 'text' | 'in_person'; note: string; /** When the unit last answered before this outage (ms), 0 if never. */ since: number};
export type ApprovalResult = {ok: true} | {ok: false; error: string};
async function send(body: Record<string, unknown>, fetcher: typeof fetch, token?: string | null): Promise<ApprovalResult> {
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false, error: 'Sign in to COS to continue.'};
    const response = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
    const data = await response.json().catch(() => null) as any;
    if (response.status === 200) return {ok: true};
    return {ok: false, error: data && typeof data.error === 'string' ? data.error.slice(0, 200) : 'It could not be saved. Try again.'};
  } catch { return {ok: false, error: 'No connection. Try again.'}; }
}
export const saveApproval = (input: ApprovalInput, fetcher: typeof fetch = fetch, token?: string | null) => send({action: 'approve', ...input}, fetcher, token);
export const withdrawApproval = (id: number, reason: string, fetcher: typeof fetch = fetch, token?: string | null) => send({action: 'unapprove', id, reason}, fetcher, token);
