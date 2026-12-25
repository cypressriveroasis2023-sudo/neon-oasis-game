// holiday-cal: the year-round COS holiday calendar (Tech Check project).
// James Martin, 20 Dec 2026: "I want to build an area with a calendar where we can set holidays through out the year".
// He chose: built into the COS calendar; the full Christmas process for every holiday; form email 3 weeks before,
// reminder 1 week before; customer emails wait for his OK each time.
//
// Callers
//   COS app (Owner / IT on their own sign-in):   list, detail, check, putback; Owner only: save, cancel, prepare, approve, test, cameras.
//   Customer answer page (no sign-in, private link per site): answer_load, answer_save.
//   Cron (camera cron secret, every 15 min):    tick.
//
// What a holiday goes through (stepsFor in rules.ts decides, the tick does it):
//   prepare (2 days before the form date: copy the last holiday's site list, contacts, units and Watchful links,
//   leaving out anyone who asked off, units back in the shop or moved to another customer) -> notify James ->
//   James presses Approve and send in COS -> form emails -> reminder to sites that have not answered -> each answer
//   goes to Watchful (holiday-watchful, label mode) -> save each site's Watchful schedule a day or so before ->
//   cameras and recorders switch at each site's own start and end (holiday-schedule-window / holiday-nvr-window,
//   label mode) -> reports -> done.
// Christmas / New Year 2026 is on the calendar as `legacy`; its own cron jobs run it. Since 21 Dec 2026 (James: "go to
// schedule and do it all from there ... easy to do and use and verify") the screen can turn those jobs on or off
// (action "cameras", Owner, public.holiday_legacy_jobs_v1) and anyone may run a read-only "check" for any holiday:
// the camera writers and the Watchful sync in dry-run mode, results shown per site.
// Since 21 Dec 2026 (James: "yes"): action "putback" (Owner and IT, two taps): a site whose customer is open after all goes
// back to normal now. public.holiday_putback_record_v1 sets its answer to No change (so nothing switches it again), then
// the camera and recorder writers run phase / mode "putback" live for its units (only cameras switched to 24/7, only if
// they still hold the 24/7 plan) and the Watchful sync removes its holiday event, even one that has started.
// Since 24 Dec 2026 (James, asked which trial he wanted: "1" = "Trial on you only"): a PRACTICE run. Owner action
// "practice_start" puts a holiday marked `practice` on the calendar with one site (the lab unit's own Watchful test
// site, public.holiday_practice_site_v1), his email and nothing else. Approve texts the form to the Owner's own test
// number only (cos-text-blast campaign, practice: true), with the real link; his answer then runs the same Watchful
// and camera writers as a real holiday, on a clock of minutes (rules.ts practiceTimes / practiceSteps). Every email
// of a practice goes to James alone. "practice_step" (Owner) runs the practice's due steps now instead of waiting
// for the 15-minute tick. A real holiday never copies a practice's site list and is never blocked by one.
import { createClient } from "npm:@supabase/supabase-js@2";
import { googleToken } from "./google.ts";
import { applyHeld, practiceName, practiceTimes, STEP_WORDS, textOutcome, textTargets } from "./rules.ts";
import { checkHoliday, handLines, handSites, chicagoDay, chicagoToUtcMs, defaultsFor, EMAIL_RE, labelFor, stepsFor, windowText, whenText, type Holiday, type Step, overlaps,
  checkCalls, camLine, watchLine, worst, missingLine, LEGACY_SWITCHES, type Mark, putbackLine, putbackQuietLine, putbackWatchLine } from "./rules.ts";
import { formEmail, rawMessage } from "./email.ts";
import { reconcileSite, totalsFor } from "./coverage.ts";

const URL_ = Deno.env.get("SUPABASE_URL") ?? "", SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const JAMES = "jmartin@camerasonsite.com";
const REPORT_TO = ["jmartin@camerasonsite.com", "it@camerasonsite.com", "jperret@serviceasap.com"];
const LEGACY = "christmas_newyear_2026";
const BUDGET_MS = 110_000;

type Who = { id: string | null; email: string; role: "owner" | "it" | "cron" };
const cors = (req: Request) => ({ "Access-Control-Allow-Origin": req.headers.get("origin") ?? "*", "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json", "Cache-Control": "no-store" });

