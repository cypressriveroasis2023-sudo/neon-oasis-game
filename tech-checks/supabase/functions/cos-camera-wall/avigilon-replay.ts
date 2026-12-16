// A Sniper/CAM V row identifies a unit. Only a separately verified per-camera
// route may enter this function. A Wall picture never supplies these fields.
import sax from 'npm:sax@1.6.1';
import { directPublicHost } from '../_shared/scheduledDirectService.ts';

type Target = { host: string; port: number; rtsp_port: number; serial: string; recording_token: string };
type Problem = 'auth' | 'unsupported' | 'identity' | 'transfer';
class ReplayError extends Error {}
function fail(reason: Problem): never { throw new ReplayError(reason); }

const SOAP = 'http://www.w3.org/2003/05/soap-envelope';
const DEVICE = 'http://www.onvif.org/ver10/device/wsdl';
const RECORD = 'http://www.onvif.org/ver10/recording/wsdl';
const REPLAY = 'http://www.onvif.org/ver10/replay/wsdl';
const TYPES = 'http://www.onvif.org/ver10/schema';
const WS = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-';
const MAX_XML = 128 * 1024;

type Element = { local: string; uri: string; children: Element[]; text: string };
function matching(node: Element, ns: string, local: string) {
  const items = node.children.filter(c => c.local === local);
  if (items.some(c => c.uri !== ns)) fail('identity');
  return items;
}
function one(node: Element, ns: string, local: string) {
  const items = matching(node, ns, local);
  if (items.length !== 1) fail('identity');
  return items[0];
}
function value(node: Element, ns: string, local: string) {
  const item = one(node, ns, local);
  if (item.children.length || !item.text.trim()) fail('identity');
  return item.text.trim();
}

// Parse only the named response at the SOAP body root. Never search raw XML
// for a plausible serial, recording token or URI in headers or other records.
function response(xml: string, namespace: string, action: string): Element {
  const root: Element = { local: '', uri: '', children: [], text: '' };
  const stack = [root];
  const parser = sax.parser(true, { xmlns: true, strictEntities: true });
  let elements = 0;
  parser.onerror = parser.ondoctype = parser.onsgmldeclaration = () => fail('transfer');
  parser.onopentag = ({ local, uri }: { local: string; uri: string }) => {
    if (++elements > 2048 || stack.length > 24) fail('transfer');
    const node = { local, uri, children: [], text: '' };
    stack.at(-1)!.children.push(node);
    stack.push(node);
  };
  parser.ontext = parser.oncdata = (s: string) => { stack.at(-1)!.text += s; };
  parser.onclosetag = () => { stack.pop(); };
  parser.write(xml).close();
  if (stack.length !== 1 || root.children.length !== 1) fail('transfer');
  const body = one(one(root, SOAP, 'Envelope'), SOAP, 'Body');
  if (body.children.length !== 1) fail('identity');
  if (matching(body, SOAP, 'Fault').length) {
    let code: Element | undefined = one(body.children[0], SOAP, 'Code');
    while (code) {
      const category = value(code, SOAP, 'Value').split(':').at(-1);
      if (category === 'NotAuthorized' || category === 'FailedAuthentication') fail('auth');
      if (category === 'NoRecording') fail('identity');
      if (category === 'ActionNotSupported' || category === 'NotImplemented' || category === 'InvalidStreamSetup') fail('unsupported');
      code = matching(code, SOAP, 'Subcode')[0];
    }
    fail('transfer');
  }
  return one(body, namespace, action + 'Response');
}

async function readBounded(r: Response) {
  const reader = r.body?.getReader();
  if (!reader) fail('transfer');
  const bytes = new Uint8Array(MAX_XML);
  let used = 0;
  try {
    if (Number(r.headers.get('content-length')) > bytes.length) fail('transfer');
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.length > bytes.length - used) fail('transfer');
      bytes.set(value, used);
      used += value.length;
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used));
  } finally {
    await reader.cancel().catch(() => {});
  }
}

