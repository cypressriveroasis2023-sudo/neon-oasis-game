// holiday-watchful — Watchful calendar step of the COS holiday schedule.
// 2026-12-10, James Martin: run the Watchful step on the server with a dedicated
// Watchful user ("we can do this"; secrets WATCHFUL_BOT_EMAIL / WATCHFUL_BOT_PASSWORD
// added by James in Supabase). Stage 1: {"mode":"diagnose_auth"} — reads Watchful's
// public sign-in pages only, sends no email or password, changes nothing.
// v2: also lists the NAMES (never values) of secrets that look like the Watchful ones.
// v3: {"mode":"test_login"} — ONE sign-in try as the COS automation user (password grant
// at Watchful's own token endpoint), then reads /Auth/profile. Never returns or stores a
// token or password; changes nothing in Watchful.
// v5 (15:10, James: the Watchful login secrets "should not be jmartin"): reads ONLY
// WATCHFUL_BOT_EMAIL / WATCHFUL_BOT_PASSWORD. The older WATCHULF_ADMIN / WATCHFUL_PASS
// secrets are never used by this function.
// v6: {"mode":"test_login"} now signs in the way Watchful's own website does
// (authorize -> /account/api/sign-in -> /account/api/password -> code -> token), one
// try, then READS ONLY: /Auth/profile and the Solar Spotter 058 Test calendar events.
// No token or password is returned or stored. Nothing is added or changed in Watchful.
// v7: {"mode":"read","paths":[...]} signs in once and sends GET requests only (to
// api.admin.watchful.cloud), returning each reply's shape and a small sample. Used to
// learn the site list so form sites can be matched to Watchful sites. Read-only.
// v8: {"mode":"match"} reads Watchful's site list (read-only) and saves, per holiday form
// site, the Watchful site it matches in holiday_watchful_sites: exact (same name once
// tidied), close (best guess, a person confirms) or none. Never replaces a manual match.
// v9: {"mode":"calendar_test"} adds the two holiday events to the Solar Spotter 058 Test
// calendar only, reads them back, deletes exactly those, and reads back again.
// v10 (15:45, James: "Yes, let me know when I can check it"): calendar_test takes
// {"only":"christmas","keep":true} to add one test event and leave it for a look;
// {"mode":"calendar_cleanup"} deletes only events named "COS Holiday TEST - " on SS058 Test.
// v11 (16:00, James: "yes, build it now"): {"mode":"holiday_sync"} is the real Watchful job. Each
// answered site's calendar is made to hold exactly the "COS Holiday - " events its answer needs (Armed);
// hand-made events are never touched. Dry run unless {"live":true,"confirm":"WATCHFUL HOLIDAY SYNC"}.
// Every action is logged in holiday_watchful_events.
// v14 (2026-12-11): sites in holiday_site_windows get longer event end times (Knights Estates: to Dec 28 and Jan 4, 7 AM).
// v15 (2026-12-18): and custom start times (Harvey Cleary Viridian: from Dec 23 2 PM).
// v16 (2026-12-20, James: "I want to build an area with a calendar where we can set holidays through out the year"):
// {"label": "<holiday_calendar label>"} runs holiday_sync / snapshot_schedules for a COS holiday-calendar holiday:
// one event "COS Holiday - <name> <year>" from the holiday's window (or the site's own times in holiday_site_windows,
// christmas_* columns), choices normal / closed, times in Central with summer time. Without "label" it is the
// Christmas / New Year 2026 job exactly as before, except that each job now only counts and removes ITS OWN
// event names, so two holidays' events never remove each other.
// v17 (2026-12-21, James: "yes" to a per-site "Put back to normal now" button): holiday_sync with {"putback":true,
// "sites":[...]} (sites required) may also remove this job's own events at THOSE sites that have already started or
// start within the hour: the person pressed Put back to normal, so the site's answer is now No change. Every other
// site, and every run without putback, keeps the old rule (a started event is held for a person to decide).
import { createClient } from "npm:@supabase/supabase-js@2";

