/* COS's own strict TLS 1.2 connection for a recorder that keeps its FACTORY web certificate
   (James, 31 Dec 2026 4:25 PM CT: the Windows-computer fallback is "unaceptable. figure out what to do").
   Why this file exists: the recorders' factory certificates are self-signed and marked as an authority (CA:TRUE). The TLS
   library inside the Supabase runtime refuses any such certificate used directly by a server (CaUsedAsEndEntity), with no
   setting to change it, and COS's own certificate on a recorder breaks customers' Avigilon app. So COS speaks TLS itself
   here, over a plain TCP socket, and validates MORE strictly than a certificate chain would:
     1. PIN: the certificate the recorder presents must be byte-for-byte the one COS has on file for it (SHA-256 of the DER).
        Any other certificate, even one with the same name, ends the connection before anything is sent.
     2. PROOF OF KEY: the recorder must sign this connection's fresh random values and its key-exchange key with that
        certificate's private key (ServerKeyExchange). A copy of the public certificate alone proves nothing.
     3. TRANSCRIPT: both Finished messages are checked, so nothing in the handshake was altered on the way.
   There is no option in this file that skips any of the three. The handshake is one fixed sequence; any message out of
   order, any alert, any unknown choice by the server ends it. TLS 1.2 only, ECDHE key exchange only, AES-GCM only.
   Nothing here signs in to a recorder or changes one; it is only the transport. */

const te = new TextEncoder(), td = new TextDecoder();
type B = Uint8Array;
const cat = (...a: B[]): B => { let n = 0; for (const x of a) n += x.length; const o = new Uint8Array(n); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const u8 = (...n: number[]): B => new Uint8Array(n);
const u16 = (n: number): B => u8((n >> 8) & 255, n & 255);
const u24 = (n: number): B => u8((n >> 16) & 255, (n >> 8) & 255, n & 255);
const hex = (b: B) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const same = (a: B, b: B) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; };
const buf = (b: B) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
export const cleanPin = (v: unknown) => { const s = String(v ?? '').toLowerCase().replace(/[^0-9a-f]/g, ''); return s.length === 64 ? s : ''; };

export class PinnedTlsError extends Error { code: string; constructor(code: string, m: string) { super(m); this.name = 'PinnedTlsError'; this.code = code; } }
const fail = (code: string, m: string): never => { throw new PinnedTlsError(code, m); };

type Suite = { id: number; hash: 'SHA-256' | 'SHA-384'; key: number };
const SUITES: Suite[] = [
  { id: 0xc02f, hash: 'SHA-256', key: 16 }, { id: 0xc030, hash: 'SHA-384', key: 32 },   // ECDHE_RSA   AES-GCM
  { id: 0xc02b, hash: 'SHA-256', key: 16 }, { id: 0xc02c, hash: 'SHA-384', key: 32 },   // ECDHE_ECDSA AES-GCM
];
const ALL_GROUPS = [0x001d, 0x0017, 0x0018];                                              // x25519, P-256, P-384
let x25519: Promise<boolean> | null = null;                                               // not every runtime has it; offer only what works
const groupsHere = async () => (await (x25519 ??= crypto.subtle.generateKey({ name: 'X25519' } as any, true, ['deriveBits']).then(() => true, () => false))) ? ALL_GROUPS : ALL_GROUPS.slice(1);
const SIGS: Record<number, { kind: 'pkcs1' | 'pss' | 'ecdsa'; hash: 'SHA-256' | 'SHA-384' | 'SHA-512' }> = {
  0x0401: { kind: 'pkcs1', hash: 'SHA-256' }, 0x0501: { kind: 'pkcs1', hash: 'SHA-384' }, 0x0601: { kind: 'pkcs1', hash: 'SHA-512' },
  0x0804: { kind: 'pss', hash: 'SHA-256' }, 0x0805: { kind: 'pss', hash: 'SHA-384' }, 0x0806: { kind: 'pss', hash: 'SHA-512' },
  0x0403: { kind: 'ecdsa', hash: 'SHA-256' }, 0x0503: { kind: 'ecdsa', hash: 'SHA-384' },
};
const HLEN = { 'SHA-256': 32, 'SHA-384': 48, 'SHA-512': 64 } as const;

