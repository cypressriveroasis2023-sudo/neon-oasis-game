// cos-health: COS Health for COS (More > COS Health). James Martin, 31 Dec 2026 ("Yes" to the COS cleanup).
//
// Small and standalone, on Tech Check (where every scheduled job runs). It checks the caller's own Tech Check
// sign-in and profile. `read` (active Owner or IT) returns public.cos_job_health_v1(): every scheduled job with its
// last start, its runs and failed starts in 24 hours, and the error answers pg_net got back in about the last 6 hours.
// READ ONLY. It runs no job, changes no schedule and writes nothing. There is no other action.
import { allowed, readRequest, type Profile } from './rules.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io']);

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
  return r.json();
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply(request, { error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply(request, { error: 'COS Health is unavailable.' }, 503);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply(request, { error: 'Sign in to COS to continue.' }, 401);
  let body: unknown;
  try { body = await request.json(); } catch { return reply(request, { error: 'The request could not be read.' }, 400); }
  if (!readRequest(body)) return reply(request, { error: 'The request could not be read.' }, 400);
  let profile: Profile | null = null;
  try { profile = await profileOf(token); } catch { return reply(request, { error: 'Your sign-in could not be checked.' }, 503); }
  if (!allowed(profile)) return reply(request, { error: 'COS Health is for COS Owner and IT accounts.' }, 403);
  try {
    const data = await rpc('cos_job_health_v1', {});
    if (!data || typeof data !== 'object' || !Array.isArray(data.jobs)) return reply(request, { error: 'COS Health is unavailable right now.' }, 503);
    return reply(request, data);
  } catch {
    return reply(request, { error: 'COS Health is unavailable right now.' }, 503);
  }
});
