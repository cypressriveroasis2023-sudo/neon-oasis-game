// Live picture for the video wall: RTSP DESCRIBE/SETUP/PLAY/TEARDOWN on the camera's live sub stream, keep the first key
// frame only, and wrap it as a one-frame MP4 the browser shows as a still. From the Camera Desk's clip.ts. Read-only.
import { crypto } from "jsr:@std/crypto@1";
import { Muxer, ArrayBufferTarget } from "npm:mp4-muxer@5";

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const md5 = async (s: string) => hex(await crypto.subtle.digest("MD5", new TextEncoder().encode(s)));
function prm(ch: string) { const g = (k: string) => (ch.match(new RegExp(`${k}="?([^",]+)"?`, "i")) || [])[1] || ""; return { realm: g("realm"), nonce: g("nonce"), qop: g("qop"), opaque: g("opaque") }; }
async function dig(s: { ch: string; nc: number; u: string; p: string }, method: string, uri: string) {
  s.nc++; const p = prm(s.ch); const nc = s.nc.toString(16).padStart(8, "0");
  const cn = hex(globalThis.crypto.getRandomValues(new Uint8Array(8)).buffer);
  const ha1 = await md5(`${s.u}:${p.realm}:${s.p}`), ha2 = await md5(`${method}:${uri}`);
  const q = p.qop.split(",")[0];
  const r = q ? await md5(`${ha1}:${p.nonce}:${nc}:${cn}:${q}:${ha2}`) : await md5(`${ha1}:${p.nonce}:${ha2}`);
  let h = `Digest username="${s.u}", realm="${p.realm}", nonce="${p.nonce}", uri="${uri}", response="${r}"`;
  if (q) h += `, qop=${q}, nc=${nc}, cnonce="${cn}"`; if (p.opaque) h += `, opaque="${p.opaque}"`; return h;
}
function cat(parts: Uint8Array[]) { const n = parts.reduce((a, p) => a + p.length, 0); const o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; }
const b64d = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

type AU = { ts: number; nals: Uint8Array[]; key: boolean };

/** opts.tunnel: reach the camera through its web port instead (RTSP over HTTP: the camera's own GET/POST tunnel), for a
 *  unit whose router forwards the web port but not the video port (15 Dec 2026: SS018_1, SS263_2). Read-only as before.
 *  opts.waitMs: how long to wait for the camera's next bytes (default 8 s). */