const ISSUER = "https://api.auth.watchful.cloud/";
const ALLOWED = ["api.auth.watchful.cloud", "auth.watchful.cloud", "api.admin.watchful.cloud", "v2.watchful.co.nz"];
async function wf(url: string, init: RequestInit = {}) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !ALLOWED.includes(u.hostname)) throw new Error(`blocked host ${u.hostname}`);
  return await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(15000) });
}
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const scrub = (s: string) => s.replace(/[A-Za-z0-9+\/=_-]{40,}/g, "<long>");
const ADMIN = "https://api.admin.watchful.cloud/";
const TENANT = "fa90f66b-5a94-4dbd-a26e-ff892de0633e";            // Cameras Onsite tenant in Watchful
const SS058_TEST_PROJECT = "01a231e7-ce52-73f1-b3da-17cf91af2050"; // Solar Spotter 058 Test (Test Mode)
const REDIRECT = "https://v2.watchful.co.nz/login/callback";
const CUSTOMER = "2d635ff8-7d20-40be-a497-be09c7a635ab";           // "Cameras On Site" customer in Watchful
const DEFAULT_LABEL = "christmas_newyear_2026";
/** Site name tidied for matching: lower case, & -> and, punctuation and dashes to spaces. */
const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/&/g, " and ").replace(/[\u2013\u2014]/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
/** Word-overlap similarity of two tidied names (0..1). */
function sim(a: string, b: string): number {
  const A = new Set(a.split(" ").filter((w) => w.length > 1)), B = new Set(b.split(" ").filter((w) => w.length > 1));
  if (!A.size || !B.size) return 0;
  let both = 0; for (const w of A) if (B.has(w)) both++;
  return (2 * both) / (A.size + B.size);
}

/** Cookie jar for the sign-in pages (names and values stay inside this function). */
class Jar {
  c = new Map<string, string>();
  take(r: Response) {
    const list = (r.headers as any).getSetCookie ? (r.headers as any).getSetCookie() as string[] : [];
    for (const line of list) { const kv = line.split(";")[0]; const i = kv.indexOf("="); if (i > 0) this.c.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim()); }
  }
  header() { return [...this.c.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
  names() { return [...this.c.keys()]; }
}

/** Sign in the way Watchful's own website does. One password try. Returns the access token to the caller only. */
async function signIn(email: string, password: string, steps: any[]): Promise<{ ok: boolean; access?: string; result: string; detail?: string }> {
  const jar = new Jar();
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const state = b64url(crypto.getRandomValues(new Uint8Array(12)));
  const az = new URL(ISSUER + "connect/authorize");
  for (const [k, v] of Object.entries({ response_type: "code", client_id: "web-portal", redirect_uri: REDIRECT, scope: "openid offline_access", state, code_challenge: challenge, code_challenge_method: "S256" })) az.searchParams.set(k, v);
  const a = await wf(az.toString()); jar.take(a); await a.text().catch(() => "");
  const loc1 = a.headers.get("location");
  const request = loc1 ? new URL(loc1, az).searchParams.get("request") : null;
  steps.push({ step: "authorize", http: a.status, got_request: !!request, cookies: jar.names() });
  if (!request) return { ok: false, result: "no_sign_in_request" };
  const si = await wf(ISSUER + `account/api/sign-in?request=${encodeURIComponent(request)}`, { headers: { accept: "application/json", cookie: jar.header(), origin: "https://auth.watchful.cloud", referer: "https://auth.watchful.cloud/" } });
  jar.take(si);
  const sij: any = await si.json().catch(() => null);
  steps.push({ step: "sign_in_page", http: si.status, got_csrf: typeof sij?.csrf === "string", providers: sij?.providers ?? null, app: sij?.app ?? null, cookies: jar.names() });
  if (typeof sij?.csrf !== "string") return { ok: false, result: "no_csrf" };
  const pw = await wf(ISSUER + "account/api/password", { method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", "X-Watchful-Csrf": sij.csrf, cookie: jar.header(), origin: "https://auth.watchful.cloud", referer: "https://auth.watchful.cloud/" },
    body: JSON.stringify({ request, email, password }) });
  jar.take(pw);
  const pj: any = await pw.json().catch(() => null);
  steps.push({ step: "password", http: pw.status, error: pj?.error ?? null, second_factor: pj?.secondFactor ?? null, got_redirect: typeof pj?.redirect === "string", cookies: jar.names() });
  if (pj?.secondFactor) return { ok: false, result: "needs_second_factor", detail: `Watchful asks this user for a ${pj.secondFactor} code; turn two-step sign-in off for the automation user` };
  if (typeof pj?.redirect !== "string") return { ok: false, result: pj?.error ?? "password_not_accepted" };
  let url = new URL(pj.redirect, ISSUER).toString();
  let code: string | null = null;
  for (let i = 0; i < 5 && !code; i++) {
    const r = await wf(url, { headers: { cookie: jar.header() } }); jar.take(r); await r.text().catch(() => "");
    const loc = r.headers.get("location");
    steps.push({ step: `follow_${i}`, http: r.status, to: loc ? new URL(loc, url).host + new URL(loc, url).pathname : null });
    if (!loc) break;
    const nu = new URL(loc, url);
    if (nu.toString().startsWith(REDIRECT)) { code = nu.searchParams.get("code"); if (nu.searchParams.get("state") !== state) return { ok: false, result: "state_mismatch" }; break; }
    if (!ALLOWED.includes(nu.hostname)) return { ok: false, result: "unexpected_redirect", detail: nu.hostname };
    url = nu.toString();
  }
  if (!code) return { ok: false, result: "no_code" };
  const t = await wf(ISSUER + "connect/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", client_id: "web-portal", code, code_verifier: verifier, redirect_uri: REDIRECT }) });
  const tj: any = await t.json().catch(() => ({}));
  steps.push({ step: "token", http: t.status, error: tj?.error ?? null, got_access: !!tj?.access_token, got_refresh: !!tj?.refresh_token, expires_in: tj?.expires_in ?? null });
  if (!tj?.access_token) return { ok: false, result: "token_refused", detail: tj?.error_description ?? null };
  return { ok: true, access: tj.access_token, result: "signed_in" };
}

