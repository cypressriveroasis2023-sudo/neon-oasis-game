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
/** Watchful's schedule blocks -> armed windows per day ("0" = Sunday), the same shape the holiday snapshot keeps. */
export function armedByDay(sc: any): Record<string, string[]> | null {
  const bs = Number(sc?.blockSize);
  if (!Array.isArray(sc?.blocks) || !(bs > 0) || 1440 % bs !== 0) return null;
  const off = new Set<string>();
  for (const b of sc.blocks) if (b?.active === false) off.add(`${Number(b.dayOfWeek)}:${Number(b.blockIdx)}`);
  const per = 1440 / bs, armed: Record<string, string[]> = {};
  for (let d = 0; d < 7; d++) {
    const segs: string[] = []; let i = 0;
    while (i < per) {
      if (off.has(`${d}:${i}`)) { i++; continue; }
      let k = i; while (k + 1 < per && !off.has(`${d}:${k + 1}`)) k++;
      const endMin = (k + 1) * bs;
      segs.push(`${hhmm(i * bs)}-${endMin >= 1440 ? "23:59:59" : hhmm(endMin)}`);
      i = k + 1;
    }
    armed[String(d)] = segs;
  }
  return armed;
}

/** Every live Cameras Onsite site in Watchful with its arming schedule. Read only. */
export async function readSchedules(token: string, budgetMs = 100_000) {
  const H = { authorization: `Bearer ${token}`, accept: "application/json", "X-Tenant-Id": TENANT };
  const started = Date.now();
  const r = await wf(ADMIN + `Customer/${CUSTOMER}/project/search?pageSize=500`, { headers: H });
  const j: any = await r.json().catch(() => null);
  const sites = ((j?.rows ?? []) as any[]).filter((x) => !x?.archivedAt).map((x) => ({ id: String(x.id), name: String(x.name ?? "") }));
  const out: { id: string; name: string; tz: string | null; armed: Record<string, string[]> }[] = [], failed: string[] = [];
  const queue = [...sites];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (;;) { const s = queue.shift(); if (!s) return;
      if (Date.now() - started > budgetMs) { failed.push(s.name + ": out of time"); continue; }
      try {
        const p = await wf(ADMIN + `Customer/${CUSTOMER}/project/${s.id}`, { headers: H });
        const pj: any = await p.json().catch(() => null);
        const armed = armedByDay(pj?.project?.schedule);
        if (!armed) { failed.push(s.name + `: no readable schedule (HTTP ${p.status})`); continue; }
        out.push({ id: s.id, name: pj?.project?.name ?? s.name, tz: pj?.project?.timeZone ?? null, armed });
      } catch (e) { failed.push(s.name + ": " + String((e as Error)?.message || e).slice(0, 80)); }
    }
  }));
  return { sites: sites.length, read: out, failed };
}

/** Every live site with how it is set right now (arm mode, how many cameras). One read. Used by cos-site-watch. */
export async function readSites(token: string) {
  const H = { authorization: `Bearer ${token}`, accept: "application/json", "X-Tenant-Id": TENANT };
  const r = await wf(ADMIN + "Monitoring/projects/search?PageNumber=1&PageSize=500&SortBy=name&SortDir=Ascending&Filter.Operator=And&includeArchived=false", { headers: H });
  const j: any = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(j?.rows)) throw new Error(`watchful: site list HTTP ${r.status}`);
  if (Number(j.totalRows) > j.rows.length) throw new Error("watchful: site list came back cut short");
  return (j.rows as any[]).filter((x) => x?.companyId === CUSTOMER && !x.archivedAt).map((x) => ({ id: String(x.id), name: String(x.name ?? "").trim(), address: String(x.address1 ?? ""),
    profile: String(x.armProfile ?? ""), devices: Number(x.secondaryDevicesCount) || 0, disarmedUntil: typeof x.disarmedUntil === "string" ? x.disarmedUntil : null }));
}
/** One site: who monitors it, its Stages account and how many minutes a week it is armed. */
export async function readSiteDetail(token: string, id: string) {
  const H = { authorization: `Bearer ${token}`, accept: "application/json", "X-Tenant-Id": TENANT };
  const r = await wf(ADMIN + `Customer/${CUSTOMER}/project/${encodeURIComponent(id)}`, { headers: H });
  const p: any = (await r.json().catch(() => null))?.project;
  if (!r.ok || !p) return null;
  const s = p.schedule, size = Number(s?.blockSize);
  const off = Array.isArray(s?.blocks) ? new Set(s.blocks.filter((b: any) => b?.active === false).map((b: any) => `${b.dayOfWeek}:${b.blockIdx}`)).size : null;
  const acct = Object.values(p.externalServiceOptions ?? {}).map((x: any) => x?.monitoring_center_id).find((x) => typeof x === "string" && x);
  return { companies: (Array.isArray(p.monitoringCompanies) ? p.monitoringCompanies : []).map((c: any) => String(c?.monitoringCompanyName ?? "")).filter(Boolean),
    armedMinutes: off === null || !(size > 0) ? null : Math.max(0, 7 * 1440 - off * size), account: (acct as string) ?? null };
}
/** One site's own log, newest first: who changed its arm mode and when. */
export async function readSiteLog(token: string, id: string) {
  const H = { authorization: `Bearer ${token}`, accept: "application/json", "X-Tenant-Id": TENANT };
  const q = new URLSearchParams({ PageNumber: "1", PageSize: "50", SortBy: "occurred", SortDir: "Descending", "Filter.Operator": "And",
    "Filter.Filters[0][action]": "Eq", "Filter.Filters[0][field]": "projectId", "Filter.Filters[0][value]": id,
    "Filter.Filters[1][action]": "Eq", "Filter.Filters[1][field]": "action", "Filter.Filters[1][value]": "ArmProfileChanged" });
  const r = await wf(ADMIN + "Monitoring/project/audit/search?" + q, { headers: H });
  const j: any = await r.json().catch(() => null);
  return r.ok && Array.isArray(j?.rows) ? j.rows as any[] : [];
}
