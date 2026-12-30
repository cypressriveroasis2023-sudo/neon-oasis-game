// cos-camera-restart: the Reset button on the camera card (James, 17 Dec 2026: "I want there to be a reset button on the
// camera card somewhere in COS"; 7:49 AM: "bring the reset for all units"). It restarts ONE device, the same as its own
// Restart: an Alibi camera (a Ranger's too) is off for about two minutes, an Alibi recorder and every camera on it for
// about five. It comes back with every setting as it was. It is not a factory reset and changes no setting.
//
// Small and standalone, on Tech Check (where camera_devices lives). COS Owner and IT only, checked on their own sign-in
// (verify_jwt off, as cos-camera-settings). Alibi cameras and recorders. The camera login stays on the server.
// A recorder gets ONE sign-in try with the password it is known to take, and thirty minutes between restarts.
// Before anything is sent:
//   - the device must be this unit's, active, at the address COS has proven for it (rules.ts targetOf)
//   - no firmware update may be unfinished on it (public.cos_fw_list_v1); a restart in the middle of one can ruin it
//   - ten minutes between restarts of one camera, three tries in ten minutes (public.cos_cam_setting_recent_v1)
//   - COS signs in and the camera must show the serial number COS has for it
//   - who asked is written to the camera settings log (public.cos_cam_setting_log_v1, setting "reboot")
// Then one PUT /LAPI/V1.0/System/Reboot, and the answer is logged. No new table, function or schedule.
//
// Switch: function secret CAMERA_RESTART_OFF=yes turns it off everywhere.
// Test path: the scheduler secret with {"lab": true} may restart a camera on the shop lab unit only (rules.ts LAB_UNITS).
// Automatic path (30 Dec 2026): the scheduler secret with {"auto": true}, only for a device cos-sd-check marked restart_due.
// Runs from us-east-1 (the client asks for it), like the other camera functions: the routers refuse some regions.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { get, login, put, type Session } from './camera.ts';
import { listCameras, restartOne, type AvLogin } from './avigilon.ts';
import { cameraName, isAvigilonAction, portRows, readAvigilon, unitTarget } from './avigilonRules.ts';
import { firmwareBusy, INFO, LAB_UNITS, LOGIN, outcomeOf, passwordsFor, plainError, readRequest, REBOOT, SETTING, targetOf, tooSoon, WEB_PORTS, type Device } from './rules.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const OFF = /^(yes|on|true|1)$/i.test(Deno.env.get('CAMERA_RESTART_OFF') ?? '');
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const COLUMNS = 'id,unit_key,device_name,device_model,device_serial,public_ip,activation_state,monitoring_enabled,source,source_metadata';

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

/** Only the sign-in, the camera's own details and the restart, only to this camera's address and port. */
function fence(host: string, port: number): typeof fetch {
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    if (u.protocol !== 'http:' || u.hostname !== host || Number(u.port || 80) !== port || !WEB_PORTS.includes(port)) return Promise.reject(new Error('blocked host'));
    const ok = (m === 'PUT' && (u.pathname === LOGIN || u.pathname === REBOOT)) || (m === 'GET' && u.pathname === INFO);
    if (!ok) return Promise.reject(new Error('blocked ' + m + ' ' + u.pathname));
    return fetch(input, { ...init, redirect: 'error' });
  }) as typeof fetch;
}

