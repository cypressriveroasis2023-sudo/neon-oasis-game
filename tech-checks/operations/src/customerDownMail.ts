// "Email the customer" on a down unit's card (James, 19 Dec 2026). Tech Check cos-customer-down-mail holds the
// template, the recipients (mHelp contact card) and the reply check; the card only shows the preview and sends it.
import {readParentAccessToken} from './cosPowerAlarms';
import {prepareGoogle} from './vendorGoogle';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-customer-down-mail';
export type CustomerMail = {from: string; to: string[]; cc: string[]; subject: string; body: string};
export type CustomerPreview = {unit: string; customer: string; site: string; mail: CustomerMail; warnings: string[]; blocked: string | null;
  fingerprint: string; google?: {client: string; email: string} | null};
export type CustomerRecent = {state: string; sent_at: string | null; at: string; to: string[]; by: string};

async function call(body: unknown, fetcher: typeof fetch = fetch): Promise<{status: number; json: any}> {
  const access = await readParentAccessToken();
  if (!access) return {status: 401, json: {error: 'Sign in to COS to continue.'}};
  const r = await fetcher(URL_, {method: 'POST', cache: 'no-store', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'},
    body: JSON.stringify(body), signal: AbortSignal.timeout(60000)});
  let json: any = null;
  try { json = await r.json(); } catch { /* no body */ }
  return {status: r.status, json};
}
const said = (json: any, fallback: string) => (json && typeof json.error === 'string' && json.error) || fallback;

export async function customerPreview(product: string): Promise<CustomerPreview> {
  const {status, json} = await call({action: 'preview', product});
  if (status !== 200 || !json?.ok || !json.mail) throw new Error(said(json, 'The email could not be prepared.'));
  return json;
}
/** Google popup for one send: lets COS read the Owner's replies (and send) this once. Nothing is kept in the browser. */
function readCode(client: string, email: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const google = (window as any).google?.accounts?.oauth2;
    if (!google) return reject(new Error('Google sign-in did not load. Try again.'));
    const cancel = () => reject(new Error('Google was not allowed. Choose ' + email + ' and allow reading replies. Nothing was sent.'));
    google.initCodeClient({client_id: client, scope: 'openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly',
      include_granted_scopes: false, login_hint: email, ux_mode: 'popup',
      callback: (r: {code?: string}) => r.code ? resolve(r.code) : cancel(), error_callback: cancel}).requestCode();
  });
}
export async function customerGoogleReady(): Promise<void> { await prepareGoogle(); }
export async function customerSend(product: string, fingerprint: string, requestId: string, google?: {client: string; email: string} | null): Promise<{to: string[]; cc: string[]}> {
  const code = google ? await readCode(google.client, google.email) : undefined;
  const {status, json} = await call({action: 'send', product, fingerprint, request_id: requestId, code});
  if (status !== 200 || !json?.ok) throw new Error(said(json, 'The email was not sent.'));
  return {to: json.to || [], cc: json.cc || []};
}
export async function customerRecent(product: string): Promise<CustomerRecent[]> {
  const {status, json} = await call({action: 'recent', product});
  return status === 200 && Array.isArray(json?.recent) ? json.recent : [];
}
