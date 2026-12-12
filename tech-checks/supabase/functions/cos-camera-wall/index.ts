// cos-camera-wall: the video wall (James, 11 Dec 2026: "I want to be able to view the cameras last image on each camera.
// Is there a way to get a video wall and see what is up or down?" Chose: every 2 hours + on tap).
// READ-ONLY at the camera: RTSP DESCRIBE/SETUP/PLAY/TEARDOWN on the live sub stream, first key frame only, kept as a
// one-frame MP4 the browser shows as a still. (The stored COS camera login is a playback account: the camera refuses it
// the JPEG snapshot pages, checked 11 Dec 2026, so the picture comes from the live stream instead.)
// The camera login comes from get_camera_playback_secrets() on the server and is never returned.
// One picture per camera is kept (overwritten) in the private bucket camera-wall.
// Callers:
//   cron (x-camera-cron-secret) {action:'run'}               -> refresh up to 60 pictures older than ~2 hours
//   cron (x-camera-cron-secret) {action:'probe', camera_id}  -> one camera, with what was asked (for setup checks)
//   COS Owner / IT on their own sign-in {action:'read'}      -> every camera's last picture (1-hour links)
//   COS Owner / IT on their own sign-in {action:'snap', camera_id} -> a fresh picture now
import { createClient } from 'npm:@supabase/supabase-js@2';
import { pullClip, toMp4 } from './live.ts';
import { avcSize, hevcSize } from './sps.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const BUCKET = 'camera-wall';
const BATCH = 96, WORKERS = 8, BUDGET_MS = 80_000;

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

type Target = { camera_device_id: number; unit_key: string; camera: string; host: string; port: number; snap_path: string | null };
/* Plain words a tech can act on (James, 11 Dec 2026: "easy to understand so my tech can do it"). */
const plain = (e: unknown) => {
  const m = String((e as Error)?.message || e);
  if (/-> 401|auth failed/i.test(m)) return 'camera refused COS\'s password';
  if (/-> 4\d\d|-> 5\d\d/i.test(m)) return 'camera would not send video';
  if (/connection refused/i.test(m)) return 'video port closed on the router';
  if (/timed? ?out|abort|unreachable|connect|network|dns/i.test(m)) return 'camera did not answer (offline, or router down)';
  if (/stopped sending|closed the stream/i.test(m)) return 'camera stopped sending video';
  return m.slice(0, 200);
};
const isAuth = (m: string) => /-> 401|auth failed/i.test(m);

/* The stored login plus its spare passwords (get_camera_playback_secrets.alt_passwords): Rangers refuse the first one.
   One try each, so a camera never sees more than three wrong passwords a run. */
type Cred = { username: string; password: string; alt_passwords?: string[] | null };
const passwords = (c: Cred) => [c.password, ...(c.alt_passwords ?? [])].filter((x, i, a) => !!x && a.indexOf(x) === i);
async function takeOne(db: any, t: Target, c: Cred) {
  let row: Record<string, unknown> = {};
  for (const p of passwords(c)) {
    row = await takeWith(db, t, c.username, p);
    if (row.ok || !row.auth) break;
  }
  delete row.auth;
  return row;
}
async function takeWith(db: any, t: Target, u: string, p: string) {
  const row: Record<string, unknown> = { camera_device_id: t.camera_device_id, ok: false, error: null, bytes: null, snap_path: t.snap_path, auth: false };
  try {
    let lastErr = '';
    for (const path of [t.snap_path, '/media/video2', '/media/video1'].filter((x, i, a): x is string => !!x && a.indexOf(x) === i)) {
      // video port: 554 behind web port 80 (most Rangers), else the web port + 54 (1454 ...)
      const r = await pullClip(t.host, t.port === 80 ? 554 : t.port + 54, path, 0, 0, u, p, false, 12_000);
      if (!r.aus.length || !r.sps || !r.pps || (r.hevc && !r.vps)) { lastErr = r.stopReason; if (isAuth(r.stopReason)) break; if (/-> 4\d\d/.test(r.stopReason)) continue; break; }
      // the stream's own size: the SDP often has none, and guessing 1920x1080 drew small pictures in a green corner
      const [w, h] = (r.hevc ? hevcSize(r.sps) : avcSize(r.sps)) ?? [r.width, r.height];
      const mp4 = toMp4(r.aus, r.sps, r.pps, w, h, r.hevc ? r.vps : null);
      const { error } = await db.storage.from(BUCKET).upload(t.camera_device_id + '.mp4', new Blob([mp4], { type: 'video/mp4' }), { contentType: 'video/mp4', upsert: true, cacheControl: '60' });
      if (error) throw new Error('save: ' + error.message);
      Object.assign(row, { ok: true, bytes: mp4.length, snap_path: path });
      return row;
    }
    throw new Error(lastErr || 'no picture');
  } catch (e) { row.auth = isAuth(String((e as Error)?.message || e)); row.error = plain(e); }
  return row;
}

