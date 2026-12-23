// The alarm report's reads and its one send (More > Alarm report). Tech Check cos-alarm-report reads Watchful and sends
// Mike's copy; the Becklar file is read on this device, from the Owner's own Gmail (one read-only Google popup, the
// token is used for three requests and dropped) or from a file he picks. COS keeps neither the file nor the report.
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import {readParentAccessToken} from './cosPowerAlarms';
import {prepareGoogle} from './vendorGoogle';
import type {Contact, Schedule, TextItem, WatchfulAlert} from './alarmReport';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-alarm-report';
export type Answer<T> = {ok: true; data: T} | {ok: false; error: string; status: number; data?: any};
export type AlarmSend = {window_begin: string; window_end: string; state: 'sending' | 'sent' | 'failed' | 'unknown'; to: string; by: string; at: string};
export type AlarmRead = {
  window: {begin: number; end: number};
  watchful: {alerts: WatchfulAlert[]; complete: boolean; note?: string} | null; watchfulError?: string;
  schedules: Schedule[] | null; schedulesReadAt: string | null;
  mail: {to: string; bcc: string; from: string; closing: string; canSend: boolean};
  google: {client: string; email: string} | null; sends: AlarmSend[];
};

async function call<T>(body: Record<string, unknown>, fetcher: typeof fetch = fetch): Promise<Answer<T>> {
  try {
    const access = await readParentAccessToken();
    if (!access) return {ok: false, error: 'Sign in to COS to continue.', status: 401};
    const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(110000)});
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.ok === false) return {ok: false, error: typeof j?.error === 'string' ? j.error.slice(0, 300) : r.status === 404 ? 'The alarm report is not switched on yet.' : `The alarm report did not answer (${r.status}).`, status: r.status, data: j};
    return {ok: true, data: j as T};
  } catch { return {ok: false, error: 'No connection. Try again.', status: 0}; }
}
/** Window in milliseconds here; the function takes seconds. */
export const readAlarm = (w: {begin: number; end: number}, f?: typeof fetch) => call<AlarmRead>({action: 'read', begin: Math.floor(w.begin / 1000), end: Math.floor(w.end / 1000)}, f);
export const readAlarmContacts = (sites: string[], f?: typeof fetch) => call<{contacts: Record<string, Contact[]>}>({action: 'contacts', sites}, f);
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
export const sendMike = (m: {window: {begin: number; end: number}; requestId: string; subject: string; body: string; name: string; pdf: Uint8Array; again?: boolean}, f?: typeof fetch) =>
  call<{state: string; to: string; bcc: string; sent_at: string}>({action: 'send', begin: Math.floor(m.window.begin / 1000), end: Math.floor(m.window.end / 1000), request_id: m.requestId,
    subject: m.subject, body: m.body, pdf_name: m.name, pdf_b64: b64(m.pdf), again: m.again === true}, f);

/* ---------- the Becklar file ---------- */
export const BECKLAR_MAX_BYTES = 15 * 1024 * 1024;
type TestWindow = Window & {__COS_TEST_BECKLAR_PAGES__?: (bytes: Uint8Array) => TextItem[][] | Promise<TextItem[][]>};
/** The file's text with positions, read by pdf.js in this browser. Nothing is uploaded. */
export async function becklarPages(bytes: Uint8Array): Promise<TextItem[][]> {
  if (bytes.length < 200 || bytes.length > BECKLAR_MAX_BYTES || new TextDecoder('ascii').decode(bytes.slice(0, 5)) !== '%PDF-') throw new Error('That file is not a PDF. Choose the Detailed Activity PDF from Becklar\u2019s morning email.');
  const hook = (window as TestWindow).__COS_TEST_BECKLAR_PAGES__;
  if (hook) return await hook(bytes);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const loading = pdfjs.getDocument({data: bytes.slice(), useWorkerFetch: false, useWasm: false, useSystemFonts: false, disableFontFace: true, enableXfa: false, disableAutoFetch: true, disableStream: true});
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; void loading.destroy().catch(() => undefined); }, 45000);
  try {
    const doc = await loading.promise;
    if (doc.numPages > 400) throw new Error('That PDF is too long to be one day of activity.');
    const pages: TextItem[][] = [];
    for (let n = 1; n <= doc.numPages; n += 1) {
      const content = await (await doc.getPage(n)).getTextContent();
      pages.push(content.items.flatMap(i => 'str' in i && i.str.trim() ? [{x: i.transform[4], y: i.transform[5], s: i.str, w: i.width}] : []));
    }
    return pages;
  } catch (e) {
    if (timedOut) throw new Error('Reading the PDF took too long. Try again.');
    throw e instanceof Error && /too long/.test(e.message) ? e : new Error('The PDF could not be read. Choose the Detailed Activity PDF from Becklar\u2019s morning email.');
  } finally { clearTimeout(timeout); await loading.destroy().catch(() => undefined); }
}

