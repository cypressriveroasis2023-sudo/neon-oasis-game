// cos-camera-settings: the unit card's Camera settings (James, 13 Dec 2026: "the options for the cameras in the camera card
// ... toggle things on and off ... draw motion grid ... lights on, motion on, sound on and the plan schedules, in COS";
// "Yes" 8:36 AM CT; "make sure ... you get all the settings we need. ALL" 8:37 AM CT).
// COS Owner and IT only, checked on their own sign-in (verify_jwt off, as cos-camera-desk).
// Alibi cameras only (model ALI-*), never recorders (ALI-NR / ALI-HR). The camera login stays on the server.
// Actions:
//   read {camera_id}                -> every page in pages.ts, read live (GET only), plus the last changes made from COS
//   set  {camera_id, key, data}     -> one writable page: reads it, checks the new value has the camera's own shape,
//                                      PUTs it, reads it back, and logs before / sent / after with who did it
//                                      (public.cos_cam_setting_log_v1 -> app_private.camera_setting_changes).
//                                      Undo = set the logged "before" again.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { crypto } from 'jsr:@std/crypto@1';
import { CAM_PORTS, get, login, LOGIN } from './camera.ts';
import { BY_KEY, PAGES, sameShape } from './pages.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const INFO = '/LAPI/V1.0/System/DeviceInfo';
const CAPS = ['/LAPI/V1.0/Channel/0/Alarm/Capabilities', '/LAPI/V1.0/System/Capabilities'];
const READ_PATHS = new Set([INFO, ...CAPS, ...PAGES.map(p => p.path)]);
const WRITE_PATHS = new Set(PAGES.filter(p => p.write).map(p => p.path));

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

type Who = { id: string; email: string };
async function ownerOrIt(token: string): Promise<Who | null> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return null;
  const u = await user.json();
  if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return null;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,role,active,archived_at&user_id=eq.' + u.id + '&limit=1',
    { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return null;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  const ok = !!p && p.user_id === u.id && !p.archived_at && p.active === true && (p.role === 'owner' || p.role === 'it');
  return ok ? { id: u.id, email: typeof u.email === 'string' ? u.email.slice(0, 200) : '' } : null;
}

/** Only the login, the listed pages (GET) and the writable pages (PUT), only to this camera's address. */
function fence(host: string): typeof fetch {
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    if (u.protocol !== 'http:' || u.hostname !== host || !CAM_PORTS.includes(Number(u.port || 80))) return Promise.reject(new Error('blocked host'));
    const okPut = m === 'PUT' && (u.pathname === LOGIN || WRITE_PATHS.has(u.pathname));
    const okGet = m === 'GET' && READ_PATHS.has(u.pathname);
    if (!okPut && !okGet) return Promise.reject(new Error('blocked ' + m + ' ' + u.pathname));
    return fetch(input, init);
  }) as typeof fetch;
}

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
const md5 = async (s: string) => hex(await crypto.subtle.digest('MD5', new TextEncoder().encode(s)));
async function put(s: any, path: string, body: unknown) {
  const uri = s.key ? `${path}?randomKey=${encodeURIComponent(s.key)}` : path;
  s.nc++; const g = (k: string) => (s.ch.match(new RegExp(`${k}="?([^",]+)"?`, 'i')) || [])[1] || '';
  const realm = g('realm'), nonce = g('nonce'), qop = g('qop').split(',')[0], opaque = g('opaque');
  const nc = s.nc.toString(16).padStart(8, '0'), cn = hex(globalThis.crypto.getRandomValues(new Uint8Array(8)).buffer);
  const ha1 = await md5(`${s.u}:${realm}:${s.p}`), ha2 = await md5(`PUT:${uri}`);
  const r = qop ? await md5(`${ha1}:${nonce}:${nc}:${cn}:${qop}:${ha2}`) : await md5(`${ha1}:${nonce}:${ha2}`);
  let h = `Digest username="${s.u}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${r}"`;
  if (qop) h += `, qop=${qop}, nc=${nc}, cnonce="${cn}"`; if (opaque) h += `, opaque="${opaque}"`;
  const res = await s.f(s.base + uri, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: h }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const t = await res.text().catch(() => ''); let j: any = null; try { j = JSON.parse(t); } catch { /* */ }
  const resp = j?.Response ?? j;
  return { http: res.status, code: resp?.ResponseCode, text: String(resp?.ResponseString ?? t.slice(0, 120)) };
}

type Cam = { id: number; unit_key: string; device_name: string; device_model: string | null; activation_state: string | null };
const plainError = (e: unknown) => {
  const m = String((e as Error)?.message || e);
  if (/login refused|digest/i.test(m)) return 'The camera refused the stored COS login.';
  if (/refused|timed? ?out|abort|unreachable|connect/i.test(m)) return 'The camera did not answer. It may be offline or its router may be down.';
  return m.slice(0, 200);
};
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

