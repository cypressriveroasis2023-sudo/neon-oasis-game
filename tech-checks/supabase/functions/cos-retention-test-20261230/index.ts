// cos-retention-test-20261230: ONE-OFF two-week footage test (James, 30 Dec 2026 11:31 AM CT: "Yes but do the lowering to 1
// and see what the quality looks like", and Uniview's advice to turn on Smart Encoding Advanced Mode). Cron secret only.
// action 'measure': pulls the camera's main stream live for up to 30 s (read only), reports the real data rate and saves the
//   first ~8 s as an MP4 in the Operations Manager's Google Drive (COS Footage / <folder>) so the picture can be judged.
// action 'smart': changes ONE thing on ONE camera: main stream (ID 0) SmartEncodeMode to the given mode (0 off, 1 basic,
//   2 advanced); everything else on the page is sent back as read. Answers the page before (the caller saves it in
//   app_private.rec_encode_changes before any change), PUTs, reads back.
// action 'fps': changes ONE thing on ONE camera: main stream (ID 0) FrameRate to the given value; nothing else.
// action 'cap': changes ONE thing on ONE camera: main stream (ID 0) BitRate (the VBR ceiling, kbps); nothing else.
// action 'restore': PUTs the given saved page (body.restore) back exactly. Refuses recorders. Only the stream page, record search and sign-in.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { login, get, dig, SEARCH, LOGIN } from './camera.ts';
import { pullClip, toMp4 } from '../cos-camera-wall/live.ts';
import { avcSize, hevcSize } from '../cos-camera-wall/sps.ts';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const PAGE = '/LAPI/V1.0/Channel/0/Media/Video/Streams/DetailInfos';
const PORTS = [80, 1400, 1500, 1600, 1700];
const rtspPort = (web: number) => web < 1000 ? 554 : web + 54;
function limited(host: string): typeof fetch {
  const real = globalThis.fetch;
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    const ok = u.protocol === 'http:' && u.hostname === host && PORTS.includes(Number(u.port || 80)) &&
      ((m === 'PUT' && (u.pathname === LOGIN || u.pathname === PAGE)) || (m === 'GET' && (u.pathname === PAGE || u.pathname === SEARCH)));
    return ok ? real(input, init) : Promise.reject(new Error(`blocked: ${m} ${u.pathname}`));
  }) as typeof fetch;
}
async function put(s: any, path: string, body: unknown) {
  const uri = s.key ? `${path}?randomKey=${encodeURIComponent(s.key)}` : path;
  const r = await s.f(s.base + uri, { method: 'PUT', headers: { 'content-type': 'application/json', accept: 'application/json', authorization: await dig(s, 'PUT', uri) }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const t = await r.text().catch(() => ''); let j: any = null; try { j = JSON.parse(t); j = j?.Response ?? j; } catch { /* */ }
  return { http: r.status, code: j?.ResponseCode ?? null, status: j?.StatusString ?? j?.ResponseString ?? null };
}
async function session(host: string, port: number, user: string, passes: string[]) {
  let last: unknown = null; const now = Math.floor(Date.now() / 1000);
  for (const p of passes) {
    try {
      const s = await login(limited(host), host, port, user, p);
      if ((await get(s, SEARCH, `Begin=${now - 3600}&End=${now - 3540}`)).http !== 401) return { s, p };
      last = new Error('record search HTTP 401');
    } catch (e) { last = e; if (!/login refused/i.test(String((e as Error)?.message || e))) break; }
  }
  throw last ?? new Error('no stored camera login');
}
async function driveToken(): Promise<string> {
  const c = ['TECHCHECK_GOOGLE_CLIENT_ID', 'TECHCHECK_GOOGLE_CLIENT_SECRET', 'TECHCHECK_GOOGLE_REFRESH_TOKEN'].map(n => String(Deno.env.get(n) || ''));
  if (c.some(v => !v)) throw new Error('drive: Google is not connected in COS.');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c[0], client_secret: c[1], refresh_token: c[2], grant_type: 'refresh_token' }), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('drive: the Google connection needs reconnecting.');
  return j.access_token;
}
async function driveApi(tok: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: 'Bearer ' + tok, ...(init.headers || {}) }, signal: AbortSignal.timeout(60000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('drive: Google Drive answered ' + r.status + '.');
  return j;
}
async function driveFolder(tok: string, name: string, parent: string | null, prop: Record<string, string>) {
  const q = [`mimeType='application/vnd.google-apps.folder'`, `trashed=false`, ...Object.entries(prop).map(([k, v]) => `appProperties has { key='${k}' and value='${v.replace(/'/g, "\\'")}' }`)];
  if (parent) q.push(`'${parent}' in parents`);
  const found = await driveApi(tok, 'https://www.googleapis.com/drive/v3/files?fields=files(id)&pageSize=1&q=' + encodeURIComponent(q.join(' and ')));
  if (found.files?.[0]?.id) return found.files[0].id as string;
  const made = await driveApi(tok, 'https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', appProperties: prop, ...(parent ? { parents: [parent] } : {}) }) });
  return made.id as string;
}
async function driveSave(mp4: Uint8Array, fileName: string, folder: string) {
  const tok = await driveToken();
  const root = await driveFolder(tok, 'COS Footage', null, { cos: 'footage-root' });
  const sub = await driveFolder(tok, folder, root, { cos: 'footage-request', req: folder.slice(0, 100) });
  const b = 'cos_' + crypto.randomUUID();
  const meta = JSON.stringify({ name: fileName, parents: [sub], mimeType: 'video/mp4' });
  const body = new Blob(['--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n--' + b + '\r\nContent-Type: video/mp4\r\n\r\n', mp4, '\r\n--' + b + '--']);
  const f = await driveApi(tok, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
  return { id: f.id as string, link: (f.webViewLink as string) || 'https://drive.google.com/file/d/' + f.id + '/view' };
}
// action 'recipe' (James 11:54 AM CT "yes lets go"): for each {id, host, port, cap}, ONE PUT of the main stream with
// SmartEncodeMode 2, FrameRate no higher than 15 and BitRate no higher than cap; nothing else on the page changes, and a
// value already lower is left. Cameras one after another (never two at once), read back after each. Answers before/sent/after
// per camera for app_private.rec_encode_changes.
async function recipeBatch(db: any, items: any[]) {
  const { data: cred } = await db.rpc('get_camera_playback_secrets'); const c0 = Array.isArray(cred) ? cred[0] : cred;
  const passes = [c0.password, ...(c0.alt_passwords ?? [])].filter((x: string, k: number, a: string[]) => !!x && a.indexOf(x) === k);
  const out: any[] = [];
  for (const it of (Array.isArray(items) ? items : []).slice(0, 12)) {
    const r: any = { id: Number(it.id) };
    try {
      const { data: dev } = await db.from('camera_devices').select('id, unit_key, device_name, public_ip, source_metadata').eq('id', r.id).single();
      if (!dev || dev.source_metadata?.localIp === '192.168.10.19') throw new Error('not an SD camera');
      const host = String(dev.public_ip ?? ''), web = Number(it.port), cap = Number(it.cap);
      if (!host || host !== String(it.host) || !PORTS.includes(web) || !(cap >= 1024 && cap <= 8192)) throw new Error('bad item');
      Object.assign(r, { unit: dev.unit_key, camera: dev.device_name });
      const { s } = await session(host, web, c0.username, passes);
      const before = (await get(s, PAGE)).json?.Data;
      if (!before?.VideoStreamInfos) throw new Error('stream page did not answer');
      const want = structuredClone(before);
      const main = want.VideoStreamInfos.find((v: any) => v?.ID === 0)?.VideoEncodeInfo;
      if (!main) throw new Error('no main stream');
      if ('SmartEncodeMode' in main) main.SmartEncodeMode = 2;
      if (Number(main.FrameRate) > 15) main.FrameRate = 15;
      if (Number(main.BitRate) > cap) main.BitRate = cap;
      r.before = before; r.sent = want;
      if (JSON.stringify(want) === JSON.stringify(before)) { r.same = true; out.push(r); continue; }
      r.put = await put(s, PAGE, want);
      r.after = (await get(s, PAGE)).json?.Data;
      const am = r.after?.VideoStreamInfos?.find((v: any) => v?.ID === 0)?.VideoEncodeInfo;
      r.ok = !!am && am.FrameRate === main.FrameRate && am.BitRate === main.BitRate && (!('SmartEncodeMode' in main) || am.SmartEncodeMode === 2);
    } catch (e) { r.error = String((e as Error)?.message || e).slice(0, 200); }
    out.push(r);
  }
  return { results: out };
}
// action 'recorder' (James 11:54 AM CT): on ONE recorder (port 81, ONE sign-in try with its known password, so it can never
// lock), for each camera channel: the main recording streams (ID 0, normal and event) get VBR, SmartEncodeMode 2, FrameRate
// no higher than 15 and BitRate no higher than 2048; sub stream and everything else unchanged. Read back per channel.
// With body.restore ({channel: page}) it PUTs those saved pages back exactly instead.
const REC_LOGIN = '/LAPI/V1.0/System/Security/Login';
const REC_PAGE = /^\/LAPI\/V1\.0\/Channels\/\d{1,2}\/Media\/Video\/Streams\/DetailInfos$/;
const REC_CHANNELS = '/LAPI/V1.0/Channels/System/DeviceInfos';
function recLimited(host: string): typeof fetch {
  const real = globalThis.fetch;
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    const ok = u.protocol === 'http:' && u.hostname === host && u.port === '81' && ((m === 'PUT' && (u.pathname === REC_LOGIN || REC_PAGE.test(u.pathname))) ||
      (m === 'GET' && (u.pathname === REC_CHANNELS || REC_PAGE.test(u.pathname))));
    return ok ? real(input, init) : Promise.reject(new Error(`blocked: ${m} ${u.pathname}`));
  }) as typeof fetch;
}
async function recorderRecipe(db: any, id: number, restore: any) {
  const out: any = { id, channels: [] };
  try {
    const { data: dev } = await db.from('camera_devices').select('id, unit_key, public_ip, source_metadata').eq('id', id).single();
    if (!dev || !String(dev.source_metadata?.localIp ?? '').endsWith('.19')) throw new Error('not a recorder');
    out.unit = dev.unit_key;
    const { data: cred } = await db.rpc('get_camera_playback_secrets'); const c0 = Array.isArray(cred) ? cred[0] : cred;
    const { data: hint } = await db.from('camera_login_hints').select('password_index').eq('camera_device_id', id).maybeSingle();
    const k = hint?.password_index ?? 0, pass = k === 0 ? c0.password : ((c0.alt_passwords ?? [])[k - 1] ?? c0.password);
    const s: any = await login(recLimited(dev.public_ip), dev.public_ip, 81, c0.username, pass);
    const chs = ((await get(s, REC_CHANNELS)).json?.Data?.DeviceInfos ?? []) as any[];
    for (const n of chs.filter(c => String(c?.SerialNumber ?? '').trim()).map(c => Number(c.ID))) {
      const path = `/LAPI/V1.0/Channels/${n}/Media/Video/Streams/DetailInfos`;
      const before = (await get(s, path)).json?.Data;
      const row: any = { channel: n, before };
      if (!before?.VideoStreamInfos) { row.error = 'page did not answer'; out.channels.push(row); continue; }
      let want: any;
      if (restore) { want = restore[String(n)]; if (!want) { row.skipped = 'no saved page'; out.channels.push(row); continue; } }
      else {
        want = structuredClone(before);
        for (const v of want.VideoStreamInfos) {
          const e = v?.VideoEncodeInfo; if (v?.ID !== 0 || !e) continue;
          e.BitRateType = 1;
          if ('SmartEncodeMode' in e) e.SmartEncodeMode = 2;
          if (Number(e.FrameRate) > 15) e.FrameRate = 15;
          if (Number(e.BitRate) > 2048) e.BitRate = 2048;
        }
      }
      row.sent = want; row.put = await put(s, path, want);
      row.after = (await get(s, path)).json?.Data;
      out.channels.push(row);
    }
  } catch (e) { out.error = String((e as Error)?.message || e).slice(0, 200); }
  return out;
}
Deno.serve(async req => {
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: req.headers.get('x-camera-cron-secret') ?? '' });
  if (valid !== true) return new Response('forbidden', { status: 403 });
  const body = await req.json().catch(() => ({}));
  if (body.action === 'recipe') return Response.json(await recipeBatch(db, body.items));
  if (body.action === 'recorder') return Response.json(await recorderRecipe(db, Number(body.id), body.restore ?? null));
  const id = Number(body.id), action = String(body.action ?? '');
  const { data: dev } = await db.from('camera_devices').select('id, unit_key, device_name, public_ip, source_metadata').eq('id', id).single();
  if (!dev || dev.source_metadata?.localIp === '192.168.10.19') return Response.json({ error: 'not an SD camera' }, { status: 400 });
  const web = Number(body.port), host = String(dev.public_ip ?? '');
  if (!host || host !== String(body.host ?? '') || !PORTS.includes(web)) return Response.json({ error: 'not this camera address' }, { status: 400 });
  const { data: cred } = await db.rpc('get_camera_playback_secrets'); const c0 = Array.isArray(cred) ? cred[0] : cred;
  const passes = [c0.password, ...(c0.alt_passwords ?? [])].filter((x: string, k: number, a: string[]) => !!x && a.indexOf(x) === k);
  const out: any = { id, unit: dev.unit_key, camera: dev.device_name, action, host_port: web };
  try {
    const { s, p } = await session(host, web, c0.username, passes);
    if (action === 'measure') {
      const secs = Math.min(Number(body.seconds) || 30, 40);
      const r = await pullClip(host, rtspPort(web), '/media/video1', 0, secs, c0.username, p, false, 75_000);
      if (!r.aus.length || !r.sps || !r.pps || (r.hevc && !r.vps)) throw new Error('no video: ' + r.stopReason);
      const bytes = r.aus.reduce((a, x) => a + x.nals.reduce((b, n) => b + n.length, 0), 0);
      const dur = (r.aus[r.aus.length - 1].ts - r.aus[0].ts) / 90000;
      const keys = r.aus.filter(a => a.key).length;
      Object.assign(out, { codec: r.hevc ? 'H.265' : 'H.264', seconds: Math.round(dur * 10) / 10, frames: r.aus.length, keyframes: keys,
        mbps: dur > 0 ? Math.round(bytes * 8 / dur / 10000) / 100 : null, gb_per_day: dur > 0 ? Math.round(bytes / dur * 86400 / 1e7) / 100 : null, stop: r.stopReason });
      const [w, h] = (r.hevc ? hevcSize(r.sps) : avcSize(r.sps)) ?? [r.width, r.height]; out.size = `${w}x${h}`;
      const cut = r.aus.findIndex(a => (a.ts - r.aus[0].ts) / 90000 > 8);
      const mp4 = toMp4(cut > 0 ? r.aus.slice(0, cut) : r.aus, r.sps, r.pps, w, h, r.hevc ? r.vps : null);
      if (body.save !== false) out.drive = await driveSave(mp4, String(body.label || 'clip') + '.mp4', String(body.folder || 'Retention test'));
    } else if (action === 'smart' || action === 'fps' || action === 'cap' || action === 'restore') {
      const before = (await get(s, PAGE)).json?.Data;
      if (!before?.VideoStreamInfos) throw new Error('stream page did not answer');
      out.before = before;
      let want: any;
      if (action === 'smart') {
        const mode = Number(body.mode); if (![0, 1, 2].includes(mode)) throw new Error('mode must be 0, 1 or 2');
        want = structuredClone(before);
        const main = want.VideoStreamInfos.find((v: any) => v?.ID === 0)?.VideoEncodeInfo;
        if (!main || !('SmartEncodeMode' in main)) throw new Error('this camera has no Smart Encoding setting');
        main.SmartEncodeMode = mode;
      } else if (action === 'fps') {
        const fps = Number(body.fps); if (![10, 12, 15, 20, 25, 30].includes(fps)) throw new Error('fps must be 10, 12, 15, 20, 25 or 30');
        want = structuredClone(before);
        const main = want.VideoStreamInfos.find((v: any) => v?.ID === 0)?.VideoEncodeInfo;
        if (!main || !('FrameRate' in main)) throw new Error('this camera has no frame rate setting');
        main.FrameRate = fps;
      } else if (action === 'cap') {
        const cap = Number(body.cap); if (!(cap >= 512 && cap <= 8192)) throw new Error('cap must be 512 to 8192 kbps');
        want = structuredClone(before);
        const main = want.VideoStreamInfos.find((v: any) => v?.ID === 0)?.VideoEncodeInfo;
        if (!main || !('BitRate' in main)) throw new Error('this camera has no bit rate setting');
        main.BitRate = cap;
      } else {
        want = body.restore;
        if (!want?.VideoStreamInfos) throw new Error('no saved page to put back');
      }
      out.sent = want; out.put = await put(s, PAGE, want);
      out.after = (await get(s, PAGE)).json?.Data;
    } else throw new Error('unknown action');
  } catch (e) { out.error = String((e as Error)?.message || e).slice(0, 240); }
  return Response.json(out);
});
