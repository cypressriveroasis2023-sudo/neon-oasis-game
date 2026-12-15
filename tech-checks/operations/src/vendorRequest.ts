// Vendor emails from the unit card (cos-vendor-request, Tech Check). The Owner sends all of them;
// approved IT sends the Eyeforce account add and unit swap forms.
// The server holds the templates and sends; the card only fills the blanks and shows the result.
import {authorizeVendor, prepareGoogle} from './vendorGoogle';
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-vendor-request';
export type VendorField = {key: string; label: string; required: boolean; hint?: string; long?: boolean; options?: string[];
  labels?: Record<string, string>; section?: string; secret?: boolean; row?: number; group?: string; col?: string};
export type VendorTemplate = {title: string; button: string; to: string; fields: VendorField[]; sheet: 'sim' | 'monitoring' | null; who?: 'owner' | 'fleet'; form?: boolean; defaults: Record<string, string>};
export type VendorMail = {from: string; fromEmail: string; to: string; cc: string; subject: string; body: string};
export type VendorRecent = {kind: string; state: string; by: string; at: string; to: string; subject: string; sheet: string | null; error: string | null};

async function call(body: unknown, fetcher: typeof fetch = fetch): Promise<{status: number; json: any}> {
  const access = await readParentAccessToken();
  if (!access) return {status: 401, json: {error: 'Sign in to COS to continue.'}};
  const response = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
  let json: any = null;
  try { json = await response.json(); } catch { /* no body */ }
  return {status: response.status, json};
}
const said = (json: any, fallback: string) => (json && typeof json.error === 'string' && json.error) || fallback;

