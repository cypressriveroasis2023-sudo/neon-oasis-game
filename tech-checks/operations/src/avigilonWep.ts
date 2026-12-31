// Avigilon Web Endpoint on the unit card (James, 30 Dec 2026: "A" = build it into COS for Sniper 166 only).
// Tech Check cos-camera-wall action "wep" signs in to the recorder over its COS-signed certificate, reads, signs out.
// Owner and IT only (the server checks). Pictures and clips come straight to this phone; COS keeps none of them.
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-wall?forceFunctionRegion=us-east-1';
/** Same list as the server's WEP_PILOT_UNITS; the server decides, this only hides the section elsewhere. */
export const WEP_CARD_UNITS = ['SNIPER166'];
export const wepCardUnit = (unit: string) => WEP_CARD_UNITS.includes(String(unit || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));

export type WepCam = {id: string; name: string; state: string; active: boolean; model: string; recordedFrom: string | null; recordedTo: string | null; motion: {start: string; end: string}[]};
export type WepCams = {ok: true; at: string; recorder: string | null; cameras: WepCam[]} | {ok: false; message: string; notSetUp?: boolean};
export type WepEvents = {ok: true; at: string; events: {at: string; camera: string; kind: string}[]} | {ok: false; message: string};
export type WepMedia = {ok: true; url: string; type: string; meta: {camera?: string; at?: string; seconds?: number; fragments?: number; singlePicture?: boolean; live?: boolean}} | {ok: false; message: string};

const text = (v: unknown, n = 300) => typeof v === 'string' ? v.slice(0, n) : '';
async function post(body: Record<string, unknown>, fetcher: typeof fetch, token?: string | null, action = 'wep') {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) return null;
  return fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify({action, ...body}), cache: 'no-store'});
}
const failed = (message: string) => ({ok: false as const, message});

export async function wepCameras(unit: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<WepCams> {
  try {
    const r = await post({unit, op: 'cameras'}, fetcher, token); if (!r) return failed('Sign in to COS to continue.');
    const j: any = await r.json().catch(() => null);
    if (r.status === 404) return {...failed(text(j?.error) || 'This recorder is not set up yet.'), notSetUp: true};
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

/* Recorder certificate (James, 30 Dec 2026: "Yes"): COS signs the recorder's own request for the address it has confirmed,
   then checks the recorder over its new certificate and switches Recorder video on. The request file is read on this
   phone and only its text is sent; the signed certificate comes back as text to save as a file. */
export type WepCertInfo = {ok: true; unit: string; ip: string; adminUrl: string; on: boolean; issued: {at: string; notAfter: string; ip: string} | null} | {ok: false; message: string};
export type WepCertSigned = {ok: true; certPem: string; fileName: string; notAfter: string} | {ok: false; message: string};
export type WepCertCheck = {ok: true; health: string} | {ok: false; message: string};
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
async function cert(step: string, unit: string, extra: Record<string, unknown>, fetcher: typeof fetch, token?: string | null) {
  const r = await post({step, unit, ...extra}, fetcher, token, 'wep_cert');
  if (!r) return {r: null, j: null};
  return {r, j: await r.json().catch(() => null) as any};
}
export async function wepCertInfo(unit: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<WepCertInfo> {
  try {
    const {r, j} = await cert('info', unit, {}, fetcher, token); if (!r) return failed('Sign in to COS to continue.');
    if (r.status !== 200 || j?.ok !== true || !IPV4.test(text(j?.ip, 15))) return failed(text(j?.error) || 'COS could not look up this recorder (' + r.status + ').');
    const is = j.issued && typeof j.issued === 'object' ? {at: text(j.issued.at, 40), notAfter: text(j.issued.notAfter, 40), ip: text(j.issued.ip, 15)} : null;
    return {ok: true, unit: text(j.unit, 40), ip: text(j.ip, 15), adminUrl: 'https://' + text(j.ip, 15), on: j.on === true, issued: is};
  } catch { return failed('COS could not look up this recorder. Check your connection and try again.'); }
}
export async function wepCertSign(unit: string, csr: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<WepCertSigned> {
  try {
    if (!/BEGIN (NEW )?CERTIFICATE REQUEST/.test(csr) || csr.length > 12000) return failed('That is not a certificate request file. Choose the file the recorder made.');
    const {r, j} = await cert('sign', unit, {csr}, fetcher, token); if (!r) return failed('Sign in to COS to continue.');
    const pemText = text(j?.certPem, 8000);
    if (r.status !== 200 || j?.ok !== true || !/^-----BEGIN CERTIFICATE-----/.test(pemText) || /PRIVATE/.test(pemText)) return failed(text(j?.error) || 'COS could not sign this request (' + r.status + ').');
    return {ok: true, certPem: pemText, fileName: text(j.fileName, 80).replace(/[^A-Za-z0-9._-]/g, '') || 'COS-certificate.crt', notAfter: text(j.notAfter, 40)};
  } catch { return failed('COS could not sign this request. Check your connection and try again.'); }
}
export async function wepCertCheck(unit: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<WepCertCheck> {
  try {
    const {r, j} = await cert('check', unit, {}, fetcher, token); if (!r) return failed('Sign in to COS to continue.');
    if (r.status !== 200 || j?.ok !== true) return failed(text(j?.error) || 'The recorder could not be checked (' + r.status + ').');
    return {ok: true, health: text(j.health, 40)};
  } catch { return failed('The recorder could not be checked. Check your connection and try again.'); }
}

/* What COS's scheduled recorder check last found for each set-up recorder (James, 31 Dec 2026: "yes"). Read only, Owner and IT;
   no recorder is reached by this read. A failed read is an empty list, never "not verified". */
export type WepHealth = {unit: string; at: string; ok: boolean; total: number; up: number; recording: number; recorder: string | null; error: string | null};
export async function wepHealth(fetcher: typeof fetch = fetch, token?: string | null): Promise<WepHealth[]> {
  try {
    const r = await post({}, fetcher, token, 'wep_health'); if (!r || r.status !== 200) return [];
    const j: any = await r.json().catch(() => null);
    return Array.isArray(j?.units) ? j.units.slice(0, 200).map((u: any) => ({unit: text(u?.unit, 40), at: text(u?.at, 40), ok: u?.ok === true,
      total: Number(u?.total) || 0, up: Number(u?.up) || 0, recording: Number(u?.recording) || 0, recorder: text(u?.recorder, 20) || null, error: text(u?.error, 200) || null})) : [];
  } catch { return []; }
}
