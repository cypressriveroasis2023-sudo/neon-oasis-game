// RTSP replay -> MP4 for the Camera Desk. Copied from incident-clip (11 Dec 2026). Read-only: DESCRIBE/SETUP/PLAY/TEARDOWN.
import { crypto } from "jsr:@std/crypto@1";
import { Muxer, StreamTarget } from "npm:mp4-muxer@5";
import { avcExtensionSignal, omitAvcReplayMetadata } from './replayAccessUnits.ts';
import { joinHevcMetadata, hevcReorderedTiming, markSignedCtts } from './hevcTiming.ts';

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

export class ReplayConnectTimeout extends Error {}

// The streaming budget starts after TCP connects. Only background investigations
// opt into a separate connection deadline so one offline port cannot stall the queue.
async function connectReplay(hostname: string, port: number, timeoutMs: number) {
  const controller = new AbortController();
  const options = { hostname, port, signal: controller.signal };
  const pending = Deno.connect(options);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new ReplayConnectTimeout("Video connection timed out."));
      controller.abort();
      // Some edge runtimes ignore the abort signal. Never use or leak a late socket.
      void pending.then((late) => { try { late.close(); } catch { /* already closed */ } }, () => {});
    }, timeoutMs);
  });
  try { return await Promise.race([pending, timeout]); }
  finally { clearTimeout(timer); }
}

