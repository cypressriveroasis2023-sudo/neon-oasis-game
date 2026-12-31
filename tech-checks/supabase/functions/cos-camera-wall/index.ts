// cos-camera-wall: the video wall (James, 11 Dec 2026: "I want to be able to view the cameras last image on each camera.
// Is there a way to get a video wall and see what is up or down?" 15-minute Field pictures and selected camera refresh, 18 Dec).
// READ-ONLY at the camera: RTSP DESCRIBE/SETUP/PLAY/TEARDOWN on the live sub stream, first key frame only, kept as a
// one-frame MP4 the browser shows as a still. (The stored COS camera login is a playback account: the camera refuses it
// the JPEG snapshot pages, checked 11 Dec 2026, so the picture comes from the live stream instead.)
// The camera login comes from get_camera_playback_secrets() on the server and is never returned.
// One picture per camera is kept (overwritten) in the private bucket camera-wall.
// Recorders (ALI-NR*, web port 81) give their channel 1: 57 Spotters have only their recorder in COS (11 Dec 2026).
// Callers:
//   cron (x-camera-cron-secret) {action:'rotate'}            -> a small group of due Field cameras
//   legacy (x-camera-cron-secret) {action:'run'}               -> up to 200 pictures: online field cameras about every 30 min, others every 6 h
//   cron (x-camera-cron-secret) {action:'probe', camera_id}  -> one camera, with what was asked (for setup checks)
//   COS Owner / IT on their own sign-in {action:'read'}      -> every camera's last picture (1-hour links)
//   COS Owner / IT on their own sign-in {action:'snap', camera_id} -> a fresh picture now
//   COS Owner / IT on their own sign-in {action:'drops'}     -> the 30 s before each camera went offline (last 14 days)
//   COS Owner / IT on their own sign-in {action:'thumb', camera_id, taken_at, jpeg} -> keeps the JPEG a phone made from a
//     picture, as thumbs/<id>-<taken_at seconds>.jpg, so the next phone shows it at once (James, 13 Dec 2026: the wall
//     "shows slowly ... I need this to be super fast"). read hands it out as `thumb` while it matches the picture.
//   COS Owner / IT on their own sign-in {action:'recons'}    -> each Recon detector's newest picture (James, 13 Dec 2026: "For
//     the recons ... can't you just use that pic ... for my wall?"). Recons send a Routine Check photo to the Reconeyez
//     webhook, which already keeps it in the private event archive; nothing new is kept here.
//   COS Owner / IT on their own sign-in {action:'recon_pic', event_id} -> that picture as image/jpeg
//   cron (x-camera-cron-secret) {action:'avigilon'}           -> a new still picture of each camera of every online Sniper
//     and CAM V (James, 15 Dec 2026: "make a work around to get it"); see avigilon.ts
//   cron (x-camera-cron-secret) {action:'watchful'}           -> a Sniper or CAM V with no direct picture in 3 h gets its
//     cameras' newest Watchful alarm picture (James, 15 Dec 2026: "Fallback only"); READ ONLY in Watchful; see watchful.ts
//   COS Owner / IT on their own sign-in {action:'avigs'}      -> those pictures (1-hour links), one per camera
//   COS Owner / IT on their own sign-in {action:'avsnap', device, port} -> a fresh picture now from one Sniper or CAM V camera
// Before it went offline (James, 11 Dec 2026: "when the camera goes offline we can see the last 30 seconds"): each run
// also pulls up to 2 of those, once Star4Live reports the camera online again (18 Dec 2026: in three 10-second pieces, each
// in its own call {action:'drop_piece'} and saved as it finishes). The camera cannot be reached while it is
// offline; its SD card keeps the recording. Read only at the camera: the same replay the Camera Desk uses.
import { cardClaim, rotate } from './rotation.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { pullClip, toMp4 } from './live.ts';
import { avcSize, hevcSize } from './sps.ts';
import { reconPicture, reconWall } from './recon.ts';
import { avigilonRun, avigilonSnap, avigilonWallAll, avigilonCoverage } from './avigilon.ts';
import { wepReadiness } from './wepAuthorization.ts';
import { parseWepPilotKey, resolveWepTarget, wepPreflightReceipt } from './wepPilot.ts';
import { wepTrustAll, wepHttpClient } from './wepTls.ts';
import { readCsr, makeCa, importCaKey, signRecorder } from './wepCert.ts';
import { WEP_OPS, wepCreds, wepPilotUnit, wepRun, type WepOp } from './wepClient.ts';
import { adminLogin, factoryName, onFactory, switchBody } from './wepFactory.ts';
import { readPeerCert, certInfo, toPem, sha256, tryPinned } from './wepFactoryCert.ts';
import { wepHealthRow } from './wepSweep.ts';
import { pinnedFetch, cleanPin, PinnedTlsError } from './wepPinned.ts';
import type { WepConn } from './wepClient.ts';
import { watchfulRun, watchfulWall } from './watchful.ts';
// Recorder replay: the Camera Desk's own puller and MP4 writer, which handle a recorder's jumping frame clock
// (24 Dec 2026: the camera puller saved Spotter 261 with 6-hour pieces and refused Spotter 315 for a step back in time).
import { pullClip as deskPull, toMp4 as deskMp4 } from '../cos-camera-desk/clip.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const BUCKET = 'camera-wall';
const CLIPS = 'incident-review';
const BEFORE_S = 35, CLIP_S = 30;
const BATCH = 200, WORKERS = 8, BUDGET_MS = 80_000;   // 11 Dec 2026: about every 30 min per online camera (was 96); 12 at once ran out of memory

function headers(request: Request): Headers {
  const h = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  const origin = request.headers.get('Origin');
  if (origin && ORIGINS.has(origin)) {
    h.set('Access-Control-Allow-Origin', origin);
    h.set('Access-Control-Allow-Headers', 'authorization, content-type');
    h.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    h.set('Access-Control-Expose-Headers', 'x-wep');
    h.set('Vary', 'Origin');
  }
  return h;
}
async function ownerOrIt(token: string): Promise<string | false> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return false;
  const u = await user.json();
  if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return false;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,role,active,archived_at&user_id=eq.' + u.id + '&limit=1',
    { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return false;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  return !!p && p.user_id === u.id && !p.archived_at && p.active === true && (p.role === 'owner' || p.role === 'it') ? String(p.user_id) : false;
}

/* A fetch client for a recorder's Web Endpoint that trusts only the COS WEP certificates (built in, and the CA kept on the
   server for recorders COS signs itself). Null when none can be used. */
async function wepClientFor(db: any): Promise<unknown | null> {
  let extra: string[] = [];
  try { const { data } = await db.rpc('cos_wep_ca_v1'); extra = Array.isArray(data) ? data.map((r: any) => String(r.cert_pem ?? '')) : []; } catch { extra = []; }
  const { trust } = await wepTrustAll(n => Deno.env.get(n), extra);
  return wepHttpClient(trust, Deno as unknown as { createHttpClient?: (o: { caCerts: string[] }) => unknown });
}

