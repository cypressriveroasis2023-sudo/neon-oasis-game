// cos-camera-desk: the unit card's Camera Desk (James, 11 Dec 2026: "make a tool that will help you get into the camera,
// read info on the interface that i ask for, and pull video clips if requested" -> "a", incident pulls first).
// COS Owner and IT only, checked on their own sign-in (verify_jwt off, as cos-helios-speaker-check).
// Alibi cameras only (VCC records, model ALI-*). READ-ONLY at the camera: LAPI login PUT, GET DeviceInfo, GET record
// search, and RTSP DESCRIBE/SETUP/PLAY/TEARDOWN on the replay stream. No camera setting is ever written.
// The camera login comes from get_camera_playback_secrets on the server and is never sent to the app.
// Actions:
//   cameras {unit}                      -> the unit's Alibi cameras (id, name, model, port)
//   info    {camera_id}                 -> model, firmware, serial, and whether the serial matches COS
//   search  {camera_id, begin, end}     -> recorded segments (continuous / motion) on the camera's SD card, max 24 h
//   clip    {camera_id, begin, seconds} -> MP4 of the recording, max 55 s, saved privately, link for 7 days
//                                          (fast replay first, normal speed if the camera refuses it; real picture size)
//   clips   {unit}                      -> clips already pulled for this unit (last 30 days), fresh 2-hour links
// The camera allows one playback session at a time, so one clip per request.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { CAM_PORTS, get, guarded, INFO, login, SEARCH } from './camera.ts';
import { pullClip, toMp4 } from './clip.ts';
import { avcSize, hevcSize } from './sps.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const BUCKET = 'incident-review';
const MAX_CLIP_S = 55, MAX_SEARCH_S = 24 * 3600;
const norm = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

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
/** Owner and IT only, active, not archived. */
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

type Cam = { id: number; unit_key: string; device_name: string; device_model: string | null; device_serial: string | null; public_ip: string | null; source_metadata: any; activation_state: string | null };
const COLS = 'id, unit_key, device_name, device_model, device_serial, public_ip, source_metadata, activation_state';
const alibi = (c: Cam) => /^ALI-/i.test(String(c.device_model ?? '')) && c.activation_state !== 'deactivated';
function address(c: Cam) {
  const host = String(c.source_metadata?.publicIp || c.public_ip || '').replace('/32', '');
  const port = Number(String(c.source_metadata?.localIp ?? '').split('.').pop()) * 100;
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) throw new Error('COS has no IP address for this camera.');
  if (!CAM_PORTS.includes(port)) throw new Error('COS has no port for this camera.');
  return { host, port };
}
const plainError = (e: unknown) => {
  const m = String((e as Error)?.message || e);
  if (/refused|timed? ?out|abort|unreachable|connect/i.test(m)) return 'The camera did not answer. It may be offline or its router may be down.';
  if (/login refused|digest/i.test(m)) return 'The camera refused the stored COS login.';
  return m.slice(0, 200);
};