export async function pullClip(host: string, port: number, replayPath: string, t: number, seconds: number, u: string, p: string, fast: boolean, budgetMs: number, recorder = false, connectMs?: number) {
  const conn = connectMs === undefined ? await Deno.connect({ hostname: host, port }) : await connectReplay(host, port, connectMs);
  const enc = new TextEncoder(), dec = new TextDecoder("latin1");
  let buf = new Uint8Array(0); let cseq = 0; let auth: any = null; let session = "";
  const t0 = Date.now(); const deadline = t0 + budgetMs;
  // one read buffer for the whole pull (12 Dec 2026: a fresh 512 KB buffer per read ran a 30 s 4K clip out of CPU time)
  const rd = new Uint8Array(262144);
  const fill = async () => {
    // Investigation playback retains a view of unread bytes. Append fragmented
    // reads in place, compacting only at the end. Saved NALs own their bytes.
    let c = rd;
    if (connectMs !== undefined && buf.length) {
      let tail = buf.byteOffset + buf.length;
      if (tail === rd.length) {
        if (buf.length === rd.length) throw new Error("oversized replay response");
        rd.copyWithin(0, buf.byteOffset, tail);
        tail = buf.length;
      }
      c = rd.subarray(tail);
    }
    const left = deadline - Date.now(); if (left <= 0) throw new Error("time budget");
    // a recorder goes quiet when its window is sent: once video has come, 2.5 s of quiet ends it
    const idle = recorder && aus.length ? 2500 : 8000;
    // the quiet timer is cleared after each read (before, every read left an 8 s timer running: thousands per clip)
    let timer: ReturnType<typeof setTimeout> | undefined;
    const n = await Promise.race([conn.read(c), new Promise<null | "to">((r) => { timer = setTimeout(() => r("to"), Math.min(idle, left)); })])
      .finally(() => clearTimeout(timer));
    if (n === "to") throw new Error("camera stopped sending");
    if (n === null) throw new Error("camera closed the stream");
    if (connectMs !== undefined) buf = rd.subarray(c.byteOffset - buf.length, c.byteOffset + n);
    else buf = buf.length ? cat([buf, c.subarray(0, n as number)]) : c.slice(0, n as number);
  };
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
  const aus: AU[] = []; let sps: Uint8Array | null = null, pps: Uint8Array | null = null, vps: Uint8Array | null = null; let hevc = false; let avcExtensions = false; let width = 1920, height = 1080; let playHead = ""; let stopReason = "duration reached";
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
    const iso = new Date(t * 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    const pr = await send("PLAY", cb, (recorder ? "Range: npt=0.000-\r\n" : `Range: clock=${iso}-\r\n`) + req + (fast ? "Rate-Control: no\r\n" : ""));
    playHead = pr.head.replace(/\r\n/g, " | ").slice(0, 300);
    let cur: AU | null = null; let fu: Uint8Array[] = []; let firstTs: number | null = null; let lastRaw = -1; let wrap = 0; let started = false;
    // The investigation worker requests bounded cellular reads. Recorder metadata,
    // parameter sets and incomplete fragments can carry unrelated RTP timestamps.
    // Count elapsed time only between complete pictures (including genuine wrap).
    // A jump the MP4 writer will repair cannot satisfy the requested duration.
    const byPicture = connectMs !== undefined && !recorder;
    let priorPicture: number | undefined, elapsed = 0, enough = false;
    const pushNal = (n: Uint8Array, ts: number) => {
      if (enough) return;
      let key = false;
      if (hevc) {
        const nt = (n[0] >> 1) & 0x3f;
        if (nt === 32) { vps = n; return; } if (nt === 33) { sps = n; return; } if (nt === 34) { pps = n; return; } if (nt === 35) return;
        key = nt >= 16 && nt <= 21;
      } else {
        const nt = n[0] & 0x1f;
        // Prefix/subset signalling can arrive before the first IDR and is not
        // retained as a picture below. Remember it before the !started return.
        if (avcExtensionSignal(n)) avcExtensions = true;
        if (nt === 7) { sps = n; return; } if (nt === 8) { pps = n; return; } if (nt === 9) return;
        key = nt === 5;
      }
      if (key) started = true;
      if (!started) return;
      if (byPicture) {
        const kind = hevc ? (n[0] >> 1) & 63 : n[0] & 31;
        const tick = ts >>> 0;
        const wrapped = priorPicture !== undefined && priorPicture - tick > 2 ** 31;
        // Project metadata onto the last picture's epoch without allowing a
        // stray metadata timestamp to advance that epoch for later pictures.
        ts = tick + wrap + (wrapped ? 2 ** 32 : 0);
        if (hevc ? kind < 32 : (kind >= 1 && kind <= 5) || kind === 19 || kind === 20) {
          if (wrapped) wrap += 2 ** 32;
          if (priorPicture !== undefined) {
            const delta = (tick - priorPicture) >>> 0;
            if (delta <= 180000) elapsed += delta;
          }
          priorPicture = tick;
          if (elapsed >= seconds * 90000) { enough = true; return; }
        }
      }
      if (!cur || cur.ts !== ts) { cur = { ts, nals: [], key: false }; aus.push(cur); }
      cur.nals.push(n); if (key) cur.key = true;
    };
    while (true) {
      if (buf.length < 4) { await fill(); continue; }
      if (buf[0] !== 0x24) { const s2 = dec.decode(buf.subarray(0, Math.min(buf.length, 2000))); const he = s2.indexOf("\r\n\r\n"); if (he < 0) { await fill(); continue; } const cl = Number((s2.match(/content-length:\s*(\d+)/i) || [])[1] || 0); buf = buf.subarray(he + 4 + cl); continue; }
      const chn = buf[1], len = (buf[2] << 8) | buf[3];
      if (buf.length < 4 + len) { await fill(); continue; }
      const pkt = buf.subarray(4, 4 + len); buf = buf.subarray(4 + len);
      if (chn !== 0 || pkt.length < 13) continue;
      const cc = pkt[0] & 0x0f, ext = (pkt[0] & 0x10) !== 0;
      const raw = ((pkt[4] << 24) >>> 0) + (pkt[5] << 16) + (pkt[6] << 8) + pkt[7];
      if (!byPicture && lastRaw >= 0 && raw < lastRaw && lastRaw - raw > 2 ** 31) wrap += 2 ** 32; lastRaw = raw;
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
      // a recorder's frame clock jumps; it ends the window given in its address itself, so only a camera stops on the clock
      if (byPicture ? enough : !recorder && firstTs !== null && ts90 - firstTs >= seconds * 90000) break;
      if (byPicture && aus.length > seconds * 90 + 180) { stopReason = "unreliable playback clock"; break; }
      if (recorder && aus.length > seconds * 40) break;
      if (Date.now() > deadline - 1500) { stopReason = "time budget"; break; }
    }
    try { await conn.write(enc.encode(`TEARDOWN ${cb} RTSP/1.0\r\nCSeq: ${++cseq}\r\nSession: ${session}\r\n\r\n`)); } catch { /* */ }
  } catch (e) {
    stopReason = String((e as any)?.message || e);
    // a recorder closing or going quiet after sending its window is the normal end
    if (recorder && aus.length && /closed the stream|stopped sending/.test(stopReason)) stopReason = "window ended";
  } finally { try { conn.close(); } catch { /* */ } }
  return { aus, sps, pps, vps, hevc, avcExtensions, width, height, playHead, stopReason, wallMs: Date.now() - t0 };
}

