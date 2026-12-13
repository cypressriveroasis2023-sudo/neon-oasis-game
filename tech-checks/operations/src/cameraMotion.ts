// Motion (James, 13 Dec 2026: "get the cameras to all start sending motion as well so we can see it and flag it").
// Tech Check's cos-camera-motion reads each online field Alibi camera's motion events from its card about every 30 minutes
// (read only, no camera change) and answers Owner and IT only. Best-effort: when it cannot be read, the tab stays hidden.
import {readParentAccessToken} from './cosPowerAlarms';

// us-east-1, as the other camera functions (the camera routers refuse some regions)
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-motion?forceFunctionRegion=us-east-1';
export type MotionEvent = {cameraId: number; unit: string; camera: string; begin: number; end: number; flagged: boolean; flaggedBy: string | null; note: string | null};
export type MotionReport = {at: string | null; hours: number; scan: {cameras: number; reached: number; lastRun: string | null}; events: MotionEvent[]; flagged: MotionEvent[]};
export type MotionAnswer<T> = {ok: true; data: T} | {ok: false; status: number; error?: string};

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null;
const str = (v: unknown, max = 160) => typeof v === 'string' ? v.slice(0, max) : null;

function parseEvent(x: any, flagged = false): MotionEvent | null {
  const cameraId = num(x?.cameraId), begin = num(x?.begin), end = num(x?.end);
  if (!cameraId || !begin || !end || end < begin || typeof x?.camera !== 'string') return null;
  return {cameraId, begin, end, unit: str(x.unit, 80) || '', camera: x.camera.slice(0, 120),
    flagged: flagged || x.flagged === true, flaggedBy: str(x.flaggedBy, 200), note: str(x.note, 300)};
}
export function parseMotion(v: any): MotionReport | null {
  if (!v || typeof v !== 'object' || !Array.isArray(v.events)) return null;
  const sc = v.scan || {};
  return {
    at: str(v.at, 40), hours: num(v.hours) ?? 24,
    scan: {cameras: num(sc.cameras) ?? 0, reached: num(sc.reached) ?? 0, lastRun: str(sc.lastRun, 40)},
    events: v.events.map((x: any) => parseEvent(x)).filter((x: MotionEvent | null): x is MotionEvent => !!x).slice(0, 800),
    flagged: (Array.isArray(v.flagged) ? v.flagged : []).map((x: any) => parseEvent(x, true)).filter((x: MotionEvent | null): x is MotionEvent => !!x).slice(0, 200),
  };
}
async function call(body: unknown, fetcher: typeof fetch, token?: string | null): Promise<{status: number; json: any}> {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) return {status: 401, json: null};
  const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
  return {status: r.status, json: await r.json().catch(() => null)};
}
export async function readMotion(hours = 24, fetcher: typeof fetch = fetch, token?: string | null): Promise<MotionAnswer<MotionReport>> {
  try {
    const r = await call({action: 'read', hours}, fetcher, token);
    if (r.status !== 200) return {ok: false, status: r.status, error: str(r.json?.error) || undefined};
    const data = parseMotion(r.json);
    return data ? {ok: true, data} : {ok: false, status: 502};
  } catch { return {ok: false, status: 0}; }
}
export async function flagMotion(cameraId: number, begin: number, on: boolean, note?: string | null, fetcher: typeof fetch = fetch, token?: string | null): Promise<MotionAnswer<boolean>> {
  try {
    const r = await call({action: 'flag', camera_id: cameraId, begin, on, note: note || null}, fetcher, token);
    if (r.status !== 200) return {ok: false, status: r.status, error: str(r.json?.error) || undefined};
    return {ok: true, data: r.json?.ok === true};
  } catch { return {ok: false, status: 0}; }
}
