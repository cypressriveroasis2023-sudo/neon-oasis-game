// cos-camera-wall: the video wall (James, 11 Dec 2026: "I want to be able to view the cameras last image on each camera.
// Is there a way to get a video wall and see what is up or down?" Chose: every 2 hours + on tap; hourly from 11 Dec 6:21 PM, "b").
// READ-ONLY at the camera: RTSP DESCRIBE/SETUP/PLAY/TEARDOWN on the live sub stream, first key frame only, kept as a
// one-frame MP4 the browser shows as a still. (The stored COS camera login is a playback account: the camera refuses it
// the JPEG snapshot pages, checked 11 Dec 2026, so the picture comes from the live stream instead.)
// The camera login comes from get_camera_playback_secrets() on the server and is never returned.
// One picture per camera is kept (overwritten) in the private bucket camera-wall.
// Recorders (ALI-NR*, web port 81) give their channel 1: 57 Spotters have only their recorder in COS (11 Dec 2026).
// Callers:
//   cron (x-camera-cron-secret) {action:'run'}               -> up to 96 pictures: online field cameras about hourly, others every 6 h
//   cron (x-camera-cron-secret) {action:'probe', camera_id}  -> one camera, with what was asked (for setup checks)
//   COS Owner / IT on their own sign-in {action:'read'}      -> every camera's last picture (1-hour links)
//   COS Owner / IT on their own sign-in {action:'snap', camera_id} -> a fresh picture now
//   COS Owner / IT on their own sign-in {action:'drops'}     -> the 30 s before each camera went offline (last 14 days)
// Before it went offline (James, 11 Dec 2026: "when the camera goes offline we can see the last 30 seconds"): each run
// also pulls up to 2 of those, once Star4Live reports the camera online again. The camera cannot be reached while it is
// offline; its SD card keeps the recording. Read only at the camera: the same replay the Camera Desk uses.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { pullClip, toMp4 } from './live.ts';
import { avcSize, hevcSize } from './sps.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const BUCKET = 'camera-wall';
const CLIPS = 'incident-review';
const BEFORE_S = 35, CLIP_S = 30;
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