Deno.serve(async request => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply({ error: 'The video wall is unavailable.' }, 503);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  let body: Record<string, unknown> = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* */ }
  const action = String(body.action ?? '');
  const cred = async () => { const { data } = await db.rpc('get_camera_playback_secrets'); const c0 = Array.isArray(data) ? data[0] : data; return c0?.username ? c0 : null; };
  const one = async (id: number): Promise<Target | null> => {
    const { data } = await db.rpc('cos_wall_targets_v1', { p_limit: 1, p_camera: id });
    return (data ?? [])[0] ?? null;
  };

  const secret = request.headers.get('x-camera-cron-secret');
  if (secret) {
    const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: secret });
    if (valid !== true) return reply({ error: 'Forbidden' }, 403);
    const c0 = await cred(); if (!c0) return reply({ ok: false, error: 'no stored camera login' }, 503);
    if (action === 'probe') {
      const t = await one(Number(body.camera_id)); if (!t) return reply({ error: 'no camera' }, 404);
      const row = await takeOne(db, t, c0);
      await db.rpc('cos_wall_save_v1', { p_rows: [row] });
      return reply({ ok: true, row });
    }
    if (action === 'run') {
      const { data: targets, error } = await db.rpc('cos_wall_targets_v1', { p_limit: BATCH, p_camera: null });
      if (error) return reply({ ok: false, error: 'targets_failed' }, 502);
      const list = (targets ?? []) as Target[];
      const started = Date.now(), rows: any[] = [];
      let i = 0;
      let saved = 0;
      const flush = async () => { const part = rows.slice(saved); saved = rows.length; if (part.length) await db.rpc('cos_wall_save_v1', { p_rows: part }); };
      const worker = async () => { while (i < list.length && Date.now() - started < BUDGET_MS) { const t = list[i++]; rows.push(await takeOne(db, t, c0)); if (rows.length - saved >= 8) await flush(); } };
      await Promise.all(Array.from({ length: WORKERS }, worker));
      await flush();
      return reply({ ok: true, taken: rows.filter(r => r.ok).length, failed: rows.filter(r => !r.ok).length, ms: Date.now() - started });
    }
    return reply({ error: 'Invalid request' }, 400);
  }

  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply({ error: 'Sign in to COS to continue.' }, 401);
  let ok = false;
  try { ok = await ownerOrIt(token); } catch { return reply({ error: 'Your sign-in could not be checked.' }, 503); }
  if (!ok) return reply({ error: 'The video wall is for COS Owner and IT accounts.' }, 403);

  if (action === 'read') {
    const { data, error } = await db.rpc('cos_wall_read_v1');
    if (error) return reply({ error: 'The video wall is unavailable right now.' }, 503);
    const rows = (data ?? []) as any[];
    const withPic = rows.filter(r => r.taken_at).map(r => r.camera_device_id + '.mp4');
    const urls = new Map<string, string>();
    for (let k = 0; k < withPic.length; k += 200) {
      const { data: signed } = await db.storage.from(BUCKET).createSignedUrls(withPic.slice(k, k + 200), 3600);
      for (const s of signed ?? []) if (s.signedUrl && s.path) urls.set(s.path, s.signedUrl);
    }
    return reply({ cameras: rows.map(r => ({ id: r.camera_device_id, unit: r.unit_key, camera: r.camera, placement: r.placement, customer: r.customer,
      takenAt: r.taken_at, triedAt: r.tried_at, ok: r.ok, error: r.error, url: urls.get(r.camera_device_id + '.mp4') ?? null })) });
  }
  if (action === 'snap') {
    const t = await one(Number(body.camera_id)); if (!t) return reply({ error: 'The video wall works on Alibi cameras in COS only.' }, 404);
    const c0 = await cred(); if (!c0) return reply({ error: 'COS has no stored camera login.' }, 503);
    const row = await takeOne(db, t, c0);
    await db.rpc('cos_wall_save_v1', { p_rows: [row] });
    if (!row.ok) return reply({ error: 'No picture: ' + row.error + '.' }, 502);
    const { data: s } = await db.storage.from(BUCKET).createSignedUrl(t.camera_device_id + '.mp4', 3600);
    return reply({ id: t.camera_device_id, takenAt: new Date().toISOString(), url: s?.signedUrl ?? null });
  }
  return reply({ error: 'The request could not be read.' }, 400);
});
