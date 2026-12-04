// The COS Board Fix list's server calls (cos-fix-list, Tech Check). Owner and approved IT only.
// read: mHelp name holds and the last week of Continues. refresh: ask every source for a reading now.
// release: take one mHelp name hold off for its exact current name. log: record what a Continue found.
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-fix-list';

export type FixHold = {productId: string; unitNumber: string; category: string; placement: 'FIELD' | 'SHOP' | string; customer: string};
export type FixRecent = {at: string; by: string; kind: string; key: string; unit: string | null; result: string; detail: Record<string, unknown>};
export type FixRead = {holds: FixHold[] | null; holdsError?: string; recent: FixRecent[]};
export type FixRefresh = {reason: 'started' | 'asked_recently'; askedAt: string | null; waitSeconds: number};

async function call(body: unknown, fetcher: typeof fetch = fetch, token?: string | null): Promise<any> {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) throw new Error('Sign in to COS to continue.');
  let response: Response;
  try {
    response = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
  } catch { throw new Error('COS could not be reached. Check your connection and try again.'); }
  let json: any = null;
  try { json = await response.json(); } catch { /* no body */ }
  if (!response.ok) throw Object.assign(new Error((json && typeof json.error === 'string' && json.error) || 'The Fix list is unavailable right now.'), {status: response.status});
  return json;
}

const str = (v: unknown, max = 250) => typeof v === 'string' && v.length <= max ? v : '';

export function parseFixRead(v: any): FixRead {
  if (!v || v.contract !== 'COS_FIX_LIST_V1') throw new Error('The Fix list answer could not be read.');
  const holds = Array.isArray(v.mhelpHolds) ? v.mhelpHolds.flatMap((h: any) => h && /^[1-9][0-9]{0,14}$/.test(String(h.productId)) && str(h.unitNumber)
    ? [{productId: String(h.productId), unitNumber: h.unitNumber, category: str(h.category), placement: str(h.placement, 10), customer: str(h.customer)}] : []) : null;
  const recent = Array.isArray(v.recent) ? v.recent.flatMap((r: any) => r && typeof r.at === 'string' && typeof r.key === 'string'
    ? [{at: r.at, by: str(r.by, 160), kind: str(r.kind, 32), key: r.key, unit: str(r.unit, 120) || null, result: str(r.result, 20), detail: r.detail && typeof r.detail === 'object' ? r.detail : {}}] : []) : [];
  return {holds, holdsError: typeof v.holdsError === 'string' ? v.holdsError : undefined, recent};
}

export async function readFixList(fetcher?: typeof fetch, token?: string | null): Promise<FixRead> { return parseFixRead(await call({action: 'read'}, fetcher, token)); }

export async function askFreshReading(fetcher?: typeof fetch, token?: string | null): Promise<FixRefresh> {
  const v = await call({action: 'refresh'}, fetcher, token);
  if (!v || v.contract !== 'COS_FIX_REFRESH_V1') throw new Error('COS could not confirm a new reading was asked for.');
  const wait = Number(v.waitSeconds);
  return {reason: v.reason === 'started' ? 'started' : 'asked_recently', askedAt: typeof v.askedAt === 'string' ? v.askedAt : null,
    waitSeconds: Number.isFinite(wait) ? Math.max(0, Math.min(180, Math.round(wait))) : 100};
}

export async function releaseHold(productId: string, unitNumber: string, fetcher?: typeof fetch, token?: string | null): Promise<{already: boolean}> {
  const v = await call({action: 'release', productId, unitNumber}, fetcher, token);
  if (!v || v.contract !== 'COS_FIX_HOLD_RELEASED_V1' || v.productId !== productId) throw new Error('COS could not confirm the hold came off. Tap Continue again.');
  return {already: v.already === true};
}

export async function logContinue(kind: string, key: string, unit: string, result: string, detail: Record<string, unknown>, fetcher?: typeof fetch, token?: string | null): Promise<void> {
  await call({action: 'log', kind, key: key.slice(0, 240), unit: unit.slice(0, 120), result, detail}, fetcher, token);
}
