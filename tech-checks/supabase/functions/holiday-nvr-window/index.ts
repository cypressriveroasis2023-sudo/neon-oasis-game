// holiday-nvr-window — holiday intrusion schedule for cameras behind NVR Spotters.
// James Martin, 2026-12-10: "start on step 2" — make the holiday schedule
// writer handle the NVR Spotters, save each one's current schedule as its
// original, and dry-run the Christmas apply and restore (nothing written).
// v2 (11:36): "do it, but revert as soon as you confirm it worked since this
// is live" — adds a locked single-camera test: body.test=true, exactly one
// nvr_id and one channel, confirm "NVR HOLIDAY TEST <PHASE> <nvr>/<ch>".
// v3 (2026-12-10, James: "okay" to the fixes from his review with GPT):
//   - restore acts on every channel this writer applied (or started to apply)
//     and has not put back, by the restore date saved at apply time
//     (holiday-shared phaseRows, restore_due); the answer at restore time is not read;
//   - the restore obligation is saved BEFORE the write (runStep), so a recorder
//     that takes the write but whose reply is lost is still restored;
//   - a failed restore is not stamped done; it stays owed until a fresh read
//     shows the original, and a retried apply keeps its first restore date;
//   - apply uses approved answers only; an approved NVR with no saved channel
//     schedules (missingOriginals), or any channel with a camera but no saved
//     original (unsavedChannels), is reported held, never dropped;
//   - a write counts only when the recorder's own answer is a success AND the
//     read-back matches (writeAccepted);
//   - a saved schedule must list days 1 to 7 once each (validNvrWeekPlan);
//   - on a live run, every channel left held, failed or not confirmed is
//     emailed to IT with James on Bcc, once per phase; unreachable and
//     out-of-time ones only on the window's last call ({"final":true}).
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
import { alertItems, alertMail, applyUnits, approvedChoices, Hold, isPhase, LABEL, missingOriginals, PHASES, phaseRows, restoreDueFor, runStep, channelList, unsavedChannels, validNvrWeekPlan, writeSays, type PhaseName } from "../holiday-shared/holiday.ts";
import { gmailSender } from "../cos-down-unit-email/index.ts";
import { IT, JAMES } from "../cos-down-unit-email/rules.ts";

