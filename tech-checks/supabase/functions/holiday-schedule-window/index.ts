// holiday-schedule-window — applies and restores the holiday window on the
// cameras of sites whose customer chose a closed option on the holiday form.
//
// Built 2026-12-10 for James Martin (Operations Manager), who chose automatic
// apply after the Watchful step, and said "yes, continue" to building this
// writer and dry-running it on his own test answer first.
// v2 (2026-12-10): reads ONLY the schedule-plan records (rule_path = PLAN);
// the intrusion-rule records saved by holiday-intrusion are left alone.
// v3 (2026-12-10 13:45, James: "Do this"): a standalone camera of a chosen
// unit that has NO saved original is now reported as "held" (never written)
// instead of being left out of the report. Example: Helios 012's PTZ.
// v4 (2026-12-10 14:00, James: "we need a fix that does not involve human
// intervention"): login lockout guard. A unit whose camera refused the sign-in
// is tried again at most once an hour, and never more than 3 times in a phase,
// so repeated runs and retries can never lock out the camera's account.
// v5 (2026-12-10 14:45, James: "save each original automatically just before
// the change ... or go grab them now"): a camera with no saved original is no
// longer simply held. Before an APPLY (dry run or live), the writer reads the
// camera's current schedule and saves it as the original, then carries on as
// usual. The address comes from COS (never Watchful) and the camera must
// report the serial COS has. Restores never capture: a camera with no saved
// original is never written on a restore. New {"mode":"capture","units":[...]}
// saves originals only (read-only on the cameras) and never replaces one.
// v6 (15:20): (a) a sign-in reply with LockStatus -1 is NOT a lockout. Only a
// LockStatus above 0 is; SolarSpotter 001 Cams 2-4 answer -1 and were wrongly
// treated as refused. (b) James: "there should be other saved passwords that you
// can try": a device listed in camera_login_hints uses the saved password it is
// known to accept (index only; passwords stay in the vault).
// v7 (15:40, James: "run the retry now"): the lockout guard no longer counts
// the false refusals v5 logged for "ResponseCode 0, LockStatus -1" replies,
// which were successful sign-ins. The log rows themselves are kept.
// v8 (16:25, James: "Don't revert back to the camera original, revert back to the original that was
// in watchful"): a RESTORE now writes the schedule of the camera's site as saved from Watchful
// (holiday_watchful_schedules, pre-holiday, frozen Dec 24 5 PM CT), fitted into the camera's own plan
// layout. The camera's saved original is no longer the restore target. A unit on no site or on more
// than one site, a site with no saved Watchful schedule, or a schedule with more armed periods in a
// day than the camera holds is HELD (left on the holiday plan) and reported. A dry run may name any
// units (read-only check); a live run still reaches only units whose customer chose a closed option.
// v9 (16:50): an APPLY also accepts a camera that already holds its site's Watchful schedule (not
// only its saved original) as its normal state, so cameras someone aligned to Watchful are not held.
// v10 (2026-12-11): per-site longer windows (holiday_site_windows): a normal restore skips those sites' units
// ("later"); {"extended":true} restores only them, and live only once their own end time is near.
// v11 (2026-12-18): custom START times too; extended apply/restore act only on units due now (others "not_yet").
// v12 (2026-12-20, James: a calendar "where we can set holidays through out the year"): {"holiday_label": "<COS
// holiday-calendar label>", "phase": "apply" | "restore"} for a calendar holiday. Its customers' choice is "closed";
// every site's window is its own times (holiday_site_windows, christmas_* columns) or the holiday's window, and the
// run acts only on units due now, the way an extended run does (apply from 30 min before the start until the end,
// restore from 30 min before the end; Central time with summer time). Live confirm: "HOLIDAY APPLY <label>" /
// "HOLIDAY RESTORE <label>". Without a calendar label this is the Christmas / New Year 2026 writer exactly as before.
// v13 (2026-12-21, James: "yes" to a per-site "Put back to normal now" button): {"phase":"putback","units":[...]}
// restores ONLY the given units whose cameras this writer switched to 24/7 and has not put back yet, right away,
// whatever their window (COS sets the site's answer to No change first, so no apply or retry reaches them again).
// Same restore rules as always: the site's saved Watchful schedule, only if the camera still holds the 24/7 plan.
// Live confirm "HOLIDAY PUTBACK" (Christmas / New Year) or "HOLIDAY PUTBACK <label>". Every other phase is unchanged.
//
// Phases (one per call):
//   apply_christmas   Dec 24 ~17:30  sites: closed_christmas, closed_both_holidays, closed_whole_break
//   restore_christmas Dec 26 ~07:05  sites: closed_christmas, closed_both_holidays
//   apply_newyear     Dec 31 ~17:30  sites: closed_both_holidays, closed_whole_break
//   restore_newyear   Jan 2  ~07:05  sites: closed_both_holidays, closed_whole_break
//
// "apply" writes 24 hours every day; "restore" writes back the camera's own
// original, saved in holiday_schedule_baselines.
// A camera's weekly plan has no dates, which is why the writes are timed.
//
// Default is a DRY RUN: everything is checked and read, nothing is written to
// a camera. A live run needs {"live":true,"confirm":"HOLIDAY <PHASE IN CAPITALS>"}.
//
// Safety, per camera:
//   - Address comes from COS and must still equal the address saved with the
//     original; the device must report the serial COS has for it.
//   - Apply only if the camera still holds its saved original (or is already
//     24/7). If someone changed it since, it is held, not overwritten.
//   - Restore only if the camera still holds the 24/7 plan this writer put
//     there (or already holds its original). Anything else is held.
//   - Writes are sent the way the camera's own page sends them, then read
//     back. Success = the camera holds the intended plan.
//   - One login per camera, never retried in a run; a login failure stops that
//     unit, and the lockout guard spaces later tries (see v4).
//   - Outbound requests are limited to login, device info, plan read and plan
//     write, on that camera's own address and web ports.

