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
