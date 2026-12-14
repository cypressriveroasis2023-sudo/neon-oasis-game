// cos-match-watchful: the "Match Watchful" button on the COS unit card (Tech Check).
// James, 14 Dec 2026: "Make a thing where all I have to do is press a button on cos in the camera to fix the schedule to
// match with watchful including the lights and sounds".
//
// One press, for one unit:
//   1. reads the unit's Watchful site schedule live (automation login, GET only in Watchful);
//   2. for each Alibi camera of the unit (never recorders): logs in with the stored COS login, checks the serial, and reads
//      the intrusion schedule and the white light and voice warning schedules that intrusion sets off;
//   3. works out the target: all three follow Watchful's armed time (the lights and sounds stay switched on or off as
//      they were; COS only sets their times). The camera's disarm schedule is read and left alone;
//   4. saves what the camera had first (app_private.match_watchful_runs), writes, reads back, and says per camera
//      "Matches Watchful" or "Did not match" (a person has to look; it is never marked done by itself);
//   5. Undo puts back what the camera had, only where the camera still has what this wrote.
// Every camera write is also logged in the camera settings log (cos_cam_setting_log_v1), so the card's Camera settings
// shows it with who did it.
//
// Callers: COS Owner and IT on their own sign-in (the card), or the camera cron secret (lab tests).
// Writes work on every unit unless MATCH_WATCHFUL_LIVE is "off" (then only the lab unit(s) below). Reads work everywhere.
// Actions: preview {unit} | apply {unit} | undo {run_id} | last {unit}
//          lab only: {watchful_project_id} overrides the site (a lab unit is not linked to a Watchful site).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { crypto } from 'jsr:@std/crypto@1';
import { CAM_PORTS, get, login, LOGIN } from './camera.ts';
import { readSite, signIn } from './watchful.ts';
import * as M from './match.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
// Live on every unit since 14 Dec 2026 (James: "Yes", then "Match"). Set MATCH_WATCHFUL_LIVE=off to go back to lab only.
const LIVE = (Deno.env.get('MATCH_WATCHFUL_LIVE') ?? 'on') !== 'off';
const LAB = new Set(['HELIOS 012']);
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const L = '/LAPI/V1.0/';
const INFO = L + 'System/DeviceInfo';
const PAGE = {
  intrusion: { path: L + 'Channels/0/Smart/IntrusionDetection/WeekPlan', key: 'intrusionPlan', label: 'Intrusion schedule' },
  outputs: { path: L + 'Channels/0/Smart/IntrusionDetection/LinkageActions', key: 'intrusionLink', label: 'Lights and sound schedule' },
} as const;
const DISARM = L + 'Channels/0/System/ShieldLinkage';        // read only
const LEGACY = L + 'Channel/0/Plan/WeekPlan/IntrosionZone'; // read only: what the nightly schedule check reads
const READS = new Set([INFO, PAGE.intrusion.path, PAGE.outputs.path, DISARM, LEGACY]);
const WRITES = new Set([PAGE.intrusion.path, PAGE.outputs.path]);
type PageName = keyof typeof PAGE;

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
/** Only the login, the pages above (GET) and the two schedule pages (PUT), only to this camera's address. */
function fence(host: string): typeof fetch {
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    if (u.protocol !== 'http:' || u.hostname !== host || !CAM_PORTS.includes(Number(u.port || 80))) return Promise.reject(new Error('blocked host'));
    const ok = (m === 'PUT' && (u.pathname === LOGIN || WRITES.has(u.pathname))) || (m === 'GET' && READS.has(u.pathname));
    if (!ok) return Promise.reject(new Error('blocked ' + m + ' ' + u.pathname));
    return fetch(input, init);
  }) as typeof fetch;
}
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
const md5 = async (s: string) => hex(await crypto.subtle.digest('MD5', new TextEncoder().encode(s)));
/** PUT the way cos-camera-settings does (proven on these pages on Helios 012, 14 Dec 2026). */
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
  return { http: res.status, code: resp?.ResponseCode, status: resp?.StatusCode, text: String(resp?.ResponseString ?? t.slice(0, 120)).slice(0, 120) };
}
const plainError = (e: unknown) => {
  const m = String((e as Error)?.message || e);
  if (/login refused|digest/i.test(m)) return 'The camera refused the stored COS login.';
  if (/refused|timed? ?out|abort|unreachable|connect|blocked host/i.test(m)) return 'The camera did not answer. It may be offline or its router may be down.';
  return m.slice(0, 200);
};
const same = M.same;

