// holiday-nvr-window — holiday intrusion schedule for cameras behind NVR Spotters.
// James Martin, 2026-12-10: "start on step 2" — make the holiday schedule
// writer handle the NVR Spotters, save each one's current schedule as its
// original, and dry-run the Christmas apply and restore (nothing written).
// v2 (11:36): "do it, but revert as soon as you confirm it worked since this
// is live" — adds a locked single-camera test: body.test=true, exactly one
// nvr_id and one channel, confirm "NVR HOLIDAY TEST <PHASE> <nvr>/<ch>".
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

import { crypto } from "jsr:@std/crypto@1";
import { createClient } from "npm:@supabase/supabase-js@2";

const LABEL = "christmas_newyear_2026";
const LOGIN = "/LAPI/V1.0/System/Security/Login";
const TIMEOUT = 12_000;
const RUN_BUDGET_MS = 130_000;
const CONCURRENCY = 6;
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
function prm(ch: string) { const g = (k: string) => (ch.match(new RegExp(`${k}="?([^\",]+)"?`, "i")) || [])[1] || ""; return { realm: g("realm"), nonce: g("nonce"), qop: g("qop"), opaque: g("opaque") }; }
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
  const live = body?.live === true;
  const { data: cred } = await db.rpc("get_camera_playback_secrets");
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  const onlyIds: number[] | null = Array.isArray(body?.nvr_ids) ? body.nvr_ids.map(Number) : null;
  const onlyUnits: string[] | null = Array.isArray(body?.units) ? body.units.map((u: any) => String(u).toUpperCase()) : null;
  const onlyChannels: number[] | null = Array.isArray(body?.channels) ? body.channels.map(Number) : null;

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
        const host = String(n.public_ip ?? n.source_metadata?.publicIp ?? "").replace("/32", "");
        const r: any = { nvr_id: n.id, unit: n.unit_key, address: host ? `${host}:81` : null, channels: [] };
        results.push(r);
        if (Date.now() - started > RUN_BUDGET_MS) { r.result = "not_reached"; continue; }
        if (!host) { r.result = "no_address"; continue; }
        try {
          const s = await login(host, 81, c0.username, c0.password);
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
              const { data: prev } = await db.from("holiday_schedule_baselines").select("id").eq("holiday_label", LABEL).eq("camera_device_id", n.id).eq("rule_path", wpPath(ch)).maybeSingle();
              if (prev) { cr.result = "already_saved"; continue; }
              const { error } = await db.from("holiday_schedule_baselines").insert({ holiday_label: LABEL, camera_device_id: n.id, unit_key: n.unit_key, channel: ch, rule_path: wpPath(ch), host, port: 81,
                baseline_payload: { camera_serial: serial, WeekPlan: wp }, baseline_verified: true });
              cr.result = error ? "failed" : "saved"; if (error) cr.detail = error.message;
            } catch (e) { cr.result = "failed"; cr.detail = String((e as any)?.message || e).slice(0, 120); }
          }
          r.result = "read";
        } catch (e) {
          r.result = e instanceof Hold ? "held" : e instanceof Unreachable ? "unreachable" : e instanceof LoginFail ? "login_failed" : "failed";
          r.detail = String((e as any)?.message || e).slice(0, 160);
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    const chans = results.flatMap((r) => r.channels);
    return reply(200, { ok: true, mode, recorders: results.length,
      summary: { read: results.filter((r) => r.result === "read").length, unreachable: results.filter((r) => r.result === "unreachable").length,
        login_failed: results.filter((r) => r.result === "login_failed").length, held: results.filter((r) => r.result === "held").length,
        not_reached: results.filter((r) => r.result === "not_reached").length, no_address: results.filter((r) => r.result === "no_address").length,
        channels_saved: chans.filter((c) => c.result === "saved").length, channels_already_saved: chans.filter((c) => c.result === "already_saved").length,
        channels_failed: chans.filter((c) => ["failed", "held"].includes(c.result)).length },
      results, took_ms: Date.now() - started });
  }

  const phase = PHASES[mode];
  if (!phase) return reply(400, { ok: false, error: `mode must be capture or one of ${Object.keys(PHASES).join(", ")}` });
  const isTest = body?.test === true;
  if (isTest && !(onlyIds?.length === 1 && onlyChannels?.length === 1)) return reply(400, { ok: false, error: "a test needs exactly one nvr_id and one channel" });
  const confirm = isTest ? `NVR HOLIDAY TEST ${mode.toUpperCase()} ${onlyIds![0]}/${onlyChannels![0]}` : `NVR HOLIDAY ${mode.toUpperCase()}`;
  if (live && body?.confirm !== confirm) return reply(400, { ok: false, error: `a live run needs confirm "${confirm}"` });

  let rowsQ = db.from("holiday_schedule_baselines").select("*").eq("holiday_label", LABEL).like("rule_path", "/LAPI/V1.0/Channels/%/Smart/IntrusionDetection/WeekPlan");
  let units: string[] = [];
  if (isTest) {
    rowsQ = rowsQ.eq("camera_device_id", onlyIds![0]).eq("channel", onlyChannels![0]);
  } else {
    const { data: choices } = await db.from("holiday_schedule_choices").select("unit_key, choice").eq("holiday_label", LABEL).in("choice", phase.choices);
    const chosen = [...new Set((choices ?? []).map((c: any) => String(c.unit_key).toUpperCase()))];
    units = live ? (onlyUnits ? chosen.filter((u) => onlyUnits.includes(u)) : chosen) : (onlyUnits ?? chosen);
    if (!units.length) units = ["__none__"];
    rowsQ = rowsQ.in("unit_key", units);
  }
  const { data: rows0 } = await rowsQ;
  let rows = (rows0 ?? []) as any[];
  if (onlyIds) rows = rows.filter((r) => onlyIds.includes(r.camera_device_id));
  if (onlyChannels) rows = rows.filter((r) => onlyChannels.includes(r.channel));
  const byNvr = new Map<number, any[]>();
  for (const r of rows) byNvr.set(r.camera_device_id, [...(byNvr.get(r.camera_device_id) ?? []), r]);
  const { data: devs } = byNvr.size ? await db.from("camera_devices").select("id, unit_key, device_serial, public_ip, source_metadata").in("id", [...byNvr.keys()]) : { data: [] } as any;
  const devById = new Map((devs ?? []).map((d: any) => [d.id, d]));

  const { data: run } = await db.from("holiday_schedule_runs").insert({ holiday_label: LABEL, phase: phase.kind, mode: live ? "live" : "dry_run", status: "running",
    started_at: new Date(started).toISOString(), requested_by: `NVR ${isTest ? "TEST " : ""}${mode}; ${String(body?.requested_by ?? "unspecified").slice(0, 100)}`, cameras_total: rows.length }).select("id").single();
  const runId = run?.id ?? null;
  const results: any[] = []; const events: any[] = [];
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
      let s: S;
      try {
        s = await login(host, chRows[0].port, c0.username, c0.password);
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
          const target = phase.kind === "apply" ? holiday : original;
          const other = phase.kind === "apply" ? original : holiday;
          const cur = await get(s, wpPath(r.channel));
          out.current = text(cur); out.target = text(target);
          if (canon(cur) === canon(target)) {
            out.result = "already_in_place";
            if (live) await db.from("holiday_schedule_baselines").update(phase.kind === "apply" ? { applied_payload: target, applied_at: new Date().toISOString(), applied_verified: true, last_error: null } : { restored_at: new Date().toISOString(), restored_verified: true, last_error: null }).eq("id", r.id);
            continue;
          }
          if (canon(cur) !== canon(other)) throw new Hold(phase.kind === "apply" ? "schedule changed since the original was saved; not overwriting" : "schedule is no longer the holiday plan this writer applied; someone changed it, so not overwriting");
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
  const summary = { total: results.length, written_verified: count("written_verified"), would_write: count("would_write"), already_in_place: count("already_in_place"),
    held: count("held"), not_reached: count("not_reached"), failed };
  if (events.length) await db.from("holiday_schedule_events").insert(events);
  if (runId) await db.from("holiday_schedule_runs").update({ status: summary.not_reached ? "halted" : failed ? "failed" : "complete", finished_at: new Date().toISOString(),
    cameras_written: summary.written_verified + count("written_NOT_verified"), cameras_verified: summary.written_verified + summary.already_in_place,
    cameras_skipped: summary.held + summary.not_reached, cameras_failed: failed }).eq("id", runId);
  return reply(200, { ok: failed === 0, run_id: runId, mode, live, test: isTest, units, summary, results, took_ms: Date.now() - started });
});