export async function pullClip(host: string, port: number, replayPath: string, t: number, seconds: number, u: string, p: string, fast: boolean, budgetMs: number, opts: { tunnel?: boolean; waitMs?: number } = {}) {
  const enc = new TextEncoder(), dec = new TextDecoder("latin1");
  const dial = async () => { let timer: number | undefined;
    return await Promise.race([Deno.connect({ hostname: host, port }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("connect timed out")), 8000); })]).finally(() => clearTimeout(timer)); };
  const conn = await dial();
  let out: Deno.Conn = conn;   // where requests go: the same connection, or the tunnel's POST side
  let buf = new Uint8Array(0); let cseq = 0; let auth: any = null; let session = "";
  const t0 = Date.now(); const deadline = t0 + budgetMs; const waitMs = opts.waitMs ?? 8000;
  const fill = async () => {
    const c = new Uint8Array(524288);
    const left = deadline - Date.now(); if (left <= 0) throw new Error("time budget");
    const n = await Promise.race([conn.read(c), new Promise<null | "to">((r) => setTimeout(() => r("to"), Math.min(waitMs, left)))]);
    if (n === "to") throw new Error("camera stopped sending");
    if (n === null) throw new Error("camera closed the stream");
    buf = buf.length ? cat([buf, c.subarray(0, n as number)]) : c.slice(0, n as number);
  };
  const put = (text: string) => out.write(enc.encode(out === conn ? text : btoa(text)));
  if (opts.tunnel) {
    const cookie = "cos" + globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 22);
    const hdr = `Host: ${host}:${port}\r\nx-sessioncookie: ${cookie}\r\nPragma: no-cache\r\nCache-Control: no-cache\r\nUser-Agent: COS\r\n`;
    await conn.write(enc.encode(`GET ${replayPath} HTTP/1.0\r\n${hdr}Accept: application/x-rtsp-tunnelled\r\n\r\n`));
    while (true) { const s0 = dec.decode(buf.subarray(0, Math.min(buf.length, 4000))); const he = s0.indexOf("\r\n\r\n");
      if (he >= 0) { if (!/^HTTP\/1\.\d 200/.test(s0) || !/x-rtsp-tunnelled/i.test(s0.slice(0, he))) { conn.close(); throw new Error("tunnel refused: " + s0.split("\r\n")[0]); } buf = buf.subarray(he + 4); break; }
      await fill(); }
    out = await dial();
    await out.write(enc.encode(`POST ${replayPath} HTTP/1.0\r\n${hdr}Content-Type: application/x-rtsp-tunnelled\r\nContent-Length: 32767\r\nExpires: Sun, 9 Jan 1972 00:00:00 GMT\r\n\r\n`));
  }
  const readResp = async () => {
    while (true) {
      while (buf.length >= 4 && buf[0] === 0x24) { const len = (buf[2] << 8) | buf[3]; if (buf.length < 4 + len) break; buf = buf.subarray(4 + len); }
      if (buf.length && buf[0] !== 0x24) {
        const s = dec.decode(buf.subarray(0, Math.min(buf.length, 4000))); const he = s.indexOf("\r\n\r\n");
        if (he >= 0) { const cl = Number((s.match(/content-length:\s*(\d+)/i) || [])[1] || 0); if (buf.length >= he + 4 + cl) { const head = s.slice(0, he); const body = dec.decode(buf.subarray(he + 4, he + 4 + cl)); buf = buf.subarray(he + 4 + cl); return { head, body }; } }
      }
      await fill();
    }
  };
  const send = async (method: string, url: string, extra = "") => {
    for (let k = 0; k < 2; k++) {
      cseq++;
      let h = `${method} ${url} RTSP/1.0\r\nCSeq: ${cseq}\r\nUser-Agent: COS\r\n${session ? `Session: ${session}\r\n` : ""}${extra}`;
      if (auth) h += `Authorization: ${await dig(auth, method, url)}\r\n`;
      await put(h + "\r\n");
      const r = await readResp();
      const code = Number(r.head.split(" ")[1]);
      const ch = (r.head.match(/WWW-Authenticate:\s*(Digest[^\r\n]+)/i) || [])[1];
      if (code === 401 && ch && k === 0) { auth = { ch, nc: 0, u, p }; continue; }
      if (code !== 200) throw new Error(`${method} -> ${code}`);
      return r;
    }
    throw new Error(`${method} auth failed`);
  };
  const aus: AU[] = []; let sps: Uint8Array | null = null, pps: Uint8Array | null = null, vps: Uint8Array | null = null; let hevc = false; let width = 1920, height = 1080; let playHead = ""; let setupHead = ""; let stopReason = "duration reached";
  try {
    const base = `rtsp://${host}:${port}${replayPath}`;
    const req = fast ? "Require: onvif-replay\r\n" : "";
    const d = await send("DESCRIBE", base, "Accept: application/sdp\r\n" + req);
    const vsec = d.body.split("m=video")[1] || "";
    hevc = /H265\/90000/i.test(vsec);
    const dims = vsec.match(/x-dimensions:(\d+),(\d+)/); if (dims) { width = Number(dims[1]); height = Number(dims[2]); }
    if (hevc) {
      const g = (k: string) => (vsec.match(new RegExp(`sprop-${k}=([^;\\s]+)`)) || [])[1];
      if (g("vps")) vps = b64d(g("vps")!); if (g("sps")) sps = b64d(g("sps")!); if (g("pps")) pps = b64d(g("pps")!);
    } else {
      const sp = vsec.match(/sprop-parameter-sets=([^,;\r\n]+),([^;\r\n]+)/);
      if (sp) { sps = b64d(sp[1]); pps = b64d(sp[2]); }
    }
    const ctl = (d.body.split("m=video")[1] || "").match(/a=control:(\S+)/)?.[1] || "trackID=1";
    const cb = ((d.head.match(/Content-Base:\s*(\S+)/i) || [])[1] || base);
    const setupUrl = ctl.startsWith("rtsp://") ? `rtsp://${host}:${port}` + new URL(ctl.replace("rtsp://", "http://")).pathname : cb.replace(/\/?$/, "/") + ctl;
    const s = await send("SETUP", setupUrl, "Transport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n" + req);
    session = ((s.head.match(/Session:\s*([^;\r\n]+)/i) || [])[1] || "").trim();
    setupHead = (s.head.match(/Transport:[^\r\n]*/i) || [""])[0].slice(0, 160);
    const iso = new Date(t * 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    const pr = await send("PLAY", cb, (t > 0 ? `Range: clock=${iso}-\r\n` : "Range: npt=0.000-\r\n") + req + (fast ? "Rate-Control: no\r\n" : ""));
    playHead = pr.head.replace(/\r\n/g, " | ").slice(0, 300);
    let cur: AU | null = null; let fu: Uint8Array[] = []; let firstTs: number | null = null; let lastRaw = -1; let wrap = 0; let started = false;
    const pushNal = (n: Uint8Array, ts: number) => {
      let key = false;
      if (hevc) {
        const nt = (n[0] >> 1) & 0x3f;
        if (nt === 32) { vps = n; return; } if (nt === 33) { sps = n; return; } if (nt === 34) { pps = n; return; } if (nt === 35) return;
        key = nt >= 16 && nt <= 21;
      } else {
        const nt = n[0] & 0x1f;
        if (nt === 7) { sps = n; return; } if (nt === 8) { pps = n; return; } if (nt === 9) return;
        key = nt === 5;
      }
      if (key) started = true;
      if (!started) return;
      if (!cur || cur.ts !== ts) { cur = { ts, nals: [], key: false }; aus.push(cur); }
      cur.nals.push(n); if (key) cur.key = true;
    };
    while (true) {
      if (buf.length < 4) { await fill(); continue; }
      if (buf[0] !== 0x24) { const s2 = dec.decode(buf.subarray(0, Math.min(buf.length, 2000))); const he = s2.indexOf("\r\n\r\n"); if (he < 0) { await fill(); continue; } const cl = Number((s2.match(/content-length:\s*(\d+)/i) || [])[1] || 0); buf = buf.subarray(he + 4 + cl); continue; }
      const chn = buf[1], len = (buf[2] << 8) | buf[3];
      if (buf.length < 4 + len) { await fill(); continue; }
      const pkt = buf.slice(4, 4 + len); buf = buf.subarray(4 + len);
      if (chn !== 0 || pkt.length < 13) continue;
      const cc = pkt[0] & 0x0f, ext = (pkt[0] & 0x10) !== 0;
      const raw = ((pkt[4] << 24) >>> 0) + (pkt[5] << 16) + (pkt[6] << 8) + pkt[7];
      if (lastRaw >= 0 && raw < lastRaw && lastRaw - raw > 2 ** 31) wrap += 2 ** 32; lastRaw = raw;
      const ts90 = raw + wrap;
      let off = 12 + cc * 4; if (ext) off += 4 + (((pkt[off + 2] << 8) | pkt[off + 3]) * 4);
      const pl = pkt.subarray(off); if (!pl.length) continue;
      if (hevc) {
        const ht = (pl[0] >> 1) & 0x3f;
        if (ht === 48) { let i = 2; while (i + 2 < pl.length) { const l = (pl[i] << 8) | pl[i + 1]; pushNal(pl.slice(i + 2, i + 2 + l), ts90); i += 2 + l; } }
        else if (ht === 49) { const fh = pl[2], s0 = (fh & 0x80) !== 0, e0 = (fh & 0x40) !== 0; if (s0) fu = [new Uint8Array([(pl[0] & 0x81) | ((fh & 0x3f) << 1), pl[1]])]; if (fu.length) fu.push(pl.slice(3)); if (e0 && fu.length) { pushNal(cat(fu), ts90); fu = []; } }
        else pushNal(pl.slice(), ts90);
      } else {
      const type = pl[0] & 0x1f;
      if (type >= 1 && type <= 23) pushNal(pl.slice(), ts90);
      else if (type === 24) { let i = 1; while (i + 2 < pl.length) { const l = (pl[i] << 8) | pl[i + 1]; pushNal(pl.slice(i + 2, i + 2 + l), ts90); i += 2 + l; } }
      else if (type === 28) { const s0 = (pl[1] & 0x80) !== 0, e0 = (pl[1] & 0x40) !== 0; if (s0) fu = [new Uint8Array([(pl[0] & 0xe0) | (pl[1] & 0x1f)])]; if (fu.length) fu.push(pl.slice(2)); if (e0 && fu.length) { pushNal(cat(fu), ts90); fu = []; } }
      }
      if (started && firstTs === null && aus.length) firstTs = aus[0].ts;
      if (firstTs !== null && ts90 - firstTs >= seconds * 90000) break;
      if (seconds === 0 && aus.length >= 2) { aus.length = 1; break; }
      if (Date.now() > deadline - 1500) { stopReason = "time budget"; break; }
    }
    try { await put(`TEARDOWN ${cb} RTSP/1.0\r\nCSeq: ${++cseq}\r\nSession: ${session}\r\n\r\n`); } catch { /* */ }
  } catch (e) {
    stopReason = String((e as any)?.message || e);
  } finally { try { conn.close(); } catch { /* */ } if (out !== conn) try { out.close(); } catch { /* */ } }
  return { aus, sps, pps, vps, hevc, width, height, playHead, setupHead, stopReason, wallMs: Date.now() - t0 };
}

