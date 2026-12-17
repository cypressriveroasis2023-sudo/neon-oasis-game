// cos-camera-restart: the Reset button on the camera card (James, 17 Dec 2026: "I want there to be a reset button on the
// camera card somewhere in COS"). It restarts ONE camera, the same as the camera's own Restart: the camera is off for
// about two minutes and comes back with every setting as it was. It is not a factory reset and changes no setting.
//
// Small and standalone, on Tech Check (where camera_devices lives). COS Owner and IT only, checked on their own sign-in
// (verify_jwt off, as cos-camera-settings). Alibi cameras only, never recorders. The camera login stays on the server.
// Before anything is sent:
//   - the camera must be this unit's, active, on its own camera port of a public address (rules.ts targetOf)
//   - no firmware update may be unfinished on it (public.cos_fw_list_v1); a restart in the middle of one can ruin it
//   - ten minutes between restarts of one camera, three tries in ten minutes (public.cos_cam_setting_recent_v1)
//   - COS signs in and the camera must show the serial number COS has for it
//   - who asked is written to the camera settings log (public.cos_cam_setting_log_v1, setting "reboot")
// Then one PUT /LAPI/V1.0/System/Reboot, and the answer is logged. No new table, function or schedule.
//
// Switch: function secret CAMERA_RESTART_OFF=yes turns it off everywhere.
// Test path: the scheduler secret with {"lab": true} may restart a camera on the shop lab unit only (rules.ts LAB_UNITS).
// Runs from us-east-1 (the client asks for it), like the other camera functions: the routers refuse some regions.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { get, login, put, type Session } from './camera.ts';
import { CAM_PORTS, firmwareBusy, INFO, LAB_UNITS, LOGIN, outcomeOf, plainError, readRequest, REBOOT, SETTING, targetOf, tooSoon, type Device } from './rules.ts';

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
    if (u.protocol !== 'http:' || u.hostname !== host || Number(u.port || 80) !== port || !CAM_PORTS.includes(port)) return Promise.reject(new Error('blocked host'));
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
  const ask = readRequest(body);
  if (!ask) return no('The request could not be read.', 400);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  let who: Who;
  if (ask.lab) {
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
  const target = targetOf(row as Device | null, ask.unit);
  if (!target.ok) return no(target.message, 409, target.code);

  // 2. Never in the middle of a firmware update. If COS cannot tell, it does not send.
  const jobs = await db.rpc('cos_fw_list_v1');
  const busy = jobs.error ? null : firmwareBusy(jobs.data, ask.cameraId);
  if (busy === null) return no('COS could not check for a firmware update on this camera. Nothing was sent. Try again.', 503);
  if (busy) return no('This camera has a firmware update in progress. A restart now could ruin it. Wait until the update is done.', 409, 'firmware');

  // 3. Ten minutes between restarts of one camera.
  const recent = await db.rpc('cos_cam_setting_recent_v1', { p_camera: ask.cameraId, p_limit: 50 });
  const wait = recent.error ? undefined : tooSoon(recent.data, Date.now());
  if (wait === undefined) return no('COS could not read this camera\'s restart history. Nothing was sent. Try again.', 503);
  if (wait) return no(wait.message, 409, wait.code);

  // 4. Sign in. Each saved password is tried once, and only after the camera refused the one before.
  const { data: cred } = await db.rpc('get_camera_playback_secrets');
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if (!c0?.username) return no('COS has no stored camera login. Nothing was sent.', 503);
  const passwords = [c0.password, ...((c0.alt_passwords ?? []) as string[])].filter((x, i, a) => !!x && a.indexOf(x) === i);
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
    const message = plainError(e);
    await log(false, 'not sent: ' + (/refused the stored/.test(message) ? 'camera refused the COS login' : 'camera did not answer'));
    return no(message, 502, 'unreachable');
  }

  // 5. An address is not a camera. The camera at this address must show the serial COS has for this camera.
  let seen = '';
  try { const info = await get(s, INFO); seen = info.json?.ResponseCode === 0 ? String(info.json?.Data?.SerialNumber ?? '').trim() : ''; } catch { /* refused below */ }
  if (!seen || seen !== target.serial) {
    await log(false, 'not sent: ' + (seen ? 'another serial number at this address' : 'camera did not show its serial number'));
    return no(seen ? 'The camera at this address is not the one COS has on this card (the serial number is different). Nothing was sent. Check the unit IP under Fix the record.'
      : 'The camera would not show its serial number, so COS could not be sure which camera this is. Nothing was sent.', 409, 'identity');
  }

  // 6. The restart. One request, never repeated.
  let answer: Awaited<ReturnType<typeof put>> | null = null;
  try { answer = await put(s, REBOOT); } catch { /* no answer: the camera may already be restarting */ }
  const outcome = outcomeOf(answer);
  const logged = await log(outcome.state === 'sent', outcome.answer);
  const sent = outcome.state === 'sent' || outcome.state === 'unconfirmed';
  return reply({ ok: sent, state: outcome.state, unit: target.unit, camera: target.name, at: new Date().toISOString(),
    message: outcome.message + (logged ? '' : ' COS could not save the result to its log.') }, sent ? 200 : 502);
});