type TokenClient = {initTokenClient?: (o: {client_id: string; scope: string; hint?: string; prompt?: string; callback: (r: {access_token?: string}) => void; error_callback?: () => void}) => {requestAccessToken(): void}};
const identity = () => (window as Window & {google?: {accounts?: {oauth2?: TokenClient}}}).google?.accounts?.oauth2;
export const BECKLAR_QUERY = 'from:reports@agmonitoring.com subject:"Daily Activity" has:attachment newer_than:4d';
/** The newest Becklar "Detailed Activity" PDF in the Owner's Gmail. One Google popup, read-only; the token is not kept. */
export async function becklarFromGmail(google: {client: string; email: string}, fetcher: typeof fetch = fetch): Promise<{bytes: Uint8Array; receivedAt: number}> {
  await prepareGoogle();
  const token = await new Promise<string>((resolve, reject) => {
    const g = identity();
    const no = () => reject(new Error('Google was not allowed. Choose ' + google.email + ' and allow reading mail, or pick the file instead.'));
    if (!g?.initTokenClient) return reject(new Error('Google sign-in did not load. Pick the file instead.'));
    g.initTokenClient({client_id: google.client, scope: 'https://www.googleapis.com/auth/gmail.readonly', hint: google.email, prompt: '', callback: r => r.access_token ? resolve(r.access_token) : no(), error_callback: no}).requestAccessToken();
  });
  const api = async (path: string) => {
    const r = await fetcher('https://gmail.googleapis.com/gmail/v1/users/me/' + path, {headers: {Authorization: 'Bearer ' + token}, cache: 'no-store', signal: AbortSignal.timeout(30000)});
    if (!r.ok) throw new Error(r.status === 403 ? 'Gmail did not allow COS to read mail. Pick the file instead.' : 'Gmail did not answer (' + r.status + '). Pick the file instead.');
    return await r.json();
  };
  const list = await api('messages?maxResults=5&q=' + encodeURIComponent(BECKLAR_QUERY));
  const id = Array.isArray(list?.messages) && typeof list.messages[0]?.id === 'string' ? list.messages[0].id : '';
  if (!/^[0-9a-f]{8,32}$/i.test(id)) throw new Error('No Becklar Daily Activity email from the last four days is in ' + google.email + '.');
  const msg = await api('messages/' + id + '?format=full');
  const from = String((msg?.payload?.headers ?? []).find((h: {name?: string}) => String(h?.name).toLowerCase() === 'from')?.value ?? '');
  if (!/@agmonitoring\.com\b/i.test(from)) throw new Error('The newest match in Gmail is not from Becklar. Pick the file instead.');
  type Part = {filename?: string; mimeType?: string; body?: {attachmentId?: string}; parts?: Part[]};
  const walk = (p: Part | undefined): Part | null => !p ? null : /\.pdf$/i.test(p.filename ?? '') && p.body?.attachmentId ? p : (p.parts ?? []).map(walk).find(Boolean) ?? null;
  const part = walk(msg?.payload);
  if (!part?.body?.attachmentId) throw new Error('Becklar\u2019s email has no PDF attached. Pick the file instead.');
  const att = await api('messages/' + id + '/attachments/' + encodeURIComponent(part.body.attachmentId));
  if (typeof att?.data !== 'string' || !att.data) throw new Error('The PDF could not be downloaded from Gmail. Pick the file instead.');
  const bin = atob(att.data.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return {bytes, receivedAt: Number(msg?.internalDate) || 0};
}