Deno.serve(async request => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply({ error: 'Match Watchful is unavailable.' }, 503);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  let who: Who | null = null;
  const cron = request.headers.get('x-camera-cron-secret') ?? '';
  if (cron) {
    const { data: ok } = await db.rpc('verify_camera_health_cron_secret', { candidate: cron });
    if (ok === true) who = { id: null, email: 'lab test (Match Watchful)', lab: true };
  } else {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!token || token.length > 8192) return reply({ error: 'Sign in to COS to continue.' }, 401);
    try { who = await ownerOrIt(token); } catch { return reply({ error: 'Your sign-in could not be checked.' }, 503); }
  }
  if (!who) return reply({ error: 'Match Watchful is for COS Owner and IT accounts.' }, 403);

  let body: Record<string, unknown> = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* */ }
  const action = String(body.action ?? '');
  if (!['preview', 'apply', 'undo', 'last'].includes(action)) return reply({ error: 'Unknown action.' }, 400);

  // ---------- which unit
  let unit = String(body.unit ?? '').trim().toUpperCase().slice(0, 60);
  let undoRun: any = null;
  if (action === 'undo') {
    const { data } = await db.rpc('cos_match_watchful_get_v1', { p_id: Math.floor(Number(body.run_id)) || 0 });
    undoRun = data;
    if (!undoRun?.id) return reply({ error: 'That change could not be found.' }, 404);
    if (undoRun.undone_at) return reply({ error: 'That change was already undone.' }, 409);
    unit = String(undoRun.unit_key);
  }
  if (!unit) return reply({ error: 'Pick a unit.' }, 400);
  if (action === 'last') return reply({ ok: true, unit, live: LIVE || LAB.has(unit), last: (await db.rpc('cos_match_watchful_last_v1', { p_unit: unit })).data ?? null });
  const mayWrite = LIVE || LAB.has(unit);
  if ((action === 'apply' || action === 'undo') && !mayWrite) return reply({ error: 'Match Watchful is being tested on the lab unit first. It is not switched on for ' + unit + ' yet.', live: false }, 409);

  // ---------- the Watchful site and its schedule (live)
  let armed: M.Armed | null = null, site: any = null;
  if (action === 'undo') { armed = undoRun.armed; site = { id: undoRun.watchful_project_id, name: undoRun.watchful_name }; }
  else {
    let pid: string | null = null;
    if (body.watchful_project_id) {
      if (!who.lab || !LAB.has(unit)) return reply({ error: 'A site can only be picked by hand on the lab unit.' }, 400);
      pid = String(body.watchful_project_id);
    } else {
      const { data: su } = await db.from('holiday_site_units').select('site_label, created_at').eq('unit_key', unit).order('created_at', { ascending: false }).limit(1);
      const label = su?.[0]?.site_label;
      if (label) {
        const { data: ws } = await db.from('holiday_watchful_sites').select('watchful_project_id, matched_at').eq('site_label', label).not('watchful_project_id', 'is', null).order('matched_at', { ascending: false }).limit(1);
        pid = ws?.[0]?.watchful_project_id ?? null;
      }
    }
    if (!pid) return reply({ error: 'This unit is not linked to a Watchful site in COS, so there is nothing to match.', unlinked: true }, 409);
    const email = Deno.env.get('WATCHFUL_BOT_EMAIL'), pw = Deno.env.get('WATCHFUL_BOT_PASSWORD');
    if (!email || !pw) return reply({ error: 'COS has no Watchful login for reading schedules.' }, 503);
    try { site = await readSite(await signIn(email, pw), pid); armed = site.armed; }
    catch (e) { return reply({ error: 'Watchful could not be read just now, so nothing was changed. (' + String((e as Error)?.message || e).slice(0, 80) + ')' }, 502); }
    if (site.archived) return reply({ error: 'The Watchful site for this unit is archived, so nothing was changed.' }, 409);
    if (site.tz && site.tz !== 'America/Chicago') return reply({ error: 'The Watchful site is set to ' + site.tz + ' time and the cameras run on Central time, so COS will not copy the times across.', site: site.name }, 409);
  }

  // ---------- the unit's cameras
  const { data: devs } = await db.from('camera_devices').select('id, unit_key, device_name, device_model, device_serial, activation_state').eq('unit_key', unit).order('device_name');
  const cams = (devs ?? []).filter((c: any) => /^ALI-/i.test(String(c.device_model ?? '')) && !/^ALI-(NR|HR)/i.test(String(c.device_model ?? '')) && c.activation_state !== 'deactivated')
    .filter((c: any) => action !== 'undo' || (undoRun.cameras ?? []).some((x: any) => x.id === c.id)).slice(0, 6);
  if (!cams.length) return reply({ error: 'COS has no Alibi cameras on ' + unit + '.' }, 409);
  const { data: cred } = await db.rpc('get_camera_playback_secrets');
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if (!c0?.username) return reply({ error: 'COS has no stored camera login.' }, 503);
  const passwords = [c0.password, ...((c0.alt_passwords ?? []) as string[])].filter((x, i, a) => !!x && a.indexOf(x) === i);

  // the run is saved before any camera is written, and again after each camera
  let run: any = { id: null, unit_key: unit, watchful_project_id: site?.id ?? null, watchful_name: site?.name ?? null, armed, by_user: who.id, by_email: who.email, cameras: [] as any[] };
  const save = async () => { const { data, error } = await db.rpc('cos_match_watchful_save_v1', { p: run }); if (error) throw new Error('could not save the run: ' + error.message); run.id = data; };
  if (action === 'apply') { try { await save(); } catch (e) { return reply({ error: 'COS could not save what the cameras have now, so nothing was changed.' }, 503); } }

  const results: any[] = [];
  // James, 14 Dec 2026: "when does it reduce the numbers". Schedule vs Watchful compares the week plan the overnight SD check
  // saved, so after a press it showed the old plan until the next night. Each camera's plan, read after the press, is
  // saved the same way, so the comparison shows what the cameras have now. Read only at the camera.
  const plans: any[] = [];
  for (const cam of cams as any[]) {
    const out: any = { id: cam.id, camera: cam.device_name, result: 'read', pages: {} };
    results.push(out);
    try {
      const { data: t } = await db.rpc('cos_wall_targets_v1', { p_limit: 1, p_camera: cam.id });
      const tg = (t ?? [])[0];
      if (!tg?.host || !CAM_PORTS.includes(Number(tg.port))) throw new Error('COS has no address for this camera right now (offline or in the shop).');
      const f = fence(tg.host);
      let s: any = null, last: unknown = null;
      for (const pw of passwords) {
        try { s = await login(f, tg.host, Number(tg.port), c0.username, pw); break; }
        catch (e) { last = e; if (!/login refused/i.test(String((e as Error)?.message || e))) break; }
      }
      if (!s) throw last ?? new Error('login refused');
      const read = async (path: string) => { const r = await get(s, path); return r.json?.ResponseCode === 0 ? (r.json.Data ?? null) : undefined; };
      const info = await read(INFO);
      if (cam.device_serial && String(info?.SerialNumber ?? '').trim() !== String(cam.device_serial).trim()) throw new Error('This is not the camera COS expects at that address (serial ' + String(info?.SerialNumber ?? '?') + '), so it was left alone.');
      const disarm = await read(DISARM).catch(() => undefined);
      if (disarm && Number(disarm.Mode ?? 0) !== 0) out.disarm_note = 'The camera\'s disarm schedule is switched on, so it can still hold the lights and sound off at some times. COS left it as it is.';
      if (who.lab && body.raw === true) out.raw = { disarm, legacy: await read(LEGACY).catch(() => undefined) };

      for (const name of ['intrusion', 'outputs'] as PageName[]) {
        const P = PAGE[name];
        const pg: any = { label: P.label };
        out.pages[name] = pg;
        const before = await read(P.path).catch(() => undefined);
        if (before === undefined || before === null) { pg.result = 'not_read'; pg.note = 'The camera would not show this setting.'; continue; }
        if (who.lab && body.raw === true) pg.raw = before;
        if (name === 'outputs') out.outputs = M.alarmOutputs(before);
        if (action === 'undo') {
          const saved = (undoRun.cameras ?? []).find((x: any) => x.id === cam.id)?.pages?.[name];
          if (!saved?.written) { pg.result = 'nothing_to_undo'; continue; }
          if (!same(before, saved.after)) { pg.result = 'left'; pg.note = 'Changed on the camera since, so it was left as it is.'; continue; }
          const w = await put(s, P.path, M.orderLike(before, saved.before));
          const after = await read(P.path).catch(() => undefined);
          pg.result = w.http === 200 && w.code === 0 && same(after, saved.before) ? 'undone' : 'undo_not_confirmed';
          await db.rpc('cos_cam_setting_log_v1', { p: { camera_device_id: cam.id, unit_key: unit, camera: cam.device_name, setting: P.key,
            before, sent: saved.before, after: after ?? null, ok: pg.result === 'undone', answer: 'Match Watchful undo: ' + w.text, by_user: who.id, by_email: who.email } });
          continue;
        }
        const lines = (days: { day: number; now: M.Range[]; want: M.Range[] }[], k: 'now' | 'want') => days.map(d => M.DAY_NAME[d.day] + ' ' + M.rangeText(d[k]));
        let target: any;
        if (name === 'intrusion') {
          const b = M.build('intrusion', before, armed!);
          if (!b.ok) { pg.result = 'held'; pg.note = 'Not changed: ' + b.why + '.'; continue; }
          target = b.data; pg.now = lines(b.days, 'now'); pg.want = lines(b.days, 'want');
        } else {
          const b = M.buildOutputs(before, armed!);
          if (!b.ok) { pg.result = 'held'; pg.note = 'Not changed: ' + b.why + '.'; continue; }
          if (!b.acts.length) { pg.result = 'matches'; pg.note = 'This camera has no separate light or sound schedule, so they follow the intrusion schedule.'; continue; }
          target = b.data;
          pg.acts = b.acts.map(x => ({ act: x.act, on: x.on, follows_week: x.mode === 0, now: lines(x.days, 'now'), want: lines(x.days, 'want') }));
        }
        const isSame = same(target, before);
        if (action === 'preview') { pg.result = isSame ? 'matches' : 'would_change'; continue; }
        if (isSame) { pg.result = 'matches'; continue; }
        // apply: save the camera's own value first
        const rc: any = run.cameras.find((x: any) => x.id === cam.id) ?? (run.cameras.push({ id: cam.id, camera: cam.device_name, pages: {} }), run.cameras[run.cameras.length - 1]);
        rc.pages[name] = { before, sent: target, written: false };
        await save();
        const w = await put(s, P.path, target);
        const after = await read(P.path).catch(() => undefined);
        const took = w.http === 200 && w.code === 0;
        let ok = took && after !== undefined && (name === 'intrusion' ? M.matches('intrusion', after, armed!) : M.outputsMatch(after, armed!));
        if (ok && name === 'intrusion') {
          const leg = await read(LEGACY).catch(() => undefined);
          if (leg !== undefined && leg !== null && !M.legacyMatches(leg, armed!)) { ok = false; pg.legacy = 'The older schedule page the nightly check reads did not follow.'; }
        }
        rc.pages[name] = { before, sent: target, after: after ?? null, written: took || after !== undefined && !same(after, before), ok, answer: w.text };
        await save();
        await db.rpc('cos_cam_setting_log_v1', { p: { camera_device_id: cam.id, unit_key: unit, camera: cam.device_name, setting: P.key,
          before, sent: target, after: after ?? null, ok, answer: 'Match Watchful: ' + w.text, by_user: who.id, by_email: who.email } });
        pg.result = ok ? 'matched' : 'not_confirmed';
        if (!ok) pg.note = took ? 'The camera took it but did not read back with Watchful\'s times. Someone needs to look.' : 'The camera did not take it (' + w.text + ').';
      }
      const plan = await read(LEGACY).catch(() => undefined);
      if (plan && Array.isArray(plan.Day)) plans.push({ camera_device_id: cam.id, unit_key: unit, camera: cam.device_name, plan });
      const rs = Object.values(out.pages).map((p: any) => p.result);
      out.result = rs.every((r: string) => ['matches', 'matched', 'undone', 'nothing_to_undo'].includes(r)) ? (action === 'preview' ? 'matches' : action === 'undo' ? 'undone' : 'matched')
        : rs.some((r: string) => r === 'not_confirmed' || r === 'undo_not_confirmed') ? 'needs_a_person'
        : rs.includes('would_change') && !rs.some((r: string) => ['held', 'not_read'].includes(r)) ? 'would_change' : 'partly';
    } catch (e) {
      out.result = 'failed'; out.note = plainError(e);
      const rc = run.cameras.find((x: any) => x.id === cam.id);
      if (rc) { rc.error = out.note; try { await save(); } catch { /* */ } }
    }
  }
  if (plans.length) { try { await db.rpc('cos_sched_plan_save_v1', { p_rows: plans }); } catch { /* the overnight check reads it again */ } }
  if (action === 'apply') {
    run.status = results.every(r => r.result === 'matched') ? 'matched' : results.some(r => r.result === 'needs_a_person') ? 'needs_a_person' : 'partly';
    run.summary = results.map(r => ({ id: r.id, camera: r.camera, result: r.result, note: r.note ?? null }));
    try { await save(); } catch { /* the cameras are logged in the camera settings log too */ }
  }
  if (action === 'undo' && results.some(r => Object.values(r.pages).some((p: any) => p.result === 'undone'))) {
    await db.rpc('cos_match_watchful_undone_v1', { p_id: undoRun.id, p_by: who.email, p_summary: results.map(r => ({ id: r.id, camera: r.camera, result: r.result, pages: Object.fromEntries(Object.entries(r.pages).map(([k, v]: any) => [k, v.result])) })) });
  }
  return reply({ ok: true, action, unit, live: mayWrite, run_id: run.id ?? undoRun?.id ?? null,
    site: site ? { name: site.name, week: M.weekLines(armed!) } : null, cameras: results });
});
