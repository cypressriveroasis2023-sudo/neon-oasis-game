// holiday-nvr-window — holiday intrusion schedule for cameras behind NVR Spotters.
// James Martin, 2026-12-10: "start on step 2" — make the holiday schedule
// writer handle the NVR Spotters, save each one's current schedule as its
// original, and dry-run the Christmas apply and restore (nothing written).
// v2 (11:36): "do it, but revert as soon as you confirm it worked since this
// is live" — adds a locked single-camera test: body.test=true, exactly one
// nvr_id and one channel, confirm "NVR HOLIDAY TEST <PHASE> <nvr>/<ch>".
// v3 (14:00, James: "we need a fix that does not involve human intervention"):
// login lockout guard — a recorder that refused the sign-in is tried again at
// most once an hour and never more than 3 times in a phase.
// v4 (14:45, James: "save each original automatically just before the change
// ... or go grab them now"): before an APPLY (dry run or live), a recorder of a
// chosen unit with no saved originals has them saved first (read-only on the
// recorder), then carries on as usual. On a restore such a recorder is reported
// as held, never written. Capture mode now also uses the lockout guard and logs
// each sign-in refusal.
// v5 (15:20, James: "there should be other saved passwords that you can try"): a
// recorder listed in camera_login_hints uses the saved password it is known to accept
// (index only; passwords stay in the vault). Spotter 179 and 239 use saved alternate 1.
// v6 (16:25, James: "Don't revert back to the camera original, revert back to the original that was
// in watchful"): a RESTORE writes each channel the schedule of the recorder's site as saved from
// Watchful (holiday_watchful_schedules, frozen Dec 24 5 PM CT). Recorder days are 1=Mon..7=Sun;
// Watchful days are 0=Sun..6=Sat. Day 8 (the recorder's own holiday day) keeps its saved original.
// Held (left on the holiday plan) when the unit is on no site or on several, the site has no saved
// schedule, a day has no armed time, or a day has more than 4 armed periods.
// v7 (16:50): an APPLY also accepts a channel that already holds its site's Watchful schedule (not
// only its saved original) as its normal state.
// v8 (2026-12-11): per-site longer windows (holiday_site_windows): a normal restore skips those sites' units
// ("later"); {"extended":true} restores only them, and live only once their own end time is near.
// v9 (2026-12-18): custom START times too; extended apply/restore act only on units due now (others "not_yet").
// v10 (2026-12-20, James: a calendar "where we can set holidays through out the year"): {"label": "<COS holiday-calendar
// label>", "mode": "apply" | "restore"} for a calendar holiday: choice "closed", each site's own times or the holiday's
// window, only units due now (Central time with summer time); a restore also reaches recorders switched to 24/7 whose
// customer later chose No change. Live confirm "NVR HOLIDAY APPLY <label>" / "NVR HOLIDAY RESTORE <label>".
// Without a calendar label this is the Christmas / New Year 2026 recorder writer exactly as before.
// v11 (2026-12-21, James: "yes" to a per-site "Put back to normal now" button): {"mode":"putback","units":[...]} restores
// ONLY the given units' recorder channels that this writer switched to 24/7 this holiday, right away, whatever their
// window (COS sets the site's answer to No change first). Same restore rules: the site's saved Watchful schedule, only
// if the channel still holds the 24/7 plan. Live confirm "NVR HOLIDAY PUTBACK" or "NVR HOLIDAY PUTBACK <label>".
//
// Modes:
//   capture   READ ONLY. Saves each channel's current intrusion WeekPlan as its
//             original (never overwrites a saved original).
//   phase     apply_christmas | restore_christmas | apply_newyear | restore_newyear
//             Dry run by default. Live: {"live":true,"confirm":"NVR HOLIDAY <PHASE>"},
//             reaching only units whose customer chose a matching closed option.
// Per channel: recorder serial must match COS; channel must still report the
// camera serial saved with the original; apply only if the channel still holds
// its original (or is already 24/7); restore only if it still holds the 24/7
// plan (or already its original). Writes are read back.

// v12 (2026-12-29): the 24-hour switch stops 30 min before a window ends (due.ts), so it never overlaps the put-back.
// v13 (2026-12-29, James: "A"): once a site's holiday is over, a restore or put-back goes to the Watchful schedule COS
//   read this morning (wfsource.ts, public.holiday_watchful_now_v1); during the holiday the saved copy stays. Each result
//   carries restore_source "daily" or "saved".
import { crypto } from "jsr:@std/crypto@1";
import { createClient } from "npm:@supabase/supabase-js@2";
import { applyDue, restoreDue } from "./due.ts";
import { useDaily, sourceOf } from "./wfsource.ts";

