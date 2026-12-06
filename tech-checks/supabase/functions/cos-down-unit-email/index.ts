// cos-down-unit-email (Tech Check). Scheduled only: the cron sends the camera cron secret, as for the camera sweep.
//   {}                    one run (see run.ts). mode 'off' does nothing; 'dry_run' sends every email to James only.
//   {"action":"summary"}  the dry-run week summary, emailed to James only.
// Never signs in to a camera, NVR, Sniper or router. The only device contact is a TCP connect (443, then 80).
import {DRY_RUN_TO, forMode, JAMES, rawEmail, SENDER, type Mail} from './rules.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}});

export function createDownEmailHandler(o: {verify: (secret: string) => Promise<boolean>; run: (secret: string) => Promise<unknown>; summary: () => Promise<unknown>}) {
  return async (req: Request) => {
    if (req.method !== 'POST' || req.headers.has('origin')) return json({error: 'Scheduled request required'}, 405);
    const secret = req.headers.get('x-camera-cron-secret') || '';
    if (!secret || secret.length > 1024 || /\s/.test(secret)) return json({error: 'Forbidden'}, 403);
    try { if (!await o.verify(secret)) return json({error: 'Forbidden'}, 403); } catch { return json({error: 'Forbidden'}, 403); }
    let body: Record<string, unknown> = {};
    try { const raw = await req.text(); if (raw.length > 64) throw 0; if (raw.trim()) body = JSON.parse(raw); } catch { return json({error: 'Invalid request'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error: 'Invalid request'}, 400);
    const action = body.action ?? 'run';
    try {
      if (action === 'run') return json({ok: true, ...(await o.run(secret) as object)});
      if (action === 'summary') return json({ok: true, ...(await o.summary() as object)});
    } catch (e) { return json({ok: false, error: String((e as Error).message || e).slice(0, 200)}, 500); }
    return json({error: 'Invalid request'}, 400);
  };
}

/** James's Gmail, the same connection and secrets as cos-vendor-request. Never sends from another account. */
export function gmailSender(env: (n: string) => string | undefined, request: typeof fetch = fetch) {
  let auth: Record<string, string> | null = null;
  async function connect() {
    if (auth) return auth;
    const c = ['TECHCHECK_GOOGLE_CLIENT_ID', 'TECHCHECK_GOOGLE_CLIENT_SECRET', 'TECHCHECK_GOOGLE_REFRESH_TOKEN'].map(n => String(env(n) || ''));
    if (c.some(v => !v)) throw new Error('google_not_set_up');
    const r = await request('https://oauth2.googleapis.com/token', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({client_id: c[0], client_secret: c[1], refresh_token: c[2], grant_type: 'refresh_token'}), signal: AbortSignal.timeout(20000)});
    const t = await r.json().catch(() => ({}));
    if (!r.ok || !t.access_token) throw new Error('google_reconnect_needed');
    const a = {Authorization: 'Bearer ' + t.access_token};
    const who = await request('https://openidconnect.googleapis.com/v1/userinfo', {headers: a, signal: AbortSignal.timeout(20000)});
    const me = await who.json().catch(() => ({}));
    if (!who.ok || String(me.email || '').toLowerCase() !== SENDER || me.email_verified !== true) throw new Error('google_not_james');
    return (auth = a);
  }
  return async (mail: Mail, id: string): Promise<string> => {
    const a = await connect();
    const r = await request('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {method: 'POST', headers: {...a, 'Content-Type': 'application/json'},
      body: JSON.stringify({raw: rawEmail(mail, id)}), signal: AbortSignal.timeout(30000)});
    const sent = await r.json().catch(() => ({}));
    if (!r.ok || !sent.id) throw new Error('gmail_refused_' + r.status);
    return String(sent.id);
  };
}

/** The dry-run week summary: counts, Unknown units (the cloud cannot reach them), and what would have been sent. */
export function summaryMail(s: {days: number; decisions: Record<string, number>; emails: Array<{unit: string; kind: string; to: string[]; subject: string; at: string}>;
  unknown: Array<{unit: string; reason: string}>; unwatched?: Array<{unit: string; reason: string}>; classes: Array<{unit: string; cls: string; why: string}>}, mode: 'dry_run' | 'live'): Mail {
  const lines = ['Down-unit emails: last ' + s.days + ' days (' + mode + ')', '',
    'Decisions:', ...Object.entries(s.decisions).sort().map(([k, v]) => '  ' + k + ': ' + v), '',
    'Emails (' + s.emails.length + '):', ...s.emails.map(e => '  ' + e.at.slice(0, 16).replace('T', ' ') + ' UTC  ' + e.unit + '  ' + e.kind + '  to ' + e.to.join(', ')), '',
    'Unknown now (' + s.unknown.length + '), never emailed:', ...s.unknown.map(u => '  ' + u.unit + ': ' + u.reason), '',
    'Field units not watched (' + (s.unwatched || []).length + '):', ...(s.unwatched || []).map(u => '  ' + u.unit + ': ' + u.reason), '',
    'Classes used for confirmed outages:', ...s.classes.map(c => '  ' + c.unit + ': ' + c.cls + ' (' + c.why + ')'), '',
    'To change a class, set class_overrides in the config. Live sending changes only on your go.'];
  return forMode({to: [mode === 'live' ? JAMES : DRY_RUN_TO], cc: [], bcc: [], subject: 'Down-unit emails: ' + s.days + '-day summary', body: lines.join('\n')}, 'live');
}
