// WEP HTTPS trust, server-only. Certificate verification and hostname checks always stay ON.
// Avigilon ES appliances ship a self-signed web certificate for the Web Endpoint, which no public
// trust store accepts (Vision's 30 Dec landing GET to Sniper 166: curl 60). Avigilon's documented fix
// (docs.avigilon.com "Set up TLS trust between Unity Access and the Unity Video web endpoint (WEP)"):
// a private CA issues the endpoint a server certificate whose subjectAltName holds the address clients
// use, and each client trusts only that CA. COS does the client half here: it trusts exactly the PEM
// certificate(s) in AVIGILON_WEP_TRUST_PEM, optionally pinned by SHA-256 of the DER in
// AVIGILON_WEP_TRUST_SHA256, and nothing else for WEP. No bypass option exists in this file.
export const WEP_TRUST_NAMES = Object.freeze({ pem: 'AVIGILON_WEP_TRUST_PEM', sha256: 'AVIGILON_WEP_TRUST_SHA256' });
export type WepTrust = { pems: string[]; fingerprints: string[] };
const BLOCK = /-----BEGIN CERTIFICATE-----\s*([A-Za-z0-9+/=\s]+?)\s*-----END CERTIFICATE-----/g;
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
function der(b64: string): Uint8Array | null {
  const clean = b64.replace(/\s+/g, '');
  if (!clean || clean.length % 4) return null;
  try { const s = atob(clean); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out[0] === 0x30 ? out : null; }
  catch { return null; }
}
/** Reads the trust configuration. Returns null with a reason when it is missing or not safe to use. */
export async function wepTrust(readEnv: (name: string) => string | undefined): Promise<{ trust: WepTrust | null; reason: string }> {
  const raw = readEnv(WEP_TRUST_NAMES.pem);
  if (typeof raw !== 'string' || !raw.trim()) return { trust: null, reason: 'No WEP trust certificate configured.' };
  if (/PRIVATE KEY/i.test(raw)) return { trust: null, reason: 'Trust configuration must hold certificates only.' };
  const blocks = [...raw.matchAll(BLOCK)].map(m => m[1]);
  if (!blocks.length || blocks.length > 3) return { trust: null, reason: 'Trust configuration must hold one to three certificates.' };
  const pems: string[] = [], fingerprints: string[] = [];
  for (const b of blocks) {
    const d = der(b); if (!d) return { trust: null, reason: 'Trust certificate is not valid.' };
    fingerprints.push(hex(await crypto.subtle.digest('SHA-256', d)));
    pems.push('-----BEGIN CERTIFICATE-----\n' + b.replace(/\s+/g, '').match(/.{1,64}/g)!.join('\n') + '\n-----END CERTIFICATE-----\n');
  }
  const pin = readEnv(WEP_TRUST_NAMES.sha256)?.trim().toLowerCase().replace(/:/g, '');
  if (pin && !fingerprints.includes(pin)) return { trust: null, reason: 'Trust certificate does not match its pinned fingerprint.' };
  return { trust: Object.freeze({ pems, fingerprints }), reason: 'Trust certificate configured.' };
}
type ClientFactory = { createHttpClient?: (o: { caCerts: string[] }) => unknown };
/** A fetch client that trusts ONLY the configured certificate(s). Names are still checked against the URL host. */
export function wepHttpClient(trust: WepTrust | null, deno: ClientFactory): unknown | null {
  if (!trust?.pems.length || typeof deno?.createHttpClient !== 'function') return null;
  return deno.createHttpClient({ caCerts: [...trust.pems] });
}

// Built-in trust (James, 30 Dec 2026: "A", after Supabase paused saving secrets from the chat). The COS WEP Internal CA
// certificate is PUBLIC (tech-checks/docs/wep/cos-wep-ca.crt; its private key is never in the repo), so it is kept here
// and pinned by its own SHA-256. Validation is unchanged: only recorders whose certificate this CA signed, for the exact
// address COS dials, are accepted. A secret AVIGILON_WEP_TRUST_PEM, when set, still takes its place.
export const COS_WEP_CA_SHA256 = '7ae4eb90bf4d7085c5b07d6f7e7f71f943d6881d1d42165ea09b5d46c2c49e95';
export const COS_WEP_CA_PEM = `-----BEGIN CERTIFICATE-----
MIIB8jCCAZigAwIBAgIUf/VVkRBgdwNDErYb2SJla8UNxx0wCgYIKoZIzj0EAwIw
RTEcMBoGA1UEAwwTQ09TIFdFUCBJbnRlcm5hbCBDQTEXMBUGA1UECgwOQ2FtZXJh
cyBPbnNpdGUxDDAKBgNVBAsMA0NPUzAeFw0yNjEyMzAxOTA3NDhaFw0zNjEyMjcx
OTA3NDhaMEUxHDAaBgNVBAMME0NPUyBXRVAgSW50ZXJuYWwgQ0ExFzAVBgNVBAoM
DkNhbWVyYXMgT25zaXRlMQwwCgYDVQQLDANDT1MwWTATBgcqhkjOPQIBBggqhkjO
PQMBBwNCAATu+AcGXZy8gjAZcT8HZRbNrQse0/YqN5tusE1pG2HZ7BlD6YGZgZ7j
0jkPHUiOaHgxTroL77oovJPTYGPtxiWho2YwZDAdBgNVHQ4EFgQUqUU5raz9HAQG
7U0nPgMhldYr6DUwHwYDVR0jBBgwFoAUqUU5raz9HAQG7U0nPgMhldYr6DUwEgYD
VR0TAQH/BAgwBgEB/wIBADAOBgNVHQ8BAf8EBAMCAQYwCgYIKoZIzj0EAwIDSAAw
RQIgd0mnn3uX2XuGVeQHUJRKMCm/pAgZWHeMElwvbDdAJRwCIQCzZXZW2mcb1tmn
Xnuxwlnvo3EKSFCkePXEKugIpCQx9w==
-----END CERTIFICATE-----
`;
/** The configured trust when a secret is set; otherwise the built-in COS CA, checked against its pin. */
export async function wepTrustOrBuiltIn(readEnv: (name: string) => string | undefined): Promise<{ trust: WepTrust | null; reason: string }> {
  const raw = readEnv(WEP_TRUST_NAMES.pem);
  if (typeof raw === 'string' && raw.trim()) return wepTrust(readEnv);
  const r = await wepTrust(n => n === WEP_TRUST_NAMES.pem ? COS_WEP_CA_PEM : n === WEP_TRUST_NAMES.sha256 ? COS_WEP_CA_SHA256 : undefined);
  return r.trust ? { trust: r.trust, reason: 'Built-in COS WEP certificate.' } : r;
}

/** The trust above plus the COS WEP CA kept on the server (wep_ca), so recorders COS signs itself are accepted too.
    Each extra certificate goes through the same checks; a bad one is skipped, never trusted. */
export async function wepTrustAll(readEnv: (name: string) => string | undefined, extraPems: string[] = []): Promise<{ trust: WepTrust | null; reason: string }> {
  const base = await wepTrustOrBuiltIn(readEnv);
  if (!base.trust) return base;
  const pems = [...base.trust.pems], fingerprints = [...base.trust.fingerprints];
  for (const p of extraPems.slice(0, 3)) {
    const r = await wepTrust(n => n === WEP_TRUST_NAMES.pem ? p : undefined);
    for (const [i, f] of (r.trust?.fingerprints ?? []).entries()) if (!fingerprints.includes(f)) { fingerprints.push(f); pems.push(r.trust!.pems[i]); }
  }
  return { trust: Object.freeze({ pems, fingerprints }), reason: base.reason };
}