async function signedIn(token: string): Promise<Who | null> {
  const user = await fetch(URL_ + "/auth/v1/user", { headers: { apikey: ANON || SERVICE, Authorization: "Bearer " + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return null;
  const u = await user.json();
  if (!u || typeof u.id !== "string" || !/^[0-9a-f-]{36}$/i.test(u.id)) return null;
  const rows = await fetch(URL_ + "/rest/v1/profiles?select=user_id,role,active,archived_at&user_id=eq." + u.id + "&limit=1",
    { headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return null;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  const ok = !!p && p.user_id === u.id && !p.archived_at && p.active === true && (p.role === "owner" || p.role === "it");
  return ok ? { id: u.id, email: typeof u.email === "string" ? u.email.slice(0, 200) : "", role: p.role } : null;
}

const HCOLS = "label, channel, practice, name, holiday_date, start_local, end_local, send_on, reminder_on, answer_by, status, legacy, cameras_on, copied_from, prepared_at, notified_ready_at, approved_by, approved_at, sent_at, reminded_at, snapshot_at, apply_report_at, restore_report_at, it_list_at, checked_at, checked_by, check_requests, last_tick_at, last_tick_note, notes, created_by, created_at";
const token32 = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const words = (s: string) => new Set(String(s ?? "").toLowerCase().replace(/at&t/g, "att").replace(/&/g, " ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/)
  .filter((w) => w.length >= 3 && !["the", "and", "llc", "inc", "companies", "company", "construction", "const", "project", "site"].includes(w)));
const shares = (a: string, b: string) => { const A = words(a); for (const w of words(b)) if (A.has(w)) return true; return false; };

// ------------------------------------------------------------------ gmail
let googleAuth: Record<string, string> | null = null;
async function gmail(to: string[], cc: string[], subject: string, html: string | null, text: string): Promise<{ ok: boolean; id: string | null; error: string | null }> {
  googleAuth = googleAuth ?? await googleToken();
  const r = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: { ...googleAuth, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: rawMessage(to, cc, subject, html, text) }), signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  return r.ok && j.id ? { ok: true, id: j.id, error: null } : { ok: false, id: null, error: `gmail HTTP ${r.status}` };
}

// ------------------------------------------------------------------ per-holiday data
async function windowsOf(db: any, h: Holiday) {
  const [ans, win] = await Promise.all([
    db.from("holiday_form_answers").select("site_label, choice, status, submitted_at").eq("holiday_label", h.label).in("status", ["recorded", "recorded_watchful_only"]),
    db.from("holiday_site_windows").select("site_label, christmas_start_local, christmas_end_local").eq("holiday_label", h.label),
  ]);
  const own = new Map(((win.data ?? []) as any[]).map((w) => [w.site_label, w]));
  const closed = ((ans.data ?? []) as any[]).filter((a) => a.choice === "closed");
  let first = chicagoToUtcMs(h.start_local), last = chicagoToUtcMs(h.end_local);
  for (const a of closed) {
    const w = own.get(a.site_label);
    if (w?.christmas_start_local) first = Math.min(first, chicagoToUtcMs(w.christmas_start_local));
    if (w?.christmas_end_local) last = Math.max(last, chicagoToUtcMs(w.christmas_end_local));
  }
  // Each closed site's own end (its own times or the holiday's), for the apply hold in its last half hour.
  const ends = closed.map((a) => chicagoToUtcMs(own.get(a.site_label)?.christmas_end_local || h.end_local));
  return { first, last, answered: (ans.data ?? []).length, closed: closed.length, ends };
}
type Windows = Awaited<ReturnType<typeof windowsOf>>;

/** The lab unit and its Watchful test site (the only site a practice ever has), or why a practice can't run. */
async function practiceSite(db: any): Promise<{ ok: true; site: string; unit: string; id: string; name: string; tz: string | null } | { ok: false; error: string }> {
  const { data: p, error } = await db.rpc("holiday_practice_site_v1");
  if (error || !p || typeof p !== "object") return { ok: false, error: "The practice site could not be read." };
  if (typeof p.watchful_project_id !== "string" || !/^[0-9a-f-]{36}$/i.test(p.watchful_project_id)) return { ok: false, error: `The practice site "${p.site ?? ""}" is not on Watchful's site list, so a practice can't run.` };
  const { data: places } = await db.rpc("holiday_cal_unit_places_v1", { p_units: [String(p.unit)] });
  const place = ((places ?? []) as any[])[0];
  // The lab unit is only a practice unit while it is in the shop: on a customer's site it is their camera.
  if (!place || !/^shop$/i.test(String(place.placement ?? ""))) return { ok: false, error: `${p.unit} is not in the shop right now, so a practice can't use it.` };
  return { ok: true, site: String(p.site), unit: String(p.unit), id: p.watchful_project_id.toLowerCase(), name: String(p.watchful_name ?? p.site), tz: p.time_zone ?? null };
}
/** A practice's list: the one test site, James's own email, the lab unit. Never copied from a customer list. */
async function preparePractice(db: any, h: Holiday) {
  const ps = await practiceSite(db);
  if (!ps.ok) return ps;
  const a = await db.from("holiday_form_sends").upsert([{ holiday_label: h.label, site_label: ps.site, send_to: [JAMES], status: "ready", answer_token: token32(), last_error: null }], { onConflict: "holiday_label,site_label", ignoreDuplicates: true });
  if (a.error) return { ok: false, error: a.error.message };
  const b = await db.from("holiday_site_units").insert([{ holiday_label: h.label, site_label: ps.site, unit_key: ps.unit, customer: "Cameras Onsite (practice)", send_status: "Ready" }]);
  if (b.error && !/duplicate/i.test(b.error.message)) return { ok: false, error: b.error.message };
  const c = await db.from("holiday_watchful_sites").upsert([{ holiday_label: h.label, site_label: ps.site, watchful_project_id: ps.id, watchful_name: ps.name, watchful_timezone: ps.tz,
    match_kind: "manual", match_score: 1, confirmed: true, matched_at: new Date().toISOString(), notes: "practice site" }], { onConflict: "holiday_label,site_label", ignoreDuplicates: true });
  if (c.error) return { ok: false, error: c.error.message };
  await db.from("holiday_calendar").update({ prepared_at: new Date().toISOString(), copied_from: null, updated_at: new Date().toISOString() }).eq("label", h.label);
  return { ok: true, from: "practice", sites: 1, units: 1, left: [] as any[] };
}

/** Builds a holiday's site list from the most recent holiday that was sent. Leaves out: anyone in
 *  holiday_do_not_email (any holiday), whole sites listed there, units now in the shop or at another customer. */
async function prepare(db: any, h: Holiday) {
  if (h.practice) return await preparePractice(db, h);
  // A practice's list (one test site) is never the list a real holiday starts from.
  const { data: pr } = await db.from("holiday_calendar").select("label").eq("practice", true);
  const practice = ((pr ?? []) as any[]).map((x) => String(x.label)).filter((l) => /^[a-z0-9_]{3,80}$/.test(l));
  let lastQ = db.from("holiday_form_sends").select("holiday_label, sent_at").eq("status", "sent").neq("holiday_label", h.label).not("sent_at", "is", null);
  if (practice.length) lastQ = lastQ.not("holiday_label", "in", `(${practice.join(",")})`);
  const { data: last } = await lastQ.order("sent_at", { ascending: false }).limit(1);
  const src = last?.[0]?.holiday_label;
  if (!src) return { ok: false, error: "No earlier holiday list to start from." };
  const [sendsQ, dneQ, unitsQ, wsQ] = await Promise.all([
    db.from("holiday_form_sends").select("site_label, send_to, status").eq("holiday_label", src).eq("status", "sent"),
    db.from("holiday_do_not_email").select("address, site_label, reason"),
    db.from("holiday_site_units").select("site_label, unit_key, customer, send_status").eq("holiday_label", src),
    db.from("holiday_watchful_sites").select("site_label, watchful_project_id, watchful_name, watchful_timezone, match_kind, match_score, confirmed, notes").eq("holiday_label", src).not("watchful_project_id", "is", null),
  ]);
  for (const q of [sendsQ, dneQ, unitsQ, wsQ]) if (q.error) return { ok: false, error: q.error.message };
  const dne = (dneQ.data ?? []) as any[];
  const skipSite = new Map(dne.filter((d) => !d.address && d.site_label).map((d) => [d.site_label, d.reason]));
  const blocked = (site: string, a: string) => dne.find((d) => d.address && d.address.toLowerCase() === a.toLowerCase() && (!d.site_label || d.site_label === site));
  const unitRows = ((unitsQ.data ?? []) as any[]).filter((u) => !/^removed$/i.test(String(u.send_status ?? "")));
  const allUnits = [...new Set(unitRows.filter((u) => u.unit_key).map((u) => String(u.unit_key).toUpperCase()))];
  const { data: places, error: pErr } = await db.rpc("holiday_cal_unit_places_v1", { p_units: allUnits });
  if (pErr) return { ok: false, error: `placement read failed: ${pErr.message}` };
  const place = new Map(((places ?? []) as any[]).map((p) => [String(p.unit_key).toUpperCase(), p]));

  // A holiday that asks by text keeps a site with no email as long as it is matched to a Watchful site (its phone list).
  const linked = new Set(((wsQ.data ?? []) as any[]).map((w) => String(w.site_label)));
  const sends: any[] = [], units: any[] = [], left: any[] = [];
  for (const s of (sendsQ.data ?? []) as any[]) {
    const site = String(s.site_label), notes: string[] = [];
    const kept: string[] = [], seen = new Set<string>();
    for (const e0 of (s.send_to ?? []) as string[]) {
      const e = String(e0).trim(); if (!EMAIL_RE.test(e) || seen.has(e.toLowerCase())) continue; seen.add(e.toLowerCase());
      const b = blocked(site, e); if (b) notes.push(`left out ${e}: ${b.reason ?? "asked off"}`); else kept.push(e);
    }
    const had = unitRows.filter((u) => u.site_label === site && u.unit_key);
    const keepUnits: any[] = [];
    for (const u of had) {
      const key = String(u.unit_key).toUpperCase(), p = place.get(key);
      if (p?.placement && /^shop$/i.test(p.placement)) { notes.push(`${key} is back in the shop`); continue; }
      if (p?.placement && /^field$/i.test(p.placement) && p.customer && !shares(site, p.customer)) { notes.push(`${key} is now at ${p.customer}`); continue; }
      keepUnits.push(u);
    }
    let status = "ready";
    if (skipSite.has(site)) { status = "removed"; notes.unshift(`site left out: ${skipSite.get(site)}`); }
    else if (!kept.length && !(h.channel === "text" && linked.has(site))) { status = "removed"; notes.unshift(h.channel === "text" ? "nobody to text or email" : "nobody left to email"); }
    else if (had.length && !keepUnits.length) { status = "removed"; notes.unshift("its units are no longer at this site"); }
    sends.push({ holiday_label: h.label, site_label: site, send_to: kept, status, answer_token: status === "ready" ? token32() : null, last_error: notes.join("; ").slice(0, 900) || null });
    if (status === "ready") for (const u of keepUnits) units.push({ holiday_label: h.label, site_label: site, unit_key: u.unit_key, customer: u.customer, send_status: "Ready" });
    if (status !== "ready") left.push({ site, why: notes[0] });
  }
  const ws = ((wsQ.data ?? []) as any[]).filter((w) => sends.some((s) => s.site_label === w.site_label && s.status === "ready"))
    .map((w) => ({ ...w, holiday_label: h.label, matched_at: new Date().toISOString(), notes: `copied from ${src}` }));
  const a = await db.from("holiday_form_sends").upsert(sends, { onConflict: "holiday_label,site_label", ignoreDuplicates: true });
  if (a.error) return { ok: false, error: a.error.message };
  if (units.length) { const b = await db.from("holiday_site_units").insert(units); if (b.error && !/duplicate/i.test(b.error.message)) return { ok: false, error: b.error.message }; }
  if (ws.length) { const c = await db.from("holiday_watchful_sites").upsert(ws, { onConflict: "holiday_label,site_label", ignoreDuplicates: true }); if (c.error) return { ok: false, error: c.error.message }; }
  await db.from("holiday_calendar").update({ prepared_at: new Date().toISOString(), copied_from: src, updated_at: new Date().toISOString() }).eq("label", h.label);
  return { ok: true, from: src, sites: sends.filter((s) => s.status === "ready").length, units: units.length, left };
}

/** One send per holiday and kind, so a later run carries on where the last one stopped and nobody is texted twice. */
async function requestId(label: string, kind: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`cos-holiday-text|${label}|${kind}`)));
  const x = [...d.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-8${x.slice(17, 20)}-${x.slice(20, 32)}`;
}
/** Asks cos-text-blast to text a holiday's due sites (its "campaign" action, which only takes the camera cron secret). */
async function textCampaign(db: any, body: Record<string, unknown>): Promise<any> {
  try {
    const { data: secret } = await db.rpc("cos_vendor_log_secret_v1");
    if (typeof secret !== "string" || !secret) return { ok: false, error: "The texting key could not be read." };
    const r = await fetch(URL_ + "/functions/v1/cos-text-blast", { method: "POST", headers: { "Content-Type": "application/json", "x-camera-cron-secret": secret, apikey: ANON || SERVICE },
      body: JSON.stringify({ action: "campaign", ...body }), signal: AbortSignal.timeout(100_000) });
    const j = await r.json().catch(() => null);
    return j && typeof j === "object" ? (r.ok ? j : { ok: false, error: String(j.error ?? `Texting answered ${r.status}.`) }) : { ok: false, error: `Texting answered ${r.status}.` };
  } catch { return { ok: false, error: "Texting did not answer in time. What was sent is kept; the rest is tried again." }; }
}

/** Sends the form (or the reminder) to every site due one, until the time budget runs out. */
async function sendMail(db: any, h: Holiday, reminder: boolean, started: number, testTo: string | null = null) {
  const [sendsQ, ansQ, remQ, dneQ] = await Promise.all([
    db.from("holiday_form_sends").select("id, site_label, send_to, status, sent_at, answer_token").eq("holiday_label", h.label).in("status", reminder ? ["sent"] : ["ready"]).not("answer_token", "is", null).order("site_label"),
    db.from("holiday_form_answers").select("site_label").eq("holiday_label", h.label).in("status", ["recorded", "recorded_watchful_only"]),
    db.from("holiday_reminder_sends").select("site_label, sent_at").eq("holiday_label", h.label),
    db.from("holiday_do_not_email").select("address, site_label, reason"),
  ]);
  for (const q of [sendsQ, ansQ, remQ, dneQ]) if (q.error) return { ok: false, error: q.error.message, sent: 0, left: 0, results: [] as any[] };
  const answered = new Set(((ansQ.data ?? []) as any[]).map((a) => a.site_label));
  const reminded = new Set(((remQ.data ?? []) as any[]).filter((r) => r.sent_at).map((r) => r.site_label));
  const dne = (dneQ.data ?? []) as any[];
  const skipSite = new Set(dne.filter((d) => !d.address && d.site_label).map((d) => d.site_label));
  const blocked = (site: string, a: string) => dne.some((d) => d.address && d.address.toLowerCase() === a.toLowerCase() && (!d.site_label || d.site_label === site));
  let due = ((sendsQ.data ?? []) as any[]).filter((r) => reminder ? !answered.has(r.site_label) && !reminded.has(r.site_label) : !r.sent_at);
  const results: any[] = [];
  let waiting = 0, textNote: string | null = null, textFailed = false;
  const byText = h.channel === "text";
  if (byText) {
    // The form (or the reminder) by text. cos-text-blast reads who is on file at each due site and texts each person
    // once; a site where nobody can be texted falls through to its email below, and a site not reached yet waits.
    const kind = reminder ? "reminder" : "form";
    const { data: ws } = await db.from("holiday_watchful_sites").select("site_label, watchful_project_id").eq("holiday_label", h.label).not("watchful_project_id", "is", null);
    const pid = new Map(((ws ?? []) as any[]).map((w) => [String(w.site_label), String(w.watchful_project_id)]));
    const targets = textTargets(due.filter((r) => !skipSite.has(r.site_label)).map((r) => ({ site: r.site_label, id: pid.get(r.site_label) ?? null, token: String(r.answer_token) })));
    const sites = targets.filter((t) => t.id).map((t) => ({ id: t.id, label: t.site, token: t.token }));
    if (testTo) {
      if (!sites.length) return { ok: false, error: "No site on this list has a phone list to text.", sent: 0, left: 0, results };
      const t = await textCampaign(db, { kind, holiday: h.name, label: h.label, answer_by: h.answer_by, request: await requestId(h.label, "test"), by: "", test: true, sites: sites.slice(0, 1) });
      return t?.ok === true ? { ok: true, sent: 1, left: 0, text: true, results: [{ site: sites[0].label, sent: true, text: true }] }
        : { ok: false, error: String(t?.error ?? "The test text did not go.").slice(0, 200), sent: 0, left: 0, results };
    }
    const run = sites.length ? await textCampaign(db, { kind, holiday: h.name, label: h.label, answer_by: h.answer_by, request: await requestId(h.label, kind), by: String(h.approved_by ?? "").slice(0, 80), test: false, ...(h.practice ? { practice: true } : {}), sites }) : null;
    if (run && run.ok !== true) { textFailed = true; textNote = String(run.error ?? "Texting did not answer.").slice(0, 200); }
    else if (run?.quiet) textNote = "Texts go out 8 AM to 9 PM Central. They start at 8 AM.";
    else if (run?.stopped) textNote = run.stopped === "cap" ? "Today's limit of texts is reached. The rest go tomorrow." : String(run.stopped).slice(0, 200);
    const o = textOutcome(targets, run?.ok === true && !run.quiet && Array.isArray(run.sites) ? run.sites : null);
    const at = new Date().toISOString();
    for (const d of o.done) {
      const row = due.find((x) => x.site_label === d.site);
      if (reminder) await db.from("holiday_reminder_sends").upsert({ holiday_label: h.label, site_label: d.site, sent_at: at, gmail_id: null, to_addrs: [], cc_addrs: [], dropped_addrs: [], last_error: null, texted: d.texted });
      else await db.from("holiday_form_sends").update({ status: "sent", sent_at: at, texted_at: at, texted: d.texted, last_error: null }).eq("id", row.id);
      results.push({ site: d.site, sent: true, texted: d.texted });
    }
    waiting = o.wait.length;
    const mail = new Set(o.email);
    due = due.filter((r) => mail.has(r.site_label) || skipSite.has(r.site_label));
  }
  if (testTo) due = due.slice(0, 1);
  const textDone = results.length;
  for (const r of due) {
    if (Date.now() - started > BUDGET_MS) break;
    const list = ((r.send_to ?? []) as string[]).map((e) => String(e).trim()).filter((e) => EMAIL_RE.test(e) && !blocked(r.site_label, e));
    if (!testTo && (skipSite.has(r.site_label) || !list.length)) {
      const why = byText && !skipSite.has(r.site_label) ? "nobody to text or email" : "asked off";
      if (!reminder) await db.from("holiday_form_sends").update({ status: "removed", last_error: "left out at send time: " + why }).eq("id", r.id);
      results.push({ site: r.site_label, sent: false, why }); continue;
    }
    const to = testTo ? [testTo] : list.slice(0, 1), cc = testTo ? [] : list.slice(1);
    const m = formEmail({ holiday: h.name, site: r.site_label, token: (testTo ? "test-" : "") + r.answer_token, start: h.start_local, end: h.end_local, answerBy: h.answer_by, reminder });
    const sent = await gmail(to, cc, (testTo ? "TEST - " : "") + m.subject, m.html, m.text);
    results.push({ site: r.site_label, to, cc, sent: sent.ok, error: sent.error });
    if (testTo) continue;
    if (reminder) await db.from("holiday_reminder_sends").upsert({ holiday_label: h.label, site_label: r.site_label, sent_at: sent.ok ? new Date().toISOString() : null,
      gmail_id: sent.id, to_addrs: to, cc_addrs: cc, dropped_addrs: [], last_error: sent.error });
    else await db.from("holiday_form_sends").update(sent.ok ? { status: "sent", sent_at: new Date().toISOString(), gmail_id: sent.id, last_error: null } : { last_error: sent.error }).eq("id", r.id);
  }
  const left = due.length - (results.length - textDone) + waiting;
  if (!testTo && left === 0) await db.from("holiday_calendar").update(reminder ? { reminded_at: new Date().toISOString() } : { sent_at: new Date().toISOString() }).eq("label", h.label);
  return { ok: !textFailed && results.every((x) => x.sent || x.why), sent: results.filter((x) => x.sent).length, left, results, ...(textNote ? { note: textNote } : {}), ...(textFailed ? { error: textNote } : {}) };
}

/** Plain-words camera report from the saved originals of this holiday. */
/** Snipers / CAM Vs at sites that chose closed, for IT to set by hand. */
async function handList(db: any, h: Holiday) {
  const [cQ, wQ] = await Promise.all([
    db.from("holiday_schedule_choices").select("site_label, unit_key, choice").eq("holiday_label", h.label),
    db.from("holiday_site_windows").select("site_label, christmas_start_local, christmas_end_local").eq("holiday_label", h.label),
  ]);
  return handSites((cQ.data ?? []) as any[], (wQ.data ?? []) as any[], h);
}
const IT_TO = ["it@camerasonsite.com"], IT_CC = ["jmartin@camerasonsite.com", "jperret@serviceasap.com"];

async function cameraReport(db: any, h: Holiday, kind: "apply" | "restore") {
  const { data } = await db.from("holiday_schedule_baselines").select("unit_key, applied_verified, restored_verified, last_error").eq("holiday_label", h.label);
  const rows = (data ?? []) as any[];
  const byUnit = new Map<string, { n: number; ok: number; err: string | null }>();
  for (const r of rows) {
    const u = byUnit.get(r.unit_key) ?? { n: 0, ok: 0, err: null };
    u.n++; if (kind === "apply" ? r.applied_verified : r.restored_verified) u.ok++; else u.err = u.err ?? r.last_error;
    byUnit.set(r.unit_key, u);
  }
  const done = [...byUnit.entries()].filter(([, u]) => u.ok === u.n), notDone = [...byUnit.entries()].filter(([, u]) => u.ok < u.n);
  const lines = [
    `${h.name}: cameras ${kind === "apply" ? "switched to 24-hour monitoring" : "switched back to each site's normal Watchful schedule"}.`, "",
    `- Done and confirmed: ${done.length} unit${done.length === 1 ? "" : "s"}`,
    `- Not done yet: ${notDone.length} unit${notDone.length === 1 ? "" : "s"}${notDone.length ? " (COS keeps trying every 15 minutes until 12 hours after the holiday)" : ""}`,
    ...notDone.slice(0, 40).map(([k, u]) => `  - ${k}: ${u.ok} of ${u.n} cameras${u.err ? ` (${String(u.err).slice(0, 120)})` : ""}`),
  ];
  const hand = await handList(db, h);
  if (hand.length) lines.push("", kind === "apply" ? `IT sets these Snipers / CAM Vs by hand (COS set Watchful for them), if not done yet:` : `IT: put these Snipers / CAM Vs back to their normal schedule now:`,
    ...handLines(hand, kind === "apply" ? "set" : "back"));
  lines.push("", "COS holiday calendar");
  return { subject: `${h.name} cameras ${kind === "apply" ? "on 24/7" : "back to normal"}: ${done.length} done, ${notDone.length} not yet`, text: lines.join("\n") };
}

// ------------------------------------------------------------------ the tick
async function tick(db: any, started: number) {
  const { data, error } = await db.from("holiday_calendar").select(HCOLS).eq("legacy", false).not("status", "in", "(cancelled,done)");
  if (error) return { ok: false, error: error.message };
  const out: any[] = [];
  for (const h of (data ?? []) as Holiday[]) {
    if (Date.now() - started > BUDGET_MS) { out.push({ label: h.label, note: "out of time; next tick" }); continue; }
    out.push(await runSteps(db, h, started));
  }
  return { ok: true, holidays: out };
}
/** One holiday's due steps, done now (the tick, and a practice's Run the next step now). */
async function runSteps(db: any, h0: Holiday, started: number) {
  const h = { ...h0 };
  const w = await windowsOf(db, h);
  let back = false;
  if (h.practice) {
    // A practice reads what is really there: the saved Watchful schedule (asked for again until it is), and whether
    // every camera it switched is confirmed back, so it is not closed with the lab unit still on 24/7.
    const [snap, base] = await Promise.all([
      db.from("holiday_watchful_schedules").select("site_label", { count: "exact", head: true }).eq("holiday_label", h.label),
      db.from("holiday_schedule_baselines").select("applied_at, restored_verified").eq("holiday_label", h.label).not("applied_at", "is", null),
    ]);
    h.snapshot_at = snap.count ? (h.snapshot_at ?? new Date().toISOString()) : null;
    back = !base.error && ((base.data ?? []) as any[]).every((b) => b.restored_verified === true);
  }
  const steps = stepsFor(h, Date.now(), w.first, w.last, w.answered, back);
  const did: Record<string, unknown> = {};
  for (const s of steps) {
    try { did[s] = await doStep(db, h, s, started, w); } catch (e) { did[s] = { ok: false, error: String((e as Error)?.message || e).slice(0, 200) }; }
  }
  await db.from("holiday_calendar").update({ last_tick_at: new Date().toISOString(), last_tick_note: JSON.stringify(did).slice(0, 1500) }).eq("label", h.label);
  return { label: h.label, steps, did };
}

async function doStep(db: any, h: Holiday, s: Step, started: number, w: Windows | null = null): Promise<unknown> {
  const now = () => new Date().toISOString();
  const call = (fn: string, body: Record<string, unknown>) => db.rpc("holiday_cal_call_v1", { p_fn: fn, p_body: { ...body, requested_by: `holiday calendar tick (${h.label})` } });
  switch (s) {
    case "prepare": return await prepare(db, h);
    case "notify_ready": {
      const { data } = await db.from("holiday_form_sends").select("status, send_to").eq("holiday_label", h.label);
      const ready = ((data ?? []) as any[]).filter((r) => r.status === "ready");
      const byText = h.channel === "text";
      const text = [`${h.name} holiday ${byText ? "texts" : "emails"} are ready to go out.`, "",
        byText ? `- ${ready.length} sites. Each site's cell numbers on file get the text; a site with none gets the email.` : `- ${ready.length} sites, ${ready.reduce((n, r) => n + (r.send_to?.length ?? 0), 0)} contacts`,
        `- Monitoring if closed: ${windowText(h.start_local, h.end_local)}`,
        `- Reminder ${h.reminder_on}, answers due ${h.answer_by}`, "",
        "Nothing goes to customers until you approve: open COS, More, Holiday calendar, then press Approve and send.", "", "COS holiday calendar"].join("\n");
      const m = await gmail([JAMES], [], `${h.name}: holiday ${byText ? "texts" : "emails"} ready for your OK`, null, text);
      if (m.ok) await db.from("holiday_calendar").update({ notified_ready_at: now(), status: "ready", updated_at: now() }).eq("label", h.label);
      return m;
    }
    case "send": return await sendMail(db, h, false, started);
    case "remind": return await sendMail(db, h, true, started);
    case "digest": {
      const { data } = await db.from("holiday_form_answers").select("id, site_label, raw_choice, responder_name, responder_email, submitted_at, status").eq("holiday_label", h.label).is("notified_at", null).order("submitted_at");
      const list = (data ?? []) as any[];
      if (!list.length) return { ok: true, new: 0 };
      const text = [`New ${h.name} answers (set automatically, nothing for you to do):`, "",
        ...list.map((a) => `- ${a.site_label}: ${a.raw_choice}${a.status === "superseded" ? " (later changed)" : ""}\n  from ${a.responder_name || "(no name)"}${a.responder_email ? ` <${a.responder_email}>` : ""}`),
        "", "COS holiday calendar"].join("\n");
      const m = await gmail([JAMES], [], `${h.name}: ${list.length} new answer${list.length === 1 ? "" : "s"}`, null, text);
      if (m.ok) await db.from("holiday_form_answers").update({ notified_at: now() }).in("id", list.map((a) => a.id));
      return m;
    }
    case "it_list": {
      const hand = await handList(db, h);
      if (!hand.length) { await db.from("holiday_calendar").update({ it_list_at: now() }).eq("label", h.label); return { ok: true, units: 0 }; }
      const n = hand.reduce((k, x) => k + x.units.length, 0);
      const text = [`${h.name}: ${n} Sniper / CAM V / Recon unit${n === 1 ? "" : "s"} for IT to set by hand.`, "",
        "COS sets Watchful and the Alibi cameras by itself. Watchful already switches these units; COS can't change their camera schedules, so please set these on the cameras:", "",
        ...handLines(hand, "set"), "",
        "After each window ends, put them back to their normal schedule. COS emails a reminder then.",
        "Sites that chose No change or didn't answer: nothing to do.", "", "COS holiday calendar"].join("\n");
      const m = await gmail(IT_TO, IT_CC, `${h.name}: ${n} Sniper / CAM V / Recon to set by hand`, null, text);
      if (m.ok) await db.from("holiday_calendar").update({ it_list_at: now() }).eq("label", h.label);
      return m;
    }
    case "watchful": return await call("holiday-watchful", { mode: "holiday_sync", label: h.label, live: true, confirm: "WATCHFUL HOLIDAY SYNC" });
    case "snapshot": {
      // A practice starts within the hour, when the Watchful writer no longer replaces a saved schedule: ask it to anyway.
      const r = await call("holiday-watchful", { mode: "snapshot_schedules", label: h.label, ...(h.practice ? { force: true } : {}) });
      if (!r.error) await db.from("holiday_calendar").update({ snapshot_at: now() }).eq("label", h.label);
      return r;
    }
    case "cameras": {
      const res: Record<string, unknown> = {};
      // In a closed site's last half hour the writers put it back; an apply then would switch it to 24/7 again.
      const held = applyHeld(w?.ends ?? [], Date.now());
      for (const phase of ["apply", "restore"]) {
        if (phase === "apply" && held) { res.apply = "left out: a site is in its last half hour, being put back"; continue; }
        res["window_" + phase] = await call("holiday-schedule-window", { holiday_label: h.label, phase, live: true, confirm: `HOLIDAY ${phase.toUpperCase()} ${h.label}` });
        res["nvr_" + phase] = await call("holiday-nvr-window", { label: h.label, mode: phase, live: true, confirm: `NVR HOLIDAY ${phase.toUpperCase()} ${h.label}` });
      }
      return res;
    }
    case "report_apply": case "report_restore": {
      const kind = s === "report_apply" ? "apply" : "restore";
      const r = await cameraReport(db, h, kind);
      // A practice's reports go to James alone.
      const m = h.practice ? await gmail([JAMES], [], "PRACTICE - " + r.subject, null, r.text) : await gmail(REPORT_TO.slice(0, 1), REPORT_TO.slice(1), r.subject, null, r.text);
      if (m.ok) await db.from("holiday_calendar").update(kind === "apply" ? { apply_report_at: now() } : { restore_report_at: now() }).eq("label", h.label);
      return m;
    }
    case "done": { await db.from("holiday_calendar").update({ status: "done", updated_at: now() }).eq("label", h.label); return { ok: true }; }
  }
}