export async function vendorTemplates(): Promise<Record<string, VendorTemplate>> {
  const {status, json} = await call({action: 'templates'});
  if (status !== 200 || !json?.templates) throw Object.assign(new Error(said(json, 'Vendor emails are not available right now.')), {denied: status === 401 || status === 403});
  return json.templates;
}
type VendorReview = {fingerprint: string; product?: string; email: string; client?: string};
export async function vendorPreview(kind: string, values: Record<string, string>, product?: string): Promise<{mail?: VendorMail; review?: VendorReview; form?: string | null; missing?: string[]}> {
  const {status, json} = await call({action: 'preview', kind, values, product});
  if (status !== 200) throw new Error(said(json, 'The email could not be prepared.'));
  if (!json?.ok) return {missing: Array.isArray(json?.missing) ? json.missing : ['Something is missing.']};
  if (!json.mail?.fromEmail || !json.fingerprint) throw new Error('COS could not verify the sender. Reload the card.');
  if (json.google_client) await prepareGoogle();
  const review = {fingerprint: json.fingerprint, email: json.mail.fromEmail, product, client: json.google_client};
  return {mail: json.mail, review, form: typeof json.form === 'string' ? json.form : null};
}
export type VendorCamera = {name: string; type: string; ip: string; port: string; serial: string};
export async function vendorCameras(unit: string): Promise<VendorCamera[]> {
  const {status, json} = await call({action: 'cameras', unit});
  return status === 200 && Array.isArray(json?.cameras) ? json.cameras.slice(0, 16) : [];
}
/** Downloads the filled Eyeforce form exactly as it will be attached. */
export async function vendorForm(kind: string, values: Record<string, string>): Promise<void> {
  const {status, json} = await call({action: 'form', kind, values});
  if (status !== 200 || !json?.b64) throw new Error(said(json, 'The form could not be prepared.'));
  const bytes = Uint8Array.from(atob(json.b64), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  const a = document.createElement('a'); a.href = url; a.download = String(json.name || 'Eyeforce form.xlsx');
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export async function vendorSend(kind: string, values: Record<string, string>, requestId: string, review: VendorReview, stillOpen: () => boolean): Promise<{state: string; sheet: string; error: string; warning?: string}> {
  const google_code = review.client ? await authorizeVendor(review.client, review.email) : undefined;
  if (!stillOpen()) throw new Error('The preview closed. Nothing was sent.');
  const {status, json} = await call({action: 'send', kind, values, request_id: requestId, fingerprint: review.fingerprint, product: review.product, google_code});
  if (status !== 200) throw new Error(said(json, 'The email could not be sent.'));
  if (Array.isArray(json?.missing)) throw new Error('Fill in: ' + json.missing.join(', '));
  return {warning: field(json?.warning), state: String(json?.state || 'failed'), sheet: String(json?.sheet || ''), error: String(json?.error || '')};
}
export async function vendorRecent(unit: string): Promise<VendorRecent[]> {
  const {status, json} = await call({action: 'recent', unit});
  return status === 200 && Array.isArray(json?.recent) ? json.recent.slice(0, 10) : [];
}
export type VendorCheck = {email?: string; google_required?: boolean; google_client?: string; verified?: boolean; account_ok: boolean; can_send?: boolean; can_edit_sheets?: boolean; sheet_opens?: boolean; error?: string};
export async function vendorCheck(google_code?: string): Promise<VendorCheck> {
  const {status, json} = await call({action: 'check', google_code});
  return status === 200 && json ? json : {account_ok: false, error: said(json, 'The Google connection could not be checked.')};
}

// Optional no-send verification uses the same origin, scope and mailbox checks as Send.
export async function verifyVendorGmail(check: VendorCheck): Promise<VendorCheck> {
  if (!check.google_client || !check.email) throw new Error('A company mailbox is required.');
  const result = await vendorCheck(await authorizeVendor(check.google_client, check.email));
  if (result.email !== check.email || !result.verified) throw new Error(result.error || 'Check the signed-in account and try again.');
  return result;
}

// The unit's saved Eyeforce account number (EYE...). Set once; Remove account and Swap unit fill it in.
export type VendorAccount = {product?: string; address?: string; customer?: string; site?: string; shared?: number; review?: string; job?: string; sim?: string; issue?: string; eye: string | null; by?: string | null; at?: string | null; how?: string | null};
const field = (v: unknown) => typeof v === 'string' ? v.trim().slice(0, 250) : undefined;
const account = (v: any): VendorAccount => ({
  product: field(v?.product), customer: field(v?.customer), address: field(v?.address), site: field(v?.site),
  review: field(v?.review), job: field(v?.job), sim: field(v?.sim), shared: Number(v?.shared) || 0, issue: field(v?.issue),
  eye: v && typeof v.eye === 'string' && /^EYE\d{3,8}$/.test(v.eye) ? v.eye : null,
  by: v && typeof v.by === 'string' ? v.by.slice(0, 80) : null, at: v && typeof v.at === 'string' ? v.at : null, how: v && typeof v.how === 'string' ? v.how : null});
export async function vendorAccount(unit: string, product?: string): Promise<VendorAccount> {
  const {status, json} = await call({action: 'account', unit, product});
  if (status !== 200 || !json?.account) throw new Error('Could not load site details.');
  return account(json.account);
}
export async function vendorAccountSet(unit: string, eye: string, product?: string): Promise<VendorAccount> {
  const {status, json} = await call({action: 'account_set', unit, eye, product});
  if (status !== 200 || json?.ok !== true) throw new Error(said(json, 'The account number could not be saved.'));
  return account(json.account);
}
// Waiting on vendor (Manager tab, owner): every email still open, and the last ones marked done.
export type VendorOpenRow = {id: string; kind: string; unit: string; state: string; by: string; at: string | null; to: string; subject: string; error: string; note: string};
export type VendorOpen = {open: VendorOpenRow[]; done: VendorOpenRow[]};
const openRows = (v: unknown, max: number): VendorOpenRow[] => (Array.isArray(v) ? v : []).slice(0, max).filter(r => r && typeof r === 'object' && typeof r.id === 'string')
  .map((r: any) => ({id: r.id, kind: String(r.kind || ''), unit: String(r.unit || '').slice(0, 120), state: String(r.state || ''), by: String(r.by || '').slice(0, 80),
    at: typeof r.at === 'string' ? r.at : null, to: String(r.to || '').slice(0, 120), subject: String(r.subject || '').slice(0, 200), error: String(r.error || '').slice(0, 300), note: String(r.note || '').slice(0, 300)}));
export async function vendorOpen(): Promise<VendorOpen> {
  const {status, json} = await call({action: 'open'});
  if (status !== 200) throw new Error(said(json, 'The vendor list could not be read just now.'));
  return {open: openRows(json?.open, 200), done: openRows(json?.done, 10)};
}
export async function vendorClose(id: string, note: string, eye: string): Promise<VendorOpen> {
  const {status, json} = await call({action: 'close', id, note, eye});
  if (status !== 200 || json?.ok !== true) throw new Error(said(json, 'That could not be saved.'));
  return {open: openRows(json?.open, 200), done: openRows(json?.done, 10)};
}
