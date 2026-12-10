// holiday-shared: pure rules used by holiday-schedule-window and holiday-nvr-window.
// Nothing here talks to a camera, a recorder or the database; the unit tests import this file.
//
// James Martin, 10 Dec 2026 ("okay" to the fixes GPT and Claude listed):
//   - restore puts back every camera this writer changed, whatever the customer's form says by then;
//   - a write counts only when the device says it succeeded AND the read-back matches;
//   - a saved NVR schedule must list each day once;
//   - every camera left held or failed is emailed to IT, with James on Bcc, once per phase.

export const LABEL = "christmas_newyear_2026";

export type PhaseName = "apply_christmas" | "restore_christmas" | "apply_newyear" | "restore_newyear";
export const PHASES: Record<PhaseName, { kind: "apply" | "restore"; choices: string[] }> = {
  apply_christmas: { kind: "apply", choices: ["closed_christmas", "closed_both_holidays", "closed_whole_break"] },
  restore_christmas: { kind: "restore", choices: ["closed_christmas", "closed_both_holidays"] },
  apply_newyear: { kind: "apply", choices: ["closed_both_holidays", "closed_whole_break"] },
  restore_newyear: { kind: "restore", choices: ["closed_both_holidays", "closed_whole_break"] },
};
export const isPhase = (name: string): name is PhaseName => Object.prototype.hasOwnProperty.call(PHASES, name);

export type RestorePhase = "restore_christmas" | "restore_newyear";
type Row = { unit_key: string; applied_at?: string | null; restored_at?: string | null; restore_due?: string | null };
type Choice = { unit_key: string; choice: string; approved_at?: string | null };
const up = (s: unknown) => String(s ?? "").trim().toUpperCase();
const time = (s: unknown) => { const t = Date.parse(String(s ?? "")); return Number.isFinite(t) ? t : null; };
const ORDER: Record<RestorePhase, number> = { restore_christmas: 1, restore_newyear: 2 };

/** True when this writer applied (or started to apply) the row and has not put it back since. */
export function awaitingRestore(r: Row): boolean {
  const applied = time(r.applied_at);
  if (applied === null) return false;
  const restored = time(r.restored_at);
  return restored === null || restored < applied;
}

/** Answers that count: approved ones only (review of #732: apply checks the approval, not just the answer). */
export function approvedChoices(choices: Choice[]): Map<string, string> {
  const byUnit = new Map<string, string>();
  for (const c of choices) if (time(c.approved_at) !== null) byUnit.set(up(c.unit_key), String(c.choice));
  return byUnit;
}

/** The restore that an apply commits to, decided by the approved answer AT APPLY TIME and saved on the row. */
export function restoreDueFor(phase: PhaseName, choice: string | undefined): RestorePhase | null {
  if (phase === "apply_newyear") return "restore_newyear";
  if (phase === "apply_christmas") return choice === "closed_whole_break" ? "restore_newyear" : "restore_christmas";
  return null;
}

/** Approved units this apply phase is for. */
export function applyUnits(phase: PhaseName, choices: Choice[], onlyUnits: string[] | null = null): string[] {
  const p = PHASES[phase];
  if (p.kind !== "apply") return [];
  const only = onlyUnits?.map(up) ?? null;
  return [...approvedChoices(choices)].filter(([u, c]) => p.choices.includes(c) && (!only || only.includes(u))).map(([u]) => u).sort();
}

/**
 * The saved rows a phase acts on.
 * Apply: rows of units whose APPROVED answer needs this phase.
 * Restore: rows this writer applied (or started to apply) and has not put back, whose saved restore_due is
 * this phase or an earlier one. The answer at restore time is never read, so an answer edited after the
 * apply can neither skip nor postpone a restore that is already due. A row with no restore_due (applied
 * by v2) falls back to the v2 rule: restore it at whichever restore comes first.
 */
export function phaseRows<T extends Row>(phase: PhaseName, rows: T[], choices: Choice[], onlyUnits: string[] | null = null): T[] {
  const p = PHASES[phase];
  const keep = (r: T) => !onlyUnits || onlyUnits.map(up).includes(up(r.unit_key));
  if (p.kind === "apply") {
    const wanted = new Set(applyUnits(phase, choices, onlyUnits));
    return rows.filter((r) => wanted.has(up(r.unit_key)));
  }
  const now = ORDER[phase as RestorePhase];
  return rows.filter((r) => awaitingRestore(r) && keep(r) &&
    (r.restore_due == null || (ORDER[r.restore_due as RestorePhase] ?? 0) <= now));
}