Deno.serve(async request => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });
  const no = (message: string, status = 409, code = 'refused') => reply({ ok: false, code, message }, status);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return no('Use POST.', 405);
  if (!URL_ || !SERVICE) return no('Camera restart is unavailable.', 503);
  if (OFF) return no('Camera restart from COS is switched off right now.', 503, 'off');
  let body: unknown;
  try { body = await request.json(); } catch { return no('The request could not be read.', 400); }
  if (isAvigilonAction(body)) return avigilon(request, body, reply, no);
  const ask = readRequest(body);
  if (!ask) return no('The request could not be read.', 400);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  let who: Who;
  if (ask.auto) {
    // 30 Dec 2026 (James: "you trigger it to fix all that stuff"): the SD check's automatic fix, with the scheduler secret,
    // and only for a device it has just marked to restart for last night's recording problem (public.cos_sd_autofix_may_restart_v1).
    // Every check below still applies.
    let valid = false, marked = false;
    try { valid = (await db.rpc('verify_camera_health_cron_secret', { candidate: request.headers.get('x-camera-cron-secret') })).data === true; } catch { /* refused below */ }
    if (valid) try { marked = (await db.rpc('cos_sd_autofix_may_restart_v1', { p_camera: ask.cameraId })).data === true; } catch { /* refused below */ }
    if (!valid || !marked) return no('Forbidden', 403);
    who = { id: '', email: 'COS automatic fix (SD check)' };
  } else if (ask.lab) {
    let valid = false;
    try { valid = (await db.rpc('verify_camera_health_cron_secret', { candidate: request.headers.get('x-camera-cron-secret') })).data === true; } catch { /* refused below */ }
    if (!valid || !LAB_UNITS.has(ask.unit)) return no('Forbidden', 403);
    who = { id: '', email: 'COS test (shop lab unit only)' };
  } else {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!token || token.length > 8192) return no('Sign in to COS to continue.', 401);
    let found: Who | null = null;
    try { found = await ownerOrIt(token); } catch { return no('Your sign-in could not be checked.', 503); }
    if (!found) return no('Restarting a camera is for COS Owner and IT accounts.', 403);
    who = found;
  }

  // 1. Which camera, and is it one COS restarts.
  const { data: row, error: rowError } = await db.from('camera_devices').select(COLUMNS).eq('id', ask.cameraId).maybeSingle();
  if (rowError) return no('COS could not read this camera right now. Nothing was sent.', 503);
  // The address COS's other camera tools have proven for it (a Ranger on 80, a recorder on 81). None is not an error.
  let proven: { host?: unknown; port?: unknown } | null = null;
  try { const t = await db.rpc('cos_wall_targets_v1', { p_limit: 1, p_camera: ask.cameraId }); proven = !t.error && Array.isArray(t.data) ? (t.data[0] ?? null) : null; } catch { /* own port below */ }
  const target = targetOf(row as Device | null, ask.unit, proven);
  if (!target.ok) return no(target.message, 409, target.code);
  const word = target.kind === 'recorder' ? 'recorder' : 'camera';

  // 2. Never in the middle of a firmware update. If COS cannot tell, it does not send.
  const jobs = await db.rpc('cos_fw_list_v1');
  const busy = jobs.error ? null : firmwareBusy(jobs.data, ask.cameraId);
  if (busy === null) return no('COS could not check for a firmware update on this ' + word + '. Nothing was sent. Try again.', 503);
  if (busy) return no('This ' + word + ' has a firmware update in progress. A restart now could ruin it. Wait until the update is done.', 409, 'firmware');

  // 3. Ten minutes between restarts of one camera, thirty for a recorder.
  const recent = await db.rpc('cos_cam_setting_recent_v1', { p_camera: ask.cameraId, p_limit: 50 });
  const wait = recent.error ? undefined : tooSoon(recent.data, Date.now(), target.kind);
  if (wait === undefined) return no('COS could not read this ' + word + '\'s restart history. Nothing was sent. Try again.', 503);
  if (wait) return no(wait.message, 409, wait.code);

  // 4. Sign in. A camera: each saved password once, and only after the camera refused the one before.
  //    A recorder: one try, with the one password it is known to take, so its account is never locked.
  const { data: cred } = await db.rpc('get_camera_playback_secrets');
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if (!c0?.username) return no('COS has no stored camera login. Nothing was sent.', 503);
  let hint: unknown = 0;
  if (target.kind === 'recorder') {
    const h = await db.from('camera_login_hints').select('password_index').eq('camera_device_id', ask.cameraId).maybeSingle();
    if (h.error) return no('COS could not read which login this recorder takes. Nothing was sent. Try again.', 503);
    hint = Number(h.data?.password_index ?? 0);
  }
  const passwords = passwordsFor(target.kind, c0.password, c0.alt_passwords, hint);
  if (!passwords.length) return no('COS has no stored login for this ' + word + '. Nothing was sent.', 503);
  const log = async (ok: boolean, answer: string) => {
    try {
      const r = await db.rpc('cos_cam_setting_log_v1', { p: { camera_device_id: ask.cameraId, unit_key: target.unit, camera: target.name, setting: SETTING,
        before: null, sent: { path: REBOOT, method: 'PUT' }, after: null, ok, answer: answer.slice(0, 200), by_user: who.id, by_email: who.email } });
      return !r.error && /^[1-9]\d*$/.test(String(r.data));
    } catch { return false; }
  };
  // The try is written down first, so three tries in ten minutes are counted even when the camera never answers.
  if (!await log(false, 'requested: not yet sent')) return no('COS could not write this restart to its log, so nothing was sent. Try again.', 503);
  const f = fence(target.host, target.port);
  let s: Session | null = null;
  try {
    let last: unknown = null;
    for (const pw of passwords) {
      try { s = await login(f, target.host, target.port, c0.username, pw); break; }
      catch (e) { last = e; if (!/login refused/i.test(String((e as Error)?.message || e))) break; }
    }
    if (!s) throw last ?? new Error('login refused');
  } catch (e) {
    const message = plainError(e, target.kind);
    await log(false, 'not sent: ' + (/refused the stored/.test(message) ? word + ' refused the COS login' : word + ' did not answer'));
    return no(message, 502, 'unreachable');
  }

  // 5. An address is not a device. What answers at this address must show the serial COS has for this camera or recorder.
  let seen = '';
  try { const info = await get(s, INFO); seen = info.json?.ResponseCode === 0 ? String(info.json?.Data?.SerialNumber ?? '').trim() : ''; } catch { /* refused below */ }
  if (!seen || seen !== target.serial) {
    await log(false, 'not sent: ' + (seen ? 'another serial number at this address' : word + ' did not show its serial number'));
    return no(seen ? 'The ' + word + ' at this address is not the one COS has on this card (the serial number is different). Nothing was sent. Check the unit IP under Fix the record.'
      : 'The ' + word + ' would not show its serial number, so COS could not be sure which device this is. Nothing was sent.', 409, 'identity');
  }

  // 6. The restart. One request, never repeated.
  let answer: Awaited<ReturnType<typeof put>> | null = null;
  try { answer = await put(s, REBOOT); } catch { /* no answer: it may already be restarting */ }
  const outcome = outcomeOf(answer, target.kind);
  const logged = await log(outcome.state === 'sent', outcome.answer);
  const sent = outcome.state === 'sent' || outcome.state === 'unconfirmed';
  return reply({ ok: sent, state: outcome.state, kind: target.kind, unit: target.unit, camera: target.name, at: new Date().toISOString(),
    message: outcome.message + (logged ? '' : ' COS could not save the result to its log.') }, sent ? 200 : 502);
});

