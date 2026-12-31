// Avigilon Web Endpoint (WEP) client for the unit card, server-only. Pilot: Sniper 166 (James, 30 Dec 2026: "A").
// Routes from Avigilon's WEP Playground v1 reference, checked live on Sniper 166 on 30 Dec (docs/avigilon-wep-readiness-20261230.md).
// Read only: POST /login and /logout, then GETs of /cameras, /timeline, /media, /server/ids, /events/search. Nothing that
// changes a recorder or camera is ever called. TLS: the fetch client comes from wepHttpClient (COS WEP CA only, names checked).
// Media goes straight back to the caller; nothing is stored. Secrets never leave this file in an answer or a log line.
import { wepAuthorizationParts, wepConfigurationPresence, WEP_SECRET_NAMES } from './wepAuthorization.ts';

/** Recorders COS may reach over WEP. Each needs its own COS-signed certificate first (sign-recorder.sh). */
export const WEP_PILOT_UNITS: readonly string[] = Object.freeze(['SNIPER 166']);
export const wepUnitKey = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const wepPilotUnit = (unit: unknown) => WEP_PILOT_UNITS.find(u => wepUnitKey(u) === wepUnitKey(unit)) ?? null;

export const WEP_OPS = Object.freeze(['cameras', 'snapshot', 'live', 'clip', 'events'] as const);
export type WepOp = typeof WEP_OPS[number];
export type WepCreds = { nonce: string; key: string; integrationId?: string; user: string; passwords: string[] };
export type WepConn = { host: string; client: unknown; fetch: typeof fetch };
export type WepCamera = { id: string; name: string; state: string; active: boolean; model: string;
  recordedFrom: string | null; recordedTo: string | null; motion: { start: string; end: string }[] };
export type WepMedia = { bytes: Uint8Array; type: string; meta: Record<string, unknown> };
export type WepResult = { status: number; json?: Record<string, unknown>; media?: WepMedia };

const ACC_USER = 'avigilon_username', ACC_PASSWORDS = ['avigilon_password', 'avigilon_password_2', 'avigilon_password_3'];
const LIVE_MS = 6000, MAX_LIVE = 6e6, MAX_CLIP = 16e6, MAX_JPEG = 3e6, MAX_DAYS = 30;

/** Credentials, or null when anything is missing or not a bare value. Never returns why in terms of the value. */
export function wepCreds(readEnv: (n: string) => string | undefined): WepCreds | null {
  const p = wepConfigurationPresence(readEnv);
  if (!p.configured) return null;
  const get = (n: string) => (readEnv(n) ?? '').trim();
  const user = get(ACC_USER), passwords = ACC_PASSWORDS.map(get).filter((x, i, a) => !!x && a.indexOf(x) === i);
  if (!user || !passwords.length) return null;
  const integrationId = get(WEP_SECRET_NAMES.integrationId) || undefined;
  return { nonce: get(WEP_SECRET_NAMES.nonce), key: get(WEP_SECRET_NAMES.key), ...(integrationId ? { integrationId } : {}), user, passwords };
}