Deno.serve(async request => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply({ error: 'The Camera Desk is unavailable.' }, 503);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply({ error: 'Sign in to COS to continue.' }, 401);
  let who: Who | null = null;
  try { who = await ownerOrIt(token); } catch { return reply({ error: 'Your sign-in could not be checked.' }, 503); }
  if (!who) return reply({ error: 'The Camera Desk is for COS Owner and IT accounts.' }, 403);

  let body: Record<string, unknown> = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* */ }
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const action = String(body.action ?? '');

  // ---- by unit ----
  if (action === 'cameras' || action === 'clips') {
    const unit = norm(body.unit);
    if (!unit || unit.length > 80) return reply({ error: 'Which unit?' }, 400);
    const { data, error } = await db.from('camera_devices').select(COLS).not('unit_key', 'is', null).limit(5000);
    if (error) return reply({ error: 'Camera list unavailable right now.' }, 503);
    const cams = ((data ?? []) as Cam[]).filter(c => norm(c.unit_key) === unit && alibi(c))
      .sort((a, b) => String(a.source_metadata?.localIp ?? '').localeCompare(String(b.source_metadata?.localIp ?? '')));
    if (action === 'cameras') {
      return reply({ cameras: cams.map(c => ({ id: c.id, name: c.device_name, model: c.device_model,
        port: Number(String(c.source_metadata?.localIp ?? '').split('.').pop()) * 100 || null })) });
    }
    if (!cams.length) return reply({ clips: [] });
    const since = new Date(Date.now() - 30 * 86400_000).toISOString();
    const { data: rows, error: e2 } = await db.from('incident_review_clips').select('id, created_at, camera_device_id, camera, begin_unix, seconds, path, bytes, requested_by_email')
      .in('camera_device_id', cams.map(c => c.id)).gte('created_at', since).order('created_at', { ascending: false }).limit(40);
    if (e2) return reply({ error: 'Saved clips unavailable right now.' }, 503);
    // one signing call for every clip (was one call per clip, up to 40 in a row)
    const list = rows ?? [];
    const { data: signed } = list.length ? await db.storage.from(BUCKET).createSignedUrls(list.map(r => r.path), 7200) : { data: [] };
    const urlOf = new Map((signed ?? []).filter((x: any) => x?.signedUrl).map((x: any) => [x.path, x.signedUrl]));
    const clips = [];
    for (const r of list) {
      const url = urlOf.get(r.path);
      if (url) clips.push({ id: r.id, at: r.created_at, cameraId: r.camera_device_id, camera: r.camera, begin: r.begin_unix, seconds: r.seconds, bytes: r.bytes, by: r.requested_by_email || null, url });
    }
    return reply({ clips });
  }

  // ---- by camera ----
  const id = Number(body.camera_id);
  if (!(id > 0)) return reply({ error: 'Which camera?' }, 400);
  const { data: c } = await db.from('camera_devices').select(COLS).eq('id', id).maybeSingle();
  if (!c || !alibi(c as Cam)) return reply({ error: 'The Camera Desk works on Alibi cameras in COS only.' }, 404);
  const cam = c as Cam;
  let addr: { host: string; port: number };
  try { addr = address(cam); } catch (e) { return reply({ error: (e as Error).message }, 409); }
  const { data: cred } = await db.rpc('get_camera_playback_secrets');
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if (!c0?.username) return reply({ error: 'COS has no stored camera login.' }, 503);

  if (action === 'info') {
    try {
      const s = await login(guarded(addr.host), addr.host, addr.port, c0.username, c0.password);
      const d = (await get(s, INFO)).json?.Data ?? {};
      const serial = String(d.SerialNumber ?? '').trim();
      return reply({ camera: cam.device_name, address: addr.host + ':' + addr.port,
        model: d.DeviceModel ?? null, firmware: d.FirmwareVersion ?? null, hardware: d.HardwareVersion ?? null,
        serial: serial || null, serialMatches: !!serial && serial === String(cam.device_serial ?? '').trim(),
        manufacturer: d.Manufacturer ?? null, mac: d.MAC ?? d.Mac ?? null });
    } catch (e) { return reply({ error: plainError(e) }, 502); }
  }

  if (action === 'search') {
    const begin = Math.floor(Number(body.begin)), end = Math.floor(Number(body.end));
    if (!(begin > 1.7e9) || !(end > begin) || end - begin > MAX_SEARCH_S) return reply({ error: 'Pick a time window of 24 hours or less.' }, 400);
    try {
      const s = await login(guarded(addr.host), addr.host, addr.port, c0.username, c0.password);
      const segs: { begin: number; end: number; motion: boolean }[] = [];
      let total = 0;
      for (let b = begin; b < end; b += 6 * 3600) {           // six-hour asks keep each answer small
        const e = Math.min(end, b + 6 * 3600);
        const r = await get(s, SEARCH, `Begin=${b}&End=${e}`);
        if (r.http !== 200 || !r.json?.Data) throw new Error('The camera would not list its recordings (HTTP ' + r.http + ').');
        const d = r.json.Data;
        total += Number(d.Total ?? 0);
        for (const x of Array.isArray(d.RecordInfos) ? d.RecordInfos : []) {
          const xb = Number(x.Begin), xe = Number(x.End);
          if (xb > 0 && xe > xb) segs.push({ begin: xb, end: xe, motion: Number(x.RecordType) !== 1 });
        }
      }
      segs.sort((a, b) => a.begin - b.begin);
      return reply({ camera: cam.device_name, begin, end, segments: segs, listed: segs.length, total });
    } catch (e) { return reply({ error: plainError(e) }, 502); }
  }

  if (action === 'clip') {
    const t = Math.floor(Number(body.begin));
    const seconds = Math.min(MAX_CLIP_S, Math.max(5, Math.floor(Number(body.seconds ?? 30))));
    if (!(t > 1.7e9) || t > Date.now() / 1000) return reply({ error: 'Pick a start time in the past.' }, 400);
    try {
      // 12 Dec 2026 (James: "It's slow"): ask for the recording as fast as the camera can send it (ONVIF replay, no rate
      // control). Solar Spotter 013 Cam 1: 15 s came back in 2.4 s instead of 15.6 s, same 121 frames. A camera that
      // refuses it, or sends nothing that way, is asked again at normal speed.
      let r = await pullClip(addr.host, addr.port + 54, '/media/record1', t, seconds, c0.username, c0.password, true, 25_000);
      if (!r.aus.length) r = await pullClip(addr.host, addr.port + 54, '/media/record1', t, seconds, c0.username, c0.password, false, 40_000);
      if (!r.aus.length || !r.sps || !r.pps || (r.hevc && !r.vps)) return reply({ error: 'The camera sent no recorded video for that time. It may not have been recording then.' }, 404);
      const videoSeconds = Math.round(((r.aus[r.aus.length - 1].ts - r.aus[0].ts) / 90000) * 10) / 10;
      // 12 Dec 2026 (James: picture in a corner of a green box): the size comes from the stream's own header.
      // The replay's SDP has none, and the old 1920x1080 guess drew a 720x576 recording in the top-left corner.
      const [w, h] = (r.hevc ? hevcSize(r.sps) : avcSize(r.sps)) ?? [r.width, r.height];
      const mp4 = toMp4(r.aus, r.sps, r.pps, w, h, r.hevc ? r.vps : null);
      r.aus.length = 0;
      const safe = (v: string) => v.replace(/[^A-Za-z0-9_.-]+/g, '_');
      const path = `desk/${safe(cam.unit_key)}/${safe(cam.device_name)}/clip_${t}_${seconds}s.mp4`;
      const { error } = await db.storage.from(BUCKET).upload(path, new Blob([mp4], { type: 'video/mp4' }), { contentType: 'video/mp4', upsert: true });
      if (error) return reply({ error: 'The clip could not be saved.' }, 502);
      const { data: s } = await db.storage.from(BUCKET).createSignedUrl(path, 7 * 86400);
      await db.from('incident_review_clips').insert({ camera_device_id: id, camera: cam.device_name, begin_unix: t, seconds: videoSeconds, path, bytes: mp4.length,
        signed_url: s?.signedUrl, case_label: 'camera-desk', requested_by: who.id, requested_by_email: who.email }).then(() => {}, () => {});
      return reply({ camera: cam.device_name, begin: t, seconds: videoSeconds, codec: r.hevc ? 'H.265' : 'H.264', size: `${w}x${h}`, bytes: mp4.length, url: s?.signedUrl ?? null });
    } catch (e) { return reply({ error: plainError(e) }, 502); }
  }

  return reply({ error: 'The request could not be read.' }, 400);
});
