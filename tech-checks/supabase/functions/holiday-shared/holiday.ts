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

type Row = { unit_key: string; applied_at?: string | null; restored_at?: string | null };
type Choice = { unit_key: string; choice: string };
const up = (s: unknown) => String(s ?? "").trim().toUpperCase();
const time = (s: unknown) => { const t = Date.parse(String(s ?? "")); return Number.isFinite(t) ? t : null; };

/** True when this writer applied the row and has not put it back since. */
export function awaitingRestore(r: Row): boolean {
  const applied = time(r.applied_at);
  if (applied === null) return false;
  const restored = time(r.restored_at);
  return restored === null || restored < applied;
}

/**
 * The saved rows a phase acts on.
 * Apply: rows of units whose CURRENT answer needs this phase (as before).
 * Restore: rows this writer applied and has not put back, whatever the answer says now, so a customer who
 * changes their answer after the apply is never left on 24/7. The one exception: the Christmas restore
 * leaves a unit whose current answer is closed_whole_break, which stays 24/7 until the New Year restore.
 */
export function phaseRows<T extends Row>(phase: PhaseName, rows: T[], choices: Choice[], onlyUnits: string[] | null = null): T[] {
  const p = PHASES[phase];
  const byUnit = new Map<string, string>();
  for (const c of choices) byUnit.set(up(c.unit_key), String(c.choice));
  const keep = (r: T) => !onlyUnits || onlyUnits.map(up).includes(up(r.unit_key));
  if (p.kind === "apply") {
    const wanted = new Set([...byUnit].filter(([, c]) => p.choices.includes(c)).map(([u]) => u));
    return rows.filter((r) => wanted.has(up(r.unit_key)) && keep(r));
  }
  return rows.filter((r) => awaitingRestore(r) && keep(r) &&
    !(phase === "restore_christmas" && byUnit.get(up(r.unit_key)) === "closed_whole_break"));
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
    const id = Number(kind === "nvr" ? r.nvr_id : r.camera_device_id);
    const key = kind === "nvr" ? `nvr:${id}/${Number(r.channel)}` : `cam:${id}`;
    if (alreadySent.has(key) || out.some((x) => x.key === key)) continue;
    out.push({ key, unit: String(r.unit ?? ""), camera_device_id: id,
      what: kind === "nvr" ? `NVR channel ${r.channel}` : String(r.camera ?? `camera #${id}`),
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