function unescape(n: Uint8Array) { const o: number[] = []; for (let i = 0; i < n.length; i++) { if (i >= 2 && n[i] === 3 && n[i - 1] === 0 && n[i - 2] === 0) continue; o.push(n[i]); } return new Uint8Array(o); }
function hvcC(vps: Uint8Array, sps: Uint8Array, pps: Uint8Array) {
  const r = unescape(sps); const ptl = r.subarray(3, 15); // profile(1) compat(4) constraints(6) level(1)
  const arr = (type: number, n: Uint8Array) => cat([new Uint8Array([0x80 | type, 0, 1, n.length >> 8, n.length & 255]), n]);
  return cat([new Uint8Array([1]), ptl, new Uint8Array([0xf0, 0x00, 0xfc, 0xfd, 0xf8, 0xf8, 0, 0, 0x0f, 3]), arr(32, vps), arr(33, sps), arr(34, pps)]);
}
export function toMp4(aus: AU[], sps: Uint8Array, pps: Uint8Array, width: number, height: number, vps: Uint8Array | null = null) {
  const isH = !!vps;
  const desc = isH ? hvcC(vps!, sps, pps) : cat([new Uint8Array([1, sps[1], sps[2], sps[3], 0xff, 0xe1, sps.length >> 8, sps.length & 255]), sps, new Uint8Array([1, pps.length >> 8, pps.length & 255]), pps]);
  const codecStr = isH ? "hvc1.1.6.L120.90" : "avc1.640028";
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: isH ? "hevc" : "avc", width, height }, fastStart: "in-memory", firstTimestampBehavior: "offset" });
  const t0 = aus[0].ts;
  for (let i = 0; i < aus.length; i++) {
    const a = aus[i];
    const next = aus[i + 1]?.ts ?? (a.ts + 3600);
    const data = cat(a.nals.flatMap((n) => [new Uint8Array([n.length >>> 24, (n.length >> 16) & 255, (n.length >> 8) & 255, n.length & 255]), n]));
    const tsUs = Math.round(((a.ts - t0) / 90000) * 1e6), durUs = Math.max(1, Math.round(((next - a.ts) / 90000) * 1e6));
    muxer.addVideoChunkRaw(data, a.key ? "key" : "delta", tsUs, durUs, i === 0 ? { decoderConfig: { codec: codecStr, codedWidth: width, codedHeight: height, description: desc } } : undefined);
  }
  muxer.finalize();
  return new Uint8Array((muxer.target as ArrayBufferTarget).buffer);
}

