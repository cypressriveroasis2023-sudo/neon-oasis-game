// holiday-schedule-window — applies and restores the holiday window on the
// cameras of sites whose customer chose a closed option on the holiday form.
//
// Built 2026-12-10 for James Martin (Operations Manager), who chose automatic
// apply after the Watchful step, and said "yes, continue" to building this
// writer and dry-running it on his own test answer first.
// v2 (2026-12-10): reads ONLY the schedule-plan records (rule_path = PLAN);
// the intrusion-rule records saved by holiday-intrusion are left alone.
// v3 (2026-12-10, James: "okay" to the fixes from his review with GPT):
//   - restore acts on every camera this writer applied (or started to apply)
//     and has not put back, by the restore date saved at apply time
//     (holiday-shared phaseRows, restore_due); the answer at restore time is not read;
//   - the restore obligation is saved BEFORE the write (runStep), so a camera
//     that takes the write but whose reply is lost is still restored;
//   - a failed restore is not stamped done; it stays owed until a fresh read
//     shows the original, and a retried apply keeps its first restore date;
//   - apply uses approved answers only, and an approved camera with no saved
//     original is reported held (missingOriginals), never dropped;
//   - a write counts only when the camera's own answer is a success AND the
//     read-back matches (writeAccepted);
//   - on a live run, every camera left held, failed or not confirmed is emailed
//     to IT with James on Bcc, once per phase; unreachable and out-of-time ones
//     only on the window's last call ({"final":true}).
//
// Phases (one per call):
//   apply_christmas   Dec 24 ~17:30  sites: closed_christmas, closed_both_holidays, closed_whole_break
//   restore_christmas Dec 26 ~07:05  sites: closed_christmas, closed_both_holidays
//   apply_newyear     Dec 31 ~17:30  sites: closed_both_holidays, closed_whole_break
//   restore_newyear   Jan 2  ~07:05  sites: closed_both_holidays, closed_whole_break
//
// "apply" writes 24 hours every day; "restore" writes back the camera's own
// original, saved in holiday_schedule_baselines by the read-only dry run.
// A camera's weekly plan has no dates, which is why the writes are timed.
//
// Default is a DRY RUN: everything is checked and read, nothing is written.
// A live run needs {"live":true,"confirm":"HOLIDAY <PHASE IN CAPITALS>"}.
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
//   - One login per camera, never retried; a login failure stops that unit.
//   - Outbound requests are limited to login, device info, plan read and plan
//     write, on that camera's own address and web ports.

import { crypto } from "jsr:@std/crypto@1";
import { createClient } from "npm:@supabase/supabase-js@2";
import { alertItems, alertMail, applyUnits, approvedChoices, Hold, isPhase, missingOriginals, PHASES, phaseRows, restoreDueFor, runStep, writeSays, type PhaseName } from "../holiday-shared/holiday.ts";
import { gmailSender } from "../cos-down-unit-email/index.ts";
import { IT, JAMES } from "../cos-down-unit-email/rules.ts";

