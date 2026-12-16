// Read-only RTSP for Wall stills and time-bounded outage replay. The two
// modes share the Camera Desk transport. A still must never satisfy replay.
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

// Bulk data, packet objects and incomplete frames have separate budgets. mp4-muxer and
// Storage may each make additional copies. Never accumulate a high bitrate PTZ unbounded.
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_NALS = 16384, MAX_FRAMES = 2048, MAX_HEADER = 8192, MAX_SDP = 65535;
function bound(ok: boolean) { if (!ok) throw new Error("memory limit"); }

type Options = {
  tunnel?: boolean;
  waitMs?: number;
  maxBytes?: number;
  onvif?: boolean;    // Require ONVIF replay at ordinary speed
  recorder?: boolean; // Camera Desk's time- and channel-specific recorder URI
};

function clock(seconds: number) {
  return new Date(seconds * 1000).toISOString().replace(/[-:]/g, "").replace(/\.000Z$/, "Z");
}

// A successful PLAY alone does not identify recorded footage. A recorder's
// relative NPT is meaningful only on its original bounded playback URI.
function replayTime(head: string, recorder: boolean, t: number): number | null {
  const ranges = head.match(/^Range:[ \t]*[^\r\n]*/gim) ?? [];
  if (!ranges.length) return null; // an ONVIF timestamp in the RTP stream can still identify it
  const value = ranges[0]!.slice(6).trim();
  if (ranges.length !== 1) throw new Error("unverified replay time");
  const npt = value.match(/^npt=(\d+(?:\.\d+)?)-/i);
  if (recorder && npt) return t + Number(npt[1]);
  const stamp = value.match(/^clock=(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(?:\.(\d+))?Z-/i);
  if (!stamp) return null;
  const [, year, month, day, hour, minute, second, fraction] = stamp;
  const utc = Date.parse(year + "-" + month + "-" + day + "T" + hour + ":" + minute + ":" + second + "Z") / 1000;
  if (!Number.isFinite(utc) || clock(utc) !== stamp[0].slice(6, 21) + "Z") throw new Error("unverified replay time");
  return utc + Number("0." + (fraction ?? "0"));
}

// An interleaved RTCP Goodbye may end a recording without closing the
// connection. A report for some other synchronization source is not an end.
function goodbye(pkt: Uint8Array, source: number): boolean {
  const view = new DataView(pkt.buffer, pkt.byteOffset, pkt.length);
  for (let i = 0; i + 4 <= pkt.length;) {
    const next = i + (view.getUint16(i + 2) + 1) * 4;
    if (next > pkt.length || pkt[i] >> 6 !== 2) return false;
    if (pkt[i + 1] === 203) {
      const count = pkt[i] & 31;
      if (i + 4 + count * 4 > next) return false;
      for (let k = 1; k <= count; k++) if (view.getUint32(i + k * 4) === source) return true;
    }
    i = next;
  }
  return false;
}

async function within<T>(work: Promise<T>, ms: number, reason: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(reason)), ms);
    })]);
  } finally { clearTimeout(timer); }
}

/** A zero start and duration request the original single-frame Wall picture.
 *  A positive start requires a verified historical range and complete frames. */
