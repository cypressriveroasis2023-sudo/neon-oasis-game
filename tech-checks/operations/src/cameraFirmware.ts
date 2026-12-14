// Firmware on the unit card (James, 14 Dec 2026: "create a tab in the camera card that will be pressed and update the
// camera to the lates firmware and update it by cloud on cos").
// Tech Check's cos-camera-firmware asks each Alibi camera which firmware it has and the newest one its maker's cloud offers,
// and on a press asks one camera to download and install it by itself. Owner and IT only; the camera login stays on the
// server. A firmware update cannot be undone, so it starts only on the lab unit until it is switched on for every unit.
import {readParentAccessToken} from './cosPowerAlarms';

// us-east-1, as the other camera functions (the camera routers refuse some regions)
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-firmware?forceFunctionRegion=us-east-1';

export type FwProgress = {phase: string; percent: number | null; text: string} | null;
export type FwLast = {at: string; ok: boolean; by: string; before: string | null; after: string | null; result: string} | null;
export type FwCamera = {id: number; camera: string; model: string; version: string | null; latest: string | null;
  state: string; note: string | null; progress: FwProgress; last: FwLast};
export type FwCheck = {unit: string; live: boolean; cameras: FwCamera[]};
export type FwStep = {state: string; version: string | null; latest: string | null; note: string | null; progress: FwProgress};
export type FwAnswer<T> = {ok: true; data: T} | {ok: false; error: string; notLive?: boolean};

const str = (v: unknown, max = 200) => typeof v === 'string' ? v.slice(0, max) : null;
function progress(v: any): FwProgress {
  if (!v || typeof v !== 'object') return null;
  const p = Number(v.percent);
  return {phase: str(v.phase, 20) || '', percent: Number.isFinite(p) && v.percent !== null ? Math.max(0, Math.min(100, p)) : null, text: str(v.text, 120) || ''};
}
function last(v: any): FwLast {
  if (!v || typeof v !== 'object') return null;
  return {at: str(v.at, 40) || '', ok: v.ok === true, by: str(v.by) || '', before: str(v.before, 80), after: str(v.after, 80), result: str(v.result, 20) || ''};
}
export function parseCheck(v: any): FwCheck | null {
  if (!v || v.ok !== true || !Array.isArray(v.cameras)) return null;
  return {unit: str(v.unit, 80) || '', live: v.live === true, cameras: v.cameras.slice(0, 8).map((c: any) => ({
    id: Number(c?.id) || 0, camera: str(c?.camera, 120) || '', model: str(c?.model, 80) || '', version: str(c?.version, 80),
    latest: str(c?.latest, 80), state: str(c?.state, 20) || 'unknown', note: str(c?.note, 300), progress: progress(c?.progress), last: last(c?.last),
  }))};
}
export function parseStep(v: any): FwStep | null {
  if (!v || v.ok !== true) return null;
  return {state: str(v.state, 20) || 'unknown', version: str(v.version, 80), latest: str(v.latest, 80), note: str(v.note, 300), progress: progress(v.progress)};
}

async function call(body: unknown, fetcher: typeof fetch, token?: string | null): Promise<{status: number; json: any}> {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) return {status: 401, json: {error: 'Sign in to COS to continue.'}};
  const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
  return {status: r.status, json: await r.json().catch(() => null)};
}
const failed = (r: {status: number; json: any}) => str(r.json?.error, 300) || (r.status === 0 ? 'No connection.' : 'Firmware did not answer (' + r.status + ').');

/** Each camera's firmware now and the newest the cloud offers. Changes nothing. */
export async function checkFirmware(unit: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<FwAnswer<FwCheck>> {
  try {
    const r = await call({action: 'check', unit}, fetcher, token);
    if (r.status !== 200) return {ok: false, error: failed(r)};
    const data = parseCheck(r.json);
    return data ? {ok: true, data} : {ok: false, error: 'The answer could not be read.'};
  } catch { return {ok: false, error: 'No connection. Try again.'}; }
}
async function stepCall(body: Record<string, unknown>, fetcher: typeof fetch, token: string | null | undefined, offline: string): Promise<FwAnswer<FwStep>> {
  try {
    const r = await call(body, fetcher, token);
    if (r.status !== 200) return {ok: false, error: failed(r), notLive: r.json?.live === false};
    const data = parseStep(r.json);
    return data ? {ok: true, data} : {ok: false, error: 'The answer could not be read.'};
  } catch { return {ok: false, error: offline}; }
}
/** Asks one camera to download and install the newest firmware. Cannot be undone. */
export const startFirmware = (cameraId: number, fetcher: typeof fetch = fetch, token?: string | null) =>
  stepCall({action: 'start', camera_id: cameraId}, fetcher, token, 'No connection. COS could not tell whether the update started. Press Check to see.');
/** How far one camera's update is. `was` and `target` let it tell when the new version is in. */
export const firmwareStatus = (cameraId: number, was: string | null, target: string | null, fetcher: typeof fetch = fetch, token?: string | null) =>
  stepCall({action: 'status', camera_id: cameraId, was, target}, fetcher, token, 'No connection.');