// ------------------------------------------------------------------ COS screens
async function list(db: any) {
  const since = chicagoDay(Date.now() - 400 * 86_400_000);
  const { data, error } = await db.from("holiday_calendar").select(HCOLS).gte("holiday_date", since).order("holiday_date");
  if (error) return { ok: false, error: error.message };
  const labels = ((data ?? []) as any[]).map((h) => h.label);
  const [sQ, aQ, wQ] = await Promise.all([
    db.from("holiday_form_sends").select("holiday_label, status").in("holiday_label", labels),
    db.from("holiday_form_answers").select("holiday_label, site_label, choice, status").in("holiday_label", labels).in("status", ["recorded", "recorded_watchful_only"]),
    db.from("holiday_site_windows").select("holiday_label, site_label, christmas_start_local, christmas_end_local, newyear_start_local, newyear_end_local").in("holiday_label", labels),
  ]);
  const holidays = ((data ?? []) as any[]).map((h) => {
    const sends = ((sQ.data ?? []) as any[]).filter((s) => s.holiday_label === h.label);
    const ans = ((aQ.data ?? []) as any[]).filter((a) => a.holiday_label === h.label);
    const own = ((wQ.data ?? []) as any[]).filter((w) => w.holiday_label === h.label && (w.christmas_start_local || w.christmas_end_local || w.newyear_start_local || w.newyear_end_local));
    const sites = sends.filter((s) => s.status === "ready" || s.status === "sent").length;
    const answered = new Set(ans.map((a) => a.site_label)).size;
    return { ...h, window_text: windowText(h.start_local, h.end_local),
      counts: { sites, sent: sends.filter((s) => s.status === "sent").length, left_out: sends.filter((s) => s.status === "removed").length,
        answered, waiting: Math.max(0, sites - answered), closed: ans.filter((a) => a.choice !== "normal").length, normal: ans.filter((a) => a.choice === "normal").length, own_times: own.length } };
  });
  return { ok: true, today: chicagoDay(), holidays };
}

