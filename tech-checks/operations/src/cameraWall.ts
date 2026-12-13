// Video wall (James, 11 Dec 2026: "I want to be able to view the cameras last image on each camera. Is there a way to get a
// video wall and see what is up or down?" Chose every 2 hours + on tap). Tech Check's cos-camera-wall keeps one picture per
// Alibi camera (a one-frame MP4 from the live sub stream) and answers Owner and IT only. Read-only at the camera.
import {readParentAccessToken} from './cosPowerAlarms';

// us-east-1: the region whose connections the camera routers accept (cron sends the same; 11 Dec 2026, taps from a phone landed elsewhere and were refused)
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-wall?forceFunctionRegion=us-east-1';
export type WallCamera = {id: number; unit: string; camera: string; placement: string | null; customer: string | null; takenAt: string | null; triedAt: string | null; ok: boolean; error: string | null; url: string | null; thumb: string | null};
export type WallResult = {ok: true; data: WallCamera[]} | {ok: false; status: number; error?: string};

const s = (v: unknown, max = 160) => typeof v === 'string' ? v.slice(0, max) : null;
const pic = (v: unknown) => typeof v === 'string' && /^https:\/\/goqrnolcvqnirjmzaeyk\.supabase\.co\/storage\/v1\/object\/sign\/camera-wall\//.test(v) ? v : null;

export function parseWall(v: any): WallCamera[] | null {
  if (!v || !Array.isArray(v.cameras)) return null;
  return v.cameras.flatMap((c: any): WallCamera[] => typeof c?.id === 'number' && typeof c?.unit === 'string' && typeof c?.camera === 'string'
    ? [{id: c.id, unit: c.unit.slice(0, 80), camera: c.camera.slice(0, 80), placement: s(c.placement, 10), customer: s(c.customer, 120),
      takenAt: s(c.takenAt, 40), triedAt: s(c.triedAt, 40), ok: c.ok === true, error: s(c.error), url: pic(c.url), thumb: pic(c.thumb)}] : []);
}

async function call(body: Record<string, unknown>, fetcher: typeof fetch, token?: string | null) {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) return {status: 401, json: null as any};
  const response = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
  return {status: response.status, json: await response.json().catch(() => null)};
}

export async function readWall(fetcher: typeof fetch = fetch, token?: string | null): Promise<WallResult> {
  try {
    const r = await call({action: 'read'}, fetcher, token);
    if (r.status !== 200) return {ok: false, status: r.status};
    const data = parseWall(r.json);
    return data ? {ok: true, data} : {ok: false, status: 502};
  } catch { return {ok: false, status: 0}; }
}

/** A fresh picture now (takes a few seconds; the camera gives one live session). */
export async function snapWall(cameraId: number, fetcher: typeof fetch = fetch, token?: string | null): Promise<{ok: true; url: string; takenAt: string} | {ok: false; error: string}> {
  try {
    const r = await call({action: 'snap', camera_id: cameraId}, fetcher, token);
    const url = pic(r.json?.url);
    if (r.status === 200 && url) return {ok: true, url, takenAt: s(r.json?.takenAt, 40) || new Date().toISOString()};
    return {ok: false, error: s(r.json?.error) || 'No picture came back (HTTP ' + r.status + ').'};
  } catch { return {ok: false, error: 'The video wall could not be reached.'}; }
}

/* James, 13 Dec 2026 ("blank blue screen when I scroll ... the last pic shows slowly ... I need this to be super fast"):
   a phone that turned a picture into a JPEG hands it back, so the next phone (and this one after a refresh) shows the
   JPEG at once instead of turning the clip into a picture again. Kept by Tech Check as thumbs/<id>-<picture time>.jpg. */
export async function saveWallThumb(cameraId: number, takenAt: string, jpeg: Blob, fetcher: typeof fetch = fetch, token?: string | null): Promise<string | null> {
  try {
    if (jpeg.size < 100 || jpeg.size > 500_000) return null;
    const bytes = new Uint8Array(await jpeg.arrayBuffer());
    let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const r = await call({action: 'thumb', camera_id: cameraId, taken_at: takenAt, jpeg: btoa(bin)}, fetcher, token);
    return r.status === 200 ? pic(r.json?.thumb) : null;
  } catch { return null; }
}

/** A kept JPEG (a Tech Check signed link to camera-wall only), as a Blob the board can keep on the phone. */
export async function loadWallPicture(url: string, fetcher: typeof fetch = fetch): Promise<Blob | null> {
  try {
    if (!pic(url)) return null;
    const r = await fetcher(url, {cache: 'force-cache'});
    if (!r.ok) return null;
    const b = await r.blob();
    return b.size > 0 && b.size < 2_000_000 ? b : null;
  } catch { return null; }
}

/* The 30 s before a camera went offline (James, 11 Dec 2026, "a"): pulled from its SD card once it is back online. */
export type DropClip = {id: number; cameraId: number; unit: string; camera: string; droppedAt: string; backAt: string | null;
  state: 'waiting' | 'pulled' | 'no_video' | 'failed' | 'gave_up'; error: string | null; seconds: number | null; url: string | null};
const clip = (v: unknown) => typeof v === 'string' && /^https:\/\/goqrnolcvqnirjmzaeyk\.supabase\.co\/storage\/v1\/object\/sign\/incident-review\//.test(v) ? v : null;
const STATES = new Set(['waiting', 'pulled', 'no_video', 'failed', 'gave_up']);
export function parseDrops(v: any): DropClip[] | null {
  if (!v || !Array.isArray(v.drops)) return null;
  return v.drops.flatMap((d: any): DropClip[] => typeof d?.id === 'number' && typeof d?.unit === 'string' && typeof d?.camera === 'string' && typeof d?.droppedAt === 'string' && STATES.has(d.state)
    ? [{id: d.id, cameraId: Number(d.cameraId) || 0, unit: d.unit.slice(0, 80), camera: d.camera.slice(0, 80), droppedAt: d.droppedAt.slice(0, 40), backAt: s(d.backAt, 40),
      state: d.state, error: s(d.error), seconds: typeof d.seconds === 'number' ? d.seconds : Number(d.seconds) || null, url: clip(d.url)}] : []).slice(0, 300);
}
export async function readDrops(fetcher: typeof fetch = fetch, token?: string | null): Promise<{ok: true; data: DropClip[]} | {ok: false; status: number}> {
  try {
    const r = await call({action: 'drops'}, fetcher, token);
    if (r.status !== 200) return {ok: false, status: r.status};
    const data = parseDrops(r.json);
    return data ? {ok: true, data} : {ok: false, status: 502};
  } catch { return {ok: false, status: 0}; }
}