function unescape(n: Uint8Array) { const o: number[] = []; for (let i = 0; i < n.length; i++) { if (i >= 2 && n[i] === 3 && n[i - 1] === 0 && n[i - 2] === 0) continue; o.push(n[i]); } return new Uint8Array(o); }
function hvcC(vps: Uint8Array, sps: Uint8Array, pps: Uint8Array) {
  const r = unescape(sps); const ptl = r.subarray(3, 15); // profile(1) compat(4) constraints(6) level(1)
  const arr = (type: number, n: Uint8Array) => cat([new Uint8Array([0x80 | type, 0, 1, n.length >> 8, n.length & 255]), n]);
  return cat([new Uint8Array([1]), ptl, new Uint8Array([0xf0, 0x00, 0xfc, 0xfd, 0xf8, 0xf8, 0, 0, 0x0f, 3]), arr(32, vps), arr(33, sps), arr(34, pps)]);
}
/** MP4 from the access units, built to use little memory (12 Dec 2026, James: Ranger 026 4K clip "HTTP 546", the
 *  function's memory limit): each frame is written once into the file's pieces and then dropped from the list, and the
 *  pieces become the Blob without one big copy. moov at the end (iOS and browsers play it; storage answers ranges). */
export function toMp4(aus: AU[], sps: Uint8Array, pps: Uint8Array, width: number, height: number, vps: Uint8Array | null = null, avcExtensions = false): Blob {
  const isH = !!vps;
  if (isH) joinHevcMetadata(aus);
  else omitAvcReplayMetadata(aus, sps, avcExtensions);
  if (!aus.length) throw new Error('No picture access units remain in the replay.');
  const reordered = isH ? hevcReorderedTiming(aus) : null;
  const desc = isH ? hvcC(vps!, sps, pps) : cat([new Uint8Array([1, sps[1], sps[2], sps[3], 0xff, 0xe1, sps.length >> 8, sps.length & 255]), sps, new Uint8Array([1, pps.length >> 8, pps.length & 255]), pps]);
  const codecStr = isH ? "hvc1.1.6.L120.90" : "avc1.640028";
  const pieces: { pos: number; data: Uint8Array }[] = [];
  let end = 0;
  const onData = (data: Uint8Array, pos: number) => {
    if (pos >= end) { pieces.push({ pos, data }); end = pos + data.length; return; }
    // a header patched in place (the mdat size): write it into the pieces it falls on
    for (const p of pieces) {
      const a = Math.max(pos, p.pos), b = Math.min(pos + data.length, p.pos + p.data.length);
      if (a < b) p.data.set(data.subarray(a - pos, b - pos), a - p.pos);
    }
    if (pos + data.length > end) { const extra = data.subarray(end - pos); pieces.push({ pos: end, data: extra }); end += extra.length; }
  };
  const muxer = new Muxer({ target: new StreamTarget({ onData }), video: { codec: isH ? "hevc" : "avc", width, height }, fastStart: false, firstTimestampBehavior: "offset" });
  // recorders' frame clocks jump; a gap over 2 s or a step back becomes the usual frame gap
  const gaps = aus.slice(1).map((a, i) => a.ts - aus[i].ts).filter((g) => g > 0 && g <= 180000).sort((x, y) => x - y);
  const usual = gaps.length ? gaps[gaps.length >> 1] : 3600;
  let clock = 0;
  const fixed = reordered?.dts ?? aus.map((a, i) => { if (i) { const g = a.ts - aus[i - 1].ts; clock += g > 0 && g <= 180000 ? g : usual; } return clock; });
  for (let i = 0; i < aus.length; i++) {
    const a = aus[i];
    const next = i + 1 < aus.length ? fixed[i + 1] : fixed[i] + usual;
    const size = a.nals.reduce((n, x) => n + 4 + x.length, 0);
    const data = new Uint8Array(size); let o = 0;
    for (const n of a.nals) { data[o] = n.length >>> 24; data[o + 1] = (n.length >> 16) & 255; data[o + 2] = (n.length >> 8) & 255; data[o + 3] = n.length & 255; data.set(n, o + 4); o += 4 + n.length; }
    const tsUs = Math.round(((reordered?.pts[i] ?? fixed[i]) / 90000) * 1e6), durUs = Math.max(1, Math.round(((reordered?.duration[i] ?? (next - fixed[i])) / 90000) * 1e6));
    const dtsUs = Math.round((fixed[i] / 90000) * 1e6);
    muxer.addVideoChunkRaw(data, a.key ? "key" : "delta", tsUs, durUs, i === 0 ? { decoderConfig: { codec: codecStr, codedWidth: width, codedHeight: height, description: desc } } : undefined, reordered ? tsUs-dtsUs : undefined);
    aus[i] = { ts: fixed[i], nals: [], key: a.key };   // the frame's data now lives only in the file
  }
  muxer.finalize();
  pieces.sort((x, y) => x.pos - y.pos);
  if (reordered?.pts.some((pts,i)=>pts<reordered.dts[i])) markSignedCtts(pieces,end);
  return new Blob(pieces.sort((x, y) => x.pos - y.pos).map((p) => p.data.buffer instanceof ArrayBuffer ? p.data as BlobPart : new Uint8Array(p.data)), { type: "video/mp4" });
}
