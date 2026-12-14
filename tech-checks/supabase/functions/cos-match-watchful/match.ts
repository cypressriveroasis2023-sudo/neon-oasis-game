// Rules for "Match Watchful" (pure; tested in match_test.mjs).
// James, 14 Dec 2026: "Make a thing where all I have to do is press a button on cos in the camera to fix the schedule to
// match with watchful including the lights and sounds".
//
// Watchful keeps a site's armed times per day, Sunday first ("0" = Sunday, "HH:MM:SS-HH:MM:SS", end 23:59:59 = midnight).
// An Alibi camera keeps two week schedules that matter here, Monday first (day 1 = Monday ... 7 = Sunday):
//   - the intrusion schedule (Channels/0/Smart/IntrusionDetection/WeekPlan): when intrusion detects. Target = armed time.
//   - the white light and voice warning schedules that intrusion sets off (Channels/0/Smart/IntrusionDetection/
//     LinkageActions, actions 29 and 28, own week plans when TimeMode is 0). Target = armed time too, so the lights and
//     sounds can only go off while Watchful is armed. The camera's disarm schedule (ShieldLinkage) is only read: on
//     Helios 012 it is off (Mode 0), and COS leaves it alone.
// Each camera day has a fixed number of slots; unused slots read 24:00:00-24:00:00. A day needing more slots than the
// camera has is not changed (held), never cut short.

export type Armed = Record<string, string[]>;
export type Range = [number, number]; // seconds from midnight, end exclusive, 86400 = midnight
export const UNUSED = '24:00:00';
const DAY_S = 86400;

export function toSec(t: unknown): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(t ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]), s = Number(m[3] ?? 0);
  if (h > 24 || mi > 59 || s > 59) return null;
  const v = h * 3600 + mi * 60 + s;
  if (v > DAY_S) return null;
  return v === DAY_S - 1 ? DAY_S : v; // 23:59:59 means "to midnight"
}
export function fmt(sec: number): string {
  if (sec >= DAY_S) return '23:59:59';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return [h, m, s].map(n => String(n).padStart(2, '0')).join(':');
}
/** Sorted, merged, non-empty ranges. */
export function merge(list: Range[]): Range[] {
  const l = list.filter(([a, b]) => b > a).map(([a, b]) => [Math.max(0, a), Math.min(DAY_S, b)] as Range).sort((x, y) => x[0] - y[0]);
  const out: Range[] = [];
  for (const r of l) { const last = out[out.length - 1]; if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else out.push([r[0], r[1]]); }
  return out;
}
export function complement(list: Range[]): Range[] {
  const out: Range[] = []; let at = 0;
  for (const [a, b] of merge(list)) { if (a > at) out.push([at, a]); at = Math.max(at, b); }
  if (at < DAY_S) out.push([at, DAY_S]);
  return out;
}
/** Watchful's armed ranges for one Watchful day ("0" = Sunday). null when the day cannot be read. */
export function watchfulDay(armed: Armed, wday: number): Range[] | null {
  const list = armed?.[String(wday)];
  if (!Array.isArray(list)) return null;
  const out: Range[] = [];
  for (const seg of list) {
    const [a, b] = String(seg).split('-'); const x = toSec(a), y = toSec(b);
    if (x === null || y === null) return null;
    out.push([x, y]);
  }
  return merge(out);
}
/** Camera day id (1 = Monday ... 7 = Sunday) -> Watchful day (0 = Sunday). */
export const wdayOf = (camId: number) => camId === 7 ? 0 : camId;
const used = (s: any) => s && s.Begin !== UNUSED && toSec(s.Begin) !== null && toSec(s.End) !== null && (toSec(s.End)! > toSec(s.Begin)!) && s.Enabled !== 0;
export function camDay(slots: any[]): Range[] {
  return merge((Array.isArray(slots) ? slots : []).filter(used).map(s => [toSec(s.Begin)!, toSec(s.End)!] as Range));
}
export const sameRanges = (a: Range[], b: Range[]) => JSON.stringify(merge(a)) === JSON.stringify(merge(b));
export const rangeText = (l: Range[]) => !l.length ? 'off' : (l.length === 1 && l[0][0] === 0 && l[0][1] === DAY_S) ? 'all day' : l.map(([a, b]) => fmt(a).slice(0, 5) + '–' + (b >= DAY_S ? '24:00' : fmt(b).slice(0, 5))).join(', ');

export type Plan = { days: any[]; listKey: string };
/** Where the week sits on each page: intrusion WeekPlan {Days:[{ID,TimeSectionInfos}]}, disarm
 *  {ShieldWeekPlanInfo:{ShieldDayPlanList:[{ID,ShieldTimeSectionList}]}}. */
