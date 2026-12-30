// cos-site-watch: is every field site actually being watched? James Martin, 30 Dec 2026 ("we have to put something in
// place for this"): New Huffman sat in Test for 21 days, a site was cancelled by mistake and a new install was never added.
//   cron (x-camera-cron-secret) {action:'run'}  -> compare mHelp's field sites with Watchful and save the result
//   Owner / IT sign-in {action:'read'}          -> the saved result
//   Owner sign-in {action:'set', key, status, reason} -> say a site is monitored or not monitored, and why
// READ ONLY in Watchful (watchful.ts refuses anything but GET there). It emails, texts and alerts nobody.
import { readSiteDetail, readSiteLog, readSites, signIn } from '../cos-sd-check/watchful.ts';
import { canRead, canSet, fieldSites, judge, lastChange, matchSite, needsLog, readRequest, type Change, type Choice, type Detail, type Profile } from './rules.ts';

const env = (k: string) => Deno.env.get(k) ?? '';
const URL_ = env('SUPABASE_URL'), SERVICE = env('SUPABASE_SERVICE_ROLE_KEY'), ANON = env('SUPABASE_ANON_KEY');
const ORIGIN = 'https://cypressriveroasis2023-sudo.github.io';
function reply(request: Request, body: unknown, status = 200) {
  const h = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' });
  if (request.headers.get('Origin') === ORIGIN) { h.set('Access-Control-Allow-Origin', ORIGIN); h.set('Access-Control-Allow-Headers', 'authorization, content-type'); h.set('Access-Control-Allow-Methods', 'POST, OPTIONS'); }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: h });
}
const admin = { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json' };
async function rpc(name: string, args: unknown = {}) {
  const r = await fetch(URL_ + '/rest/v1/rpc/' + name, { method: 'POST', headers: admin, body: JSON.stringify(args), signal: AbortSignal.timeout(20000) });
  if (!r.ok) { await r.body?.cancel(); throw Error('rpc ' + name + ' ' + r.status); }
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
async function profileOf(token: string): Promise<Profile | null> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return null;
  const u = await user.json();
  if (typeof u?.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return null;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,full_name,role,active,archived_at&user_id=eq.' + u.id + '&limit=1', { headers: admin, signal: AbortSignal.timeout(10000) });
  const p = rows.ok ? (await rows.json())?.[0] : null;
  return p && p.user_id === u.id && !p.archived_at ? { id: u.id, name: String(p.full_name ?? ''), role: String(p.role ?? ''), active: p.active === true } : null;
}

async function run() {
  const now = Date.now();
  const input = await rpc('cos_site_watch_inputs_v1');
  const sites = fieldSites(input?.field ?? []);
  // An empty or old mHelp list must never read as "every site is covered".
  if (sites.length < 40 || !(now - Date.parse(input?.fieldAt) < 12 * 3600000)) throw Error('mhelp_list_not_current');
  const token = await signIn(env('WATCHFUL_BOT_EMAIL'), env('WATCHFUL_BOT_PASSWORD'));
  const all = await readSites(token);
  if (all.length < 40) throw Error('watchful_list_too_short');
  const choices = new Map<string, Choice>((input.choices ?? []).map((c: Choice) => [c.key, c]));
  const matched = sites.map(s => ({ s, m: matchSite(s, all, choices.get(s.key)?.project) }));
  const details = new Map<string, Detail | null>(), logs = new Map<string, Change | null>();
  const queue = [...new Map(matched.filter(x => x.m.site).map(x => [x.m.site!.id, x.m.site!])).values()];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let w = queue.shift(); w; w = queue.shift()) {
      if (Date.now() - now > 100000) return;
      details.set(w.id, await readSiteDetail(token, w.id).catch(() => null));
      if (needsLog(w)) logs.set(w.id, lastChange(await readSiteLog(token, w.id).catch(() => []), w.profile));
    }
  }));
  const rows = matched.map(({ s, m }) => ({ ...judge(s, choices.get(s.key), m, m.site ? details.get(m.site.id) ?? null : null, m.site ? logs.get(m.site.id) ?? null : null, now),
    account: m.site ? details.get(m.site.id)?.account ?? null : null }));
  const count = (state: string) => rows.filter(r => r.state === state).length;
  const totals = { sites: rows.length, bad: count('bad'), ask: count('ask'), ok: count('ok'), off: count('off'), watchful: all.length };
  await rpc('cos_site_watch_save_v1', { p_rows: rows, p_totals: totals });
  return totals;
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return reply(request, null, 204);
  if (request.method !== 'POST') return reply(request, { error: 'Use POST.' }, 405);
  let body: any;
  try { body = await request.json(); } catch { return reply(request, { error: 'The request could not be read.' }, 400); }
  const secret = request.headers.get('x-camera-cron-secret');
  if (secret) {
    if (await rpc('verify_camera_health_cron_secret', { candidate: secret }).catch(() => false) !== true) return reply(request, { error: 'Forbidden' }, 403);
    if (body?.action !== 'run') return reply(request, { error: 'The request could not be read.' }, 400);
    try { return reply(request, { ok: true, ...await run() }); }
    catch (e) {
      const why = String((e as Error)?.message ?? e).slice(0, 120);
      await rpc('cos_site_watch_failed_v1', { p_error: why }).catch(() => {});
      return reply(request, { ok: false, error: why }, 502);
    }
  }
  const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply(request, { error: 'Sign in to COS to continue.' }, 401);
  const ask = readRequest(body);
  if (!ask) return reply(request, { error: body?.action === 'set' ? 'Say why the site is not monitored.' : 'The request could not be read.' }, 400);
  let who: Profile | null;
  try { who = await profileOf(token); } catch { return reply(request, { error: 'Your sign-in could not be checked.' }, 503); }
  if (!canRead(who)) return reply(request, { error: 'This list is for COS Owner and IT accounts.' }, 403);
  try {
    if (ask.action === 'set') {
      if (!canSet(who)) return reply(request, { error: 'Only the Owner decides which sites are monitored.' }, 403);
      const saved = await rpc('cos_site_watch_set_v1', { p_key: ask.key, p_status: ask.status, p_reason: ask.reason, p_by: who!.name || 'COS Owner' });
      if (saved !== true) return reply(request, { error: 'COS does not know that site.' }, 409);
    }
    return reply(request, { ok: true, canSet: canSet(who), ...await rpc('cos_site_watch_read_v1') });
  } catch { return reply(request, { error: 'The site list is unavailable right now.' }, 503); }
});
