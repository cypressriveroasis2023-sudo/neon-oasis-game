// holiday-run-report - emails a plain report after each holiday camera phase.
//
// Built 2026-12-10 for James Martin (Operations Manager): after each run, email
// jmartin@camerasonsite.com, it@camerasonsite.com and jperret@serviceasap.com
// what changed, what was held, what failed and what could not be reached.
//
// v13 (2026-12-26): a camera on a site with the customer's own times for this phase (holiday_site_windows) whose own
// time has not come yet is listed under LATER, not under NEED ATTENTION, and is not counted as a problem (the Dec 26
// 7:45 AM report called 55 own-times cameras "not tried yet, need attention"). Once its own time has passed and it is
// still not done, it counts as needing attention as before. v12 was deployed without a copy in the repo; this file is
// v12 plus that change.
//
// Body: {"phase":"apply_christmas"|"restore_christmas"|"apply_newyear"|"restore_newyear",
//        "kind":"first"|"followup", "test":true?, "since":"<iso>"?}
//   first     always sends (also when no run happened at all - that is an alarm).
//   followup  sends only if something is still not done.
//   test      sends to James only, subject starts [TEST], and may read dry runs.
// It never touches a camera. Addresses are never put in the email.

import { createClient } from "npm:@supabase/supabase-js@2";
import { gmailSender } from "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/0391c10c5abf6cb5a20a04743a3578ae2d30ad42/tech-checks/supabase/functions/cos-down-unit-email/index.ts";
import { WIN_COL, centralMs, ownLater } from "./rules.ts";

const LABEL = "christmas_newyear_2026";
const PLAN = "/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone";
const TO = ["jmartin@camerasonsite.com", "it@camerasonsite.com", "jperret@serviceasap.com"];
const JAMES = "jmartin@camerasonsite.com";

const PHASES: Record<string, { kind: "apply" | "restore"; choices: string[]; start: string; label: string; retryUntil: string }> = {
  apply_christmas: { kind: "apply", choices: ["closed_christmas", "closed_both_holidays", "closed_whole_break"], start: "2026-12-24T23:00:00Z", label: "Christmas holiday schedule ON (Dec 24)", retryUntil: "11 PM tonight" },
  restore_christmas: { kind: "restore", choices: ["closed_christmas", "closed_both_holidays"], start: "2026-12-26T12:30:00Z", label: "Christmas holiday schedule OFF, back to normal (Dec 26)", retryUntil: "2 PM today" },
  apply_newyear: { kind: "apply", choices: ["closed_both_holidays", "closed_whole_break"], start: "2026-12-31T23:00:00Z", label: "New Year holiday schedule ON (Dec 31)", retryUntil: "11 PM tonight" },
  restore_newyear: { kind: "restore", choices: ["closed_both_holidays", "closed_whole_break"], start: "2027-01-02T12:30:00Z", label: "New Year holiday schedule OFF, back to normal (Jan 2)", retryUntil: "2 PM today" },
};

const noIp = (s: string) => String(s ?? "").replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, "[address]");
const ct = (ms: number) => new Date(ms).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const ctDay = (ms: number) => new Date(ms).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function why(outcome: string, detail: string): string {
  const d = noIp(detail).replace(/^channel \d+: /, "");
  switch (outcome) {
    case "unreachable": return "could not reach it (offline or no signal)";
    case "login_failed": return "refused the sign-in";
    case "login_skipped": return "refused the sign-in earlier; waiting before trying again so its account never locks";
    case "held": return `held, not changed: ${d}`;
    case "not_verified": return "changed, but the camera's readback did not match";
    case "failed": return `error: ${d}`;
    default: return outcome ? `${outcome}: ${d}` : "not tried yet";
  }
}