async function detail(db: any, label: string) {
  const { data: h } = await db.from("holiday_calendar").select(HCOLS).eq("label", label).maybeSingle();
  if (!h) return { ok: false, error: "That holiday is not on the calendar." };
  const [sQ, aQ, wQ, uQ, eQ, bQ] = await Promise.all([
    db.from("holiday_form_sends").select("site_label, send_to, status, sent_at, last_error, texted").eq("holiday_label", label).neq("status", "test").order("site_label"),
    db.from("holiday_form_answers").select("site_label, choice, raw_choice, responder_name, responder_email, submitted_at, status").eq("holiday_label", label).in("status", ["recorded", "recorded_watchful_only"]),
    db.from("holiday_site_windows").select("*").eq("holiday_label", label),
    db.from("holiday_site_units").select("site_label, unit_key, send_status").eq("holiday_label", label),
    db.from("holiday_watchful_events").select("site_label, action, observed_at, live").eq("holiday_label", label).eq("live", true).order("observed_at", { ascending: false }).limit(2000),
    db.from("holiday_schedule_baselines").select("unit_key, applied_verified, restored_verified").eq("holiday_label", label),
  ]);
  const last = new Map<string, any>();
  for (const e of (eQ.data ?? []) as any[]) if (!last.has(e.site_label)) last.set(e.site_label, e);
  const sites = ((sQ.data ?? []) as any[]).map((s) => {
    const a = ((aQ.data ?? []) as any[]).find((x) => x.site_label === s.site_label) ?? null;
    const w = ((wQ.data ?? []) as any[]).find((x) => x.site_label === s.site_label) ?? null;
    const units = ((uQ.data ?? []) as any[]).filter((u) => u.site_label === s.site_label && u.unit_key && !/^removed$/i.test(String(u.send_status ?? ""))).map((u) => u.unit_key);
    const base = ((bQ.data ?? []) as any[]).filter((b) => units.includes(b.unit_key));
    const ev = last.get(s.site_label);
    return { site: s.site_label, status: s.status, contacts: s.send_to ?? [], sent_at: s.sent_at, note: s.last_error, units, texted: typeof s.texted === "number" ? s.texted : null,
      answer: a ? { choice: a.choice, text: a.raw_choice, by: a.responder_name, email: a.responder_email, at: a.submitted_at } : null,
      own: label === LEGACY ? (w ? { christmas: [w.christmas_start_local, w.christmas_end_local], newyear: [w.newyear_start_local, w.newyear_end_local] } : null)
        : (w?.christmas_start_local || w?.christmas_end_local ? { start: w.christmas_start_local ?? h.start_local, end: w.christmas_end_local ?? h.end_local } : null),
      watchful: ev ? { action: ev.action, at: ev.observed_at } : null,
      cameras: base.length ? { total: base.length, on: base.filter((b) => b.applied_verified).length, back: base.filter((b) => b.restored_verified).length } : null };
  });
  // Exact channel evidence is read separately from the old aggregate counters. Only read APIs are used.
  // Page each source: PostgREST's default row cap must not silently turn an incomplete roster green.
  let coverageComplete = ![sQ,aQ,wQ,uQ].some(q=>q.error) && (uQ.data ?? []).length < 1000;
  const page = async (query: (from:number,to:number)=>any) => {
    const rows:any[]=[];
    for(let from=0;from<20000;from+=500){
      const q=await query(from,from+499);
      if(q.error){coverageComplete=false;break;}
      rows.push(...(q.data??[])); if((q.data??[]).length<500)return rows;
    }
    coverageComplete=false;return rows;
  };
  const units=[...new Set<string>(sites.flatMap(s=>s.units))];
  const unitSites=new Map<string,Set<string>>();
  for(const s of sites)for(const u of s.units){const set=unitSites.get(u)??new Set<string>();set.add(s.site);unitSites.set(u,set);}
  const duplicateUnits=new Set([...unitSites].filter(([,ss])=>ss.size>1).map(([u])=>u));
  const [plans,devices,roster,watchful,bindings,runs] = await Promise.all([
    page((f,t)=>db.from("holiday_schedule_baselines").select("id,unit_key,camera_device_id,channel,rule_path,applied_at,applied_verified,restored_at,restored_verified,last_error").eq("holiday_label",label).order("id").range(f,t)),
    units.length?page((f,t)=>db.from("camera_devices").select("id,unit_key,device_name,device_type,device_model,source,activation_state,monitoring_enabled,do_not_use").in("unit_key",units).order("id").range(f,t)):Promise.resolve([]),
    units.length?page((f,t)=>db.rpc("cos_nvr_read_v1").select("recorder,channel,unit_key,placement").in("unit_key",units).order("recorder").order("channel").range(f,t)):Promise.resolve([]),
    page((f,t)=>db.from("holiday_watchful_events").select("id,run_id,site_label,action,observed_at,choice,watchful_project_id,start_local,end_local").eq("holiday_label",label).eq("live",true).order("id",{ascending:false}).range(f,t)),
    page((f,t)=>db.from("holiday_watchful_sites").select("site_label,watchful_project_id,confirmed").eq("holiday_label",label).order("site_label").range(f,t)),
    page((f,t)=>db.from("holiday_schedule_runs").select("id").eq("holiday_label",label).eq("mode","live").gte("started_at",new Date(Date.now()-21*86400000).toISOString()).order("id",{ascending:false}).range(f,t)),
  ]);
  const events:any[]=[];
  for(let i=0;i<runs.length;i+=100){
    const ids=runs.slice(i,i+100).map(r=>r.id);
    events.push(...await page((f,t)=>db.from("holiday_schedule_events").select("id,unit_key,camera_device_id,action,outcome,detail,observed_at").in("run_id",ids).order("id",{ascending:false}).range(f,t)));
  }
  events.sort((a,b)=>b.id-a.id);
  const covered=sites.map(s=>({...s,coverage:reconcileSite(h,s,((wQ.data??[]) as any[]).find(x=>x.site_label===s.site)??null,{plans,devices,roster,watchful,bindings,events,complete:coverageComplete,duplicateUnits,now:Date.now()})}));
  const answers = new Map(((aQ.data ?? []) as any[]).map((a) => [a.site_label, a.choice]));
  const jobs = h.legacy ? await legacyJobs(db, null) : null;
  return { ok: true, holiday: { ...h, window_text: windowText(h.start_local, h.end_local) }, sites: covered, coverage: {...totalsFor(covered), source_complete: coverageComplete},
    cameras: h.legacy
      ? { on: !!jobs?.length && jobs.every((j: any) => j.active), some: !!jobs?.some((j: any) => j.active), switches: LEGACY_SWITCHES }
      : { on: h.cameras_on !== false, some: h.cameras_on !== false, switches: [
          { what: "24-hour monitoring on", when: whenText(h.start_local), retry: "each site at its own start" },
          { what: "Back to normal", when: whenText(h.end_local), retry: "each site at its own end" }] },
    check: await checkResult(db, h, sites, answers), putbacks: await putbacksOf(db, h) };
}

