// cos-camera-recheck: the camera card's own check (James, 16 Dec 2026: "Why am I still seeing things offline when I
// can get to it from the web link on COS? There has to be a way to make this to where I can press a button and fix it.").
// The card's Online/Offline comes from Star4Live. A camera can be up and answering on its own web port while its
// Star4Live cloud link is down (Helios 015 Cam 001 since 14 Dec). Two jobs, Owner and IT only, their own sign-in:
//  - read: for every Star4Live camera, what Star4Live says and what COS's 15-minute port check found on that camera's
//    own port (1400, 1500 ...). Nothing is contacted.
//  - check {unit}: now, for each camera on that unit: open its web port, ask for its web page (no login, nothing sent
//    to the camera beyond that request), and ask Star4Live for that unit's cameras. Nothing is written anywhere.
// Runs from us-east-1 (the client asks for it), like the camera sweep: us-east-2 workers are refused by the AT&T range.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { crypto } from 'jsr:@std/crypto@1';
import { cameraChecks, publicHost, quickStatus, starBySerial, starQuery, unitKey, verdict, type Device, type Health } from './recheck.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const TCP_MS = 6000, HTTP_MS = 8000;
const DEVICE_COLUMNS = 'id,unit_key,device_name,public_ip,device_serial,source_status,source_last_seen_at,last_online_at,last_probe_online_at,monitoring_enabled,activation_state,source,source_metadata';

function headers(request: Request): Headers {
  const h = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  const origin = request.headers.get('Origin');
  if (origin && ORIGINS.has(origin)) {
    h.set('Access-Control-Allow-Origin', origin);
    h.set('Access-Control-Allow-Headers', 'authorization, content-type');
    h.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    h.set('Vary', 'Origin');
  }
  return h;
}
const reply = (request: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });

/** Owner and IT only, active, not archived. */
async function ownerOrIt(token: string): Promise<boolean> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return false;
  const u = await user.json();
  if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return false;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,role,active,archived_at&user_id=eq.' + u.id + '&limit=1',
    { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return false;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  return !!p && p.user_id === u.id && !p.archived_at && p.active === true && (p.role === 'owner' || p.role === 'it');
}

async function tcp(host: string, port: number): Promise<{ ok: boolean; ms: number | null; error?: string }> {
  const t = Date.now(), controller = new AbortController();
  let timer: number | undefined;
  try {
    const connect = Deno.connect({ hostname: host, port, signal: controller.signal });
    const conn = await Promise.race([connect, new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, TCP_MS); })]);
    try { conn.close(); } catch { /* already closed */ }
    return { ok: true, ms: Date.now() - t };
  } catch (e) {
    const m = String((e as Error)?.message || e).toLowerCase();
    return { ok: false, ms: null, error: m.includes('refused') ? 'refused' : m.includes('timeout') || m.includes('abort') ? 'timeout' : 'unreachable' };
  } finally { if (timer) clearTimeout(timer); }
}