// ---- DER: just enough to take the public key out of one certificate ----
function der(d: B, at: number) {
  let len = d[at + 1], head = 2;
  if (len & 0x80) { const n = len & 0x7f; if (n < 1 || n > 3) fail('cert', 'Certificate could not be read.'); len = 0; for (let k = 0; k < n; k++) len = len * 256 + d[at + 2 + k]; head = 2 + n; }
  if (at + head + len > d.length) fail('cert', 'Certificate could not be read.');
  return { tag: d[at], at, head, len, end: at + head + len };
}
function children(d: B, n: { at: number; head: number; end: number }) { const out = []; for (let p = n.at + n.head; p < n.end;) { const c = der(d, p); out.push(c); p = c.end; } return out; }
/** SubjectPublicKeyInfo (DER) of a certificate. */
export function spkiOf(cert: B): B {
  const top = der(cert, 0); if (top.tag !== 0x30) fail('cert', 'Certificate could not be read.');
  const tbs = children(cert, top)[0]; const f = children(cert, tbs);
  const spki = f[f[0].tag === 0xa0 ? 6 : 5];
  if (!spki || spki.tag !== 0x30) fail('cert', 'Certificate could not be read.');
  return cert.subarray(spki.at, spki.end);
}
/** An ECDSA signature as TLS sends it (DER r,s) → the fixed-width form WebCrypto checks. */
function ecdsaRaw(sig: B, size: number): B {
  const s = der(sig, 0), parts = children(sig, s); if (s.tag !== 0x30 || parts.length !== 2) fail('proof', 'The recorder\'s signature could not be read.');
  const out = new Uint8Array(size * 2);
  parts.forEach((p, i) => { let v = sig.subarray(p.at + p.head, p.end); while (v.length > size && v[0] === 0) v = v.subarray(1); if (v.length > size) fail('proof', 'The recorder\'s signature could not be read.'); out.set(v, size * (i + 1) - v.length); });
  return out;
}
async function verifySig(spki: B, alg: number, sig: B, data: B): Promise<boolean> {
  const a = SIGS[alg]; if (!a) return false;
  try {
    if (a.kind === 'pkcs1') { const k = await crypto.subtle.importKey('spki', buf(spki), { name: 'RSASSA-PKCS1-v1_5', hash: a.hash }, false, ['verify']); return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', k, buf(sig), buf(data)); }
    if (a.kind === 'pss') { const k = await crypto.subtle.importKey('spki', buf(spki), { name: 'RSA-PSS', hash: a.hash }, false, ['verify']); return await crypto.subtle.verify({ name: 'RSA-PSS', saltLength: HLEN[a.hash] }, k, buf(sig), buf(data)); }
    for (const [namedCurve, size] of [['P-256', 32], ['P-384', 48]] as const) {
      let k: CryptoKey; try { k = await crypto.subtle.importKey('spki', buf(spki), { name: 'ECDSA', namedCurve }, false, ['verify']); } catch { continue; }
      return await crypto.subtle.verify({ name: 'ECDSA', hash: a.hash }, k, buf(ecdsaRaw(sig, size)), buf(data));
    }
  } catch { /* an unreadable key or signature is a failed proof */ }
  return false;
}

async function hmac(hash: string, key: B, data: B): Promise<B> {
  const k = await crypto.subtle.importKey('raw', buf(key), { name: 'HMAC', hash }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, buf(data)));
}
async function prf(hash: string, secret: B, label: string, seed: B, n: number): Promise<B> {
  const s = cat(te.encode(label), seed); let a: B = s, out: B = new Uint8Array(0);
  while (out.length < n) { a = await hmac(hash, secret, a); out = cat(out, await hmac(hash, secret, cat(a, s))); }
  return out.subarray(0, n);
}
const digest = async (hash: string, d: B) => new Uint8Array(await crypto.subtle.digest(hash, buf(d)));

