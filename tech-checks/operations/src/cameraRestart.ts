// Reset on the camera card (James, 17 Dec 2026: "I want there to be a reset button on the camera card somewhere in COS").
// Tech Check's cos-camera-restart restarts one Alibi camera, as the camera's own Restart does: off for about two minutes,
// every setting kept. Owner and IT only. The server checks the camera, the wait between restarts and any firmware update
// in progress, and logs who asked. This file only sends the ask and reads the answer.
import {readParentAccessToken} from './cosPowerAlarms';

// us-east-1, as the other camera functions (the camera routers refuse some regions)
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-restart?forceFunctionRegion=us-east-1';

export type RestartAnswer = {ok: boolean; message: string; at: string | null};

const text = (v: unknown) => typeof v === 'string' ? v.slice(0, 400) : '';

export async function restartCamera(cameraId: number, unit: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<RestartAnswer> {
  const failed = (message: string): RestartAnswer => ({ok: false, message, at: null});
  if (!Number.isSafeInteger(cameraId) || cameraId <= 0 || !unit.trim()) return failed('COS could not tell which camera to restart. Nothing was sent.');
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return failed('Sign in to COS to continue.');
    const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'},
      body: JSON.stringify({action: 'restart', camera_id: cameraId, unit}), cache: 'no-store'});
    const json: any = await r.json().catch(() => null);
    const message = text(json?.message) || text(json?.error) || 'The restart was not sent (' + r.status + '). Try again.';
    const at = typeof json?.at === 'string' && Number.isFinite(Date.parse(json.at)) ? json.at : null;
    return {ok: r.status === 200 && json?.ok === true, message, at};
  } catch { return failed('The restart was not sent. Check your connection and try again.'); }
}

/* Snipers and CAM Vs (James, 17 Dec 2026, "A then b"). One COS record covers the whole unit; its Avigilon cameras answer
   on the unit's address at ports 1400 to 1900. The server lists which ports have a camera (read only) and restarts ONE. */
export type AvigilonCamera = {port: number; model: string; serial: string; firmware: string; login: boolean; restarted: {at: string; by: string | null} | null};
export type AvigilonList = {ok: true; cameras: AvigilonCamera[]; at: string} | {ok: false; message: string};

async function ask(body: Record<string, unknown>, fetcher: typeof fetch, token?: string | null) {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) return {status: 401, json: {message: 'Sign in to COS to continue.'} as any};
  const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
  return {status: r.status, json: await r.json().catch(() => null) as any};
}
const camOf = (c: any): AvigilonCamera | null => {
  const port = Number(c?.port);
  if (![1400, 1500, 1600, 1700, 1800, 1900].includes(port)) return null;
  const at = typeof c?.restarted?.at === 'string' && Number.isFinite(Date.parse(c.restarted.at)) ? c.restarted.at : null;
  return {port, model: text(c?.model), serial: text(c?.serial), firmware: text(c?.firmware), login: c?.login === true,
    restarted: at ? {at, by: text(c?.restarted?.by) || null} : null};
};

export async function listAvigilon(unit: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<AvigilonList> {
  if (!unit.trim()) return {ok: false, message: 'COS could not tell which unit this is.'};
  try {
    const {status, json} = await ask({action: 'avigilon_list', unit}, fetcher, token);
    if (status !== 200 || json?.ok !== true || !Array.isArray(json?.cameras)) return {ok: false, message: text(json?.message) || 'COS could not ask this unit\'s cameras (' + status + ').'};
    return {ok: true, cameras: json.cameras.map(camOf).filter(Boolean).sort((a: AvigilonCamera, b: AvigilonCamera) => a.port - b.port), at: text(json.at)};
  } catch { return {ok: false, message: 'COS could not ask this unit\'s cameras. Check your connection and try again.'}; }
}

export async function restartAvigilon(unit: string, port: number, fetcher: typeof fetch = fetch, token?: string | null): Promise<RestartAnswer> {
  if (!unit.trim() || ![1400, 1500, 1600, 1700, 1800, 1900].includes(port)) return {ok: false, message: 'COS could not tell which camera to restart. Nothing was sent.', at: null};
  try {
    const {status, json} = await ask({action: 'avigilon_restart', unit, port}, fetcher, token);
    const at = typeof json?.at === 'string' && Number.isFinite(Date.parse(json.at)) ? json.at : null;
    return {ok: status === 200 && json?.ok === true, message: text(json?.message) || 'The restart was not sent (' + status + '). Try again.', at};
  } catch { return {ok: false, message: 'The restart was not sent. Check your connection and try again.', at: null}; }
}