Deno.serve(async request => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply({ error: 'Camera settings are unavailable.' }, 503);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply({ error: 'Sign in to COS to continue.' }, 401);
  let who: Who | null = null;
  try { who = await ownerOrIt(token); } catch { return reply({ error: 'Your sign-in could not be checked.' }, 503); }
  if (!who) return reply({ error: 'Camera settings are for COS Owner and IT accounts.' }, 403);

  let body: Record<string, unknown> = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* */ }
  const action = String(body.action ?? '');
  if (action !== 'read' && action !== 'set') return reply({ error: 'Unknown action.' }, 400);
  const id = Math.floor(Number(body.camera_id));
  if (!(id > 0) || id >= 1_000_000) return reply({ error: 'Pick a camera.' }, 400);
  const page = action === 'set' ? BY_KEY.get(String(body.key ?? '')) : null;
  if (action === 'set' && (!page || !page.write)) return reply({ error: 'That setting cannot be changed from COS.' }, 400);
  if (action === 'set' && JSON.stringify(body.data ?? null).length > 60_000) return reply({ error: 'That change is too big.' }, 400);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  const { data: c } = await db.from('camera_devices').select('id, unit_key, device_name, device_model, activation_state').eq('id', id).maybeSingle();
  const cam = c as Cam | null;
  if (!cam || !/^ALI-/i.test(String(cam.device_model ?? '')) || cam.activation_state === 'deactivated') return reply({ error: 'Settings work on Alibi cameras only.' }, 409);
  if (/^ALI-(NR|HR)/i.test(String(cam.device_model ?? ''))) return reply({ error: 'Recorders are not changed from COS.' }, 409);
  const { data: t } = await db.rpc('cos_wall_targets_v1', { p_limit: 1, p_camera: id });
  const tg = (t ?? [])[0];
  if (!tg?.host || !CAM_PORTS.includes(Number(tg.port))) return reply({ error: 'COS has no address for this camera right now (offline or in the shop).' }, 409);

  const { data: cred } = await db.rpc('get_camera_playback_secrets');
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if (!c0?.username) return reply({ error: 'COS has no stored camera login.' }, 503);
  const passwords = [c0.password, ...((c0.alt_passwords ?? []) as string[])].filter((x, i, a) => !!x && a.indexOf(x) === i);
  const f = fence(tg.host);
  let s: any = null;
  try {
    let last: unknown = null;
    for (const pw of passwords) {
      try { s = await login(f, tg.host, Number(tg.port), c0.username, pw); break; }
      catch (e) { last = e; if (!/login refused/i.test(String((e as Error)?.message || e))) break; }
    }
    if (!s) throw last ?? new Error('login refused');
  } catch (e) { return reply({ error: plainError(e) }, 502); }

  const recent = async () => (await db.rpc('cos_cam_setting_recent_v1', { p_camera: id, p_limit: 12 })).data ?? [];
  const read = async (path: string) => { const r = await get(s, path); return r.json?.ResponseCode === 0 ? (r.json.Data ?? null) : undefined; };

  if (action === 'read') {
    try {
      const values: Record<string, unknown> = {};
      // one at a time: the camera's digest login counts requests in order and may refuse ones that arrive out of order
      for (const p of PAGES) { try { const v = await read(p.path); if (v !== undefined) values[p.key] = v; } catch { /* skipped */ } }
      const info = await read(INFO).catch(() => undefined), ac = await read(CAPS[0]).catch(() => undefined), sc = await read(CAPS[1]).catch(() => undefined);
      const I: any = info ?? {}, A: any = ac ?? {}, S: any = sc ?? {};
      return reply({
        camera: cam.device_name, unit: cam.unit_key, model: I.DeviceModel ?? cam.device_model, firmware: I.FirmwareVersion ?? null,
        pages: PAGES.filter(p => p.key in values).map(p => ({ key: p.key, group: p.group, label: p.label, write: p.write, watchful: !!p.watchful, data: values[p.key] })),
        supports: {
          grid: [Number(A?.MotionDetection?.BlockWidth ?? 0), Number(A?.MotionDetection?.BlockHeight ?? 0)],
          areas: Number(A?.MotionDetection?.RectangleAreaNum ?? 0),
          light: Number(S?.LightCtrlNum ?? 0) > 0 || Number(S?.IsSupportedLightAlarm) === 1,
          sound: Number(S?.IsSupportedAudioAlarm) === 1,
          talk: Number(S?.SupportTalkback) === 1,
        },
        recent: await recent(),
      });
    } catch (e) { return reply({ error: plainError(e) }, 502); }
  }

  // action === 'set'
  try {
    const before = await read(page!.path);
    if (before === undefined || before === null) return reply({ error: 'The camera would not show this setting, so nothing was changed.' }, 502);
    const shape = sameShape(before, body.data);
    if (shape) return reply({ error: 'That change does not fit this camera (' + shape + '). Nothing was changed.' }, 400);
    if (sameJson(before, body.data)) return reply({ ok: true, unchanged: true, data: before, recent: await recent() });
    const w = await put(s, page!.path, body.data);
    const after = await read(page!.path).catch(() => undefined);
    const ok = w.http === 200 && w.code === 0;
    await db.rpc('cos_cam_setting_log_v1', { p: { camera_device_id: id, unit_key: cam.unit_key, camera: cam.device_name, setting: page!.key,
      before, sent: body.data, after: after ?? null, ok, answer: w.text, by_user: who.id, by_email: who.email } });
    if (!ok) return reply({ error: 'The camera did not take the change (' + w.text + '). It still has its old setting.', data: after ?? before, recent: await recent() }, 502);
    return reply({ ok: true, data: after ?? body.data, before, matches: after !== undefined && sameJson(after, body.data), recent: await recent() });
  } catch (e) { return reply({ error: plainError(e) }, 502); }
});