// v14 (2026-12-29): the 24-hour switch stops 30 min before a window ends (due.ts), so it never overlaps the put-back.
// v15 (2026-12-29, James: "A"): once a site's holiday is over, a restore or put-back goes to the Watchful schedule COS
//   read this morning (wfsource.ts, public.holiday_watchful_now_v1); during the holiday the saved copy stays. Each result
//   carries restore_source "daily" or "saved".
import { crypto } from "jsr:@std/crypto@1";
import { createClient } from "npm:@supabase/supabase-js@2";
import { applyDue, restoreDue } from "./due.ts";
import { useDaily, sourceOf } from "./wfsource.ts";

const LOGIN = "/LAPI/V1.0/System/Security/Login";
const INFO = "/LAPI/V1.0/System/DeviceInfo";
const PLAN = "/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone";
const CAM_BASE = [1400, 1500, 1600, 1700];
const CAM_PORTS = [...CAM_BASE, 80];
const TIMEOUT = 12_000;
const RUN_BUDGET_MS = 130_000;
const UNIT_CONCURRENCY = 6;
const SENTINEL = { Begin: "24:00:00", End: "24:00:00" };
const MAX_LOGIN_FAILS = 3;               // per unit per phase (20-hour look-back)
const LOGIN_GAP_MS = 55 * 60_000;        // at most one sign-in try an hour after a refusal

const PHASES: Record<string, { kind: "apply" | "restore"; choices: string[] }> = {
  apply_christmas: { kind: "apply", choices: ["closed_christmas", "closed_both_holidays", "closed_whole_break"] },
  restore_christmas: { kind: "restore", choices: ["closed_christmas", "closed_both_holidays"] },
  apply_newyear: { kind: "apply", choices: ["closed_both_holidays", "closed_whole_break"] },
  restore_newyear: { kind: "restore", choices: ["closed_both_holidays", "closed_whole_break"] },
};

// ------------------------------------------------------------------ guard
function guarded(host: string): typeof fetch {
  const real = globalThis.fetch;
  const allowed: [string, string][] = [["PUT", LOGIN], ["GET", INFO], ["GET", PLAN], ["PUT", PLAN]];
  return ((input: any, init?: RequestInit) => {
    let u: URL;
    try { u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url); }
    catch { return Promise.reject(new Error("blocked: bad URL")); }
    const m = String(init?.method ?? "GET").toUpperCase();
    const port = Number(u.port || 80);
    if (u.protocol !== "http:" || u.hostname !== host || !CAM_PORTS.includes(port) ||
        !allowed.some(([am, ap]) => am === m && ap === u.pathname)) {
      return Promise.reject(new Error(`blocked by guard: ${m} ${u.host}${u.pathname}`));
    }
    return real(input, init);
  }) as typeof fetch;
}

// ----------------------------------------------------------------- digest
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const md5 = async (s: string) => hex(await crypto.subtle.digest("MD5", new TextEncoder().encode(s)));
const env = (j: any) => (j && typeof j === "object" && j.Response) ? j.Response : j;
function params(ch: string) {
  const g = (k: string) => (ch.match(new RegExp(`${k}="?([^\\",]+)"?`, "i")) || [])[1] || "";
  return { realm: g("realm"), nonce: g("nonce"), qop: g("qop"), opaque: g("opaque") };
}
type Session = { f: typeof fetch; base: string; challenge: string; nc: number; user: string; pass: string; key: string };
async function digest(s: Session, method: string, uri: string) {
  s.nc += 1;
  const p = params(s.challenge);
  const nc = s.nc.toString(16).padStart(8, "0");
  const cnonce = hex(globalThis.crypto.getRandomValues(new Uint8Array(8)).buffer);
  const ha1 = await md5(`${s.user}:${p.realm}:${s.pass}`);
  const ha2 = await md5(`${method}:${uri}`);
  const resp = p.qop ? await md5(`${ha1}:${p.nonce}:${nc}:${cnonce}:${p.qop}:${ha2}`) : await md5(`${ha1}:${p.nonce}:${ha2}`);
  let h = `Digest username="${s.user}", realm="${p.realm}", nonce="${p.nonce}", uri="${uri}", response="${resp}"`;
  if (p.qop) h += `, qop=${p.qop}, nc=${nc}, cnonce="${cnonce}"`;
  if (p.opaque) h += `, opaque="${p.opaque}"`;
  return h;
}

class Hold extends Error {}       // not written, on purpose
class LoginFail extends Error {}  // stop the unit
class Unreachable extends Error {}

