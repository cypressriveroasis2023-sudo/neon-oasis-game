// Pilot-only bounded copy of COS Camera Desk replay; no media output.
// RTSP replay -> MP4 for the Camera Desk. Copied from incident-clip (11 Dec 2026). Read-only: DESCRIBE/SETUP/PLAY/TEARDOWN.
import { crypto } from "jsr:@std/crypto@1";
import { videoMedia, parseRtp, unwrap90k, consecutive, aggregate, fragment, completeSample } from './rtp.ts';
import { avcExtensionSignal } from '../cos-camera-desk/replayAccessUnits.ts';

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

export async function pullClip(host: string, port: number, replayPath: string, t: number, seconds: number, u: string, p: string, fast: boolean, budgetMs: number, recorder = false, connectMs: number, maxBytes = 6 * 1024 * 1024) {
  const conn = connectMs === undefined ? await Deno.connect({ hostname: host, port }) : await connectReplay(host, port, connectMs);
  const enc = new TextEncoder(), dec = new TextDecoder("latin1");
  let buf = new Uint8Array(0); let cseq = 0; let auth: any = null; let session = "";
  const t0 = Date.now(); const deadline = t0 + budgetMs;
  // one read buffer for the whole pull (12 Dec 2026: a fresh 512 KB buffer per read ran a 30 s 4K clip out of CPU time)
  const rd = new Uint8Array(262144);
  let bytes = 0, lost = false, parameterChange = false, malformed = false; const rtpErrors:Record<string,number>={};
  const count=(kind:string)=>{rtpErrors[kind]=(rtpErrors[kind]??0)+1;};
  const mark=(kind:string)=>{malformed=true;count(kind);};
  let priorSeq: number | undefined; let priorSsrc: number | undefined;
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
    if (bytes >= maxBytes) throw new Error("byte budget");
    c = c.subarray(0, Math.min(c.length, maxBytes - bytes));
    const left = deadline - Date.now(); if (left <= 0) throw new Error("time budget");
    // a recorder goes quiet when its window is sent: once video has come, 2.5 s of quiet ends it
    const idle = recorder && aus.length ? 2500 : 8000;
    // the quiet timer is cleared after each read (before, every read left an 8 s timer running: thousands per clip)
    let timer: ReturnType<typeof setTimeout> | undefined;
    const n = await Promise.race([conn.read(c), new Promise<null | "to">((r) => { timer = setTimeout(() => r("to"), Math.min(idle, left)); })])
      .finally(() => clearTimeout(timer));
    if (n === "to") throw new Error("camera stopped sending");
    if (n === null) throw new Error("camera closed the stream");
    bytes += n;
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
  let fu: Uint8Array[] = [];
  const aus: AU[] = []; let sps: Uint8Array | null = null, pps: Uint8Array | null = null, vps: Uint8Array | null = null; let hevc = false; let avcExtensions = false; let width = 1920, height = 1080; let playHead = ""; let stopReason = "duration reached";
  try {
    const base = `rtsp://${host}:${port}${replayPath}`;
    const req = fast ? "Require: onvif-replay\r\n" : "";
    const d = await send("DESCRIBE", base, "Accept: application/sdp\r\n" + req);
    const media = videoMedia(d.body);
    const vsec = media.section;
    hevc = media.hevc;
    const dims = vsec.match(/x-dimensions:(\d+),(\d+)/); if (dims) { width = Number(dims[1]); height = Number(dims[2]); }
    if (hevc) {
      const g = (k: string) => (media.fmtp.match(new RegExp(`sprop-${k}=([^;\\s]+)`)) || [])[1];
      if (g("vps")) vps = b64d(g("vps")!); if (g("sps")) sps = b64d(g("sps")!); if (g("pps")) pps = b64d(g("pps")!);
    } else {
      const sp = media.fmtp.match(/sprop-parameter-sets=([^,;\r\n]+),([^;\r\n]+)/);
      if (sp) { sps = b64d(sp[1]); pps = b64d(sp[2]); }
    }
    const ctl = vsec.match(/a=control:(\S+)/)?.[1] || "trackID=1";
    const cb = ((d.head.match(/Content-Base:\s*(\S+)/i) || [])[1] || base);
    const setupUrl = ctl.startsWith("rtsp://") ? `rtsp://${host}:${port}` + new URL(ctl.replace("rtsp://", "http://")).pathname : cb.replace(/\/?$/, "/") + ctl;
    const s = await send("SETUP", setupUrl, "Transport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n" + req);
    const transport = s.head.match(/interleaved=(\d+)-(\d+)/i);
    if (!transport) throw new Error("missing negotiated interleaved channels");
    const videoChannel = Number(transport[1]);
    session = ((s.head.match(/Session:\s*([^;\r\n]+)/i) || [])[1] || "").trim();
    const iso = new Date(t * 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    const pr = await send("PLAY", cb, (recorder ? "Range: npt=0.000-\r\n" : `Range: clock=${iso}-\r\n`) + req + (fast ? "Rate-Control: no\r\n" : ""));
    playHead = pr.head.replace(/\r\n/g, " | ").slice(0, 300);
    let cur: AU | null = null; let fuTs:number|undefined;
    let fuHeader:Uint8Array|undefined; let started=false;
    let priorPicture:number|undefined, firstPicture:number|undefined, enough=false;
    const changed = (a:Uint8Array|null,b:Uint8Array) => !!a && (a.length!==b.length || a.some((v,i)=>v!==b[i]));
    const update = (old:Uint8Array|null,n:Uint8Array) => {if(started&&changed(old,n))parameterChange=true;return n;};
    const pushNal = (n: Uint8Array, ts: number) => {
      if (enough) return;
      if(n.length<(hevc?2:1)||(n[0]&128)){mark("invalid_nal_header");return;}
      const nt=hevc?(n[0]>>1)&63:n[0]&31;
      if(hevc){
        if(nt===32){vps=update(vps,n);return;}
        if(nt===33){sps=update(sps,n);return;}
        if(nt===34){pps=update(pps,n);return;}
        if(nt>=48){mark("nested_or_unknown_nal");return;}
        if(nt>=32)return;
      }else{
        if(avcExtensionSignal(n)||(nt===21&&(!sps||![77,100].includes(sps[1]))))avcExtensions=true;
        if(nt>=24||nt===0){mark("nested_or_unknown_nal");return;}
        if(nt===7){sps=update(sps,n);return;}
        if(nt===8){pps=update(pps,n);return;}
        if(nt<1||nt>5)return;
      }
      const key=hevc?nt>=16&&nt<=21:nt===5;
      if(key)started=true;
      if(!started)return;
      ts=unwrap90k(priorPicture,ts);
      if(!cur||cur.ts!==ts){
        if(firstPicture===undefined)firstPicture=ts;
        if(ts-firstPicture>=seconds*90000&&completeSample(aus.map(a=>a.ts),ts,seconds)){enough=true;return;}
        priorPicture=ts;
        cur={ts,nals:[],key:false};aus.push(cur);
      }
      cur.nals.push(n);if(key)cur.key=true;
    };
    while (true) {
      if (buf.length < 4) { await fill(); continue; }
      if (buf[0] !== 0x24) { const s2 = dec.decode(buf.subarray(0, Math.min(buf.length, 2000))); const he = s2.indexOf("\r\n\r\n"); if (he < 0) { await fill(); continue; } const cl = Number((s2.match(/content-length:\s*(\d+)/i) || [])[1] || 0); if(buf.length<he+4+cl){await fill();continue;} buf = buf.subarray(he + 4 + cl); continue; }
      const chn = buf[1], len = (buf[2] << 8) | buf[3];
      if (buf.length < 4 + len) { await fill(); continue; }
      const pkt = buf.subarray(4, 4 + len); buf = buf.subarray(4 + len);
      if(chn!==videoChannel)continue;
      const r=parseRtp(pkt);
      if(!r){mark("invalid_rtp_header");continue;}
      if(r.pt!==media.pt){if(priorSsrc===r.ssrc)mark("unexpected_payload_type");continue;}
      if(priorSeq!==undefined&&(!consecutive(priorSeq,r.seq)||priorSsrc!==r.ssrc)){
        if(started){lost=true;count(priorSsrc!==r.ssrc?"ssrc_changed":"sequence_gap");}
        fu=[];fuTs=undefined;fuHeader=undefined;
      }
      priorSeq=r.seq;priorSsrc=r.ssrc;
      const pl=r.payload;
      if(pl.length<(hevc?2:1)){mark("short_video_payload");continue;}
      const kind=hevc?(pl[0]>>1)&63:pl[0]&31;
      if(kind===(hevc?49:28)){
        const f=fragment(pl,hevc);
        if(!f){mark("invalid_fragment_header");fu=[];continue;}
        if(f.start){
          if(fu.length)mark("fragment_restarted");
          fu=[f.header];fuTs=r.ts;fuHeader=f.header;
        }
        if(!fu.length||fuTs!==r.ts||!fuHeader||f.header.some((v,i)=>v!==fuHeader![i])){
          // A replay may begin mid-fragment, before the first key picture.
          if(started||fu.length)mark("fragment_without_matching_start");
          fu=[];continue;
        }
        fu.push(f.payload);
        if(f.end){pushNal(cat(fu),r.ts);fu=[];fuHeader=undefined;fuTs=undefined;}
      }else{
        if(fu.length){mark("fragment_interrupted");fu=[];}
        if(kind===(hevc?48:24)){
          const nals=aggregate(pl,hevc?2:1,hevc?2:1);
          if(!nals){mark("invalid_aggregate");continue;}
          for(const n of nals)pushNal(n,r.ts);
        }else if(hevc?kind<48:kind>=1&&kind<=23)pushNal(pl.slice(),r.ts);
        else mark("unsupported_packet_type");
      }
      // A recorder can oversend its requested time window. Stop only after
      // the preceding contiguous ~five-second picture sample is complete.
      if (enough) break;
      if (aus.length > seconds * 90 + 180) { stopReason = "unreliable playback clock"; break; }
      if (recorder && aus.length > seconds * 40) {stopReason="picture budget";break;}
      if (Date.now() > deadline - 1500) { stopReason = "time budget"; break; }
    }
    if(fu.length&&!enough)mark("incomplete_fragment");
    try { await conn.write(enc.encode(`TEARDOWN ${cb} RTSP/1.0\r\nCSeq: ${++cseq}\r\nSession: ${session}\r\n\r\n`)); } catch { /* */ }
  } catch (e) {
    stopReason = String((e as any)?.message || e);
    // a recorder closing or going quiet after sending its window is the normal end
    if (recorder && aus.length && /closed the stream|stopped sending/.test(stopReason)) stopReason = "window ended";
  } finally { try { conn.close(); } catch { /* */ } }
  if(fu.length&&!rtpErrors.incomplete_fragment)mark("incomplete_fragment");
  return { aus, sps, pps, vps, hevc, avcExtensions, width, height, playHead, stopReason, bytes, lost, malformed, rtpErrors, parameterChange, wallMs: Date.now() - t0 };
}