/** The camera's own web page, the one the card's Web link opens. Only the answer's status is kept. */
async function web(host: string, port: number): Promise<number | null> {
  try {
    const r = await fetch(`http://${host}:${port}/`, { redirect: 'manual', signal: AbortSignal.timeout(HTTP_MS) });
    try { await r.body?.cancel(); } catch { /* nothing to read */ }
    return r.status;
  } catch { return null; }
}

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
const md5 = async (s: string) => hex(await crypto.subtle.digest('MD5', new TextEncoder().encode(s)));
async function post(url: string, data: unknown, token?: string) {
  const h: Record<string, string> = { 'content-type': 'application/json;charset=UTF-8', accept: 'application/json' };
  if (token) h.authorization = token;
  const r = await fetch(url, { method: 'POST', headers: h, body: JSON.stringify(data), signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Star4Live HTTP ' + r.status);
  if (j?.code !== undefined && j?.code !== null && ![0, 200, '0', '200'].includes(j.code)) throw new Error('Star4Live code ' + j.code);
  return j;
}

async function starLogin(): Promise<{ base: string; token: string }> {
  const username = Deno.env.get('vigilant_username') || Deno.env.get('VIGILANT_USERNAME');
  const password = Deno.env.get('vigilant_password') || Deno.env.get('VIGILANT_PASSWORD');
  if (!username || !password) throw new Error('Star4Live sign-in is not set up');
  const found = await post('https://www.star4live.com/openapi/user/account/server/getbyloginname', { loginName: username });
  const host = found?.data?.serverHost || found?.data?.server || found?.data?.host || 'os.star4live.com';
  const base = String(host).startsWith('http') ? String(host) : `https://${host}`;
  const h = await md5(password), pwd = await md5(h + h.slice(0, 8));
  const hardId = (await md5(navigator.userAgent)) + navigator.userAgent;
  const tok = await post(`${base}/openapi/user/account/token/get`, { clientId: '', clientName: 'ucs-bs', hardId, password: pwd, passwordVersion: 1, platform: navigator.platform || 'Supabase Edge', username });
  const token = tok?.data?.token || tok?.data?.accessToken || tok?.data?.authorization;
  if (!token) throw new Error('Star4Live gave no sign-in');
  return { base, token };
}

/** Star4Live's resource list: one unit's (query) or the whole account's (no query). Read only. */
async function starList(login: { base: string; token: string }, query: string | null, maxPages: number): Promise<{ resources: any[]; complete: boolean }> {
  const out: any[] = [], serials = new Set<string>();
  for (let pageStart = 0; pageStart < maxPages; pageStart++) {
    const res = await post(`${login.base}/openapi/user/organization/sub/resource/list`, { organizationId: '283838', ...(query ? { deviceName: query } : {}), pageSize: 100, pageStart, agentStr: 0, userMode: 0 }, login.token);
    const list = res?.data?.resourceList;
    if (!Array.isArray(list)) throw new Error('Star4Live gave no list');
    let added = 0;
    for (const v of list) { const k = String(v?.deviceSerial || v?.deviceName || ''); if (k && !serials.has(k)) { serials.add(k); out.push(v); added++; } }
    if (list.length < 100) { const total = Number(res?.data?.total); return { resources: out, complete: !Number.isFinite(total) || total === out.length }; }
    if (!added) return { resources: out, complete: false };
  }
  return { resources: out, complete: false };
}

async function readDevices(db: any, unit?: string): Promise<{ devices: Device[]; health: Health[] }> {
  let q = db.from('camera_devices').select(DEVICE_COLUMNS).eq('source', 'vigilant_control_center').limit(2000);
  if (unit) q = q.eq('unit_key', unit);
  const { data: devices, error } = await q;
  if (error) throw error;
  const ids = (devices || []).map((d: Device) => d.id);
  const health: Health[] = [];
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error: he } = await db.from('camera_health_current').select('camera_device_id,checked_at,port_status').in('camera_device_id', ids.slice(i, i + 300));
    if (he) throw he;
    health.push(...(data || []));
  }
  return { devices: devices || [], health };
}

/**
 * Every 5 minutes between the full Star4Live syncs: read the account's resource list (about 5 Star4Live calls, the
 * full sync makes about 345) and bring each matched camera's Star4Live status up to date. Matching, site names and
 * everything else stay with the full sync. A partial list writes nothing.
 */