/**
 * Cameras an apply should reach but cannot, because no original was saved for them. They are reported
 * as held (and so alerted), never dropped. Standalone cameras go through holiday-schedule-window; a unit
 * with an NVR goes through holiday-nvr-window, so its own camera rows are left to that writer.
 */
export type Device = { id: number; unit_key: string; device_name?: string | null; device_model?: string | null };
const isNvr = (d: Device) => /^ALI-NR/i.test(String(d.device_model ?? ""));
export function missingOriginals(kind: "camera" | "nvr", units: string[], devices: Device[], savedIds: Set<number>) {
  const out: { unit: string; camera_device_id: number | null; camera: string; result: "held"; detail: string }[] = [];
  for (const unit of units) {
    const mine = devices.filter((d) => up(d.unit_key) === up(unit));
    const nvrs = mine.filter(isNvr), cams = mine.filter((d) => !isNvr(d));
    if (kind === "camera") {
      if (!mine.length) out.push({ unit, camera_device_id: null, camera: "(no camera on record)", result: "held", detail: "approved for the holiday, but COS has no camera or NVR for this unit" });
      if (nvrs.length) continue;
      for (const d of cams) if (!savedIds.has(d.id)) out.push({ unit, camera_device_id: d.id, camera: d.device_name ?? `#${d.id}`, result: "held", detail: "no saved original schedule; run the read-only holiday-schedule-read for this camera, then apply again" });
    } else {
      for (const d of nvrs) if (!savedIds.has(d.id)) out.push({ unit, camera_device_id: d.id, camera: d.device_name ?? `NVR #${d.id}`, result: "held", detail: "no saved channel schedules; run holiday-nvr-window capture for this NVR, then apply again" });
    }
  }
  return out;
}

/**
 * One camera or NVR channel through one phase. Device I/O is passed in, so the order is tested without a camera:
 * read; already in place, or held when it holds neither the original nor the holiday plan; dry run stops here.
 * Apply SAVES THE RESTORE OBLIGATION BEFORE THE WRITE (applied_at + restore_due, not verified), so a camera that
 * takes the write but whose reply is lost is still restored. Then write, read back, and save the outcome.
 */
export class Hold extends Error {}
export type Step = {
  kind: "apply" | "restore"; live: boolean; restoreDue: RestorePhase | null;
  /** The saved row as it stands, so a retried apply keeps the restore it already committed to. */
  prior?: Row | null;
  original: unknown; holiday: unknown; canon: (p: unknown) => string;
  read: () => Promise<unknown>; write: (plan: unknown) => Promise<WriteReply>; save: (patch: Record<string, unknown>) => Promise<void>;
};

/**
 * What an apply stamps. While the row still owes a restore (a retry of the same window, or a lost reply),
 * its first applied_at and restore_due are KEPT: a retry, or an answer edited since, never moves the
 * restore date that was committed when the camera was first changed.
 */
export function applyStamp(prior: Row | null | undefined, freshDue: RestorePhase | null, now: string) {
  return prior && awaitingRestore(prior)
    ? { applied_at: prior.applied_at, restore_due: (prior.restore_due as RestorePhase | null) ?? freshDue }
    : { applied_at: now, restore_due: freshDue };
}