async function login(f: typeof fetch, host: string, port: number, user: string, pass: string): Promise<Session> {
  const base = `http://${host}:${port}`;
  const body = JSON.stringify({ UserName: user, Password: "" });
  let first: Response;
  try {
    first = await f(base + LOGIN, { method: "PUT", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(TIMEOUT) });
  } catch (e) {
    throw new Unreachable(`could not connect to ${host}:${port} (no password sent): ${String((e as any)?.message || e).slice(0, 100)}`);
  }
  const challenge = first.headers.get("www-authenticate") || "";
  await first.text().catch(() => "");
  if (first.status !== 401 || !challenge) throw new Unreachable(`${host}:${port} gave no digest challenge (HTTP ${first.status}); no password sent`);
  const s: Session = { f, base, challenge, nc: 0, user, pass, key: "" };
  const auth = await digest(s, "PUT", LOGIN);
  const second = await f(base + LOGIN, { method: "PUT", headers: { "content-type": "application/json", authorization: auth }, body, signal: AbortSignal.timeout(TIMEOUT) });
  const j = env(await second.json().catch(() => ({})));
  const key = [j?.Data?.ServerString, j?.ServerString].find((v: any) => typeof v === "string" && v.length >= 8) ?? "";
  if (!second.ok || j?.ResponseCode !== 0 || !key || Number(j?.LockStatus ?? 0) > 0) {
    throw new LoginFail(`login refused (ResponseCode ${j?.ResponseCode ?? "?"}, LockStatus ${j?.LockStatus ?? "?"}); not retried`);
  }
  s.key = key;
  return s;
}
async function getData(s: Session, path: string) {
  const uri = `${path}?randomKey=${encodeURIComponent(s.key)}`;
  const auth = await digest(s, "GET", uri);
  const r = await s.f(s.base + uri, { headers: { accept: "application/json", authorization: auth }, signal: AbortSignal.timeout(TIMEOUT) });
  const j = env(await r.json().catch(() => null));
  if (!r.ok || j?.ResponseCode !== 0 || (j?.StatusCode !== undefined && j.StatusCode !== 0) || !j?.Data || typeof j.Data !== "object") {
    throw new Error(`read ${path.split("/").pop()} not accepted (HTTP ${r.status}, ResponseCode ${j?.ResponseCode}, StatusCode ${j?.StatusCode})`);
  }
  return j.Data;
}
async function putPlan(s: Session, plan: any) {
  const body = JSON.stringify(plan) + "\r\n";
  let last: any = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const auth = await digest(s, "PUT", PLAN);
    const r = await s.f(s.base + PLAN, { method: "PUT", headers: { "content-type": "application/json; charset=UTF-8", accept: "application/json", authorization: auth }, body, signal: AbortSignal.timeout(TIMEOUT) });
    const text = await r.text().catch(() => "");
    let j: any = null; try { j = env(JSON.parse(text)); } catch { j = null; }
    const www = r.headers.get("www-authenticate");
    last = { http: r.status, ResponseCode: j?.ResponseCode, StatusCode: j?.StatusCode, StatusString: j?.StatusString };
    if (attempt === 1 && (j?.ResponseCode === 3 || r.status === 401) && www) { s.challenge = www; s.nc = 0; continue; }
    break;
  }
  return last;
}

// ------------------------------------------------------------------ plans
function validPlan(p: any): string | null {
  if (!p || typeof p !== "object") return "not an object";
  if (Object.keys(p).sort().join(",") !== "Day,DayNum") return "unexpected fields";
  if (p.DayNum !== 7 || !Array.isArray(p.Day) || p.Day.length !== 7) return "not 7 days";
  const t = /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$|^24:00:00$/;
  const ids = new Set<number>();
  for (const d of p.Day) {
    const id = Number(d?.ID);
    if (!(id >= 0 && id <= 6) || ids.has(id)) return "bad day IDs";
    ids.add(id);
    if (!Array.isArray(d.TimeSection) || !d.TimeSection.length || Number(d.SectionNum) !== d.TimeSection.length) return `day ${id}: bad slots`;
    for (const s of d.TimeSection) if (!t.test(String(s?.Begin)) || !t.test(String(s?.End))) return `day ${id}: bad time`;
  }
  return null;
}
function canon(p: any) {
  return JSON.stringify((Array.isArray(p?.Day) ? p.Day : []).map((d: any) => ({
    ID: Number(d.ID),
    S: (d.TimeSection || []).map((t: any) => `${t.Begin}-${t.End}`).filter((x: string) => x !== "24:00:00-24:00:00").sort(),
  })).sort((a: any, b: any) => a.ID - b.ID));
}
function byDay(p: any) {
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const o: Record<string, string> = {};
  for (const d of JSON.parse(canon(p))) o[names[d.ID]] = d.S.join(", ") || "(none)";
  return o;
}
/** The original's own shape, with every day 00:00:00-23:59:59 and the other slots unused. */
function allDay(baseline: any) {
  const t = JSON.parse(JSON.stringify(baseline));
  for (const d of t.Day) {
    const n = d.TimeSection.length;
    d.TimeSection = [{ Begin: "00:00:00", End: "23:59:59" }];
    while (d.TimeSection.length < n) d.TimeSection.push({ ...SENTINEL });
  }
  return t;
}

// ------------------------------------------------- v5: address for capture
/** Camera number 1-4 from the COS name ("Cam 002", "SS011_3", "CAM 4"), as 0-3. */
function cameraIndex(name: string): number | null {
  const s = String(name).toUpperCase();
  let n: number | null = null;
  const m = s.match(/CAM(?:ERA)?\s*0*(\d{1,3})/);
  if (m) n = Number(m[1]);
  else { const u = s.match(/_0*(\d{1,3})\s*$/); if (u) n = Number(u[1]); }
  if (n === null || !Number.isFinite(n)) return null;
  return n >= 1 && n <= 4 ? n - 1 : null;
}
/** Where to reach a camera that has no saved original yet. Address from COS only. */
function captureAddress(c: any, unitCams: any[]): { host: string; port: number; rule: string } | { skip: string } {
  const host = String(c?.source_metadata?.publicIp ?? "").replace("/32", "").trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return { skip: "COS has no plain IPv4 address for it" };
  if (String(c?.source_status ?? "").toLowerCase() !== "online") return { skip: `COS shows it ${c?.source_status ?? "unknown"}, not online` };
  const model = String(c?.source_metadata?.deviceModel ?? "");
  const name = String(c?.device_name ?? "");
  const unit = String(c?.unit_key ?? "");
  if (unitCams.length === 1 && /^ALI-PT/i.test(model)) return { host, port: 80, rule: "single Ranger camera: web port 80" };
  let idx = cameraIndex(name);
  let rule = "camera number in the COS name";
  if (idx === null && /^HELIOS/i.test(unit) && /\bPTZ\b/i.test(name)) { idx = 2; rule = "Helios PTZ = camera 3"; }
  if (idx === null && /^HELIOS/i.test(unit) && /\bCAM\s*$/i.test(name) &&
      !unitCams.some((o) => o.id !== c.id && cameraIndex(String(o.device_name)) === 0)) {
    idx = 0; rule = "Helios camera with no number, and no other camera 1 on the unit";
  }
  if (idx === null) return { skip: `COS name "${name.slice(0, 60)}" has no camera number, so the port cannot be chosen; not guessing` };
  return { host, port: CAM_BASE[idx], rule };
}