export function planOf(page: 'intrusion' | 'disarm', data: any): Plan | null {
  if (page === 'intrusion') return Array.isArray(data?.Days) ? { days: data.Days, listKey: 'TimeSectionInfos' } : null;
  const d = data?.ShieldWeekPlanInfo?.ShieldDayPlanList;
  return Array.isArray(d) ? { days: d, listKey: 'ShieldTimeSectionList' } : null;
}

export type Built = { ok: true; data: any; changed: boolean; days: { day: number; now: Range[]; want: Range[] }[] } | { ok: false; why: string };
/** The page with its week set to want(watchfulDay) on every day. The shape is kept exactly: same days, same slot count,
 *  only Begin / End (and a slot's own Enabled, where it has one) change. */
export function build(page: 'intrusion' | 'disarm', current: any, armed: Armed): Built {
  const data = JSON.parse(JSON.stringify(current ?? null));
  const p = planOf(page, data);
  if (!p) return { ok: false, why: 'the camera has no week schedule on this page' };
  const ids = p.days.map(d => Number(d?.ID)).sort((a, b) => a - b);
  if (ids.length !== 7 || ids.join() !== '1,2,3,4,5,6,7') return { ok: false, why: 'the camera week is not Monday to Sunday (days ' + ids.join(',') + ')' };
  const days: { day: number; now: Range[]; want: Range[] }[] = [];
  let changed = false;
  for (const d of p.days) {
    const slots = d[p.listKey];
    if (!Array.isArray(slots) || !slots.length) return { ok: false, why: 'day ' + d.ID + ' has no time slots' };
    const a = watchfulDay(armed, wdayOf(Number(d.ID)));
    if (!a) return { ok: false, why: 'Watchful has no readable times for day ' + d.ID };
    const want = page === 'intrusion' ? a : complement(a);
    if (want.length > slots.length) return { ok: false, why: 'Watchful has ' + want.length + ' blocks on one day and the camera takes ' + slots.length };
    const now = camDay(slots);
    days.push({ day: Number(d.ID), now, want });
    if (sameRanges(now, want)) continue;
    changed = true;
    slots.forEach((s: any, i: number) => {
      const r = want[i];
      s.Begin = r ? fmt(r[0]) : UNUSED; s.End = r ? fmt(r[1]) : UNUSED;
      if ('Enabled' in s) s.Enabled = r ? 1 : 0;
    });
  }
  return { ok: true, data: changed ? data : current, changed, days };
}
/** Does the page read back with Watchful's times on every day? */
export function matches(page: 'intrusion' | 'disarm', data: any, armed: Armed): boolean {
  const p = planOf(page, data); if (!p) return false;
  return p.days.length === 7 && p.days.every(d => {
    const a = watchfulDay(armed, wdayOf(Number(d.ID))); if (!a) return false;
    return sameRanges(camDay(d[p.listKey]), page === 'intrusion' ? a : complement(a));
  });
}
/** A plain line per day, Monday first, for the card. */
export const DAY_NAME: Record<number, string> = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat', 7: 'Sun' };
export function weekLines(armed: Armed): string[] {
  return [1, 2, 3, 4, 5, 6, 7].map(d => DAY_NAME[d] + ' ' + rangeText(watchfulDay(armed, wdayOf(d)) ?? []));
}
/** The light (29) and voice (28) actions that carry their own week plan. */
export const SCHED_ACTS: Record<number, 'light' | 'sound'> = { 29: 'light', 28: 'sound' };
export const OUT_SLOTS = 4;
export function outputDays(act: any): any[] | null {
  const p = act?.ActParam, id = Number(act?.ActID);
  if (id === 28) return Array.isArray(p?.AudioCustomInfo?.Days) ? p.AudioCustomInfo.Days : null;
  if (id === 29) return Array.isArray(p?.LightCustomInfo?.LightWeekPlanInfo?.Days) ? p.LightCustomInfo.LightWeekPlanInfo.Days : null;
  return null;
}
export type OutAct = { act: 'light' | 'sound'; on: boolean; mode: number; days: { day: number; now: Range[]; want: Range[] }[] };
export type BuiltOut = { ok: true; data: any; changed: boolean; acts: OutAct[] } | { ok: false; why: string };
/** Intrusion's LinkageActions with the light and voice schedules set to Watchful's armed time on every day, and set to
 *  follow that schedule (TimeMode 0). Nothing else in the page changes: the actions stay switched on or off as they were,
 *  and each new time block copies the camera's own first block (volume, sound file, warn count). */
