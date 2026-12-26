// Pure rules for holiday-run-report (v13).

/** Which holiday_site_windows column holds a site's own time for each phase. */
export const WIN_COL: Record<string, string> = {
  apply_christmas: "christmas_start_local",
  restore_christmas: "christmas_end_local",
  apply_newyear: "newyear_start_local",
  restore_newyear: "newyear_end_local",
};

/** "2026-12-28T06:00:00" Central wall time -> epoch ms. Dec / Jan are CST (UTC-6). */
export function centralMs(local: unknown): number | null {
  const s = String(local ?? "");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) return null;
  const ms = Date.parse(`${s.length === 16 ? s + ":00" : s}-06:00`);
  return Number.isFinite(ms) ? ms : null;
}

/** A not-done camera waits for the customer's own time only while that time is still ahead. */
export const ownLater = (ownMs: number | undefined, now: number) => typeof ownMs === "number" && ownMs > now;
