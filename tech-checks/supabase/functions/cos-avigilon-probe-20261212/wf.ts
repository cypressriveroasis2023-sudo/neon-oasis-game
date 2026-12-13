// Watchful arming schedules for the nightly schedule check. READ ONLY in Watchful: sign in, list the Cameras Onsite sites,
// read each site's weekly arming schedule. Sign-in copied from holiday-watchful (v14), the way Watchful's own website signs in,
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

export const ADMIN_BASE = ADMIN;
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


export async function listProjects(token: string) {
  const H = { authorization: `Bearer ${token}`, accept: "application/json", "X-Tenant-Id": TENANT };
  const r = await wf(ADMIN + `Customer/${CUSTOMER}/project/search?pageSize=500`, { headers: H });
  const j: any = await r.json().catch(() => null);
  return ((j?.rows ?? []) as any[]).map((x) => ({ id: String(x.id), name: String(x.name ?? ""), archived: !!x?.archivedAt }));
}
export async function getProject(token: string, id: string) {
  const H = { authorization: `Bearer ${token}`, accept: "application/json", "X-Tenant-Id": TENANT };
  const p = await wf(ADMIN + `Customer/${CUSTOMER}/project/${id}`, { headers: H });
  const pj: any = await p.json().catch(() => null);
  if (pj?.project?.schedule?.blocks) pj.project.schedule.blocks = `[${pj.project.schedule.blocks.length} blocks omitted]`;
  return { status: p.status, project: pj?.project ?? pj };
}
export async function getAny(token: string, pathAndQuery: string) {
  const H = { authorization: `Bearer ${token}`, accept: "application/json", "X-Tenant-Id": TENANT };
  const p = await wf(ADMIN + pathAndQuery.replace(/^\//, ""), { headers: H });
  const txt = await p.text().catch(() => "");
  let body: any = txt; try { body = JSON.parse(txt); } catch { /* */ }
  return { status: p.status, body };
}
