// cos-camera-settings: the unit card's Camera settings (James, 13 Dec 2026: "the options for the cameras in the camera card
// ... toggle things on and off ... draw motion grid ... lights on, motion on, sound on and the plan schedules, in COS";
// "Yes" 8:36 AM CT; "make sure ... you get all the settings we need. ALL" 8:37 AM CT).
// COS Owner and IT only, checked on their own sign-in (verify_jwt off, as cos-camera-desk).
// Alibi cameras only (model ALI-*), never recorders (ALI-NR / ALI-HR). The camera login stays on the server.
// Actions:
//   read {camera_id}                -> every page in pages.ts, read live (GET only), plus the last changes made from COS
//   read {camera_id, keys, include_meta?} -> one short batch of 1–8 named pages and the full page catalog.
//                                      Subsequent batches can skip capabilities and history with include_meta:false.
//   set  {camera_id, key, data, expected} -> one writable page: proves the stored camera serial, compares the editor's
//                                      original value with a fresh read, checks the new value has the camera's shape,
//                                      durably saves its baseline, PUTs it, reads it back even after a lost reply,
//                                      and logs before / sent / after
//                                      with who did it. Only matching readback is a verified save.
//                                      (public.cos_cam_setting_log_v1 -> app_private.camera_setting_changes).
//                                      Undo = set the logged "before" again.
import {withHolidayWriterLock} from "../_shared/holiday-writer-lock.ts";
import { createClient } from 'npm:@supabase/supabase-js@2';
import { crypto } from 'jsr:@std/crypto@1';
import { CAM_PORTS, get, login, LOGIN, PLAN } from './camera.ts';
import { BY_KEY, PAGES, sameShape } from './pages.ts';
import { intrusionHours, sameJson, validateSetting, verifyObserved } from './verification.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const INFO = '/LAPI/V1.0/System/DeviceInfo';
const CAPS = ['/LAPI/V1.0/Channel/0/Alarm/Capabilities', '/LAPI/V1.0/System/Capabilities'];
const READ_PATHS = new Set([INFO, ...CAPS, ...PAGES.map(p => p.path)]);
const WRITE_PATHS = new Set(PAGES.filter(p => p.write).map(p => p.path));
const BATCH_MS = 22_000;
const PAGE_MS = 5_000;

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
function fence(host: string, readOnly: boolean, deadline?: number, recovery = false): typeof fetch {
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    if (u.protocol !== 'http:' || u.hostname !== host || !CAM_PORTS.includes(Number(u.port || 80))) return Promise.reject(new Error('blocked host'));
    const okPut = m === 'PUT' && (u.pathname === LOGIN || (!readOnly && WRITE_PATHS.has(u.pathname)));
    const alternate = readOnly && u.pathname === PLAN;
    const okGet = m === 'GET' && (READ_PATHS.has(u.pathname) || alternate);
    if (!okPut && !okGet) return Promise.reject(new Error('blocked ' + m + ' ' + u.pathname));
    if (!readOnly) return fetch(input, init);
    // Bound the entire camera session, including digest login and the serial check.
    // An unresponsive page must not consume the remaining budget for every other page.
    const remaining = deadline === undefined ? Infinity : deadline - Date.now();
    if (remaining <= 0) return Promise.reject(new Error('Camera read timed out'));
    const setting = okGet && u.pathname !== INFO && !CAPS.includes(u.pathname);
    // A targeted recovery can spend longer on a large body. Never extend the
    // whole session, login, capability requests or save path.
    // Leave time for the compact intrusion week before the digest session ends.
    const retry = recovery && setting && !alternate && u.pathname !== BY_KEY.get('intrusionPlan')?.path;
    const limit = retry ? 17_000 : okGet && u.pathname !== INFO ? PAGE_MS : 15_000;
    if (retry) init = {...init, headers: {...init?.headers, 'accept-encoding': 'gzip', connection: 'close'}};
    return fetch(input, { ...init, redirect: 'error',
      signal: deadline === undefined && !alternate ? init?.signal : AbortSignal.timeout(Math.min(remaining, limit)) });
  }) as typeof fetch;
}