export const clampSeconds = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(30, Math.max(3, n)) : 8; };
/** A recorded start time: valid ISO, at least 30 s ago, within the last 30 days. */
export function parseAt(v: unknown, now = Date.now()): string | null {
  if (typeof v !== 'string' || v.length > 40) return null;
  const t = Date.parse(v);
  if (!Number.isFinite(t) || t > now - 30_000 || t < now - MAX_DAYS * 86400e3) return null;
  return new Date(t).toISOString();
}
/** fMP4 fragments (moof boxes) at the top level: 1 means a single picture came back. */
export function fragments(u: Uint8Array): number {
  let i = 0, n = 0;
  while (i + 8 <= u.length) { const sz = new DataView(u.buffer, u.byteOffset + i).getUint32(0); if (sz < 8) break;
    if (u[i + 4] === 0x6d && u[i + 5] === 0x6f && u[i + 6] === 0x6f && u[i + 7] === 0x66) n++; i += sz; }
  return n;
}
/** Reads a body up to a byte cap or a time cap, then stops it. Live streams never end by themselves. */
export async function readCapped(body: ReadableStream<Uint8Array> | null, maxBytes: number, maxMs: number): Promise<Uint8Array> {
  if (!body) return new Uint8Array(0);
  const rd = body.getReader(), parts: Uint8Array[] = [], t0 = Date.now(); let n = 0;
  try {
    while (n < maxBytes && Date.now() - t0 < maxMs) {
      const left = Math.max(1, maxMs - (Date.now() - t0));
      const x: any = await Promise.race([rd.read(), new Promise(r => setTimeout(() => r({ timeout: true }), Math.min(3000, left)))]);
      if (x.timeout || x.done) break;
      const v: Uint8Array = x.value.subarray(0, maxBytes - n); parts.push(v); n += v.length;
    }
  } finally { await rd.cancel().catch(() => {}); }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function token(c: WepCreds) {
  const p = await wepAuthorizationParts({ nonce: c.nonce, key: c.key, ...(c.integrationId ? { integrationId: c.integrationId } : {}) });
  return [p.nonce, p.timestamp, p.hex, ...(p.integrationId ? [p.integrationId] : [])].join(':');
}
const base = (conn: WepConn) => 'https://' + conn.host + '/mt/api/rest/v1';
function call(conn: WepConn, path: string, init: RequestInit & { signal?: AbortSignal } = {}, ms = 20000) {
  return conn.fetch(base(conn) + path, { ...init, redirect: 'error', cache: 'no-store', signal: init.signal ?? AbortSignal.timeout(ms), ...(conn.client ? { client: conn.client } : {}) } as RequestInit);
}

/** Signs in. At most one try per saved password, and only on to the next after a plain sign-in refusal. */
export async function wepLogin(conn: WepConn, c: WepCreds): Promise<{ session: string | null; reason: string }> {
  for (const password of c.passwords.slice(0, 2)) {
    const r = await call(conn, '/login', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: c.user, password, clientName: 'COS', authorizationToken: await token(c) }) });
    const j: any = await r.json().catch(() => null);
    const session = j?.status === 'success' && typeof j?.result?.session === 'string' ? j.result.session : '';
    if (r.ok && session) return { session, reason: 'ok' };
    const refused = r.status === 401 || r.status === 403 || /password|credential|user name|username|login failed/i.test(String(j?.message ?? ''));
    if (!refused) return { session: null, reason: 'The recorder did not accept the sign-in (' + r.status + ').' };
  }
  return { session: null, reason: 'The recorder refused the saved Avigilon sign-in.' };
}
export async function wepLogout(conn: WepConn, session: string) {
  try { const r = await call(conn, '/logout', { method: 'POST', headers: { 'content-type': 'application/json', 'x-avg-session': session }, body: JSON.stringify({ session }) }, 8000); await r.body?.cancel().catch(() => {}); } catch { /* */ }
}

const str = (v: unknown, n = 120) => typeof v === 'string' ? v.slice(0, n) : '';
async function getJson(conn: WepConn, session: string, path: string) {
  const r = await call(conn, path, { headers: { 'x-avg-session': session } });
  const j: any = await r.json().catch(() => null);
  return r.ok && j?.status === 'success' ? j.result : null;
}

export async function wepCameraList(conn: WepConn, session: string, now = Date.now()): Promise<WepCamera[] | null> {
  const res = await getJson(conn, session, '/cameras?verbosity=LOW');
  if (!res || !Array.isArray(res.cameras)) return null;
  const cams: WepCamera[] = res.cameras.slice(0, 16).filter((c: any) => typeof c?.id === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(c.id)).map((c: any) => ({
    id: c.id, name: str(c.name) || 'Camera', state: str(c.connectionState, 40) || 'UNKNOWN', active: c.active === true, model: str(c.model, 60),
    recordedFrom: null, recordedTo: null, motion: [] }));
  if (cams.length) {
    const start = new Date(now - 30 * 86400e3).toISOString(), end = new Date(now).toISOString();
    const q = cams.map(c => 'cameraIds=' + encodeURIComponent(c.id)).join('&');
    const tl = await getJson(conn, session, `/timeline?${q}&scope=1000_SECONDS&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`).catch(() => null);
    for (const t of Array.isArray(tl?.timelines) ? tl.timelines : []) {
      const cam = cams.find(c => c.id === t?.cameraId); if (!cam) continue;
      const rec = (Array.isArray(t.record) ? t.record : []).filter((x: any) => Number.isFinite(Date.parse(x?.start)) && Number.isFinite(Date.parse(x?.end)));
      if (rec.length) { cam.recordedFrom = rec[0].start; cam.recordedTo = rec[rec.length - 1].end; }
      cam.motion = (Array.isArray(t.motion) ? t.motion : []).filter((x: any) => Number.isFinite(Date.parse(x?.start)) && Date.parse(x.start) > now - 86400e3)
        .slice(-40).map((x: any) => ({ start: x.start, end: x.end }));
    }
  }
  return cams;
}

const EVENT_WORDS: [RegExp, string][] = [[/motion/i, 'Motion'], [/record/i, 'Recording'], [/analytic|object|classif/i, 'Analytics'],
  [/connect|disconnect/i, 'Connection'], [/tamper/i, 'Tamper'], [/input|output/i, 'Digital I/O'], [/alarm/i, 'Alarm']];
export function eventKind(e: any): string {
  const t = str(e?.type, 80) || str(e?.eventType, 80) || str(e?.topic, 80);
  if (t) return (EVENT_WORDS.find(([re]) => re.test(t))?.[1]) ?? t.replace(/_/g, ' ').toLowerCase().replace(/^./, s => s.toUpperCase());
  if (e?.recordTriggerParams) return 'Recording';
  const k = Object.keys(e ?? {}).join(' ');
  return (EVENT_WORDS.find(([re]) => re.test(k))?.[1]) ?? 'Event';
}