const LOGIN = "/LAPI/V1.0/System/Security/Login";
const TIMEOUT = 12_000;
const RUN_BUDGET_MS = 130_000;
const CONCURRENCY = 6;
const wpPath = (n: number) => `/LAPI/V1.0/Channels/${n}/Smart/IntrusionDetection/WeekPlan`;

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
const validWp = validNvrWeekPlan;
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

  if (!isPhase(mode)) return reply(400, { ok: false, error: `mode must be capture or one of ${Object.keys(PHASES).join(", ")}` });
  const phase = PHASES[mode];
  const isTest = body?.test === true;
  if (isTest && !(onlyIds?.length === 1 && onlyChannels?.length === 1)) return reply(400, { ok: false, error: "a test needs exactly one nvr_id and one channel" });
  const confirm = isTest ? `NVR HOLIDAY TEST ${mode.toUpperCase()} ${onlyIds![0]}/${onlyChannels![0]}` : `NVR HOLIDAY ${mode.toUpperCase()}`;
  if (live && body?.confirm !== confirm) return reply(400, { ok: false, error: `a live run needs confirm "${confirm}"` });

  let rowsQ = db.from("holiday_schedule_baselines").select("*").eq("holiday_label", LABEL).like("rule_path", "/LAPI/V1.0/Channels/%/Smart/IntrusionDetection/WeekPlan");
  if (isTest) rowsQ = rowsQ.eq("camera_device_id", onlyIds![0]).eq("channel", onlyChannels![0]);
  const { data: rows0, error: bErr } = await rowsQ;
  if (bErr) return reply(500, { ok: false, error: `baselines read failed: ${bErr.message}` });
  let rows = (rows0 ?? []) as any[];
  const { data: choices, error: chErr } = await db.from("holiday_schedule_choices").select("unit_key, choice, approved_at").eq("holiday_label", LABEL);
  if (chErr) return reply(500, { ok: false, error: `choices read failed: ${chErr.message}` });
  const approved = approvedChoices((choices ?? []) as any[]);
  let missing: any[] = [];
  if (!isTest) {
    // Apply = channels of sites whose APPROVED answer needs this phase; restore = every channel this writer
    // applied (or started to) and has not put back, due by this phase (holiday-shared). A dry-run apply
    // may preview named units. An approved NVR with no saved channel schedules is reported held.
    const previewing = !live && !!onlyUnits && phase.kind === "apply";
    rows = previewing ? rows.filter((r) => onlyUnits!.includes(String(r.unit_key).toUpperCase())) : phaseRows(mode as PhaseName, rows, (choices ?? []) as any[], onlyUnits);
    if (phase.kind === "apply") {
      const want = previewing ? onlyUnits! : applyUnits(mode as PhaseName, (choices ?? []) as any[], onlyUnits);
      const { data: unitDevs, error: uErr } = want.length
        ? await db.from("camera_devices").select("id, unit_key, device_name, device_model").eq("activation_state", "active").in("unit_key", want)
        : { data: [], error: null } as any;
      if (uErr) return reply(500, { ok: false, error: `NVR list read failed: ${uErr.message}` });
      const { data: allSaved } = await db.from("holiday_schedule_baselines").select("camera_device_id").eq("holiday_label", LABEL).like("rule_path", "/LAPI/V1.0/Channels/%/Smart/IntrusionDetection/WeekPlan");
      missing = missingOriginals("nvr", want, (unitDevs ?? []) as any[], new Set((allSaved ?? []).map((r: any) => Number(r.camera_device_id))))
        .filter((m) => !onlyIds || onlyIds.includes(m.camera_device_id as number))
        .map((m) => ({ unit: m.unit, nvr_id: m.camera_device_id, channel: null, result: m.result, detail: m.detail }));
    }
  }
  const units = [...new Set([...rows.map((r) => String(r.unit_key).toUpperCase()), ...missing.map((m) => String(m.unit).toUpperCase())])];
  if (onlyIds) rows = rows.filter((r) => onlyIds.includes(r.camera_device_id));
  if (onlyChannels) rows = rows.filter((r) => onlyChannels.includes(r.channel));
  const byNvr = new Map<number, any[]>();
  for (const r of rows) byNvr.set(r.camera_device_id, [...(byNvr.get(r.camera_device_id) ?? []), r]);
  const { data: devs } = byNvr.size ? await db.from("camera_devices").select("id, unit_key, device_serial, public_ip, source_metadata").in("id", [...byNvr.keys()]) : { data: [] } as any;
  const devById = new Map((devs ?? []).map((d: any) => [d.id, d]));

  const { data: run } = await db.from("holiday_schedule_runs").insert({ holiday_label: LABEL, phase: phase.kind, mode: live ? "live" : "dry_run", status: "running",
    started_at: new Date(started).toISOString(), requested_by: `NVR ${isTest ? "TEST " : ""}${mode}; ${String(body?.requested_by ?? "unspecified").slice(0, 100)}`, cameras_total: rows.length + missing.length }).select("id").single();
  const runId = run?.id ?? null;
  const results: any[] = [...missing]; const events: any[] = [];
  for (const m of missing) events.push({ run_id: runId, unit_key: m.unit, camera_device_id: m.nvr_id, action: `nvr_${phase.kind}`, outcome: "held", detail: m.detail });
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
        // Apply: a channel with a camera on it but no saved original is reported held, per channel
        // (one saved channel must not hide another; review of #732).
        if (phase.kind === "apply" && !isTest && !onlyChannels) {
          // No usable list: channelList throws Hold, the catch below holds every channel of this recorder, nothing is written.
          const infos = channelList(await get(s, "/LAPI/V1.0/Channels/System/DeviceInfos"));
          for (const c of unsavedChannels(infos, new Set(chRows.map((r) => Number(r.channel))))) {
            const detail = `channel ${c.channel} (camera ${c.serial}) has no saved original; run holiday-nvr-window capture for this NVR, then apply again`;
            results.push({ unit: d.unit_key, nvr_id: nvrId, channel: c.channel, result: "held", detail });
            events.push({ run_id: runId, unit_key: d.unit_key, camera_device_id: nvrId, action: `nvr_${phase.kind}`, outcome: "held", detail });
          }
        }
      } catch (e) {
        const kind = e instanceof Hold ? "held" : e instanceof Unreachable ? "unreachable" : e instanceof LoginFail ? "login_failed" : "failed";
        chRows.forEach((r) => { push(r, { result: kind, detail: String((e as any)?.message || e).slice(0, 160) }); events.push({ run_id: runId, unit_key: r.unit_key, camera_device_id: nvrId, action: `nvr_${phase.kind}`, outcome: kind, detail: `channel ${r.channel}: ${String((e as any)?.message || e).slice(0, 200)}` }); });
        continue;
      }
      for (const r of chRows.sort((a, b) => a.channel - b.channel)) {
        const out = push(r, {});
        try {
          const original = r.baseline_payload?.WeekPlan;
          const bad = validWp(original);
          if (bad) throw new Hold(`saved original is not a valid schedule (${bad})`);
          const ci = await get(s, `/LAPI/V1.0/Channels/${r.channel}/System/DeviceInfo`);
          if (String(ci?.SerialNumber ?? "").trim() !== String(r.baseline_payload?.camera_serial ?? "").trim()) throw new Hold(`channel ${r.channel} now has camera ${ci?.SerialNumber}, original was saved for ${r.baseline_payload?.camera_serial}`);
          const holiday = allDay(original);
          out.target = text(phase.kind === "apply" ? holiday : original);
          const step = await runStep({
            kind: phase.kind, live, original, holiday, canon, prior: r,
            restoreDue: restoreDueFor(mode as PhaseName, approved.get(String(r.unit_key).toUpperCase())),
            read: () => get(s, wpPath(r.channel)),
            write: (plan) => put(s, wpPath(r.channel), plan),
            save: async (patch) => {
              const { error } = await db.from("holiday_schedule_baselines").update(patch).eq("id", r.id);
              if (error) throw new Error(`could not save the channel's record (${error.message}); stopped before writing`);
            },
          });
          out.current = text(step.current); out.result = step.result;
          if (step.after !== undefined) out.after = text(step.after);
          if (step.write) out.write = step.write;
          if (step.detail) out.detail = step.detail;
          if (step.result === "written_verified" || step.result === "written_NOT_verified") {
            events.push({ run_id: runId, unit_key: r.unit_key, camera_device_id: nvrId, action: `nvr_${phase.kind}${isTest ? "_test" : ""}`, outcome: step.result === "written_verified" ? "verified" : "not_verified",
              detail: `channel ${r.channel}; device said ${writeSays(step.write)}; ${step.detail ?? "readback matches"}`, http_status: step.write?.http ?? null });
          }
        } catch (e) {
          out.result = e instanceof Hold ? "held" : "failed";
          out.detail = String((e as any)?.message || e).slice(0, 200);
          events.push({ run_id: runId, unit_key: r.unit_key, camera_device_id: nvrId, action: `nvr_${phase.kind}`, outcome: out.result, detail: `channel ${r.channel}: ${out.detail}` });
          if (live && !(e instanceof Hold)) await db.from("holiday_schedule_baselines").update({ last_error: `${mode}: ${out.detail}` }).eq("id", r.id);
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

  // Live phase runs only (not the one-channel test): email IT (James on Bcc) each channel that needs a person, once per phase.
  let alert: any = null;
  if (live && !isTest) {
    const action = `alert_${mode}`;
    const { data: sent } = await db.from("holiday_schedule_events").select("detail").eq("action", action).eq("outcome", "sent");
    const items = alertItems(results, "nvr", body?.final === true, new Set((sent ?? []).map((e: any) => String(e.detail))));
    alert = { needed: items.length, sent: 0 };
    if (items.length) {
      try {
        alert.gmail_id = await gmailSender((n) => Deno.env.get(n))(alertMail(mode as PhaseName, "nvr", items, IT, JAMES), `holiday-${mode}-nvr-${runId ?? started}`);
        alert.sent = items.length;
        await db.from("holiday_schedule_events").insert(items.map((x) => ({ run_id: runId, unit_key: x.unit, camera_device_id: x.camera_device_id, action, outcome: "sent", detail: x.key })));
      } catch (e) {
        alert.error = String((e as any)?.message || e).slice(0, 120);
        await db.from("holiday_schedule_events").insert({ run_id: runId, unit_key: null, camera_device_id: null, action, outcome: "failed", detail: `alert email not sent: ${alert.error}` });
      }
    }
  }
  return reply(200, { ok: failed === 0, run_id: runId, mode, live, test: isTest, units, summary, alert, results, took_ms: Date.now() - started });
});
