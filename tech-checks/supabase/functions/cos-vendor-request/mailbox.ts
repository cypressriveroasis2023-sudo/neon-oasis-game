// Only the signed-in COS user can use their matching Gmail mailbox. No OAuth grant
// is shared between callers, cached in this isolate, or included in a request log.
import {SENDER, type Sender} from './templates.ts';

const OWNER_ID = 'e4abc521-1ef3-45a6-9829-b87faff78210';
export const NO_MAILBOX = 'Set a company notification email on your COS profile before sending vendor mail.';
export const WRONG_MAILBOX = 'Choose the Google account that matches your COS email. Nothing was sent.';

export function mailbox(id: string, actor: {email?: string; name?: string; owner?: boolean}): Sender | null {
  const email = String(actor.email || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._+-]*@camerasonsite\.com$/.test(email)) return null;
  const james = id === OWNER_ID && !!actor.owner;
  if ((email === SENDER) !== james) return null;
  return {name: String(actor.name || 'Cameras Onsite'), email, james, it: !actor.owner};
}

type Env = (key: string) => string | undefined;
export const webClient = (env: Env) => env('COS_VENDOR_GOOGLE_CLIENT_ID') || env('TECHCHECK_GOOGLE_CLIENT_ID') || '';

export async function googleMailbox(sender: Sender, code: unknown, origin: string | null, env: Env, request: typeof fetch) {
  // James's previously connected account is private to his COS identity.
  // Everyone else supplies a single-use Google popup code at Send.
  const saved = sender.james && sender.email === SENDER;
  const prefix = !saved && env('COS_VENDOR_GOOGLE_CLIENT_ID') ? 'COS_VENDOR_GOOGLE_' : 'TECHCHECK_GOOGLE_';
  const client_id = env(prefix + 'CLIENT_ID'), client_secret = env(prefix + 'CLIENT_SECRET');
  if (!client_id || !client_secret) throw new Error('COS needs a Google mail connection.');
  const body = new URLSearchParams({client_id, client_secret});
  if (saved) {
    const refresh = env('TECHCHECK_GOOGLE_REFRESH_TOKEN');
    if (!refresh) throw new Error('Reconnect your Google account.');
    body.set('grant_type', 'refresh_token');
    body.set('refresh_token', refresh);
  } else {
    if (!origin || typeof code !== 'string' || !code || code.length > 4096) throw new Error('Authorize your own Gmail account before sending.');
    body.set('grant_type', 'authorization_code');
    body.set('code', code);
    body.set('redirect_uri', origin);
  }
  const r = await request('https://oauth2.googleapis.com/token', {method: 'POST', redirect: 'error',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body, signal: AbortSignal.timeout(20000)});
  const t = await r.json();
  if (!r.ok || !t.access_token) throw new Error('Google authorization failed. Reconnect your own company Gmail and try again.');
  if (!String(t.scope || '').split(/\s+/).some(s => /^https:\/\/(www\.googleapis\.com\/auth\/gmail\.(send|compose|modify)|mail\.google\.com\/?)$/.test(s)))
    throw new Error('Allow Gmail to send email for your company account.');
  const auth = {Authorization: 'Bearer ' + t.access_token};
  const who = await request('https://openidconnect.googleapis.com/v1/userinfo', {headers: auth, redirect: 'error', signal: AbortSignal.timeout(20000)});
  const me = await who.json();
  if (!who.ok || me.email_verified !== true || String(me.email || '').toLowerCase() !== sender.email) throw new Error(WRONG_MAILBOX);
  return auth;
}