export async function runStep(s: Step): Promise<{ result: string; current: unknown; after?: unknown; write?: WriteReply; detail?: string }> {
  const target = s.kind === "apply" ? s.holiday : s.original;
  const other = s.kind === "apply" ? s.original : s.holiday;
  const stamp = () => new Date().toISOString();
  const current = await s.read();
  if (s.canon(current) === s.canon(target)) {
    // A fresh read shows the target: this, and only this, closes a restore.
    if (s.live) await s.save(s.kind === "apply"
      ? { applied_payload: target, ...applyStamp(s.prior, s.restoreDue, stamp()), applied_verified: true, last_error: null }
      : { restored_at: stamp(), restored_verified: true, last_error: null });
    return { result: "already_in_place", current };
  }
  if (s.canon(current) !== s.canon(other)) {
    throw new Hold(s.kind === "apply"
      ? "schedule changed since the original was saved; not overwriting"
      : "schedule is no longer the holiday plan this writer applied; someone changed it, so not overwriting");
  }
  if (!s.live) return { result: "would_write", current };
  if (s.kind === "apply") await s.save({ applied_payload: target, ...applyStamp(s.prior, s.restoreDue, stamp()), applied_verified: false, last_error: "apply sent, not yet confirmed" });
  const w = await s.write(target);
  const after = await s.read();
  const accepted = writeAccepted(w), matches = s.canon(after) === s.canon(target), ok = accepted && matches;
  const why = [accepted ? "" : `not confirmed by the device (${writeSays(w)})`, matches ? "" : "readback did not match"].filter(Boolean).join("; ");
  // A restore is stamped done only when it is verified. A failed restore keeps restored_at as it was,
  // so the row still owes a restore and every later call tries again (review of #732, 10 Dec).
  await s.save(s.kind === "apply"
    ? { applied_verified: ok, last_error: ok ? null : `apply ${why}` }
    : ok ? { restored_at: stamp(), restored_verified: true, last_error: null }
      : { restored_verified: false, last_error: `restore ${why}; still owed, retried on the next call` });
  return { result: ok ? "written_verified" : "written_NOT_verified", current, after, write: w, ...(ok ? {} : { detail: why }) };
}

/**
 * The recorder's channel list, or a Hold. Without a usable list the writer cannot tell whether a channel is
 * missing its original, so it changes NO channel on that recorder (third review of #732): the whole recorder
 * is held and alerted. Usable = a non-empty array of objects, each with a whole-number ID and no ID twice.
 */
export function channelList(data: any): { ID?: unknown; SerialNumber?: unknown }[] {
  const list = data?.DeviceInfos;
  if (!Array.isArray(list) || !list.length) throw new Hold("recorder did not return its channel list; no channel changed on this NVR");
  const ids = new Set<number>();
  for (const c of list) {
    const id = Number(c?.ID);
    if (!c || typeof c !== "object" || !Number.isInteger(id) || id < 1 || ids.has(id)) throw new Hold("recorder returned a channel list COS cannot read; no channel changed on this NVR");
    ids.add(id);
  }
  return list;
}

/** Channels the recorder reports with a camera on them that have no saved original: each one is reported held. */
export function unsavedChannels(deviceInfos: { ID?: unknown; SerialNumber?: unknown }[], savedChannels: Set<number>) {
  return (Array.isArray(deviceInfos) ? deviceInfos : [])
    .map((c) => ({ channel: Number(c?.ID), serial: String(c?.SerialNumber ?? "").trim() }))
    .filter((c) => Number.isInteger(c.channel) && c.serial && !savedChannels.has(c.channel))
    .sort((a, b) => a.channel - b.channel);
}

export type WriteReply = { http?: number; ResponseCode?: number; StatusCode?: number; StatusString?: string } | null | undefined;
/** The device's own answer to the write: HTTP 2xx, ResponseCode 0, and StatusCode 0 when it sends one. */
export function writeAccepted(w: WriteReply): boolean {
  return !!w && typeof w.http === "number" && w.http >= 200 && w.http < 300 && w.ResponseCode === 0 &&
    (w.StatusCode === undefined || w.StatusCode === null || w.StatusCode === 0);
}
export const writeSays = (w: WriteReply) =>
  `HTTP ${w?.http ?? "?"}, ResponseCode ${w?.ResponseCode ?? "?"}, StatusCode ${w?.StatusCode ?? "-"}${w?.StatusString ? ` (${w.StatusString})` : ""}`;

const T = /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$|^24:00:00$/;
/** An NVR channel's intrusion WeekPlan: days 1 to 7 each exactly once, day 8 (holiday) at most once, counts that match. */
export function validNvrWeekPlan(p: any): string | null {
  if (!p || typeof p !== "object" || !Array.isArray(p.Days) || !p.Days.length) return "no days";
  if (p.Num !== undefined && Number(p.Num) !== p.Days.length) return "day count does not match";
  const seen = new Set<number>();
  for (const d of p.Days) {
    const id = Number(d?.ID);
    if (!Number.isInteger(id) || id < 1 || id > 8) return "bad day ID";
    if (seen.has(id)) return `day ${id} listed twice`;
    seen.add(id);
    if (!Array.isArray(d.TimeSectionInfos) || !d.TimeSectionInfos.length) return `day ${id}: no sections`;
    if (d.Num !== undefined && Number(d.Num) !== d.TimeSectionInfos.length) return `day ${id}: section count does not match`;
    for (const s of d.TimeSectionInfos) if (!T.test(String(s?.Begin)) || !T.test(String(s?.End))) return `day ${id}: bad time`;
  }
  for (let id = 1; id <= 7; id++) if (!seen.has(id)) return `day ${id} missing`;
  return null;
}