export function buildOutputs(current: any, armed: Armed): BuiltOut {
  const data = JSON.parse(JSON.stringify(current ?? null));
  const acts = Array.isArray(data?.Actions) ? data.Actions : null;
  if (!acts) return { ok: false, why: 'the camera did not show what intrusion sets off' };
  const out: OutAct[] = []; let changed = false;
  for (const a of acts) {
    const kind = SCHED_ACTS[Number(a?.ActID)]; if (!kind) continue;
    const days = outputDays(a);
    if (!days) return { ok: false, why: 'the camera ' + kind + ' schedule is not in the shape COS knows' };
    const ids = days.map((d: any) => Number(d?.ID)).sort((x: number, y: number) => x - y);
    if (ids.join() !== '1,2,3,4,5,6,7') return { ok: false, why: 'the camera ' + kind + ' week is not Monday to Sunday' };
    const info: OutAct = { act: kind, on: Number(a.Enabled) === 1, mode: Number(a.ActParam.TimeMode ?? 0), days: [] };
    if (info.mode !== 0) { a.ActParam.TimeMode = 0; changed = true; }
    for (const d of days) {
      const secs = Array.isArray(d.TimeSectionInfos) ? d.TimeSectionInfos : [];
      const want = watchfulDay(armed, wdayOf(Number(d.ID)));
      if (!want) return { ok: false, why: 'Watchful has no readable times for day ' + d.ID };
      if (want.length > OUT_SLOTS) return { ok: false, why: 'Watchful has ' + want.length + ' blocks on one day and the camera ' + kind + ' schedule takes ' + OUT_SLOTS };
      const now = camDay(secs);
      info.days.push({ day: Number(d.ID), now, want });
      if (sameRanges(now, want)) continue;
      changed = true;
      const tpl = secs[0] ?? {};
      const mk = (r: Range, en: number) => { const x = JSON.parse(JSON.stringify(tpl)); x.Enabled = en; x.Begin = fmt(r[0]); x.End = fmt(r[1]); return x; };
      d.TimeSectionInfos = want.length ? want.map(r => mk(r, 1)) : [mk([0, DAY_S], 0)];
      d.Num = d.TimeSectionInfos.length;
    }
    out.push(info);
  }
  return { ok: true, data: changed ? data : current, changed, acts: out };
}
export function outputsMatch(data: any, armed: Armed): boolean {
  const acts = Array.isArray(data?.Actions) ? data.Actions : null; if (!acts) return false;
  return acts.filter((a: any) => SCHED_ACTS[Number(a?.ActID)]).every((a: any) => {
    const days = outputDays(a);
    return Number(a.ActParam?.TimeMode ?? 0) === 0 && !!days && days.length === 7 && days.every((d: any) => {
      const w = watchfulDay(armed, wdayOf(Number(d.ID))); return !!w && sameRanges(camDay(d.TimeSectionInfos), w);
    });
  });
}
/** The older intrusion page that the nightly schedule check reads (Day ID 0 = Sunday). The camera keeps it in step. */
export function legacyMatches(data: any, armed: Armed): boolean {
  const days = Array.isArray(data?.Day) ? data.Day : null; if (!days || days.length !== 7) return false;
  return days.every((d: any) => { const w = watchfulDay(armed, Number(d.ID)); return !!w && sameRanges(camDay(d.TimeSection), w); });
}
/** Intrusion's light (25 / 29) and voice (24 / 28) actions: switched on or not, as the camera has them. */
export function alarmOutputs(link: any): { light: boolean | null; sound: boolean | null } {
  const acts = Array.isArray(link?.Actions) ? link.Actions : null;
  if (!acts) return { light: null, sound: null };
  const on = (ids: number[]) => { const l = acts.filter((a: any) => ids.includes(Number(a?.ActID))); return l.length ? l.some((a: any) => Number(a?.Enabled) === 1) : null; };
  return { light: on([25, 29]), sound: on([24, 28]) };
}
/** Same value, whatever the key order. What COS saves comes back from the database with its keys sorted. */
const canon = (v: unknown): unknown => Array.isArray(v) ? v.map(canon)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map(k => [k, canon((v as any)[k])])) : v;
export const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
/** value with its keys in the camera's own order (taken from tpl, what the camera shows now), for writing it back. */
export function orderLike(tpl: any, v: any): any {
  if (Array.isArray(v)) return v.map((x, i) => orderLike(Array.isArray(tpl) ? (tpl[i] ?? tpl[0]) : undefined, x));
  if (!v || typeof v !== 'object') return v;
  const t = tpl && typeof tpl === 'object' && !Array.isArray(tpl) ? tpl : {};
  const keys = [...Object.keys(t).filter(k => k in v), ...Object.keys(v).filter(k => !(k in t))];
  return Object.fromEntries(keys.map(k => [k, orderLike(t[k], v[k])]));
}
