/* Read a recorder's own (factory) web certificate and test whether COS can trust exactly that one
   (James, 31 Dec 2026 4:09 PM CT: build it so COS trusts the recorder's certificate; customers keep theirs).
   readPeerCert: a TLS 1.2 hello over plain TCP; in TLS 1.2 the server's certificate comes back unencrypted, so COS can
   see it before trusting anything. Nothing is sent after it; the connection is closed. A certificate is public.
   tryPinned: a real TLS connection that trusts ONLY that certificate and checks it against its own name. */

const enc = new TextEncoder();
const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u24 = (n: number) => [(n >> 16) & 255, (n >> 8) & 255, n & 255];

export function clientHello(): Uint8Array {
  const random = crypto.getRandomValues(new Uint8Array(32));
  const suites = [0xc02f, 0xc030, 0xc02b, 0xc02c, 0xc013, 0xc014, 0x009c, 0x009d, 0x002f, 0x0035];
  const ext = (type: number, data: number[]) => [...u16(type), ...u16(data.length), ...data];
  const groups = [0x001d, 0x0017, 0x0018];
  const sigs = [0x0401, 0x0501, 0x0601, 0x0403, 0x0503, 0x0804, 0x0805, 0x0806, 0x0201];
  const exts = [
    ...ext(0x000a, [...u16(groups.length * 2), ...groups.flatMap(u16)]),
    ...ext(0x000b, [1, 0]),
    ...ext(0x000d, [...u16(sigs.length * 2), ...sigs.flatMap(u16)]),
    ...ext(0xff01, [0]),
  ];
  const body = [0x03, 0x03, ...random, 0, ...u16(suites.length * 2), ...suites.flatMap(u16), 1, 0, ...u16(exts.length), ...exts];
  const hs = [1, ...u24(body.length), ...body];
  return new Uint8Array([0x16, 0x03, 0x01, ...u16(hs.length), ...hs]);
}

/** From the bytes a server sent after the hello: the first certificate (DER), or null. */
export function certFromHandshake(buf: Uint8Array): Uint8Array | null {
  const hs: number[] = [];
  for (let i = 0; i + 5 <= buf.length;) {
    const type = buf[i], len = (buf[i + 3] << 8) | buf[i + 4];
    if (i + 5 + len > buf.length) break;
    if (type === 0x16) for (let j = 0; j < len; j++) hs.push(buf[i + 5 + j]);
    if (type === 0x15) return null;
    i += 5 + len;
  }
  for (let i = 0; i + 4 <= hs.length;) {
    const t = hs[i], len = (hs[i + 1] << 16) | (hs[i + 2] << 8) | hs[i + 3];
    if (t === 11 && i + 4 + len <= hs.length) {
      const p = i + 4 + 3; // list length
      const certLen = (hs[p] << 16) | (hs[p + 1] << 8) | hs[p + 2];
      return new Uint8Array(hs.slice(p + 3, p + 3 + certLen));
    }
    i += 4 + len;
  }
  return null;
}

// --- a small DER reader: enough for the names and dates of one certificate ---
type Node = { tag: number; start: number; len: number; head: number };
function node(d: Uint8Array, at: number): Node {
  const tag = d[at]; let len = d[at + 1], head = 2;
  if (len & 0x80) { const n = len & 0x7f; len = 0; for (let k = 0; k < n; k++) len = len * 256 + d[at + 2 + k]; head = 2 + n; }
  return { tag, start: at, len, head };
}
function kids(d: Uint8Array, n: Node): Node[] {
  const out: Node[] = []; let p = n.start + n.head; const end = p + n.len;
  while (p < end) { const c = node(d, p); out.push(c); p = c.start + c.head + c.len; }
  return out;
}
const val = (d: Uint8Array, n: Node) => d.subarray(n.start + n.head, n.start + n.head + n.len);
const same = (a: Uint8Array, b: number[]) => a.length === b.length && b.every((x, i) => a[i] === x);
const text = (b: Uint8Array) => new TextDecoder().decode(b);

