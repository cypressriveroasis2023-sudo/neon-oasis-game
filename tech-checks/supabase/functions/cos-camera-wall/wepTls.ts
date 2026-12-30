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