// ---------- Snipers and CAM Vs (avigilon.ts) ----------
// list: Owner/IT, or the scheduler secret with lab:true (read only, any Sniper / CAM V). restart: Owner/IT only.
async function avigilon(request: Request, body: unknown, reply: (b: unknown, s?: number) => Response, no: (m: string, s?: number, c?: string) => Response) {
  const ask = readAvigilon(body);
  if (!ask) return no('The request could not be read.', 400);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  let who: Who;
  if (ask.lab) {
    let valid = false;
    try { valid = (await db.rpc('verify_camera_health_cron_secret', { candidate: request.headers.get('x-camera-cron-secret') })).data === true; } catch { /* refused below */ }
    if (!valid) return no('Forbidden', 403);
    who = { id: '', email: 'COS test (read only)' };
  } else {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!token || token.length > 8192) return no('Sign in to COS to continue.', 401);
    let found: Who | null = null;
    try { found = await ownerOrIt(token); } catch { return no('Your sign-in could not be checked.', 503); }
    if (!found) return no('Restarting a camera is for COS Owner and IT accounts.', 403);
    who = found;
  }
  const rows = await db.from('camera_devices').select('id,unit_key,device_model,device_type,public_ip,activation_state,do_not_use')
    .or('device_model.eq.Sniper,device_type.ilike.*camv*,device_type.ilike.*sniper*').limit(500);
  if (rows.error) return no('COS could not read this unit right now. Nothing was sent.', 503);
  const t = unitTarget(rows.data as any[], ask.unit);
  if (!t.ok) return no(t.message, 409, t.code);
  const user = Deno.env.get('avigilon_username') ?? '';
  const pws = [Deno.env.get('avigilon_password'), Deno.env.get('avigilon_password_2')].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
  if (!user || !pws.length) return no('COS has no stored Avigilon login. Nothing was sent.', 503);
  const login: AvLogin = { user, pws };

  if (ask.action === 'list') {
    const cameras = await listCameras(t.host, login);
    const recent = await db.rpc('cos_cam_setting_recent_v1', { p_camera: t.id, p_limit: 50 });
    const last = (port: number) => {
      const r = portRows(recent.error ? [] : recent.data, port).find((x: any) => /^sent\b/i.test(String(x.answer ?? '')));
      return r ? { at: r.at, by: r.by ?? null } : null;
    };
    return reply({ ok: true, unit: t.unit, cameras: cameras.map(c => ({ ...c, restarted: last(c.port) })), at: new Date().toISOString() });
  }

  // restart: ten minutes between restarts of one camera, three tries in ten minutes (the Alibi rules, per port).
  const recent = await db.rpc('cos_cam_setting_recent_v1', { p_camera: t.id, p_limit: 50 });
  const wait = recent.error ? undefined : tooSoon(portRows(recent.data, ask.port), Date.now(), 'camera');
  if (wait === undefined) return no('COS could not read this camera\'s restart history. Nothing was sent. Try again.', 503);
  if (wait) return no(wait.message, 409, wait.code);
  // The serial COS restarts is the one this camera shows right now, read just before, never a typed one.
  const cams = await listCameras(t.host, login);
  const cam = cams.find(c => c.port === ask.port);
  if (!cam) return no('No Avigilon camera answered on port ' + ask.port + '. Nothing was sent.', 502, 'unreachable');
  if (!cam.login || !cam.serial) return no('The camera on port ' + ask.port + ' refused the stored Avigilon login. Nothing was sent.', 502, 'unreachable');
  const name = cameraName(t.unit, ask.port);
  const log = async (ok: boolean, answer: string) => {
    try {
      const r = await db.rpc('cos_cam_setting_log_v1', { p: { camera_device_id: t.id, unit_key: t.unit, camera: name, setting: SETTING,
        before: { port: ask.port, serial: cam.serial, model: cam.model }, sent: { onvif: 'SystemReboot', port: ask.port }, after: null, ok, answer: answer.slice(0, 200), by_user: who.id, by_email: who.email } });
      return !r.error && /^[1-9]\d*$/.test(String(r.data));
    } catch { return false; }
  };
  if (!await log(false, 'requested: not yet sent')) return no('COS could not write this restart to its log, so nothing was sent. Try again.', 503);
  const r = await restartOne(t.host, ask.port, cam.serial, login);
  const words: Record<string, [boolean, string, string]> = {
    sent: [true, 'sent: SystemReboot accepted', 'Restart sent. The camera is off for about 3 minutes. Then check it again.'],
    unconfirmed: [true, 'sent, not confirmed: no answer to SystemReboot', 'Restart sent, but the camera did not confirm it. Check it again in about 3 minutes.'],
    refused: [false, 'not sent: camera refused the Avigilon login', 'The camera refused the stored Avigilon login. Nothing was sent.'],
    identity: [false, 'not sent: another serial number on this port', 'A different camera answered on this port just now. Nothing was sent. Open the card again and try once more.'],
    unreachable: [false, 'not sent: camera did not answer', 'The camera did not answer. Nothing was sent.'],
  };
  const [sent, answer, message] = words[r.state];
  const logged = await log(r.state === 'sent', answer);
  return reply({ ok: sent, state: r.state, kind: 'avigilon', unit: t.unit, camera: name, port: ask.port, at: new Date().toISOString(),
    message: message + (logged ? '' : ' COS could not save the result to its log.') }, sent ? 200 : 502);
}