/* The connection for one recorder (James, 31 Dec 2026 4:25 PM CT). When COS has the recorder's own factory certificate on
   file (wep_pin), it is reached over wepPinned.ts: only that exact certificate, with proof of its key. Otherwise the
   COS-signed route as before. Never both, and never an unchecked connection. */
async function wepPinOf(db: any, unitKey: string): Promise<string> {
  try { const { data } = await db.rpc('cos_wep_pin_v1', { p_unit: unitKey }); return cleanPin(typeof data === 'string' ? data : ''); } catch { return ''; }
}
async function wepConnFor(db: any, unitKey: string, host: string): Promise<WepConn | null> {
  const pin = await wepPinOf(db, unitKey);
  if (pin) return { host, client: null, fetch: pinnedFetch(pin) };
  const client = await wepClientFor(db);
  return client ? { host, client, fetch } : null;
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
/* Ways in to a camera, in order (15 Dec 2026, James: "I know COS can't fix it but you can ... Fix it for me"):
   1. its video port (554, or the web port + 54), as before;
   2. its own web port, through the camera's RTSP-over-HTTP tunnel, for a router that forwards the web port but not the
      video port (SS018_1, SS263_2: tested 15 Dec 2026, a picture each);
   3. the standard 554, only on a unit with this one camera in COS, so it can never be another camera's picture (Ranger 008:
      COS has web port 1400, but its router forwards the standard ports; tested 15 Dec 2026).
   The next way is tried only when the router refuses the connection, so a camera that is offline costs no more time. */
type Route = { port: number; tunnel: boolean };
const routes = (t: Target, alone: boolean): Route[] => {
  const v = rtspPort(t.port), out: Route[] = [{ port: v, tunnel: false }];
  if (t.port !== v) out.push({ port: t.port, tunnel: true });
  if (alone && v !== 554) out.push({ port: 554, tunnel: false });
  return out;
};
const refused = (m: string) => /connection refused|no route to host|tunnel refused/i.test(m);
/** Units with exactly one Wall camera in COS (way 3 above is used only there). */
async function loneUnits(db: any): Promise<Set<string>> {
  const { data } = await db.from('camera_devices').select('unit_key').ilike('device_model', 'ALI-%').not('unit_key', 'is', null)
    .or('activation_state.is.null,activation_state.neq.deactivated').limit(5000);
  const n = new Map<string, number>();
  for (const r of (data ?? []) as { unit_key: string }[]) n.set(r.unit_key, (n.get(r.unit_key) ?? 0) + 1);
  return new Set([...n].filter(([, k]) => k === 1).map(([u]) => u));
}
async function takeOne(db: any, t: Target, c: Cred, alone = false) {
  let row: Record<string, unknown> = {};
  for (const r of routes(t, alone)) {
    for (const p of passwords(c)) {
      row = await takeWith(db, t, c.username, p, r);
      if (row.ok || !row.auth) break;
    }
    if (row.ok || !refused(String(row.raw ?? ''))) break;
  }
  delete row.auth; delete row.raw;
  return row;
}
async function takeWith(db: any, t: Target, u: string, p: string, route: Route = { port: rtspPort(t.port), tunnel: false }) {
  const row: Record<string, unknown> = { camera_device_id: t.camera_device_id, ok: false, error: null, bytes: null, snap_path: t.snap_path, auth: false, raw: '' };
  try {
    let lastErr = '';
    // 12 Dec 2026 (James: "Find a way to get me results"): a stream that opens and then stops sending is tried on the
    // next stream too, ending with the smallest one (352x288), since some units only get video through when it is small.
    for (const path of [t.snap_path, '/media/video2', '/media/video1', '/media/video3'].filter((x, i, a): x is string => !!x && a.indexOf(x) === i)) {
      const r = await pullClip(t.host, route.port, path, 0, 0, u, p, false, 12_000, { tunnel: route.tunnel });
      if (!r.aus.length || !r.sps || !r.pps || (r.hevc && !r.vps)) { lastErr = r.stopReason; if (isAuth(r.stopReason)) break; if (/-> 4\d\d|stopped sending/.test(r.stopReason)) continue; break; }
      // the stream's own size: the SDP often has none, and guessing 1920x1080 drew small pictures in a green corner
      const [w, h] = (r.hevc ? hevcSize(r.sps) : avcSize(r.sps)) ?? [r.width, r.height];
      const mp4 = toMp4(r.aus, r.sps, r.pps, w, h, r.hevc ? r.vps : null);
      const { error } = await db.storage.from(BUCKET).upload(t.camera_device_id + '.mp4', new Blob([mp4], { type: 'video/mp4' }), { contentType: 'video/mp4', upsert: true, cacheControl: '60' });
      if (error) throw new Error('save: ' + error.message);
      Object.assign(row, { ok: true, bytes: mp4.length, snap_path: path });
      return row;
    }
    throw new Error(lastErr || 'no picture');
  } catch (e) { const m = String((e as Error)?.message || e); row.auth = isAuth(m); row.raw = m; row.error = plain(e); }
  return row;
}

/* Before it went offline, in three 10-second pieces (James, 18 Dec 2026: "Fix and put it live"). One 30 s pull ran the
   function out of CPU time (HTTP 546 about 23 s in) before it could save, so every try was lost and the clip gave up after 3.
   Now each piece is pulled in its own call of this function and saved as soon as it is done; the cron call only hands the
   pieces out, one at a time (a camera plays back one session, and the video comes over the unit's cellular router). */
const PIECE_S = 10, PIECES = 3, DROPS_BUDGET_MS = 100_000;
type Drop = { id: number; camera_device_id: number; unit_key: string; camera: string; host: string; port: number; dropped_at: string; piece: number; pw?: number; ch?: number };
/* A recorder (ALI-NR…, the Spotter NR040F) has no /media/record1: asked for it, it answers 401, which read as "refused COS's
   password" on every Spotter drop from 18 to 24 Dec 2026 while the same login gave live pictures (James, 24 Dec 2026: "the user and
   password are working ... i just logged in to it 196"). A recorder plays back one channel by its replay address, as the nightly
   SD check and the Camera Desk already do: /c<channel>/b<begin>/e<end>/replay/. The channel is the one the Wall shows. */
const replayOf = (d: Drop, t: number) => d.ch ? { path: '/c' + d.ch + '/b' + t + '/e' + (t + PIECE_S) + '/replay/', at: 0 } : { path: '/media/record1', at: t };
/* A recorder piece's length as the MP4 plays it: the Camera Desk writer turns a frame gap over 2 s or a step back into the
   usual frame gap; the length counts the gaps the same way, plus the last frame. */
const frameSpan = (aus: { ts: number }[]) => {
  const all = aus.slice(1).map((a, i) => a.ts - aus[i].ts), ok = (g: number) => g > 0 && g <= 180000;
  const gaps = all.filter(ok).sort((x, y) => x - y), usual = gaps.length ? gaps[gaps.length >> 1] : 3600;
  return Math.round((all.reduce((n, g) => n + (ok(g) ? g : usual), usual) / 90000) * 10) / 10;
};
const channelOf = (snap: string | null | undefined) => Math.min(32, Math.max(1, Number((/\/c(\d+)\//.exec(snap ?? '') ?? [])[1]) || 1));
/* One piece of the recording from 35 s to 5 s before the camera dropped (the last seconds are often not written before
   power goes): piece 1 is 35 to 25 s before, piece 2 25 to 15 s, piece 3 15 to 5 s. */
async function pullPiece(db: any, d: Drop, c: Cred) {
  const t0 = Math.floor(Date.parse(d.dropped_at) / 1000) - BEFORE_S, t = t0 + (d.piece - 1) * PIECE_S;
  const all = passwords(c), first = Number.isInteger(d.pw) && d.pw! >= 0 && d.pw! < all.length ? d.pw! : 0;
  const order = [first, ...all.map((_, i) => i).filter(i => i !== first)];
  let last = '';
  for (const k of order) {
    const rp = replayOf(d, t);
    const r: any = d.ch ? await deskPull(d.host, rtspPort(d.port), rp.path, t, PIECE_S, c.username, all[k], false, 30_000, true, 8000)
      : await pullClip(d.host, rtspPort(d.port), rp.path, rp.at, PIECE_S, c.username, all[k], false, 30_000);
    if (!r.aus.length || !r.sps || !r.pps || (r.hevc && !r.vps)) {
      last = r.stopReason;
      if (isAuth(last)) continue;
      // the camera answered but had nothing for that time: say so, do not try again
      if (/-> 4\d\d|-> 5\d\d|duration reached|time budget/i.test(last)) return { id: d.id, piece: d.piece, state: 'no_video', error: 'No recording on the card for that time' };
      return { id: d.id, piece: d.piece, state: 'failed', error: plain(last) };
    }
    const [w, h] = (r.hevc ? hevcSize(r.sps) : avcSize(r.sps)) ?? [r.width, r.height];
    const mp4: Uint8Array | Blob = d.ch ? deskMp4(r.aus, r.sps, r.pps, w, h, r.hevc ? r.vps : null, !!r.avcExtensions)
      : toMp4(r.aus, r.sps, r.pps, w, h, r.hevc ? r.vps : null);
    // after deskMp4: it drops recorder metadata frames and leaves each frame's fixed time in place
    const seconds = d.ch ? frameSpan(r.aus) : Math.round(((r.aus[r.aus.length - 1].ts - r.aus[0].ts) / 90000) * 10) / 10;
    r.aus.length = 0;
    const size = mp4 instanceof Blob ? mp4.size : mp4.length;
    const safe = (v: string) => String(v).replace(/[^A-Za-z0-9_.-]+/g, '_');
    const path = `drops/${safe(d.unit_key)}/${safe(d.camera)}/before_${t0 + BEFORE_S}_p${d.piece}.mp4`;
    const { error } = await db.storage.from(CLIPS).upload(path, mp4 instanceof Blob ? mp4 : new Blob([mp4 as BlobPart], { type: 'video/mp4' }), { contentType: 'video/mp4', upsert: true });
    if (error) return { id: d.id, piece: d.piece, state: 'failed', error: 'save: ' + error.message };
    // also in the Camera Desk's saved clips for that unit
    await db.from('incident_review_clips').insert({ camera_device_id: d.camera_device_id, camera: d.camera, begin_unix: t, seconds, path, bytes: size,
      case_label: 'before-offline' }).then(() => {}, () => {});
    return { id: d.id, piece: d.piece, state: 'piece', error: null, path, bytes: size, seconds, pw: k };
  }
  return { id: d.id, piece: d.piece, state: 'failed', error: plain(last || 'no picture') };
}
/** The piece a cron call hands to its own call of this function (checked before anything is asked of a camera). */
function dropOf(v: any): Drop | null {
  if (!v || typeof v !== 'object') return null;
  const d = v as Drop;
  return Number.isSafeInteger(d.id) && d.id > 0 && Number.isSafeInteger(d.camera_device_id) && typeof d.unit_key === 'string' && typeof d.camera === 'string'
    && typeof d.host === 'string' && /^\d{1,3}(\.\d{1,3}){3}$/.test(d.host) && Number.isInteger(d.port) && d.port > 0 && d.port < 65536
    && Number.isInteger(d.piece) && d.piece >= 1 && d.piece <= PIECES && typeof d.dropped_at === 'string' && isFinite(Date.parse(d.dropped_at))
    && (d.ch == null || (Number.isInteger(d.ch) && d.ch >= 1 && d.ch <= 32)) ? d : null;
}
async function runDrops(db: any, n: number, secret: string) {
  const started = Date.now();
  const { data } = await db.rpc('cos_drop_clips_due_v2', { p_limit: n });
  const out: unknown[] = [];
  for (const d0 of (data ?? []) as Drop[]) {     // one camera at a time
    let d: Drop = { ...d0 }, state = 'waiting', got = 0;
    const { data: dev } = await db.from('camera_devices').select('device_model').eq('id', d0.camera_device_id).maybeSingle();
    if (/^ALI-NR/i.test(String(dev?.device_model ?? ''))) {
      const { data: tg } = await db.rpc('cos_wall_targets_v1', { p_limit: 1, p_camera: d0.camera_device_id });
      d.ch = channelOf((tg ?? [])[0]?.snap_path);
    }
    while (d.piece <= PIECES && Date.now() - started < DROPS_BUDGET_MS) {
      const r = await fetch(URL_ + '/functions/v1/cos-camera-wall', { method: 'POST', signal: AbortSignal.timeout(50_000),
        headers: { 'Content-Type': 'application/json', 'x-region': 'us-east-1', 'x-camera-cron-secret': secret },
        body: JSON.stringify({ action: 'drop_piece', drop: d }) }).catch(() => null);
      const j = r?.ok ? await r.json().catch(() => null) : null;
      if (!j || typeof j.state !== 'string') {
        // that call stopped before it could save (546 = it ran out of computing time): this counts as a try
        const error = !r ? 'COS stopped waiting for the camera' : r.status === 546 ? 'COS ran out of computing time on this piece' : 'COS could not pull this piece (' + r.status + ')';
        const { data: s } = await db.rpc('cos_drop_clip_piece_save_v1', { p_row: { id: d.id, piece: d.piece, state: 'failed', error } });
        state = typeof s === 'string' ? s : state;
        break;
      }
      state = j.state;
      if (j.piece !== 'piece') break;
      got++;
      if (state !== 'waiting') break;
      d = { ...d, piece: d.piece + 1, pw: Number.isInteger(j.pw) ? j.pw : d.pw };
    }
    out.push({ camera: d.camera, state, pieces: got });
  }
  return out;
}

/** thumbs/<camera>-<picture time in seconds>.jpg: a new picture gets a new name, so an old JPEG is never shown for it. */
const thumbPath = (id: number, takenAt: string) => 'thumbs/' + id + '-' + Math.floor(Date.parse(takenAt) / 1000) + '.jpg';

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

  async function timedClaim(): Promise<Response|null> {
    if(body.auto!==true) return null;
    const c=await cardClaim(db,body).catch(()=>null);
    if(!c || c.state==='error') return reply({error:'Picture check unavailable.'},503);
    if(c.state==='capture') return null;
    if(c.state==='reuse') return reply(c.result);
    if(c.state==='denied') return reply({error:'No verified Field camera.'},409);
    return new Response(null,{status:204,headers:headers(request)});
  }
  const secret = request.headers.get('x-camera-cron-secret');
  if (secret) {
    const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: secret });
    if (valid !== true) return reply({ error: 'Forbidden' }, 403);
    // Credential presence is for the existing Owner/IT user gate, never the cron path.
    // Recorder check on a schedule (James, 31 Dec 2026: "yes"): up to 4 set-up recorders a run, oldest check first, one at a
    // time, read only over each recorder's COS-signed certificate (the same "cameras" read as the card); names and states kept.
    if (action === 'wep_sweep') {
      const creds = wepCreds(n => Deno.env.get(n));
      if (!creds) return reply({ ok: false, error: 'Recorder video is not set up on COS.' }, 503);
      const { data: due, error: dueErr } = await db.rpc('cos_wep_sweep_due_v1', { p_n: Math.min(6, Math.max(1, Number(body.n) || 4)) });
      if (dueErr) return reply({ ok: false, error: 'COS could not list the recorders.' }, 503);
      const done: any[] = []; const t0 = Date.now();
      for (const unit of (due ?? []) as string[]) {
        if (Date.now() - t0 > 100000) break;
        let row;
        try {
          const { data: rows, error } = await db.rpc('cos_av_wep_unit_v1', { p_unit: unit });
          const key = !error && Array.isArray(rows) && rows.length === 1 ? parseWepPilotKey(rows[0]) : null;
          const target = key ? await resolveWepTarget(db, key) : null;
          if (!target) row = wepHealthRow(409, { error: 'COS has no current, confirmed address for this recorder.' });
          else {
            const conn = await wepConnFor(db, target.unitKey, target.host);
            if (!conn) row = wepHealthRow(503, { error: 'COS cannot check this recorder\'s certificate yet.' });
            else { const r = await wepRun('cameras', {}, conn, creds); row = wepHealthRow(r.status, r.json); }
          }
        } catch (e) { row = wepHealthRow(504, { error: e instanceof PinnedTlsError && (e.code === 'pin_mismatch' || e.code === 'proof')
          ? 'The recorder\'s certificate is not the one COS has on file. COS sent it nothing.' : 'The recorder did not answer in time.' }); }
        await db.rpc('cos_wep_health_save_v1', { p_unit: unit, p_row: row });
        done.push({ unit, ok: row.ok, up: row.up, total: row.total, recording: row.recording });
      }
      return reply({ ok: true, checked: done });
    }
    if (action === 'wep_status' || action === 'wep_preflight' || action === 'wep' || action === 'wep_health') return reply({ error: 'Sign in to COS as Owner or IT to check configuration.' }, 403);
    // read-only Recon picture list (for checks); never reaches a camera
    if (action === 'recons') return reply({ recons: await reconWall(db, Math.min(168, Math.max(6, Number(body.hours) || 72))) });
    if (action === 'recon_pic') { const pic = await reconPicture(db, Number(body.event_id)).catch(() => null); return reply({ ok: !!pic, bytes: pic?.length ?? 0 }); }
    if (action === 'avigilon') {
      try {const result=await avigilonRun(db);return reply(result,result.ok?200:503);}
      catch {return reply({ok:false,error:'Avigilon snapshot run failed.'},503);}
    }
    if (action === 'avcoverage') {
      try{return reply(await avigilonCoverage(db));}catch{return reply({ok:false,error:'Avigilon snapshot coverage unavailable.'},503);}
    }
    if (action === 'watchful') return reply(await watchfulRun(db));
    if (action === 'avigs') return reply({ avigs: (await avigilonWallAll(db, watchfulWall)).map(p => ({ ...p, url: !!p.url })), coverage: await avigilonCoverage(db).catch(()=>null) });
    const c0 = await cred(); if (!c0) return reply({ ok: false, error: 'no stored camera login' }, 503);
    if (action === 'rotate') {
      try {
        let lone:Promise<Set<string>>|undefined;
        const r=await rotate(db,async (t:Target)=>takeOne(db,t,c0,(await (lone??=loneUnits(db))).has(t.unit_key)));
        return reply(r,r.ok?200:502);
      } catch { return reply({error:'Picture rotation failed.'},503); }
    }
    if (action === 'probe') {
      const skip=await timedClaim(); if(skip) return skip;
      const t = await one(Number(body.camera_id)); if (!t) return reply({ error: 'no camera' }, 404);
      const row = await takeOne(db, t, c0, (await loneUnits(db)).has(t.unit_key));
      const {data:n,error:save}=await db.rpc('cos_wall_save_v1',{p_rows:[row]});
      if(save||n!==1) return reply({error:'No confirmed capture time.'},502);
      return reply({ ok: true, row });
    }
    if (action === 'drops') return reply({ ok: true, drops: await runDrops(db, Math.min(6, Math.max(1, Number(body.n) || 2)), secret) });
    if (action === 'drop_piece') {
      const d = dropOf(body.drop); if (!d) return reply({ error: 'bad piece' }, 400);
      let row: any;
      try { row = await pullPiece(db, d, c0); } catch (e) { row = { id: d.id, piece: d.piece, state: 'failed', error: plain(e) }; }
      const { data: state, error } = await db.rpc('cos_drop_clip_piece_save_v1', { p_row: row });
      if (error) return reply({ error: 'save failed' }, 502);
      return reply({ ok: true, state, piece: row.state, seconds: row.seconds ?? null, pw: row.pw ?? null });
    }
    if (action === 'run') {
      const drops = runDrops(db, 2, secret).catch(() => []);
      const { data: targets, error } = await db.rpc('cos_wall_targets_v1', { p_limit: BATCH, p_camera: null });
      if (error) return reply({ ok: false, error: 'targets_failed' }, 502);
      const list = (targets ?? []) as Target[];
      const lone = await loneUnits(db);
      const started = Date.now(), rows: any[] = [];
      let i = 0;
      let saved = 0;
      const flush = async () => { const part = rows.slice(saved); saved = rows.length; if (part.length) await db.rpc('cos_wall_save_v1', { p_rows: part }); };
      // 15 Dec 2026: most runs end at the platform's resource limit (HTTP 546), so each picture is saved as soon as it is taken
      const worker = async () => { while (i < list.length && Date.now() - started < BUDGET_MS) { const t = list[i++]; rows.push(await takeOne(db, t, c0, lone.has(t.unit_key))); await flush(); } };
      await Promise.all(Array.from({ length: WORKERS }, worker));
      await flush();
      return reply({ ok: true, taken: rows.filter(r => r.ok).length, failed: rows.filter(r => !r.ok).length, drops: await drops, ms: Date.now() - started });
    }
    return reply({ error: 'Invalid request' }, 400);
  }

  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply({ error: 'Sign in to COS to continue.' }, 401);
  let ok: string | false = false;
  try { ok = await ownerOrIt(token); } catch { return reply({ error: 'Your sign-in could not be checked.' }, 503); }
  if (!ok) return reply({ error: 'The video wall is for COS Owner and IT accounts.' }, 403);
  if (action === 'wep_status') {
    // Presence flags only. No key, nonce, generated token, recorder login or field request.
    try { return reply(wepReadiness(name=>Deno.env.get(name))); }
    catch { return reply({ error: 'Avigilon WEP configuration status is unavailable.' },503); }
  }

  if (action === 'wep_preflight') {
    const key=parseWepPilotKey(body);
    if(!key) return reply({error:'Exact product, device, and connection revision are required.'},400);
    // Metadata only: no field endpoint, credential or TLS request. No address returned.
    try {return reply(wepPreflightReceipt(await resolveWepTarget(db,key)));}
    catch {return reply({error:'Exact WEP target lookup unavailable.'},503);}
  }

  if (action === 'wep_health') {
    // What the scheduled recorder check last found for each set-up recorder (read only, no recorder is reached here).
    const { data, error } = await db.rpc('cos_wep_health_read_v1');
    if (error) return reply({ ok: false, error: 'Recorder checks are unavailable right now.' }, 503);
    return reply({ ok: true, units: data ?? [] });
  }
  if (action === 'wep_cert') {
    // Recorder certificate on the unit card (James, 30 Dec 2026: "Yes"). Owner and IT only (checked above).
    // info: the address COS has confirmed and whether the unit is set up; sign: COS signs the recorder's own request
    // for that address; check: COS reaches the recorder over strict TLS and, if it answers, switches Recorder video on.
    // Nothing here signs in to a recorder or changes one; the person installs the certificate in the recorder's admin page.
    const step = String(body.step ?? ''), asked = String(body.unit ?? '').slice(0, 40);
    if (!['info', 'sign', 'check'].includes(step) || asked.length < 3) return reply({ ok: false, error: 'Unknown request.' }, 400);
    let target: Awaited<ReturnType<typeof resolveWepTarget>> = null, product = '';
    try {
      const { data: row, error } = await db.rpc('cos_av_wep_unit_v1', { p_unit: asked });
      const key = !error && Array.isArray(row) && row.length === 1 ? parseWepPilotKey(row[0]) : null;
      product = key ? String(row[0].product_id) : '';
      target = key ? await resolveWepTarget(db, key) : null;
    } catch { return reply({ ok: false, error: 'COS could not look up this recorder.' }, 503); }
    if (!target) return reply({ ok: false, error: 'COS has no current, confirmed address for this recorder. It must be online, with its router and camera check agreeing on one address.' }, 409);
    const unitKey = target.unitKey, ip = target.host;
    if (step === 'info') {
      const { data: st } = await db.rpc('cos_wep_unit_state_v1', { p_unit: unitKey });
      return reply({ ok: true, unit: unitKey, ip, adminUrl: 'https://' + ip, on: !!(st?.on) || !!wepPilotUnit(unitKey), issued: st?.issued ?? null });
    }
    if (step === 'sign') {
      // Retired 31 Dec 2026: a COS certificate on a recorder's web server broke the customers' Avigilon app (CAMV 008).
      // COS trusts each recorder's own factory certificate instead (action wep_pin). Nothing below this line runs.
      if (step === 'sign') return reply({ ok: false, error: 'COS no longer makes certificates for recorders: one on a recorder breaks the customer\'s Avigilon app. Use Turn on instead.' }, 410);
      let csr;
      try { csr = await readCsr(String(body.csr ?? '')); } catch (e) { return reply({ ok: false, error: String((e as Error).message) }, 400); }
      try {
        let cas = await db.rpc('cos_wep_ca_v1');
        if (!cas.error && (!Array.isArray(cas.data) || !cas.data.length)) {
          const made = await makeCa();
          await db.rpc('cos_wep_ca_save_v1', { p_cert: made.certPem, p_key: made.keyB64, p_fp: made.fingerprint, p_by: ok });
          cas = await db.rpc('cos_wep_ca_v1');
        }
        const ca = Array.isArray(cas.data) ? cas.data[cas.data.length - 1] : null;
        const { data: keyB64 } = await db.rpc('cos_wep_ca_key_v1');
        if (!ca?.cert_pem || typeof keyB64 !== 'string') return reply({ ok: false, error: 'COS could not open its signing key.' }, 503);
        const out = await signRecorder({ csr, ip, caPem: ca.cert_pem, caKey: await importCaKey(keyB64) });
        await db.rpc('cos_wep_cert_log_v1', { p_unit: unitKey, p_product: product, p_ip: ip, p_serial: out.serial, p_fp: out.fingerprint,
          p_not_after: out.notAfter, p_ca_fp: ca.fingerprint, p_by: ok });
        return reply({ ok: true, unit: unitKey, ip, certPem: out.certPem, caPem: ca.cert_pem, notAfter: out.notAfter,
          fileName: unitKey.replace(/[^A-Za-z0-9]+/g, '-') + '-COS-certificate.crt' });
      } catch { return reply({ ok: false, error: 'COS could not sign this request.' }, 503); }
    }
    const client = await wepClientFor(db);
    if (!client) return reply({ ok: false, error: 'COS cannot check the recorder\'s certificate yet.' }, 503);
    try {
      const r = await fetch('https://' + ip + '/mt/api/rest/v1/health', { redirect: 'error', cache: 'no-store', client, signal: AbortSignal.timeout(20000) } as RequestInit);
      const t = (await r.text()).slice(0, 200);
      if (!r.ok) return reply({ ok: false, error: 'The recorder answered over its new certificate but its video service said ' + r.status + '.' });
      await db.rpc('cos_wep_unit_enable_v1', { p_unit: unitKey, p_product: product, p_ip: ip, p_by: ok });
      return reply({ ok: true, unit: unitKey, health: /GOOD/i.test(t) ? 'GOOD' : t.replace(/[^A-Za-z _-]/g, '').slice(0, 40) });
    } catch (e) {
      const m = String((e as Error)?.message || e);
      return reply({ ok: false, error: /certificate|tls|handshake|UnknownIssuer|CaUsedAsEndEntity|NotValidForName/i.test(m)
        ? 'The recorder is still showing its old certificate. Upload the COS certificate in its Certificates page, turn it on, then check again.'
        : 'The recorder did not answer. It may be offline or busy restarting its web service; try again in a minute.' });
    }
  }

  if (action === 'wep_pin') {
    // COS trusts the recorder's OWN factory certificate (James, 31 Dec 2026 4:09 PM and 4:25 PM CT). Owner and IT only (checked
    // above). Steps: read the certificate the recorder presents (public), refuse a COS-signed one (customers' apps need the
    // factory one), open a connection that accepts only that exact certificate with proof of its key, and ask the recorder's
    // video service for its health. Only then is the fingerprint put on file. dry: true does all of it and saves nothing.
    // Nothing here signs in to a recorder or changes one. A pin already on file is never replaced unless replace: true.
    const asked = String(body.unit ?? '').slice(0, 40), dry = body.dry === true, replace = body.replace === true;
    let target: Awaited<ReturnType<typeof resolveWepTarget>> = null, product = '';
    try {
      const { data: row, error } = await db.rpc('cos_av_wep_unit_v1', { p_unit: asked });
      const key = !error && Array.isArray(row) && row.length === 1 ? parseWepPilotKey(row[0]) : null;
      product = key ? String(row[0].product_id) : '';
      target = key ? await resolveWepTarget(db, key) : null;
    } catch { return reply({ ok: false, error: 'COS could not look up this recorder.' }, 503); }
    if (!target) return reply({ ok: false, unit: asked, error: 'COS has no current, confirmed address for this recorder. It may be offline.' }, 409);
    const unitKey = target.unitKey, ip = target.host;
    try {
      const der = await readPeerCert(ip);
      if (!der) return reply({ ok: false, unit: unitKey, error: 'The recorder did not send a certificate COS could read.' });
      const info = certInfo(der), fp = await sha256(der);
      if (/COS WEP/i.test(info.issuer)) return reply({ ok: false, unit: unitKey, error: 'This recorder is still on COS\'s certificate. Put its factory certificate back on first.' }, 409);
      if (!info.selfSigned) return reply({ ok: false, unit: unitKey, info, error: 'This is not a factory certificate (it was issued by ' + info.issuer.slice(0, 60) + '). COS did not pin it.' }, 409);
      const had = await wepPinOf(db, unitKey);
      if (had && had !== fp && !replace) return reply({ ok: false, unit: unitKey, info, fingerprint: fp, onFile: had,
        error: 'This recorder now presents a different certificate than the one COS has on file. COS did not change the pin.' }, 409);
      const again = await readPeerCert(ip);
      if (!again || await sha256(again) !== fp) return reply({ ok: false, unit: unitKey, error: 'The recorder presented two different certificates in a row. COS did not pin it.' }, 409);
      const r = await pinnedFetch(fp)('https://' + ip + '/mt/api/rest/v1/health', { redirect: 'error', signal: AbortSignal.timeout(20000) });
      const t = (await r.text()).slice(0, 200), health = /GOOD/i.test(t) ? 'GOOD' : t.replace(/[^A-Za-z _-]/g, '').slice(0, 40);
      if (!r.ok) return reply({ ok: false, unit: unitKey, info, fingerprint: fp, error: 'The recorder answered over its own certificate but its video service said ' + r.status + '.' });
      if (dry) return reply({ ok: true, dry: true, unit: unitKey, info, fingerprint: fp, health, onFile: had || null });
      const { error: saveErr } = await db.rpc('cos_wep_pin_save_v1', { p_unit: unitKey, p_product: product, p_ip: ip, p_fp: fp, p_subject: info.subject.slice(0, 200), p_not_after: info.notAfter, p_by: ok });
      if (saveErr) return reply({ ok: false, unit: unitKey, info, fingerprint: fp, health, error: 'The recorder passed, but COS could not put its certificate on file.' }, 503);
      await db.rpc('cos_wep_unit_enable_v1', { p_unit: unitKey, p_product: product, p_ip: ip, p_by: ok });
      return reply({ ok: true, unit: unitKey, info, fingerprint: fp, health, replaced: !!had && had !== fp });
    } catch (e) {
      const code = e instanceof PinnedTlsError ? e.code : '';
      return reply({ ok: false, unit: unitKey, code, error: e instanceof PinnedTlsError ? e.message : 'The recorder did not answer. It may be offline; try again in a minute.' });
    }
  }

  if (action === 'wep_factory_read') {
    // Read a recorder's factory certificate and test trusting exactly that one (James, 31 Dec 2026 4:09 PM CT).
    // Owner and IT only (checked above). Read only: no sign-in, nothing on the recorder changes.
    const asked = String(body.unit ?? '').slice(0, 40);
    let target: Awaited<ReturnType<typeof resolveWepTarget>> = null;
    try {
      const { data: row, error } = await db.rpc('cos_av_wep_unit_v1', { p_unit: asked });
      const key = !error && Array.isArray(row) && row.length === 1 ? parseWepPilotKey(row[0]) : null;
      target = key ? await resolveWepTarget(db, key) : null;
    } catch { return reply({ ok: false, error: 'COS could not look up this recorder.' }, 503); }
    if (!target) return reply({ ok: false, unit: asked, error: 'COS has no current, confirmed address for this recorder.' }, 409);
    try {
      const der = await readPeerCert(target.host);
      if (!der) return reply({ ok: false, unit: target.unitKey, error: 'The recorder did not send a certificate COS could read.' });
      const info = certInfo(der), pem = toPem(der), fp = await sha256(der);
      const names = [...info.dns, info.subject].filter((x, i, a) => !!x && a.indexOf(x) === i);
      const tries: Record<string, unknown> = {};
      for (const n of names.slice(0, 3)) tries[n] = await tryPinned(target.host, n, pem);
      return reply({ ok: true, unit: target.unitKey, info, fingerprint: fp, tries });
    } catch (e) { return reply({ ok: false, unit: target.unitKey, error: String((e as Error)?.message || e).slice(0, 200) }); }
  }

  if (action === 'wep_factory') {
    // Put the recorder's own factory web certificate back on (James, 31 Dec 2026 4:05 PM CT: "Yes" / "A"): COS's certificate
    // broke customers' Avigilon phone app. look: read the web certificate list; switch: turn the factory one on.
    // Owner and IT only (checked above). Strict TLS as for Recorder video; nothing else on the recorder is touched.
    const step = String(body.step ?? ''), asked = String(body.unit ?? '').slice(0, 40);
    if (!['look', 'switch'].includes(step) || asked.length < 3) return reply({ ok: false, error: 'Unknown request.' }, 400);
    let target: Awaited<ReturnType<typeof resolveWepTarget>> = null;
    try {
      const { data: row, error } = await db.rpc('cos_av_wep_unit_v1', { p_unit: asked });
      const key = !error && Array.isArray(row) && row.length === 1 ? parseWepPilotKey(row[0]) : null;
      target = key ? await resolveWepTarget(db, key) : null;
    } catch { return reply({ ok: false, error: 'COS could not look up this recorder.' }, 503); }
    if (!target) return reply({ ok: false, unit: asked, error: 'COS has no current, confirmed address for this recorder.' }, 409);
    const creds = wepCreds(n => Deno.env.get(n));
    const client = await wepClientFor(db);
    if (!creds || !client) return reply({ ok: false, error: 'COS is missing its recorder sign-in or certificate trust.' }, 503);
    const host = target.host, unit = target.unitKey;
    const f = (url: string, init: RequestInit) => fetch(url, { ...init, redirect: 'error', cache: 'no-store', client, signal: AbortSignal.timeout(20000) } as RequestInit);
    let tokenA: string | null = null;
    try {
      const li = await adminLogin(f, host, creds.user, creds.passwords);
      if (!li.token) return reply({ ok: false, unit, error: li.reason });
      tokenA = li.token;
      const r = await f('https://' + host + '/api/system/certs', { headers: { 'X-Jwt-Token': tokenA } });
      const web = (await r.json().catch(() => null))?.web;
      if (!r.ok || !web || typeof web !== 'object') return reply({ ok: false, unit, error: 'The recorder did not list its certificates (' + r.status + ').' });
      const factory = factoryName(web);
      if (!factory) return reply({ ok: false, unit, web: Object.keys(web), error: 'No factory certificate on this recorder.' });
      if (onFactory(web, factory)) return reply({ ok: true, unit, done: 'already factory', web });
      if (step === 'look') return reply({ ok: true, unit, factory, web });
      try {
        const p = await f('https://' + host + '/api/system/certs', { method: 'POST', headers: { 'X-Jwt-Token': tokenA, 'content-type': 'application/json' }, body: JSON.stringify(switchBody(web, factory)) });
        await p.body?.cancel().catch(() => {});
        if (!p.ok) return reply({ ok: false, unit, error: 'The recorder refused the change (' + p.status + ').' });
      } catch { /* the recorder restarts its web server with the new certificate and drops this connection */ }
      // Proof: COS's own strict TLS no longer reaches it, because the recorder now serves its factory certificate.
      await new Promise(res => setTimeout(res, 4000));
      for (let i = 0; i < 4; i++) {
        try { const h = await f('https://' + host + '/api/system/ping', {}); await h.body?.cancel().catch(() => {}); }
        catch (e) { if (/certificate|tls|handshake|UnknownIssuer|NotValidForName|CaUsedAsEndEntity/i.test(String((e as Error)?.message || e))) return reply({ ok: true, unit, done: 'switched to factory' }); }
        await new Promise(res => setTimeout(res, 3000));
      }
      return reply({ ok: false, unit, error: 'Sent the change, but the recorder still shows the COS certificate.' });
    } catch { return reply({ ok: false, unit, error: 'The recorder did not answer.' }); }
  }

  if (action === 'wep') {
    // Avigilon Web Endpoint on the unit card: pilot recorders only (wepClient.ts WEP_PILOT_UNITS), read only.
    // Video goes straight back to the phone; nothing is stored. TLS trusts only the COS WEP CA.
    let unit = wepPilotUnit(body.unit); const op = String(body.op ?? '') as WepOp;
    if (!unit) { try { const { data } = await db.rpc('cos_wep_unit_on_v1', { p_unit: String(body.unit ?? '').slice(0, 40) }); unit = typeof data === 'string' && data ? data : null; } catch { unit = null; } }
    if (!unit) return reply({ ok: false, error: 'This unit is not set up for the Avigilon Web Endpoint yet.' }, 404);
    if (!(WEP_OPS as readonly string[]).includes(op)) return reply({ ok: false, error: 'Unknown request.' }, 400);
    const creds = wepCreds(n => Deno.env.get(n));
    if (!creds) return reply({ ok: false, error: 'The Avigilon Web Endpoint sign-in is not set up on COS.' }, 503);
    let target: Awaited<ReturnType<typeof resolveWepTarget>> = null;
    try {
      const { data: row, error } = await db.rpc('cos_av_wep_unit_v1', { p_unit: unit });
      const key = !error && Array.isArray(row) && row.length === 1 ? parseWepPilotKey(row[0]) : null;
      target = key ? await resolveWepTarget(db, key) : null;
    } catch { return reply({ ok: false, error: 'COS could not look up this recorder.' }, 503); }
    if (!target) return reply({ ok: false, error: 'COS has no current, confirmed address for this recorder. It may be offline.' }, 409);
    try {
      const conn = await wepConnFor(db, target.unitKey, target.host);
      if (!conn) return reply({ ok: false, error: 'COS cannot check the recorder\'s certificate yet.' }, 503);
      const r = await wepRun(op, { camera: body.camera, at: body.at, seconds: body.seconds }, conn, creds);
      if (r.media) {
        const h = headers(request); h.set('Content-Type', r.media.type); h.set('x-wep', JSON.stringify({ ok: true, ...r.media.meta }));
        return new Response(r.media.bytes, { status: 200, headers: h });
      }
      return reply(r.json ?? { ok: false }, r.status);
    } catch (e) {
      if (e instanceof PinnedTlsError && (e.code === 'pin_mismatch' || e.code === 'proof')) return reply({ ok: false, error: 'The recorder\'s certificate is not the one COS has on file, so COS sent it nothing. If the recorder was replaced or reset, pin it again.' }, 502);
      return reply({ ok: false, error: 'The recorder did not answer in time.' }, 504);
    }
  }

  if (action === 'read') {
    const { data, error } = await db.rpc('cos_wall_read_v1');
    if (error) return reply({ error: 'The video wall is unavailable right now.' }, 503);
    const rows = (data ?? []) as any[];
    const withPic = rows.filter(r => r.taken_at).map(r => r.camera_device_id + '.mp4');
    const thumbs = rows.filter(r => r.taken_at).map(r => thumbPath(r.camera_device_id, r.taken_at));
    const urls = new Map<string, string>();
    // 15 Dec 2026: every batch of 200 is signed at the same time, not one after another, so the wall opens sooner
    const sign = async (list: string[]) => {
      const parts: string[][] = [];
      for (let k = 0; k < list.length; k += 200) parts.push(list.slice(k, k + 200));
      await Promise.all(parts.map(async part => {
        const { data: signed } = await db.storage.from(BUCKET).createSignedUrls(part, 3600);
        for (const s of signed ?? []) if (s.signedUrl && s.path && !s.error) urls.set(s.path, s.signedUrl);
      }));
    };
    // which thumbs exist: list the folder once (a signed link is handed out for a missing file too)
    const have = new Set<string>();
    for (let off = 0; off < 20000; off += 1000) {
      const { data: files } = await db.storage.from(BUCKET).list('thumbs', { limit: 1000, offset: off });
      for (const f of files ?? []) have.add('thumbs/' + f.name);
      if (!files || files.length < 1000) break;
    }
    // James, 14 Dec 2026 ("I Need this video wall to work all the time"): the newest JPEG any device made for each camera,
    // even when the camera has a newer picture since, so a phone shows it at once (with its own time) while it makes the new one
    const newest = new Map<number, { path: string; at: number }>();
    for (const p of have) { const m = /^thumbs\/(\d+)-(\d+)\.jpg$/.exec(p); if (!m) continue; const id = Number(m[1]), at = Number(m[2]); const o = newest.get(id); if (!o || at > o.at) newest.set(id, { path: p, at }); }
    const lastFor = (r: any) => { const n = newest.get(r.camera_device_id); return n && n.path !== (r.taken_at ? thumbPath(r.camera_device_id, r.taken_at) : '') ? n : null; };
    const lasts = rows.map(lastFor).filter((n): n is { path: string; at: number } => !!n).map(n => n.path);
    await Promise.all([sign(withPic), sign(thumbs.filter(t => have.has(t))), sign(lasts)]);
    return reply({ cameras: rows.map(r => { const n = lastFor(r); return { id: r.camera_device_id, unit: r.unit_key, camera: r.camera, placement: r.placement, customer: r.customer,
      takenAt: r.taken_at, triedAt: r.tried_at, ok: r.ok, error: r.error, url: urls.get(r.camera_device_id + '.mp4') ?? null,
      thumb: r.taken_at ? urls.get(thumbPath(r.camera_device_id, r.taken_at)) ?? null : null,
      lastThumb: n ? urls.get(n.path) ?? null : null, lastThumbAt: n ? new Date(n.at * 1000).toISOString() : null }; }) });
  }
  if (action === 'recons') {
    try { return reply({ recons: await reconWall(db, Math.min(168, Math.max(6, Number(body.hours) || 72))) }); }
    catch { return reply({ error: 'The Recon pictures are unavailable right now.' }, 503); }
  }
  if (action === 'avcoverage') {
    try{return reply(await avigilonCoverage(db));}catch{return reply({ok:false,error:'Avigilon snapshot coverage unavailable.'},503);}
  }
  if (action === 'avigs') {
    try { return reply({ avigs: await avigilonWallAll(db, watchfulWall), coverage: await avigilonCoverage(db).catch(()=>null) }); }
    catch { return reply({ error: 'The Avigilon pictures are unavailable right now.' }, 503); }
  }
  if (action === 'avsnap') {
    const skip=await timedClaim(); if(skip) return skip;
    const r = await avigilonSnap(db, Math.floor(Number(body.device)), Math.floor(Number(body.port))).catch(() => ({ ok: false, error: 'No picture came back.' }));
    return r.ok ? reply(r) : reply({ error: r.error }, 502);
  }
  if (action === 'recon_pic') {
    const pic = await reconPicture(db, Number(body.event_id)).catch(() => null);
    if (!pic) return reply({ error: 'That Recon picture is not available.' }, 404);
    const h = headers(request); h.set('Content-Type', 'image/jpeg'); h.set('Cache-Control', 'private, max-age=86400');
    return new Response(pic, { status: 200, headers: h });
  }
  if (action === 'drops') {
    const { data, error } = await db.rpc('cos_drop_clips_read_v1');
    if (error) return reply({ error: 'The offline clips are unavailable right now.' }, 503);
    const rows = ((data ?? []) as any[]).map(r => r.cos_drop_clips_read_v1 ?? r);
    const parts = (r: any) => (Array.isArray(r.pieces) ? r.pieces : []).filter((p: any) => p && typeof p.path === 'string');
    const paths = [...new Set(rows.flatMap(r => [...(r.path ? [r.path] : []), ...parts(r).map((p: any) => p.path)]))];
    const urls = new Map<string, string>();
    for (let k = 0; k < paths.length; k += 100) {
      const { data: signed } = await db.storage.from(CLIPS).createSignedUrls(paths.slice(k, k + 100), 3600);
      for (const x of signed ?? []) if (x.signedUrl && x.path) urls.set(x.path, x.signedUrl);
    }
    return reply({ drops: rows.map(r => ({ id: r.id, cameraId: r.cameraId, unit: r.unit, camera: r.camera, droppedAt: r.droppedAt, backAt: r.backAt,
      // 18 Dec 2026: the 30 s comes as up to three 10-second pieces, in order; url and seconds stay the first piece's, so an
      // older board that plays only url says how long that one is (the board adds the pieces up itself)
      state: r.state, error: r.error, seconds: parts(r).length ? parts(r)[0].seconds ?? null : r.seconds, url: r.path ? urls.get(r.path) ?? null : null,
      pieces: parts(r).map((p: any) => ({ url: urls.get(p.path) ?? null, seconds: p.seconds ?? null })) })) });
  }
  if (action === 'snap') {
    const skip=await timedClaim(); if(skip) return skip;
    const t = await one(Number(body.camera_id)); if (!t) return reply({ error: 'The video wall works on Alibi cameras in COS only.' }, 404);
    const c0 = await cred(); if (!c0) return reply({ error: 'COS has no stored camera login.' }, 503);
    const row = await takeOne(db, t, c0, (await loneUnits(db)).has(t.unit_key));
    const {data:n,error:save}=await db.rpc('cos_wall_save_v1',{p_rows:[row]});
    if(save||n!==1) return reply({error:'No confirmed capture time.'},502);
    if (!row.ok) return reply({ error: 'No picture: ' + row.error + '.' }, 502);
    const { data: s } = await db.storage.from(BUCKET).createSignedUrl(t.camera_device_id + '.mp4', 3600);
    // the saved picture time, so a JPEG made from it matches its thumb name
    const { data: rs } = await db.rpc('cos_wall_read_v1');
    const mine = ((rs ?? []) as any[]).find(r => r.camera_device_id === t.camera_device_id);
    return reply({ id: t.camera_device_id, takenAt: mine?.taken_at ?? new Date().toISOString(), url: s?.signedUrl ?? null });
  }
  if (action === 'thumb') {
    const id = Math.floor(Number(body.camera_id)), at = String(body.taken_at ?? ''), b64 = String(body.jpeg ?? '');
    if (!(id > 0) || !isFinite(Date.parse(at)) || b64.length < 100 || b64.length > 700_000) return reply({ error: 'bad thumb' }, 400);
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(b64), ch => ch.charCodeAt(0)); } catch { return reply({ error: 'bad thumb' }, 400); }
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return reply({ error: 'not a JPEG' }, 400);
    const path = thumbPath(id, at), secs = Math.floor(Date.parse(at) / 1000);
    // James, 15 Dec 2026 ("If trashing the old pics from the program is causing an issue, solve it"): the clip is overwritten in place,
    // so a desk holding an older link can send a JPEG under an older time. That one is refused when a newer JPEG is already kept,
    // and only JPEGs older than the one kept are removed, so the newest picture of a camera is never thrown away.
    const mine = async () => {
      const { data: files } = await db.storage.from(BUCKET).list('thumbs', { search: id + '-', limit: 1000 });
      return (files ?? []).map(f => { const m = /^(\d+)-(\d+)\.jpg$/.exec(f.name); return m && Number(m[1]) === id ? { path: 'thumbs/' + f.name, at: Number(m[2]) } : null; })
        .filter((f): f is { path: string; at: number } => !!f);
    };
    if ((await mine()).some(f => f.at > secs)) return reply({ error: 'a newer picture is already kept' }, 409);
    const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: 'image/jpeg', upsert: true, cacheControl: '86400' });
    if (error) return reply({ error: 'could not keep it' }, 502);
    const gone = (await mine()).filter(f => f.at < secs).map(f => f.path);
    if (gone.length) await db.storage.from(BUCKET).remove(gone);
    const { data: s } = await db.storage.from(BUCKET).createSignedUrl(path, 3600);
    return reply({ ok: true, thumb: s?.signedUrl ?? null });
  }
  return reply({ error: 'The request could not be read.' }, 400);
});