// video port: 554 behind a low web port (80 on most Rangers, 81 on recorders), else the web port + 54 (1454 ...)
const rtspPort = (web: number) => web < 1000 ? 554 : web + 54;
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
    // A recorder's camera is not always on channel 1 (11 Dec 2026: SPOTTER 261 answered on 554 but channel 1 sent no
    // video). For a recorder, try its saved channel, then 1 to 4; the one that answers is saved and tried first next time.
    const recorder = !!t.snap_path && t.snap_path.startsWith('/unicast/c');
    const paths = recorder ? [t.snap_path, ...[1, 2, 3, 4].map(c => '/unicast/c' + c + '/s1/live')] : [t.snap_path, '/media/video2', '/media/video1'];
    for (const path of paths.filter((x, i, a): x is string => !!x && a.indexOf(x) === i)) {
      const r = await pullClip(t.host, rtspPort(t.port), path, 0, 0, u, p, false, 12_000);
      if (!r.aus.length || !r.sps || !r.pps || (r.hevc && !r.vps)) {
        lastErr = r.stopReason; if (isAuth(r.stopReason)) break; if (/-> 4\d\d/.test(r.stopReason)) continue;
        if (recorder && /stopped sending|closed the stream/i.test(r.stopReason)) continue;   // empty channel: try the next one
        break;
      }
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

type Drop = { id: number; camera_device_id: number; unit_key: string; camera: string; host: string; port: number; dropped_at: string };
/* The recording from 35 s to 5 s before the camera dropped (the last seconds are often not written before power goes). */
async function pullDrop(db: any, d: Drop, c: Cred) {
  const t = Math.floor(Date.parse(d.dropped_at) / 1000) - BEFORE_S;
  let last = '';
  for (const p of passwords(c)) {
    const r = await pullClip(d.host, rtspPort(d.port), '/media/record1', t, CLIP_S, c.username, p, false, 45_000);
    if (!r.aus.length || !r.sps || !r.pps || (r.hevc && !r.vps)) {
      last = r.stopReason;
      if (isAuth(last)) continue;
      // the camera answered but had nothing for that time: say so, do not try again
      if (/-> 4\d\d|-> 5\d\d|duration reached|time budget/i.test(last)) return { id: d.id, state: 'no_video', error: 'No recording on the card for that time' };
      return { id: d.id, state: 'failed', error: plain(last) };
    }
    const [w, h] = (r.hevc ? hevcSize(r.sps) : avcSize(r.sps)) ?? [r.width, r.height];
    const seconds = Math.round(((r.aus[r.aus.length - 1].ts - r.aus[0].ts) / 90000) * 10) / 10;
    const mp4 = toMp4(r.aus, r.sps, r.pps, w, h, r.hevc ? r.vps : null);
    r.aus.length = 0;
    const safe = (v: string) => String(v).replace(/[^A-Za-z0-9_.-]+/g, '_');
    const path = `drops/${safe(d.unit_key)}/${safe(d.camera)}/before_${t + BEFORE_S}.mp4`;
    const { error } = await db.storage.from(CLIPS).upload(path, new Blob([mp4], { type: 'video/mp4' }), { contentType: 'video/mp4', upsert: true });
    if (error) return { id: d.id, state: 'failed', error: 'save: ' + error.message };
    // also in the Camera Desk's saved clips for that unit
    await db.from('incident_review_clips').insert({ camera_device_id: d.camera_device_id, camera: d.camera, begin_unix: t, seconds, path, bytes: mp4.length,
      case_label: 'before-offline' }).then(() => {}, () => {});
    return { id: d.id, state: 'pulled', error: null, path, bytes: mp4.length, seconds };
  }
  return { id: d.id, state: 'failed', error: plain(last || 'no picture') };
}
async function runDrops(db: any, c: Cred, n: number) {
  const { data } = await db.rpc('cos_drop_clips_due_v1', { p_limit: n });
  const out: unknown[] = [];
  for (const d of (data ?? []) as Drop[]) {     // one at a time: a camera plays back one session
    let row: any;
    try { row = await pullDrop(db, d, c); } catch (e) { row = { id: d.id, state: 'failed', error: plain(e) }; }
    await db.rpc('cos_drop_clip_save_v1', { p_row: row });
    out.push({ camera: d.camera, state: row.state });
  }
  return out;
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
    if (action === 'drops') return reply({ ok: true, drops: await runDrops(db, c0, Number(body.n) || 2) });
    if (action === 'run') {
      const drops = runDrops(db, c0, 2).catch(() => []);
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
      return reply({ ok: true, taken: rows.filter(r => r.ok).length, failed: rows.filter(r => !r.ok).length, drops: await drops, ms: Date.now() - started });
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
  if (action === 'drops') {
    const { data, error } = await db.rpc('cos_drop_clips_read_v1');
    if (error) return reply({ error: 'The offline clips are unavailable right now.' }, 503);
    const rows = ((data ?? []) as any[]).map(r => r.cos_drop_clips_read_v1 ?? r);
    const paths = rows.filter(r => r.path).map(r => r.path);
    const urls = new Map<string, string>();
    for (let k = 0; k < paths.length; k += 100) {
      const { data: signed } = await db.storage.from(CLIPS).createSignedUrls(paths.slice(k, k + 100), 3600);
      for (const x of signed ?? []) if (x.signedUrl && x.path) urls.set(x.path, x.signedUrl);
    }
    return reply({ drops: rows.map(r => ({ id: r.id, cameraId: r.cameraId, unit: r.unit, camera: r.camera, droppedAt: r.droppedAt, backAt: r.backAt,
      state: r.state, error: r.error, seconds: r.seconds, url: r.path ? urls.get(r.path) ?? null : null })) });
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