type Sock = { read(p: Uint8Array): Promise<number | null>; write(p: Uint8Array): Promise<number>; close(): void };
export type PinnedTls = { write(data: B): Promise<void>; read(): Promise<B | null>; close(): void; suite: string; group: string; sig: string };
export type PinnedOptions = { port?: number; ms?: number; connect?: (o: { hostname: string; port: number }) => Promise<Sock>;
  /** Tests only: change the bytes the proof is checked against, to prove a bad proof is refused. Never set in the function. */ _breakProof?: boolean };

/** Opens a connection that accepts ONLY the certificate whose SHA-256 is `pin`, and only with proof of its key. */
export async function pinnedConnect(host: string, pin: string, o: PinnedOptions = {}): Promise<PinnedTls> {
  const want = cleanPin(pin); if (!want) fail('pin', 'No certificate is on file for this recorder.');
  const dial = (o.connect ?? ((x) => (globalThis as any).Deno.connect(x)))({ hostname: host, port: o.port ?? 443 }) as Promise<Sock>;
  const sock: Sock = await Promise.race([dial, new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), Math.min(o.ms ?? 15000, 10000)))])
    .catch((): never => { dial.then(s => { try { s.close(); } catch { /* */ } }, () => {}); return fail('unreachable', 'The recorder could not be reached.'); });
  let closed = false; const close = () => { if (!closed) { closed = true; try { sock.close(); } catch { /* */ } } };
  const timer = setTimeout(close, o.ms ?? 15000);
  try {
    // ---- record layer ----
    let inbuf: B = new Uint8Array(0);
    const fill = async (n: number) => { while (inbuf.length < n) { const p = new Uint8Array(16384 + 2048 + 5); const r = await sock.read(p).catch(() => null); if (r === null || closed) fail('closed', 'The recorder closed the connection.'); inbuf = cat(inbuf, p.subarray(0, r as number)); } };
    let rx: { key: CryptoKey; iv: B; seq: number } | null = null, tx: { key: CryptoKey; iv: B; seq: number } | null = null;
    const seq8 = (n: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setUint32(4, n >>> 0); new DataView(b.buffer).setUint32(0, Math.floor(n / 2 ** 32)); return b; };
    const readRecord = async (): Promise<{ type: number; body: B }> => {
      await fill(5); const type = inbuf[0], len = (inbuf[3] << 8) | inbuf[4];
      if (inbuf[1] !== 3 || len > 16384 + 2048) fail('protocol', 'The recorder sent something that is not TLS.');
      await fill(5 + len); let body: B = inbuf.slice(5, 5 + len); inbuf = inbuf.slice(5 + len);
      if (rx) {
        if (body.length < 8 + 16) fail('protocol', 'The recorder sent a damaged record.');
        const nonce = cat(rx.iv, body.subarray(0, 8)), ct = body.subarray(8);
        const aad = cat(seq8(rx.seq++), u8(type, 3, 3), u16(ct.length - 16));
        try { body = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf(nonce), additionalData: buf(aad), tagLength: 128 }, rx.key, buf(ct))); }
        catch { fail('integrity', 'A record from the recorder failed its integrity check.'); }
      }
      return { type, body };
    };
    const writeRecord = async (type: number, data: B, version = 0x0303) => {
      for (let p = 0; p === 0 || p < data.length; p += 16384) {
        let body: B = data.subarray(p, p + 16384);
        if (tx) {
          const explicit = seq8(tx.seq), aad = cat(seq8(tx.seq++), u8(type, 3, 3), u16(body.length));
          const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buf(cat(tx.iv, explicit)), additionalData: buf(aad), tagLength: 128 }, tx.key, buf(body)));
          body = cat(explicit, ct);
        }
        const rec = cat(u8(type), u16(version), u16(body.length), body);
        for (let w = 0; w < rec.length;) w += await sock.write(rec.subarray(w));
      }
    };
    // ---- handshake messages, in one fixed order ----
    let hs: B = new Uint8Array(0), transcript: B = new Uint8Array(0);
    const next = async (expect: number, what: string): Promise<B> => {
      for (;;) {
        if (hs.length >= 4) { const len = (hs[1] << 16) | (hs[2] << 8) | hs[3]; if (len > 65536) fail('protocol', 'The recorder sent an oversized handshake message.');
          if (hs.length >= 4 + len) { const raw = hs.slice(0, 4 + len); hs = hs.slice(4 + len);
            if (raw[0] !== expect) fail('order', 'The recorder did not follow the expected handshake (' + what + ').');
            transcript = cat(transcript, raw); return raw.subarray(4); } }
        const r = await readRecord();
        if (r.type === 21) fail('alert', 'The recorder refused the connection (TLS alert ' + (r.body[1] ?? '?') + ').');
        if (r.type !== 22) fail('order', 'The recorder did not follow the expected handshake (' + what + ').');
        hs = cat(hs, r.body);
      }
    };
    const send = async (type: number, body: B) => { const raw = cat(u8(type), u24(body.length), body); transcript = cat(transcript, raw); await writeRecord(22, raw, tx || type !== 1 ? 0x0303 : 0x0301); };

    // 1. ClientHello: TLS 1.2, ECDHE + AES-GCM only
    const clientRandom = crypto.getRandomValues(new Uint8Array(32));
    const GROUPS = await groupsHere();
    const ext = (t: number, d: B) => cat(u16(t), u16(d.length), d);
    const sigIds = Object.keys(SIGS).map(Number);
    const exts = cat(
      ext(0x000a, cat(u16(GROUPS.length * 2), ...GROUPS.map(u16))), ext(0x000b, u8(1, 0)),
      ext(0x000d, cat(u16(sigIds.length * 2), ...sigIds.map(u16))), ext(0x0017, u8()), ext(0xff01, u8(0)));
    await send(1, cat(u8(3, 3), clientRandom, u8(0), u16(SUITES.length * 2), ...SUITES.map(s => u16(s.id)), u8(1, 0), u16(exts.length), exts));

    // 2. ServerHello
    const sh = await next(2, 'server hello');
    if (sh[0] !== 3 || sh[1] !== 3) fail('version', 'The recorder did not agree to TLS 1.2.');
    const serverRandom = sh.slice(2, 34); let p = 34; p += 1 + sh[p];
    const suite = SUITES.find(s => s.id === ((sh[p] << 8) | sh[p + 1])); if (!suite) fail('suite', 'The recorder chose an encryption COS did not offer.');
    if (sh[p + 2] !== 0) fail('suite', 'The recorder chose compression.'); p += 3;
    let ems = false;
    if (p + 2 <= sh.length) { const end = p + 2 + ((sh[p] << 8) | sh[p + 1]); p += 2; while (p + 4 <= end) { const t = (sh[p] << 8) | sh[p + 1], l = (sh[p + 2] << 8) | sh[p + 3]; if (t === 0x0017) ems = true; p += 4 + l; } }

    // 3. Certificate: must be exactly the one on file
    const cm = await next(11, 'certificate');
    const clen = (cm[3] << 16) | (cm[4] << 8) | cm[5]; if (clen < 64 || 6 + clen > cm.length) fail('cert', 'The recorder sent no certificate.');
    const cert = cm.slice(6, 6 + clen);
    const got = hex(await digest('SHA-256', cert));
    if (!same(te.encode(got), te.encode(want!))) fail('pin_mismatch', 'The recorder presented a different certificate than the one on file. Nothing was sent to it.');
    const spki = spkiOf(cert);

    // 4. ServerKeyExchange: the recorder proves it holds that certificate's key, for THIS connection
    const ke = await next(12, 'key exchange');
    const group = (ke[1] << 8) | ke[2]; if (ke[0] !== 3 || !GROUPS.includes(group)) fail('group', 'The recorder chose a key exchange COS did not offer.');
    const plen = ke[3], serverPub = ke.slice(4, 4 + plen); let q = 4 + plen;
    const sigAlg = (ke[q] << 8) | ke[q + 1], slen = (ke[q + 2] << 8) | ke[q + 3], sig = ke.slice(q + 4, q + 4 + slen);
    if (!SIGS[sigAlg] || q + 4 + slen !== ke.length) fail('proof', 'The recorder\'s proof of its certificate could not be read.');
    const signed = cat(clientRandom, serverRandom, ke.subarray(0, q));
    if (o._breakProof) signed[0] ^= 1;
    if (!await verifySig(spki, sigAlg, sig, signed)) fail('proof', 'The recorder could not prove it holds the certificate on file. Nothing was sent to it.');

    // 5. ServerHelloDone (a request for a client certificate, or anything else, ends it)
    const done = await next(14, 'hello done'); if (done.length) fail('order', 'The recorder did not follow the expected handshake.');
    if (hs.length) fail('order', 'The recorder sent extra handshake data.');

    // 6. Our key share, keys, Finished
    let clientPub: B, pms: B;
    if (group === 0x001d) {
      if (serverPub.length !== 32) fail('group', 'The recorder sent a bad key share.');
      const kp = await crypto.subtle.generateKey({ name: 'X25519' } as any, true, ['deriveBits']) as CryptoKeyPair;
      clientPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
      const pub = await crypto.subtle.importKey('raw', buf(serverPub), { name: 'X25519' } as any, false, []);
      pms = new Uint8Array(await crypto.subtle.deriveBits({ name: 'X25519', public: pub } as any, kp.privateKey, 256));
      if (pms.every(x => x === 0)) fail('group', 'The recorder sent a bad key share.');
    } else {
      const namedCurve = group === 0x0017 ? 'P-256' : 'P-384', bits = group === 0x0017 ? 256 : 384;
      if (serverPub[0] !== 4 || serverPub.length !== 1 + bits / 4) fail('group', 'The recorder sent a bad key share.');
      const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve }, true, ['deriveBits']) as CryptoKeyPair;
      clientPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
      const pub = await crypto.subtle.importKey('raw', buf(serverPub), { name: 'ECDH', namedCurve }, false, []).catch(() => fail('group', 'The recorder sent a bad key share.'));
      pms = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub as CryptoKey }, kp.privateKey, bits));
    }
    await send(16, cat(u8(clientPub.length), clientPub));
    const master = ems ? await prf(suite!.hash, pms, 'extended master secret', await digest(suite!.hash, transcript), 48)
      : await prf(suite!.hash, pms, 'master secret', cat(clientRandom, serverRandom), 48);
    const kb = await prf(suite!.hash, master, 'key expansion', cat(serverRandom, clientRandom), suite!.key * 2 + 8);
    const aes = (k: B, use: KeyUsage) => crypto.subtle.importKey('raw', buf(k), { name: 'AES-GCM' }, false, [use]);
    const txNext = { key: await aes(kb.subarray(0, suite!.key), 'encrypt'), iv: kb.slice(suite!.key * 2, suite!.key * 2 + 4), seq: 0 };
    const rxNext = { key: await aes(kb.subarray(suite!.key, suite!.key * 2), 'decrypt'), iv: kb.slice(suite!.key * 2 + 4, suite!.key * 2 + 8), seq: 0 };
    await writeRecord(20, u8(1)); tx = txNext;
    await send(20, await prf(suite!.hash, master, 'client finished', await digest(suite!.hash, transcript), 12));

    // 7. The recorder's ChangeCipherSpec and Finished
    const ccs = await readRecord();
    if (ccs.type === 21) fail('alert', 'The recorder refused the connection (TLS alert ' + (ccs.body[1] ?? '?') + ').');
    if (ccs.type !== 20 || ccs.body.length !== 1 || ccs.body[0] !== 1) fail('order', 'The recorder did not follow the expected handshake (change cipher).');
    rx = rxNext;
    const expectFin = await prf(suite!.hash, master, 'server finished', await digest(suite!.hash, transcript), 12);
    const fin = await next(20, 'finished');
    if (!same(fin, expectFin)) fail('integrity', 'The handshake with the recorder was altered on the way.');
    if (hs.length) fail('order', 'The recorder sent extra handshake data.');
    clearTimeout(timer);

    return {
      suite: '0x' + suite!.id.toString(16), group: group === 0x001d ? 'x25519' : group === 0x0017 ? 'P-256' : 'P-384', sig: '0x' + sigAlg.toString(16).padStart(4, '0'),
      async write(data: B) { if (closed) fail('closed', 'The connection is closed.'); await writeRecord(23, data); },
      async read(): Promise<B | null> {
        for (;;) {
          if (closed) return null;
          let r; try { r = await readRecord(); } catch (e) { if (e instanceof PinnedTlsError && e.code === 'closed') return null; close(); throw e; }
          if (r.type === 23) { if (r.body.length) return r.body; continue; }
          if (r.type === 21) { close(); if (r.body[1] === 0) return null; fail('alert', 'The recorder ended the connection (TLS alert ' + (r.body[1] ?? '?') + ').'); }
          close(); fail('order', 'The recorder tried to renegotiate; COS does not allow that.');
        }
      },
      close() { if (!closed && tx) writeRecord(21, u8(1, 0)).catch(() => {}).finally(close); else close(); },
    };
  } catch (e) { clearTimeout(timer); close(); if (e instanceof PinnedTlsError) throw e; const x = new PinnedTlsError('closed', 'The recorder did not answer in time.'); (x as any).cause = e; throw x; }
}