// Same UsernameToken PasswordDigest as incident-review. A fresh nonce for each
// signed request, no cleartext password, no fallback to unauthenticated reads.
async function security(user: string, password: string) {
  const nonce = crypto.getRandomValues(new Uint8Array(16));
  const created = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const secret = new TextEncoder().encode(created + password);
  const message = new Uint8Array(nonce.length + secret.length);
  message.set(nonce);
  message.set(secret, nonce.length);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', message));
  const b64 = (a: Uint8Array) => btoa(String.fromCharCode(...a));
  const name = user.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<wsse:Security s:mustUnderstand="1" xmlns:wsse="${WS}wssecurity-secext-1.0.xsd" xmlns:wsu="${WS}wssecurity-utility-1.0.xsd">
    <wsse:UsernameToken><wsse:Username>${name}</wsse:Username>
    <wsse:Password Type="${WS}username-token-profile-1.0#PasswordDigest">${b64(digest)}</wsse:Password>
    <wsse:Nonce EncodingType="${WS}soap-message-security-1.0#Base64Binary">${b64(nonce)}</wsse:Nonce>
    <wsu:Created>${created}</wsu:Created></wsse:UsernameToken></wsse:Security>`;
}

// Reject redirects, alternative authorities, userinfo, URL normalization,
// control characters and LIVE stream paths. Even a successful GetReplayUri is
// only a route. The RTSP reader must separately prove historical video.
function localPath(raw: string, host: string, port: number, scheme: 'http' | 'rtsp') {
  const match = /^(http|rtsp):\/\/([\d.]+)(?::([1-9]\d{0,4}))?(\/[A-Za-z0-9_~./-]+)$/.exec(raw);
  if (!match || raw.length > 1024 || match[1] !== scheme || match[2] !== host ||
      Number(match[3] || (scheme === 'http' ? 80 : 554)) !== port) fail('identity');
  const path = match[4];
  if (path.includes('//') || /\/\.{1,2}(?:\/|$)/.test(path)) fail('identity');
  if (scheme === 'http') {
    if (!/^\/onvif\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?$/.test(path)) fail('unsupported');
  } else if (!/(?:^|[\/_-])(?:replay|playback|record(?:ing)?\d*)(?:[\/_-]|$)/i.test(path) ||
      /live|still|snapshot/i.test(path)) fail('unsupported');
  return path;
}

export async function avigilonReplay(t: Target, user: string, password: string): Promise<string> {
  try {
    if (!t.host || directPublicHost(t.host) !== t.host ||
        ![t.port, t.rtsp_port].every(n => Number.isInteger(n) && n > 0 && n <= 65535) ||
        typeof t.serial !== 'string' || !t.serial || t.serial.length > 128 || t.serial !== t.serial.trim() ||
        /[\x00-\x1f\x7f]|^(?:0+|unknown|n\/a|null)$/i.test(t.serial) ||
        typeof t.recording_token !== 'string' || !/^[\w.:-]{1,64}$/.test(t.recording_token)) fail('identity');
    if (!user || !password || /[\x00-\x1f\x7f]/.test(user)) fail('auth');

    const signal = AbortSignal.timeout(12_000);
    async function get(path: string, ns: string, action: 'GetDeviceInformation' | 'GetServices' | 'GetRecordings' | 'GetReplayUri', inner = '') {
      const body = `<s:Envelope xmlns:s="${SOAP}" xmlns:q="${ns}" xmlns:tt="${TYPES}">
        <s:Header>${await security(user, password)}</s:Header>
        <s:Body><q:${action}>${inner}</q:${action}></s:Body></s:Envelope>`;
      const r = await fetch(`http://${t.host}:${t.port}${path}`, {
        method: 'POST', redirect: 'manual', signal, body,
        headers: { 'Content-Type': `application/soap+xml; charset=utf-8; action="${ns}/${action}"` },
      });
      if (r.status !== 200 && r.status !== 400 && r.status !== 500) {
        await r.body?.cancel().catch(() => {});
        if (r.status === 401 || r.status === 403) fail('auth');
        if ([404, 405, 501].includes(r.status)) fail('unsupported');
        fail('transfer');
      }
      const result = response(await readBounded(r), ns, action);
      if (r.status !== 200) fail('transfer');
      return result;
    }

    const info = await get('/onvif/device_service', DEVICE, 'GetDeviceInformation');
    if (value(info, DEVICE, 'SerialNumber') !== t.serial) fail('identity');
    const services = await get('/onvif/device_service', DEVICE, 'GetServices', '<q:IncludeCapability>false</q:IncludeCapability>');
    const endpoint = (ns: string) => {
      const rows = matching(services, DEVICE, 'Service').filter(s => value(s, DEVICE, 'Namespace') === ns);
      if (!rows.length) fail('unsupported');
      if (rows.length !== 1) fail('identity');
      return localPath(value(rows[0], DEVICE, 'XAddr'), t.host, t.port, 'http');
    };
    const recording = endpoint(RECORD), replay = endpoint(REPLAY);
    const list = await get(recording, RECORD, 'GetRecordings');
    const channels = matching(list, RECORD, 'RecordingItem').filter(item => value(item, TYPES, 'RecordingToken') === t.recording_token);
    if (channels.length !== 1) fail('identity');
    const result = await get(replay, REPLAY, 'GetReplayUri',
      `<q:StreamSetup><tt:Stream>RTP-Unicast</tt:Stream><tt:Transport><tt:Protocol>RTSP</tt:Protocol></tt:Transport></q:StreamSetup>
       <q:RecordingToken>${t.recording_token}</q:RecordingToken>`);
    return localPath(value(result, REPLAY, 'Uri'), t.host, t.rtsp_port, 'rtsp');
  } catch (error) {
    // Keep parser errors, addresses and camera-provided responses out of COS.
    if (error instanceof ReplayError) throw error;
    fail('transfer');
  }
}