// ------------------------------------------------------------------ Put back to normal now
async function startPutback(db: any, h: any, who: Who, site: string) {
  if (h.status === "cancelled" || h.status === "done") return { ok: false, error: "This holiday is over or cancelled." };
  if (Date.now() > chicagoToUtcMs(h.end_local) + 12 * 3600_000) return { ok: false, error: "This holiday is over, so every site is already back to normal." };
  const { data: last } = await db.from("holiday_putbacks").select("at").eq("holiday_label", h.label).eq("site_label", site).order("at", { ascending: false }).limit(1);
  const rec = await db.rpc("holiday_putback_record_v1", { p_label: h.label, p_site: site, p_by: who.email });
  if (rec.error) return { ok: false, error: "The put-back could not be saved. Nothing changed." };
  if (rec.data?.ok !== true) {
    // Pressed again (the site is already No change from an earlier put-back): run the writers again, e.g. after a camera was offline.
    if (!last?.length) return { ok: false, error: String(rec.data?.error ?? "The put-back could not be saved.") };
  }
  let id: number, units: string[];
  if (rec.data?.ok === true) { id = Number(rec.data.id); units = (rec.data.units ?? []) as string[]; }
  else {
    const { data: again } = await db.from("holiday_putbacks").insert({ holiday_label: h.label, site_label: site, by_email: who.email, previous_choice: "normal", previous_text: "pressed again",
      units: ((await db.from("holiday_site_units").select("unit_key, send_status").eq("holiday_label", h.label).eq("site_label", site)).data ?? [])
        .filter((u: any) => u.unit_key && !/^removed$/i.test(String(u.send_status ?? ""))).map((u: any) => u.unit_key) }).select("id, units").single();
    if (!again) return { ok: false, error: "The put-back could not be saved. Nothing changed." };
    id = Number(again.id); units = again.units ?? [];
  }
  const by = `COS put back by ${who.email}`;
  const cal = h.legacy ? null : h.label;
  const calls: { fn: string; body: Record<string, unknown> }[] = [];
  if (units.length) {
    calls.push({ fn: "holiday-schedule-window", body: { phase: "putback", units, live: true, confirm: cal ? `HOLIDAY PUTBACK ${cal}` : "HOLIDAY PUTBACK", ...(cal ? { holiday_label: cal } : {}) } });
    calls.push({ fn: "holiday-nvr-window", body: { mode: "putback", units, live: true, confirm: cal ? `NVR HOLIDAY PUTBACK ${cal}` : "NVR HOLIDAY PUTBACK", ...(cal ? { label: cal } : {}) } });
  }
  calls.push({ fn: "holiday-watchful", body: { mode: "holiday_sync", ...(cal ? { label: cal } : {}), sites: [site], putback: true, live: true, confirm: "WATCHFUL HOLIDAY SYNC" } });
  const ids: number[] = [];
  for (const c of calls) { const r = await db.rpc("holiday_cal_call_v1", { p_fn: c.fn, p_body: { ...c.body, requested_by: by } }); if (typeof r.data === "number") ids.push(r.data); }
  await db.from("holiday_putbacks").update({ requests: ids }).eq("id", id);
  if (ids.length < calls.length) return { ok: false, error: "The answer is now No change, but not every switch could be started. Press Put back again." };
  return { ok: true, units: units.length };
}