// ---- a fetch for one recorder, over that connection (HTTP/1.1, one request per connection) ----
const NO_BODY = new Set([204, 205, 304]);
/** A fetch that reaches `https://<host>/…` only through pinnedConnect with this pin. Request bodies: text or bytes. */
export function pinnedFetch(pin: string, o: PinnedOptions = {}): typeof fetch {
  return (async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : (input as Request).url);
    if (url.protocol !== 'https:' || url.username || url.password) throw new TypeError('Pinned connections are https only.');
    const signal = init.signal ?? undefined; if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const method = String(init.method ?? 'GET').toUpperCase();
    const body = init.body == null ? null : typeof init.body === 'string' ? te.encode(init.body) : init.body instanceof Uint8Array ? init.body : null;
    if (init.body != null && !body) throw new TypeError('Pinned connections send text or bytes only.');
    const headers = new Headers(init.headers ?? {});
    headers.set('host', url.host); headers.set('connection', 'close'); headers.set('accept-encoding', 'identity');
    if (body) headers.set('content-length', String(body.length)); else if (method !== 'GET' && method !== 'HEAD') headers.set('content-length', '0');
    let head = method + ' ' + url.pathname + url.search + ' HTTP/1.1\r\n';
    for (const [k, v] of headers) { if (/[\r\n]/.test(k + v)) throw new TypeError('Bad header.'); head += k + ': ' + v + '\r\n'; }
    const tls = await pinnedConnect(url.hostname, pin, { ...o, port: url.port ? Number(url.port) : o.port });
    const onAbort = () => tls.close(); signal?.addEventListener('abort', onAbort, { once: true });
    const finish = () => { signal?.removeEventListener('abort', onAbort); tls.close(); };
    try {
      await tls.write(cat(te.encode(head + '\r\n'), body ?? u8()));
      let data: B = new Uint8Array(0), ended = false;
      const more = async () => { if (ended) return false; const r = await tls.read(); if (signal?.aborted) throw new DOMException('Aborted', 'AbortError'); if (!r) { ended = true; return false; } data = cat(data, r); return true; };
      const findEnd = () => { for (let i = 0; i + 3 < data.length; i++) if (data[i] === 13 && data[i + 1] === 10 && data[i + 2] === 13 && data[i + 3] === 10) return i; return -1; };
      let status = 0, resHeaders = new Headers();
      for (;;) {
        let at: number; while ((at = findEnd()) < 0) { if (data.length > 65536 || !await more()) throw new TypeError('The recorder did not send a full answer.'); }
        const lines = td.decode(data.subarray(0, at)).split('\r\n'); data = data.slice(at + 4);
        const m = /^HTTP\/1\.[01] (\d{3})/.exec(lines[0]); if (!m) throw new TypeError('The recorder did not answer in HTTP.');
        status = Number(m[1]); resHeaders = new Headers();
        for (const l of lines.slice(1)) { const c = l.indexOf(':'); if (c > 0) try { resHeaders.append(l.slice(0, c).trim(), l.slice(c + 1).trim()); } catch { /* skip a bad header */ } }
        if (status >= 200) break;                                                        // 1xx: read the real answer
      }
      if (status >= 300 && status < 400 && init.redirect === 'error') throw new TypeError('The recorder tried to redirect.');
      if (method === 'HEAD' || NO_BODY.has(status)) { finish(); return new Response(null, { status, headers: resHeaders }); }
      const chunked = /chunked/i.test(resHeaders.get('transfer-encoding') ?? ''), cl = resHeaders.get('content-length');
      let left = !chunked && cl != null && /^\d+$/.test(cl) ? Number(cl) : -1, chunkLeft = 0, chunkDone = false;
      const take = (n: number) => { const v = data.slice(0, n); data = data.slice(n); return v; };
      const stream = new ReadableStream<Uint8Array>({
        async pull(ctl) {
          try {
            if (chunked) {
              for (;;) {
                if (chunkDone) { finish(); return ctl.close(); }
                if (chunkLeft > 0) { if (!data.length && !await more()) { finish(); return ctl.error(new TypeError('The recorder cut the answer short.')); }
                  const v = take(Math.min(chunkLeft, data.length)); chunkLeft -= v.length; if (!chunkLeft) chunkLeft = -2; return ctl.enqueue(v); }
                if (chunkLeft === -2) { while (data.length < 2) if (!await more()) { finish(); return ctl.close(); } take(2); chunkLeft = 0; }
                let nl: number; while ((nl = data.indexOf(10)) < 0) { if (data.length > 4096 || !await more()) { finish(); return ctl.close(); } }
                const size = parseInt(td.decode(take(nl + 1)).split(';')[0].trim(), 16);
                if (!Number.isFinite(size) || size < 0) { finish(); return ctl.error(new TypeError('The recorder sent a damaged answer.')); }
                if (size === 0) chunkDone = true; else chunkLeft = size;
              }
            }
            if (left === 0) { finish(); return ctl.close(); }
            if (!data.length && !await more()) { finish(); return left > 0 ? ctl.error(new TypeError('The recorder cut the answer short.')) : ctl.close(); }
            const v = take(left > 0 ? Math.min(left, data.length) : data.length); if (left > 0) left -= v.length; ctl.enqueue(v);
          } catch (e) { finish(); ctl.error(e); }
        },
        cancel() { finish(); },
      });
      return new Response(stream, { status, headers: resHeaders });
    } catch (e) { finish(); throw e; }
  }) as typeof fetch;
}