// ------------------------------------------------------------------ alerts
/** Results that need a person. Unreachable and out-of-time ones may clear on the next call, so they are alerted only on the last call of a window (final). */
export const ALWAYS_ALERT = ["held", "failed", "login_failed", "written_NOT_verified"];
export const FINAL_ALERT = ["unreachable", "not_reached", "not_attempted"];
export type AlertItem = { key: string; unit: string; what: string; result: string; detail: string; camera_device_id: number };

export function alertItems(results: any[], kind: "camera" | "nvr", final: boolean, alreadySent: Set<string>): AlertItem[] {
  const want = new Set([...ALWAYS_ALERT, ...(final ? FINAL_ALERT : [])]);
  const out: AlertItem[] = [];
  for (const r of results) {
    if (!want.has(String(r?.result))) continue;
    const raw = kind === "nvr" ? r.nvr_id : r.camera_device_id;
    const id = raw === null || raw === undefined ? null : Number(raw);
    const whole = r.channel === null || r.channel === undefined;
    const key = id === null ? `unit:${up(r.unit)}` : kind === "nvr" ? `nvr:${id}/${whole ? "all" : Number(r.channel)}` : `cam:${id}`;
    if (alreadySent.has(key) || out.some((x) => x.key === key)) continue;
    out.push({ key, unit: String(r.unit ?? ""), camera_device_id: id as number,
      what: kind === "nvr" ? (whole ? "NVR (all channels)" : `NVR channel ${r.channel}`) : String(r.camera ?? (id === null ? "unit" : `camera #${id}`)),
      result: String(r.result), detail: String(r.detail ?? "").slice(0, 200) });
  }
  return out.sort((a, b) => a.unit.localeCompare(b.unit) || a.what.localeCompare(b.what));
}

const PLAIN: Record<string, string> = {
  held: "held (a safety check stopped it; nothing written)",
  failed: "failed",
  login_failed: "login refused (not retried)",
  written_NOT_verified: "written, but the camera did not confirm it",
  unreachable: "could not be reached",
  not_reached: "not reached in time",
  not_attempted: "not tried (an earlier camera on the unit refused the login)",
};
const NAMES: Record<PhaseName, string> = {
  apply_christmas: "Christmas holiday schedule ON", restore_christmas: "Christmas holiday schedule OFF (back to normal)",
  apply_newyear: "New Year holiday schedule ON", restore_newyear: "New Year holiday schedule OFF (back to normal)",
};
export type Mail = { to: string[]; cc: string[]; bcc: string[]; subject: string; body: string };

/** One email for the cameras a run could not finish. IT acts on it; James is on Bcc. */
export function alertMail(phase: PhaseName, kind: "camera" | "nvr", items: AlertItem[], it: string, james: string): Mail {
  const lines = [
    `${NAMES[phase]}: ${items.length} ${kind === "nvr" ? "NVR camera" : "camera"}${items.length === 1 ? "" : "s"} need a person.`,
    "",
    phase.startsWith("restore")
      ? "Until each one is checked, it may still be on the 24-hour holiday schedule."
      : "Until each one is checked, it may still be on its normal schedule, not the holiday one.",
    "Check each camera in its own web page. Do not change anything the holiday automation saved.",
    "",
    ...items.map((x) => `- ${x.unit} / ${x.what}: ${PLAIN[x.result] ?? x.result}${x.detail ? `. ${x.detail}` : ""}`),
    "",
    "Sent by the COS holiday schedule automation. Each camera is listed once per phase.",
  ];
  return { to: [it], cc: [], bcc: [james], subject: `[Holiday schedule] ${NAMES[phase]}: ${items.length} need a person`, body: lines.join("\n") };
}
