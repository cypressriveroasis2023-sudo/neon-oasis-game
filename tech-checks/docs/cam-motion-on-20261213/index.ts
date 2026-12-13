// cos-cam-motion-on-20261213 (Tech Check): one-camera test, James's "Yes" 13 Dec 2026 7:59 AM CT.
// Turns the motion rule on at ONE camera only (Helios 007 Cam 001, camera_devices.id 45).
// The only write is PUT /LAPI/V1.0/Channel/0/Alarm/MotionDetection/Rule with {"Enabled":<0|1>,"Mode":0}.
// Backup of the old setting: app_private.rec_encode_changes id 35 (action motion_rule_backup).
// Body {enable: true|false}; false puts the camera back as it was. Cron secret required.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { crypto } from 'jsr:@std/crypto@1';
import { login, get, LOGIN } from './camera.ts';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ONLY = 45, RULE = '/LAPI/V1.0/Channel/0/Alarm/MotionDetection/Rule';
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
  return { http: res.status, json: j?.Response ?? j, text: j ? undefined : t.slice(0, 300) };
}
Deno.serve(async req => {
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const { data: ok } = await db.rpc('verify_camera_health_cron_secret', { candidate: req.headers.get('x-camera-cron-secret') ?? '' });
  if (ok !== true) return new Response('{"error":"Forbidden"}', { status: 403 });
  const body = await req.json().catch(() => ({}));
  const enable = body.enable === false ? 0 : 1;
  const { data: t } = await db.rpc('cos_wall_targets_v1', { p_limit: 1, p_camera: ONLY });
  const tg = (t ?? [])[0];
  if (!tg) return Response.json({ error: 'camera not reachable in targets' });
  const f = ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    if (u.hostname !== tg.host) return Promise.reject(new Error('blocked host'));
    if (!((m === 'PUT' && (u.pathname === LOGIN || u.pathname === RULE)) || (m === 'GET' && u.pathname === RULE))) return Promise.reject(new Error('blocked ' + m + ' ' + u.pathname));
    return fetch(input, init);
  }) as typeof fetch;
  const { data: cred } = await db.rpc('get_camera_playback_secrets');
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  const passes = [c0.password, ...(c0.alt_passwords ?? [])].filter((x: string, k: number, a: string[]) => !!x && a.indexOf(x) === k);
  let s: any = null, err = '';
  for (const pw of passes) { try { s = await login(f, tg.host, tg.port, c0.username, pw); break; } catch (e) { err = String((e as Error).message); if (!/login refused/.test(err)) break; } }
  if (!s) return Response.json({ error: err });
  const before = await get(s, RULE);
  const sent = { Enabled: enable, Mode: before.json?.Data?.Mode ?? 0 };
  const w = await put(s, RULE, sent);
  const after = await get(s, RULE);
  return Response.json({ camera: tg.camera, before: before.json?.Data, sent, put: { http: w.http, code: w.json?.ResponseCode, text: w.json?.ResponseString ?? w.text }, after: after.json?.Data });
});
