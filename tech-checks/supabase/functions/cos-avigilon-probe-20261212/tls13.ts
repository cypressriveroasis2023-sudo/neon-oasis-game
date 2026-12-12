// HTTPS (TLS 1.3) over raw TCP with subtls, accepting the unit's own self-made certificate.
import { startTls } from "./subtls.js";

export async function insecureRequest(host: string, port: number, method: string, path: string, headers: Record<string, string> = {}, body: string | Uint8Array = "", timeoutMs = 20000, maxBytes = 2_000_000) {
  const t0 = Date.now();
  const conn = await Deno.connect({ hostname: host, port });
  const timer = setTimeout(() => { try { conn.close(); } catch { /* */ } }, timeoutMs);
  let pending = new Uint8Array(0);
  const networkRead = async (n: number) => {
    while (pending.length < n) {
      const b = new Uint8Array(65536); const got = await conn.read(b);
      if (got === null) return undefined;
      const m = new Uint8Array(pending.length + got); m.set(pending); m.set(b.subarray(0, got), pending.length); pending = m;
    }
    const out = pending.slice(0, n); pending = pending.slice(n); return out;
  };
  const networkWrite = (d: Uint8Array) => { conn.write(d).catch(() => {}); };
  try {
    const { read, write } = await startTls("localhost", "", networkRead, networkWrite, { useSNI: false, requireServerTlsExtKeyUsage: false, requireDigitalSigKeyUsage: false });
    const enc = new TextEncoder();
    const bodyBytes = typeof body === "string" ? enc.encode(body) : body;
    const h: Record<string, string> = { Host: host, "User-Agent": "COS", Accept: "*/*", Connection: "close", ...headers };
    if (bodyBytes.length) h["Content-Length"] = String(bodyBytes.length);
    const head = enc.encode(`${method} ${path} HTTP/1.1\r\n` + Object.entries(h).map(([k, v]) => `${k}: ${v}`).join("\r\n") + "\r\n\r\n");
    const all = new Uint8Array(head.length + bodyBytes.length); all.set(head); all.set(bodyBytes, head.length);
    await write(all);
    const parts: Uint8Array[] = []; let total = 0;
    while (total < maxBytes) { const d = await read().catch(() => undefined); if (!d) break; parts.push(d); total += d.length; }
    const raw = new Uint8Array(total); let o = 0; for (const p of parts) { raw.set(p, o); o += p.length; }
    const latin = new TextDecoder("latin1").decode(raw);
    const sep = latin.indexOf("\r\n\r\n");
    const lines = (sep >= 0 ? latin.slice(0, sep) : latin).split("\r\n");
    const hdrs: Record<string, string> = {};
    for (const l of lines.slice(1)) { const i = l.indexOf(":"); if (i > 0) { const k = l.slice(0, i).toLowerCase(); hdrs[k] = hdrs[k] ? hdrs[k] + "\n" + l.slice(i + 1).trim() : l.slice(i + 1).trim(); } }
    return { status: lines[0] || null, headers: hdrs, body: sep >= 0 ? raw.subarray(sep + 4) : new Uint8Array(0), error: null as string | null, ms: Date.now() - t0 };
  } catch (e) {
    return { status: null, headers: {}, body: new Uint8Array(0), error: String((e as Error)?.message || e).slice(0, 300), ms: Date.now() - t0 };
  } finally { clearTimeout(timer); try { conn.close(); } catch { /* */ } }
}
