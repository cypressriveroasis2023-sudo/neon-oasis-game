// LAPI (Alibi / Uniview) sign-in and the two requests a restart needs. Same digest sign-in as cos-camera-settings/camera.ts.
import { crypto } from 'jsr:@std/crypto@1';
import { LOGIN } from './rules.ts';

const TIMEOUT = 15_000;
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
const md5 = async (s: string) => hex(await crypto.subtle.digest('MD5', new TextEncoder().encode(s)));
const env = (j: any) => (j && typeof j === 'object' && j.Response) ? j.Response : j;
function prm(ch: string) { const g = (k: string) => (ch.match(new RegExp(`${k}="?([^",]+)"?`, 'i')) || [])[1] || ''; return { realm: g('realm'), nonce: g('nonce'), qop: g('qop'), opaque: g('opaque') }; }
export type Session = { f: typeof fetch; base: string; ch: string; nc: number; u: string; p: string; key: string };

async function dig(s: Session, method: string, uri: string) {
  s.nc++; const p = prm(s.ch); const nc = s.nc.toString(16).padStart(8, '0');
  const cn = hex(globalThis.crypto.getRandomValues(new Uint8Array(8)).buffer);
  const ha1 = await md5(`${s.u}:${p.realm}:${s.p}`), ha2 = await md5(`${method}:${uri}`);
  const q = p.qop.split(',')[0];
  const r = q ? await md5(`${ha1}:${p.nonce}:${nc}:${cn}:${q}:${ha2}`) : await md5(`${ha1}:${p.nonce}:${ha2}`);
  let h = `Digest username="${s.u}", realm="${p.realm}", nonce="${p.nonce}", uri="${uri}", response="${r}"`;
  if (q) h += `, qop=${q}, nc=${nc}, cnonce="${cn}"`; if (p.opaque) h += `, opaque="${p.opaque}"`; return h;
}
const withKey = (s: Session, path: string) => s.key ? `${path}?randomKey=${encodeURIComponent(s.key)}` : path;

export async function login(f: typeof fetch, host: string, port: number, u: string, p: string): Promise<Session> {
  const base = `http://${host}:${port}`; const body = JSON.stringify({ UserName: u, Password: '' });
  const a = await f(base + LOGIN, { method: 'PUT', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(TIMEOUT) });
  const ch = a.headers.get('www-authenticate') || ''; await a.text().catch(() => '');
  if (a.status !== 401 || !ch) throw new Error(`no digest challenge (HTTP ${a.status})`);
  const s: Session = { f, base, ch, nc: 0, u, p, key: '' };
  const b = await f(base + LOGIN, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: await dig(s, 'PUT', LOGIN) }, body, signal: AbortSignal.timeout(TIMEOUT) });
  const j = env(await b.json().catch(() => ({})));
  const key = [j?.Data?.ServerString, j?.ServerString].find((v: any) => typeof v === 'string' && v.length >= 8) ?? '';
  if (!b.ok || j?.ResponseCode !== 0) throw new Error('login refused; not retried');
  s.key = key; return s;
}

export async function get(s: Session, path: string) {
  const uri = withKey(s, path);
  const r = await s.f(s.base + uri, { headers: { accept: 'application/json', authorization: await dig(s, 'GET', uri) }, signal: AbortSignal.timeout(TIMEOUT) });
  const t = await r.text().catch(() => ''); let j: any = null; try { j = env(JSON.parse(t)); } catch { /* not JSON */ }
  return { http: r.status, json: j };
}

/** A PUT with an empty JSON body. The restart takes no settings. */
export async function put(s: Session, path: string) {
  const uri = withKey(s, path);
  const r = await s.f(s.base + uri, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: await dig(s, 'PUT', uri) }, body: '{}', signal: AbortSignal.timeout(TIMEOUT) });
  const t = await r.text().catch(() => ''); let j: any = null; try { j = env(JSON.parse(t)); } catch { /* not JSON */ }
  return { http: r.status, code: j?.ResponseCode, text: String(j?.ResponseString ?? t.slice(0, 120)) };
}
