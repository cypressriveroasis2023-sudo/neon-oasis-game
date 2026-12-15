// cos-camera-firmware: the unit card's Firmware tab (James, 14 Dec 2026: "create a tab in the camera card that will be
// pressed and update the camera to the lates firmware and update it by cloud on cos").
// Each Alibi camera can ask its maker's cloud whether a newer firmware exists and download and install it by itself
// (the camera's own "Cloud Upgrade"). This function only asks the camera to do that; no file passes through COS.
// Callers: COS Owner and IT on their own sign-in (the card), or the camera cron secret (lab tests, lab unit only).
// Alibi cameras only (model ALI-*), never recorders (ALI-NR / ALI-HR). The camera login stays on the server.
// A firmware update cannot be undone. James, 15 Dec 2026: "Fix the firmware button accross the board", so Owner and IT
// may start one on every unit; the secret FIRMWARE_OFF = "yes" switches starting off everywhere but the units in ON.
// Lab tests (the cron secret) may check the units in ON but start only on the lab unit.
// The camera's own web page starts a cloud upgrade with the very same request (config_manage.js CloudUpdate(), read on
// SS029 Cam 1 and Helios 012, 15 Dec), so when a camera rejects the cloud's file, the file is the cause, not COS.
// check marks a cloud file that has failed the camera's file check twice anywhere in the fleet (cos_cam_firmware_bad_files_v1).
// Actions:
//   check  {unit}       -> each camera's firmware now, and the newest one the cloud offers it (GET only)
//   start  {camera_id}  -> asks one camera to download and install the newest firmware (PUT /System/Upgrade, type 1);
//                          logged with who, the version before and the version asked for
//   status {camera_id}  -> how far it is: downloading (with percent), installing, restarting, done (version read back), failed
//   (public.cos_cam_setting_log_v1 -> app_private.camera_setting_changes, setting "Firmware update")
import { createClient } from 'npm:@supabase/supabase-js@2';
import { crypto } from 'jsr:@std/crypto@1';
import { CAM_PORTS, get, login, LOGIN } from './camera.ts';
import { newer, step } from './firmware.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const LIVE = (Deno.env.get('FIRMWARE_OFF') ?? '') !== 'yes';
const LAB = new Set(['HELIOS 012']);
// Units where Owner and IT may start an update from the card (James, 14 Dec 2026: "add it to SS029 1-2-3-4 cameras now").
const ON = new Set([...LAB, 'SOLARSPOTTER 029']);
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const L = '/LAPI/V1.0/System/';
const INFO = L + 'DeviceInfo', OFFER = L + 'UpgradeInfo', STATUS = L + 'UpdateStatus', UPGRADE = L + 'Upgrade';
const SETTING = 'Firmware update';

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

type Who = { id: string | null; email: string; lab: boolean };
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
  return ok ? { id: u.id, email: typeof u.email === 'string' ? u.email.slice(0, 200) : '', lab: false } : null;
}

/** Only this camera's address; GET the three read pages; PUT the login, and the upgrade only when `upgrade` is true. */
function fence(host: string, upgrade: boolean): typeof fetch {
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    if (u.protocol !== 'http:' || u.hostname !== host || !CAM_PORTS.includes(Number(u.port || 80))) return Promise.reject(new Error('blocked host'));
    const okPut = m === 'PUT' && (u.pathname === LOGIN || (upgrade && u.pathname === UPGRADE));
    const okGet = m === 'GET' && (u.pathname === INFO || u.pathname === OFFER || u.pathname === STATUS);
    if (!okPut && !okGet) return Promise.reject(new Error('blocked ' + m + ' ' + u.pathname));
    return fetch(input, init);
  }) as typeof fetch;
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
  const res = await s.f(s.base + uri, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: h }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const t = await res.text().catch(() => ''); let j: any = null; try { j = JSON.parse(t); } catch { /* */ }
  const resp = j?.Response ?? j;
  return { http: res.status, code: resp?.ResponseCode, text: String(resp?.ResponseString ?? t.slice(0, 120)) };
}

