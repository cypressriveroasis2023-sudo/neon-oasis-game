// The network half of Reset for Snipers and CAM Vs; the rules are in avigilonRules.ts (pure, tested).
import { crypto } from 'jsr:@std/crypto@1';
import { AV_PATH, AV_PORTS, BODIES, envelope, readInfo, rebootAccepted, type AvBody } from './avigilonRules.ts';
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const PRIVATE = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/;
// ---------- network ----------
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
const md5 = async (s: string) => hex(await crypto.subtle.digest('MD5', new TextEncoder().encode(s)));
const prm = (ch: string) => { const g = (k: string) => (ch.match(new RegExp(`${k}="?([^",]+)"?`, 'i')) || [])[1] || ''; return { realm: g('realm'), nonce: g('nonce'), qop: g('qop'), opaque: g('opaque') }; };
async function digest(ch: string, user: string, pw: string) {
  if (/^basic/i.test(ch)) return 'Basic ' + btoa(`${user}:${pw}`);
  const p = prm(ch), nc = '00000001', cn = hex(crypto.getRandomValues(new Uint8Array(8)).buffer), q = p.qop.split(',')[0];
  const ha1 = await md5(`${user}:${p.realm}:${pw}`), ha2 = await md5(`POST:${AV_PATH}`);
  const r = q ? await md5(`${ha1}:${p.nonce}:${nc}:${cn}:${q}:${ha2}`) : await md5(`${ha1}:${p.nonce}:${ha2}`);
  return `Digest username="${user}", realm="${p.realm}", nonce="${p.nonce}", uri="${AV_PATH}", response="${r}"` + (q ? `, qop=${q}, nc=${nc}, cnonce="${cn}"` : '') + (p.opaque ? `, opaque="${p.opaque}"` : '');
}

/** The fence: POST to this unit's address, one of AV_PORTS, AV_PATH, and only the request bodies above. */
async function post(host: string, port: number, what: AvBody, auth?: string, ms = 10000) {
  if (!AV_PORTS.includes(port) || !IPV4.test(host) || PRIVATE.test(host) || !(what in BODIES)) throw new Error('blocked');
  const r = await fetch(`http://${host}:${port}${AV_PATH}`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(ms),
    headers: { 'Content-Type': 'application/soap+xml; charset=utf-8', ...(auth ? { Authorization: auth } : {}) }, body: envelope(what) });
  return { status: r.status, ch: r.headers.get('www-authenticate') ?? '', text: (await r.text()).slice(0, 20000) };
}
export type AvLogin = { user: string; pws: string[] };
/** One signed request: the camera's challenge, then each saved password once, only after the one before was refused. */
async function signed(host: string, port: number, what: AvBody, login: AvLogin, prefer?: number) {
  const order = prefer != null && prefer < login.pws.length ? [prefer, ...login.pws.map((_, i) => i).filter(i => i !== prefer)] : login.pws.map((_, i) => i);
  let last: { status: number; text: string } | null = null;
  for (const k of order) {
    const a = await post(host, port, what === 'reboot' ? 'info' : what); // the challenge comes from a harmless request
    if (a.status === 200 && what !== 'reboot') return { ...a, k };
    if (a.status !== 401 || !a.ch) return { ...a, k };
    const b = await post(host, port, what, await digest(a.ch, login.user, login.pws[k]));
    if (b.status !== 401) return { ...b, k };
    last = b;
  }
  return { status: last?.status ?? 401, ch: '', text: last?.text ?? '', k: -1 };
}

export type AvCamera = { port: number; model: string; serial: string; firmware: string; login: boolean };
/** Which ports answer as a camera. A port that does not answer, or is not ONVIF, is left out. Read only. */
export async function listCameras(host: string, login: AvLogin): Promise<AvCamera[]> {
  const seen = await Promise.all(AV_PORTS.map(async port => {
    try {
      const t = await post(host, port, 'time', undefined, 7000);
      if (!(t.status === 200 && /GetSystemDateAndTimeResponse/.test(t.text)) && t.status !== 401) return null;
      const i = await signed(host, port, 'info', login);
      if (i.status !== 200) return { port, model: '', serial: '', firmware: '', login: false };
      const d = readInfo(i.text);
      return /avigilon/i.test(d.maker) ? { port, model: d.model, serial: d.serial, firmware: d.firmware, login: true } : null;
    } catch { return null; }
  }));
  return seen.filter((x): x is AvCamera => !!x);
}

/** Sign in, read the serial, and only if it is the one asked for, send ONE restart. */
export async function restartOne(host: string, port: number, serial: string, login: AvLogin):
  Promise<{ state: 'sent' | 'unconfirmed' | 'refused' | 'identity' | 'unreachable'; seen?: string; model?: string }> {
  let info;
  try { info = await signed(host, port, 'info', login); } catch { return { state: 'unreachable' }; }
  if (info.status === 401) return { state: 'refused' };
  if (info.status !== 200) return { state: 'unreachable' };
  const d = readInfo(info.text);
  if (!/avigilon/i.test(d.maker) || !d.serial || d.serial !== serial) return { state: 'identity', seen: d.serial, model: d.model };
  try {
    const r = await signed(host, port, 'reboot', login, info.k);
    if (rebootAccepted(r.status, r.text)) return { state: 'sent', seen: d.serial, model: d.model };
    if (r.status === 401) return { state: 'refused', seen: d.serial, model: d.model };
    return { state: 'unconfirmed', seen: d.serial, model: d.model };
  } catch { return { state: 'unconfirmed', seen: d.serial, model: d.model }; }
}
