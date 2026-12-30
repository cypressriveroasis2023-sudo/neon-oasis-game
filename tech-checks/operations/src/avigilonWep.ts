// Avigilon Web Endpoint on the unit card (James, 30 Dec 2026: "A" = build it into COS for Sniper 166 only).
// Tech Check cos-camera-wall action "wep" signs in to the recorder over its COS-signed certificate, reads, signs out.
// Owner and IT only (the server checks). Pictures and clips come straight to this phone; COS keeps none of them.
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-wall?forceFunctionRegion=us-east-1';
/** Same list as the server's WEP_PILOT_UNITS; the server decides, this only hides the section elsewhere. */
export const WEP_CARD_UNITS = ['SNIPER166'];
export const wepCardUnit = (unit: string) => WEP_CARD_UNITS.includes(String(unit || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));

export type WepCam = {id: string; name: string; state: string; active: boolean; model: string; recordedFrom: string | null; recordedTo: string | null; motion: {start: string; end: string}[]};
export type WepCams = {ok: true; at: string; recorder: string | null; cameras: WepCam[]} | {ok: false; message: string};
export type WepEvents = {ok: true; at: string; events: {at: string; camera: string; kind: string}[]} | {ok: false; message: string};
export type WepMedia = {ok: true; url: string; type: string; meta: {camera?: string; at?: string; seconds?: number; fragments?: number; singlePicture?: boolean; live?: boolean}} | {ok: false; message: string};

const text = (v: unknown, n = 300) => typeof v === 'string' ? v.slice(0, n) : '';
async function post(body: Record<string, unknown>, fetcher: typeof fetch, token?: string | null) {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) return null;
  return fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify({action: 'wep', ...body}), cache: 'no-store'});
}
const failed = (message: string) => ({ok: false as const, message});

export async function wepCameras(unit: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<WepCams> {
  try {
    const r = await post({unit, op: 'cameras'}, fetcher, token); if (!r) return failed('Sign in to COS to continue.');
    const j: any = await r.json().catch(() => null);
    if (r.status !== 200 || j?.ok !== true || !Array.isArray(j?.cameras)) return failed(text(j?.error) || 'The recorder could not be read (' + r.status + ').');
    return {ok: true, at: text(j.at), recorder: text(j.recorder) || null, cameras: j.cameras.slice(0, 16).map((c: any) => ({
      id: text(c?.id, 128), name: text(c?.name, 120) || 'Camera', state: text(c?.state, 40), active: c?.active === true, model: text(c?.model, 60),
      recordedFrom: text(c?.recordedFrom, 40) || null, recordedTo: text(c?.recordedTo, 40) || null,
      motion: Array.isArray(c?.motion) ? c.motion.slice(0, 40).map((m: any) => ({start: text(m?.start, 40), end: text(m?.end, 40)})) : []}))};
  } catch { return failed('The recorder could not be read. Check your connection and try again.'); }
}

export async function wepEvents(unit: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<WepEvents> {
  try {
    const r = await post({unit, op: 'events'}, fetcher, token); if (!r) return failed('Sign in to COS to continue.');
    const j: any = await r.json().catch(() => null);
    if (r.status !== 200 || j?.ok !== true || !Array.isArray(j?.events)) return failed(text(j?.error) || 'Events could not be read (' + r.status + ').');
    return {ok: true, at: text(j.at), events: j.events.slice(0, 60).map((e: any) => ({at: text(e?.at, 40), camera: text(e?.camera, 120), kind: text(e?.kind, 60)}))};
  } catch { return failed('Events could not be read. Check your connection and try again.'); }
}

/** Snapshot, live clip or recorded clip. The answer is the picture or video itself, kept only as a blob on this phone. */
export async function wepMedia(unit: string, op: 'snapshot' | 'live' | 'clip', camera: string, extra: {at?: string; seconds?: number} = {}, fetcher: typeof fetch = fetch, token?: string | null): Promise<WepMedia> {
  try {
    const r = await post({unit, op, camera, ...extra}, fetcher, token); if (!r) return failed('Sign in to COS to continue.');
    const type = r.headers.get('content-type') || '';
    if (r.status !== 200 || !/^(image\/jpeg|video\/mp4)/.test(type)) { const j: any = await r.json().catch(() => null); return failed(text(j?.error) || 'Nothing came back (' + r.status + ').'); }
    let meta: any = {}; try { meta = JSON.parse(r.headers.get('x-wep') || '{}'); } catch { /* */ }
    const blob = await r.blob();
    return {ok: true, url: URL.createObjectURL(blob), type, meta: {camera: text(meta.camera, 120), at: text(meta.at, 40), seconds: Number(meta.seconds) || undefined,
      fragments: Number(meta.fragments) || undefined, singlePicture: meta.singlePicture === true, live: meta.live === true}};
  } catch { return failed('Nothing came back. Check your connection and try again.'); }
}