type ReadReason = 'incomplete' | 'unsupported' | 'timeout' | 'session' | 'unavailable';
type Observation = { data: unknown } | { reason: ReadReason; interrupted?: {status: number; expected: number | null; received: number | null} };
async function observe(session: Awaited<ReturnType<typeof login>>, path: string): Promise<Observation> {
  try {
    const response = await get(session, path, '', true);
    const { http, json } = response;
    if (response.interrupted) return { reason: http === 401 ? 'session' : http === 200 ? 'incomplete' : response.timeout ? 'timeout' : 'unavailable',
      interrupted: {status: http, expected: response.expected ?? null, received: response.received ?? null} };
    const code = json?.ResponseCode;
    if (http === 200 && (code === 0 || code === '0') && json.Data != null) return { data: json.Data };
    // Only the camera's explicit answer qualifies. A missing route, malformed
    // reply, generic error or dropped connection cannot establish model support.
    const message = String(json?.ResponseString ?? '').trim();
    if (http === 401 || /^(?:session (?:expired|invalid)|invalid session|not logged in)[.!]?$/i.test(message)) return { reason: 'session' };
    if (http === 408 || http === 504) return { reason: 'timeout' };
    if (http === 200 && /^[1-9]\d*$/.test(String(code)) && /^(?:(?:function|feature|operation|command|request) (?:is )?)?(?:not support(?:ed)?|unsupported)[.!]?$/i.test(message)) {
      return { reason: 'unsupported' };
    }
  } catch (error) {
    if (/timeout|timed? ?out|abort/i.test(String(error))) return { reason: 'timeout' };
  }
  return { reason: 'unavailable' };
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

type Cam = { id: number; unit_key: string; device_name: string; device_model: string | null; device_serial: string | null; activation_state: string | null };
const plainError = (e: unknown) => {
  const m = String((e as Error)?.message || e);
  if (/login refused|digest/i.test(m)) return 'The camera refused the stored COS login.';
  if (/refused|timed? ?out|abort|unreachable|connect/i.test(m)) return 'The camera did not answer. It may be offline or its router may be down.';
  return m.slice(0, 200);
};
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
  const notWritten = (status: string, error: string, http = 409, observed: unknown = null, extra: Record<string, unknown> = {}) =>
    reply({ ok: false, verification: 'not_written', status, matches: false, attempted: false,
      data: observed ?? null, observed: observed ?? null, error, ...extra }, http);
  const id = Math.floor(Number(body.camera_id));
  if (!(id > 0) || id >= 1_000_000) return notWritten('invalid_request', 'Pick a camera.', 400);
  const batch = action === 'read' && body.keys !== undefined;
  let requested = PAGES;
  if (batch) {
    const keys = body.keys;
    if (!Array.isArray(keys) || !keys.length || keys.length > 8 || new Set(keys).size !== keys.length ||
        keys.some(key => typeof key !== 'string' || !BY_KEY.has(key))) {
      return notWritten('invalid_request', 'Choose between one and eight different camera settings.', 400);
    }
    requested = keys.map(key => BY_KEY.get(key)!);
  }
  const page = action === 'set' ? BY_KEY.get(String(body.key ?? '')) : null;
  if (action === 'set' && (!page || !page.write)) return notWritten('invalid_request', 'That setting cannot be changed from COS.', 400);
  if (action === 'set' && (!Object.prototype.hasOwnProperty.call(body, 'expected') || body.expected === null || body.expected === undefined)) {
    return notWritten('refresh_required', 'Read this camera again before saving. COS needs the original setting to check for a newer change.');
  }
  if (action === 'set' && (JSON.stringify(body.data ?? null).length > 60_000 || JSON.stringify(body.expected).length > 60_000)) {
    return notWritten('invalid_request', 'That change is too big.', 400);
  }
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  const { data: c } = await db.from('camera_devices').select('id, unit_key, device_name, device_model, device_serial, activation_state').eq('id', id).maybeSingle();
  const cam = c as Cam | null;
  if (!cam || !/^ALI-/i.test(String(cam.device_model ?? '')) || cam.activation_state === 'deactivated') return notWritten('unavailable', 'Settings work on Alibi cameras only.');
  if (/^ALI-(NR|HR)/i.test(String(cam.device_model ?? ''))) return notWritten('unavailable', 'Recorders are not changed from COS.');
  const { data: t } = await db.rpc('cos_wall_targets_v1', { p_limit: 1, p_camera: id });
  const tg = (t ?? [])[0];
  if (!tg?.host || !CAM_PORTS.includes(Number(tg.port))) return notWritten('unavailable', 'COS has no address for this camera right now (offline or in the shop).');

  const { data: cred } = await db.rpc('get_camera_playback_secrets');
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if (!c0?.username) return notWritten('unavailable', 'COS has no stored camera login.', 503);
  const passwords = [c0.password, ...((c0.alt_passwords ?? []) as string[])].filter((x, i, a) => !!x && a.indexOf(x) === i);
  const deadline = batch ? Date.now() + BATCH_MS : undefined;
  const f = fence(tg.host, action === 'read', deadline, batch && requested.length === 1 && body.include_meta !== false);
  let s: any = null;
  try {
    let last: unknown = null;
    for (const pw of passwords) {
      try { s = await login(f, tg.host, Number(tg.port), c0.username, pw); break; }
      catch (e) { last = e; if (!/login refused/i.test(String((e as Error)?.message || e))) break; }
    }
    if (!s) throw last ?? new Error('login refused');
  } catch (e) { return notWritten('unavailable', plainError(e), 502); }

  const recent = async () => {
    try { return (await db.rpc('cos_cam_setting_recent_v1', { p_camera: id, p_limit: 12 })).data ?? []; }
    catch { return []; } // History availability must not change the observed save outcome.
  };
  const read = async (path: string) => { const r = await get(s, path); return r.json?.ResponseCode === 0 ? (r.json.Data ?? null) : undefined; };

  // An address is not a camera identity. Prove the stored serial before reading
  // settings, and require that proof for every save, including Undo.
  const deviceInfo = action === 'read' ? await observe(s, INFO) : { data: await read(INFO).catch(() => undefined) };
  const info: any = 'data' in deviceInfo ? deviceInfo.data : undefined;
  const storedSerial = String(cam.device_serial ?? '').trim();
  const observedSerial = String(info?.SerialNumber ?? '').trim();
  const identity = { verified: !!storedSerial && storedSerial === observedSerial,
    stored_serial: storedSerial || null, observed_serial: observedSerial || null };
  if (!observedSerial) return notWritten('identity_unverified', 'The camera would not show its serial number. COS could not verify which camera is at this address, so no setting was changed.', 502, null, { identity });
  if (storedSerial && storedSerial !== observedSerial) return notWritten('identity_mismatch', 'The serial number at this address does not match this camera in COS. No setting was changed.', 409, null, { identity });
  if (action === 'set' && !identity.verified) return notWritten('identity_unverified', 'COS has no verified serial number for this camera. Its identity must be confirmed before settings can be saved.', 409, null, { identity });

  if (action === 'read') {
    try {
      const pages = [], unavailable = [], interrupted = [];
      let expired = false;
      // Digest request counters must arrive in order. After a session refusal,
      // leave the missing keys for a new, serial-checked batch, with no login loop.
      const next = async (path: string): Promise<Observation> => {
        if (expired) return { reason: 'session' };
        if (deadline !== undefined && Date.now() >= deadline) return { reason: 'timeout' };
        const result = await observe(s, path);
        if ('reason' in result && result.reason === 'session') expired = true;
        return result;
      };
      let intrusion_hours = false;
      // A manual retry may follow a mid-body timeout. Request the compact
      // comparison first on this fresh session and preserve its own time.
      const compact = async () => {
        const result = await next(PLAN);
        if ('interrupted' in result && result.interrupted)
          interrupted.push({key:'intrusionHours', ...result.interrupted});
        return {hours:'data' in result ? intrusionHours(result.data) : null, at:new Date().toISOString()};
      };
      const early = batch && identity.verified && requested.length === 1 && requested[0].key === 'intrusionPlan' &&
        body.include_meta !== false ? await compact() : null;
      for (const { key, label, group, path, write, watchful } of requested) {
        const start = Date.now();
        const result = await next(path);
        if ('interrupted' in result && result.interrupted) interrupted.push({key, ...result.interrupted, ms: Date.now() - start});
        if ('data' in result) pages.push({ key, label, group, write: write && identity.verified, watchful: !!watchful, data: result.data });
        else {
          const miss = { key, label, group, reason: result.reason, retryable: result.reason !== 'unsupported' };
          unavailable.push(miss);
          // A second interrupted page can exhaust the session. Read the compact
          // week promptly, never using those hours as a save or Undo baseline.
          if (key === 'intrusionPlan' && identity.verified && !expired &&
              (result.reason === 'incomplete' || result.reason === 'timeout') &&
              (deadline === undefined || Date.now() < deadline)) {
            const {hours,at} = early ?? await compact();
            if (hours) {
              Object.assign(miss, { hours, hours_read_at: at });
              intrusion_hours = true;
            }
          }
        }
      }
      const read_at = new Date().toISOString();
      // Diagnostic counts and allowlisted names only. Never log response values,
      // customer/site details, addresses, serials or authentication material.
      console.info(JSON.stringify({ event: 'settings_read', camera_id: id, batch, interrupted, intrusion_hours,
        loaded: pages.map(p => p.key), missing: unavailable.map(p => [p.key, p.reason]) }));
      // For a subset, even a batch with no values must report each reason and
      // the catalog so a missing first batch never hides the remaining settings.
      if (!batch && !pages.length) return notWritten('read_unavailable', 'The camera answered, but no settings pages could be read. Try Read again.', 502, null, { identity, unavailable });
      const includeMeta = !batch || body.include_meta !== false;
      const ac = includeMeta ? await next(CAPS[0]) : null, sc = includeMeta ? await next(CAPS[1]) : null;
      const A: any = ac && 'data' in ac ? ac.data : {}, S: any = sc && 'data' in sc ? sc.data : {};
      return reply({
        camera: cam.device_name, unit: cam.unit_key, model: info.DeviceModel ?? cam.device_model, firmware: info.FirmwareVersion ?? null,
        identity, read_at, pages, partial: unavailable.length > 0, unavailable,
        ...(batch ? { catalog: PAGES.map(({ key, label, group }) => ({ key, label, group })) } : {}),
        ...(includeMeta ? {
          supports: {
            grid: [Number(A?.MotionDetection?.BlockWidth ?? 0), Number(A?.MotionDetection?.BlockHeight ?? 0)],
            areas: Number(A?.MotionDetection?.RectangleAreaNum ?? 0),
            light: Number(S?.LightCtrlNum ?? 0) > 0 || Number(S?.IsSupportedLightAlarm) === 1,
            sound: Number(S?.IsSupportedAudioAlarm) === 1,
            talk: Number(S?.SupportTalkback) === 1,
          },
          recent: await recent(),
        } : {}),
      });
    } catch (e) { return notWritten('unavailable', plainError(e), 502); }
  }

  // action === 'set'
  let attempted = false;
  let original: unknown = null;
  try {
    const before = await read(page!.path);
    if (before === undefined || before === null) return notWritten('unavailable', 'The camera would not show this setting, so nothing was changed.', 502);
    original = before;
    if (!sameJson(before, body.expected)) return notWritten('conflict', 'This setting changed on the camera after you read it. No change was sent. Read again and review your edit.', 409, before, { before, recent: await recent() });
    const shape = sameShape(before, body.data);
    if (shape) return notWritten('invalid_request', 'That change does not fit this camera (' + shape + '). Nothing was changed.', 400, before, { before });
    if (sameJson(before, body.data)) return reply({ ok: true, unchanged: true, verification: 'verified', status: 'unchanged',
      matches: true, attempted: false, data: before, observed: before, before, recent: await recent() });
    const invalid = validateSetting(page!.key, body.data);
    if (invalid) return notWritten('invalid_request', 'That schedule cannot be saved: ' + invalid + '. Nothing was changed.', 400, before, { before });

    // Preserve the original before making a physical change. If this process
    // ends after PUT, the pending record still supplies the exact baseline and
    // requested value. It never claims a verified write.
    let baselineAuditId: number | string | null = null;
    try {
      const logged = await db.rpc('cos_cam_setting_log_v1', { p: { camera_device_id: id, unit_key: cam.unit_key, camera: cam.device_name, setting: page!.key,
        before, sent: body.data, after: null, ok: false, answer: 'pending: baseline saved before PUT; not proof of a change', by_user: who.id, by_email: who.email } });
      if (!logged.error && /^[1-9]\d*$/.test(String(logged.data))) baselineAuditId = logged.data;
    } catch { /* A durable baseline is required before PUT. */ }
    if (baselineAuditId === null) return notWritten('history_unavailable', 'COS could not save the original setting for recovery. Nothing was changed. Try again after change history is available.', 503, before, { before });

    // Saving the baseline can take time. Do not overwrite another operator's
    // change made while that record was being saved.
    const current = await read(page!.path).catch(() => undefined);
    if (current === undefined || current === null) return notWritten('unavailable', 'The setting could not be reread before saving. Nothing was changed. Read again before retrying.', 502, null, { before, baseline_audit_id: baselineAuditId });
    if (!sameJson(current, before)) return notWritten('conflict', 'This setting changed on the camera while COS was preparing the save. No change was sent. Read again and review your edit.', 409, current, { before, baseline_audit_id: baselineAuditId, recent: await recent() });

    const {w,writeError,after}=await withHolidayWriterLock(db,cam.unit_key,async()=>{
      let w: Awaited<ReturnType<typeof put>> | null = null;
      let writeError: string | null = null;
      const lockedCurrent=await read(page!.path).catch(()=>undefined);
      if(!sameJson(lockedCurrent,before))throw Error("Settings changed after acquiring holiday writer gate; nothing sent.");
      attempted=true;
      try{w=await put(s,page!.path,body.data);}catch(e){writeError=plainError(e);}
      const after=await read(page!.path).catch(()=>undefined);
      return {w,writeError,after};
    });
    const verification = verifyObserved(body.data, after);
    const verified = verification === 'verified';
    const acknowledged = w ? w.http === 200 && w.code === 0 : null;
    const answer = (verification + ': ' + (w ? `PUT ${w.http}/${String(w.code ?? '?')}: ${w.text}` : 'PUT reply not received: ' + (writeError ?? 'unknown'))).slice(0, 1000);
    let auditSaved = false;
    try {
      const logged = await db.rpc('cos_cam_setting_log_v1', { p: { camera_device_id: id, unit_key: cam.unit_key, camera: cam.device_name, setting: page!.key,
        before, sent: body.data, after: after ?? null, ok: verified, answer, by_user: who.id, by_email: who.email } });
      auditSaved = !logged.error && /^[1-9]\d*$/.test(String(logged.data));
    } catch { /* Report the actual camera result even when its history cannot be saved. */ }
    const error = verification === 'unknown'
      ? 'COS could not read this setting after the save. The outcome is unknown. Read the camera again before another change.'
      : verification === 'mismatch'
        ? 'The camera read back a different value from the one requested. The current observed setting is shown; review it before another change.'
        : null;
    return reply({ ok: verified, verification, status: verification, matches: verified, attempted: true,
      data: after ?? null, observed: after ?? null, before, acknowledged, audit_saved: auditSaved, baseline_audit_id: baselineAuditId,
      ...(error ? { error } : {}),
      ...(!auditSaved ? { warning: 'The camera result is shown, but COS could not save the change history.' } : {}),
      recent: await recent(),
    }, verified ? 200 : verification === 'mismatch' ? 409 : 502);
  } catch (e) {
    if (attempted) return reply({ ok: false, verification: 'unknown', status: 'unknown', matches: false, attempted: true,
      data: null, observed: null, before: original,
      error: 'COS could not finish verifying this save. Its outcome is unknown. Read the camera again before another change.',
    }, 502);
    return notWritten('unavailable', plainError(e), 502);
  }
});

