// Camera settings on the unit card (James, 13 Dec 2026: the camera's options in its card, "toggle things on and off",
// "draw motion", "lights on, motion on, sound on and the plan schedules"; "ALL" the settings).
// Tech Check's cos-camera-settings reads every settings page of an Alibi camera live, and changes one page at a time:
// it checks the new value has the camera's own shape, reads it back, and logs before / after with who did it.
// Owner and IT only; the camera login never leaves the server.
import {readParentAccessToken} from './cosPowerAlarms';

// us-east-1, as the other camera functions (the camera routers refuse some regions)
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-settings?forceFunctionRegion=us-east-1';
export type CamSetPage = {key: string; group: string; label: string; write: boolean; watchful: boolean; data: unknown};
export type CamSetChange = {at: string; setting: string; before: unknown; after: unknown; ok: boolean; by: string | null};
export type CamSettings = {camera: string; unit: string; model: string | null; firmware: string | null; pages: CamSetPage[];
  supports: {grid: number[]; areas: number; light: boolean; sound: boolean; talk: boolean}; recent: CamSetChange[]};
export type CamSetSaved = {ok: true; unchanged?: boolean; data: unknown; before?: unknown; matches?: boolean; recent: CamSetChange[]};
export type CamSetAnswer<T> = {ok: true; data: T} | {ok: false; error: string};

const str = (v: unknown, max = 200) => typeof v === 'string' ? v.slice(0, max) : null;
const recentOf = (v: any): CamSetChange[] => (Array.isArray(v) ? v : []).slice(0, 20).map((x: any) => ({
  at: str(x?.at, 40) || '', setting: str(x?.setting, 60) || '', before: x?.before ?? null, after: x?.after ?? null, ok: x?.ok === true, by: str(x?.by)}));

export function parseSettings(v: any): CamSettings | null {
  if (!v || typeof v !== 'object' || !Array.isArray(v.pages)) return null;
  const s = v.supports || {};
  return {
    camera: str(v.camera, 120) || '', unit: str(v.unit, 80) || '', model: str(v.model, 60), firmware: str(v.firmware, 80),
    pages: v.pages.filter((p: any) => p && typeof p.key === 'string').slice(0, 80).map((p: any) => ({
      key: p.key.slice(0, 40), group: str(p.group, 60) || 'Other', label: str(p.label, 80) || p.key, write: p.write === true, watchful: p.watchful === true, data: p.data ?? null})),
    supports: {grid: Array.isArray(s.grid) ? s.grid.map(Number).slice(0, 2) : [0, 0], areas: Number(s.areas) || 0, light: s.light === true, sound: s.sound === true, talk: s.talk === true},
    recent: recentOf(v.recent),
  };
}

async function call(body: unknown, fetcher: typeof fetch, token?: string | null): Promise<{status: number; json: any}> {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) return {status: 401, json: {error: 'Sign in to COS to continue.'}};
  const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
  return {status: r.status, json: await r.json().catch(() => null)};
}
const failed = (r: {status: number; json: any}) => str(r.json?.error) || (r.status === 0 ? 'No connection.' : 'Camera settings did not answer (' + r.status + ').');

export async function readCamSettings(cameraId: number, fetcher: typeof fetch = fetch, token?: string | null): Promise<CamSetAnswer<CamSettings>> {
  try {
    const r = await call({action: 'read', camera_id: cameraId}, fetcher, token);
    if (r.status !== 200) return {ok: false, error: failed(r)};
    const data = parseSettings(r.json);
    return data ? {ok: true, data} : {ok: false, error: 'The answer could not be read.'};
  } catch { return {ok: false, error: 'No connection. Try again.'}; }
}
export async function saveCamSetting(cameraId: number, key: string, data: unknown, fetcher: typeof fetch = fetch, token?: string | null): Promise<CamSetAnswer<CamSetSaved>> {
  try {
    const r = await call({action: 'set', camera_id: cameraId, key, data}, fetcher, token);
    if (r.status !== 200 || r.json?.ok !== true) return {ok: false, error: failed(r)};
    return {ok: true, data: {ok: true, unchanged: r.json.unchanged === true, data: r.json.data ?? data, before: r.json.before, matches: r.json.matches === true, recent: recentOf(r.json.recent)}};
  } catch { return {ok: false, error: 'No connection. Nothing was changed.'}; }
}