const LOGIN = "/LAPI/V1.0/System/Security/Login";
const INFO = "/LAPI/V1.0/System/DeviceInfo";
const PLAN = "/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone";
const CAM_PORTS = [1400, 1500, 1600, 1700, 80];
const TIMEOUT = 12_000;
const RUN_BUDGET_MS = 130_000;
const UNIT_CONCURRENCY = 6;
const SENTINEL = { Begin: "24:00:00", End: "24:00:00" };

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
  const g = (k: string) => (ch.match(new RegExp(`${k}="?([^\",]+)"?`, "i")) || [])[1] || "";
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
  if (!second.ok || j?.ResponseCode !== 0 || !key || (j?.LockStatus !== undefined && j.LockStatus !== 0)) {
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
  const phaseName = String(body?.phase ?? "");
  if (!isPhase(phaseName)) return reply(400, { ok: false, error: `phase must be one of ${Object.keys(PHASES).join(", ")}` });
  const phase = PHASES[phaseName];
  const live = body?.live === true;
  const confirm = `HOLIDAY ${phaseName.toUpperCase()}`;
  if (live && body?.confirm !== confirm) return reply(400, { ok: false, error: `a live run needs confirm "${confirm}"` });
  const onlyUnits: string[] | null = Array.isArray(body?.units) ? body.units.map((u: any) => String(u).toUpperCase()) : null;
  const onlyCams: number[] | null = Array.isArray(body?.camera_device_ids) ? body.camera_device_ids.map(Number) : null;
  const requestedBy = String(body?.requested_by ?? "unspecified").slice(0, 120);

  // Which cameras (holiday-shared): apply = cameras of sites whose APPROVED answer needs this phase;
  // restore = every camera this writer applied (or started to) and has not put back, due by this phase.
  const { data: choices, error: chErr } = await db.from("holiday_schedule_choices")
    .select("unit_key, choice, approved_at").eq("holiday_label", label);
  if (chErr) return reply(500, { ok: false, error: `choices read failed: ${chErr.message}` });
  const approved = approvedChoices((choices ?? []) as any[]);

  const { data: cred } = await db.rpc("get_camera_playback_secrets");
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if (!c0?.username || !c0?.password) return reply(500, { ok: false, error: "no camera credentials" });

  const { data: rows, error: bErr } = await db.from("holiday_schedule_baselines").select("*").eq("holiday_label", label).eq("rule_path", PLAN);
  if (bErr) return reply(500, { ok: false, error: `baselines read failed: ${bErr.message}` });
  let targets = phaseRows(phaseName, (rows ?? []) as any[], (choices ?? []) as any[], onlyUnits);
  // An approved camera with no saved original is reported as held, never dropped.
  let missing: any[] = [];
  if (phase.kind === "apply") {
    const want = applyUnits(phaseName, (choices ?? []) as any[], onlyUnits);
    const { data: unitDevs, error: uErr } = want.length
      ? await db.from("camera_devices").select("id, unit_key, device_name, device_model").eq("activation_state", "active").in("unit_key", want)
      : { data: [], error: null } as any;
    if (uErr) return reply(500, { ok: false, error: `camera list read failed: ${uErr.message}` });
    missing = missingOriginals("camera", want, (unitDevs ?? []) as any[], new Set(((rows ?? []) as any[]).map((r) => Number(r.camera_device_id))));
    if (onlyCams) missing = missing.filter((m) => m.camera_device_id !== null && onlyCams.includes(m.camera_device_id));
  }
  const units = [...new Set([...targets.map((r) => String(r.unit_key).toUpperCase()), ...missing.map((m) => String(m.unit).toUpperCase())])];
  if (onlyCams) targets = targets.filter((r) => onlyCams.includes(Number(r.camera_device_id)));
  const devIds = targets.map((r) => r.camera_device_id);
  const { data: devs } = devIds.length
    ? await db.from("camera_devices").select("id, unit_key, device_name, device_serial, source_status, source_metadata").in("id", devIds)
    : { data: [] } as any;
  const devById = new Map((devs ?? []).map((d: any) => [d.id, d]));

  const { data: run } = await db.from("holiday_schedule_runs").insert({
    holiday_label: label, phase: phase.kind, mode: live ? "live" : "dry_run", status: "running",
    started_at: new Date(started).toISOString(), requested_by: `${phaseName}; ${requestedBy}`, cameras_total: targets.length + missing.length,
  }).select("id").single();
  const runId = run?.id ?? null;

  const results: any[] = [];
  const events: any[] = [];
  const ev = (r: any, action: string, outcome: string, detail: string, http: number | null = null) =>
    events.push({ run_id: runId, unit_key: r.unit_key, camera_device_id: r.camera_device_id, action, outcome, detail: detail.slice(0, 500), http_status: http });
  for (const m of missing) {
    results.push(m);
    ev({ unit_key: m.unit, camera_device_id: m.camera_device_id }, phase.kind, "held", m.detail);
  }

  async function doCamera(r: any): Promise<void> {
    const d: any = devById.get(r.camera_device_id);
    const out: any = { unit: r.unit_key, camera: d?.device_name ?? `#${r.camera_device_id}`, camera_device_id: r.camera_device_id, address: `${r.host}:${r.port}` };
    results.push(out);
    if (Date.now() - started > RUN_BUDGET_MS) { out.result = "not_reached"; out.detail = "out of time; run again"; return; }
    const cosIp = String(d?.source_metadata?.publicIp ?? "").replace("/32", "");
    if (!d) throw new Hold("no COS record for this camera");
    if (cosIp !== r.host) throw new Hold(`COS address is now ${cosIp || "(none)"}, saved original was taken at ${r.host}`);
    const bad = validPlan(r.baseline_payload);
    if (bad) throw new Hold(`saved original is not a valid plan (${bad})`);
    const original = r.baseline_payload;
    const holiday = allDay(original);
    out.target = byDay(phase.kind === "apply" ? holiday : original);

    const s = await login(guarded(r.host), r.host, r.port, c0.username, c0.password);
    const info = await getData(s, INFO);
    const serial = String(info?.SerialNumber ?? info?.DeviceSerial ?? "").trim();
    if (serial !== String(d.device_serial ?? "").trim()) throw new Hold(`camera reports serial ${serial || "(none)"}, COS has ${d.device_serial}; not writing`);

    const step = await runStep({
      kind: phase.kind, live, original, holiday, canon, prior: r,
      restoreDue: restoreDueFor(phaseName as PhaseName, approved.get(String(r.unit_key).toUpperCase())),
      read: () => getData(s, PLAN),
      write: (plan) => putPlan(s, plan),
      save: async (patch) => {
        const { error } = await db.from("holiday_schedule_baselines").update(patch).eq("id", r.id);
        if (error) throw new Error(`could not save the camera's record (${error.message}); stopped before writing`);
      },
    });
    out.current = byDay(step.current);
    out.result = step.result;
    if (step.after !== undefined) out.after = byDay(step.after);
    if (step.write) out.write = step.write;
    if (step.detail) out.detail = step.detail;
    if (step.result === "already_in_place") {
      out.detail = phase.kind === "apply" ? "camera already covers 24 hours every day; nothing to write" : "camera already holds its original";
      ev(r, `${phase.kind}_check`, "already_in_place", out.detail);
    } else if (step.result === "would_write") {
      ev(r, `${phase.kind}_check`, "would_write", JSON.stringify(out.target));
    } else {
      ev(r, phase.kind, step.result === "written_verified" ? "verified" : "not_verified",
        `device said ${writeSays(step.write)}; ${step.detail ?? "readback matches"}`, step.write?.http ?? null);
    }
  }

  // Units in parallel (bounded), cameras of a unit one at a time.
  const byUnit = new Map<string, any[]>();
  for (const r of targets) byUnit.set(r.unit_key, [...(byUnit.get(r.unit_key) ?? []), r]);
  const queue = [...byUnit.entries()];
  async function worker() {
    for (;;) {
      const next = queue.shift();
      if (!next) return;
      const [, cams] = next;
      let stop: string | null = null;
      for (const r of cams) {
        if (stop) { results.push({ unit: r.unit_key, camera_device_id: r.camera_device_id, result: "not_attempted", detail: stop }); continue; }
        try { await doCamera(r); }
        catch (e) {
          const msg = String((e as any)?.message || e).slice(0, 300);
          const last = results[results.length - 1]?.camera_device_id === r.camera_device_id ? results[results.length - 1] : (results.push({ unit: r.unit_key, camera_device_id: r.camera_device_id }), results[results.length - 1]);
          last.result = e instanceof Hold ? "held" : e instanceof Unreachable ? "unreachable" : e instanceof LoginFail ? "login_failed" : "failed";
          last.detail = msg;
          ev(r, phase.kind, last.result, msg);
          if (live && !(e instanceof Hold)) await db.from("holiday_schedule_baselines").update({ last_error: `${phaseName}: ${msg}` }).eq("id", r.id);
          if (e instanceof LoginFail) stop = `stopped after a login failure on this unit, so its shared account is not locked out`;
        }
      }
    }
  }
  await Promise.all(Array.from({ length: UNIT_CONCURRENCY }, worker));

  const count = (k: string) => results.filter((x) => x.result === k).length;
  const failed = results.filter((x) => ["failed", "login_failed", "unreachable", "written_NOT_verified"].includes(x.result)).length;
  const summary = {
    total: targets.length + missing.length, written_verified: count("written_verified"), would_write: count("would_write"),
    already_in_place: count("already_in_place"), held: count("held"), not_reached: count("not_reached") + count("not_attempted"), failed,
  };
  if (events.length) await db.from("holiday_schedule_events").insert(events);
  if (runId) await db.from("holiday_schedule_runs").update({
    status: summary.not_reached ? "halted" : failed ? "failed" : "complete", finished_at: new Date().toISOString(),
    cameras_written: summary.written_verified + count("written_NOT_verified"), cameras_verified: summary.written_verified + summary.already_in_place,
    cameras_skipped: summary.held + summary.not_reached, cameras_failed: failed,
    halt_reason: summary.not_reached ? "out of time; run again to finish (finished cameras are skipped as already in place)" : null,
  }).eq("id", runId);

  // Live only: email IT (James on Bcc) the cameras that need a person, each once per phase.
  let alert: any = null;
  if (live) {
    const action = `alert_${phaseName}`;
    const { data: sent } = await db.from("holiday_schedule_events").select("detail").eq("action", action).eq("outcome", "sent");
    const items = alertItems(results, "camera", body?.final === true, new Set((sent ?? []).map((e: any) => String(e.detail))));
    alert = { needed: items.length, sent: 0 };
    if (items.length) {
      try {
        alert.gmail_id = await gmailSender((n) => Deno.env.get(n))(alertMail(phaseName, "camera", items, IT, JAMES), `holiday-${phaseName}-cam-${runId ?? started}`);
        alert.sent = items.length;
        await db.from("holiday_schedule_events").insert(items.map((x) => ({ run_id: runId, unit_key: x.unit, camera_device_id: x.camera_device_id, action, outcome: "sent", detail: x.key })));
      } catch (e) {
        alert.error = String((e as any)?.message || e).slice(0, 120);
        await db.from("holiday_schedule_events").insert({ run_id: runId, unit_key: null, camera_device_id: null, action, outcome: "failed", detail: `alert email not sent: ${alert.error}` });
      }
    }
  }

  return reply(200, { ok: failed === 0, run_id: runId, phase: phaseName, live, units, summary, alert, results, took_ms: Date.now() - started });
});
