// Isolated shop pilot, not a customer holiday campaign. Pure planning only.
// The caller must obtain fresh identity-verified readings, persist the immutable
// baseline, and independently schedule restoration before permitting live writes.
import * as M from "../cos-match-watchful/match.ts";

export const UNIT = "SOLARSPOTTER 058";
export const PRODUCT = "2300347";
export const PROJECT = "01a231e7-ce52-73f1-b3da-17cf91af2050";
export const NAME = "Solar Spotter 058 Test";
export const ZONE = "America/Chicago";
export const CAMERAS = Object.freeze([
  { id: 39, camera: 2, serial: "210235UCNN324C000636", port: 1500 },
  { id: 38, camera: 3, serial: "210235UCNN324C000501", port: 1600 },
  { id: 37, camera: 4, serial: "210235UCNN324C000632", port: 1700 },
]);
export const ALL_DAY: M.Armed = Object.fromEntries(
  Array.from({length: 7}, (_, d) => [String(d), ["00:00:00-23:59:59"]]),
);
export const NORMAL: M.Armed = Object.fromEntries(
  Array.from({length: 7}, (_, d) => [
    String(d), d === 0 || d === 6 ? ["00:00:00-23:59:59"] :
      ["00:00:00-05:00:00", "21:00:00-23:59:59"],
  ]),
);
export type Page = "intrusionPlan" | "intrusionLink";
export type Snapshot = Record<Page, unknown>;
export type Reading = {
  id: number; unit: string; product: string; placement: string; serial: string;
  model: string; port: number; identityVerified: boolean; readAt: string;
  ruleEnabled: unknown; disarmMode: unknown; settings: Snapshot;
};
export type Site = {
  id: string; name: string; tz: string; mode: string; readAt: string; armed: M.Armed;
};
export type Prepared = {
  camera: number; serial: string; baseline: Snapshot; holiday: Snapshot; readAt: string;
};
function hold(reason: string): never { throw new Error("HOLD: " + reason); }
const fresh = (at: string, now: number) => {
  const age = now - Date.parse(at);
  return Number.isFinite(age) && age >= 0 && age <= 5 * 60_000;
};
const eqWeek = (a: M.Armed, b: M.Armed) => Array.from({ length: 7 }, (_, i) => {
  const l = M.watchfulDay(a, i), r = M.watchfulDay(b, i);
  return l !== null && r !== null && M.sameRanges(l, r);
}).every(Boolean);

/** Require all three exact live readings before even planning an apply. */
export function prepare(site: Site, readings: Reading[], now: number): Prepared[] {
  if (site.id !== PROJECT || site.name !== NAME || site.tz !== ZONE ||
      site.mode !== "Test" || !fresh(site.readAt, now) || !eqWeek(site.armed, NORMAL))
    hold("Watchful identity, test mode, normal week or fresh read could not be verified");
  if (readings.length !== CAMERAS.length ||
      new Set(readings.map(r => r.id)).size !== CAMERAS.length)
    hold("three distinct selected cameras required");
  return CAMERAS.map(expected => {
    const r = readings.find(x => x.id === expected.id);
    if (!r || r.unit !== UNIT || r.product !== PRODUCT || r.placement !== "SHOP" ||
        !r.identityVerified || r.serial !== expected.serial || r.port !== expected.port ||
        r.model !== "ALI-PB50-LUAIS" || !fresh(r.readAt, now))
      hold("camera identity or freshness failed: " + expected.id);
    const p: any = r.settings.intrusionPlan, l = r.settings.intrusionLink;
    if (M.enabled(r.ruleEnabled) !== true || ![0, "0"].includes(r.disarmMode as number | string) ||
        M.enabled(p?.Enabled) !== true || !M.matches("intrusion", p, NORMAL) ||
        !M.outputsMatch(l, NORMAL) || M.warningOn(l, "light") !== true ||
        M.warningOn(l, "sound") !== true)
      hold("normal detection/warnings not completely verified: " + expected.id);
    const hp = M.build("intrusion", p, ALL_DAY), hl = M.buildOutputs(l, ALL_DAY);
    if (!hp.ok || !hl.ok || !M.matches("intrusion", hp.data, ALL_DAY) ||
        !M.outputsMatch(hl.data, ALL_DAY) || M.warningOn(hl.data, "light") !== true ||
        M.warningOn(hl.data, "sound") !== true)
      hold("holiday schedule is unsupported: " + expected.id);
    return {
      camera: expected.id, serial: expected.serial, readAt: r.readAt,
      baseline: structuredClone(r.settings),
      holiday: { intrusionPlan: hp.data, intrusionLink: hl.data },
    };
  });
}

