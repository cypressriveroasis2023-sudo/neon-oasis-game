// Recorder certificates signed by COS itself (James, 30 Dec 2026: "Yes" to a Recorder certificate section on each Sniper
// card). A recorder's admin page makes a certificate request (its private key never leaves the recorder); COS checks the
// request's own signature and signs a server certificate for it with the COS WEP CA. The address in the certificate is
// ALWAYS the one COS has confirmed for that recorder, never anything the request asks for, and the certificate can never
// sign other certificates. The CA's private key is made on the server and kept in Vault; it is never returned.
// Pure: WebCrypto only, no outside library. Tested in tests/avigilon-wep-cert.test.mjs.

type Bytes = Uint8Array;
/** A copy on its own ArrayBuffer, the shape WebCrypto's types ask for. */
const B = (b: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(b);
const enc = new TextEncoder();
const cat = (...a: Bytes[]) => { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const len = (n: number) => n < 128 ? Uint8Array.of(n) : n < 256 ? Uint8Array.of(0x81, n) : n < 65536 ? Uint8Array.of(0x82, n >> 8, n & 255) : Uint8Array.of(0x83, n >> 16, (n >> 8) & 255, n & 255);
const tlv = (tag: number, v: Bytes) => cat(Uint8Array.of(tag), len(v.length), v);
const seq = (...a: Bytes[]) => tlv(0x30, cat(...a));
const set = (...a: Bytes[]) => tlv(0x31, cat(...a));
const ctx = (n: number, v: Bytes, constructed = true) => tlv((constructed ? 0xa0 : 0x80) | n, v);
const octet = (v: Bytes) => tlv(0x04, v);
const bits = (v: Bytes, unused = 0) => tlv(0x03, cat(Uint8Array.of(unused), v));
const bool = (b: boolean) => tlv(0x01, Uint8Array.of(b ? 0xff : 0));
const intBytes = (v: Bytes) => { let i = 0; while (i < v.length - 1 && v[i] === 0 && !(v[i + 1] & 0x80)) i++; const x = v.slice(i); return tlv(0x02, x[0] & 0x80 ? cat(Uint8Array.of(0), x) : x); };
const int = (n: number) => intBytes(Uint8Array.of((n >> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255));
const utf8 = (s: string) => tlv(0x0c, enc.encode(s));
function oid(s: string): Bytes {
  const p = s.split('.').map(Number), out: number[] = [p[0] * 40 + p[1]];
  for (const v of p.slice(2)) { const t: number[] = []; let x = v; do { t.unshift(x & 127); x = Math.floor(x / 128); } while (x); for (let i = 0; i < t.length - 1; i++) t[i] |= 128; out.push(...t); }
  return tlv(0x06, Uint8Array.from(out));
}
function time(d: Date): Bytes {
  const y = d.getUTCFullYear(), p = (n: number) => String(n).padStart(2, '0');
  const s = p(d.getUTCMonth() + 1) + p(d.getUTCDate()) + p(d.getUTCHours()) + p(d.getUTCMinutes()) + p(d.getUTCSeconds()) + 'Z';
  return y < 2050 ? tlv(0x17, enc.encode(p(y % 100) + s)) : tlv(0x18, enc.encode(String(y) + s));
}

type Node = { tag: number; start: number; head: number; end: number; raw: Bytes; body: Bytes };
function read(b: Bytes, at = 0): Node {
  if (at + 2 > b.length) throw new Error('short');
  const tag = b[at]; let l = b[at + 1], h = 2;
  if (l & 0x80) { const k = l & 0x7f; if (k < 1 || k > 3 || at + 2 + k > b.length) throw new Error('length'); l = 0; for (let i = 0; i < k; i++) l = l * 256 + b[at + 2 + i]; h += k; }
  const end = at + h + l; if (end > b.length) throw new Error('overrun');
  return { tag, start: at, head: h, end, raw: b.subarray(at, end), body: b.subarray(at + h, end) };
}
const kids = (n: Node) => { const out: Node[] = []; let i = 0; while (i < n.body.length) { const k = read(n.body, i); out.push(k); i = k.end; } return out; };
const oidText = (n: Node) => { const b = n.body, p: number[] = [Math.floor(b[0] / 40), b[0] % 40]; let v = 0; for (let i = 1; i < b.length; i++) { v = v * 128 + (b[i] & 127); if (!(b[i] & 128)) { p.push(v); v = 0; } } return p.join('.'); };

const b64 = (b: Bytes) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const pem = (label: string, der: Bytes) => '-----BEGIN ' + label + '-----\n' + b64(der).match(/.{1,64}/g)!.join('\n') + '\n-----END ' + label + '-----\n';
export function unpem(text: string, label: string): Bytes | null {
  const m = new RegExp('-----BEGIN ' + label + '-----([A-Za-z0-9+/=\\s]+?)-----END ' + label + '-----').exec(text);
  if (!m) return null; try { return unb64(m[1].replace(/\s+/g, '')); } catch { return null; }
}
const hex = (b: ArrayBuffer | Bytes) => Array.from(b instanceof Uint8Array ? b : new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');

const OID = { rsa: '1.2.840.113549.1.1.1', ec: '1.2.840.10045.2.1', p256: '1.2.840.10045.3.1.7', p384: '1.3.132.0.34',
  sha256rsa: '1.2.840.113549.1.1.11', sha384rsa: '1.2.840.113549.1.1.12', sha512rsa: '1.2.840.113549.1.1.13',
  ecdsa256: '1.2.840.10045.4.3.2', ecdsa384: '1.2.840.10045.4.3.3', cn: '2.5.4.3', o: '2.5.4.10', ou: '2.5.4.11',
  bc: '2.5.29.19', ku: '2.5.29.15', eku: '2.5.29.37', san: '2.5.29.17', ski: '2.5.29.14', aki: '2.5.29.35', serverAuth: '1.3.6.1.5.5.7.3.1' };

/* An ECDSA signature from WebCrypto (r||s) as DER, and back. */
function rawToDer(raw: Bytes): Bytes { const h = raw.length / 2; return seq(intBytes(raw.slice(0, h)), intBytes(raw.slice(h))); }
function derToRaw(der: Bytes, size: number): Bytes {
  const [r, s] = kids(read(der)), fix = (b: Bytes) => { const x = b[0] === 0 ? b.slice(1) : b; const o = new Uint8Array(size); o.set(x.slice(-size), size - Math.min(size, x.length)); return o; };
  return cat(fix(r.body), fix(s.body));
}

export type Csr = { subject: Bytes; spki: Bytes; keyKind: 'rsa' | 'ec'; keyBits: number };
/** Reads a recorder's request and checks it was signed by the key it carries. Throws a plain reason when it is not usable. */
export async function readCsr(text: string, subtle: SubtleCrypto = crypto.subtle): Promise<Csr> {
  if (typeof text !== 'string' || text.length > 12000) throw new Error('That is not a certificate request file.');
  const der = unpem(text, 'CERTIFICATE REQUEST') ?? unpem(text, 'NEW CERTIFICATE REQUEST');
  if (!der) throw new Error('That is not a certificate request file. Choose the file the recorder made (it starts with BEGIN CERTIFICATE REQUEST).');
  let info: Node, alg: Node, sig: Node, subject: Node, spki: Node;
  try { [info, alg, sig] = kids(read(der)); const k = kids(info); subject = k[1]; spki = k[2]; if (!subject || !spki || sig.tag !== 0x03) throw 0; }
  catch { throw new Error('The request file is damaged. Make a new one on the recorder.'); }
  const algOid = oidText(kids(alg)[0]), [keyAlg, keyBits] = kids(spki), keyOid = oidText(kids(keyAlg)[0]);
  const signature = sig.body.subarray(1);
  let ok = false, kind: 'rsa' | 'ec', size = 0;
  if (keyOid === OID.rsa) {
    kind = 'rsa';
    const hash = algOid === OID.sha256rsa ? 'SHA-256' : algOid === OID.sha384rsa ? 'SHA-384' : algOid === OID.sha512rsa ? 'SHA-512' : '';
    if (!hash) throw new Error('The request uses a signing method COS does not accept.');
    const key = await subtle.importKey('spki', B(spki.raw), { name: 'RSASSA-PKCS1-v1_5', hash }, false, ['verify']);
    size = ((key.algorithm as RsaHashedKeyAlgorithm).modulusLength) || 0;
    ok = await subtle.verify('RSASSA-PKCS1-v1_5', key, B(signature), B(info.raw));
  } else if (keyOid === OID.ec) {
    kind = 'ec';
    const curve = oidText(kids(keyAlg)[1]), named = curve === OID.p256 ? 'P-256' : curve === OID.p384 ? 'P-384' : '';
    const hash = algOid === OID.ecdsa256 ? 'SHA-256' : algOid === OID.ecdsa384 ? 'SHA-384' : '';
    if (!named || !hash) throw new Error('The request uses a key COS does not accept.');
    size = named === 'P-256' ? 256 : 384;
    const key = await subtle.importKey('spki', B(spki.raw), { name: 'ECDSA', namedCurve: named }, false, ['verify']);
    ok = await subtle.verify({ name: 'ECDSA', hash }, key, B(derToRaw(signature, size / 8)), B(info.raw));
  } else throw new Error('The request uses a key COS does not accept.');
  if (!ok) throw new Error('The request file does not check out. Make a new one on the recorder.');
  if (kind === 'rsa' && size < 2048) throw new Error('The recorder made a key that is too short. Choose 2048 or more when making the request.');
  void keyBits;
  return { subject: subject.raw, spki: spki.raw, keyKind: kind, keyBits: size };
}

const name = (cn: string) => seq(set(seq(oid(OID.cn), utf8(cn))), set(seq(oid(OID.o), utf8('Cameras Onsite'))), set(seq(oid(OID.ou), utf8('COS'))));
const keyId = async (spki: Bytes, subtle: SubtleCrypto) => { const bitsNode = kids(read(spki))[1]; return new Uint8Array(await subtle.digest('SHA-1', B(bitsNode.body.subarray(1)))); };
const serial = () => { const s = crypto.getRandomValues(new Uint8Array(16)); s[0] &= 0x7f; s[0] |= 0x01; return s; };
const ext = (id: string, critical: boolean, value: Bytes) => seq(oid(id), ...(critical ? [bool(true)] : []), octet(value));
const ECDSA256 = seq(oid(OID.ecdsa256));

async function signTbs(tbs: Bytes, key: CryptoKey, subtle: SubtleCrypto): Promise<Bytes> {
  const sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, B(tbs)));
  return seq(tbs, ECDSA256, bits(rawToDer(sig)));
}

/** A new COS WEP CA: ECDSA P-256, 10 years, signs server certificates only (pathlen 0). The key comes back as PKCS#8. */
export async function makeCa(now = new Date(), subtle: SubtleCrypto = crypto.subtle) {
  const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const spki = new Uint8Array(await subtle.exportKey('spki', pair.publicKey));
  const id = await keyId(spki, subtle), subject = name('COS WEP CA ' + now.toISOString().slice(0, 10));
  const tbs = seq(ctx(0, int(2)), intBytes(serial()), ECDSA256, subject,
    seq(time(new Date(now.getTime() - 3600e3)), time(new Date(now.getTime() + 3650 * 86400e3))), subject, spki,
    ctx(3, seq(ext(OID.bc, true, seq(bool(true), int(0))), ext(OID.ku, true, bits(Uint8Array.of(0x06), 1)), ext(OID.ski, false, octet(id)))));
  const cert = await signTbs(tbs, pair.privateKey, subtle);
  const key = new Uint8Array(await subtle.exportKey('pkcs8', pair.privateKey));
  return { certPem: pem('CERTIFICATE', cert), keyB64: b64(key), fingerprint: hex(await subtle.digest('SHA-256', B(cert))) };
}

export const importCaKey = (keyB64: string, subtle: SubtleCrypto = crypto.subtle) =>
  subtle.importKey('pkcs8', B(unb64(keyB64)), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
export const DAYS = 825;
/** A server certificate for one recorder at one confirmed public address. CA:FALSE, server use only, 825 days. */
export async function signRecorder(o: { csr: Csr; ip: string; caPem: string; caKey: CryptoKey; now?: Date }, subtle: SubtleCrypto = crypto.subtle) {
  if (!IPV4.test(o.ip)) throw new Error('COS has no confirmed address for this recorder.');
  const caDer = unpem(o.caPem, 'CERTIFICATE'); if (!caDer) throw new Error('The COS certificate authority is not readable.');
  const caTbs = kids(kids(read(caDer))[0]), issuer = caTbs[5]?.raw, caSpki = caTbs[6]?.raw;
  if (!issuer || !caSpki) throw new Error('The COS certificate authority is not readable.');
  const now = o.now ?? new Date(), ipBytes = Uint8Array.from(o.ip.split('.').map(Number)), sn = serial();
  const ku = o.csr.keyKind === 'rsa' ? bits(Uint8Array.of(0xa0), 5) : bits(Uint8Array.of(0x80), 7);
  const tbs = seq(ctx(0, int(2)), intBytes(sn), ECDSA256, issuer,
    seq(time(new Date(now.getTime() - 300e3)), time(new Date(now.getTime() + DAYS * 86400e3))), name(o.ip), o.csr.spki,
    ctx(3, seq(ext(OID.bc, true, seq()), ext(OID.ku, true, ku), ext(OID.eku, false, seq(oid(OID.serverAuth))),
      ext(OID.san, false, seq(ctx(7, ipBytes, false))), ext(OID.ski, false, octet(await keyId(o.csr.spki, subtle))),
      ext(OID.aki, false, seq(ctx(0, await keyId(caSpki, subtle), false))))));
  const cert = await signTbs(tbs, o.caKey, subtle);
  return { certPem: pem('CERTIFICATE', cert), serial: hex(sn), fingerprint: hex(await subtle.digest('SHA-256', B(cert))),
    notAfter: new Date(now.getTime() + DAYS * 86400e3).toISOString() };
}
