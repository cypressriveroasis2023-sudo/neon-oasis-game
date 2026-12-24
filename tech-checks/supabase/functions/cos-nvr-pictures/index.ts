// cos-nvr-pictures: cameras 2, 3 and 4 behind a recorder, for the unit card (James, 24 Dec 2026: "i want the nvr units to
// show all 4 cameras like the other do on cos in the camera card when opend up"). Camera 1 stays cos-camera-wall's picture.
// READ-ONLY at the recorder: RTSP on the camera's live stream, one key frame, kept as a one-frame MP4 like the wall's.
// One sign-in try per camera with the password that recorder is known to take (camera_login_hints, else the stored one);
// a refused password rests the recorder for 6 hours. The login stays on the server.
//   cron (x-camera-cron-secret) {action:'rotate'}                      -> the next few recorders that are due
//   cron (x-camera-cron-secret) {action:'probe', recorder, channel}    -> one camera, for a check by hand
//   COS Owner / IT on their own sign-in {action:'read'}                -> every such camera's last picture (1-hour links)
//   COS Owner / IT on their own sign-in {action:'snap', recorder, channel, auto?, pid?} -> a fresh picture now
// Tables, functions, job and rollback: tech-checks/docs/db-changes/20261224_nvr_channel_pictures.sql
import { createClient } from 'npm:@supabase/supabase-js@2';
import { pullClip, toMp4 } from '../cos-camera-wall/live.ts';
import { avcSize, hevcSize } from '../cos-camera-wall/sps.ts';
import { type Job, pictureId, picturePath, plain, isAuth, rotate, streams } from './nvr.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const BUCKET = 'camera-wall';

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

const camera = (v: any) => Number.isSafeInteger(v?.recorder) && v.recorder > 0 && Number.isInteger(v?.channel) && v.channel >= 2 && v.channel <= 4;