const DEFAULT_LABEL = "christmas_newyear_2026";
const LOGIN = "/LAPI/V1.0/System/Security/Login";
const TIMEOUT = 12_000;
const RUN_BUDGET_MS = 130_000;
const CONCURRENCY = 6;
const MAX_LOGIN_FAILS = 3;
const LOGIN_GAP_MS = 55 * 60_000;
const wpPath = (n: number) => `/LAPI/V1.0/Channels/${n}/Smart/IntrusionDetection/WeekPlan`;
const PHASES: Record<string, { kind: "apply" | "restore"; choices: string[] }> = {
  apply_christmas: { kind: "apply", choices: ["closed_christmas", "closed_both_holidays", "closed_whole_break"] },
  restore_christmas: { kind: "restore", choices: ["closed_christmas", "closed_both_holidays"] },
  apply_newyear: { kind: "apply", choices: ["closed_both_holidays", "closed_whole_break"] },
  restore_newyear: { kind: "restore", choices: ["closed_both_holidays", "closed_whole_break"] },
};

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const md5 = async (s: string) => hex(await crypto.subtle.digest("MD5", new TextEncoder().encode(s)));
const env = (j: any) => (j && typeof j === "object" && j.Response) ? j.Response : j;
function prm(ch: string) { const g = (k: string) => (ch.match(new RegExp(`${k}="?([^\\",]+)"?`, "i")) || [])[1] || ""; return { realm: g("realm"), nonce: g("nonce"), qop: g("qop"), opaque: g("opaque") }; }
type S = { f: typeof fetch; base: string; ch: string; nc: number; u: string; p: string; key: string };
async function dig(s: S, method: string, uri: string) {
  s.nc++; const p = prm(s.ch); const nc = s.nc.toString(16).padStart(8, "0");
  const cn = hex(globalThis.crypto.getRandomValues(new Uint8Array(8)).buffer);
  const ha1 = await md5(`${s.u}:${p.realm}:${s.p}`), ha2 = await md5(`${method}:${uri}`);
  const r = p.qop ? await md5(`${ha1}:${p.nonce}:${nc}:${cn}:${p.qop}:${ha2}`) : await md5(`${ha1}:${p.nonce}:${ha2}`);
  let h = `Digest username="${s.u}", realm="${p.realm}", nonce="${p.nonce}", uri="${uri}", response="${r}"`;
  if (p.qop) h += `, qop=${p.qop}, nc=${nc}, cnonce="${cn}"`; if (p.opaque) h += `, opaque="${p.opaque}"`; return h;
}
function guarded(host: string, port: number): typeof fetch {
  const real = globalThis.fetch;
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === "string" ? input : input.url);
    const m = String(init?.method ?? "GET").toUpperCase();
    const okTarget = u.protocol === "http:" && u.hostname === host && Number(u.port || 80) === port;
    const okPut = m === "PUT" && (u.pathname === LOGIN || /^\/LAPI\/V1\.0\/Channels\/\d{1,2}\/Smart\/IntrusionDetection\/WeekPlan$/.test(u.pathname));
    const okGet = m === "GET" && u.pathname.startsWith("/LAPI/V1.0/");
    if (!okTarget || !(okPut || okGet)) return Promise.reject(new Error(`blocked: ${m} ${u.host}${u.pathname}`));
    return real(input, init);
  }) as typeof fetch;
}
class Hold extends Error {}
class Unreachable extends Error {}
class LoginFail extends Error {}
async function login(host: string, port: number, user: string, pass: string): Promise<S> {
  const f = guarded(host, port); const base = `http://${host}:${port}`;
  const lb = JSON.stringify({ UserName: user, Password: "" });
  let a: Response;
  try { a = await f(base + LOGIN, { method: "PUT", headers: { "content-type": "application/json" }, body: lb, signal: AbortSignal.timeout(TIMEOUT) }); }
  catch (e) { throw new Unreachable(`could not connect (no password sent): ${String((e as any)?.message || e).slice(0, 80)}`); }
  const ch = a.headers.get("www-authenticate") || ""; await a.text().catch(() => "");
  if (a.status !== 401 || !ch) throw new Unreachable(`no digest challenge (HTTP ${a.status}); no password sent`);
  const s: S = { f, base, ch, nc: 0, u: user, p: pass, key: "" };
  const b = await f(base + LOGIN, { method: "PUT", headers: { "content-type": "application/json", authorization: await dig(s, "PUT", LOGIN) }, body: lb, signal: AbortSignal.timeout(TIMEOUT) });
  const j = env(await b.json().catch(() => ({})));
  s.key = [j?.Data?.ServerString, j?.ServerString].find((v: any) => typeof v === "string" && v.length >= 8) ?? "";
  if (!b.ok || j?.ResponseCode !== 0) throw new LoginFail("login refused; not retried");
  return s;
}
async function get(s: S, p: string) {
  const uri = s.key ? `${p}?randomKey=${encodeURIComponent(s.key)}` : p;
  const r = await s.f(s.base + uri, { headers: { accept: "application/json", authorization: await dig(s, "GET", uri) }, signal: AbortSignal.timeout(TIMEOUT) });
  const j = env(await r.json().catch(() => null));
  if (!r.ok || j?.ResponseCode !== 0 || !j?.Data) throw new Error(`read ${p} not accepted (HTTP ${r.status}, ${j?.ResponseCode})`);
  return j.Data;
}
async function put(s: S, path: string, data: any) {
  const body = JSON.stringify(data) + "\r\n"; let last: any = null;
  for (let i = 1; i <= 2; i++) {
    const r = await s.f(s.base + path, { method: "PUT", headers: { "content-type": "application/json; charset=UTF-8", accept: "application/json", authorization: await dig(s, "PUT", path) }, body, signal: AbortSignal.timeout(TIMEOUT) });
    const t = await r.text().catch(() => ""); let j: any = null; try { j = env(JSON.parse(t)); } catch { /* */ }
    const www = r.headers.get("www-authenticate");
    last = { http: r.status, ResponseCode: j?.ResponseCode, StatusCode: j?.StatusCode, StatusString: j?.StatusString };
    if (i === 1 && (j?.ResponseCode === 3 || r.status === 401) && www) { s.ch = www; s.nc = 0; continue; }
    break;
  }
  return last;
}
function validWp(p: any): string | null {
  if (!p || !Array.isArray(p.Days) || !p.Days.length) return "no days";
  const t = /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$|^24:00:00$/;
  for (const d of p.Days) {
    if (!(Number(d?.ID) >= 1 && Number(d?.ID) <= 8)) return "bad day ID";
    if (!Array.isArray(d.TimeSectionInfos)) return "bad sections";
    for (const s of d.TimeSectionInfos) if (!t.test(String(s?.Begin)) || !t.test(String(s?.End))) return "bad time";
  }
  return null;
}
const canon = (p: any) => JSON.stringify((p?.Days ?? []).map((d: any) => ({ id: Number(d.ID),
  s: (d.TimeSectionInfos ?? []).filter((t: any) => t.Begin !== t.End).map((t: any) => `${t.Begin}-${t.End}/${t.ArmingType ?? 0}`).sort() })).sort((a: any, b: any) => a.id - b.id));
