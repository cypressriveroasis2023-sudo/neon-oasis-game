// incident-review — READ-ONLY look at recorded video on a COS camera for an incident.
// 2026-12-11, James Martin: "use COS to get into the cameras and use supabase for the login"
// (Clark Const IAH Laydown Yard break-ins 12/10). Uses the stored camera login
// (get_camera_playback_secrets) server-side only; never returns it.
// Modes: search -> recording segments on the SD card for time windows
//        sdp    -> RTSP DESCRIBE of the replay stream
//        frames -> first keyframe of the recording at each time (RTSP replay), saved privately
// No camera setting is ever written: only login PUT, GET DeviceInfo, GET RecordSearch, RTSP replay.
import { crypto } from "jsr:@std/crypto@1";
import { createClient } from "npm:@supabase/supabase-js@2";

const LOGIN = "/LAPI/V1.0/System/Security/Login";
const INFO = "/LAPI/V1.0/System/DeviceInfo";
const SEARCH = "/LAPI/V1.0/Channel/0/Media/Video/Streams/0/Records";
const CAM_PORTS = [1400, 1500, 1600, 1700, 80];
const TIMEOUT = 15_000;

function guarded(host: string): typeof fetch {
  const real = globalThis.fetch;
  const allowed: [string, string][] = [["PUT", LOGIN], ["GET", INFO], ["GET", SEARCH]];
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === "string" ? input : input.url);
    const m = String(init?.method ?? "GET").toUpperCase();
    if (u.protocol !== "http:" || u.hostname !== host || !CAM_PORTS.includes(Number(u.port || 80)) ||
      !allowed.some(([am, ap]) => am === m && ap === u.pathname)) return Promise.reject(new Error(`blocked: ${m} ${u.pathname}`));
    return real(input, init);
  }) as typeof fetch;
}
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const md5 = async (s: string) => hex(await crypto.subtle.digest("MD5", new TextEncoder().encode(s)));
const env = (j: any) => (j && typeof j === "object" && j.Response) ? j.Response : j;
function prm(ch: string) { const g = (k: string) => (ch.match(new RegExp(`${k}="?([^\",]+)"?`, "i")) || [])[1] || ""; return { realm: g("realm"), nonce: g("nonce"), qop: g("qop"), opaque: g("opaque") }; }
type S = { f: typeof fetch; base: string; ch: string; nc: number; u: string; p: string; key: string };
async function dig(s: { ch: string; nc: number; u: string; p: string }, method: string, uri: string) {
  s.nc++; const p = prm(s.ch); const nc = s.nc.toString(16).padStart(8, "0");
  const cn = hex(globalThis.crypto.getRandomValues(new Uint8Array(8)).buffer);
  const ha1 = await md5(`${s.u}:${p.realm}:${s.p}`), ha2 = await md5(`${method}:${uri}`);
  const q = p.qop.split(",")[0];
  const r = q ? await md5(`${ha1}:${p.nonce}:${nc}:${cn}:${q}:${ha2}`) : await md5(`${ha1}:${p.nonce}:${ha2}`);
  let h = `Digest username="${s.u}", realm="${p.realm}", nonce="${p.nonce}", uri="${uri}", response="${r}"`;
  if (q) h += `, qop=${q}, nc=${nc}, cnonce="${cn}"`; if (p.opaque) h += `, opaque="${p.opaque}"`; return h;
}
async function login(f: typeof fetch, host: string, port: number, u: string, p: string): Promise<S> {
  const base = `http://${host}:${port}`; const body = JSON.stringify({ UserName: u, Password: "" });
  const a = await f(base + LOGIN, { method: "PUT", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(TIMEOUT) });
  const ch = a.headers.get("www-authenticate") || ""; await a.text().catch(() => "");
  if (a.status !== 401 || !ch) throw new Error(`no digest challenge (HTTP ${a.status})`);
  const s: S = { f, base, ch, nc: 0, u, p, key: "" };
  const b = await f(base + LOGIN, { method: "PUT", headers: { "content-type": "application/json", authorization: await dig(s, "PUT", LOGIN) }, body, signal: AbortSignal.timeout(TIMEOUT) });
  const j = env(await b.json().catch(() => ({})));
  const key = [j?.Data?.ServerString, j?.ServerString].find((v: any) => typeof v === "string" && v.length >= 8) ?? "";
  if (!b.ok || j?.ResponseCode !== 0 || !key) throw new Error("login refused; not retried");
  s.key = key; return s;
}
async function get(s: S, path: string, q = "") {
  const uri = `${path}?${q ? q + "&" : ""}randomKey=${encodeURIComponent(s.key)}`;
  const r = await s.f(s.base + uri, { headers: { accept: "application/json", authorization: await dig(s, "GET", uri) }, signal: AbortSignal.timeout(TIMEOUT) });
  const t = await r.text().catch(() => ""); let j: any = null; try { j = env(JSON.parse(t)); } catch { /* */ }
  return { http: r.status, json: j, text: j ? undefined : t.slice(0, 500) };
}
async function rtspDescribe(host: string, port: number, path: string, u: string, p: string) {
  const conn = await Deno.connect({ hostname: host, port });
  const enc = new TextEncoder(), dec = new TextDecoder();
  const url = `rtsp://${host}:${port}${path}`;
  const readResp = async () => {
    let buf = ""; const chunk = new Uint8Array(65536); const t0 = Date.now();
    while (Date.now() - t0 < TIMEOUT) {
      const n = await conn.read(chunk); if (n === null) break; buf += dec.decode(chunk.subarray(0, n));
      const he = buf.indexOf("\r\n\r\n"); if (he >= 0) { const cl = Number((buf.match(/content-length:\s*(\d+)/i) || [])[1] || 0); if (buf.length >= he + 4 + cl) return buf; }
    }
    return buf;
  };
  try {
    await conn.write(enc.encode(`DESCRIBE ${url} RTSP/1.0\r\nCSeq: 1\r\nAccept: application/sdp\r\nUser-Agent: COS\r\n\r\n`));
    let r = await readResp();
    const ch = (r.match(/WWW-Authenticate:\s*(Digest[^\r\n]+)/i) || [])[1];
    if (ch) {
      const s = { ch, nc: 0, u, p };
      await conn.write(enc.encode(`DESCRIBE ${url} RTSP/1.0\r\nCSeq: 2\r\nAccept: application/sdp\r\nUser-Agent: COS\r\nAuthorization: ${await dig(s, "DESCRIBE", url)}\r\n\r\n`));
      r = await readResp();
    }
    return r.slice(0, 3000);
  } finally { try { conn.close(); } catch { /* */ } }
}
// ---- frames mode: RTSP replay (read-only), grab first keyframe at each time ----
function b64d(s: string) { return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }
function cat(parts: Uint8Array[]) { const n = parts.reduce((a, p) => a + p.length, 0); const o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; }
const SC = new Uint8Array([0, 0, 0, 1]);
async function grabKeyframe(host: string, port: number, t: number, u: string, p: string, variant = "a", rangeMode = "npt", onvif = false, replayPath = ""): Promise<Uint8Array> {
  const req = onvif ? "Require: onvif-replay\r\n" : "";
  const conn = await Deno.connect({ hostname: host, port });
  const enc = new TextEncoder(), dec = new TextDecoder("latin1");
  let buf = new Uint8Array(0); let cseq = 0; let auth: { ch: string; nc: number; u: string; p: string } | null = null; let session = "";
  const deadline = Date.now() + 25_000;
  const fill = async () => { const c = new Uint8Array(262144); const n = await conn.read(c); if (n === null) throw new Error("camera closed the stream"); buf = cat([buf, c.subarray(0, n)]); };
  const readResp = async (): Promise<{ head: string; body: string }> => {
    while (Date.now() < deadline) {
      // skip interleaved packets
      while (buf.length >= 4 && buf[0] === 0x24) { const len = (buf[2] << 8) | buf[3]; if (buf.length < 4 + len) break; buf = buf.subarray(4 + len); }
      const s = dec.decode(buf); const he = s.indexOf("\r\n\r\n");
      if (buf[0] !== 0x24 && he >= 0) { const cl = Number((s.match(/content-length:\s*(\d+)/i) || [])[1] || 0); if (buf.length >= he + 4 + cl) { const head = s.slice(0, he), body = s.slice(he + 4, he + 4 + cl); buf = buf.subarray(he + 4 + cl); return { head, body }; } }
      await fill();
    }
    throw new Error("rtsp timeout");
  };
  const send = async (method: string, url: string, extra = "") => {
    for (let k = 0; k < 2; k++) {
      cseq++;
      let h = `${method} ${url} RTSP/1.0\r\nCSeq: ${cseq}\r\nUser-Agent: COS\r\n${session ? `Session: ${session}\r\n` : ""}${extra}`;
      if (auth) h += `Authorization: ${await dig(auth, method, url)}\r\n`;
      await conn.write(enc.encode(h + "\r\n"));
      const r = await readResp();
      const code = Number(r.head.split(" ")[1]);
      const ch = (r.head.match(/WWW-Authenticate:\s*(Digest[^\r\n]+)/i) || [])[1];
      if (code === 401 && ch && k === 0) { auth = { ch, nc: 0, u, p }; continue; }
      if (code !== 200) throw new Error(`${method} -> ${code}`);
      return r;
    }
    throw new Error(`${method} auth failed`);
  };
  try {
    const base = variant === "r" ? `rtsp://${host}:${port}${replayPath}` : variant === "e" ? `rtsp://${host}:${port}/media/video1` : `rtsp://${host}:${port}/c1/b${t}/e${t + 8}/replay/`;
    const d = await send("DESCRIBE", base, "Accept: application/sdp\r\n");
    const sps = (d.body.match(/sprop-parameter-sets=([^,;\r\n]+),([^;\r\n]+)/) || []);
    const ctl = (d.body.split("m=video")[1] || "").match(/a=control:(\S+)/)?.[1] || "trackID=1";
    const cb = ((d.head.match(/Content-Base:\s*(\S+)/i) || [])[1] || base);
    const livePath = ctl.startsWith("rtsp://") ? new URL(ctl.replace("rtsp://", "http://")).pathname : ctl;
    const setupUrl = variant === "r" ? (ctl.startsWith("rtsp://") ? `rtsp://${host}:${port}` + new URL(ctl.replace("rtsp://", "http://")).pathname + new URL(ctl.replace("rtsp://", "http://")).search : cb.replace(/\/?$/, "/") + ctl) : variant === "e" ? `rtsp://${host}:${port}/media/video1/video` : variant === "a" ? cb : variant === "b" ? cb + "trackID=1" : variant === "c" ? cb + "video" : variant === "d" ? cb.replace(/\/$/, "") + livePath : `rtsp://${host}:${port}${livePath}`;
    const s = await send("SETUP", setupUrl, "Transport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n" + req);
    session = ((s.head.match(/Session:\s*([^;\r\n]+)/i) || [])[1] || "").trim();
    const iso = new Date(t * 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    const rng = rangeMode === "clock" ? `Range: clock=${iso}-\r\n` : rangeMode === "none" ? "" : "Range: npt=0.000-\r\n";
    const pr = await send("PLAY", variant === "e" ? `rtsp://${host}:${port}/media/video1` : (variant === "r" ? cb : rangeMode === "clock" ? cb : base), rng + req + (onvif ? "Rate-Control: no\r\n" : ""));
    const nals: Uint8Array[] = []; let fu: Uint8Array[] = []; let gotIdr = false; let started = false; let bytes = 0;
    const params: Uint8Array[] = sps.length ? [b64d(sps[1]), b64d(sps[2])] : [];
    while (Date.now() < deadline && bytes < 6_000_000) {
      if (buf.length < 4) { await fill(); continue; }
      if (buf[0] !== 0x24) { const s2 = dec.decode(buf.subarray(0, Math.min(buf.length, 2000))); const he = s2.indexOf("\r\n\r\n"); if (he < 0) { await fill(); continue; } const cl = Number((s2.match(/content-length:\s*(\d+)/i) || [])[1] || 0); buf = buf.subarray(he + 4 + cl); continue; }
      const ch = buf[1], len = (buf[2] << 8) | buf[3];
      if (buf.length < 4 + len) { await fill(); continue; }
      const pkt = buf.subarray(4, 4 + len); buf = buf.subarray(4 + len); bytes += len;
      if (ch !== 0 || pkt.length < 13) continue;
      const cc = pkt[0] & 0x0f, ext = (pkt[0] & 0x10) !== 0, marker = (pkt[1] & 0x80) !== 0;
      let off = 12 + cc * 4; if (ext) off += 4 + (((pkt[off + 2] << 8) | pkt[off + 3]) * 4);
      const pl = pkt.subarray(off); if (!pl.length) continue;
      const type = pl[0] & 0x1f;
      const push = (n: Uint8Array) => { const nt = n[0] & 0x1f; if (nt === 7 || nt === 8) params.push(n); if (nt === 5) { started = true; gotIdr = true; } if (started) nals.push(n); };
      if (type >= 1 && type <= 23) push(pl.slice());
      else if (type === 24) { let i = 1; while (i + 2 < pl.length) { const l = (pl[i] << 8) | pl[i + 1]; push(pl.slice(i + 2, i + 2 + l)); i += 2 + l; } }
      else if (type === 28) { const s0 = (pl[1] & 0x80) !== 0, e0 = (pl[1] & 0x40) !== 0; if (s0) fu = [new Uint8Array([(pl[0] & 0xe0) | (pl[1] & 0x1f)])]; fu.push(pl.slice(2)); if (e0 && fu.length) { push(cat(fu)); fu = []; } }
      if (gotIdr && marker) break;
    }
    if (!gotIdr) throw new Error("no keyframe found in recording at this time");
    const out: Uint8Array[] = []; const seen = new Set<string>();
    for (const pz of params) { const k = String(pz[0] & 0x1f) + pz.length; if (seen.has(k)) continue; seen.add(k); out.push(SC, pz); }
    for (const n of nals) out.push(SC, n);
    try { await send("TEARDOWN", base); } catch { /* */ }
    const res = cat(out); (res as any).play = pr.head.replace(/\r\n/g, " | ").slice(0, 400); (res as any).setup = setupUrl.replace(/rtsp:\/\/[^/]+/, ""); return res;
  } finally { try { conn.close(); } catch { /* */ } }
}


// ---- ONVIF read-only (Get* actions only) ----
async function onvifCall(host: string, port: number, path: string, action: string, inner: string, u: string, p: string) {
  if (!/^Get[A-Za-z]+$/.test(action)) throw new Error("only Get actions allowed");
  if (!/^\/onvif\/[A-Za-z_]+$/.test(path)) throw new Error("bad onvif path");
  if (!new RegExp(`^<(tds|trc|tse|trp):${action}[ />]`).test(inner)) throw new Error("body must be the named Get action");
  const nonceB = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const created = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const sha = new Uint8Array(await crypto.subtle.digest("SHA-1", cat([nonceB, new TextEncoder().encode(created + p)])));
  const b64 = (a: Uint8Array) => btoa(String.fromCharCode(...a));
  const sec = `<wsse:Security s:mustUnderstand="1" xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd"><wsse:UsernameToken><wsse:Username>${u}</wsse:Username><wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">${b64(sha)}</wsse:Password><wsse:Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">${b64(nonceB)}</wsse:Nonce><wsu:Created>${created}</wsu:Created></wsse:UsernameToken></wsse:Security>`;
  const env = `<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:tds="http://www.onvif.org/ver10/device/wsdl" xmlns:trc="http://www.onvif.org/ver10/recording/wsdl" xmlns:tse="http://www.onvif.org/ver10/search/wsdl" xmlns:trp="http://www.onvif.org/ver10/replay/wsdl" xmlns:tt="http://www.onvif.org/ver10/schema"><s:Header>${sec}</s:Header><s:Body>${inner}</s:Body></s:Envelope>`;
  const r = await fetch(`http://${host}:${port}${path}`, { method: "POST", headers: { "content-type": "application/soap+xml; charset=utf-8" }, body: env, signal: AbortSignal.timeout(TIMEOUT) });
  const t = await r.text();
  return { http: r.status, xml: t.replace(/<wsse:Password[^<]*<\/wsse:Password>/g, "").slice(0, 6000) };
}

const BUCKET = "incident-review";
async function ensureBucket(db: any) {
  const { data } = await db.storage.getBucket(BUCKET);
  if (!data) await db.storage.createBucket(BUCKET, { public: false, fileSizeLimit: 8 * 1024 * 1024 });
}
function camAddr(d: any) {
  const host = String(d.source_metadata?.publicIp || d.public_ip || "").replace("/32", "");
  const port = Number(String(d.source_metadata?.localIp ?? "").split(".").pop()) * 100;
  if (!CAM_PORTS.includes(port)) throw new Error(`no web port for local ip ${d.source_metadata?.localIp}`);
  return { host, port };
}

Deno.serve(async (req: Request) => {
  const reply = (st: number, b: unknown) => new Response(JSON.stringify(b, null, 1), { status: st, headers: { "content-type": "application/json" } });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: ok } = await db.rpc("verify_camera_health_cron_secret", { candidate: req.headers.get("x-camera-cron-secret") ?? "" });
  if (ok !== true) return reply(403, { ok: false, error: "caller not recognised" });
  const body = await req.json().catch(() => ({})) as any;
  const mode = String(body?.mode ?? "search");
  const ids: number[] = (Array.isArray(body?.camera_device_ids) ? body.camera_device_ids : []).map(Number).filter((n: number) => n > 0).slice(0, 8);
  const { data: cred } = await db.rpc("get_camera_playback_secrets");
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if (!c0?.username) return reply(500, { ok: false, error: "no stored camera login" });
  const { data: devs } = await db.from("camera_devices").select("id, unit_key, device_name, device_serial, public_ip, source_metadata").in("id", ids);

  if (mode === "frames") {
    await ensureBucket(db);
    const times: number[] = (Array.isArray(body?.times) ? body.times : []).map(Number).filter((n: number) => n > 1.7e9).slice(0, 40);
    const jobs: { d: any; t: number }[] = [];
    for (const id of ids) { const d = (devs ?? []).find((x: any) => x.id === id); if (d) for (const t of times) jobs.push({ d, t }); }
    const results: any[] = []; let i = 0; const t0 = Date.now();
    const worker = async () => {
      while (i < jobs.length) {
        const { d, t } = jobs[i++]; const out: any = { camera: d.device_name, t };
        results.push(out);
        if (Date.now() - t0 > 100_000) { out.error = "skipped: time budget"; continue; }
        try {
          const { host, port } = camAddr(d);
          const path0 = `${String(body.case ?? "case")}/${d.device_name}/${t}${body.variant ? "_" + body.variant : ""}${body.range ? "_" + body.range : ""}${body.onvif ? "_o" : ""}.h264`;
          const { data: have } = await db.storage.from(BUCKET).list(path0.split("/").slice(0, -1).join("/"), { search: path0.split("/").pop() });
          if (have?.some((f: any) => f.name === path0.split("/").pop())) { const { data: s0 } = await db.storage.from(BUCKET).createSignedUrl(path0, 7200); out.url = s0?.signedUrl; out.cached = true; continue; }
          const bytes = await grabKeyframe(host, port + 54, t, c0.username, c0.password, String(body.variant ?? "a"), String(body.range ?? "npt"), body.onvif === true, String(body.replay_path ?? ""));
          const path = `${String(body.case ?? "case")}/${d.device_name}/${t}${body.variant ? "_" + body.variant : ""}${body.range ? "_" + body.range : ""}${body.onvif ? "_o" : ""}.h264`;
          const { error } = await db.storage.from(BUCKET).upload(path, new Blob([bytes]), { contentType: "application/octet-stream", upsert: true });
          if (error) throw new Error("upload: " + error.message);
          const { data: s } = await db.storage.from(BUCKET).createSignedUrl(path, 7200);
          out.bytes = bytes.length; out.url = s?.signedUrl; out.play = (bytes as any).play; out.setup = (bytes as any).setup;
        } catch (e) { out.error = String((e as any)?.message || e).slice(0, 200); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, Math.max(1, Number(body.workers ?? 2))) }, () => worker()));
    results.sort((a, b) => (a.camera + a.t).localeCompare(b.camera + b.t));
    return reply(200, { ok: true, mode, results });
  }

  const results: any[] = [];
  for (const id of ids) {
    const d = (devs ?? []).find((x: any) => x.id === id);
    const out: any = { camera_device_id: id, unit: d?.unit_key, camera: d?.device_name };
    results.push(out);
    try {
      if (!d) throw new Error("not in COS");
      const { host, port } = camAddr(d);
      out.address = `${host}:${port}`;
      if (mode === "onvif") { out.calls = []; for (const c of (Array.isArray(body?.calls) ? body.calls : []).slice(0, 6)) { try { out.calls.push({ action: c.action, ...(await onvifCall(host, port, String(c.path), String(c.action), String(c.inner), c0.username, c0.password)) }); } catch (e) { out.calls.push({ action: c.action, error: String((e as any)?.message || e) }); } } continue; }
      if (mode === "sdp") { out.sdp = await rtspDescribe(host, port + 54, `/c1/b${Number(body.begin)}/e${Number(body.end)}/replay/`, c0.username, c0.password); continue; }
      const s = await login(guarded(host), host, port, c0.username, c0.password);
      const info = await get(s, INFO);
      out.serial_ok = String(info.json?.Data?.SerialNumber ?? "").trim() === String(d.device_serial ?? "").trim();
      out.windows = [];
      for (const w of (Array.isArray(body?.windows) ? body.windows : [])) {
        const r = await get(s, SEARCH, `Begin=${Number(w.begin)}&End=${Number(w.end)}`);
        out.windows.push({ begin: w.begin, end: w.end, http: r.http, data: r.json?.Data ?? r.json ?? r.text });
      }
    } catch (e) { out.error = String((e as any)?.message || e).slice(0, 300); }
  }
  return reply(200, { ok: true, mode, results });
});