/** The newest put-back of each site, with what the cameras, recorders and Watchful answered. */
async function putbacksOf(db: any, h: any) {
  const { data } = await db.from("holiday_putbacks").select("site_label, units, previous_choice, by_email, at, requests").eq("holiday_label", h.label).order("at", { ascending: false }).limit(300);
  const latest = new Map<string, any>();
  for (const p of (data ?? []) as any[]) if (!latest.has(p.site_label)) latest.set(p.site_label, p);
  if (!latest.size) return {};
  const ids = [...latest.values()].flatMap((p) => (Array.isArray(p.requests) ? p.requests : [])).slice(0, 300);
  const { data: rs } = ids.length ? await db.rpc("holiday_check_responses_v1", { p_ids: ids }) : { data: [] };
  const byId = new Map(((rs ?? []) as any[]).map((r) => [Number(r.id), r]));
  const icon = (m: Mark) => (m === "bad" ? "❌ " : m === "warn" ? "⚠️ " : m === "ok" ? "✅ " : m === "later" ? "🕑 " : "");
  const out: Record<string, { at: string; by: string; previous: string | null; pending: boolean; mark: Mark; lines: string[] }> = {};
  for (const p of latest.values()) {
    const req: number[] = Array.isArray(p.requests) ? p.requests.map(Number) : [];
    const resp = req.map((i) => byId.get(i)).filter(Boolean) as any[];
    const age = Date.now() - Date.parse(p.at);
    const ls: { mark: Mark; text: string }[] = [];
    let pending = false;
    if (!req.length) ls.push({ mark: "bad", text: "The switches were not started. Press Put back again." });
    else if (resp.length < req.length) {
      if (age < 180_000) pending = true;
      else if (age > 5 * 3600_000) ls.push({ mark: "info", text: "Put back earlier; the detailed answers are no longer kept. Press Check now to see the cameras." });
      else ls.push({ mark: "bad", text: "Not every switch answered in 3 minutes. Press Put back again." });
    }
    const unitLines = new Map<string, { mark: Mark; text: string }[]>();
    let camAnswers = 0, watch: any = undefined;
    for (const r of resp) {
      const c = r.content;
      if (r.status_code !== 200 && !Array.isArray(c?.results)) { ls.push({ mark: "bad", text: `A switch did not answer properly (${r.status_code ?? "no answer"}${c?.error ? ", " + String(c.error).slice(0, 80) : ""}). Press Put back again.` }); continue; }
      if (c?.summary?.sites !== undefined) { watch = ((c.results ?? []) as any[]).find((x) => x.site === p.site_label) ?? null; continue; }
      camAnswers++;
      for (const x of (c?.results ?? []) as any[]) {
        if (!x.unit || x.unit === "__none__") continue;
        const l = putbackLine(String(x.unit), String(x.result ?? "unknown"), x.detail ?? null);
        unitLines.set(normUnit(x.unit), [...(unitLines.get(normUnit(x.unit)) ?? []), l]);
      }
    }
    const camsDone = !pending && camAnswers >= Math.min(2, req.length - 1);
    for (const u of (p.units ?? []) as string[]) { const got = unitLines.get(normUnit(u)); if (got?.length) ls.push(...got); else if (camsDone) ls.push(putbackQuietLine(u)); }
    if (watch !== undefined) ls.push(putbackWatchLine(watch));
    else if (!pending && resp.length === req.length && req.length) ls.push(putbackWatchLine(null));
    const uniq = [...new Map(ls.map((l) => [l.text, l])).values()];
    out[p.site_label] = { at: p.at, by: p.by_email, previous: p.previous_choice, pending, mark: pending ? "info" : worst(uniq.map((l) => l.mark)), lines: uniq.map((l) => icon(l.mark) + l.text) };
  }
  return out;
}

// ------------------------------------------------------------------ Check now (read-only) and the camera switch
async function legacyJobs(db: any, set: boolean | null): Promise<any[] | null> {
  const { data, error } = await db.rpc("holiday_legacy_jobs_v1", { p_set: set });
  return error ? null : (data as any[]);
}

/** Legacy phase -> the moment its switch is due (Central), for "not on 24/7 yet" vs "ready". */
const LEGACY_DUE: Record<string, string> = { apply_christmas: "2026-12-24T18:00:00", restore_christmas: "2026-12-26T07:00:00", apply_newyear: "2026-12-31T18:00:00", restore_newyear: "2027-01-02T07:00:00" };