type Cam = { id: number; unit_key: string; device_name: string; device_model: string | null; activation_state: string | null };
const isCam = (c: any) => /^ALI-/i.test(String(c?.device_model ?? '')) && !/^ALI-(NR|HR)/i.test(String(c?.device_model ?? '')) && c?.activation_state !== 'deactivated';
const plainError = (e: unknown) => {
  const m = String((e as Error)?.message || e);
  if (/no digest challenge \(HTTP 5/i.test(m)) return 'The camera is answering but busy (its web service gives an error), as it is while it installs an update.';
  if (/login refused|digest/i.test(m)) return 'The camera refused the stored COS login.';
  if (/refused|timed? ?out|abort|unreachable|connect|blocked host|reset|network/i.test(m)) return 'The camera did not answer. It may be offline, restarting, or its router may be down.';
  return m.slice(0, 200);
};

Deno.serve(async request => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply({ error: 'Firmware updates are unavailable.' }, 503);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  let who: Who | null = null;
  const cron = request.headers.get('x-camera-cron-secret') ?? '';
  if (cron) {
    const { data: ok } = await db.rpc('verify_camera_health_cron_secret', { candidate: cron });
    if (ok === true) who = { id: null, email: 'lab test (Firmware)', lab: true };
  } else {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!token || token.length > 8192) return reply({ error: 'Sign in to COS to continue.' }, 401);
    try { who = await ownerOrIt(token); } catch { return reply({ error: 'Your sign-in could not be checked.' }, 503); }
  }
  if (!who) return reply({ error: 'Firmware updates are for COS Owner and IT accounts.' }, 403);

  let body: Record<string, unknown> = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* */ }
  const action = String(body.action ?? '');
  if (!['check', 'start', 'status'].includes(action)) return reply({ error: 'Unknown action.' }, 400);

  // ---------- which cameras
  let cams: Cam[] = [];
  if (action === 'check') {
    const unit = String(body.unit ?? '').trim().toUpperCase().slice(0, 60);
    if (!unit) return reply({ error: 'Pick a unit.' }, 400);
    const { data } = await db.from('camera_devices').select('id, unit_key, device_name, device_model, activation_state').eq('unit_key', unit).order('device_name');
    cams = ((data ?? []) as Cam[]).filter(isCam).slice(0, 8);
    if (!cams.length) return reply({ ok: true, unit, live: LIVE || ON.has(unit), cameras: [] });
  } else {
    const id = Math.floor(Number(body.camera_id));
    if (!(id > 0) || id >= 1_000_000) return reply({ error: 'Pick a camera.' }, 400);
    const { data } = await db.from('camera_devices').select('id, unit_key, device_name, device_model, activation_state').eq('id', id).maybeSingle();
    if (!data || !isCam(data)) return reply({ error: 'Firmware updates work on Alibi cameras only, never recorders.' }, 409);
    cams = [data as Cam];
  }
  const unit = String(cams[0].unit_key ?? '').toUpperCase();
  if (who.lab && !(LAB.has(unit) || (action === 'check' && ON.has(unit)))) return reply({ error: 'Lab tests run on the lab unit only.' }, 403);
  const mayStart = LIVE || ON.has(unit);
  if (action === 'start' && !mayStart) return reply({ error: 'Firmware updates are switched off for now. Nothing was started on ' + unit + '.', live: false }, 409);

  const { data: cred } = await db.rpc('get_camera_playback_secrets');
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if (!c0?.username) return reply({ error: 'COS has no stored camera login.' }, 503);
  const passwords = [c0.password, ...((c0.alt_passwords ?? []) as string[])].filter((x, i, a) => !!x && a.indexOf(x) === i);

  // While it installs, a camera's web service answers the login with HTTP 500 (no challenge), so no password is tried then.
  async function open(cam: Cam, upgrade: boolean) {
    const { data: t } = await db.rpc('cos_wall_targets_v1', { p_limit: 1, p_camera: cam.id });
    const tg = (t ?? [])[0];
    if (!tg?.host || !CAM_PORTS.includes(Number(tg.port))) throw new Error('COS has no address for this camera right now (offline or in the shop).');
    const f = fence(tg.host, upgrade);
    let last: unknown = null;
    for (const pw of passwords) {
      try { return await login(f, tg.host, Number(tg.port), c0.username, pw); }
      catch (e) { last = e; if (!/login refused/i.test(String((e as Error)?.message || e))) break; }
    }
    throw last ?? new Error('login refused');
  }
  const data = async (s: any, path: string) => { const r = await get(s, path); return r.json?.ResponseCode === 0 ? (r.json.Data ?? null) : undefined; };
  const recent = async (id: number) => ((await db.rpc('cos_cam_setting_recent_v1', { p_camera: id, p_limit: 20 })).data ?? [])
    .filter((x: any) => x?.setting === SETTING);
  const log = (cam: Cam, before: unknown, sent: unknown, after: unknown, ok: boolean, answer: string) =>
    db.rpc('cos_cam_setting_log_v1', { p: { camera_device_id: cam.id, unit_key: cam.unit_key, camera: cam.device_name, setting: SETTING,
      before, sent, after, ok, answer, by_user: who!.id, by_email: who!.email } });

  // ---------- check: now vs newest, every camera on the unit, one at a time
  if (action === 'check') {
    const out: any[] = [];
    const bad = new Map<string, { fails: number; cameras: number }>();
    try {
      const { data: b } = await db.rpc('cos_cam_firmware_bad_files_v1');
      for (const x of (Array.isArray(b) ? b : [])) if (x?.target) bad.set(String(x.target), { fails: Number(x.fails) || 0, cameras: Number(x.cameras) || 0 });
    } catch { /* the check still runs without it */ }
    for (const cam of cams) {
      const row: any = { id: cam.id, camera: cam.device_name, model: cam.device_model, version: null, latest: null, state: 'unknown', note: null, last: null };
      const l = (await recent(cam.id))[0];
      // an update started from COS in the last 30 minutes with no result yet: a silent or busy camera is finishing it
      const started = !!l && l.ok === true && l.after === null && Date.now() - Date.parse(l.at) < 30 * 60 * 1000;
      try {
        const s = await open(cam, false);
        const info: any = await data(s, INFO).catch(() => undefined);
        row.version = info?.FirmwareVersion ?? null;
        row.model = info?.DeviceModel ?? cam.device_model;
        const offer: any = await data(s, OFFER).catch(() => undefined);
        if (offer === undefined || offer === null) { row.state = 'no_cloud'; row.note = 'This camera did not answer the cloud update check.'; }
        else if (Number(offer.HasNewVersion) === 1 && offer.NewFirmwareVersion) {
          row.latest = String(offer.NewFirmwareVersion).slice(0, 80);
          row.state = newer(row.version, row.latest) === false ? 'current' : 'update';
        } else { row.latest = row.version; row.state = 'current'; }
        const st: any = await data(s, STATUS).catch(() => undefined);
        if (st && st.UpdateStatus !== undefined) {
          const p = step(st.UpdateStatus);
          if (p.phase === 'downloading' || p.phase === 'installing') { row.state = 'updating'; row.progress = p; }
        }
      } catch (e) {
        const busy = /no digest challenge \(HTTP 5/i.test(String((e as Error)?.message || e));
        if (started) {
          row.version = l.before?.version ?? null;
          row.state = busy ? 'updating' : 'restarting';
          if (busy) row.progress = step(0);
          row.note = (busy ? 'The camera is busy with the update it started' : 'The camera is restarting to finish the update it started') + '. Press Check again in a few minutes to see it finish.';
        } else { row.state = 'offline'; row.note = plainError(e); }
      }
      const b = row.state === 'update' && row.latest ? bad.get(row.latest) : undefined;
      if (b && b.fails >= 2) {
        row.state = 'cloud_bad';
        row.note = 'The cloud\'s file for this camera has failed the camera\'s own file check ' + b.fails + ' times' + (b.cameras > 1 ? ' on ' + b.cameras + ' cameras' : '') +
          '. The camera\'s own Cloud Upgrade button sends the same request, so it fails there too. The camera keeps working on what it has. It needs a newer cloud file or a file from Alibi.';
      } else if (b) row.note = 'This file failed the camera\'s file check once before. Trying is safe: a camera that rejects it keeps its old firmware.';
      if (b) row.bad = b;
      if (l) row.last = { at: l.at, ok: l.ok, by: l.by, before: l.before?.version ?? null, after: l.after?.version ?? null, result: l.after?.result ?? 'started' };
      out.push(row);
    }
    return reply({ ok: true, unit, live: mayStart, cameras: out });
  }

  const cam = cams[0];

  // ---------- start: one camera, only when the cloud offers a newer version
  if (action === 'start') {
    let s: any;
    try { s = await open(cam, true); } catch (e) { return reply({ error: plainError(e) }, 502); }
    try {
      const info: any = await data(s, INFO).catch(() => undefined);
      const before = info?.FirmwareVersion ?? null;
      const offer: any = await data(s, OFFER).catch(() => undefined);
      if (!offer || Number(offer.HasNewVersion) !== 1 || !offer.NewFirmwareVersion) return reply({ ok: true, state: 'current', version: before, note: 'This camera already has the newest firmware the cloud offers. Nothing was started.' });
      const target = String(offer.NewFirmwareVersion).slice(0, 80);
      if (newer(before, target) === false) return reply({ ok: true, state: 'current', version: before, note: 'The cloud offers ' + target + ', which is not newer than what the camera has. Nothing was started.' });
      const st: any = await data(s, STATUS).catch(() => undefined);
      if (st && st.UpdateStatus !== undefined && ['downloading', 'installing'].includes(step(st.UpdateStatus).phase)) return reply({ ok: true, state: 'updating', version: before, latest: target, progress: step(st.UpdateStatus), note: 'An update is already running on this camera.' });
      const w = await put(s, UPGRADE, { UpgradeType: 1, FilePath: '' });
      const ok = w.http === 200 && w.code === 0;
      await log(cam, { version: before }, { cloud: true, target }, null, ok, w.text);
      if (!ok) return reply({ error: 'The camera did not start the update (' + w.text + '). It still has ' + (before ?? 'its old firmware') + '.' }, 502);
      return reply({ ok: true, state: 'updating', version: before, latest: target, note: 'The camera is downloading the update. It restarts by itself when it is done, usually within 10 minutes.' });
    } catch (e) { return reply({ error: plainError(e) }, 502); }
  }

  // ---------- status: how far, and the version read back after the restart
  // the card sends what the camera had (was) and what it asked for (target)
  let s: any;
  try { s = await open(cam, false); }
  catch (e) { return reply({ ok: true, state: 'restarting', note: 'The camera is not answering. While updating it restarts, which takes a few minutes.', detail: plainError(e), code: String((e as Error)?.message || e).match(/\(HTTP [^)]*\)/)?.[0] ?? null }); }
  try {
    const info: any = await data(s, INFO).catch(() => undefined);
    const version = info?.FirmwareVersion ?? null;
    const st: any = await data(s, STATUS).catch(() => undefined);
    const p = st && st.UpdateStatus !== undefined ? step(st.UpdateStatus) : null;
    const want = String(body.target ?? '').slice(0, 80) || null;
    const was = String(body.was ?? '').slice(0, 80) || null;
    let state = 'idle', note: string | null = null;
    // the camera keeps answering "installed" after it is back up, so the version read back decides first
    const changed = (want && version === want) || (was && version && version !== was);
    if (p && (p.phase === 'downloading' || p.phase === 'installing')) state = 'updating';
    else if (changed) state = 'done';
    else if (p && p.phase === 'installed') state = 'restarting';
    else if (p && p.phase === 'failed') {
      state = 'failed';
      // a second identical failure in a day means the cloud's file itself does not suit this camera (SS029 Cam 1, 14 Dec)
      const day = Date.now() - 24 * 3600 * 1000;
      const again = (await recent(cam.id)).some((x: any) => x?.ok === false && x?.after?.result === 'failed' && String(x?.answer ?? '').startsWith(p.text) && Date.parse(x.at) > day);
      const kept = ' It still has ' + (version ?? 'its old firmware') + ' and keeps working.';
      note = p.text + kept + (again ? ' This is the second time it failed this way, so the file the cloud offers probably does not work on this camera. Leave it as it is; its maker can say which version it needs first.'
        : p.retry ? ' Trying once more is safe, because the camera checks the file before it installs anything.' : '');
    }
    else if (want && was && version === was) { state = 'not_updated'; note = 'The camera is answering and still has ' + was + '.'; }
    const end = state === 'done' || state === 'failed' || state === 'not_updated';
    if (end) {
      const l = (await recent(cam.id))[0];
      if (l && l.after === null && l.ok === true) await log(cam, l.before, { cloud: true, target: want }, { version, result: state }, state === 'done', note ?? (state === 'done' ? 'now ' + version : ''));
    }
    return reply({ ok: true, state, version, progress: p, note });
  } catch (e) { return reply({ ok: true, state: 'restarting', note: 'The camera is not answering. While updating it restarts, which takes a few minutes.', detail: plainError(e) }); }
});