Deno.serve(async (req: Request) => {
  const reply = (st: number, b: unknown) => new Response(JSON.stringify(b, null, 2), { status: st, headers: { "content-type": "application/json" } });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: ok } = await db.rpc("verify_camera_health_cron_secret", { candidate: req.headers.get("x-camera-cron-secret") ?? "" });
  if (ok !== true) return reply(403, { ok: false, error: "caller not recognised" });
  const body = await req.json().catch(() => ({})) as any;
  // v16: a COS holiday-calendar holiday, or the Christmas / New Year 2026 job.
  const LABEL = typeof body?.label === "string" && /^[a-z0-9_]{3,60}$/.test(body.label) ? body.label : DEFAULT_LABEL;
  let cal: any = null;
  if (LABEL !== DEFAULT_LABEL) {
    const { data: c } = await db.from("holiday_calendar").select("label, name, holiday_date, start_local, end_local, status, legacy").eq("label", LABEL).maybeSingle();
    if (!c || c.legacy) return reply(400, { ok: false, error: `no calendar holiday "${LABEL}"` });
    if (!["holiday_sync", "snapshot_schedules"].includes(String(body?.mode))) return reply(400, { ok: false, error: "a calendar holiday only runs holiday_sync or snapshot_schedules" });
    cal = c;
  }
  /** Central wall time 'YYYY-MM-DDTHH:MM:SS[.000Z]' as a real instant, summer time included. */
  const centralMs = (floating: string) => {
    const base = Date.parse(String(floating).slice(0, 19) + "Z");
    const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const wall = (ms: number) => { const q = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return Date.UTC(+q.year, +q.month - 1, +q.day, +q.hour % 24, +q.minute, +q.second); };
    let g = base + 6 * 3600_000; for (let i = 0; i < 3; i++) g += base - wall(g); return g;
  };
  const out: any = { secrets_present: { email: !!Deno.env.get("WATCHFUL_BOT_EMAIL"), password: !!Deno.env.get("WATCHFUL_BOT_PASSWORD") },
    // names only, never values: helps find a secret saved under a slightly different name
    secret_names_like_watchful: Object.keys(Deno.env.toObject()).filter((k) => /WATCH|BOT|WF_/i.test(k)) };
  const user = Deno.env.get("WATCHFUL_BOT_EMAIL") ?? "";
  const pass = Deno.env.get("WATCHFUL_BOT_PASSWORD") ?? "";
  out.user_looks_like_email = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(user.trim());
  out.user_domain = user.includes("@") ? user.split("@")[1].toLowerCase().trim() : null;
  out.user_is_james = /^jmartin@/i.test(user.trim());
  if (body?.mode === "test_login") {
    if (!user || !pass) return reply(200, { ok: false, ...out, result: "secrets_missing" });
    const steps: any[] = [];
    try {
      const tok = await signIn(user.trim(), pass, steps);
      out.steps = steps;
      if (!tok.ok) return reply(200, { ok: false, ...out, result: tok.result, detail: tok.detail ?? null });
      const H = { authorization: `Bearer ${tok.access}`, accept: "application/json", "X-Tenant-Id": TENANT };
      const p = await wf(ADMIN + "Auth/profile", { headers: H });
      const pj: any = await p.json().catch(() => null);
      const u = pj?.user ?? pj ?? {};
      out.profile = { http: p.status, keys: pj ? Object.keys(pj).slice(0, 20) : null, email: u?.email ?? null, name: u?.name ?? u?.fullName ?? null,
        roles: u?.roles ?? null, tenants: Array.isArray(u?.availableTenants) ? u.availableTenants.map((t: any) => t?.name ?? t?.tenantName ?? t?.tenantId).slice(0, 5) : null };
      const project = String(body?.project_id ?? SS058_TEST_PROJECT);
      const c = await wf(ADMIN + `Calendar/${project}/calendar`, { headers: H });
      const cj: any = await c.json().catch(() => null);
      out.calendar = { http: c.status, calendarId: cj?.calendarId ?? null, keys: cj ? Object.keys(cj).slice(0, 12) : null };
      if (cj?.calendarId) {
        const e = await wf(ADMIN + `Calendar/${cj.calendarId}/events`, { headers: H });
        const ej: any = await e.json().catch(() => null);
        const evs = Array.isArray(ej?.calendarEvents) ? ej.calendarEvents : [];
        out.events = { http: e.status, count: evs.length, region: ej?.region ?? null, sample_keys: evs[0] ? Object.keys(evs[0]) : null, sample: evs.slice(0, 3) };
      }
      return reply(200, { ok: true, ...out, result: "signed_in_and_read" });
    } catch (e) {
      out.steps = steps;
      return reply(200, { ok: false, ...out, result: "error", detail: String((e as any)?.message || e).slice(0, 200) });
    }
  }
  if (body?.mode === "read") {
    if (!user || !pass) return reply(200, { ok: false, ...out, result: "secrets_missing" });
    const steps: any[] = [];
    const tok = await signIn(user.trim(), pass, steps);
    if (!tok.ok) return reply(200, { ok: false, ...out, steps, result: tok.result });
    const H = { authorization: `Bearer ${tok.access}`, accept: "application/json", "X-Tenant-Id": TENANT };
    const shape = (v: any, d = 0): any => Array.isArray(v) ? { array: v.length, first: d < 2 && v.length ? shape(v[0], d + 1) : null }
      : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).slice(0, 30).map(([k, x]) => [k, d < 2 ? shape(x, d + 1) : typeof x])) : typeof v;
    out.reads = [];
    for (const path of (Array.isArray(body?.paths) ? body.paths : []).map(String).slice(0, 10)) {
      if (!/^[A-Za-z0-9\/_\-?=&.%]+$/.test(path)) { out.reads.push({ path, error: "bad path" }); continue; }
      const r = await wf(ADMIN + path.replace(/^\//, ""), { headers: H });
      const j: any = await r.json().catch(() => null);
      out.reads.push({ path, http: r.status, shape: shape(j), sample: body?.sample ? JSON.parse(JSON.stringify(j, (k, v) => (typeof v === "string" && v.length > 120 ? v.slice(0, 120) : v))) : undefined });
    }
    return reply(200, { ok: true, ...out, result: "read" });
  }
  if (body?.mode === "match") {
    if (!user || !pass) return reply(200, { ok: false, ...out, result: "secrets_missing" });
    const steps: any[] = [];
    const tok = await signIn(user.trim(), pass, steps);
    if (!tok.ok) return reply(200, { ok: false, ...out, steps, result: tok.result });
    const H = { authorization: `Bearer ${tok.access}`, accept: "application/json", "X-Tenant-Id": TENANT };
    const r = await wf(ADMIN + `Customer/${CUSTOMER}/project/search?pageSize=500`, { headers: H });
    const j: any = await r.json().catch(() => null);
    const sites = ((j?.rows ?? []) as any[]).filter((x) => !x?.archivedAt).map((x) => ({ id: String(x.id), name: String(x.name ?? ""), tz: x.timeZone ?? null, n: norm(x.name) }));
    out.watchful_sites = sites.length;
    const { data: forms } = await db.from("holiday_form_sends").select("site_label, status").eq("holiday_label", LABEL);
    const { data: manual } = await db.from("holiday_watchful_sites").select("site_label").eq("holiday_label", LABEL).eq("match_kind", "manual");
    const keep = new Set(((manual ?? []) as any[]).map((m) => m.site_label));
    const rows: any[] = [];
    for (const f of (forms ?? []) as any[]) {
      if (keep.has(f.site_label) || f.status === "test") continue;
      const fn = norm(f.site_label);
      let best: any = null, bestScore = 0;
      for (const s2 of sites) {
        const sc = s2.n === fn ? 1 : sim(fn, s2.n);
        if (sc > bestScore) { bestScore = sc; best = s2; }
      }
      const kind = bestScore === 1 ? "exact" : bestScore >= 0.5 ? "close" : "none";
      rows.push({ holiday_label: LABEL, site_label: f.site_label, watchful_project_id: kind === "none" ? null : best?.id ?? null,
        watchful_name: kind === "none" ? (best ? `best guess was "${best.name}"` : null) : best?.name ?? null, watchful_timezone: kind === "none" ? null : best?.tz ?? null,
        match_kind: kind, match_score: Math.round(bestScore * 100) / 100, confirmed: kind === "exact", matched_at: new Date().toISOString(), notes: null });
    }
    if (rows.length) {
      const { error } = await db.from("holiday_watchful_sites").upsert(rows, { onConflict: "holiday_label,site_label" });
      if (error) return reply(500, { ok: false, ...out, error: error.message });
    }
    out.summary = { exact: rows.filter((x) => x.match_kind === "exact").length, close: rows.filter((x) => x.match_kind === "close").length, none: rows.filter((x) => x.match_kind === "none").length };
    out.close = rows.filter((x) => x.match_kind === "close").map((x) => ({ form: x.site_label, watchful: x.watchful_name, score: x.match_score }));
    out.none = rows.filter((x) => x.match_kind === "none").map((x) => ({ form: x.site_label, hint: x.watchful_name }));
    return reply(200, { ok: true, ...out, result: "matched" });
  }
  if (body?.mode === "calendar_test") {
    // v9 (15:45, James: "do this once you remove the two manhatten locations and retry spotter 001"):
    // on the Solar Spotter 058 Test calendar ONLY: add the two holiday events, read them back,
    // delete exactly the events this run added, read back again. Any other site is refused.
    if (!user || !pass) return reply(200, { ok: false, ...out, result: "secrets_missing" });
    const steps: any[] = [];
    const tok = await signIn(user.trim(), pass, steps);
    if (!tok.ok) return reply(200, { ok: false, ...out, steps, result: tok.result });
    const H = { authorization: `Bearer ${tok.access}`, accept: "application/json", "content-type": "application/json", "X-Tenant-Id": TENANT };
    const short = async (r: Response) => { const t = await r.text().catch(() => ""); let j: any = null; try { j = JSON.parse(t); } catch { /* text */ } return { http: r.status, json: j, text: j ? null : scrub(t).slice(0, 300) }; };
    const c = await wf(ADMIN + `Calendar/${SS058_TEST_PROJECT}/calendar`, { headers: H });
    const cal = String(((await c.json().catch(() => null)) as any)?.calendarId ?? "");
    if (!cal) return reply(200, { ok: false, ...out, result: "no_calendar", http: c.status });
    out.calendar_id = cal;
    const list = async () => { const e = await wf(ADMIN + `Calendar/${cal}/events`, { headers: H }); const j: any = await e.json().catch(() => null); return { http: e.status, region: j?.region ?? null, events: (Array.isArray(j?.calendarEvents) ? j.calendarEvents : []) as any[] }; };
    const before = await list();
    out.before = { http: before.http, region: before.region, count: before.events.length };
    const beforeIds = new Set(before.events.map((e) => String(e?.id ?? e?.calendarEventId ?? JSON.stringify(e))));
    const wanted = [
      { name: "COS Holiday TEST - Christmas", description: "COS holiday automation test (deleted right after)", startDate: "2026-12-24T18:00:00.000Z", endDate: "2026-12-26T07:00:00.000Z", armingEventType: "Armed", isEnabled: true },
      { name: "COS Holiday TEST - New Year", description: "COS holiday automation test (deleted right after)", startDate: "2026-12-31T18:00:00.000Z", endDate: "2027-01-02T07:00:00.000Z", armingEventType: "Armed", isEnabled: true },
    ];
    const pick = body?.only ? wanted.filter((w) => w.name.toLowerCase().includes(String(body.only).toLowerCase())) : wanted;
    out.create = [];
    for (const w of pick) out.create.push({ name: w.name, sent: { start: w.startDate, end: w.endDate }, reply: await short(await wf(ADMIN + `Calendar/${cal}/create`, { method: "POST", headers: H, body: JSON.stringify(w) })) });
    const mid = await list();
    const ours = mid.events.filter((e) => !beforeIds.has(String(e?.id ?? e?.calendarEventId ?? JSON.stringify(e))) && String(e?.name ?? "").startsWith("COS Holiday TEST - "));
    out.read_back = { http: mid.http, region: mid.region, count: mid.events.length, ours: ours.map((e) => e) };
    if (body?.keep === true) return reply(200, { ok: ours.length === pick.length, ...out, result: ours.length === pick.length ? "added_and_kept" : "check_details" });
    out.delete = [];
    for (const e of ours) out.delete.push({ name: e?.name ?? null, reply: await short(await wf(ADMIN + `Calendar/${cal}/delete`, { method: "DELETE", headers: H, body: JSON.stringify(e) })) });
    const after = await list();
    const left = after.events.filter((e) => String(e?.name ?? "").startsWith("COS Holiday TEST - "));
    out.after = { http: after.http, count: after.events.length, test_events_left: left.map((e) => ({ id: e?.id ?? null, name: e?.name ?? null })) };
    const pass_ = ours.length === 2 && left.length === 0 && after.events.length === before.events.length;
    return reply(200, { ok: pass_, ...out, result: pass_ ? "added_read_back_deleted" : "check_details" });
  }
  if (body?.mode === "holiday_sync") {
    // v11 (16:00, James: "yes, build it now"): the real Watchful holiday job.
    // For each site whose latest form answer is recorded, make the site's Watchful calendar hold
    // exactly the COS holiday events that answer needs (Armed). Only events named "COS Holiday - "
    // are ever added or removed; events anyone added by hand are never touched.
    // Default is a DRY RUN. Live needs {"live":true,"confirm":"WATCHFUL HOLIDAY SYNC"}.
    // {"simulate":[{"choice":"..."}]} tests the whole path on Solar Spotter 058 Test only.
    const live = body?.live === true;
    // v17: sites a person just put back to normal; only these may lose an event that has started.
    const putbackSites: string[] = body?.putback === true && Array.isArray(body?.sites) ? body.sites.map(String) : [];
    if (body?.putback === true && !putbackSites.length) return reply(400, { ok: false, error: "putback needs the sites" });
    if (live && body?.confirm !== "WATCHFUL HOLIDAY SYNC") return reply(400, { ok: false, error: 'a live run needs confirm "WATCHFUL HOLIDAY SYNC"' });
    const started = Date.now();
    const runId = `wf-${new Date().toISOString()}-${crypto.randomUUID().slice(0, 6)}`;
    const EVENTS: Record<string, { name: string; start: string; end: string }> = cal
      ? { christmas: { name: `COS Holiday - ${cal.name} ${String(cal.holiday_date).slice(0, 4)}`, start: `${cal.start_local}.000Z`, end: `${cal.end_local}.000Z` } }
      : {
      christmas: { name: "COS Holiday - Christmas", start: "2026-12-24T18:00:00.000Z", end: "2026-12-26T07:00:00.000Z" },
      newyear: { name: "COS Holiday - New Year", start: "2026-12-31T18:00:00.000Z", end: "2027-01-02T07:00:00.000Z" },
      whole: { name: "COS Holiday - Whole Break", start: "2026-12-24T18:00:00.000Z", end: "2027-01-02T07:00:00.000Z" },
    };
    // A calendar holiday's one window is kept under the "christmas" key (and holiday_site_windows' christmas_* columns).
    const WANT: Record<string, string[]> = cal ? { normal: [], closed: ["christmas"] }
      : { normal: [], closed_christmas: ["christmas"], closed_both_holidays: ["christmas", "newyear"], closed_whole_break: ["whole"] };
    const OURS = "COS Holiday - ";
    // v16: this job's own event names only; another holiday's "COS Holiday - " events are left alone.
    const OUR_NAMES = new Set(Object.values(EVENTS).map((e) => e.name));
    const isOurs = (e: any) => OUR_NAMES.has(String(e?.name ?? ""));
    const same = (a: unknown, b: unknown) => Date.parse(String(a)) === Date.parse(String(b));
    /** Site-local wall time sent as "...Z" -> the real instant in Central time (Texas sites; CST = UTC-6 in Dec/Jan). */
    const ctInstant = (floating: string) => cal ? centralMs(floating) : Date.parse(floating) + 6 * 3600_000;

    // Which sites, and which answer.
    type Target = { site_label: string; project_id: string | null; choice: string; source: string; why?: string };
    const targets: Target[] = [];
    const skipped: any[] = [];
    if (Array.isArray(body?.simulate)) {
      for (const s of body.simulate) {
        if (s?.project_id && String(s.project_id) !== SS058_TEST_PROJECT) return reply(400, { ok: false, error: "simulate is only allowed on Solar Spotter 058 Test" });
        if (!(String(s?.choice) in WANT)) return reply(400, { ok: false, error: `simulate choice must be one of ${Object.keys(WANT).join(", ")}` });
        targets.push({ site_label: "Solar Spotter 058 Test (simulated)", project_id: SS058_TEST_PROJECT, choice: String(s.choice), source: "simulated" });
      }
    } else {
      const { data: ans, error: aErr } = await db.from("holiday_form_answers").select("site_label, choice, status, submitted_at, sheet_row")
        .eq("holiday_label", LABEL).in("status", ["recorded", "recorded_watchful_only"]);
      if (aErr) return reply(500, { ok: false, error: `answers read failed: ${aErr.message}` });
      const latest = new Map<string, any>();
      for (const a of (ans ?? []) as any[]) {
        const p = latest.get(a.site_label);
        if (!p || Date.parse(a.submitted_at) > Date.parse(p.submitted_at)) latest.set(a.site_label, a);
      }
      const { data: ws } = await db.from("holiday_watchful_sites").select("site_label, watchful_project_id").eq("holiday_label", LABEL);
      const pid = new Map(((ws ?? []) as any[]).map((w) => [w.site_label, w.watchful_project_id]));
      const { data: sends } = await db.from("holiday_form_sends").select("site_label, status").eq("holiday_label", LABEL);
      const st = new Map(((sends ?? []) as any[]).map((s) => [s.site_label, s.status]));
      const only: string[] | null = Array.isArray(body?.sites) ? body.sites.map(String) : null;
      for (const [site, a] of latest) {
        if (only && !only.includes(site)) continue;
        const status = st.get(site);
        if (!["ready", "sent"].includes(String(status))) { skipped.push({ site, choice: a.choice, why: `send-list status is ${status ?? "missing"}, not ready/sent` }); continue; }
        if (!(String(a.choice) in WANT)) { skipped.push({ site, choice: a.choice, why: "unknown choice" }); continue; }
        targets.push({ site_label: site, project_id: pid.get(site) ?? null, choice: String(a.choice), source: `form row ${a.sheet_row}` });
      }
    }

    // v14 (2026-12-11, James: "Do what he said to do"): per-site longer windows (holiday_site_windows).
    // A site listed there gets its Christmas / New Year / Whole Break events ending at its own later time.
    // v15 (2026-12-18, James: "you do it how they say it"): custom START times too (christmas_start_local /
    // newyear_start_local). Whole Break uses the Christmas start and the New Year end.
    const { data: winRows } = await db.from("holiday_site_windows").select("site_label, christmas_start_local, christmas_end_local, newyear_start_local, newyear_end_local").eq("holiday_label", LABEL);
    const win = new Map(((winRows ?? []) as any[]).map((w) => [String(w.site_label), w]));
    const endFor = (site: string, key: string, std: string) => {
      const w = win.get(site); if (!w) return std;
      const v = key === "christmas" ? w.christmas_end_local : w.newyear_end_local;
      return v ? `${v}.000Z` : std;
    };
    const startFor = (site: string, key: string, std: string) => {
      const w = win.get(site); if (!w) return std;
      const v = key === "newyear" ? w.newyear_start_local : w.christmas_start_local;
      return v ? `${v}.000Z` : std;
    };

    const log: any[] = [];
    const L = (t: Target, action: string, ev: { name?: string; start?: string; end?: string } | null, detail: string, id: string | null = null) =>
      log.push({ holiday_label: LABEL, run_id: runId, live, site_label: t.site_label, watchful_project_id: t.project_id, choice: t.choice,
        event_name: ev?.name ?? null, start_local: ev?.start ?? null, end_local: ev?.end ?? null, action, watchful_event_id: id, detail: detail.slice(0, 500) });
    const results: any[] = [];

    let H: Record<string, string> | null = null;
    if (targets.some((t) => t.project_id)) {
      const steps: any[] = [];
      const tok = await signIn(user.trim(), pass, steps);
      if (!tok.ok) return reply(200, { ok: false, ...out, steps, result: tok.result, detail: tok.detail ?? null });
      H = { authorization: `Bearer ${tok.access}`, accept: "application/json", "content-type": "application/json", "X-Tenant-Id": TENANT };
    }

    async function oneSite(t: Target) {
      const r: any = { site: t.site_label, choice: t.choice, source: t.source, kept: [], added: [], removed: [], held: [], manual_events: [] };
      results.push(r);
      if (!t.project_id) { r.result = "no_watchful_site"; L(t, "no_watchful_site", null, "no matching Watchful site; nothing changed"); return; }
      if (Date.now() - started > 120_000) { r.result = "not_reached"; L(t, "skipped", null, "out of time; run again"); return; }
      const c = await wf(ADMIN + `Calendar/${t.project_id}/calendar`, { headers: H! });
      const cal = String(((await c.json().catch(() => null)) as any)?.calendarId ?? "");
      if (!cal) { r.result = "failed"; L(t, "failed", null, `no calendar for this Watchful site (HTTP ${c.status})`); return; }
      const list = async () => { const e = await wf(ADMIN + `Calendar/${cal}/events`, { headers: H! }); const j: any = await e.json().catch(() => null);
        if (!e.ok || !Array.isArray(j?.calendarEvents)) throw new Error(`events read failed (HTTP ${e.status})`); return j.calendarEvents as any[]; };
      let events = await list();
      const ours = events.filter(isOurs);
      r.manual_events = events.filter((e) => !String(e?.name ?? "").startsWith(OURS)).map((e) => `${e?.name} (${e?.armingEventType}, ${e?.startDate} to ${e?.endDate})`);
      const desired = WANT[t.choice].map((k) => ({ ...EVENTS[k], start: startFor(t.site_label, k, EVENTS[k].start), end: endFor(t.site_label, k === "whole" ? "newyear" : k, EVENTS[k].end) }));
      const matches = (e: any, d: any) => e?.name === d.name && same(e?.startDate, d.start) && same(e?.endDate, d.end) && e?.armingEventType === "Armed" && e?.isEnabled !== false;
      const keep = new Set<any>();
      // 1. Add what is missing (added before anything is removed, so a changed answer never leaves a gap).
      for (const d of desired) {
        const m = ours.find((e) => !keep.has(e) && matches(e, d));
        if (m) { keep.add(m); r.kept.push(d.name); L(t, "kept", d, "already on the calendar", m?.id ?? null); continue; }
        if (!live) { r.added.push(d.name); L(t, "would_add", d, "would add (dry run)"); continue; }
        const res = await wf(ADMIN + `Calendar/${cal}/create`, { method: "POST", headers: H!,
          body: JSON.stringify({ name: d.name, description: `COS holiday schedule: ${t.choice} (${t.source}). Added automatically; do not edit.`, startDate: d.start, endDate: d.end, armingEventType: "Armed", isEnabled: true }) });
        const rj: any = await res.json().catch(() => null);
        const id = rj?.calendarEvent?.id ?? null;
        if (!res.ok || rj?.success === false || !id) { r.held.push(d.name); L(t, "failed", d, `create refused (HTTP ${res.status}): ${JSON.stringify(rj?.errors ?? rj?.message ?? null).slice(0, 200)}`); continue; }
        r.added.push(d.name); L(t, "added", d, "added", id);
      }
      // 2. Remove ours that the answer no longer needs (or duplicates). Never once the event has started.
      for (const e of ours) {
        if (keep.has(e)) continue;
        const ev = { name: e?.name, start: e?.startDate, end: e?.endDate };
        if (!putbackSites.includes(t.site_label) && Date.now() >= ctInstant(String(e?.startDate)) - 3600_000) { r.held.push(e?.name); L(t, "held", ev, "not removed: it has started or starts within the hour; a person decides", e?.id ?? null); continue; }
        if (!live) { r.removed.push(e?.name); L(t, "would_remove", ev, "would remove (dry run): the answer no longer needs it", e?.id ?? null); continue; }
        const del = await wf(ADMIN + `Calendar/${cal}/delete`, { method: "DELETE", headers: H!, body: JSON.stringify(e) });
        const dj: any = await del.json().catch(() => null);
        if (!del.ok || dj?.success === false) { r.held.push(e?.name); L(t, "failed", ev, `delete refused (HTTP ${del.status})`, e?.id ?? null); continue; }
        r.removed.push(e?.name); L(t, "removed", ev, "removed: the answer no longer needs it", e?.id ?? null);
      }
      // 3. Read back (live): our events must be exactly what the answer needs.
      if (live) {
        events = await list();
        const now = events.filter(isOurs);
        const ok = desired.every((d) => now.filter((e) => matches(e, d)).length === 1) && now.length === desired.length;
        r.readback = ok ? "matches" : "DOES NOT match";
        r.on_calendar = now.map((e) => `${e?.name} ${e?.startDate} to ${e?.endDate}`);
        if (!ok && !r.held.length) L(t, "failed", null, `read-back does not match: ${r.on_calendar.join("; ") || "(none of ours)"}`);
        r.result = ok ? (r.added.length || r.removed.length ? "changed_verified" : "already_correct") : (r.held.length ? "held" : "failed");
      } else {
        r.result = r.added.length || r.removed.length ? "would_change" : r.held.length ? "held" : "already_correct";
      }
    }

    const queue = [...targets];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (;;) { const t = queue.shift(); if (!t) return;
        try { await oneSite(t); }
        catch (e) { const msg = String((e as any)?.message || e).slice(0, 200); results.push({ site: t.site_label, choice: t.choice, result: "failed", detail: msg }); L(t, "failed", null, msg); }
      }
    }));
    for (const s of skipped) log.push({ holiday_label: LABEL, run_id: runId, live, site_label: s.site, choice: s.choice, action: "skipped", detail: s.why });
    if (log.length) { const { error } = await db.from("holiday_watchful_events").insert(log); if (error) out.log_error = error.message; }
    const n = (k: string) => results.filter((x) => x.result === k).length;
    out.summary = { sites: targets.length, already_correct: n("already_correct"), would_change: n("would_change"), changed_verified: n("changed_verified"),
      held: n("held"), failed: n("failed"), no_watchful_site: n("no_watchful_site"), not_reached: n("not_reached"), skipped: skipped.length };
    return reply(200, { ok: !n("failed") && !n("not_reached"), live, run_id: runId, ...out, results, skipped, took_ms: Date.now() - started });
  }
  if (body?.mode === "snapshot_schedules") {
    // v12 (16:20, James: revert cameras "back to the original that was in watchful"): save each holiday
    // site's normal Watchful arming schedule (read-only in Watchful). The camera writers restore to this.
    // Frozen from Dec 24 5 PM CT so the saved schedule is always the pre-holiday one.
    // v16: a calendar holiday freezes one hour before its earliest start (its own window or any site's own times).
    let FREEZE = Date.parse("2026-12-24T23:00:00Z");
    if (cal) {
      const { data: ow } = await db.from("holiday_site_windows").select("christmas_start_local").eq("holiday_label", LABEL).not("christmas_start_local", "is", null);
      FREEZE = Math.min(centralMs(cal.start_local), ...((ow ?? []) as any[]).map((w) => centralMs(w.christmas_start_local))) - 3600_000;
    }
    if (Date.now() >= FREEZE && body?.force !== true) return reply(200, { ok: true, ...out, result: "frozen", detail: cal ? "within the hour before the holiday starts the saved Watchful schedules are not replaced" : "after Dec 24 5 PM CT the saved Watchful schedules are not replaced" });
    const steps: any[] = [];
    const tok = await signIn(user.trim(), pass, steps);
    if (!tok.ok) return reply(200, { ok: false, ...out, steps, result: tok.result });
    const H = { authorization: `Bearer ${tok.access}`, accept: "application/json", "X-Tenant-Id": TENANT };
    const { data: ws } = await db.from("holiday_watchful_sites").select("site_label, watchful_project_id, watchful_name").eq("holiday_label", LABEL).not("watchful_project_id", "is", null);
    const { data: sends } = await db.from("holiday_form_sends").select("site_label, status").eq("holiday_label", LABEL);
    const st = new Map(((sends ?? []) as any[]).map((s) => [s.site_label, s.status]));
    const sites = ((ws ?? []) as any[]).filter((w) => ["ready", "sent"].includes(String(st.get(w.site_label))));
    const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00`;
    const rows: any[] = [], problems: any[] = [];
    const queue = [...sites];
    await Promise.all(Array.from({ length: 5 }, async () => {
      for (;;) { const w = queue.shift(); if (!w) return;
        try {
          const r = await wf(ADMIN + `Customer/${CUSTOMER}/project/${w.watchful_project_id}`, { headers: H });
          const j: any = await r.json().catch(() => null);
          const sc = j?.project?.schedule;
          const bs = Number(sc?.blockSize);
          if (!r.ok || !Array.isArray(sc?.blocks) || !(bs > 0) || 1440 % bs !== 0) { problems.push({ site: w.site_label, why: `no readable schedule (HTTP ${r.status})` }); continue; }
          const off = new Set<string>();
          for (const b of sc.blocks) if (b?.active === false) off.add(`${Number(b.dayOfWeek)}:${Number(b.blockIdx)}`);
          const per = 1440 / bs; const armed: Record<string, string[]> = {};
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
          rows.push({ holiday_label: LABEL, site_label: w.site_label, watchful_project_id: w.watchful_project_id, watchful_name: j?.project?.name ?? w.watchful_name,
            time_zone: j?.project?.timeZone ?? null, block_size_min: bs, disarmed_blocks: sc.blocks.filter((b: any) => b?.active === false).map((b: any) => ({ dayOfWeek: b.dayOfWeek, blockIdx: b.blockIdx })),
            armed_by_day: armed, captured_at: new Date().toISOString() });
        } catch (e) { problems.push({ site: w.site_label, why: String((e as any)?.message || e).slice(0, 160) }); }
      }
    }));
    if (rows.length) { const { error } = await db.from("holiday_watchful_schedules").upsert(rows, { onConflict: "holiday_label,site_label" }); if (error) return reply(500, { ok: false, ...out, error: error.message }); }
    const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const shape = (a: Record<string, string[]>) => names.map((n, i) => `${n} ${a[String(i)].join(",") || "(not armed)"}`).join(" | ");
    return reply(200, { ok: !problems.length, ...out, result: "saved", saved: rows.length, problems,
      not_central: rows.filter((r) => r.time_zone && r.time_zone !== "America/Chicago").map((r) => `${r.site_label}: ${r.time_zone}`),
      schedules: rows.map((r) => ({ site: r.site_label, schedule: shape(r.armed_by_day) })) });
  }
  if (body?.mode === "calendar_cleanup") {
    if (!user || !pass) return reply(200, { ok: false, ...out, result: "secrets_missing" });
    const steps: any[] = [];
    const tok = await signIn(user.trim(), pass, steps);
    if (!tok.ok) return reply(200, { ok: false, ...out, steps, result: tok.result });
    const H = { authorization: `Bearer ${tok.access}`, accept: "application/json", "content-type": "application/json", "X-Tenant-Id": TENANT };
    const c = await wf(ADMIN + `Calendar/${SS058_TEST_PROJECT}/calendar`, { headers: H });
    const cal = String(((await c.json().catch(() => null)) as any)?.calendarId ?? "");
    if (!cal) return reply(200, { ok: false, ...out, result: "no_calendar", http: c.status });
    const list = async () => { const e = await wf(ADMIN + `Calendar/${cal}/events`, { headers: H }); const j: any = await e.json().catch(() => null); return (Array.isArray(j?.calendarEvents) ? j.calendarEvents : []) as any[]; };
    const test = (await list()).filter((e) => String(e?.name ?? "").startsWith("COS Holiday TEST - "));
    out.deleted = [];
    for (const e of test) { const r = await wf(ADMIN + `Calendar/${cal}/delete`, { method: "DELETE", headers: H, body: JSON.stringify(e) }); out.deleted.push({ name: e?.name, http: r.status }); await r.text().catch(() => ""); }
    const left = (await list()).map((e) => ({ name: e?.name ?? null, start: e?.startDate ?? null }));
    return reply(200, { ok: !left.some((e) => String(e.name).startsWith("COS Holiday TEST - ")), ...out, events_left: left, result: "cleaned" });
  }
  if (body?.mode === "diagnose_auth") {
    const d = await wf(ISSUER + ".well-known/openid-configuration");
    const disc = await d.json().catch(() => null);
    out.discovery = disc ? { http: d.status, authorization_endpoint: disc.authorization_endpoint, token_endpoint: disc.token_endpoint, grant_types: disc.grant_types_supported, scopes: disc.scopes_supported } : { http: d.status };
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    const az = new URL(disc?.authorization_endpoint ?? ISSUER + "connect/authorize");
    az.searchParams.set("response_type", "code"); az.searchParams.set("client_id", "web-portal");
    az.searchParams.set("redirect_uri", "https://v2.watchful.co.nz/login/callback"); az.searchParams.set("scope", "openid offline_access");
    az.searchParams.set("state", b64url(crypto.getRandomValues(new Uint8Array(12)))); az.searchParams.set("code_challenge", challenge);
    az.searchParams.set("code_challenge_method", "S256");
    const hops: any[] = [];
    let url = az.toString();
    for (let i = 0; i < 6; i++) {
      const r = await wf(url);
      const loc = r.headers.get("location");
      const t = await r.text().catch(() => "");
      const info: any = { host: new URL(url).hostname, path: new URL(url).pathname, http: r.status, location: loc ? scrub(loc.split("?")[0]) : null,
        location_params: loc ? [...new URL(loc, url).searchParams.keys()] : null,
        set_cookie_names: (r.headers.get("set-cookie") ?? "").split(/,(?=[^;]+=)/).map((c) => c.split("=")[0].trim()).filter(Boolean) };
      if (!loc) {
        info.title = (t.match(/<title>([^<]*)<\/title>/i) || [])[1] ?? null;
        info.forms = [...t.matchAll(/<form[^>]*>/gi)].map((m) => scrub(m[0]).slice(0, 200));
        info.inputs = [...t.matchAll(/<input[^>]*>/gi)].map((m) => scrub(m[0].replace(/value="[^"]*"/, 'value="…"')).slice(0, 160));
        info.scripts = [...t.matchAll(/<script[^>]*src="([^"]+)"/gi)].map((m) => m[1]);
        info.length = t.length;
      }
      hops.push(info);
      if (!loc) break;
      url = new URL(loc, url).toString();
    }
    out.authorize_hops = hops;
    if (body?.fetch_script) {
      const s = await wf(String(body.fetch_script));
      const t = await s.text();
      const hits: string[] = [];
      const pats: RegExp[] = body?.patterns ? body.patterns.map((x: string) => new RegExp(x, "g")) : [/\/account\/api\/[a-z\/-]+/g, /function D\(/g, /searchParams\.get\(`[a-z_]+`\)/g, /X-Watchful-Csrf/g];
      const per = Number(body?.per ?? 12), span = Number(body?.span ?? 160);
      for (const re of pats) {
        let m, n = 0; re.lastIndex = 0;
        while ((m = re.exec(t)) && n < per) { n++; hits.push(re.source.slice(0, 20) + " :: " + scrub(t.slice(Math.max(0, m.index - span), m.index + span)).replace(/[?&=]/g, " ~ ")); }
      }
      out.script = { http: s.status, length: t.length, hits };
    }
    return reply(200, { ok: true, ...out });
  }
  return reply(400, { ok: false, error: "mode not built yet", ...out });
});