// ------------------------------------------------------------------- main
Deno.serve(async (req: Request) => {
  const started = Date.now();
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body, null, 2), { status, headers: { "content-type": "application/json" } });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const secret = req.headers.get("x-camera-cron-secret");
  if (!secret) return reply(401, { ok: false, error: "missing x-camera-cron-secret" });
  const { data: okSecret } = await db.rpc("verify_camera_health_cron_secret", { candidate: secret });
  if (okSecret !== true) return reply(403, { ok: false, error: "caller not recognised" });

  const body = await req.json().catch(() => ({})) as any;
  const label = String(body?.holiday_label ?? "christmas_newyear_2026");
  const captureOnly = String(body?.mode ?? "") === "capture";
  const phaseName = captureOnly ? "capture" : String(body?.phase ?? "");
  const putback = !captureOnly && phaseName === "putback"; // v13
  // v12: a COS holiday-calendar holiday.
  let cal: any = null;
  if (label !== "christmas_newyear_2026") {
    if (!/^[a-z0-9_]{3,60}$/.test(label)) return reply(400, { ok: false, error: "bad holiday_label" });
    const { data: c } = await db.from("holiday_calendar").select("label, name, start_local, end_local, status, legacy, cameras_on").eq("label", label).maybeSingle();
    if (!c || c.legacy) return reply(400, { ok: false, error: `no calendar holiday "${label}"` });
    if (!captureOnly && !putback && (c.status !== "approved" || c.cameras_on === false) && body?.live === true) return reply(409, { ok: false, error: `${label} is not approved for camera changes` });
    cal = c;
  }
  const GENERIC: Record<string, { kind: "apply" | "restore"; choices: string[] }> = { apply: { kind: "apply", choices: ["closed"] }, restore: { kind: "restore", choices: ["closed"] } };
  const phase = captureOnly ? { kind: "capture" as const, choices: [] as string[] } : putback ? { kind: "restore" as const, choices: [] as string[] } : cal ? GENERIC[phaseName] : PHASES[phaseName];
  if (!phase) return reply(400, { ok: false, error: cal ? 'a calendar holiday phase is "apply" or "restore"' : `phase must be one of ${Object.keys(PHASES).join(", ")}, or mode "capture"` });
  const live = !captureOnly && body?.live === true;
  const confirm = cal ? `HOLIDAY ${phaseName.toUpperCase()} ${label}` : `HOLIDAY ${phaseName.toUpperCase()}`;
  if (live && body?.confirm !== confirm) return reply(400, { ok: false, error: `a live run needs confirm "${confirm}"` });
  const onlyUnits: string[] | null = Array.isArray(body?.units) ? body.units.map((u: any) => String(u).toUpperCase()) : null;
  const onlyCams: number[] | null = Array.isArray(body?.camera_device_ids) ? body.camera_device_ids.map(Number) : null;
  const requestedBy = String(body?.requested_by ?? "unspecified").slice(0, 120);
  if (captureOnly && !onlyUnits?.length) return reply(400, { ok: false, error: "capture needs the units to read" });
  if (putback && !onlyUnits?.length) return reply(400, { ok: false, error: "putback needs the units to put back" });
  if (putback && body?.extended === true) return reply(400, { ok: false, error: "putback is never extended" });

  // Which sites: customers whose answer needs this phase (capture: the units given).
  let units: string[];
  if (captureOnly) units = onlyUnits!;
  else if (putback) {
    // v13: only the given units this writer has switched to 24/7 at least once this holiday. Each camera is then
    // restored only if it still holds the 24/7 plan (one already back on its normal plan reads "already in place").
    // Not filtered on restored_verified: a New Year apply does not clear the Christmas restore mark.
    const { data: on, error: onErr } = await db.from("holiday_schedule_baselines").select("unit_key").eq("holiday_label", label).eq("rule_path", PLAN)
      .not("applied_at", "is", null);
    if (onErr) return reply(500, { ok: false, error: `baselines read failed: ${onErr.message}` });
    units = [...new Set<string>(((on ?? []) as any[]).map((x) => String(x.unit_key).toUpperCase()))].filter((u) => onlyUnits!.includes(u));
  } else {
    const { data: choices, error: chErr } = await db.from("holiday_schedule_choices")
      .select("unit_key, choice, response_actor, responded_at").eq("holiday_label", label).in("choice", phase.choices);
    if (chErr) return reply(500, { ok: false, error: `choices read failed: ${chErr.message}` });
    units = [...new Set<string>((choices ?? []).map((c: any) => String(c.unit_key).toUpperCase()))];
    if (onlyUnits) units = live ? units.filter((u) => onlyUnits.includes(u)) : onlyUnits; // v8: a dry run may check any unit
  }

  // v11 window / v9 NVR (2026-12-18, James: "if there's extra programming or different programming from a customer
  // that says they have different programming scheduled than what we offer them then you do it how they say it"):
  // per-site custom windows (holiday_site_windows) can move the START as well as the END of a holiday.
  // A normal run leaves those sites' units alone ("later"); {"extended":true} handles ONLY them, and a live
  // extended run acts only on units that are due now (apply: from 30 min before their start until their end;
  // restore: from 30 min before their end). Units not due yet are reported "not_yet" - nothing is written.
  const extended = body?.extended === true;
  const laterUnits: { unit: string; site: string; until: string; kind: string }[] = [];
  const notYet: { unit: string; site: string; at: string; kind: string }[] = [];
  // v12: a calendar restore also reaches units that were switched to 24/7 and whose customer later chose No change
  // (no longer "closed"): those go back right away instead of staying on 24/7.
  const changedMind = new Set<string>();
  if (!captureOnly && !putback && cal && phase.kind === "restore") {
    const { data: on } = await db.from("holiday_schedule_baselines").select("unit_key").eq("holiday_label", label).not("applied_at", "is", null).or("restored_verified.is.null,restored_verified.eq.false");
    for (const x of (on ?? []) as any[]) { const k = String(x.unit_key).toUpperCase(); if (!units.includes(k)) { changedMind.add(k); units.push(k); } }
  }
  if (!captureOnly && !putback && cal) {
    // v12: every site of a calendar holiday has a window (its own times or the holiday's); act on units due now.
    const centralMs = (v: string) => {
      const base = Date.parse(v.slice(0, 19) + "Z");
      const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
      const wall = (ms: number) => { const q = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return Date.UTC(+q.year, +q.month - 1, +q.day, +q.hour % 24, +q.minute, +q.second); };
      let g = base + 6 * 3600_000; for (let i = 0; i < 3; i++) g += base - wall(g); return g;
    };
    const { data: wr } = await db.from("holiday_site_windows").select("site_label, christmas_start_local, christmas_end_local").eq("holiday_label", label);
    const own = new Map(((wr ?? []) as any[]).map((w) => [String(w.site_label), w]));
    const { data: su3 } = await db.from("holiday_site_units").select("site_label, unit_key, send_status").eq("holiday_label", label);
    const win = new Map<string, { site: string; start: string; end: string }>();
    for (const x of (su3 ?? []) as any[]) {
      if (!x.unit_key || /^removed$/i.test(String(x.send_status))) continue;
      const w = own.get(String(x.site_label));
      win.set(String(x.unit_key).toUpperCase(), { site: String(x.site_label), start: w?.christmas_start_local || cal.start_local, end: w?.christmas_end_local || cal.end_local });
    }
    units = units.filter((u) => win.has(u));
    if (live) units = units.filter((u) => {
      const e = win.get(u)!; const now = Date.now();
      const due = changedMind.has(u) || (phase.kind === "apply" ? applyDue(now, centralMs(e.start), centralMs(e.end)) : restoreDue(now, centralMs(e.end)));
      if (!due) notYet.push({ unit: u, site: e.site, at: phase.kind === "apply" ? e.start : e.end, kind: phase.kind });
      return due;
    });
  } else if (!captureOnly && !putback && (phase.kind === "restore" || phase.kind === "apply")) {
    const isXmas = phaseName.endsWith("christmas");
    const startCol = isXmas ? "christmas_start_local" : "newyear_start_local";
    const endCol = isXmas ? "christmas_end_local" : "newyear_end_local";
    const stdEnd = isXmas ? "2026-12-26T07:00:00" : "2027-01-02T07:00:00";
    const keyCol = phase.kind === "apply" ? startCol : endCol;
    const { data: wr } = await db.from("holiday_site_windows").select("site_label, christmas_start_local, christmas_end_local, newyear_start_local, newyear_end_local").eq("holiday_label", label);
    const custom = new Map(((wr ?? []) as any[]).filter((w) => w[keyCol]).map((w) => [String(w.site_label), { start: w[startCol] ? String(w[startCol]) : null, end: String(w[endCol] ?? stdEnd) }]));
    const { data: su3 } = await db.from("holiday_site_units").select("site_label, unit_key, send_status").eq("holiday_label", label);
    const extUnit = new Map<string, { site: string; start: string | null; end: string }>();
    for (const x of (su3 ?? []) as any[]) {
      if (x.unit_key && custom.has(String(x.site_label)) && !/^removed$/i.test(String(x.send_status))) extUnit.set(String(x.unit_key).toUpperCase(), { site: String(x.site_label), ...custom.get(String(x.site_label))! });
    }
    // Site-local wall time; Texas sites are Central (UTC-6 in Dec/Jan).
    const at = (v: string) => Date.parse(`${v}Z`) + 6 * 3600_000;
    if (extended) {
      units = units.filter((u) => extUnit.has(u));
      if (live) units = units.filter((u) => {
        const e = extUnit.get(u)!; const now = Date.now();
        const due = phase.kind === "apply" ? applyDue(now, at(e.start!), at(e.end)) : restoreDue(now, at(e.end));
        if (!due) notYet.push({ unit: u, site: e.site, at: phase.kind === "apply" ? e.start! : e.end, kind: phase.kind });
        return due;
      });
    } else {
      for (const u of units) if (extUnit.has(u)) { const e = extUnit.get(u)!; laterUnits.push({ unit: u, site: e.site, until: phase.kind === "apply" ? e.start! : e.end, kind: phase.kind }); }
      units = units.filter((u) => !extUnit.has(u));
    }
  } else if (extended) return reply(400, { ok: false, error: "extended is only for an apply or restore phase" });

  const { data: cred } = await db.rpc("get_camera_playback_secrets");
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if (!c0?.username || !c0?.password) return reply(500, { ok: false, error: "no camera credentials" });
  const { data: hintRows } = await db.from("camera_login_hints").select("camera_device_id, password_index");
  const hints = new Map(((hintRows ?? []) as any[]).map((h) => [Number(h.camera_device_id), Number(h.password_index)]));
  /** The saved password a device is known to accept (default unless camera_login_hints says otherwise). */
  const passFor = (id: number) => { const i = hints.get(Number(id)) ?? 0; return i === 0 ? c0.password : ((c0.alt_passwords ?? [])[i - 1] ?? c0.password); };

  // v8: restore target = the site's saved Watchful schedule.
  const unitSites = new Map<string, string[]>();
  const wfSched = new Map<string, any>();
  if (phase.kind === "restore" || phase.kind === "apply") {
    const { data: su } = await db.from("holiday_site_units").select("site_label, unit_key, send_status").eq("holiday_label", label);
    for (const x of (su ?? []) as any[]) {
      if (!x.unit_key || /^removed$/i.test(String(x.send_status))) continue;
      const k = String(x.unit_key).toUpperCase();
      unitSites.set(k, [...new Set([...(unitSites.get(k) ?? []), String(x.site_label)])]);
    }
    const { data: ss } = await db.from("holiday_watchful_schedules").select("site_label, armed_by_day, captured_at").eq("holiday_label", label);
    for (const x of (ss ?? []) as any[]) wfSched.set(String(x.site_label), x);
    // 2026-12-29 (James: "A"): a site whose holiday is over goes back to the Watchful schedule COS read this morning.
    // No answer (the database piece not there yet, or an error) keeps the saved copy for every site.
    const { data: daily } = await db.rpc("holiday_watchful_now_v1", { p_label: label });
    useDaily(wfSched, daily as any, Date.now());
  }
  /** The camera's plan layout (from its saved original) filled with its site's Watchful armed periods. Sunday = ID 0. */
  function watchfulTarget(unitKey: string, original: any): { plan: any; site: string } {
    const sites = unitSites.get(String(unitKey).toUpperCase()) ?? [];
    if (sites.length !== 1) throw new Hold(sites.length ? `unit is on ${sites.length} holiday sites (${sites.join("; ")}); not guessing which Watchful schedule applies, left on the holiday plan` : "unit is on no holiday site, so there is no Watchful schedule to restore to; left on the holiday plan");
    const sc = wfSched.get(sites[0]);
    if (!sc?.armed_by_day) throw new Hold(`no saved Watchful schedule for ${sites[0]}; left on the holiday plan`);
    const t = JSON.parse(JSON.stringify(original));
    for (const d of t.Day) {
      const n = d.TimeSection.length;
      const segs = (sc.armed_by_day[String(Number(d.ID))] ?? []) as string[];
      if (segs.length > n) throw new Hold(`Watchful has ${segs.length} armed periods on day ${d.ID} but the camera plan holds only ${n}; left on the holiday plan`);
      d.TimeSection = segs.map((x) => { const [b, e] = x.split("-"); return { Begin: b, End: e }; });
      while (d.TimeSection.length < n) d.TimeSection.push({ ...SENTINEL });
    }
    const bad = validPlan(t);
    if (bad) throw new Hold(`Watchful schedule does not fit the camera plan (${bad}); left on the holiday plan`);
    return { plan: t, site: sites[0] };
  }

  const { data: rows, error: bErr } = units.length
    ? await db.from("holiday_schedule_baselines").select("*").eq("holiday_label", label).eq("rule_path", PLAN).in("unit_key", units)
    : { data: [], error: null } as any;
  if (bErr) return reply(500, { ok: false, error: `baselines read failed: ${bErr.message}` });
  let targets = captureOnly ? [] : (rows ?? []) as any[];
  if (onlyCams) targets = targets.filter((r) => onlyCams.includes(Number(r.camera_device_id)));
  const devIds = targets.map((r) => r.camera_device_id);
  const { data: devs } = devIds.length
    ? await db.from("camera_devices").select("id, unit_key, device_name, device_serial, source_status, source_metadata").in("id", devIds)
    : { data: [] } as any;
  const devById = new Map((devs ?? []).map((d: any) => [d.id, d]));

  // Standalone cameras of the chosen units with NO saved original.
  // v5: before an apply (or in capture mode) the original is saved first; on a restore they are held.
  const { data: unitCams, error: ucErr } = units.length
    ? await db.from("camera_devices").select("id, unit_key, device_name, device_serial, do_not_use, source_status, source_metadata")
        .in("unit_key", units).eq("source", "vigilant_control_center").eq("device_type", "IPC")
        .eq("activation_state", "active").eq("monitoring_enabled", true)
    : { data: [], error: null } as any;
  if (ucErr) return reply(500, { ok: false, error: `unit cameras read failed: ${ucErr.message}` });
  const camsOfUnit = (u: string) => ((unitCams ?? []) as any[]).filter((c) => String(c.unit_key).toUpperCase() === String(u).toUpperCase());
  const haveBase = new Set(((rows ?? []) as any[]).map((r) => Number(r.camera_device_id)));
  const missing = ((unitCams ?? []) as any[]).filter((c) => !c.do_not_use && !haveBase.has(Number(c.id)) &&
    (!onlyCams || onlyCams.includes(Number(c.id))));
  const captureFirst = phase.kind !== "restore";

  const { data: run } = captureOnly ? { data: null } as any : await db.from("holiday_schedule_runs").insert({
    holiday_label: label, phase: phase.kind, mode: live ? "live" : "dry_run", status: "running",
    started_at: new Date(started).toISOString(), requested_by: `${phaseName}; ${requestedBy}`, cameras_total: targets.length + missing.length,
  }).select("id").single();
  const runId = run?.id ?? null;

  const results: any[] = [];
  const events: any[] = [];
  for (const x of laterUnits) results.push({ unit: x.unit, result: "later", detail: x.kind === "apply" ? `${x.site} has its own start time (${x.until.replace("T", " ").slice(0, 16)} site time); its cameras are set by the custom-window job` : `${x.site} asked to stay closed until ${x.until.replace("T", " ").slice(0, 16)} site time; its cameras are restored by the custom-window job` });
  for (const x of notYet) results.push({ unit: x.unit, result: "not_yet", detail: `${x.site}: its own ${x.kind === "apply" ? "start" : "end"} time is ${x.at.replace("T", " ").slice(0, 16)} site time; nothing written yet` });
  const ev = (r: any, action: string, outcome: string, detail: string, http: number | null = null) =>
    events.push({ run_id: runId, unit_key: r.unit_key, camera_device_id: r.camera_device_id, action, outcome, detail: detail.slice(0, 500), http_status: http });

  /** v4 lockout guard: null = OK to sign in; otherwise the reason this unit is skipped this time. */
  async function loginGuard(ids: number[]): Promise<{ gaveUp: boolean; why: string } | null> {
    const since = new Date(Date.now() - 20 * 3600_000).toISOString();
    const { data, error } = await db.from("holiday_schedule_events").select("run_id, observed_at")
      .in("camera_device_id", ids).eq("outcome", "login_failed").like("action", `${phase.kind}%`).gte("observed_at", since)
      // v7: ignore the false refusals logged before the LockStatus fix (a ResponseCode 0 reply is a successful sign-in)
      .not("detail", "like", "%ResponseCode 0, LockStatus -1)%");
    if (error) return null;
    const tries = new Map<number, number>();
    for (const e of (data ?? []) as any[]) {
      const t = Date.parse(e.observed_at); const k = Number(e.run_id ?? t);
      tries.set(k, Math.max(tries.get(k) ?? 0, t));
    }
    if (tries.size >= MAX_LOGIN_FAILS) return { gaveUp: true, why: `the camera refused the sign-in ${tries.size} times this phase; not trying again so its account is never locked out` };
    const last = Math.max(0, ...tries.values());
    if (last && Date.now() - last < LOGIN_GAP_MS) {
      return { gaveUp: false, why: `the camera refused the sign-in ${Math.round((Date.now() - last) / 60000)} min ago; next try waits until an hour has passed so its account is never locked out` };
    }
    return null;
  }

  /** v5: read the camera's current plan and save it as its original. Read-only on the camera. */
  async function capture(c: any, out: any): Promise<any> {
    const a = captureAddress(c, camsOfUnit(c.unit_key));
    if ("skip" in a) throw new Hold(`no saved original, and it cannot be saved now: ${a.skip}`);
    out.address = `${a.host}:${a.port}`;
    if (!String(c.device_serial ?? "").trim()) throw new Hold("no saved original, and COS has no serial to confirm the camera with");
    const s = await login(guarded(a.host), a.host, a.port, c0.username, passFor(c.id));
    const info = await getData(s, INFO);
    const serial = String(info?.SerialNumber ?? info?.DeviceSerial ?? "").trim();
    if (serial !== String(c.device_serial).trim()) throw new Hold(`camera at ${a.host}:${a.port} reports serial ${serial || "(none)"}, COS has ${c.device_serial}; original not saved`);
    const plan = await getData(s, PLAN);
    const bad = validPlan(plan);
    if (bad) throw new Hold(`camera's current schedule is not a plan this writer understands (${bad}); original not saved`);
    const { data: prev } = await db.from("holiday_schedule_baselines").select("*").eq("holiday_label", label)
      .eq("rule_path", PLAN).eq("camera_device_id", c.id).limit(1);
    if (prev?.length) { out.capture = "already_saved"; return prev[0]; }
    const { data: row, error } = await db.from("holiday_schedule_baselines").insert({
      holiday_label: label, camera_device_id: c.id, unit_key: c.unit_key, channel: 0, rule_path: PLAN,
      host: a.host, port: a.port, baseline_payload: plan, baseline_captured_at: new Date().toISOString(), baseline_verified: true,
    }).select("*").single();
    if (error || !row) throw new Error(`original could not be saved: ${error?.message ?? "no row"}`);
    out.capture = "saved"; out.saved_original = byDay(plan); out.port_rule = a.rule;
    events.push({ run_id: runId, unit_key: c.unit_key, camera_device_id: c.id, action: `${phase.kind}_capture`, outcome: "saved",
      detail: `original saved from ${a.host}:${a.port} (${a.rule})`, http_status: null });
    return row;
  }

  async function doCamera(r: any): Promise<void> {
    const d: any = devById.get(r.camera_device_id);
    let out: any = results.find((x) => x.camera_device_id === r.camera_device_id && !x.result);
    if (!out) { out = { unit: r.unit_key, camera_device_id: r.camera_device_id }; results.push(out); }
    Object.assign(out, { unit: r.unit_key, camera: d?.device_name ?? `#${r.camera_device_id}`, address: `${r.host}:${r.port}` });
    if (Date.now() - started > RUN_BUDGET_MS) { out.result = "not_reached"; out.detail = "out of time; run again"; return; }
    const cosIp = String(d?.source_metadata?.publicIp ?? "").replace("/32", "");
    if (!d) throw new Hold("no COS record for this camera");
    if (cosIp !== r.host) throw new Hold(`COS address is now ${cosIp || "(none)"}, saved original was taken at ${r.host}`);
    const bad = validPlan(r.baseline_payload);
    if (bad) throw new Hold(`saved original is not a valid plan (${bad})`);
    const original = r.baseline_payload;
    const holiday = allDay(original);
    let target = holiday;
    if (phase.kind === "restore") { const w = watchfulTarget(r.unit_key, original); target = w.plan; out.restore_to = `Watchful schedule of ${w.site}`; out.restore_source = sourceOf(wfSched.get(w.site)); }
    const other = phase.kind === "apply" ? original : holiday;
    let wfNormal: any = null; // v9: the site's Watchful schedule also counts as normal before an apply
    if (phase.kind === "apply") { try { wfNormal = watchfulTarget(r.unit_key, original).plan; } catch { wfNormal = null; } }

    const s = await login(guarded(r.host), r.host, r.port, c0.username, passFor(r.camera_device_id));
    const info = await getData(s, INFO);
    const serial = String(info?.SerialNumber ?? info?.DeviceSerial ?? "").trim();
    if (serial !== String(d.device_serial ?? "").trim()) throw new Hold(`camera reports serial ${serial || "(none)"}, COS has ${d.device_serial}; not writing`);
    const current = await getData(s, PLAN);
    out.current = byDay(current);
    out.target = byDay(target);

    if (canon(current) === canon(target)) {
      out.result = "already_in_place";
      out.detail = phase.kind === "apply" ? "camera already covers 24 hours every day; nothing to write" : "camera already matches its site's Watchful schedule";
      ev(r, `${phase.kind}_check`, "already_in_place", out.detail);
      if (live) {
        const patch = phase.kind === "apply"
          ? { applied_payload: target, applied_at: new Date().toISOString(), applied_verified: true, last_error: null }
          : { restored_at: new Date().toISOString(), restored_verified: true, last_error: null };
        await db.from("holiday_schedule_baselines").update(patch).eq("id", r.id);
      }
      return;
    }
    if (canon(current) !== canon(other) && !(wfNormal && canon(current) === canon(wfNormal))) {
      throw new Hold(phase.kind === "apply"
        ? "camera's schedule changed since the original was saved; not overwriting (re-read needed)"
        : "camera no longer holds the holiday plan this writer applied; someone changed it, so not overwriting");
    }
    if (!live) { out.result = "would_write"; ev(r, `${phase.kind}_check`, "would_write", JSON.stringify(out.target)); return; }

    const w = await putPlan(s, target);
    const after = await getData(s, PLAN);
    const ok = canon(after) === canon(target);
    out.write = w; out.after = byDay(after);
    out.result = ok ? "written_verified" : "written_NOT_verified";
    ev(r, phase.kind, ok ? "verified" : "not_verified", `device said ${w?.StatusString ?? w?.StatusCode}; readback ${ok ? "matches" : "DOES NOT match"}`, w?.http ?? null);
    const patch = phase.kind === "apply"
      ? { applied_payload: target, applied_at: new Date().toISOString(), applied_verified: ok, last_error: ok ? null : "apply readback did not match" }
      : { restored_at: new Date().toISOString(), restored_verified: ok, last_error: ok ? null : "restore readback did not match" };
    await db.from("holiday_schedule_baselines").update(patch).eq("id", r.id);
  }

  /** One camera, or one camera that first needs its original saved (r._capture). */
  async function oneCamera(r: any): Promise<void> {
    if (!r._capture) return doCamera(r);
    const c = r._capture;
    const out: any = { unit: c.unit_key, camera: c.device_name, camera_device_id: c.id };
    results.push(out);
    if (Date.now() - started > RUN_BUDGET_MS) { out.result = "not_reached"; out.detail = "out of time; run again"; return; }
    const row = await capture(c, out);
    if (captureOnly) { out.result = out.capture === "saved" ? "original_saved" : "already_saved"; return; }
    devById.set(Number(c.id), c);
    await doCamera(row);
  }

  // Work list per unit: cameras with a saved original, then cameras whose original is saved first.
  const byUnit = new Map<string, any[]>();
  for (const r of targets) byUnit.set(r.unit_key, [...(byUnit.get(r.unit_key) ?? []), r]);
  if (captureFirst) {
    for (const c of missing) byUnit.set(c.unit_key, [...(byUnit.get(c.unit_key) ?? []), { unit_key: c.unit_key, camera_device_id: c.id, _capture: c }]);
  }
  const queue = [...byUnit.entries()];
  async function worker() {
    for (;;) {
      const next = queue.shift();
      if (!next) return;
      const [, cams] = next;
      const guard = await loginGuard(cams.map((r) => Number(r.camera_device_id)));
      if (guard) {
        for (const r of cams) {
          results.push({ unit: r.unit_key, camera_device_id: r.camera_device_id, result: guard.gaveUp ? "login_gave_up" : "login_wait", detail: guard.why });
          ev(r, `${phase.kind}_check`, "login_skipped", guard.why);
        }
        continue;
      }
      let stop: string | null = null;
      for (const r of cams) {
        if (stop) { results.push({ unit: r.unit_key, camera_device_id: r.camera_device_id, result: "not_attempted", detail: stop }); continue; }
        try { await oneCamera(r); }
        catch (e) {
          const msg = String((e as any)?.message || e).slice(0, 300);
          let last = [...results].reverse().find((x) => x.camera_device_id === r.camera_device_id);
          if (!last) { last = { unit: r.unit_key, camera_device_id: r.camera_device_id }; results.push(last); }
          last.result = e instanceof Hold ? "held" : e instanceof Unreachable ? "unreachable" : e instanceof LoginFail ? "login_failed" : "failed";
          last.detail = msg;
          ev(r, r._capture ? `${phase.kind}_capture` : phase.kind, last.result, msg);
          if (live && r.id && !(e instanceof Hold)) await db.from("holiday_schedule_baselines").update({ last_error: `${phaseName}: ${msg}` }).eq("id", r.id);
          if (e instanceof LoginFail) stop = `stopped after a login failure on this unit, so its shared account is not locked out`;
        }
      }
    }
  }
  await Promise.all(Array.from({ length: UNIT_CONCURRENCY }, worker));

  if (!captureFirst) {
    for (const c of missing) {
      const detail = "no saved original for this camera, so it is not written on a restore";
      results.push({ unit: c.unit_key, camera: c.device_name, camera_device_id: c.id, result: "held", detail });
      events.push({ run_id: runId, unit_key: c.unit_key, camera_device_id: c.id, action: `${phase.kind}_check`, outcome: "held", detail, http_status: null });
    }
  }

  const count = (k: string) => results.filter((x) => x.result === k).length;
  const failed = results.filter((x) => ["failed", "login_failed", "unreachable", "written_NOT_verified"].includes(x.result)).length;
  const loginSkipped = count("login_wait") + count("login_gave_up");
  const summary = {
    total: results.length, written_verified: count("written_verified"), would_write: count("would_write"),
    already_in_place: count("already_in_place"), held: count("held"), login_skipped: loginSkipped,
    not_reached: count("not_reached") + count("not_attempted"), failed,
    originals_saved: results.filter((x) => x.capture === "saved").length,
    extended_later: count("later"), not_yet: count("not_yet"),
  };
  if (events.length) await db.from("holiday_schedule_events").insert(events);
  if (runId) await db.from("holiday_schedule_runs").update({
    status: summary.not_reached ? "halted" : failed ? "failed" : "complete", finished_at: new Date().toISOString(),
    cameras_written: summary.written_verified + count("written_NOT_verified"), cameras_verified: summary.written_verified + summary.already_in_place,
    cameras_skipped: summary.held + summary.not_reached + loginSkipped, cameras_failed: failed,
    halt_reason: summary.not_reached ? "out of time; run again to finish (finished cameras are skipped as already in place)" : null,
  }).eq("id", runId);

  return reply(200, { ok: failed === 0, run_id: runId, phase: phaseName, live, units, summary, results, took_ms: Date.now() - started });
});
