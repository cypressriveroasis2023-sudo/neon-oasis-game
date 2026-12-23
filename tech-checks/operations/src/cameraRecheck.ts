// Camera Recheck on the unit card (James, 16 Dec 2026: "There has to be a way to make this to where I can press a button
// and fix it."). Tech Check's cos-camera-recheck gives, for each Star4Live camera, COS's own 15-minute check of that
// camera's own port; on a press it opens each camera's port now, asks for its web page and asks Star4Live again.
// Owner and IT only. Best-effort: when it cannot be read, the card shows Star4Live's reading as before.
import {readParentAccessToken} from './cosPowerAlarms';
import type {LiveCheck, PortCheck} from './cosBoard/boardRecheck';

// us-east-1, as the other camera functions (the camera routers refuse some regions)
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-recheck?forceFunctionRegion=us-east-1';

const str = (v: unknown, max = 120) => typeof v === 'string' ? v.slice(0, max) : '';
const time = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null;
const port = (v: unknown) => [1400, 1500, 1600, 1700, 1900].includes(Number(v)) ? Number(v) : 0;
const star = (v: unknown) => v === 'online' || v === 'offline' ? v : 'unknown';

export function parsePortChecks(value: unknown): PortCheck[] {
  const list = value && typeof value === 'object' && Array.isArray((value as any).cameras) ? (value as any).cameras as any[] : null;
  if (!list) throw Error('Camera checks unavailable');
  return list.slice(0, 3000).flatMap((c): PortCheck[] => {
    const p = port(c?.port), unit = str(c?.unit, 80).trim();
    if (!p || !unit || !Number.isSafeInteger(c?.id)) return [];
    return [{id: c.id, unit, name: str(c?.name), port: p, star: star(c?.star), starAt: time(c?.starAt), starOnlineAt: time(c?.starOnlineAt),
      open: typeof c?.open === 'boolean' ? c.open : null, at: time(c?.at)}];
  });
}

export function parseLiveCheck(value: any): LiveCheck | null {
  if (!value || value.ok !== true || !Array.isArray(value.cameras) || !time(value.checkedAt)) return null;
  const verdicts = ['online', 'reachable', 'offline', 'unknown'];
  return {unit: str(value.unit, 80), checkedAt: value.checkedAt, starRead: value.starRead === true,
    cameras: value.cameras.slice(0, 12).flatMap((c: any) => {
      const p = port(c?.port);
      if (!p || !Number.isSafeInteger(c?.id) || !verdicts.includes(c?.verdict)) return [];
      return [{id: c.id, name: str(c?.name), port: p, open: c?.open === true, web: Number.isInteger(c?.web) ? c.web : null,
        star: star(c?.star), starLive: c?.starLive === true, starOnlineAt: time(c?.starOnlineAt), verdict: c.verdict}];
    })};
}

async function call(body: unknown, fetcher: typeof fetch, token?: string | null) {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) return {status: 401, json: {error: 'Sign in to COS to continue.'}};
  const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
  return {status: r.status, json: await r.json().catch(() => null)};
}

export async function readPortChecks(fetcher: typeof fetch = fetch, token?: string | null): Promise<{ok: true; cameras: PortCheck[]} | {ok: false}> {
  try {
    const r = await call({action: 'read'}, fetcher, token);
    return r.status === 200 ? {ok: true, cameras: parsePortChecks(r.json)} : {ok: false};
  } catch { return {ok: false}; }
}

export async function recheckUnit(unit: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<{ok: true; data: LiveCheck} | {ok: false; error: string}> {
  try {
    const r = await call({action: 'check', unit}, fetcher, token);
    const data = r.status === 200 ? parseLiveCheck(r.json) : null;
    return data ? {ok: true, data} : {ok: false, error: str(r.json?.error, 300) || 'The camera check did not answer (' + r.status + '). Try again.'};
  } catch { return {ok: false, error: 'No connection. Try again.'}; }
}
