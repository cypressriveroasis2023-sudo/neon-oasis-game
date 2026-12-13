// cos-router-restart: restart one InHand router from the COS unit card (James, 12 Dec 2026).
//
// The only command COS sends to InHand. Small and standalone, on Tech Check (where camera_unit_routers lives).
// It checks the caller's own Tech Check sign-in and profile: active Owner or IT only. Every rule (router linked,
// online in a fresh InHand reading, 30 minutes between restarts of one router, 6 an hour and 30 a day across the
// fleet) is decided in public.cos_router_restart_begin_v1, which also writes who asked and when to
// inhand_private.router_restarts before anything is sent.
//
// It never signs in to InHand. It borrows the session the 30-minute pull keeps (inhand-router-status-pull), so only
// one place ever renews that session. The session and the device id never leave this function.
//
// Test path: the scheduler secret with {"test": true} may restart a router only on a unit COS places in the shop.
import { allowed, deviceIdOk, outcomeOf, readRequest, type Profile } from './rules.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const INHAND_ORIGIN = 'https://iot.inhandnetworks.com';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);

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
const reply = (request: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });

async function profileOf(token: string): Promise<Profile | null> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return null;
  const u = await user.json();
  if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return null;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,full_name,role,active,archived_at&user_id=eq.' + u.id + '&limit=1',
    { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return null;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  if (!p || p.user_id !== u.id || p.archived_at) return null;
  return { id: u.id, name: typeof p.full_name === 'string' ? p.full_name : '', role: String(p.role || ''), active: p.active === true };
}

async function rpc(name: string, args: unknown) {
  const r = await fetch(URL_ + '/rest/v1/rpc/' + name, {
    method: 'POST', headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json' },
    body: JSON.stringify(args), signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw Error('rpc');
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply(request, { error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply(request, { error: 'Router restart is unavailable.' }, 503);
  let body: unknown;
  try { body = await request.json(); } catch { return reply(request, { error: 'The request could not be read.' }, 400); }
  const ask = readRequest(body);
  if (!ask) return reply(request, { error: 'The request could not be read.' }, 400);

  let actorId: string | null = null, actorName = '';
  if (ask.test) {
    let valid = false;
    try { valid = (await rpc('verify_camera_health_cron_secret', { candidate: request.headers.get('x-camera-cron-secret') })) === true; } catch { /* refused below */ }
    if (!valid) return reply(request, { error: 'Forbidden' }, 403);
    actorName = 'COS test (shop router only)';
  } else {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!token || token.length > 8192) return reply(request, { error: 'Sign in to COS to continue.' }, 401);
    let profile: Profile | null = null;
    try { profile = await profileOf(token); } catch { return reply(request, { error: 'Your sign-in could not be checked.' }, 503); }
    if (!allowed(profile)) return reply(request, { error: 'Restarting a router is for COS Owner and IT accounts.' }, 403);
    actorId = profile!.id;
    actorName = (profile!.name || 'COS user') + ' (' + (profile!.role === 'owner' ? 'Owner' : 'IT') + ')';
  }

  let begin: any;
  try {
    begin = await rpc('cos_router_restart_begin_v1', { p_unit_key: ask.unit, p_actor_id: actorId, p_actor_name: actorName, p_shop_only: ask.test });
  } catch { return reply(request, { ok: false, message: 'Router restart is unavailable right now. Nothing was sent.' }, 503); }
  if (!begin || begin.ok !== true) {
    return reply(request, { ok: false, code: begin?.code || 'refused', message: begin?.message || 'The restart was not sent.' }, 409);
  }
  const finish = async (state: string, detail: string) => { try { await rpc('cos_router_restart_finish_v1', { p_id: begin.id, p_state: state, p_detail: detail }); } catch { /* the log row stays 'started' */ } };
  if (!deviceIdOk(begin.device_id) || typeof begin.token !== 'string' || !begin.token) {
    await finish('failed', 'bad device id or session');
    return reply(request, { ok: false, message: 'COS could not address this router. Nothing was sent.' }, 409);
  }

  let outcome;
  try {
    const response = await fetch(INHAND_ORIGIN + '/api/device/' + begin.device_id + '/methods', {
      method: 'POST', redirect: 'manual',
      headers: { Authorization: 'Bearer ' + begin.token, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ method: 'reboot', timeout: 15000 }),
      signal: AbortSignal.timeout(30000),
    });
    const text = (await response.text()).slice(0, 8000);
    let json: unknown = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    outcome = outcomeOf(response.status, json);
  } catch {
    // No answer at all: the command may or may not have left. Count it as sent so the 30-minute rule holds.
    outcome = { state: 'sent' as const, detail: 'no answer in 30s', message: 'Restart sent, but InHand did not answer in time. The router may already be restarting. Give it 5 minutes before trying again.' };
  }
  await finish(outcome.state, outcome.detail);
  return reply(request, { ok: outcome.state === 'sent', state: outcome.state, unit: begin.unit, message: outcome.message }, outcome.state === 'sent' ? 200 : 502);
});