/** Unit names as letters and digits only, so "SOLAR SPOTTER 013" and "SOLARSPOTTER 013" are one unit. */
const normUnit = (u: unknown) => String(u ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

async function checkResult(db: any, h: any, siteRows: { site: string; status: string; units: string[] }[], answers: Map<string, string>) {
  if (!h.checked_at) return null;
  const since = new Date(Date.parse(h.checked_at) - 5000).toISOString();
  const now = Date.now(), age = now - Date.parse(h.checked_at);
  const ids: number[] = Array.isArray(h.check_requests) ? h.check_requests : [];
  const [rsQ, wQ] = await Promise.all([
    ids.length ? db.rpc("holiday_check_responses_v1", { p_ids: ids }) : Promise.resolve({ data: [] }),
    db.from("holiday_watchful_events").select("site_label, action, detail, choice, observed_at").eq("holiday_label", h.label).eq("live", false).gte("observed_at", since).order("observed_at"),
  ]);
  const resp = (rsQ.data ?? []) as { id: number; status_code: number | null; content: any; error_msg: string | null }[];
  // Each camera / recorder check answers with every unit's result; the Watchful one with every site's.
  const calls = checkCalls({ ...h, label: h.label }, Date.parse(h.checked_at));
  const unitLines = new Map<string, { mark: Mark; text: string }[]>();
  const other: string[] = [];
  let answered = 0;
  for (const r of resp) {
    const c = r.content;
    if (!c || !Array.isArray(c.results)) continue;
    if (c.summary?.sites !== undefined) continue; // the Watchful answer: read from its events below
    answered++;
    const ph = String(c.phase ?? c.mode ?? "");
    const kind: "apply" | "restore" = /restore/.test(ph) ? "restore" : "apply";
    const at = h.legacy ? LEGACY_DUE[ph] : (kind === "apply" ? h.start_local : h.end_local);
    const due = !!at && now >= chicagoToUtcMs(at) + 3600_000;
    for (const x of c.results as any[]) {
      const unit = normUnit(x.unit);
      if (!unit) continue;
      const detail = x.channel ? `channel ${x.channel}: ${x.detail ?? ""}` : x.detail ?? null;
      const l = camLine({ unit_key: x.unit, action: "check", outcome: String(x.result ?? "unknown"), detail, kind, due });
      if (l.text) unitLines.set(unit, [...(unitLines.get(unit) ?? []), l]);
    }
  }
  const camChecks = resp.filter((r) => r.content?.summary?.sites === undefined).length;
  const failedCalls = resp.filter((r) => r.content?.summary?.sites === undefined && (r.status_code !== 200 || !Array.isArray(r.content?.results)));
  for (const f of failedCalls) other.push(`❌ A camera check did not answer properly (${f.status_code ?? "no answer"}${f.error_msg ? ", " + f.error_msg.slice(0, 80) : ""}). Press Check now again.`);
  const pending = age < 180_000 && (camChecks < calls.length || !(wQ.data ?? []).length);
  if (!pending && camChecks < calls.length) other.push(age > 5 * 3600_000 ? "⚠️ This check is old and its camera results are no longer kept. Press Check now again." : "❌ A camera check did not answer in 3 minutes. Press Check now again.");
  const wl = new Map<string, { mark: Mark; text: string }[]>();
  const seenW = new Set<string>();
  for (const w of (wQ.data ?? []) as any[]) {
    const k = w.site_label + "|" + w.action; if (seenW.has(k)) continue; seenW.add(k);
    const l = watchLine(w.action, w.detail, w.choice);
    if (l.text) wl.set(w.site_label, [...(wl.get(w.site_label) ?? []), l]);
  }
  const sites: Record<string, { mark: Mark; lines: string[] }> = {};
  const totals: Record<Mark, number> = { ok: 0, warn: 0, bad: 0, info: 0, later: 0 };
  const icon = (m: Mark) => (m === "bad" ? "❌ " : m === "warn" ? "⚠️ " : m === "ok" ? "✅ " : m === "later" ? "🕑 " : "");
  for (const s of siteRows) {
    const ch = answers.get(s.site);
    let ls: { mark: Mark; text: string }[];
    if (s.status === "removed") ls = [{ mark: "info", text: "Left out: not emailed, keeps its normal schedule" }];
    else if (ch === undefined) ls = [{ mark: "info", text: "No answer: keeps its normal schedule" }];
    else if (ch === "normal") ls = [{ mark: "ok", text: "No change: keeps its normal schedule" }];
    else {
      ls = s.units.length ? [] : [{ mark: "warn", text: "No unit on COS's list for this site: Watchful switches it, but IT won't get a camera to set" }];
      for (const u of s.units) { const got = unitLines.get(normUnit(u)); ls.push(...(got?.length ? got : (camChecks ? [missingLine(u)] : []))); }
      const w = wl.get(s.site);
      ls.push(...(w?.length ? w : (seenW.size ? [{ mark: "warn" as Mark, text: "Watchful: not checked for this site" }] : [])));
      if (!ls.length) ls = [{ mark: "warn", text: "No camera or Watchful reading for this site yet" }];
    }
    const uniq = [...new Map(ls.map((l) => [l.text, l])).values()];
    const m = worst(uniq.map((l) => l.mark));
    totals[m]++;
    sites[s.site] = { mark: m, lines: uniq.map((l) => icon(l.mark) + l.text) };
  }
  return { at: h.checked_at, by: h.checked_by, pending, runs: camChecks, expected: calls.length, totals, sites, other };
}

async function startCheck(db: any, h: any, who: Who) {
  if (h.checked_at && Date.now() - Date.parse(h.checked_at) < 120_000) return { ok: true, already: true, note: "A check is already running. Results show here in a minute or two." };
  if (h.status === "cancelled") return { ok: false, error: "This holiday is cancelled." };
  await db.from("holiday_calendar").update({ checked_at: new Date().toISOString(), checked_by: who.email, check_requests: [] }).eq("label", h.label);
  const by = `COS check now by ${who.email}`;
  const calls = checkCalls(h);
  const ids: number[] = [];
  for (const c of calls) { const r = await db.rpc("holiday_cal_call_v1", { p_fn: c.fn, p_body: { ...c.body, requested_by: by } }); if (typeof r.data === "number") ids.push(r.data); }
  const w = await db.rpc("holiday_cal_call_v1", { p_fn: "holiday-watchful", p_body: { mode: "holiday_sync", ...(h.legacy ? {} : { label: h.label }), requested_by: by } });
  if (typeof w.data === "number") ids.push(w.data);
  await db.from("holiday_calendar").update({ check_requests: ids }).eq("label", h.label);
  return { ok: true, started: calls.length + 1 };
}

async function save(db: any, who: Who, b: any) {
  const label = typeof b?.label === "string" ? b.label : null;
  const checked = checkHoliday(b);
  if (!checked.ok) return checked;
  // Two holidays on the same days would both write Watchful and the cameras: refuse it (Christmas included).
  const { data: others, error: oErr } = await db.from("holiday_calendar").select("label, name, start_local, end_local").neq("status", "cancelled").eq("practice", false);
  if (oErr) return { ok: false, error: oErr.message };
  const clash = ((others ?? []) as any[]).find((o) => o.label !== label && overlaps(o, checked.h));
  if (clash) return { ok: false, error: `Those days overlap ${clash.name} (${clash.start_local.slice(5, 10)} to ${clash.end_local.slice(5, 10)}). Pick other days, or change ${clash.name}.` };
  if (label) {
    const { data: cur } = await db.from("holiday_calendar").select("label, status, legacy, sent_at, practice").eq("label", label).maybeSingle();
    if (!cur) return { ok: false, error: "That holiday is not on the calendar." };
    if (cur.practice) return { ok: false, error: "A practice sets its own times. Cancel it and start a new one." };
    if (cur.legacy) return { ok: false, error: "Christmas and New Year 2026 is run by its own jobs and can't be changed here." };
    if (cur.sent_at || cur.status === "approved") return { ok: false, error: "The emails are already approved, so the dates are set. Tell me in the chat if they have to change." };
    const { error } = await db.from("holiday_calendar").update({ ...checked.h, notes: typeof b?.notes === "string" ? b.notes.slice(0, 500) : null, updated_at: new Date().toISOString() }).eq("label", label);
    return error ? { ok: false, error: error.message } : { ok: true, label };
  }
  let l = labelFor(checked.h.name, checked.h.holiday_date);
  for (let i = 2; i < 9; i++) { const { data } = await db.from("holiday_calendar").select("label").eq("label", l).maybeSingle(); if (!data) break; l = `${labelFor(checked.h.name, checked.h.holiday_date)}_${i}`; }
  const { error } = await db.from("holiday_calendar").insert({ label: l, ...checked.h, status: "planned", notes: typeof b?.notes === "string" ? b.notes.slice(0, 500) : null, created_by: who.email });
  return error ? { ok: false, error: error.message } : { ok: true, label: l };
}

// ------------------------------------------------------------------ practice run
/** Puts a practice on the calendar: one test site, the Owner's phone, the lab unit. Nothing is sent until Approve. */
async function startPractice(db: any, who: Who) {
  const { data: open, error } = await db.from("holiday_calendar").select("label, name").eq("practice", true).not("status", "in", "(cancelled,done)").limit(1);
  if (error) return { ok: false, error: error.message };
  if (open?.length) return { ok: false, error: `${open[0].name} is still on the calendar. Finish it or cancel it first.`, label: open[0].label };
  const ps = await practiceSite(db);
  if (!ps.ok) return ps;
  const now = Date.now(), name = practiceName(now), t = practiceTimes(now);
  let l = labelFor(name, t.holiday_date);
  for (let i = 2; i < 9; i++) { const { data } = await db.from("holiday_calendar").select("label").eq("label", l).maybeSingle(); if (!data) break; l = `${labelFor(name, t.holiday_date)}_${i}`; }
  const ins = await db.from("holiday_calendar").insert({ label: l, name, ...t, channel: "text", practice: true, status: "planned", cameras_on: true,
    notes: `practice run: ${ps.site}, ${ps.unit}, the Owner's own phone`, created_by: who.email }).select(HCOLS).single();
  if (ins.error || !ins.data) return { ok: false, error: ins.error?.message ?? "The practice could not be saved." };
  const p = await preparePractice(db, ins.data);
  if (!p.ok) { await db.from("holiday_calendar").update({ status: "cancelled", notes: `practice not started: ${p.error}`.slice(0, 500) }).eq("label", l); return p; }
  return { ok: true, label: l, site: ps.site, unit: ps.unit };
}
/** Run the next step now: the practice's due steps, without waiting for the 15-minute run. */
async function practiceStep(db: any, h: Holiday & { last_tick_at?: string | null }, started: number) {
  if (h.status !== "approved") return { ok: false, error: "Start the practice first." };
  if (h.last_tick_at && Date.now() - Date.parse(h.last_tick_at) < 20_000) return { ok: true, already: true, note: "COS ran its steps a moment ago. Give it 20 seconds." };
  const r = await runSteps(db, h, started);
  const steps = r.steps.filter((x) => x !== "digest");
  return { ok: true, steps: r.steps, note: steps.length ? `COS ${steps.map((x) => STEP_WORDS[x]).join(", ")}. Camera and Watchful answers show here in a minute.` : "Nothing is due right now." };
}

// ------------------------------------------------------------------ handler
Deno.serve(async (req: Request) => {
  const started = Date.now();
  const H = cors(req);
  const reply = (b: unknown, st = 200) => new Response(JSON.stringify(b), { status: st, headers: H });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: H });
  if (req.method !== "POST") return reply({ ok: false, error: "Use POST." }, 405);
  if (!URL_ || !SERVICE) return reply({ ok: false, error: "The holiday calendar is unavailable." }, 503);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  let b: any = {};
  try { const x = await req.json(); if (x && typeof x === "object" && !Array.isArray(x)) b = x; } catch { /* */ }
  const action = String(b.action ?? "");

  // Customer answer page: no sign-in, the private link is the key.
  if (action === "answer_load" || action === "answer_save") {
    const raw = typeof b.t === "string" && /^[A-Za-z0-9_-]{20,64}$/.test(b.t) ? b.t : null;
    if (!raw) return reply({ ok: false, error: "This link is not valid." }, 400);
    // A test email's link is "test-" + the site's token: it shows the real page but never saves (James, 20 Dec: his test press saved ACE Spring).
    const test = raw.startsWith("test-"), t = test ? raw.slice(5) : raw;
    const { data: s } = await db.from("holiday_form_sends").select("holiday_label, site_label, status").eq("answer_token", t).maybeSingle();
    if (!s) return reply({ ok: false, error: "This link is not valid." }, 404);
    const { data: h } = await db.from("holiday_calendar").select(HCOLS).eq("label", s.holiday_label).maybeSingle();
    if (!h || h.status === "cancelled") return reply({ ok: false, error: "This holiday is no longer scheduled." }, 410);
    const over = Date.now() > chicagoToUtcMs(h.end_local);
    if (action === "answer_load") {
      const { data: a } = await db.from("holiday_form_answers").select("raw_choice, choice, submitted_at, responder_name").eq("holiday_label", h.label).eq("site_label", s.site_label)
        .in("status", ["recorded", "recorded_watchful_only"]).order("submitted_at", { ascending: false }).limit(1);
      const { data: w } = await db.from("holiday_site_windows").select("christmas_start_local, christmas_end_local").eq("holiday_label", h.label).eq("site_label", s.site_label).maybeSingle();
      return reply({ ok: true, test, practice: h.practice === true, site: s.site_label, holiday: { name: h.name, date: h.holiday_date, start: h.start_local, end: h.end_local, window_text: windowText(h.start_local, h.end_local), answer_by: h.answer_by },
        answer: a?.[0] ? { text: a[0].raw_choice, choice: a[0].choice, at: a[0].submitted_at, own: w?.christmas_start_local ? { start: w.christmas_start_local, end: w.christmas_end_local } : null } : null, over });
    }
    if (over) return reply({ ok: false, error: "This holiday has passed." }, 409);
    const choice = String(b.choice ?? "");
    // A practice runs on its own short clock, so it takes No change or Closed, not other times.
    if (!test && h.practice && choice === "custom") return reply({ ok: false, error: "This is a practice run: pick No change or Closed." }, 400);
    if (test) {
      if (!["normal", "closed", "custom"].includes(choice)) return reply({ ok: false, error: "Pick one option." }, 400);
      const own = choice === "custom" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(b.start)) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(b.end))
        ? ` from ${whenText(String(b.start) + ":00")} through ${whenText(String(b.end) + ":00")}` : "";
      return reply({ ok: true, test: true, saved: "TEST ONLY, nothing was saved. A customer would see: " + (choice === "normal" ? "No change: your site keeps its normal schedule." : `24-hour monitoring${own || " " + windowText(h.start_local, h.end_local)}.`) });
    }
    const r = await db.rpc("holiday_cal_answer_v1", { p_token: t, p_choice: choice, p_start: String(b.start ?? ""), p_end: String(b.end ?? ""),
      p_name: String(b.name ?? "").slice(0, 120), p_email: String(b.email ?? "").slice(0, 160), p_note: String(b.note ?? "").slice(0, 400) });
    if (r.error) return reply({ ok: false, error: "Your answer could not be saved. Please try again." }, 500);
    if (r.data?.ok !== true) return reply({ ok: false, error: String(r.data?.error ?? "Your answer could not be saved.") }, 400);
    // Watchful right away once the holiday is under way, instead of waiting for the next 15-minute tick.
    if (h.status === "approved" && h.sent_at) await db.rpc("holiday_cal_call_v1", { p_fn: "holiday-watchful", p_body: { mode: "holiday_sync", label: h.label, sites: [s.site_label], live: true, confirm: "WATCHFUL HOLIDAY SYNC", requested_by: "answer page" } });
    const own = choice === "custom" ? ` from ${whenText(String(b.start) + ":00")} through ${whenText(String(b.end) + ":00")}` : "";
    return reply({ ok: true, saved: choice === "normal" ? "No change: your site keeps its normal schedule." : `24-hour monitoring${own || " " + windowText(h.start_local, h.end_local)}.` });
  }

  // The 15-minute tick.
  const cron = req.headers.get("x-camera-cron-secret");
  if (cron) {
    const { data: ok } = await db.rpc("verify_camera_health_cron_secret", { candidate: cron });
    if (ok !== true) return reply({ ok: false, error: "caller not recognised" }, 403);
    if (action === "tick") return reply(await tick(db, started));
    if (action === "list") return reply(await list(db));
    if (action === "detail") return reply(await detail(db, String(b.label ?? "")));
    // Lab checks: build a planned holiday's list, or send its test email (to James only).
    if (action === "prepare" || action === "test") {
      const { data: h } = await db.from("holiday_calendar").select(HCOLS).eq("label", String(b.label ?? "")).maybeSingle();
      if (!h || h.legacy || h.status === "approved") return reply({ ok: false, error: "only a planned calendar holiday" }, 400);
      if (action === "prepare") return reply(h.prepared_at ? { ok: true, already: true } : await prepare(db, h));
      if (!h.prepared_at) return reply({ ok: false, error: "prepare first" }, 400);
      return reply(await sendMail(db, h, b.reminder === true, started, JAMES));
    }
    return reply({ ok: false, error: "Unknown action." }, 400);
  }

  // COS app.
  const tok = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!tok || tok.length > 8192) return reply({ ok: false, error: "Sign in to COS to continue." }, 401);
  let who: Who | null = null;
  try { who = await signedIn(tok); } catch { return reply({ ok: false, error: "Your sign-in could not be checked." }, 503); }
  if (!who) return reply({ ok: false, error: "The holiday calendar is for COS Owner and IT accounts." }, 403);
  if (action === "list") return reply(await list(db));
  if (action === "detail") return reply(await detail(db, String(b.label ?? "")));
  if (action === "defaults") return reply({ ok: true, ...defaultsFor(String(b.holiday_date ?? "")) });
  if (action === "check") {
    const { data: hc } = await db.from("holiday_calendar").select(HCOLS).eq("label", String(b.label ?? "")).maybeSingle();
    if (!hc) return reply({ ok: false, error: "That holiday is not on the calendar." }, 404);
    return reply(await startCheck(db, hc, who));
  }
  if (action === "putback") {
    const { data: hp } = await db.from("holiday_calendar").select(HCOLS).eq("label", String(b.label ?? "")).maybeSingle();
    if (!hp) return reply({ ok: false, error: "That holiday is not on the calendar." }, 404);
    const site = typeof b.site === "string" ? b.site.slice(0, 200) : "";
    if (!site) return reply({ ok: false, error: "Pick a site." }, 400);
    return reply(await startPutback(db, hp, who, site));
  }
  if (who.role !== "owner") return reply({ ok: false, error: "Only the Owner can change the holiday calendar." }, 403);
  if (action === "save") return reply(await save(db, who, b));
  if (action === "practice_start") return reply(await startPractice(db, who));

  const label = String(b.label ?? "");
  const { data: h } = await db.from("holiday_calendar").select(HCOLS).eq("label", label).maybeSingle();
  if (!h) return reply({ ok: false, error: "That holiday is not on the calendar." }, 404);
  // The camera switch: Christmas / New Year turns its 14 cron jobs on or off; a calendar holiday sets cameras_on.
  if (action === "cameras") {
    const on = b.on === true;
    if (b.on !== true && b.on !== false) return reply({ ok: false, error: "Say on or off." }, 400);
    if (h.status === "cancelled" || h.status === "done") return reply({ ok: false, error: "This holiday is over or cancelled." }, 409);
    if (h.legacy) {
      const jobs = await legacyJobs(db, on);
      if (!jobs) return reply({ ok: false, error: "The camera jobs could not be switched. Nothing changed." }, 500);
      const now = jobs.filter((j) => j.active).length;
      if (on ? now !== jobs.length : now !== 0) return reply({ ok: false, error: `Only ${now} of ${jobs.length} camera jobs are on. Try again.`, jobs }, 500);
      await db.from("holiday_calendar").update({ updated_at: new Date().toISOString(), last_tick_note: `camera jobs turned ${on ? "on" : "off"} by ${who.email} at ${new Date().toISOString()}` }).eq("label", label);
      return reply({ ok: true, on, jobs: jobs.length });
    }
    await db.from("holiday_calendar").update({ cameras_on: on, updated_at: new Date().toISOString() }).eq("label", label);
    return reply({ ok: true, on });
  }
  if (h.legacy) return reply({ ok: false, error: "Christmas and New Year 2026 is run by its own jobs." }, 400);
  if (action === "practice_step") {
    if (!h.practice) return reply({ ok: false, error: "Only a practice run has this button." }, 400);
    return reply(await practiceStep(db, h, started));
  }
  if (action === "cancel") {
    if (h.practice && h.status === "approved") return reply({ ok: false, error: "The practice is running and finishes by itself. To stop it early, open its site and press Put back to normal now." }, 409);
    if (h.sent_at || (await db.from("holiday_form_sends").select("id", { count: "exact", head: true }).eq("holiday_label", label).eq("status", "sent")).count)
      return reply({ ok: false, error: "Customers already have this holiday's email, so it can't be cancelled from here. Tell me in the chat and I'll undo it with them." }, 409);
    await db.from("holiday_calendar").update({ status: "cancelled", updated_at: new Date().toISOString(), notes: `cancelled by ${who.email}` }).eq("label", label);
    return reply({ ok: true });
  }
  if (action === "prepare") {
    if (h.sent_at || h.status === "approved") return reply({ ok: false, error: "This list is already approved." }, 409);
    if (h.prepared_at) return reply({ ok: true, already: true, ...(await detail(db, label)) });
    return reply(await prepare(db, h));
  }
  if (action === "test") {
    if (!h.prepared_at) { const p = await prepare(db, h); if (!p.ok) return reply(p); }
    const { data: h2 } = await db.from("holiday_calendar").select(HCOLS).eq("label", label).single();
    return reply(await sendMail(db, h2, b.reminder === true, started, JAMES));
  }
  if (action === "approve") {
    if (h.status === "approved") return reply({ ok: true, already: true });
    if (!h.prepared_at) { const p = await prepare(db, h); if (!p.ok) return reply(p); }
    // A practice's clock starts at this tap: monitoring from 30 minutes from now to 75 minutes from now.
    const { data: h2 } = await db.from("holiday_calendar").update({ status: "approved", approved_by: who.email, approved_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...(h.practice ? practiceTimes() : {}) })
      .eq("label", label).select(HCOLS).single();
    if (h2?.practice) {
      // Save the test site's normal Watchful schedule before anything is written (the cameras go back to it).
      await db.rpc("holiday_cal_call_v1", { p_fn: "holiday-watchful", p_body: { mode: "snapshot_schedules", label, force: true, requested_by: `practice started by ${who.email}` } });
      const r = await sendMail(db, h2, false, started);
      return reply({ ok: true, approved: true, practice: true, sent: r.sent, left: r.left, start: h2.start_local, end: h2.end_local,
        note: r.sent ? "The practice text is on its way to your phone. Open its link and pick Closed." : `The practice text did not go${(r as any).error ? ": " + (r as any).error : ""}. COS tries again with the next step.` });
    }
    if (chicagoDay() < h2.send_on) return reply({ ok: true, approved: true, sends_on: h2.send_on });
    const r = await sendMail(db, h2, false, started);
    // A text run that could not finish is tried again by the 15-minute run: the holiday is approved either way.
    return reply({ ok: h2.channel === "text" ? true : r.ok, approved: true, sent: r.sent, left: r.left, note: (r as any).note ?? (r.left ? "The rest go out with the next 15-minute run." : null) });
  }
  return reply({ ok: false, error: "Unknown action." }, 400);
});
