// 2026-12-29, James: "A". Once a site's holiday is over, its cameras go back to the Watchful schedule COS read
// this morning (cron job 45 saves every Watchful site's regular schedule in app_private.sched_watchful; read
// through public.holiday_watchful_now_v1). While the holiday runs, the copy saved before it stays in use, so COS
// never copies back its own holiday entries. Anything doubtful keeps the saved copy.
// The same file is in holiday-schedule-window and holiday-nvr-window; change both.

export type DailyRow = {
  site_label: string;
  armed_by_day: unknown;
  read_at: string;
  holiday_over: boolean | null;
};

export const DAILY_MAX_AGE_MS = 36 * 3600_000;
const SEG = /^\d{2}:\d{2}:\d{2}-\d{2}:\d{2}:\d{2}$/;

/** A Watchful week as COS saves it: days "0".."6", each a list of "HH:MM:SS-HH:MM:SS". */
export function goodWeek(v: unknown): v is Record<string, string[]> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const keys = Object.keys(v as object);
  if (!keys.length || keys.some((k) => !/^[0-6]$/.test(k))) return false;
  return keys.every((k) => {
    const segs = (v as Record<string, unknown>)[k];
    return Array.isArray(segs) && segs.every((s) => typeof s === "string" && SEG.test(s));
  });
}

/**
 * Lays this morning's Watchful schedule over the saved copy, for sites whose holiday is over only.
 * Returns the sites that now use it. A missing answer (the database piece not there yet) changes nothing.
 */
export function useDaily(saved: Map<string, any>, daily: DailyRow[] | null | undefined, now: number): string[] {
  const used: string[] = [];
  for (const d of Array.isArray(daily) ? daily : []) {
    if (!d || d.holiday_over !== true || !goodWeek(d.armed_by_day)) continue;
    const at = Date.parse(String(d.read_at));
    if (!Number.isFinite(at) || at > now + 60_000 || now - at > DAILY_MAX_AGE_MS) continue;
    const site = String(d.site_label);
    if (!site) continue;
    saved.set(site, { ...(saved.get(site) ?? {}), site_label: site, armed_by_day: d.armed_by_day, captured_at: d.read_at, source: "daily" });
    used.push(site);
  }
  return used;
}

/** "daily" when the site uses this morning's Watchful read, else "saved". */
export function sourceOf(sc: any): "daily" | "saved" {
  return sc?.source === "daily" ? "daily" : "saved";
}