async function quickStarPass(db: any) {
  const login = await starLogin();
  const { resources, complete } = await starList(login, null, 20);
  if (!complete || !resources.length) return { ok: false, error: 'Star4Live list was not complete; nothing written.', resources: resources.length };
  const { data: devices, error } = await db.from('camera_devices').select('id,device_serial,source_status,source_metadata').eq('source', 'vigilant_control_center').limit(2000);
  if (error) throw error;
  const plan = quickStatus(devices || [], resources), now = new Date().toISOString();
  for (let i = 0; i < plan.online.length; i += 200) {
    const { error: e } = await db.from('camera_devices').update({ vigilant_status: 'Online', source_status: 'online', source_last_seen_at: now, last_online_at: now }).in('id', plan.online.slice(i, i + 200));
    if (e) throw e;
  }
  for (let i = 0; i < plan.offline.length; i += 200) {
    const { error: e } = await db.from('camera_devices').update({ vigilant_status: 'Offline', source_status: 'offline', source_last_seen_at: now }).in('id', plan.offline.slice(i, i + 200));
    if (e) throw e;
  }
  return { ok: true, at: now, resources: resources.length, online: plan.online.length, offline: plan.offline.length, skipped: plan.skipped, changed: plan.changed };
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply(request, { error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply(request, { error: 'Camera checks are unavailable.' }, 503);
  let body: Record<string, unknown> = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* checked below */ }
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  // The quick Star4Live pass, from the timer only (the scheduler secret, as the camera sweep).
  const secret = request.headers.get('x-camera-cron-secret');
  if (secret) {
    const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: secret });
    if (valid !== true) return reply(request, { error: 'Forbidden' }, 403);
    if (body.action !== 'star') return reply(request, { error: 'The request could not be read.' }, 400);
    try { return reply(request, await quickStarPass(db)); }
    catch (e) { return reply(request, { ok: false, error: String((e as Error)?.message || e).slice(0, 200) }, 502); }
  }

  if (body.action !== 'read' && body.action !== 'check') return reply(request, { error: 'The request could not be read.' }, 400);

  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply(request, { error: 'Sign in to COS to continue.' }, 401);
  let ok = false;
  try { ok = await ownerOrIt(token); } catch { return reply(request, { error: 'Your sign-in could not be checked.' }, 503); }
  if (!ok) return reply(request, { error: 'Camera checks are for COS Owner and IT accounts.' }, 403);

  if (body.action === 'read') {
    try {
      const { devices, health } = await readDevices(db);
      return reply(request, { cameras: cameraChecks(devices, health) });
    } catch { return reply(request, { error: 'Camera checks are unavailable right now.' }, 503); }
  }

  const unit = unitKey(body.unit);
  if (!unit) return reply(request, { error: 'Pick a unit to check.' }, 400);
  let list: ReturnType<typeof cameraChecks>, serials = new Map<number, string>();
  try {
    const { devices, health } = await readDevices(db, unit);
    list = cameraChecks(devices, health);
    for (const d of devices) if (d.device_serial) serials.set(Number(d.id), String(d.device_serial));
  } catch { return reply(request, { error: 'This unit could not be read. Try again.' }, 503); }
  if (!list.length) return reply(request, { error: 'COS has no camera address for this unit to check.' }, 409);
  if (list.some(c => !publicHost(c.ip))) return reply(request, { error: 'This unit has no public address to check.' }, 409);

  const checkedAt = new Date().toISOString();
  const [direct, starAnswer] = await Promise.all([
    Promise.all(list.map(async c => { const [t, w] = await Promise.all([tcp(c.ip, c.port), web(c.ip, c.port)]); return { t, w }; })),
    (async () => {
      const q = starQuery(unit);
      if (!q) return { ok: false as const, error: 'no unit number' };
      try { return { ok: true as const, map: starBySerial((await starList(await starLogin(), q, 5)).resources, [...serials.values()]) }; }
      catch (e) { return { ok: false as const, error: String((e as Error)?.message || e).slice(0, 120) }; }
    })(),
  ]);
  const cameras = list.map((c, i) => {
    const { t, w } = direct[i], s = serials.get(c.id);
    const starNow = starAnswer.ok && s ? starAnswer.map.get(s.trim().toLowerCase()) ?? 'unknown' : 'unknown';
    const starFinal = starNow !== 'unknown' ? starNow : c.star;
    return {
      id: c.id, name: c.name, port: c.port, open: t.ok, ms: t.ms, error: t.error ?? null, web: w,
      star: starFinal, starLive: starNow !== 'unknown', starOnlineAt: c.starOnlineAt,
      verdict: verdict(starFinal, t.ok, w),
    };
  });
  return reply(request, { ok: true, unit, checkedAt, starRead: starAnswer.ok, cameras });
});
