// LAPI (Alibi / Uniview) read-only helpers for the SD card check. From cos-camera-desk (11 Dec 2026), plus storage GETs.
import { crypto } from "jsr:@std/crypto@1";

export const LOGIN = "/LAPI/V1.0/System/Security/Login";
export const INFO = "/LAPI/V1.0/System/DeviceInfo";
export const SEARCH = "/LAPI/V1.0/Channel/0/Media/Video/Streams/0/Records";
/** Read-only storage pages tried for the SD card status (Alibi / Uniview LAPI). */
export const STORAGE_PATHS = ["/LAPI/V1.0/Storage/Containers/DetailInfos"];
/** The intrusion week plan, read (never written) for the nightly Watchful schedule check (11 Dec 2026). */
export const PLAN = "/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone";
export const CAM_PORTS = [1400, 1500, 1600, 1700, 80, 81];
/** Recorders (.19, web port 81; 11 Dec 2026): the channel list and each channel's record search, read only. */
export const REC_CHANNELS = "/LAPI/V1.0/Channels/System/DeviceInfos";
export const recSearch = (n: number) => `/LAPI/V1.0/Channels/${n}/Media/Video/Streams/0/Records`;
const REC_SEARCH = /^\/LAPI\/V1\.0\/Channels\/\d{1,2}\/Media\/Video\/Streams\/0\/Records$/;
const TIMEOUT = 15_000;

export function guarded(host: string): typeof fetch {
  const real = globalThis.fetch;
  const allowed: [string, string][] = [["PUT", LOGIN], ["GET", INFO], ["GET", SEARCH], ["GET", PLAN], ["GET", REC_CHANNELS], ...STORAGE_PATHS.map((p): [string, string] => ["GET", p])];
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === "string" ? input : input.url);
    const m = String(init?.method ?? "GET").toUpperCase();
    if (u.protocol !== "http:" || u.hostname !== host || !CAM_PORTS.includes(Number(u.port || 80)) ||
      !(allowed.some(([am, ap]) => am === m && ap === u.pathname) || (m === "GET" && REC_SEARCH.test(u.pathname)))) return Promise.reject(new Error(`blocked: ${m} ${u.pathname}`));
    return real(input, { ...init, redirect: "error" });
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
export async function login(f: typeof fetch, host: string, port: number, u: string, p: string): Promise<S> {
  const base = `http://${host}:${port}`; const body = JSON.stringify({ UserName: u, Password: "" });
  const a = await f(base + LOGIN, { method: "PUT", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(TIMEOUT) });
  const ch = a.headers.get("www-authenticate") || ""; await a.text().catch(() => "");
  if (a.status !== 401 || !ch) throw new Error(`no digest challenge (HTTP ${a.status})`);
  const s: S = { f, base, ch, nc: 0, u, p, key: "" };
  const b = await f(base + LOGIN, { method: "PUT", headers: { "content-type": "application/json", authorization: await dig(s, "PUT", LOGIN) }, body, signal: AbortSignal.timeout(TIMEOUT) });
  const j = env(await b.json().catch(() => ({})));
  const key = [j?.Data?.ServerString, j?.ServerString].find((v: any) => typeof v === "string" && v.length >= 8) ?? "";
  if (!b.ok || j?.ResponseCode !== 0) throw new Error("login refused; not retried");
  s.key = key; return s; // a recorder answers with no key; its requests then go without randomKey
}
export async function get(s: S, path: string, q = "") {
  const parts = [q, s.key ? `randomKey=${encodeURIComponent(s.key)}` : ""].filter(Boolean);
  const uri = parts.length ? `${path}?${parts.join("&")}` : path;
  const r = await s.f(s.base + uri, { headers: { accept: "application/json", authorization: await dig(s, "GET", uri) }, signal: AbortSignal.timeout(TIMEOUT) });
  const t = await r.text().catch(() => ""); let j: any = null; try { j = env(JSON.parse(t)); } catch { /* */ }
  return { http: r.status, json: j, text: j ? undefined : t.slice(0, 500) };
}
