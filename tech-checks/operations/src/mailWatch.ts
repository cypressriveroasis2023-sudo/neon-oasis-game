// Emails about a down unit sent outside COS (James, 31 Dec 2026). Tech Check cos-mail-watch reads a connected
// camerasonsite.com mailbox read-only every 15 minutes; this only asks its status and connects it (Owner, one Google popup).
import {readParentAccessToken} from './cosPowerAlarms';
import {prepareGoogle} from './vendorGoogle';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-mail-watch';
export type MailWatch = {connected: boolean; email: string | null; lastOk: string | null; lastError: string | null; emails: number;
  canConnect: boolean; google: {client: string; email: string} | null};

async function call(body: unknown): Promise<{status: number; json: any}> {
  const access = await readParentAccessToken();
  if (!access) return {status: 401, json: {error: 'Sign in to COS to continue.'}};
  const r = await fetch(URL_, {method: 'POST', cache: 'no-store', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'},
    body: JSON.stringify(body), signal: AbortSignal.timeout(60000)});
  let json: any = null;
  try { json = await r.json(); } catch { /* no body */ }
  return {status: r.status, json};
}
export async function mailWatchStatus(): Promise<MailWatch | null> {
  const {status, json} = await call({action: 'status'});
  if (status !== 200 || !json?.ok) return null;
  return {connected: json.connected === true, email: json.email || null, lastOk: json.lastOk || null, lastError: json.lastError || null,
    emails: Number(json.emails) || 0, canConnect: json.canConnect === true, google: json.google?.client ? json.google : null};
}
function readOnlyCode(client: string, email: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const google = (window as any).google?.accounts?.oauth2;
    if (!google) return reject(new Error('Google sign-in did not load. Try again.'));
    const cancel = () => reject(new Error('Google was not allowed. Choose your camerasonsite.com account and allow COS to read Gmail.'));
    google.initCodeClient({client_id: client, scope: 'openid email https://www.googleapis.com/auth/gmail.readonly',
      include_granted_scopes: false, login_hint: email, ux_mode: 'popup',
      callback: (r: {code?: string}) => r.code ? resolve(r.code) : cancel(), error_callback: cancel}).requestCode();
  });
}
/** Opens the Google popup and connects the mailbox. Resolves with the mailbox name or throws with the reason in plain words. */
export async function mailWatchConnect(google: {client: string; email: string}): Promise<string> {
  await prepareGoogle();
  const code = await readOnlyCode(google.client, google.email);
  const {status, json} = await call({action: 'connect', code});
  if (status !== 200 || !json?.ok) throw new Error((json && typeof json.error === 'string' && json.error) || 'The mailbox was not connected.');
  return String(json.email || '');
}
