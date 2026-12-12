// HTTPS to a unit that uses its own self-made certificate: read that certificate first (node:tls hands it over
// without checking), then open Deno's own TLS trusting only that one certificate, under the name it was made for.
import tls from "node:tls";

export function peerCert(host: string, port: number): Promise<{ pem: string | null; cn: string | null; error?: string }> {
  return new Promise((resolve) => {
    let done = false; const fin = (v: any) => { if (!done) { done = true; try { s.destroy(); } catch { /* */ } resolve(v); } };
    const s: any = tls.connect({ host, port, rejectUnauthorized: false } as any, () => {
      try {
        const c = s.getPeerCertificate(true);
        const raw: Uint8Array | undefined = c?.raw;
        const b64 = raw ? btoa(String.fromCharCode(...raw)) : null;
        const pem = b64 ? "-----BEGIN CERTIFICATE-----\n" + b64.match(/.{1,64}/g)!.join("\n") + "\n-----END CERTIFICATE-----\n" : null;
        const cn = c?.subject?.CN ?? (typeof c?.subject === "string" ? c.subject : null);
        fin({ pem, cn });
      } catch (e) { fin({ pem: null, cn: null, error: String((e as Error)?.message || e) }); }
    });
    s.on("error", (e: Error) => fin({ pem: null, cn: null, error: String(e?.message || e) }));
    setTimeout(() => fin({ pem: null, cn: null, error: "timeout" }), 9000);
  });
}

export async function pinnedRequest(host: string, port: number, method: string, path: string, headers: Record<string, string> = {}, body = "", maxBytes = 1_000_000) {
  const t0 = Date.now();
  const pc = await peerCert(host, port);
  if (!pc.pem) return { status: null, headers: {}, body: new Uint8Array(0), error: "no certificate: " + (pc.error || ""), cn: pc.cn, ms: Date.now() - t0 };
  const tcp = await Deno.connect({ hostname: host, port });
  try {
    const conn = await Deno.startTls(tcp, { hostname: pc.cn || "localhost", caCerts: [pc.pem] });
    const enc = new TextEncoder();
    const h: Record<string, string> = { Host: host + ":" + port, "User-Agent": "COS", Accept: "*/*", Connection: "close", ...headers };
    const b = enc.encode(body); if (b.length) h["Content-Length"] = String(b.length);
    await conn.write(enc.encode(`${method} ${path} HTTP/1.1\r\n` + Object.entries(h).map(([k, v]) => `${k}: ${v}`).join("\r\n") + "\r\n\r\n"));
    if (b.length) await conn.write(b);
    const parts: Uint8Array[] = []; let total = 0; const buf = new Uint8Array(65536);
    const deadline = Date.now() + 15000;
    while (total < maxBytes && Date.now() < deadline) {
      const n = await Promise.race([conn.read(buf), new Promise<null>((r) => setTimeout(() => r(null), 8000))]).catch(() => null);
      if (!n) break; parts.push(buf.slice(0, n)); total += n;
    }
    try { conn.close(); } catch { /* */ }
    const raw = new Uint8Array(total); let o = 0; for (const p of parts) { raw.set(p, o); o += p.length; }
    const latin = new TextDecoder("latin1").decode(raw); const sep = latin.indexOf("\r\n\r\n");
    const lines = (sep >= 0 ? latin.slice(0, sep) : latin).split("\r\n"); const hd: Record<string, string> = {};
    for (const l of lines.slice(1)) { const i = l.indexOf(":"); if (i > 0) hd[l.slice(0, i).toLowerCase()] = l.slice(i + 1).trim(); }
    return { status: lines[0] || null, headers: hd, body: sep >= 0 ? raw.subarray(sep + 4) : new Uint8Array(0), error: null as string | null, cn: pc.cn, ms: Date.now() - t0 };
  } catch (e) {
    try { tcp.close(); } catch { /* */ }
    return { status: null, headers: {}, body: new Uint8Array(0), error: String((e as Error)?.message || e).slice(0, 300), cn: pc.cn, ms: Date.now() - t0 };
  }
}
