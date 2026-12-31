// cos-mail-watch: emails about a down unit sent outside COS show on its card (James Martin, 31 Dec 2026: "I see this unit
// doesn't have an email that I sent on the bottom and the follow up I did after"; chose A = connect a mailbox read-only once).
// Owner: `connect {code}` (one Google popup, gmail.readonly), `disconnect`. Owner and IT: `status`.
// Scheduler (camera cron secret): `run` reads only messages whose subject says "camera offline", headers only, and saves
// unit / kind / sender name or customer domain / count / time (cos_mail_watch_save_v1). Nothing is written to Gmail.
// verify_jwt off: the caller's own sign-in is checked. The refresh token lives in Vault and never leaves the server.
import {classifyAll, type Head} from './rules.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGIN = 'https://cypressriveroasis2023-sudo.github.io';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUERY = 'subject:"camera offline" newer_than:21d';
const READ = 'https://www.googleapis.com/auth/gmail.readonly';
const MAX_NEW = 40;

const env = (n: string) => Deno.env.get(n) ?? '';
function googleApp() {
  const p = env('COS_VENDOR_GOOGLE_CLIENT_ID') ? 'COS_VENDOR_GOOGLE_' : 'TECHCHECK_GOOGLE_';
  return {id: env(p + 'CLIENT_ID'), secret: env(p + 'CLIENT_SECRET')};
}
async function rpc(name: string, args: Record<string, unknown>) {
  const r = await fetch(URL_ + '/rest/v1/rpc/' + name, {method: 'POST', signal: AbortSignal.timeout(15000),
    headers: {apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json'}, body: JSON.stringify(args)});
  if (!r.ok) throw Error('db ' + name + ' ' + r.status);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
async function who(token: string): Promise<{id: string; email: string} | null> {
  const r = await fetch(URL_ + '/auth/v1/user', {headers: {apikey: ANON || SERVICE, Authorization: 'Bearer ' + token}, signal: AbortSignal.timeout(10000)});
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  return typeof j?.id === 'string' && UUID.test(j.id) ? {id: j.id, email: String(j.email || '')} : null;
}
async function cronOk(secret: string | null): Promise<boolean> {
  if (!secret || secret.length > 512) return false;
  try { return (await rpc('verify_camera_health_cron_secret', {candidate: secret})) === true; } catch { return false; }
}

/** Exchange the popup's one-use code; it must carry read access and a refresh token for a camerasonsite.com mailbox. */
async function exchange(code: string, origin: string): Promise<{token: string; email: string} | string> {
  const app = googleApp();
  if (!app.id || !app.secret) return 'Google is not set up for COS.';
  const r = await fetch('https://oauth2.googleapis.com/token', {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({client_id: app.id, client_secret: app.secret, grant_type: 'authorization_code', code, redirect_uri: origin})});
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token) return 'Google did not accept the sign-in. Try Connect again.';
  if (!String(t.scope || '').split(/\s+/).includes(READ)) return 'Google did not give COS permission to read the mailbox. Tick the Gmail box and try again.';
  const me = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {headers: {Authorization: 'Bearer ' + t.access_token}, signal: AbortSignal.timeout(15000)})
    .then(x => x.ok ? x.json() : null).catch(() => null);
  const email = String(me?.email || '').toLowerCase();
  if (me?.email_verified !== true || !/@camerasonsite\.com$/.test(email)) return 'Choose a camerasonsite.com Google account.';
  if (!t.refresh_token) return 'Google did not give COS a lasting connection because this account allowed COS before. Open myaccount.google.com/permissions, remove COS, then press Connect again.';
  return {token: String(t.refresh_token), email};
}

async function accessToken(refresh: string): Promise<string | null> {
  const app = googleApp();
  const r = await fetch('https://oauth2.googleapis.com/token', {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({client_id: app.id, client_secret: app.secret, grant_type: 'refresh_token', refresh_token: refresh})});
  const t = await r.json().catch(() => ({}));
  return r.ok && t.access_token ? String(t.access_token) : null;
}

/** One run: list the "camera offline" emails of the last 21 days, fetch headers of the new ones, save what COS keeps. */
export async function runOnce(): Promise<{ok: boolean; saved?: number; error?: string}> {
  const keep = await rpc('cos_mail_watch_token_v1', {});
  if (!keep?.token) return {ok: true, saved: 0, error: 'not connected'};
  const access = await accessToken(keep.token);
  if (!access) { await rpc('cos_mail_watch_save_v1', {p_rows: [], p_error: 'Google refused the saved connection. Connect the mailbox again.'}); return {ok: false, error: 'refused'}; }
  const auth = {Authorization: 'Bearer ' + access};
  const ids: {id: string; threadId: string}[] = [];
  let page = '';
  for (let i = 0; i < 4; i++) {
    const u = 'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=100&q=' + encodeURIComponent(QUERY) + (page ? '&pageToken=' + page : '');
    const r = await fetch(u, {headers: auth, signal: AbortSignal.timeout(15000)});
    if (!r.ok) { await rpc('cos_mail_watch_save_v1', {p_rows: [], p_error: 'Gmail list answered ' + r.status}); return {ok: false, error: 'list ' + r.status}; }
    const j = await r.json();
    ids.push(...(j.messages || []));
    page = j.nextPageToken || '';
    if (!page) break;
  }
  const known = new Set<string>(await rpc('cos_mail_watch_known_v1', {p_ids: ids.map(m => m.id)}) || []);
  const fresh = ids.filter(m => !known.has(m.id)).slice(0, MAX_NEW);
  const heads: Head[] = [];
  for (const m of fresh) {
    const u = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/' + m.id + '?format=metadata' +
      ['Subject', 'From', 'To', 'Cc', 'Auto-Submitted'].map(n => '&metadataHeaders=' + n).join('');
    const r = await fetch(u, {headers: auth, signal: AbortSignal.timeout(15000)});
    if (!r.ok) continue;
    const j = await r.json();
    const hd = (n: string) => String((j.payload?.headers || []).find((x: {name: string}) => x.name.toLowerCase() === n.toLowerCase())?.value || '');
    heads.push({id: String(j.id), thread: String(j.threadId), subject: hd('Subject'), from: hd('From'), to: hd('To'), cc: hd('Cc'),
      auto: hd('Auto-Submitted'), date: Number(j.internalDate)});
  }
  const ours = new Set<string>(await rpc('cos_mail_watch_units_v1', {}) || []);
  const rows = classifyAll(heads, ours);
  const saved = await rpc('cos_mail_watch_save_v1', {p_rows: rows, p_error: null});
  return {ok: true, saved: Number(saved) || 0};
}

export async function handle(req: Request): Promise<Response> {
  const headers = new Headers({'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
  if (req.headers.get('Origin') === ORIGIN) {
    headers.set('Access-Control-Allow-Origin', ORIGIN); headers.set('Access-Control-Allow-Headers', 'authorization, content-type');
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS'); headers.set('Vary', 'Origin');
  }
  const reply = (b: unknown, s = 200) => new Response(JSON.stringify(b), {status: s, headers});
  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers});
  if (req.method !== 'POST') return reply({error: 'Use POST.'}, 405);
  if (!URL_ || !SERVICE) return reply({error: 'Not set up.'}, 503);
  try {
    if (req.headers.get('x-camera-cron-secret') !== null) {
      if (!await cronOk(req.headers.get('x-camera-cron-secret'))) return reply({error: 'Not allowed.'}, 403);
      return reply(await runOnce());
    }
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    if (!token || token.length > 8192) return reply({error: 'Sign in to COS.'}, 401);
    const me = await who(token);
    if (!me) return reply({error: 'Sign in to COS.'}, 401);
    const role = await rpc('cos_mail_watch_role_v1', {p_actor: me.id});
    if (role !== 'owner' && role !== 'it') return reply({error: 'This is for the Owner and IT.'}, 403);
    const body = await req.json().catch(() => null) as {action?: unknown; code?: unknown} | null;
    const action = body?.action;
    if (action === 'status') {
      const st = await rpc('cos_mail_watch_status_v1', {});
      return reply({ok: true, ...st, canConnect: role === 'owner', google: role === 'owner' ? {client: googleApp().id, email: me.email} : null});
    }
    if (role !== 'owner') return reply({error: 'Only the Owner connects the mailbox.'}, 403);
    if (action === 'connect') {
      const origin = req.headers.get('Origin');
      if (typeof body?.code !== 'string' || !body.code || body.code.length > 4096 || origin !== ORIGIN) return reply({error: 'Connect again from COS.'}, 400);
      const got = await exchange(body.code, origin);
      if (typeof got === 'string') return reply({error: got}, 400);
      await rpc('cos_mail_watch_connect_v1', {p_token: got.token, p_email: got.email, p_actor: me.id});
      const first = await runOnce().catch(() => ({ok: false, error: 'first read failed'}));
      return reply({ok: true, email: got.email, first});
    }
    if (action === 'disconnect') {
      const keep = await rpc('cos_mail_watch_token_v1', {});
      if (keep?.token) await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(keep.token), {method: 'POST', signal: AbortSignal.timeout(10000)}).catch(() => null);
      await rpc('cos_mail_watch_disconnect_v1', {p_actor: me.id});
      return reply({ok: true});
    }
    return reply({error: 'Unknown action.'}, 400);
  } catch (e) {
    console.error('cos-mail-watch', e instanceof Error ? e.message : 'error');
    return reply({error: 'COS could not do that right now. Try again.'}, 500);
  }
}

if (import.meta.main) Deno.serve(handle);
