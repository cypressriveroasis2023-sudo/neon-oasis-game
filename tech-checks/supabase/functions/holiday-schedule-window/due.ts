// When a camera writer may act on a unit (29 Dec 2026). The put-back is due from 30 minutes before the
// window's end; the 24-hour switch is due from 30 minutes before the start and now stops 30 minutes before
// the end, so the two never overlap. Before, both were due in the last half hour and the custom-window job
// (which fires both every 30 minutes) switched restored cameras back to 24 hours until its next run.
export const LEAD_MS = 30 * 60_000;
export function applyDue(now: number, startMs: number, endMs: number): boolean {
  return now >= startMs - LEAD_MS && now < endMs - LEAD_MS;
}
export function restoreDue(now: number, endMs: number): boolean {
  return now >= endMs - LEAD_MS;
}