/** One card request. `camera` must be one this recorder lists in the same session. */
export async function wepRun(op: WepOp, args: { camera?: unknown; at?: unknown; seconds?: unknown }, conn: WepConn, creds: WepCreds, now = Date.now()): Promise<WepResult> {
  const { session, reason } = await wepLogin(conn, creds);
  if (!session) return { status: 502, json: { ok: false, error: reason } };
  try {
    const cams = await wepCameraList(conn, session, now);
    if (!cams) return { status: 502, json: { ok: false, error: 'The recorder did not list its cameras.' } };
    if (op === 'cameras') {
      const health = await call(conn, '/health').then(async r => r.ok ? (await r.text()).trim().slice(0, 20) : null).catch(() => null);
      return { status: 200, json: { ok: true, at: new Date(now).toISOString(), recorder: health, cameras: cams } };
    }
    if (op === 'events') {
      const srv = await getJson(conn, session, '/server/ids');
      const sid = Array.isArray(srv?.servers) && typeof srv.servers[0]?.id === 'string' ? srv.servers[0].id : '';
      if (!sid) return { status: 502, json: { ok: false, error: 'The recorder did not give its server id.' } };
      const from = new Date(now - 86400e3).toISOString(), to = new Date(now).toISOString();
      const res = await getJson(conn, session, `/events/search?queryType=TIME_RANGE&serverId=${encodeURIComponent(sid)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&limit=100`);
      if (!res) return { status: 502, json: { ok: false, error: 'The recorder did not answer the events search.' } };
      const names = new Map(cams.map(c => [c.id, c.name]));
      const events = (Array.isArray(res.events) ? res.events : []).filter((e: any) => Number.isFinite(Date.parse(e?.timestamp)))
        .map((e: any) => ({ at: new Date(Date.parse(e.timestamp)).toISOString(), camera: names.get(e.cameraId) ?? (e.cameraId ? 'Another camera' : 'Recorder'), kind: eventKind(e) }))
        .sort((a: any, b: any) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 60);
      return { status: 200, json: { ok: true, at: to, events } };
    }
    const cam = cams.find(c => c.id === args.camera);
    if (!cam) return { status: 400, json: { ok: false, error: 'That camera is not on this recorder.' } };
    const id = encodeURIComponent(cam.id), h = { 'x-avg-session': session };
    if (op === 'snapshot') {
      const r = await call(conn, `/media?cameraId=${id}&format=jpeg&t=live`, { headers: h });
      const u = r.ok ? await readCapped(r.body, MAX_JPEG, 15000) : new Uint8Array(0);
      if (!(u[0] === 0xff && u[1] === 0xd8)) return { status: 502, json: { ok: false, error: 'The recorder did not send a picture (' + r.status + ').' } };
      return { status: 200, media: { bytes: u, type: 'image/jpeg', meta: { camera: cam.name, at: new Date(now).toISOString() } } };
    }
    if (op === 'live') {
      const ac = new AbortController(), kill = setTimeout(() => ac.abort(), 15000);
      try {
        const r = await call(conn, `/media?cameraId=${id}&format=fmp4&t=live&quality=high`, { headers: h, signal: ac.signal });
        const u = r.ok ? await readCapped(r.body, MAX_LIVE, LIVE_MS) : new Uint8Array(0);
        if (u.length < 1000 || !fragments(u)) return { status: 502, json: { ok: false, error: 'The recorder did not send live video (' + r.status + ').' } };
        return { status: 200, media: { bytes: u, type: 'video/mp4', meta: { camera: cam.name, at: new Date(now).toISOString(), live: true, fragments: fragments(u) } } };
      } finally { clearTimeout(kill); ac.abort(); }
    }
    // clip: recorded video from `at` for `seconds`
    const at = parseAt(args.at, now);
    if (!at) return { status: 400, json: { ok: false, error: 'Pick a time in the last 30 days, at least a minute ago.' } };
    const seconds = clampSeconds(args.seconds);
    const r = await call(conn, `/media?cameraId=${id}&format=fmp4&t=${encodeURIComponent(at)}&range=PT${seconds}S&quality=high`, { headers: h }, 45000);
    const u = r.ok ? await readCapped(r.body, MAX_CLIP, 40000) : new Uint8Array(0);
    const n = fragments(u);
    if (u.length < 1000 || !n) return { status: 404, json: { ok: false, error: 'No recorded video came back for that time.' } };
    return { status: 200, media: { bytes: u, type: 'video/mp4', meta: { camera: cam.name, at, seconds, fragments: n, singlePicture: n === 1 } } };
  } finally { await wepLogout(conn, session); }
}
