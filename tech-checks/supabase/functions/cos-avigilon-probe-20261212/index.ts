// One-off, read-only look at what the Sniper (Avigilon ES) units answer on their web ports. No login, no password sent.
// Cron secret only (x-camera-cron-secret). Body: {targets:[{host, checks:[{port, tls, path}]}]}
import { createClient } from "npm:@supabase/supabase-js@2";
import tls from "node:tls";
import net from "node:net";
import https from "node:https";
import { insecureRequest } from "./tls13.ts";
import { pinnedRequest } from "./pinned.ts";
import { signIn as wfSignIn, listProjects, getProject, getAny } from "./wf.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

function get(host: string, port: number, useTls: boolean, path: string): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const t0 = Date.now(); let buf = ""; let done = false; let cert: unknown = null;
    const finish = (extra: Record<string, unknown>) => {
      if (done) return; done = true; try { sock.destroy(); } catch { /* */ }
      const head = buf.split("\r\n\r\n")[0] || "";
      const lines = head.split("\r\n");
      const hdr = (k: string) => (lines.find((l) => l.toLowerCase().startsWith(k + ":")) || "").slice(k.length + 1).trim();
      resolve({ port, tls: useTls, path, ms: Date.now() - t0, status: lines[0] || null, server: hdr("server") || null,
        ctype: hdr("content-type") || null, location: hdr("location") || null, wwwAuth: hdr("www-authenticate") || null,
        body: buf.split("\r\n\r\n").slice(1).join("\r\n\r\n").slice(0, 400), cert, ...extra });
    };
    const req = `GET ${path} HTTP/1.1\r\nHost: ${host}:${port}\r\nUser-Agent: COS\r\nAccept: */*\r\nConnection: close\r\n\r\n`;
    const sock: any = useTls
      ? tls.connect({ host, port, rejectUnauthorized: false, minVersion: 'TLSv1.2' } as any, () => {
          try { const c = sock.getPeerCertificate(); cert = c ? { subject: c.subject, issuer: c.issuer, valid_to: c.valid_to } : null; } catch { /* */ }
          sock.write(req);
        })
      : net.connect({ host, port }, () => sock.write(req));
    sock.setEncoding?.("latin1");
    sock.on("data", (d: string) => { buf += d; if (buf.length > 6000) finish({}); });
    sock.on("end", () => finish({}));
    sock.on("close", () => finish({}));
    sock.on("error", (e: Error) => finish({ error: String(e?.message || e).slice(0, 200) }));
    setTimeout(() => finish({ error: "timeout" }), 9000);
  });
}

Deno.serve(async (req) => {
  const secret = req.headers.get("x-camera-cron-secret");
  if (!secret) return new Response("no", { status: 401 });
  const { data: ok } = await db.rpc("verify_camera_health_cron_secret", { candidate: secret });
  if (ok !== true) return new Response("no", { status: 401 });
  const body = await req.json().catch(() => ({}));
  const out: unknown[] = [];
  for (const t of (body.targets ?? []).slice(0, 6)) {
    const host = String(t.host || "");
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) continue;
    const checks = await Promise.all((t.checks ?? []).slice(0, 12).map((c: any) => get(host, Number(c.port), !!c.tls, String(c.path || "/"))));
    out.push({ host, checks });
  }
  // also: what Deno's own TLS says about the certificate (it refuses self-signed, but names why)
  const fx: unknown[] = [];
  for (const u of (body.fetch ?? []).slice(0, 6)) {
    try { const r = await fetch(String(u), { signal: AbortSignal.timeout(8000) }); fx.push({ u, status: r.status, server: r.headers.get('server'), body: (await r.text()).slice(0, 300) }); }
    catch (e) { fx.push({ u, error: String((e as Error)?.message || e).slice(0, 300) }); }
  }
  const hx: unknown[] = [];
  for (const u of (body.https ?? []).slice(0, 6)) {
    hx.push(await new Promise((res) => {
      const t = setTimeout(() => res({ u, error: 'timeout' }), 9000);
      try {
        const r = https.get(String(u), { rejectUnauthorized: false, headers: { 'User-Agent': 'COS' } } as any, (resp: any) => {
          let b = ''; resp.setEncoding('latin1'); resp.on('data', (d: string) => { if (b.length < 3000) b += d; });
          resp.on('end', () => { clearTimeout(t); res({ u, status: resp.statusCode, headers: resp.headers, body: b.slice(0, 1500) }); });
        });
        r.on('error', (e: Error) => { clearTimeout(t); res({ u, error: String(e?.message || e).slice(0, 300) }); });
      } catch (e) { clearTimeout(t); res({ u, error: String((e as Error)?.message || e) }); }
    }));
  }
  const gx: unknown[] = [];
  for (const g of (body.tls13 ?? []).slice(0, 8)) {
    const host = String(g.host || ''); if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) continue;
    const r = await insecureRequest(host, Number(g.port || 443), 'GET', String(g.path || '/'));
    gx.push({ host, port: g.port, path: g.path, status: r.status, headers: r.headers, body: new TextDecoder('latin1').decode(r.body.subarray(0, Number(g.max || 2500))), bytes: r.body.length, error: r.error, ms: r.ms });
  }
  const px: unknown[] = [];
  for (const g of (body.pinned ?? []).slice(0, 8)) {
    const host = String(g.host || ''); if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) continue;
    const r = await pinnedRequest(host, Number(g.port || 443), 'GET', String(g.path || '/'));
    px.push({ host, port: g.port, path: g.path, cn: r.cn, status: r.status, headers: r.headers, body: new TextDecoder('latin1').decode(r.body.subarray(0, Number(g.max || 2500))), bytes: r.body.length, error: r.error, ms: r.ms });
  }
  let wfx: unknown = undefined;
  if (body.watchful) {
    const w = body.watchful;
    try {
      const token = await wfSignIn(String(w.email || ''), String(w.password || ''));
      if (w.path) wfx = await getAny(token, String(w.path));
      else if (w.project) wfx = await getProject(token, String(w.project));
      else { const list = await listProjects(token); const find = String(w.find || '').toLowerCase();
        wfx = { count: list.length, rows: find ? list.filter((r: any) => r.name.toLowerCase().includes(find)) : list.slice(0, 60) }; }
    } catch (e) { wfx = { error: String((e as Error)?.message || e).slice(0, 300) }; }
  }
  return Response.json({ ok: true, out, fx, hx, gx, px, wfx });
});