export async function pullClip(host: string, port: number, replayPath: string, t: number, seconds: number, u: string, p: string, fast: boolean, budgetMs: number, opts: Options = {}) {
  const replay = t > 0;
  const maxBytes = Math.min(MAX_BYTES, opts.maxBytes ?? MAX_BYTES);
  const recorder = opts.recorder === true;
  if (!Number.isFinite(t) || !(replay ? t + seconds > t && seconds <= 120 : t === 0 && seconds === 0)) throw new Error("invalid replay range");
  if (recorder) {
    const channel = replayPath.match(/^\/c([1-9]\d*)\//)?.[1];
    if (!replay || !channel || replayPath !== `/c${channel}/b${t}/e${t + seconds}/replay/`) throw new Error("invalid recorder range");
  }
  if (replay && (!/^\/[A-Za-z0-9._~/-]+$/.test(replayPath) || /(?:^|\/)\.\.?(?:\/|$)/.test(replayPath))) throw new Error("invalid replay path");
  const enc = new TextEncoder(), dec = new TextDecoder("latin1");
  const t0 = Date.now(), deadline = t0 + budgetMs, waitMs = opts.waitMs ?? 8000;
  const remaining = () => {
    const left = deadline - Date.now();
    if (!(left > 0)) throw new Error("time budget");
    return Math.min(waitMs, left);
  };
  const close = (c: Deno.Conn) => { try { c.close(); } catch { /* already closed */ } };
  const dial = async () => {
    const ms = Math.min(8000, remaining());
    const pending = Deno.connect({ hostname: host, port });
    try { return await within(pending, ms, "connect timed out"); }
    catch (e) { void pending.then(close, () => {}); throw e; }
  };
  const conn = await dial();
  let out: Deno.Conn = conn;
  let cseq = 0; let auth: any = null; let session = "";
  // Enough for a complete interleaved packet or an RTSP header plus SDP.
  // Slices surviving another read are copied, never views into this slab.
  const slab = new Uint8Array(96 * 1024);
  let buf = slab.subarray(0, 0), received = 0;
  const fill = async () => {
    if (buf.byteOffset) slab.copyWithin(0, buf.byteOffset, buf.byteOffset + buf.length);
    bound(buf.length < slab.length);
    const ms = remaining();
    const n = await within(conn.read(slab.subarray(buf.length)), ms, "camera stopped sending");
    if (!n) throw new Error("camera closed the stream");
    received += n;
    bound(received <= maxBytes + 1024 * 1024);
    buf = slab.subarray(0, buf.length + n);
  };
  const write = async (text: string) => {
    const bytes = enc.encode(text);
    for (let at = 0; at < bytes.length;) {
      const ms = remaining();
      const n = await within(out.write(bytes.subarray(at)), ms, "camera write timed out");
      if (!n) throw new Error("camera closed the stream");
      at += n;
    }
  };
  const put = (text: string) => write(out === conn ? text : btoa(text));
  const tunnel = async () => {
    const cookie = "cos" + globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 22);
    const hdr = `Host: ${host}:${port}\r\nx-sessioncookie: ${cookie}\r\nPragma: no-cache\r\nCache-Control: no-cache\r\nUser-Agent: COS\r\n`;
    await write(`GET ${replayPath} HTTP/1.0\r\n${hdr}Accept: application/x-rtsp-tunnelled\r\n\r\n`);
    const { head } = await readResp(true);
    if (!/^HTTP\/1\.\d 200/.test(head) || !/x-rtsp-tunnelled/i.test(head)) throw new Error("tunnel refused");
    out = await dial();
    await write(`POST ${replayPath} HTTP/1.0\r\n${hdr}Content-Type: application/x-rtsp-tunnelled\r\nContent-Length: 32767\r\nExpires: Sun, 9 Jan 1972 00:00:00 GMT\r\n\r\n`);
  };
  const readResp = async (headersOnly = false) => {
    while (true) {
      while (buf.length >= 4 && buf[0] === 0x24) { const len = (buf[2] << 8) | buf[3]; if (buf.length < 4 + len) break; buf = buf.subarray(4 + len); }
      if (buf.length && buf[0] !== 0x24) {
        const s = dec.decode(buf.subarray(0, MAX_HEADER)), he = s.indexOf("\r\n\r\n");
        bound(he >= 0 || buf.length < MAX_HEADER);
        if (he >= 0) {
          const head = s.slice(0, he);
          const cl = headersOnly ? 0 : Number(head.match(/^content-length:[ \t]*([^\r\n]*)/im)?.[1] ?? 0);
          bound(Number.isSafeInteger(cl) && cl >= 0 && cl <= MAX_SDP);
          if (buf.length >= he + 4 + cl) {
            const body = dec.decode(buf.subarray(he + 4, he + 4 + cl));
            buf = buf.subarray(he + 4 + cl);
            return { head, body };
          }
        }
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
      const code = Number(r.head.match(/^RTSP\/1\.0\s+(\d{3})\b/)?.[1]);
      const seq = r.head.match(/^CSeq:[ \t]*(\d+)/im)?.[1];
      if (!code || (seq && Number(seq) !== cseq)) throw new Error("invalid RTSP response");
      const ch = (r.head.match(/WWW-Authenticate:\s*(Digest[^\r\n]+)/i) || [])[1];
      if (code === 401 && ch && k === 0) { auth = { ch, nc: 0, u, p }; continue; }
      if (code !== 200) throw new Error(`${method} -> ${code}`);
      return r;
    }
    throw new Error(`${method} auth failed`);
  };
  const aus: AU[] = [];
  let sps: Uint8Array | null = null, pps: Uint8Array | null = null, vps: Uint8Array | null = null;
  let hevc = false, width = 1920, height = 1080;
  let playHead = "", setupHead = "", stopReason = "duration reached";
  let rangeStart: number | null = null, complete = false, cb = "";
  try {
    if (opts.tunnel) await tunnel();
    const base = `rtsp://${host}:${port}${replayPath}`;
    const req = fast || opts.onvif ? "Require: onvif-replay\r\n" : "";
    const d = await send("DESCRIBE", base, "Accept: application/sdp\r\n" + req);
    const tracks = d.body.split(/^m=video[ \t]+/m);
    if (replay && tracks.length !== 2) throw new Error("ambiguous video track");
    const vsec = (tracks[1] || "").split(/\r?\nm=/)[0];
    if (replay && (vsec.match(/^a=control:/gm) ?? []).length > 1) throw new Error("ambiguous video track");
    const formats = [...vsec.matchAll(/^a=rtpmap:(\d+)[ \t]+(H26[45])\/90000\b/gim)];
    if (replay && formats.length !== 1) throw new Error("unsupported video codec");
    const payloadType = Number(formats[0]?.[1]);
    hevc = /H265\/90000/i.test(vsec);
    const dims = vsec.match(/x-dimensions:(\d+),(\d+)/); if (dims) { width = Number(dims[1]); height = Number(dims[2]); }
    if (hevc) {
      const g = (k: string) => (vsec.match(new RegExp(`sprop-${k}=([^;\\s]+)`)) || [])[1];
      if (g("vps")) vps = b64d(g("vps")!); if (g("sps")) sps = b64d(g("sps")!); if (g("pps")) pps = b64d(g("pps")!);
    } else {
      const sp = vsec.match(/sprop-parameter-sets=([^,;\r\n]+),([^;\r\n]+)/);
      if (sp) { sps = b64d(sp[1]); pps = b64d(sp[2]); }
    }
    const ctl = vsec.match(/a=control:(\S+)/)?.[1] || "trackID=1";
    const contentBase = d.head.match(/^Content-Base:[ \t]*(\S+)/im)?.[1] || base;
    cb = replay ? base : contentBase;
    let setupUrl: string;
    if (replay) {
      // Keep DESCRIBE, SETUP and PLAY pinned to the original replay URI.
      // An SDP track may extend its path, never change origin or select live.
      if (/(?:^|\/)\.\.?(?:\/|$)|\\/.test(ctl) || /(?:^|\/)\.\.?(?:\/|$)|\\/.test(contentBase)) throw new Error("unexpected replay target");
      const original = new URL(base);
      const path = original.pathname.replace(/\/?$/, "/");
      const track = new URL(ctl, `rtsp://${host}:${port}${path}`);
      const announced = new URL(contentBase);
      for (const uri of [announced, track]) {
        if (uri.protocol !== "rtsp:" || uri.username || uri.password || uri.hash || uri.search ||
            (opts.onvif && (uri.hostname !== original.hostname || (uri.port || "554") !== (original.port || "554"))) ||
            /%|\/(?:live|still|video)\d*(?:\/|$)/i.test(uri.pathname) ||
            !(uri.pathname === original.pathname || uri.pathname.startsWith(path))) throw new Error("unexpected replay target");
      }
      // Alibi recorders behind NAT may announce a private authority. Never use it.
      setupUrl = `rtsp://${host}:${port}${track.pathname}`;
    } else {
      setupUrl = ctl.startsWith("rtsp://") ? `rtsp://${host}:${port}` + new URL(ctl.replace("rtsp://", "http://")).pathname : cb.replace(/\/?$/, "/") + ctl;
    }
    const s = await send("SETUP", setupUrl, "Transport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n" + req);
    session = ((s.head.match(/Session:\s*([^;\r\n]+)/i) || [])[1] || "").trim();
    setupHead = (s.head.match(/Transport:[^\r\n]*/i) || [""])[0].slice(0, 160);
    const range = replay && !recorder ? `Range: clock=${clock(t)}-${clock(t + seconds)}\r\n` : "Range: npt=0.000-\r\n";
    const pr = await send("PLAY", cb, range + req + (fast ? "Rate-Control: no\r\n" : ""));
    playHead = replay ? "RTSP/1.0 200 OK" : pr.head.replace(/\r\n/g, " | ").slice(0, 300);
    let origin = replay ? replayTime(pr.head, recorder, t) : null;
    if (origin !== null && (origin < t - 5 || origin >= t + seconds)) throw new Error("unverified replay time");

    // Assemble fragments only within the same frame. Count wire bytes even if
    // every packet is a continuation and no frame is ever completed.
    let payloadBytes = 0, nals = 0, packets = 0;
    let fu: Uint8Array[] = [], fuType = -1;
    let lastSeq = -1, ssrc: number | null = null, frameRaw: number | null = null;
    let previous: number | null = null, ticks = 0, absolute: number | null = null, end = false;
    let frame: AU = { ts: 0, key: false, nals: [] };
    const pushNal = (n: Uint8Array) => {
      bound(++nals <= MAX_NALS);
      if (n.length < (hevc ? 3 : 2) || (n[0] & 0x80)) throw new Error("invalid video data");
      const type = hevc ? (n[0] >> 1) & 63 : n[0] & 31;
      if (type === (hevc ? 33 : 7)) { bound(n.length <= 65535); sps = n; return; }
      if (type === (hevc ? 34 : 8)) { bound(n.length <= 65535); pps = n; return; }
      if (hevc && type === 32) { bound(n.length <= 65535); vps = n; return; }
      // Parameter sets, access unit delimiters and metadata are not pictures.
      if (hevc ? type > 31 : type < 1 || type > 5) return;
      frame.key ||= hevc ? type >= 16 && type <= 21 : type === 5;
      frame.nals.push(n);
    };
    const payload = (pl: Uint8Array) => {
      payloadBytes += pl.length;
      bound(payloadBytes <= maxBytes);
      if (pl.length < (hevc ? 3 : 2)) throw new Error("short video packet");
      const type = hevc ? (pl[0] >> 1) & 63 : pl[0] & 31;
      if (type === (hevc ? 49 : 28)) {
        const fh = pl[hevc ? 2 : 1], start = !!(fh & 128), finish = !!(fh & 64);
        const orig = fh & (hevc ? 63 : 31);
        if (start === !!fu.length || (start && finish) || (!start && orig !== fuType) ||
            pl.length <= (hevc ? 3 : 2)) throw new Error("broken video fragment");
        if (start) {
          fuType = orig;
          fu = [hevc ? new Uint8Array([(pl[0] & 0x81) | (orig << 1), pl[1]]) : new Uint8Array([(pl[0] & 0xe0) | orig])];
        }
        bound(fu.length <= 8192);
        fu.push(pl.slice(hevc ? 3 : 2));
        if (finish) { pushNal(cat(fu)); fu = []; }
        return;
      }
      if (fu.length) throw new Error("broken video fragment");
      if (type === (hevc ? 48 : 24)) {
        for (let i = hevc ? 2 : 1; i < pl.length;) {
          const len = (pl[i] << 8) | pl[i + 1]; i += 2;
          if (!len || i + len > pl.length) throw new Error("broken video aggregate");
          pushNal(pl.slice(i, i + len));
          i += len;
        }
      } else pushNal(pl.slice());
    };

    while (true) {
      remaining();
      if (buf.length < 4) { await fill(); continue; }
      if (buf[0] !== 0x24) { await readResp(); continue; }
      const chn = buf[1], len = (buf[2] << 8) | buf[3];
      if (buf.length < 4 + len) { await fill(); continue; }
      const pkt = buf.subarray(4, 4 + len); buf = buf.subarray(4 + len);
      bound(++packets <= 32768);
      if (replay && chn === 1 && ssrc !== null && goodbye(pkt, ssrc)) {
        if (!complete) throw new Error("incomplete video frame");
        stopReason = "recording ended"; break;
      }
      if (chn !== 0) continue;
      if (pkt.length < 13 || pkt[0] >> 6 !== 2) throw new Error("invalid RTP packet");
      if (replay && (pkt[1] & 127) !== payloadType) throw new Error("unexpected video format");
      const view = new DataView(pkt.buffer, pkt.byteOffset, pkt.length);
      const seq = view.getUint16(2), raw = view.getUint32(4), source = view.getUint32(8);
      if (replay && lastSeq !== -1 && (seq !== ((lastSeq + 1) & 65535) || ssrc !== source)) throw new Error("missing video packet");
      lastSeq = seq; ssrc = source;
      if (frameRaw !== null && raw !== frameRaw) {
        if (replay) throw new Error("incomplete video frame");
        if (frame.key && !fu.length) { aus.push(frame); break; }
        frame = { ts: 0, key: false, nals: [] }; fu = [];
      }
      complete = false;
      frameRaw = raw;
      let off = 12 + (pkt[0] & 15) * 4;
      if (pkt[0] & 16) {
        if (off + 4 > pkt.length) throw new Error("invalid RTP extension");
        const length = view.getUint16(off + 2) * 4;
        if (off + 4 + length > pkt.length) throw new Error("invalid RTP extension");
        // ONVIF Streaming, RTP replay extension. Its NTP clock is the original
        // capture time. E ends a contiguous recording, D signals a discontinuity.
        if (replay && view.getUint16(off) === 0xabac) {
          if (length < 12) throw new Error("invalid replay extension");
          const ntp = view.getUint32(off + 4) - 2208988800 + view.getUint32(off + 8) / 2 ** 32;
          if (absolute !== null && ntp !== absolute) throw new Error("unverified replay time");
          absolute = ntp;
          if (aus.length && pkt[off + 12] & 32) throw new Error("recording gap");
          end ||= !!(pkt[off + 12] & 64);
        }
        off += 4 + length;
      }
      const pad = (pkt[0] & 32) ? pkt[pkt.length - 1] : 0;
      if (pkt.length - pad <= off) throw new Error("missing video payload");
      payload(pkt.subarray(off, pkt.length - pad));
      // Commit complete frames only (RTP marker bit).
      if (!(pkt[1] & 128)) continue;
      if (fu.length) throw new Error("broken video fragment");
      if (!replay && frame.key) { aus.push(frame); break; }
      frameRaw = null;
      complete = true;
      if (replay && frame.nals.length) {
        const step = previous === null ? 0 : (raw - previous) >>> 0; // also handles RTP clock wrap
        if (previous !== null && (step === 0 || step > 180000)) throw new Error("recording gap");
        ticks += step;
        previous = raw;
        if (origin === null) origin = absolute;
        if (origin === null) throw new Error("unverified replay time");
        const at = origin + ticks / 90000;
        if (at < t - 5 || (absolute !== null && Math.abs(absolute - at) > 0.25)) throw new Error("unverified replay time");
        if (at >= t + seconds || (absolute !== null && absolute >= t + seconds)) break;
        if (at >= t && (absolute === null || absolute >= t) && (frame.key || aus.length)) {
          bound(aus.length < MAX_FRAMES);
          rangeStart ??= absolute ?? at;
          frame.ts = ticks;
          aus.push(frame);
        }
      }
      if (end) { stopReason = "recording ended"; break; }
      frame = { ts: 0, key: false, nals: [] };
      absolute = null;
    }
  } catch (e) {
    stopReason = String((e as Error)?.message || e);
    // A camera may close the stream at the end of the requested window.
    // A timeout, packet error, cap or incomplete final frame is not success.
    if (stopReason === "camera closed the stream" && replay && !buf.length && complete && aus.length >= 2) stopReason = "recording ended";
    else aus.length = 0;
  } finally {
    if (session) {
      try { await put(`TEARDOWN ${cb} RTSP/1.0\r\nCSeq: ${++cseq}\r\nSession: ${session}\r\n\r\n`); } catch { /* deadline or peer closed */ }
    }
    close(conn); if (out !== conn) close(out);
  }
  // mp4-muxer 5 repeats the final observed frame interval in its sample
  // table. Trim whole trailing samples until the encoded end also fits.
  let durationSeconds = 0;
  if (replay && rangeStart !== null) {
    while (aus.length >= 2) {
      const last = aus[aus.length - 1].ts;
      const duration = (last - aus[0].ts + last - aus[aus.length - 2].ts) / 90000;
      if (rangeStart + duration <= t + seconds) { durationSeconds = duration; break; }
      aus.pop();
    }
  }
  const paramsValid = sps && pps && pps.length >= 2 && (hevc
    ? sps.length >= 15 && (sps[0] >> 1) === 33 && (pps[0] >> 1) === 34 && vps && (vps[0] >> 1) === 32
    : sps.length >= 4 && (sps[0] & 31) === 7 && (pps[0] & 31) === 8);
  if (replay && (aus.length < 2 || !paramsValid)) {
    if (stopReason === "duration reached" || stopReason === "recording ended") stopReason = "incomplete recording";
    aus.length = 0;
    rangeStart = null;
    durationSeconds = 0;
  }
  return { aus, sps, pps, vps, hevc, width, height, playHead, setupHead, stopReason, rangeStart, durationSeconds, wallMs: Date.now() - t0 };
}

function unescape(n: Uint8Array) { const o: number[] = []; for (let i = 0; i < n.length; i++) { if (i >= 2 && n[i] === 3 && n[i - 1] === 0 && n[i - 2] === 0) continue; o.push(n[i]); } return new Uint8Array(o); }
function hvcC(vps: Uint8Array, sps: Uint8Array, pps: Uint8Array) {
  const r = unescape(sps); const ptl = r.subarray(3, 15); // profile(1) compat(4) constraints(6) level(1)
  const arr = (type: number, n: Uint8Array) => cat([new Uint8Array([0x80 | type, 0, 1, n.length >> 8, n.length & 255]), n]);
  return cat([new Uint8Array([1]), ptl, new Uint8Array([0xf0, 0x00, 0xfc, 0xfd, 0xf8, 0xf8, 0, 0, 0x0f, 3]), arr(32, vps), arr(33, sps), arr(34, pps)]);
}
export function toMp4(aus: AU[], sps: Uint8Array, pps: Uint8Array, width: number, height: number, vps: Uint8Array | null = null) {
  // Check the entire batch before allocating any muxer buffers. Callers can
  // also pass frames not produced by pullClip.
  bound(aus.length > 0 && aus.length <= MAX_FRAMES && sps.length <= 65535 && pps.length <= 65535 && (!vps || vps.length <= 65535));
  let bytes = 0, count = 0;
  for (const a of aus) for (const n of a.nals) {
    bytes += n.length + 4;
    bound(++count <= MAX_NALS && bytes <= MAX_BYTES);
  }
  const isH = !!vps;
  const desc = isH ? hvcC(vps!, sps, pps) : cat([new Uint8Array([1, sps[1], sps[2], sps[3], 0xff, 0xe1, sps.length >> 8, sps.length & 255]), sps, new Uint8Array([1, pps.length >> 8, pps.length & 255]), pps]);
  const codecStr = isH ? "hvc1.1.6.L120.90" : "avc1.640028";
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: isH ? "hevc" : "avc", width, height }, fastStart: "in-memory", firstTimestampBehavior: "offset" });
  const t0 = aus[0].ts;
  for (let i = 0; i < aus.length; i++) {
    const a = aus[i];
    const next = aus[i + 1]?.ts ?? (a.ts + (i ? a.ts - aus[i - 1].ts : 3600));
    const data = new Uint8Array(a.nals.reduce((total, n) => total + n.length + 4, 0));
    const view = new DataView(data.buffer);
    let offset = 0;
    for (const n of a.nals) {
      view.setUint32(offset, n.length); data.set(n, offset + 4);
      offset += 4 + n.length;
    }
    const tsUs = Math.round(((a.ts - t0) / 90000) * 1e6), durUs = Math.max(1, Math.round(((next - a.ts) / 90000) * 1e6));
    muxer.addVideoChunkRaw(data, a.key ? "key" : "delta", tsUs, durUs, i === 0 ? { decoderConfig: { codec: codecStr, codedWidth: width, codedHeight: height, description: desc } } : undefined);
  }
  muxer.finalize();
  return new Uint8Array((muxer.target as ArrayBufferTarget).buffer);
}