/** The firmware may expand or compact trailing explicitly disabled midnight
 * slots on either side, including days already armed for all 24 hours.
 * Compare every other field and every common slot exactly; never ignore a
 * differing active slot or a changed unrelated action. */
export function warningPaddingEquivalent(left: any, right: any): boolean {
  if (M.same(left, right)) return true;
  if (!Array.isArray(left?.Actions) || !Array.isArray(right?.Actions) ||
      left.Actions.length !== right.Actions.length) return false;
  const a = structuredClone(left), b = structuredClone(right);
  const named = (x: any) => Number(x?.ActID) === 28 ? x.ActParam?.AudioCustomInfo?.Days :
    Number(x?.ActID) === 29 ? x.ActParam?.LightCustomInfo?.LightWeekPlanInfo?.Days : undefined;
  for (let i=0; i<a.Actions.length; i++) {
    if (Number(a.Actions[i]?.ActID) !== Number(b.Actions[i]?.ActID)) return false;
    const ad=named(a.Actions[i]), bd=named(b.Actions[i]);
    if (ad === undefined && bd === undefined) continue;
    if (!Array.isArray(ad) || !Array.isArray(bd) || ad.length !== bd.length) return false;
    for (let j=0; j<ad.length; j++) {
      const x=ad[j], y=bd[j], xx=x?.TimeSectionInfos, yy=y?.TimeSectionInfos;
      if (Number(x?.ID)!==Number(y?.ID) || !Array.isArray(xx)||!Array.isArray(yy) ||
          Number(x.Num)!==xx.length || Number(y.Num)!==yy.length ||
          xx.length<1 || yy.length<1 || xx.length>4 || yy.length>4) return false;
      if (xx.length===yy.length) continue;
      const n=Math.min(xx.length,yy.length), longer=xx.length>yy.length?x:y;
      if (!longer.TimeSectionInfos.slice(n).every((slot:any)=>
        M.enabled(slot.Enabled)===false&&slot.Begin==="24:00:00"&&slot.End==="24:00:00")) return false;
      longer.TimeSectionInfos.length=n;
      longer.Num=typeof longer.Num==="string"?String(n):n;
    }
  }
  return M.same(a,b);
}

/** A normal page must be completely unchanged, not merely have similar hours.
 * Holiday readback may expand or compact only trailing disabled slots. */
export function pageState(plan: Prepared, page: Page, observed: unknown):
    "normal" | "holiday" | "unknown" {
  if (M.same(observed, plan.baseline[page])) return "normal";
  if (page === "intrusionPlan" ? M.same(observed, plan.holiday[page]) :
      (M.outputsMatch(observed, ALL_DAY) && warningPaddingEquivalent(observed, plan.holiday[page]))) return "holiday";
  return "unknown";
}

/** Compare-and-swap: never overwrite an unrelated edit, even while restoring. */
export function mutation(plan: Prepared, page: Page, observed: unknown,
    phase: "apply" | "restore", attempted: boolean) {
  if (!CAMERAS.some(c => c.id === plan.camera && c.serial === plan.serial))
    return { action: "hold" } as const;
  const state = pageState(plan, page, observed);
  if (state === "unknown") return { action: "hold" } as const;
  if (phase === "apply") {
    if (state === "holiday") return attempted ? { action: "verified" } as const : { action: "hold" } as const;
    return { action: "write", expected: observed, data: plan.holiday[page] } as const;
  }
  if (state === "normal") return { action: "verified" } as const;
  if (!attempted) return { action: "hold" } as const;
  return { action: "write", expected: observed, data: plan.baseline[page] } as const;
}

/** No apply outside the approved window. Once any write was attempted,
 * restoration remains due indefinitely, even after the original end time. */
export function due(now: number, start: number, end: number, failed: boolean, attempted: boolean) {
  if (![now, start, end].every(Number.isFinite) || end <= start || end - start > 60 * 60_000)
    return attempted ? "restore" : "hold";
  if (failed || now >= end) return attempted ? "restore" : "hold";
  if (now < start) return attempted ? "restore" : "wait";
  // Do not begin new apply work late in the window. If already applied,
  // remain in holiday mode until the approved end (unless a failure occurs).
  if (end - now < 5 * 60_000) return attempted ? "wait" : "hold";
  return "apply";
}
