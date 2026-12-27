// cos-down-alerts: the COS Board "Down alerts" tab (James, Sun 6 Dec 2026: "I want something to be able to use this
// info on COS"). Read only. Answers what the down-unit email watch (cos-down-unit-email) knows right now: units down,
// units waiting on a second check, units that keep dropping, and every email sent in the last 48 hours with who it was
// meant for and where it went, and (17 Dec 2026) every restart sent from COS in the last 48 hours. COS Owner and IT only,
// checked against their own sign-in. Nothing is written.
import { createClient } from 'npm:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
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

/** Owner and IT only, active, not archived. Same check as cos-helios-speaker-check. */
async function ownerOrIt(token: string): Promise<boolean> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return false;
  const u = await user.json();
  if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return false;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,role,active,archived_at&user_id=eq.' + u.id + '&limit=1',
    { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return false;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  return !!p && p.user_id === u.id && !p.archived_at && p.active === true && (p.role === 'owner' || p.role === 'it');
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply(request, { error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply(request, { error: 'Down alerts are unavailable.' }, 503);
  let body: Record<string, unknown> = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* checked below */ }
  if (body.action !== 'read') return reply(request, { error: 'The request could not be read.' }, 400);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply(request, { error: 'Sign in to COS to continue.' }, 401);
  let ok = false;
  try { ok = await ownerOrIt(token); } catch { return reply(request, { error: 'Your sign-in could not be checked.' }, 503); }
  if (!ok) return reply(request, { error: 'Down alerts are for COS Owner and IT accounts.' }, 403);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('cos_down_alerts_board_v1');
  if (error || !data) return reply(request, { error: 'Down alerts are unavailable right now.' }, 503);
  // Restarts sent from COS in the last 48 hours (James, 17 Dec 2026: "A then b"): cameras, recorders, Snipers and routers.
  // An extra: if it cannot be read, the alerts still go out without it.
  try {
    const r = await db.rpc('cos_restarts_recent_v1', { p_hours: 48 });
    if (!r.error && Array.isArray(r.data) && data && typeof data === 'object') (data as Record<string, unknown>).restarts = r.data;
  } catch { /* alerts without restarts */ }
  // The legacy customer mailer may be off. Read the independent exact-field coverage guard.
  // No access changes, writes, customer messages or status overrides.
  try {
    const r = await db.rpc('cos_field_coverage_v1');
    const scan = await db.rpc('cos_field_coverage_scan_status_v1');
    (data as Record<string, unknown>).coverage = !r.error && r.data?.contract === 'COS_FIELD_COVERAGE_V1' ? {...r.data,scan:!scan.error?scan.data:null} : null;
  } catch { (data as Record<string, unknown>).coverage = null; }
  return reply(request, data);
});
