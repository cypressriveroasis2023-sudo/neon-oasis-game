// cos-camera-motion (Tech Check, 13 Dec 2026; James: "get the cameras to all start sending motion as well so we can see it
// and flag it", then option A: COS collects it, no camera changes).
// READ ONLY at the camera: LAPI login PUT and GET record search, nothing else (guarded fetch in camera.ts).
// Actions:
//   cron (x-camera-cron-secret) {action:'run'}  -> read the motion events each due online field Alibi camera recorded on its
//                                                  card since the last read (at most the last 2 hours), save them
//   Owner / IT {action:'read', hours?}          -> motion events of the last N hours (1..168) and the flagged list
//   Owner / IT {action:'flag', camera_id, begin, on, note?} -> flag or unflag one event
// Passwords: the stored one, then its spares, one try each and only after a refusal (as the Camera Desk and the Wall). A
// refused camera rests 6 hours (cos_motion_targets_v1). Recorders are not read here.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { get, guarded, login, SEARCH } from './camera.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const BATCH = 140, WORKERS = 8, BUDGET_MS = 110_000, LOOKBACK_S = 2 * 3600;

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
async function ownerOrIt(token: string): Promise<string | null> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return null;
  const u = await user.json();
  if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return null;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,role,active,archived_at&user_id=eq.' + u.id + '&limit=1',
    { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return null;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  const ok = !!p && p.user_id === u.id && !p.archived_at && p.active === true && (p.role === 'owner' || p.role === 'it');
  return ok ? (typeof u.email === 'string' ? u.email.slice(0, 200) : 'COS') : null;
}

type Target = { camera_device_id: number; unit_key: string; camera: string; host: string; port: number; scanned_to: number | null };
const refusedMsg = (m: string) => /login refused/i.test(m);

/** Motion segments in [b, e): camera RecordType 1 is the all-day recording; anything else is an event. */
async function motion(s: any, b: number, e: number, depth = 0): Promise<{ b: number; e: number }[]> {
  const r = await get(s, SEARCH, `Begin=${b}&End=${e}`);
  if (r.http === 401) throw new Error('record search HTTP 401');
  if (r.http !== 200) throw new Error('record search HTTP ' + r.http);
  const d = r.json?.Data ?? {}, list = Array.isArray(d.RecordInfos) ? d.RecordInfos : [];
  if (Number(d.Total ?? list.length) > list.length && depth < 4 && e - b > 600) {
    const m = Math.floor((b + e) / 2);
    return [...await motion(s, b, m, depth + 1), ...await motion(s, m, e, depth + 1)];
  }
  return list.map((x: any) => ({ b: Number(x.Begin), e: Number(x.End), t: Number(x.RecordType) }))
    .filter((x: any) => x.b > 0 && x.e > x.b && x.t !== 1).map((x: any) => ({ b: x.b, e: x.e }));
}

async function scanOne(t: Target, user: string, passes: string[]) {
  const base = { camera_device_id: t.camera_device_id, unit_key: t.unit_key, camera: t.camera };
  const now = Math.floor(Date.now() / 1000);
  const from = Math.max(now - LOOKBACK_S, (t.scanned_to ?? 0) - 300);   // a little overlap so an event in progress is finished
  let last: unknown = null;
  for (const pw of passes) {
    try {
      const s = await login(guarded(t.host), t.host, t.port, user, pw);
      const got = await motion(s, from, now);
      return { ...base, ok: true, error: null, scanned_to: now, motion: got.slice(0, 300) };
    } catch (e) {
      last = e;
      if (!refusedMsg(String((e as Error)?.message || e))) break;
    }
  }
  return { ...base, ok: false, error: String((last as Error)?.message || last || 'failed').slice(0, 160), scanned_to: null, motion: [] };
}

Deno.serve(async request => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply({ error: 'Motion is unavailable.' }, 503);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  let body: Record<string, unknown> = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* */ }
  const action = String(body.action ?? '');

  const secret = request.headers.get('x-camera-cron-secret');
  if (secret) {
    const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: secret });
    if (valid !== true) return reply({ error: 'Forbidden' }, 403);
    if (action !== 'run') return reply({ error: 'Invalid request' }, 400);
    const { data: targets, error } = await db.rpc('cos_motion_targets_v1', { p_limit: BATCH });
    if (error) return reply({ ok: false, error: 'targets_failed' }, 502);
    const list = (targets ?? []) as Target[];
    if (!list.length) return reply({ ok: true, read: 0 });
    const { data: cred } = await db.rpc('get_camera_playback_secrets');
    const c0 = Array.isArray(cred) ? cred[0] : cred;
    if (!c0?.username) return reply({ ok: false, error: 'no stored camera login' }, 503);
    const passes = [c0.password, ...(c0.alt_passwords ?? [])].filter((x: string, k: number, a: string[]) => !!x && a.indexOf(x) === k);
    const started = Date.now(), rows: any[] = [];
    let i = 0;
    const worker = async () => { while (i < list.length && Date.now() - started < BUDGET_MS) { const t = list[i++]; rows.push(await scanOne(t, c0.username, passes)); } };
    await Promise.all(Array.from({ length: WORKERS }, worker));
    const { data: saved, error: e2 } = await db.rpc('cos_motion_save_v1', { p_rows: rows });
    if (e2) return reply({ ok: false, error: 'save_failed', detail: e2.message }, 502);
    return reply({ ok: true, read: rows.length, reached: rows.filter(r => r.ok).length, events: saved ?? 0, ms: Date.now() - started });
  }

  if (action !== 'read' && action !== 'flag') return reply({ error: 'The request could not be read.' }, 400);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply({ error: 'Sign in to COS to continue.' }, 401);
  let who: string | null = null;
  try { who = await ownerOrIt(token); } catch { return reply({ error: 'Your sign-in could not be checked.' }, 503); }
  if (!who) return reply({ error: 'Motion is for COS Owner and IT accounts.' }, 403);
  if (action === 'read') {
    const hours = Math.max(1, Math.min(168, Math.floor(Number(body.hours ?? 24)) || 24));
    const { data, error } = await db.rpc('cos_motion_read_v1', { p_hours: hours });
    if (error) return reply({ error: 'Motion is unavailable right now.' }, 503);
    return reply(data);
  }
  const cam = Math.floor(Number(body.camera_id)), begin = Math.floor(Number(body.begin));
  if (!(cam > 0) || !(begin > 1.7e9)) return reply({ error: 'Which event?' }, 400);
  const note = typeof body.note === 'string' ? body.note.slice(0, 300) : null;
  const { data, error } = await db.rpc('cos_motion_flag_v1', { p_camera: cam, p_begin: begin, p_on: body.on !== false, p_by: who, p_note: note });
  if (error) return reply({ error: 'The flag could not be saved.' }, 503);
  return reply({ ok: data === true });
});