function nameCN(d: Uint8Array, name: Node): string {
  for (const rdn of kids(d, name)) for (const atv of kids(d, rdn)) {
    const [oid, v] = kids(d, atv);
    if (oid && v && same(val(d, oid), [0x55, 0x04, 0x03])) return text(val(d, v));
  }
  return '';
}
function time(d: Uint8Array, n: Node): string {
  const s = text(val(d, n));
  const full = n.tag === 0x17 ? (Number(s.slice(0, 2)) >= 50 ? '19' : '20') + s : s;
  return `${full.slice(0, 4)}-${full.slice(4, 6)}-${full.slice(6, 8)}T${full.slice(8, 10)}:${full.slice(10, 12)}:${full.slice(12, 14)}Z`;
}

export type CertInfo = { subject: string; issuer: string; selfSigned: boolean; dns: string[]; ips: string[]; notBefore: string; notAfter: string };
export function certInfo(der: Uint8Array): CertInfo {
  const cert = node(der, 0), [tbs] = kids(der, cert);
  let c = kids(der, tbs); if (c[0].tag === 0xa0) c = c.slice(1);
  const [, , issuer, validity, subject] = c;
  const [nb, na] = kids(der, validity);
  const dns: string[] = [], ips: string[] = [];
  const extsWrap = c.find(n => n.tag === 0xa3);
  if (extsWrap) for (const ext of kids(der, kids(der, extsWrap)[0])) {
    const parts = kids(der, ext);
    if (!same(val(der, parts[0]), [0x55, 0x1d, 0x11])) continue;
    const oct = parts[parts.length - 1], inner = val(der, oct), seq = node(inner, 0);
    for (const g of kids(inner, seq)) {
      const v = val(inner, g);
      if (g.tag === 0x82) dns.push(text(v));
      if (g.tag === 0x87 && v.length === 4) ips.push([...v].join('.'));
    }
  }
  const s = nameCN(der, subject), i = nameCN(der, issuer);
  return { subject: s, issuer: i, selfSigned: same(val(der, subject), [...val(der, issuer)]), dns, ips, notBefore: time(der, nb), notAfter: time(der, na) };
}

export function toPem(der: Uint8Array): string {
  let b = ''; for (const x of der) b += String.fromCharCode(x);
  const b64 = btoa(b).replace(/(.{64})/g, '$1\n');
  return '-----BEGIN CERTIFICATE-----\n' + b64.replace(/\n$/, '') + '\n-----END CERTIFICATE-----\n';
}
export async function sha256(der: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', der))].map(x => x.toString(16).padStart(2, '0')).join('');
}

/** Opens TCP, sends a TLS 1.2 hello, reads until the certificate arrives, closes. */
export async function readPeerCert(host: string, port = 443, ms = 15000): Promise<Uint8Array | null> {
  const conn = await Deno.connect({ hostname: host, port });
  const timer = setTimeout(() => { try { conn.close(); } catch { /* */ } }, ms);
  try {
    await conn.write(clientHello());
    let buf = new Uint8Array(0);
    while (buf.length < 64000) {
      const chunk = new Uint8Array(16384), n = await conn.read(chunk);
      if (n === null) break;
      const nb = new Uint8Array(buf.length + n); nb.set(buf); nb.set(chunk.subarray(0, n), buf.length); buf = nb;
      const der = certFromHandshake(buf);
      if (der) return der;
    }
    return null;
  } finally { clearTimeout(timer); try { conn.close(); } catch { /* */ } }
}

/** A real TLS connection to host that trusts only `pem`, checked against `name`; one GET of path. */
export async function tryPinned(host: string, name: string, pem: string, path = '/api/system/ping', port = 443): Promise<{ ok: boolean; status?: number; error?: string }> {
  let tcp: Deno.Conn | null = null;
  try {
    tcp = await Deno.connect({ hostname: host, port });
    const tls = await Deno.startTls(tcp, { hostname: name, caCerts: [pem] });
    await tls.handshake();
    await tls.write(enc.encode(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`));
    const b = new Uint8Array(512), n = await tls.read(b);
    try { tls.close(); } catch { /* */ }
    const line = n ? new TextDecoder().decode(b.subarray(0, n)).split('\r\n')[0] : '';
    const status = Number(line.split(' ')[1]) || 0;
    return { ok: status > 0, status };
  } catch (e) {
    try { tcp?.close(); } catch { /* */ }
    return { ok: false, error: String((e as Error)?.message || e).slice(0, 200) };
  }
}