function text(p: any) {
  const names = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Hol"];
  const days = JSON.parse(canon(p)) as any[];
  if (days.filter((d) => d.id <= 7).every((d) => d.s.length === 1 && d.s[0].startsWith("00:00:00-24:00:00"))) return "24/7 every day";
  return days.filter((d) => d.id <= 7).map((d) => `${names[d.id]} ${d.s.map((x: string) => x.split("/")[0]).join(",") || "off"}`).join("; ");
}
function allDay(p: any) {
  const t = JSON.parse(JSON.stringify(p));
  for (const d of t.Days) {
    const at = Number(d.TimeSectionInfos?.[0]?.ArmingType ?? 0);
    d.TimeSectionInfos = [{ Begin: "00:00:00", End: "24:00:00", ArmingType: at }];
    d.Num = 1;
  }
  return t;
}

Deno.serve(async (req: Request) => {
  const started = Date.now();
  const reply = (st: number, b: unknown) => new Response(JSON.stringify(b, null, 2), { status: st, headers: { "content-type": "application/json" } });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: ok } = await db.rpc("verify_camera_health_cron_secret", { candidate: req.headers.get("x-camera-cron-secret") ?? "" });
  if (ok !== true) return reply(403, { ok: false, error: "caller not recognised" });
  const body = await req.json().catch(() => ({})) as any;
  const mode = String(body?.mode ?? "");
  const putback = mode === "putback"; // v11
  // v10: a COS holiday-calendar holiday, or the Christmas / New Year 2026 job.
  const LABEL = typeof body?.label === "string" && /^[a-z0-9_]{3,60}$/.test(body.label) ? body.label : DEFAULT_LABEL;
  let cal: any = null;
  if (LABEL !== DEFAULT_LABEL) {
    const { data: c } = await db.from("holiday_calendar").select("label, name, start_local, end_local, status, legacy, cameras_on").eq("label", LABEL).maybeSingle();
    if (!c || c.legacy) return reply(400, { ok: false, error: `no calendar holiday "${LABEL}"` });
    if (body?.live === true && !putback && (c.status !== "approved" || c.cameras_on === false)) return reply(409, { ok: false, error: `${LABEL} is not approved for camera changes` });
    if (mode !== "apply" && mode !== "restore" && !putback) return reply(400, { ok: false, error: 'a calendar holiday mode is "apply", "restore" or "putback"' });
    cal = c;
  }
  const live = body?.live === true;
  const { data: cred } = await db.rpc("get_camera_playback_secrets");
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  const { data: hintRows } = await db.from("camera_login_hints").select("camera_device_id, password_index");
  const hints = new Map(((hintRows ?? []) as any[]).map((h) => [Number(h.camera_device_id), Number(h.password_index)]));
  const passFor = (id: number) => { const i = hints.get(Number(id)) ?? 0; return i === 0 ? c0.password : ((c0.alt_passwords ?? [])[i - 1] ?? c0.password); };
  const onlyIds: number[] | null = Array.isArray(body?.nvr_ids) ? body.nvr_ids.map(Number) : null;
  const onlyUnits: string[] | null = Array.isArray(body?.units) ? body.units.map((u: any) => String(u).toUpperCase()) : null;
  const onlyChannels: number[] | null = Array.isArray(body?.channels) ? body.channels.map(Number) : null;
  const events: any[] = [];

  /** Lockout guard (v3): null = OK to sign in to this recorder; otherwise why it is skipped this time. */
  async function loginGuard(nvrId: number, prefix: string): Promise<{ gaveUp: boolean; why: string } | null> {
    const since = new Date(Date.now() - 20 * 3600_000).toISOString();
    const { data, error } = await db.from("holiday_schedule_events").select("run_id, observed_at")
      .eq("camera_device_id", nvrId).eq("outcome", "login_failed").like("action", `${prefix}%`).gte("observed_at", since);
    if (error) return null;
    const tries = new Map<number, number>();
    for (const e of (data ?? []) as any[]) {
      const t = Date.parse(e.observed_at); const k = Number(e.run_id ?? t);
      tries.set(k, Math.max(tries.get(k) ?? 0, t));
    }
    if (tries.size >= MAX_LOGIN_FAILS) return { gaveUp: true, why: `the recorder refused the sign-in ${tries.size} times; not trying again so its account is never locked out` };
    const last = Math.max(0, ...tries.values());
    if (last && Date.now() - last < LOGIN_GAP_MS) {
      return { gaveUp: false, why: `the recorder refused the sign-in ${Math.round((Date.now() - last) / 60000)} min ago; next try waits until an hour has passed so its account is never locked out` };
    }
    return null;
  }

  /** Read-only: save each channel's current WeekPlan as its original (never replaces one). */
  async function captureNvr(n: any, action: string, guardPrefix: string, runId: number | null): Promise<any> {
    const host = String(n.public_ip ?? n.source_metadata?.publicIp ?? "").replace("/32", "");
    const r: any = { nvr_id: n.id, unit: n.unit_key, address: host ? `${host}:81` : null, channels: [] };
    if (Date.now() - started > RUN_BUDGET_MS) { r.result = "not_reached"; return r; }
    if (!host) { r.result = "no_address"; return r; }
    const guard = await loginGuard(n.id, guardPrefix);
    if (guard) {
      r.result = guard.gaveUp ? "login_gave_up" : "login_wait"; r.detail = guard.why;
      events.push({ run_id: runId, unit_key: n.unit_key, camera_device_id: n.id, action, outcome: "login_skipped", detail: guard.why });
      return r;
    }
    try {
      const s = await login(host, 81, c0.username, passFor(n.id));
      const info = await get(s, "/LAPI/V1.0/System/DeviceInfo");
      if (String(info?.SerialNumber ?? "").trim() !== String(n.device_serial ?? "").trim()) throw new Hold(`recorder serial ${info?.SerialNumber} does not match COS ${n.device_serial}`);
      const chs = ((await get(s, "/LAPI/V1.0/Channels/System/DeviceInfos"))?.DeviceInfos ?? []) as any[];
      for (const c of chs) {
        const ch = Number(c.ID); const serial = String(c.SerialNumber ?? "").trim();
        const cr: any = { channel: ch, camera_serial: serial };
        r.channels.push(cr);
        if (!serial) { cr.result = "no_camera"; continue; }
        try {
          const wp = await get(s, wpPath(ch));
          const bad = validWp(wp); if (bad) { cr.result = "held"; cr.detail = `schedule shape not recognised (${bad})`; continue; }
          cr.schedule = text(wp);
          const { data: prev } = await db.from("holiday_schedule_baselines").select("id").eq("holiday_label", LABEL).eq("camera_device_id", n.id).eq("rule_path", wpPath(ch)).limit(1);
          if (prev?.length) { cr.result = "already_saved"; continue; }
          const { error } = await db.from("holiday_schedule_baselines").insert({ holiday_label: LABEL, camera_device_id: n.id, unit_key: n.unit_key, channel: ch, rule_path: wpPath(ch), host, port: 81,
            baseline_payload: { camera_serial: serial, WeekPlan: wp }, baseline_verified: true });
          cr.result = error ? "failed" : "saved"; if (error) cr.detail = error.message;
        } catch (e) { cr.result = "failed"; cr.detail = String((e as any)?.message || e).slice(0, 120); }
      }
      r.result = "read";
      const saved = r.channels.filter((c: any) => c.result === "saved").length;
      if (saved) events.push({ run_id: runId, unit_key: n.unit_key, camera_device_id: n.id, action, outcome: "saved", detail: `${saved} channel original(s) saved from ${host}:81` });
    } catch (e) {
      r.result = e instanceof Hold ? "held" : e instanceof Unreachable ? "unreachable" : e instanceof LoginFail ? "login_failed" : "failed";
      r.detail = String((e as any)?.message || e).slice(0, 160);
      events.push({ run_id: runId, unit_key: n.unit_key, camera_device_id: n.id, action, outcome: r.result, detail: r.detail });
    }
    return r;
  }

  if (mode === "capture") {
    const { data: nvrs } = await db.from("camera_devices").select("id, unit_key, device_name, device_serial, device_model, public_ip, source_metadata")
      .ilike("device_model", "ALI-NR%").eq("activation_state", "active").eq("monitoring_enabled", true);
    let list = (nvrs ?? []) as any[];
    if (onlyIds) list = list.filter((n) => onlyIds.includes(n.id));
    if (onlyUnits) list = list.filter((n) => onlyUnits.includes(String(n.unit_key).toUpperCase()));
    const results: any[] = [];
    const queue = [...list];
    async function worker() {
      for (;;) {
        const n = queue.shift(); if (!n) return;
        results.push(await captureNvr(n, "nvr_capture", "nvr_capture", null));
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (events.length) await db.from("holiday_schedule_events").insert(events);
    const chans = results.flatMap((r) => r.channels);
    return reply(200, { ok: true, mode, recorders: results.length,
      summary: { read: results.filter((r) => r.result === "read").length, unreachable: results.filter((r) => r.result === "unreachable").length,
        login_failed: results.filter((r) => r.result === "login_failed").length, held: results.filter((r) => r.result === "held").length,
        login_skipped: results.filter((r) => ["login_wait", "login_gave_up"].includes(r.result)).length,
        not_reached: results.filter((r) => r.result === "not_reached").length, no_address: results.filter((r) => r.result === "no_address").length,
        channels_saved: chans.filter((c) => c.result === "saved").length, channels_already_saved: chans.filter((c) => c.result === "already_saved").length,
        channels_failed: chans.filter((c) => ["failed", "held"].includes(c.result)).length },
      results, took_ms: Date.now() - started });
  }

  const phase = putback ? { kind: "restore" as const, choices: [] as string[] } : cal ? { apply: { kind: "apply" as const, choices: ["closed"] }, restore: { kind: "restore" as const, choices: ["closed"] } }[mode as "apply" | "restore"] : PHASES[mode];
  if (putback && !onlyUnits?.length) return reply(400, { ok: false, error: "putback needs the units to put back" });
  if (putback && (body?.extended === true || body?.test === true)) return reply(400, { ok: false, error: "putback is never extended or a test" });
  if (!phase) return reply(400, { ok: false, error: `mode must be capture or one of ${Object.keys(PHASES).join(", ")}` });
  const isTest = body?.test === true;
  if (isTest && !(onlyIds?.length === 1 && onlyChannels?.length === 1)) return reply(400, { ok: false, error: "a test needs exactly one nvr_id and one channel" });
  const confirm = isTest ? `NVR HOLIDAY TEST ${mode.toUpperCase()} ${onlyIds![0]}/${onlyChannels![0]}` : cal ? `NVR HOLIDAY ${mode.toUpperCase()} ${LABEL}` : `NVR HOLIDAY ${mode.toUpperCase()}`;
  if (live && body?.confirm !== confirm) return reply(400, { ok: false, error: `a live run needs confirm "${confirm}"` });

  // v6: restore target = the site's saved Watchful schedule.
  const unitSites = new Map<string, string[]>();
  const wfSched = new Map<string, any>();
  if (phase.kind === "restore" || phase.kind === "apply") {
    const { data: su } = await db.from("holiday_site_units").select("site_label, unit_key, send_status").eq("holiday_label", LABEL);
    for (const x of (su ?? []) as any[]) {
      if (!x.unit_key || /^removed$/i.test(String(x.send_status))) continue;
      const k = String(x.unit_key).toUpperCase();
      unitSites.set(k, [...new Set([...(unitSites.get(k) ?? []), String(x.site_label)])]);
    }
    const { data: ss } = await db.from("holiday_watchful_schedules").select("site_label, armed_by_day").eq("holiday_label", LABEL);
    for (const x of (ss ?? []) as any[]) wfSched.set(String(x.site_label), x);
    // 2026-12-29 (James: "A"): a site whose holiday is over goes back to the Watchful schedule COS read this morning.
    // No answer (the database piece not there yet, or an error) keeps the saved copy for every site.
    const { data: daily } = await db.rpc("holiday_watchful_now_v1", { p_label: LABEL });
    useDaily(wfSched, daily as any, Date.now());
  }
  function watchfulTarget(unitKey: string, original: any): { plan: any; site: string } {
    const sites = unitSites.get(String(unitKey).toUpperCase()) ?? [];
    if (sites.length !== 1) throw new Hold(sites.length ? `unit is on ${sites.length} holiday sites (${sites.join("; ")}); not guessing which Watchful schedule applies, left on the holiday plan` : "unit is on no holiday site, so there is no Watchful schedule to restore to; left on the holiday plan");
    const sc = wfSched.get(sites[0]);
    if (!sc?.armed_by_day) throw new Hold(`no saved Watchful schedule for ${sites[0]}; left on the holiday plan`);
    const t = JSON.parse(JSON.stringify(original));
    for (const d of t.Days) {
      const id = Number(d.ID);
      if (id < 1 || id > 7) continue; // day 8 = recorder holiday day: keep the saved original
      const segs = (sc.armed_by_day[String(id % 7)] ?? []) as string[];
      if (!segs.length) throw new Hold(`Watchful has no armed time on day ${id}; an empty recorder day is not proven, left on the holiday plan`);
      if (segs.length > 4) throw new Hold(`Watchful has ${segs.length} armed periods on day ${id}, more than the 4 a recorder day holds; left on the holiday plan`);
      const at = Number(d.TimeSectionInfos?.[0]?.ArmingType ?? 0);
      d.TimeSectionInfos = segs.map((x) => { const [b, e] = x.split("-"); return { Begin: b, End: e === "23:59:59" ? "24:00:00" : e, ArmingType: at }; });
      d.Num = d.TimeSectionInfos.length;
    }
    if (validWp(t)) throw new Hold("Watchful schedule does not fit the recorder plan; left on the holiday plan");
    return { plan: t, site: sites[0] };
  }

  let units: string[] = [];
  const extended = body?.extended === true;
  const laterUnits: { unit: string; site: string; until: string; kind: string }[] = [];
  const notYet: { unit: string; site: string; at: string; kind: string }[] = [];
  if (isTest && extended) return reply(400, { ok: false, error: "extended is not for a test" });
  if (!isTest && putback) {
    // v11: only the given units with a channel this writer switched to 24/7 this holiday. Each channel is then restored
    // only if it still holds the 24/7 plan (one already on its normal plan reads "already in place").
    const { data: on, error: onErr } = await db.from("holiday_schedule_baselines").select("unit_key").eq("holiday_label", LABEL).not("applied_at", "is", null)
      .like("rule_path", "/LAPI/V1.0/Channels/%/Smart/IntrusionDetection/WeekPlan");
    if (onErr) return reply(500, { ok: false, error: `baselines read failed: ${onErr.message}` });
    units = [...new Set<string>(((on ?? []) as any[]).map((x) => String(x.unit_key).toUpperCase()))].filter((u) => onlyUnits!.includes(u));
    if (!units.length) units = ["__none__"];
  } else if (!isTest) {
    const { data: choices } = await db.from("holiday_schedule_choices").select("unit_key, choice").eq("holiday_label", LABEL).in("choice", phase.choices);
    const chosen = [...new Set<string>((choices ?? []).map((c: any) => String(c.unit_key).toUpperCase()))];
    units = live ? (onlyUnits ? chosen.filter((u) => onlyUnits.includes(u)) : chosen) : (onlyUnits ?? chosen);

    // v11 window / v9 NVR (2026-12-18, James: "if there's extra programming or different programming from a customer
    // that says they have different programming scheduled than what we offer them then you do it how they say it"):
    // per-site custom windows (holiday_site_windows) can move the START as well as the END of a holiday.
    // A normal run leaves those sites' units alone ("later"); {"extended":true} handles ONLY them, and a live
    // extended run acts only on units that are due now (apply: from 30 min before their start until their end;
    // restore: from 30 min before their end). Units not due yet are reported "not_yet" - nothing is written.
    if (cal) {
      // v10: every site has a window (its own times or the holiday's); act on units due now.
      const centralMs = (v: string) => {
        const base = Date.parse(v.slice(0, 19) + "Z");
        const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
        const wall = (ms: number) => { const q = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return Date.UTC(+q.year, +q.month - 1, +q.day, +q.hour % 24, +q.minute, +q.second); };
        let g = base + 6 * 3600_000; for (let i = 0; i < 3; i++) g += base - wall(g); return g;
      };
      const changedMind = new Set<string>();
      if (phase.kind === "restore") {
        const { data: on } = await db.from("holiday_schedule_baselines").select("unit_key").eq("holiday_label", LABEL).not("applied_at", "is", null)
          .like("rule_path", "/LAPI/V1.0/Channels/%/Smart/IntrusionDetection/WeekPlan").or("restored_verified.is.null,restored_verified.eq.false");
        for (const x of (on ?? []) as any[]) { const k = String(x.unit_key).toUpperCase(); if (!units.includes(k)) { changedMind.add(k); units.push(k); } }
      }
      const { data: wr } = await db.from("holiday_site_windows").select("site_label, christmas_start_local, christmas_end_local").eq("holiday_label", LABEL);
      const own = new Map(((wr ?? []) as any[]).map((w) => [String(w.site_label), w]));
      const { data: su3 } = await db.from("holiday_site_units").select("site_label, unit_key, send_status").eq("holiday_label", LABEL);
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
    } else if ((phase.kind === "restore" || phase.kind === "apply")) {
      const isXmas = mode.endsWith("christmas");
      const startCol = isXmas ? "christmas_start_local" : "newyear_start_local";
      const endCol = isXmas ? "christmas_end_local" : "newyear_end_local";
      const stdEnd = isXmas ? "2026-12-26T07:00:00" : "2027-01-02T07:00:00";
      const keyCol = phase.kind === "apply" ? startCol : endCol;
      const { data: wr } = await db.from("holiday_site_windows").select("site_label, christmas_start_local, christmas_end_local, newyear_start_local, newyear_end_local").eq("holiday_label", LABEL);
      const custom = new Map(((wr ?? []) as any[]).filter((w) => w[keyCol]).map((w) => [String(w.site_label), { start: w[startCol] ? String(w[startCol]) : null, end: String(w[endCol] ?? stdEnd) }]));
      const { data: su3 } = await db.from("holiday_site_units").select("site_label, unit_key, send_status").eq("holiday_label", LABEL);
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
    if (!units.length) units = ["__none__"];
  }

  const { data: run } = await db.from("holiday_schedule_runs").insert({ holiday_label: LABEL, phase: phase.kind, mode: live ? "live" : "dry_run", status: "running",
    started_at: new Date(started).toISOString(), requested_by: `NVR ${isTest ? "TEST " : ""}${mode}; ${String(body?.requested_by ?? "unspecified").slice(0, 100)}`, cameras_total: 0 }).select("id").single();
  const runId = run?.id ?? null;
  const results: any[] = [];
  for (const x of laterUnits) results.push({ unit: x.unit, result: "later", detail: x.kind === "apply" ? `${x.site} has its own start time (${x.until.replace("T", " ").slice(0, 16)} site time); its cameras are set by the custom-window job` : `${x.site} asked to stay closed until ${x.until.replace("T", " ").slice(0, 16)} site time; its cameras are restored by the custom-window job` });
  for (const x of notYet) results.push({ unit: x.unit, result: "not_yet", detail: `${x.site}: its own ${x.kind === "apply" ? "start" : "end"} time is ${x.at.replace("T", " ").slice(0, 16)} site time; nothing written yet` });

  // v4: recorders of the chosen units that have no saved originals yet.
  if (!isTest) {
    const { data: unitNvrs } = await db.from("camera_devices").select("id, unit_key, device_name, device_serial, device_model, public_ip, source_metadata")
      .ilike("device_model", "ALI-NR%").eq("activation_state", "active").eq("monitoring_enabled", true).in("unit_key", units);
    const { data: have } = await db.from("holiday_schedule_baselines").select("camera_device_id").eq("holiday_label", LABEL)
      .like("rule_path", "/LAPI/V1.0/Channels/%/Smart/IntrusionDetection/WeekPlan");
    const haveIds = new Set(((have ?? []) as any[]).map((h) => Number(h.camera_device_id)));
    let bare = ((unitNvrs ?? []) as any[]).filter((n) => !haveIds.has(Number(n.id)));
    if (onlyIds) bare = bare.filter((n) => onlyIds.includes(n.id));
    for (const n of bare) {
      if (phase.kind === "restore") {
        const detail = "no saved originals for this recorder, so it is not written on a restore";
        results.push({ unit: n.unit_key, nvr_id: n.id, channel: null, result: "held", detail });
        events.push({ run_id: runId, unit_key: n.unit_key, camera_device_id: n.id, action: `nvr_${phase.kind}_check`, outcome: "held", detail });
        continue;
      }
      const c = await captureNvr(n, `nvr_${phase.kind}_capture`, `nvr_${phase.kind}`, runId);
      const saved = (c.channels ?? []).filter((x: any) => x.result === "saved").length;
      if (c.result !== "read" || !saved) {
        const why = c.result === "read" ? "no channel schedule could be saved" : `${c.result}${c.detail ? ": " + c.detail : ""}`;
        results.push({ unit: n.unit_key, nvr_id: n.id, channel: null, result: ["login_wait", "login_gave_up"].includes(c.result) ? c.result : (c.result === "unreachable" || c.result === "login_failed" ? c.result : "held"),
          detail: `no saved originals, and they could not be saved now (${why})` });
      }
    }
  }

  let rowsQ = db.from("holiday_schedule_baselines").select("*").eq("holiday_label", LABEL).like("rule_path", "/LAPI/V1.0/Channels/%/Smart/IntrusionDetection/WeekPlan");
  if (isTest) rowsQ = rowsQ.eq("camera_device_id", onlyIds![0]).eq("channel", onlyChannels![0]);
  else rowsQ = rowsQ.in("unit_key", units);
  const { data: rows0 } = await rowsQ;
  let rows = (rows0 ?? []) as any[];
  if (onlyIds) rows = rows.filter((r) => onlyIds.includes(r.camera_device_id));
  if (onlyChannels) rows = rows.filter((r) => onlyChannels.includes(r.channel));
  const byNvr = new Map<number, any[]>();
  for (const r of rows) byNvr.set(r.camera_device_id, [...(byNvr.get(r.camera_device_id) ?? []), r]);
  const { data: devs } = byNvr.size ? await db.from("camera_devices").select("id, unit_key, device_serial, public_ip, source_metadata").in("id", [...byNvr.keys()]) : { data: [] } as any;
  const devById = new Map((devs ?? []).map((d: any) => [d.id, d]));

  const queue = [...byNvr.entries()];
  async function worker() {
    for (;;) {
      const next = queue.shift(); if (!next) return;
      const [nvrId, chRows] = next;
      const d: any = devById.get(nvrId);
      const host = String(d?.public_ip ?? d?.source_metadata?.publicIp ?? "").replace("/32", "");
      const push = (r: any, o: any) => { const x = { unit: r.unit_key, nvr_id: nvrId, channel: r.channel, ...o }; results.push(x); return x; };
      if (Date.now() - started > RUN_BUDGET_MS) { chRows.forEach((r) => push(r, { result: "not_reached", detail: "out of time; run again" })); continue; }
      if (!d || host !== chRows[0].host) { chRows.forEach((r) => push(r, { result: "held", detail: `COS address is now ${host || "(none)"}, original saved at ${chRows[0].host}` })); continue; }
      const guard = await loginGuard(nvrId, `nvr_${phase.kind}`);
      if (guard) {
        chRows.forEach((r) => {
          push(r, { result: guard.gaveUp ? "login_gave_up" : "login_wait", detail: guard.why });
          events.push({ run_id: runId, unit_key: r.unit_key, camera_device_id: nvrId, action: `nvr_${phase.kind}_check`, outcome: "login_skipped", detail: `channel ${r.channel}: ${guard.why}` });
        });
        continue;
      }
      let s: S;
      try {
        s = await login(host, chRows[0].port, c0.username, passFor(nvrId));
        const info = await get(s, "/LAPI/V1.0/System/DeviceInfo");
        if (String(info?.SerialNumber ?? "").trim() !== String(d.device_serial ?? "").trim()) throw new Hold(`recorder serial ${info?.SerialNumber} does not match COS ${d.device_serial}`);
      } catch (e) {
        const kind = e instanceof Hold ? "held" : e instanceof Unreachable ? "unreachable" : e instanceof LoginFail ? "login_failed" : "failed";
        chRows.forEach((r) => { push(r, { result: kind, detail: String((e as any)?.message || e).slice(0, 160) }); events.push({ run_id: runId, unit_key: r.unit_key, camera_device_id: nvrId, action: `nvr_${phase.kind}`, outcome: kind, detail: `channel ${r.channel}: ${String((e as any)?.message || e).slice(0, 200)}` }); });
        continue;
      }
      for (const r of chRows.sort((a, b) => a.channel - b.channel)) {
        const out = push(r, {});
        try {
          const original = r.baseline_payload?.WeekPlan;
          if (validWp(original)) throw new Hold("saved original is not a valid schedule");
          const ci = await get(s, `/LAPI/V1.0/Channels/${r.channel}/System/DeviceInfo`);
          if (String(ci?.SerialNumber ?? "").trim() !== String(r.baseline_payload?.camera_serial ?? "").trim()) throw new Hold(`channel ${r.channel} now has camera ${ci?.SerialNumber}, original was saved for ${r.baseline_payload?.camera_serial}`);
          const holiday = allDay(original);
          let target = holiday;
          if (phase.kind === "restore") { const w = watchfulTarget(r.unit_key, original); target = w.plan; out.restore_to = `Watchful schedule of ${w.site}`; out.restore_source = sourceOf(wfSched.get(w.site)); }
          const other = phase.kind === "apply" ? original : holiday;
          let wfNormal: any = null; // v7: the site's Watchful schedule also counts as normal before an apply
          if (phase.kind === "apply") { try { wfNormal = watchfulTarget(r.unit_key, original).plan; } catch { wfNormal = null; } }
          const cur = await get(s, wpPath(r.channel));
          out.current = text(cur); out.target = text(target);
          if (canon(cur) === canon(target)) {
            out.result = "already_in_place";
            if (live) await db.from("holiday_schedule_baselines").update(phase.kind === "apply" ? { applied_payload: target, applied_at: new Date().toISOString(), applied_verified: true, last_error: null } : { restored_at: new Date().toISOString(), restored_verified: true, last_error: null }).eq("id", r.id);
            continue;
          }
          if (canon(cur) !== canon(other) && !(wfNormal && canon(cur) === canon(wfNormal))) throw new Hold(phase.kind === "apply" ? "schedule changed since the original was saved; not overwriting" : "schedule is no longer the holiday plan this writer applied; someone changed it, so not overwriting");
          if (!live) { out.result = "would_write"; continue; }
          const w = await put(s, wpPath(r.channel), target);
          const after = await get(s, wpPath(r.channel));
          const okw = canon(after) === canon(target);
          out.write = w; out.after = text(after); out.result = okw ? "written_verified" : "written_NOT_verified";
          events.push({ run_id: runId, unit_key: r.unit_key, camera_device_id: nvrId, action: `nvr_${phase.kind}${isTest ? "_test" : ""}`, outcome: okw ? "verified" : "not_verified", detail: `channel ${r.channel}; device said ${w?.StatusString ?? w?.StatusCode}`, http_status: w?.http ?? null });
          await db.from("holiday_schedule_baselines").update(phase.kind === "apply"
            ? { applied_payload: target, applied_at: new Date().toISOString(), applied_verified: okw, last_error: okw ? null : "apply readback did not match" }
            : { restored_at: new Date().toISOString(), restored_verified: okw, last_error: okw ? null : "restore readback did not match" }).eq("id", r.id);
        } catch (e) {
          out.result = e instanceof Hold ? "held" : "failed";
          out.detail = String((e as any)?.message || e).slice(0, 200);
          events.push({ run_id: runId, unit_key: r.unit_key, camera_device_id: nvrId, action: `nvr_${phase.kind}`, outcome: out.result, detail: `channel ${r.channel}: ${out.detail}` });
        }
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const count = (k: string) => results.filter((x) => x.result === k).length;
  const failed = results.filter((x) => ["failed", "login_failed", "unreachable", "written_NOT_verified"].includes(x.result)).length;
  const loginSkipped = count("login_wait") + count("login_gave_up");
  const summary = { total: results.length, written_verified: count("written_verified"), would_write: count("would_write"), already_in_place: count("already_in_place"),
    held: count("held"), login_skipped: loginSkipped, not_reached: count("not_reached"), failed,
    originals_saved: events.filter((e) => e.outcome === "saved").length, extended_later: count("later"), not_yet: count("not_yet") };
  if (events.length) await db.from("holiday_schedule_events").insert(events);
  if (runId) await db.from("holiday_schedule_runs").update({ status: summary.not_reached ? "halted" : failed ? "failed" : "complete", finished_at: new Date().toISOString(),
    cameras_total: results.length,
    cameras_written: summary.written_verified + count("written_NOT_verified"), cameras_verified: summary.written_verified + summary.already_in_place,
    cameras_skipped: summary.held + summary.not_reached + loginSkipped, cameras_failed: failed }).eq("id", runId);
  return reply(200, { ok: failed === 0, run_id: runId, mode, live, test: isTest, units, summary, results, took_ms: Date.now() - started });
});