Deno.serve(async request => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply({ error: 'The recorder pictures are unavailable.' }, 503);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  let body: any = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* */ }

  let login: Promise<{ username: string; list: string[] }> | undefined;
  const stored = () => login ??= (async () => {
    const { data } = await db.rpc('get_camera_playback_secrets');
    const c = Array.isArray(data) ? data[0] : data;
    if (!c?.username || !c.password) throw new Error('COS has no stored camera login');
    return { username: c.username, list: [c.password, ...(c.alt_passwords ?? [])] };
  })();
  const capture = async (job: Job, channel: number) => {
    const c = await stored(), password = c.list[job.password_index];
    if (!password) throw new Error('COS has no stored camera login');
    let last = '';
    for (const path of streams(channel)) {
      // a recorder's video port is 554 behind its low web port (81)
      const r = await pullClip(job.host, job.port < 1000 ? 554 : job.port + 54, path, 0, 0, c.username, password, false, 12_000);
      if (r.aus.length && r.sps && r.pps && (!r.hevc || r.vps)) {
        const [w, h] = (r.hevc ? hevcSize(r.sps) : avcSize(r.sps)) ?? [r.width, r.height];
        const mp4 = toMp4(r.aus, r.sps, r.pps, w, h, r.hevc ? r.vps : null);
        const { error } = await db.storage.from(BUCKET).upload(picturePath(job.recorder, channel), new Blob([mp4], { type: 'video/mp4' }), { contentType: 'video/mp4', upsert: true, cacheControl: '60' });
        if (error) throw new Error('save: ' + error.message);
        return { bytes: mp4.length };
      }
      last = r.stopReason;
      if (isAuth(last) || !/-> [45]\d\d|stopped sending/.test(last)) break;
    }
    throw new Error(last || 'no picture');
  };
  const link = async (recorder: number, channel: number) =>
    (await db.storage.from(BUCKET).createSignedUrl(picturePath(recorder, channel), 3600)).data?.signedUrl ?? null;
  const saved = async (recorder: number, channel: number) => {
    const { data } = await db.rpc('cos_nvr_read_v1');
    return ((data ?? []) as any[]).find(r => Number(r.recorder) === recorder && r.channel === channel)?.taken_at ?? null;
  };
  const one = async (recorder: number, channel: number) => {
    const { data } = await db.rpc('cos_nvr_target_v1', { p_recorder: recorder, p_channel: channel });
    const t = (data ?? [])[0];
    if (!t) return reply({ error: 'COS has no recorder camera with that number.' }, 404);
    const row = { recorder, channel, ok: false, error: null as string | null, bytes: null as number | null };
    try { row.bytes = (await capture({ ...t, channels: [channel] }, channel)).bytes; row.ok = true; } catch (e) { row.error = plain(e); }
    const { data: n, error: bad } = await db.rpc('cos_nvr_save_v1', { p_rows: [row] });
    if (bad || n !== 1) return reply({ error: 'No confirmed capture time.' }, 502);
    if (!row.ok) return reply({ error: 'No picture: ' + row.error + '.' }, 502);
    return reply({ id: pictureId(recorder, channel), takenAt: await saved(recorder, channel), url: await link(recorder, channel), bytes: row.bytes });
  };

  const secret = request.headers.get('x-camera-cron-secret');
  if (secret) {
    const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: secret });
    if (valid !== true) return reply({ error: 'Forbidden' }, 403);
    if (body.action === 'rotate') {
      // answered at once: the database sends its timed requests in groups and holds the next group until the slowest of
      // this one answers (seen 24 Dec 2026), so this run must not keep the holiday and firmware jobs waiting
      const work = rotate(db, capture).then(r => console.log(JSON.stringify(r)), e => console.error('recorder pictures failed: ' + String(e?.message || e)));
      EdgeRuntime.waitUntil(work);
      return reply({ ok: true, started: true }, 202);
    }
    if (body.action === 'probe' && camera(body)) return one(body.recorder, body.channel);
    return reply({ error: 'Invalid request' }, 400);
  }

  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply({ error: 'Sign in to COS to continue.' }, 401);
  let ok = false;
  try { ok = await ownerOrIt(token); } catch { return reply({ error: 'Your sign-in could not be checked.' }, 503); }
  if (!ok) return reply({ error: 'Camera pictures are for COS Owner and IT accounts.' }, 403);

  if (body.action === 'read') {
    const { data, error } = await db.rpc('cos_nvr_read_v1');
    if (error) return reply({ error: 'The recorder pictures are unavailable right now.' }, 503);
    const rows = (data ?? []) as any[], urls = new Map<string, string>();
    const paths = rows.flatMap(r => [...(r.taken_at ? [picturePath(Number(r.recorder), r.channel)] : []), ...(r.thumb ? [r.thumb as string] : [])]);
    for (let k = 0; k < paths.length; k += 200) {
      const { data: signed } = await db.storage.from(BUCKET).createSignedUrls(paths.slice(k, k + 200), 3600);
      for (const s of signed ?? []) if (s.signedUrl && s.path && !s.error) urls.set(s.path, s.signedUrl);
    }
    return reply({ cameras: rows.map(r => {
      // the JPEG kept for this very picture is `thumb`; an older one is handed out with its own time
      const same = r.thumb && r.taken_at && Math.floor(Date.parse(r.taken_at) / 1000) === Math.floor(Date.parse(r.thumb_at) / 1000);
      const jpeg = r.thumb ? urls.get(r.thumb) ?? null : null;
      return { id: Number(r.id), recorder: Number(r.recorder), channel: r.channel, unit: r.unit_key, camera: 'Camera ' + r.channel, placement: r.placement, customer: r.customer,
        takenAt: r.taken_at, triedAt: r.tried_at, ok: r.ok, error: r.error, url: r.taken_at ? urls.get(picturePath(Number(r.recorder), r.channel)) ?? null : null,
        thumb: same ? jpeg : null, lastThumb: same ? null : jpeg, lastThumbAt: same || !jpeg ? null : r.thumb_at };
    }) });
  }
  if (body.action === 'snap' && camera(body)) {
    if (body.auto === true) {
      const { data: state, error } = await db.rpc('cos_nvr_card_claim_v1', { p_recorder: body.recorder, p_channel: body.channel, p_pid: String(body.pid ?? '') });
      if (error) return reply({ error: 'Picture check unavailable.' }, 503);
      if (state === 'denied') return reply({ error: 'No verified Field camera.' }, 409);
      if (state === 'saved') {
        const takenAt = await saved(body.recorder, body.channel), url = await link(body.recorder, body.channel);
        if (takenAt && url) return reply({ id: pictureId(body.recorder, body.channel), takenAt, url });
      }
      if (state !== 'capture') return new Response(null, { status: 204, headers: headers(request) });
    }
    return one(body.recorder, body.channel);
  }
  return reply({ error: 'The request could not be read.' }, 400);
});
