// cos-helios-speaker-check: the Helios IP speaker check (James, 3 Dec 2026: "the IP speakers for the Helios ... ports
// are 1700 ... part of the checks"). Two jobs, both on Tech Check:
//  - run (cron, scheduler secret as the camera sweep): open a TCP connection to each placed Helios's public IP on
//    port 1700 (the speaker, inside 192.168.10.17) and save ok / failed with the time. Nothing is sent to the speaker.
//  - read (COS Owner or IT, their own sign-in): the latest result per speaker, for the unit card and Cameras tab.
// The checks run from us-east-1 (cron sends x-region), like the camera sweep: us-east-2 workers are refused by the AT&T range.
import { createClient } from 'npm:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const PORT = 1700, TIMEOUT_MS = 6000;
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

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

/** Owner and IT only, active, not archived. */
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

async function probe(host: string): Promise<{ ok: boolean; ms: number; error?: string }> {
  const t = Date.now(), controller = new AbortController();
  let timer: number | undefined;
  try {
    const connect = Deno.connect({ hostname: host, port: PORT, signal: controller.signal });
    const conn = await Promise.race([connect, new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, TIMEOUT_MS); })]);
    try { conn.close(); } catch { /* already closed */ }
    return { ok: true, ms: Date.now() - t };
  } catch (e) {
    const m = String((e as Error)?.message || e).toLowerCase();
    return { ok: false, ms: Date.now() - t, error: m.includes('refused') ? 'refused' : m.includes('timeout') || m.includes('abort') ? 'timeout' : 'unreachable' };
  } finally { if (timer) clearTimeout(timer); }
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply(request, { error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply(request, { error: 'Speaker checks are unavailable.' }, 503);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  let body: Record<string, unknown> = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* empty body is run */ }

  const secret = request.headers.get('x-camera-cron-secret');
  if (secret) {
    const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: secret });
    if (valid !== true) return reply(request, { error: 'Forbidden' }, 403);
    const { data: targets, error } = await db.rpc('cos_helios_speaker_targets_v1');
    if (error) return reply(request, { ok: false, error: 'targets_failed' }, 502);
    const list = ((targets || []) as Array<{ unit_key: string; public_ip: string }>).filter(t => IPV4.test(String(t.public_ip || '')));
    const rows = [];
    for (let i = 0; i < list.length; i += 8) {
      const part = await Promise.all(list.slice(i, i + 8).map(async t => ({ unit_key: t.unit_key, public_ip: t.public_ip, ...(await probe(t.public_ip)) })));
      rows.push(...part);
    }
    const { data: saved, error: saveError } = await db.rpc('cos_helios_speaker_save_v1', { p_rows: rows });
    if (saveError) return reply(request, { ok: false, error: 'save_failed' }, 502);
    return reply(request, { ok: true, checked: rows.length, answered: rows.filter(r => r.ok).length, saved });
  }

  if (body.action !== 'read') return reply(request, { error: 'The request could not be read.' }, 400);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply(request, { error: 'Sign in to COS to continue.' }, 401);
  let ok = false;
  try { ok = await ownerOrIt(token); } catch { return reply(request, { error: 'Your sign-in could not be checked.' }, 503); }
  if (!ok) return reply(request, { error: 'Speaker checks are for COS Owner and IT accounts.' }, 403);
  const { data, error } = await db.rpc('cos_helios_speakers_v1');
  if (error) return reply(request, { error: 'Speaker checks are unavailable right now.' }, 503);
  return reply(request, { speakers: data || [] });
});