Deno.serve(async (req: Request) => {
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body, null, 2), { status, headers: { "content-type": "application/json" } });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: okSecret } = await db.rpc("verify_camera_health_cron_secret", { candidate: req.headers.get("x-camera-cron-secret") ?? "" });
  if (okSecret !== true) return reply(403, { ok: false, error: "caller not recognised" });
  const body = await req.json().catch(() => ({})) as any;
  const phaseName = String(body?.phase ?? "");
  const phase = PHASES[phaseName];
  if (!phase) return reply(400, { ok: false, error: `phase must be one of ${Object.keys(PHASES).join(", ")}` });
  const kind = body?.kind === "followup" ? "followup" : "first";
  const test = body?.test === true;
  const since = test && body?.since ? String(body.since) : phase.start;

  // Runs of this phase (both writers).
  const { data: runs } = await db.from("holiday_schedule_runs").select("id, mode, requested_by, started_at")
    .eq("holiday_label", LABEL).gte("started_at", since);
  const useRuns = ((runs ?? []) as any[]).filter((r) => (test || r.mode === "live") &&
    (String(r.requested_by ?? "").startsWith(`${phaseName};`) || String(r.requested_by ?? "").startsWith(`NVR ${phaseName};`)));
  const runIds = useRuns.map((r) => r.id);

  // Sites and units that answered for this phase.
  const { data: choices } = await db.from("holiday_schedule_choices").select("unit_key, site_label, choice").eq("holiday_label", LABEL).in("choice", phase.choices);
  const siteOf = new Map(((choices ?? []) as any[]).map((c) => [String(c.unit_key).toUpperCase(), c.site_label || c.unit_key]));
  const units = [...siteOf.keys()];
  const { data: wOnly } = await db.from("holiday_form_answers").select("site_label").eq("holiday_label", LABEL).eq("status", "recorded_watchful_only").in("choice", phase.choices);

  // v13: the customer's own time for this phase, per site (Central wall time).
  const winCol = WIN_COL[phaseName];
  const { data: wins } = await db.from("holiday_site_windows").select(`site_label, ${winCol}`).eq("holiday_label", LABEL);
  const ownAt = new Map<string, number>();
  for (const w of (wins ?? []) as any[]) { const ms = centralMs(w[winCol]); if (ms != null) ownAt.set(w.site_label, ms); }

  // Every camera / recorder channel that should change.
  const { data: base } = units.length
    ? await db.from("holiday_schedule_baselines").select("id, camera_device_id, unit_key, channel, rule_path, applied_at, applied_verified, restored_at, restored_verified")
        .eq("holiday_label", LABEL).in("unit_key", units).like("rule_path", "%WeekPlan%")
    : { data: [] } as any;
  const items = ((base ?? []) as any[]).filter((b) => b.rule_path === PLAN || /\/Channels\/\d+\//.test(b.rule_path));
  const devIds = [...new Set(items.map((b) => b.camera_device_id))];
  const { data: devs } = devIds.length ? await db.from("camera_devices").select("id, device_name").in("id", devIds) : { data: [] } as any;
  const nameOf = new Map(((devs ?? []) as any[]).map((d) => [d.id, d.device_name]));

  // Latest event per camera (and per channel for recorders) in this phase's runs.
  const { data: evs } = runIds.length
    ? await db.from("holiday_schedule_events").select("run_id, camera_device_id, unit_key, outcome, detail, observed_at").in("run_id", runIds).order("observed_at", { ascending: true })
    : { data: [] } as any;
  const last = new Map<string, any>();
  for (const e of (evs ?? []) as any[]) {
    const ch = (String(e.detail ?? "").match(/^channel (\d+)/) || [])[1];
    last.set(`${e.camera_device_id}/${ch ?? "0"}`, e);
  }

  const startMs = Date.parse(since);
  const now = Date.now();
  const done: any[] = [], open: any[] = [], later: any[] = [];
  for (const b of items) {
    const isNvr = b.rule_path !== PLAN;
    const key = `${b.camera_device_id}/${isNvr ? b.channel : "0"}`;
    const nm = isNvr ? `${nameOf.get(b.camera_device_id) ?? b.unit_key} cam ${b.channel}` : (nameOf.get(b.camera_device_id) ?? b.unit_key);
    const site = siteOf.get(String(b.unit_key).toUpperCase()) ?? b.unit_key;
    const ok = phase.kind === "apply"
      ? b.applied_verified === true && b.applied_at && Date.parse(b.applied_at) >= startMs
      : b.restored_verified === true && b.restored_at && Date.parse(b.restored_at) >= startMs;
    const e = last.get(key);
    const dryOk = test && (!e || ["already_in_place", "would_write", "verified"].includes(e.outcome));
    if (ok || dryOk) done.push({ site, nm });
    else if (ownLater(ownAt.get(site), now)) later.push({ site, nm, at: ownAt.get(site)! });
    else open.push({ site, nm, why: why(e?.outcome ?? "", e?.detail ?? "") });
  }
  // Cameras with no saved original (reported by the writer as held).
  const seen = new Set(items.map((b) => `${b.camera_device_id}/0`));
  for (const [k, e] of last) {
    if (seen.has(k) || !/no saved original/.test(String(e.detail ?? ""))) continue;
    const { data: d } = await db.from("camera_devices").select("device_name").eq("id", e.camera_device_id).maybeSingle();
    open.push({ site: siteOf.get(String(e.unit_key).toUpperCase()) ?? e.unit_key, nm: d?.device_name ?? e.unit_key, why: why("held", e.detail) });
  }

  const total = done.length + open.length + later.length;
  if (kind === "followup" && !test) {
    const { data: firsts } = await db.from("holiday_run_reports").select("id").eq("holiday_label", LABEL).eq("phase", phaseName).eq("kind", "first");
    if ((firsts ?? []).length && open.length === 0) return reply(200, { ok: true, sent: false, reason: "all done (own-times sites later); no follow-up needed", total, later: later.length });
  }

  const group = (list: any[]) => {
    const m = new Map<string, any[]>();
    for (const x of list) m.set(x.site, [...(m.get(x.site) ?? []), x]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  };
  const lines: string[] = [];
  const noRun = useRuns.length === 0;
  lines.push(`${phase.label}, report at ${ct(now)} CT.`, "");
  if (noRun) lines.push("ALARM: no holiday run happened for this phase. The scheduled jobs may be switched off or failed to start. Nothing was changed on the cameras.", "");
  lines.push(`Sites answered for this phase: ${new Set([...siteOf.values()]).size}. Cameras and recorder channels to change: ${total}.`,
    `Done and confirmed on the camera: ${done.length}. Later, on the customer's own times: ${later.length}. Need attention: ${open.length}.`, "");
  if (open.length) {
    lines.push("NEED ATTENTION");
    for (const [site, xs] of group(open)) { lines.push(`- ${site}`); for (const x of xs) lines.push(`    ${x.nm}: ${x.why}`); }
    lines.push("", `The system keeps retrying anything offline every hour until ${phase.retryUntil}, and every 30 minutes for sites on their own times. You get one more email then only if something is still not done.`, "");
  }
  if (later.length) {
    lines.push("LATER, ON THE CUSTOMER'S OWN TIMES (not a problem; COS does these by itself at the time shown)");
    for (const [site, xs] of group(later)) lines.push(`- ${site}: ${xs.length} camera${xs.length === 1 ? "" : "s"}, ${ctDay(xs[0].at)}`);
    lines.push("");
  }
  if (done.length) {
    lines.push("DONE");
    for (const [site, xs] of group(done)) lines.push(`- ${site}: ${xs.length} camera${xs.length === 1 ? "" : "s"}`);
    lines.push("");
  }
  const wo = [...new Set(((wOnly ?? []) as any[]).map((w) => w.site_label))];
  if (wo.length) { lines.push("WATCHFUL ONLY (no COS camera unit, so nothing to change on cameras)"); for (const s of wo) lines.push(`- ${s}`); lines.push(""); }
  lines.push("COS holiday automation");

  const tail = later.length ? `, ${later.length} later on own times` : "";
  const subject = `${test ? "[TEST] " : ""}Holiday: ${phase.label} - ` + (noRun ? "NO RUN HAPPENED"
    : open.length ? `${done.length} of ${total} done${tail}, ${open.length} need attention`
    : later.length ? `${done.length} done${tail}, none need attention` : `all ${total} done`);
  const to = test ? [JAMES] : TO;
  let gmailId: string | null = null, error: string | null = null;
  try { gmailId = await gmailSender((n: string) => Deno.env.get(n))({ to, cc: [], bcc: [], subject, body: lines.join("\n") }, `holiday-report-${phaseName}-${kind}-${Date.now()}`); }
  catch (e) { error = String((e as any)?.message || e).slice(0, 160); }
  await db.from("holiday_run_reports").insert({ holiday_label: LABEL, phase: phaseName, kind: test ? "test" : kind, outstanding: open.length, gmail_id: gmailId, recipients: to });
  return reply(error ? 500 : 200, { ok: !error, sent: !!gmailId, error, subject, total, done: done.length, later: later.length, open: open.length, runs: useRuns.length });
});
