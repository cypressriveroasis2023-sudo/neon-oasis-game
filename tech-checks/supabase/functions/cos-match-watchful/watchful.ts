// Watchful arming schedule of one site, for Match Watchful. READ ONLY in Watchful: sign in and read one site's weekly
// arming schedule. Copied from cos-sd-check/watchful.ts. Sign-in copied from holiday-watchful (v14), the way Watchful's own website signs in,
// as the dedicated automation user (secrets WATCHFUL_BOT_EMAIL / WATCHFUL_BOT_PASSWORD; never James's own login). One try.
const ISSUER = "https://api.auth.watchful.cloud/";
const ADMIN = "https://api.admin.watchful.cloud/";
const ALLOWED = ["api.auth.watchful.cloud", "auth.watchful.cloud", "api.admin.watchful.cloud", "v2.watchful.co.nz"];
const TENANT = "fa90f66b-5a94-4dbd-a26e-ff892de0633e";   // Cameras Onsite tenant in Watchful
const CUSTOMER = "2d635ff8-7d20-40be-a497-be09c7a635ab"; // "Cameras On Site" customer in Watchful
const REDIRECT = "https://v2.watchful.co.nz/login/callback";

async function wf(url: string, init: RequestInit = {}) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !ALLOWED.includes(u.hostname)) throw new Error(`blocked host ${u.hostname}`);
  if ((init.method ?? "GET").toUpperCase() !== "GET" && u.hostname === "api.admin.watchful.cloud") throw new Error("only reads are allowed in Watchful");
  return await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(15000) });
}
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
class Jar {
  c = new Map<string, string>();
  take(r: Response) { const list = (r.headers as any).getSetCookie ? (r.headers as any).getSetCookie() as string[] : [];
    for (const line of list) { const kv = line.split(";")[0]; const i = kv.indexOf("="); if (i > 0) this.c.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim()); } }
  header() { return [...this.c.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
}

export async function signIn(email: string, password: string): Promise<string> {
  const jar = new Jar();
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const state = b64url(crypto.getRandomValues(new Uint8Array(12)));
  const az = new URL(ISSUER + "connect/authorize");
  for (const [k, v] of Object.entries({ response_type: "code", client_id: "web-portal", redirect_uri: REDIRECT, scope: "openid offline_access", state, code_challenge: challenge, code_challenge_method: "S256" })) az.searchParams.set(k, v);
  const a = await wf(az.toString()); jar.take(a); await a.text().catch(() => "");
  const loc1 = a.headers.get("location"); const request = loc1 ? new URL(loc1, az).searchParams.get("request") : null;
  if (!request) throw new Error("watchful: no sign-in request");
  const head = { accept: "application/json", origin: "https://auth.watchful.cloud", referer: "https://auth.watchful.cloud/" };
  const si = await wf(ISSUER + `account/api/sign-in?request=${encodeURIComponent(request)}`, { headers: { ...head, cookie: jar.header() } }); jar.take(si);
  const sij: any = await si.json().catch(() => null);
  if (typeof sij?.csrf !== "string") throw new Error("watchful: no csrf");
  const pw = await wf(ISSUER + "account/api/password", { method: "POST", headers: { ...head, "content-type": "application/json", "X-Watchful-Csrf": sij.csrf, cookie: jar.header() }, body: JSON.stringify({ request, email, password }) });
  jar.take(pw); const pj: any = await pw.json().catch(() => null);
  if (pj?.secondFactor) throw new Error("watchful: the automation user is asked for a second factor");
  if (typeof pj?.redirect !== "string") throw new Error("watchful: password not accepted");
  let url = new URL(pj.redirect, ISSUER).toString(), code: string | null = null;
  for (let i = 0; i < 5 && !code; i++) {
    const r = await wf(url, { headers: { cookie: jar.header() } }); jar.take(r); await r.text().catch(() => "");
    const loc = r.headers.get("location"); if (!loc) break;
    const nu = new URL(loc, url);
    if (nu.toString().startsWith(REDIRECT)) { code = nu.searchParams.get("code"); if (nu.searchParams.get("state") !== state) throw new Error("watchful: state mismatch"); break; }
    if (!ALLOWED.includes(nu.hostname)) throw new Error("watchful: unexpected redirect");
    url = nu.toString();
  }
  if (!code) throw new Error("watchful: no code");
  const t = await wf(ISSUER + "connect/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", client_id: "web-portal", code, code_verifier: verifier, redirect_uri: REDIRECT }) });
  const tj: any = await t.json().catch(() => ({}));
  if (!tj?.access_token) throw new Error("watchful: token refused");
  return tj.access_token;
}

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00`;
const integer = (v: unknown) => typeof v === "number" && Number.isInteger(v) ? v
  : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
/** Watchful's regular week is sparse: an omitted block is armed. A malformed block is not an omission. */
export function armedByDay(sc: any): Record<string, string[]> | null {
  const bs = integer(sc?.blockSize);
  if (!Array.isArray(sc?.blocks) || !(bs > 0) || 1440 % bs !== 0) return null;
  const per = 1440 / bs, armed: Record<string, string[]> = {};
  const blocks = new Map<number, boolean>();
  for (const b of sc.blocks) {
    const day = integer(b?.dayOfWeek), idx = integer(b?.blockIdx);
    if (!(day >= 0 && day < 7 && idx >= 0 && idx < per) || typeof b?.active !== "boolean") return null;
    const key = day * per + idx;
    if (blocks.has(key) && blocks.get(key) !== b.active) return null;
    blocks.set(key, b.active);
  }
  for (let d = 0; d < 7; d++) {
    const off = (i: number) => blocks.get(d * per + i) === false;
    const segs: string[] = []; let i = 0;
    while (i < per) {
      if (off(i)) { i++; continue; }
      let k = i; while (k + 1 < per && !off(k + 1)) k++;
      const endMin = (k + 1) * bs;
      segs.push(`${hhmm(i * bs)}-${endMin >= 1440 ? "23:59:59" : hhmm(endMin)}`);
      i = k + 1;
    }
    armed[String(d)] = segs;
  }
  return armed;
}

/** One Cameras Onsite site in Watchful with its arming schedule. Read only. */
export async function readSite(token: string, projectId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) throw new Error("watchful: bad site id");
  const H = { authorization: `Bearer ${token}`, accept: "application/json", "X-Tenant-Id": TENANT };
  const p = await wf(ADMIN + `Customer/${CUSTOMER}/project/${projectId}`, { headers: H });
  if (p.status !== 200) throw new Error(`watchful: site read failed (HTTP ${p.status})`);
  const pj: any = await p.json().catch(() => null);
  const project = pj?.project;
  // The GET is scoped to one project and cannot follow redirects. Check its ID if the detail response echoes it.
  if (project?.id !== undefined && (typeof project.id !== "string" || project.id.toLowerCase() !== projectId.toLowerCase())) {
    throw new Error("watchful: could not verify the linked site id");
  }
  // All camera calendars share this regular schedule, including light and sound.
  const armed = armedByDay(project?.schedule);
  if (!armed) throw new Error(`watchful: no readable schedule (HTTP ${p.status})`);
  return { id: projectId, name: String(project.name ?? ""), tz: (project.timeZone ?? null) as string | null, archived: !!project.archivedAt, armed };
}
