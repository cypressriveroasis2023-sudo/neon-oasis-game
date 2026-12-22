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
    if (typeof seg !== 'string' || seg.split('-').length !== 2) return null;
    const [a, b] = seg.split('-'); const x = toSec(a), y = toSec(b);
    // Watchful gives separate ranges for each day. A reversed/empty range is not evidence of an off day.
    if (x === null || y === null || y <= x) return null;
    out.push([x, y]);
  }
  return merge(out);
}
/** Camera day id (1 = Monday ... 7 = Sunday) -> Watchful day (0 = Sunday). */
export const wdayOf = (camId: number) => camId === 7 ? 0 : camId;
/** Camera firmware uses numeric flags; some responses use booleans or the equivalent strings. Unknown is not on. */
export const enabled = (v: unknown): boolean | null => v === 1 || v === true || v === '1' ? true
  : v === 0 || v === false || v === '0' ? false : null;
const has = (v: any, k: string) => !!v && Object.prototype.hasOwnProperty.call(v, k);
const slotOn = (s: any) => has(s, 'Enabled') ? enabled(s.Enabled) : true;
const flagLike = (v: unknown, on: boolean) => typeof v === 'boolean' ? on : typeof v === 'string' ? (on ? '1' : '0') : (on ? 1 : 0);
const used = (s: any) => s && s.Begin !== UNUSED && toSec(s.Begin) !== null && toSec(s.End) !== null && (toSec(s.End)! > toSec(s.Begin)!) && slotOn(s) === true;
/** Both builders and readback checks require the complete, unique week. Seven copies of Monday are not a week. */
export function validWeek(days: unknown, first = 1): days is any[] {
  return Array.isArray(days) && days.length === 7 && days.every(d => typeof d?.ID === 'number' && Number.isInteger(d.ID) || typeof d?.ID === 'string' && /^[0-7]$/.test(d.ID))
    && days.map(d => Number(d.ID)).sort((a, b) => a - b).every((id, i) => id === first + i);
}
export function validSlots(slots: unknown): slots is any[] {
  return Array.isArray(slots) && slots.length > 0 && slots.every(s => {
    if (!s || typeof s !== 'object' || slotOn(s) === null) return false;
    const b = toSec(s.Begin), e = toSec(s.End);
    return b !== null && e !== null && (e >= b) && (b < DAY_S || s.Begin === UNUSED && s.End === UNUSED);
  });
}
const countMatches = (v: any, key: string, n: number): boolean => !has(v, key)
  || (typeof v[key] === 'number' && Number.isInteger(v[key]) || typeof v[key] === 'string' && /^\d+$/.test(v[key])) && Number(v[key]) === n;
const dayOn = (d: any) => has(d, 'Enabled') ? enabled(d.Enabled) : true;
const validDay = (d: any, listKey: string, countKey = 'Num') => !!d && validSlots(d[listKey]) && countMatches(d, countKey, d[listKey].length) && dayOn(d) !== null;
const dayRanges = (d: any, listKey: string): Range[] => dayOn(d) === false ? [] : camDay(d[listKey]);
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
  if (!validWeek(p.days)) return { ok: false, why: 'the camera week is not a complete, unique Monday to Sunday week' };
  if (page === 'intrusion' && !countMatches(data, 'Num', p.days.length)) return { ok: false, why: 'the camera week count does not match the days it reported' };
  const days: { day: number; now: Range[]; want: Range[] }[] = [];
  let changed = false;
  for (const d of p.days) {
    const slots = d[p.listKey];
    if (!validDay(d, p.listKey)) return { ok: false, why: 'day ' + d.ID + ' has unreadable time slots, counts or enabled flags' };
    const a = watchfulDay(armed, wdayOf(Number(d.ID)));
    if (!a) return { ok: false, why: 'Watchful has no readable times for day ' + d.ID };
    const want = page === 'intrusion' ? a : complement(a);
    if (dayOn(d) === false && want.length) return { ok: false, why: 'day ' + d.ID + ' is switched off; review that day’s switch before adding armed times' };
    if (want.length > slots.length) return { ok: false, why: 'Watchful has ' + want.length + ' blocks on one day and the camera takes ' + slots.length };
    const now = dayRanges(d, p.listKey);
    days.push({ day: Number(d.ID), now, want });
    if (sameRanges(now, want)) continue;
    changed = true;
    slots.forEach((s: any, i: number) => {
      const r = want[i];
      s.Begin = r ? fmt(r[0]) : UNUSED; s.End = r ? fmt(r[1]) : UNUSED;
      if ('Enabled' in s) s.Enabled = flagLike(s.Enabled, !!r);
    });
  }
  return { ok: true, data: changed ? data : current, changed, days };
}
/** Does the page read back with Watchful's times on every day? */
export function matches(page: 'intrusion' | 'disarm', data: any, armed: Armed): boolean {
  const p = planOf(page, data); if (!p) return false;
  // This checks times only. The endpoint reports the root detection switch separately and never turns it on.
  return validWeek(p.days) && (page !== 'intrusion' || countMatches(data, 'Num', p.days.length)) && p.days.every(d => {
    const a = watchfulDay(armed, wdayOf(Number(d.ID))); if (!a) return false;
    return validDay(d, p.listKey) && sameRanges(dayRanges(d, p.listKey), page === 'intrusion' ? a : complement(a));
  });
}
/** Actual native coverage for the card; malformed counts or unknown flags are not shown as verified times. */
export function readIntrusionDays(data: any): { day: number; now: Range[] }[] | null {
  const p = planOf('intrusion', data);
  if (!p || !validWeek(p.days) || !countMatches(data, 'Num', p.days.length) || p.days.some(d => !validDay(d, p.listKey))) return null;
  return [...p.days].sort((a, b) => Number(a.ID) - Number(b.ID)).map(d => ({ day: Number(d.ID), now: dayRanges(d, p.listKey) }));
}
/** A plain line per day, Monday first, for the card. */
export const DAY_NAME: Record<number, string> = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat', 7: 'Sun' };
export function weekLines(armed: Armed): string[] {
  return [1, 2, 3, 4, 5, 6, 7].map(d => DAY_NAME[d] + ' ' + rangeText(watchfulDay(armed, wdayOf(d)) ?? []));
}
/** The light (29) and voice (28) actions that carry their own week plan. */
export const SCHED_ACTS: Record<number, 'light' | 'sound'> = { 29: 'light', 28: 'sound' };
type Warning = 'light' | 'sound';
const WARNINGS = ['light', 'sound'] as const;
const WARNING_IDS = { light: [25, 29], sound: [24, 28] } as const;
// Exact manufacturer SKUs only. Sources in docs/db-changes/20261215_watchful_warnings.md.
// A microphone, talkback, IR or a lamp for night vision is not a warning capability.
const DETERRENCE = new Set([
  'ALI-PB40-UAIS-D', 'ALI-PB81-AI', 'ALI-PB81-AI-D', 'ALI-PB50-LUAIS', 'ALI-PB50-LUAIS-D',
  'ALI-PT80-LUAIS', 'ALI-PT80-LUAIS-D', 'ALI-PB80-LUAIS', 'ALI-PB80-LUAIS-D', 'ALI-PT50-LUAIS-D',
]);
const NO_DETERRENCE = new Set(['ALI-FB41-LUA-D', 'ALI-FB81-LUA-D']);
const DUAL_LENS_PTZ = 'ALI-PZ40-UZAI-D';
const warningActions = (link: any, kind: Warning): any[] => (Array.isArray(link?.Actions) ? link.Actions : [])
  .filter((a: any) => WARNING_IDS[kind].some(id => Number(a?.ActID) === id));
/** Every exposed switch for this warning must agree, including nested flags on older cameras. */
export function warningOn(link: any, kind: Warning): boolean | null {
  const actions = warningActions(link, kind);
  if (!actions.some(a => SCHED_ACTS[Number(a.ActID)] === kind) ||
      new Set(actions.map(a => Number(a.ActID))).size !== actions.length) return null;
  const flags = actions.flatMap(a => [enabled(a.Enabled), ...(has(a.ActParam, 'Enabled') ? [enabled(a.ActParam.Enabled)] : [])]);
  return flags.includes(null) ? null : flags.every(Boolean);
}

type WarningMatch = { ok: false; why: string } | {
  ok: true; data: any; activate: Warning[]; missing: Warning[]; unsupported: Warning[];
};
/** Construct the weekly plan first. Only a supported, verified plan can turn on its corresponding switches. */
export function buildWarningMatch(current: any, armed: Armed, stored: string, observed: unknown, caps: any): WarningMatch {
  const model = typeof observed === 'string' ? observed.trim().toUpperCase() : '';
  if (!model || model !== String(stored).trim().toUpperCase())
    return { ok: false, why: 'the camera model could not be matched to COS' };
  if (!Array.isArray(current?.Actions) || !countMatches(current, 'Num', current.Actions.length))
    return { ok: false, why: 'the camera action count or list is unreadable' };
  const missing: Warning[] = [], unsupported: Warning[] = [], activate: Warning[] = [];
  for (const kind of WARNINGS) {
    const flag = kind === 'light' ? 'IsSupportedLightAlarm' : 'IsSupportedAudioAlarm';
    const live = enabled(caps?.[flag]);
    const actions = warningActions(current, kind);
    const plan = actions.some(a => SCHED_ACTS[Number(a.ActID)] === kind);
    const known = DETERRENCE.has(model) || (model === DUAL_LENS_PTZ && kind === 'sound' && plan)
      ? true : NO_DETERRENCE.has(model) ? false : null;
    if ((has(caps, flag) && live === null) || (known !== null && live !== null && known !== live))
      return { ok: false, why: 'the ' + kind + ' capability is unclear or conflicts with the reported model' };
    const supported = live ?? known;
    if (!plan) {
      // This dual-lens PTZ can report a disabled light control (25) alongside
      // scheduled sound (28) without a scheduled warning light (29). Its IR
      // illuminator is not a warning schedule. Never infer this from a name,
      // an incomplete action list or a missing week on a dual-warning model.
      const idle = actions.length === 0 || (actions.length === 1 && enabled(actions[0].Enabled) === false
        && (!has(actions[0], 'ActParam') || enabled(actions[0].ActParam?.Enabled) === false));
      const soundOnly = model === DUAL_LENS_PTZ && kind === 'light' && live === null
        && has(current, 'Num') && current.Actions.every((a: any) => /^\d+$/.test(String(a?.ActID)))
        && current.Actions.some((a: any) => Number(a.ActID) === 28);
      if (idle && (supported === false || soundOnly)) unsupported.push(kind);
      else missing.push(kind);
      continue;
    }
    if (supported !== true) return { ok: false, why: 'the ' + kind + ' warning plan does not have verified model support' };
    const on = warningOn(current, kind);
    if (on === null) return { ok: false, why: 'the ' + kind + ' warning switches are duplicated or unreadable' };
    if (!on) activate.push(kind);
  }
  if (unsupported.length === 2) return { ok: true, data: current, activate, missing, unsupported };
  const b = buildOutputs(current, armed);
  if (!b.ok) return b;
  // A completely disarmed week must never cause a dormant output to be switched on.
  if (!b.acts.some(a => a.days.some(d => d.want.length))) activate.length = 0;
  const data = activate.length ? structuredClone(b.data) : b.data;
  for (const kind of activate) for (const a of warningActions(data, kind)) {
    a.Enabled = flagLike(a.Enabled, true);
    if (has(a.ActParam, 'Enabled')) a.ActParam.Enabled = flagLike(a.ActParam.Enabled, true);
  }
  return { ok: true, data, activate, missing, unsupported };
}
export const OUT_SLOTS = 4;
function outputWeek(act: any): any {
  const p = act?.ActParam, id = Number(act?.ActID);
  return id === 28 ? p?.AudioCustomInfo : id === 29 ? p?.LightCustomInfo?.LightWeekPlanInfo : null;
}
export function outputDays(act: any): any[] | null {
  const d = outputWeek(act)?.Days;
  return Array.isArray(d) ? d : null;
}
export type OutAct = { act: 'light' | 'sound'; on: boolean; mode: number; days: { day: number; now: Range[]; want: Range[] }[] };
export type BuiltOut = { ok: true; data: any; changed: boolean; acts: OutAct[] } | { ok: false; why: string };
/** Read each available plan independently. A missing light plan must not hide a readable sound plan in the review. */
export function readOutputPlans(current: any, armed: Armed): OutAct[] {
  const actions = Array.isArray(current?.Actions) ? current.Actions : [];
  const out: OutAct[] = [];
  for (const id of [29, 28]) {
    const found = actions.filter((a: any) => Number(a?.ActID) === id);
    if (found.length !== 1) continue;
    const a = found[0], days = outputDays(a), on = enabled(a.Enabled), mode = a.ActParam?.TimeMode;
    if (!validWeek(days) || on === null || ![0, 1, '0', '1'].includes(mode) || !countMatches(outputWeek(a), 'Num', days.length) || days.some(d => !validDay(d, 'TimeSectionInfos'))) continue;
    out.push({ act: SCHED_ACTS[id], on, mode: Number(mode), days: [...days].sort((a, b) => Number(a.ID) - Number(b.ID)).map(d => ({
      day: Number(d.ID), now: dayRanges(d, 'TimeSectionInfos'), want: watchfulDay(armed, wdayOf(Number(d.ID))) ?? [],
    })) });
  }
  return out;
}
/** Intrusion's LinkageActions with the light and voice schedules set to Watchful's armed time on every day, and set to
 *  follow that schedule (TimeMode 0). Nothing else in the page changes: the actions stay switched on or off as they were,
 *  and new blocks reuse only an unambiguous existing sound/light setting. Different per-period settings need review. */
export function buildOutputs(current: any, armed: Armed): BuiltOut {
  const data = JSON.parse(JSON.stringify(current ?? null));
  const acts = Array.isArray(data?.Actions) ? data.Actions : null;
  if (!acts) return { ok: false, why: 'the camera did not show what intrusion sets off' };
  const scheduled = acts.filter((a: any) => SCHED_ACTS[Number(a?.ActID)]);
  // A camera may support just one warning week. Never synthesize an absent action or infer a plan from a switch.
  if (!scheduled.length) return { ok: false, why: 'no independent light or sound warning week plan was reported' };
  if (new Set(scheduled.map((a: any) => Number(a.ActID))).size !== scheduled.length)
    return { ok: false, why: 'the camera reported duplicate light or sound schedule actions; their behavior is unverified' };
  if (!countMatches(data, 'Num', acts.length)) return { ok: false, why: 'the camera’s action count does not match what it reported' };
  const out: OutAct[] = []; let changed = false;
  for (const a of acts) {
    const kind = SCHED_ACTS[Number(a?.ActID)]; if (!kind) continue;
    const days = outputDays(a);
    if (!days) return { ok: false, why: 'the camera ' + kind + ' schedule is not in the shape COS knows' };
    if (!validWeek(days)) return { ok: false, why: 'the camera ' + kind + ' week is not a complete, unique Monday to Sunday week' };
    if (!countMatches(outputWeek(a), 'Num', days.length)) return { ok: false, why: 'the camera ' + kind + ' week count does not match its reported days' };
    const mode = a.ActParam?.TimeMode, on = enabled(a.Enabled);
    if (![0, 1, '0', '1'].includes(mode) || on === null) return { ok: false, why: 'the camera ' + kind + ' schedule mode or switch could not be read' };
    const info: OutAct = { act: kind, on, mode: Number(mode), days: [] };
    if (info.mode !== 0) { a.ActParam.TimeMode = typeof mode === 'string' ? '0' : 0; changed = true; }
    for (const d of days) {
      const secs: any[] = d.TimeSectionInfos;
      if (!validDay(d, 'TimeSectionInfos') || secs.length > OUT_SLOTS || secs.some(s => !has(s, 'Enabled')))
        return { ok: false, why: 'the camera ' + kind + ' time slots or enabled flags could not be read for day ' + d.ID };
      const want = watchfulDay(armed, wdayOf(Number(d.ID)));
      if (!want) return { ok: false, why: 'Watchful has no readable times for day ' + d.ID };
      if (dayOn(d) === false && want.length) return { ok: false, why: 'the camera ' + kind + ' plan is switched off for day ' + d.ID + '; review that day’s switch first' };
      if (want.length > OUT_SLOTS) return { ok: false, why: 'Watchful has ' + want.length + ' blocks on one day and the camera ' + kind + ' schedule takes ' + OUT_SLOTS };
      const now = dayRanges(d, 'TimeSectionInfos');
      info.days.push({ day: Number(d.ID), now, want });
      if (sameRanges(now, want)) continue;
      changed = true;
      // Disabled/sentinel slots may retain factory defaults unrelated to the current warning.
      // Use the same populated, enabled periods that establish the observed coverage.
      // With no active period, every stored candidate must still agree before choosing a default.
      const active = secs.filter(used);
      const templates = active.length ? active : secs;
      const tpl = templates[0];
      const settings = (s: any) => Object.fromEntries(Object.entries(s).filter(([k]) => !['Begin', 'End', 'Enabled'].includes(k)));
      if (templates.some(s => !same(settings(s), settings(tpl))))
        return { ok: false, why: 'the camera ' + kind + ' uses different settings in its time periods on day ' + d.ID + '; review those settings before changing the times' };
      const mk = (r: Range, en: number) => { const x = JSON.parse(JSON.stringify(tpl)); x.Enabled = flagLike(tpl.Enabled, en === 1); x.Begin = fmt(r[0]); x.End = fmt(r[1]); return x; };
      d.TimeSectionInfos = want.length ? want.map(r => mk(r, 1)) : [mk([0, DAY_S], 0)];
      d.Num = d.TimeSectionInfos.length;
    }
    out.push(info);
  }
  return { ok: true, data: changed ? data : current, changed, acts: out };
}
/** Native firmware may compact or expand trailing unused warning slots.
 * Never ignore active periods, changed actions, or unrelated settings.
 * The exact saved baseline is still required for restoration. */
export function warningPaddingEquivalent(left: any, right: any): boolean {
  if (same(left, right)) return true;
  if (!Array.isArray(left?.Actions) || !Array.isArray(right?.Actions) ||
      left.Actions.length !== right.Actions.length) return false;
  const a = structuredClone(left), b = structuredClone(right);
  for (let i = 0; i < a.Actions.length; i++) {
    if (Number(a.Actions[i]?.ActID) !== Number(b.Actions[i]?.ActID)) return false;
    const ad = outputDays(a.Actions[i]), bd = outputDays(b.Actions[i]);
    if (!ad && !bd) continue;
    if (!Array.isArray(ad) || !Array.isArray(bd) || ad.length !== bd.length) return false;
    for (let j = 0; j < ad.length; j++) {
      const x = ad[j], y = bd[j], xx = x?.TimeSectionInfos, yy = y?.TimeSectionInfos;
      if (Number(x?.ID) !== Number(y?.ID) || !Array.isArray(xx) || !Array.isArray(yy) ||
          Number(x.Num) !== xx.length || Number(y.Num) !== yy.length ||
          xx.length < 1 || yy.length < 1 || xx.length > OUT_SLOTS || yy.length > OUT_SLOTS) return false;
      if (xx.length === yy.length) continue;
      const n = Math.min(xx.length, yy.length), longer = xx.length > yy.length ? x : y;
      if (!longer.TimeSectionInfos.slice(n).every((slot: any) =>
        enabled(slot.Enabled) === false && slot.Begin === UNUSED && slot.End === UNUSED)) return false;
      longer.TimeSectionInfos.length = n;
      longer.Num = typeof longer.Num === 'string' ? String(n) : n;
    }
  }
  return same(a, b);
}
function sameOutputWrite(actual: any, expected: any): boolean {
  return warningPaddingEquivalent(actual, expected);
}
export function outputsMatch(data: any, armed: Armed, expected?: unknown): boolean {
  const acts = Array.isArray(data?.Actions) ? data.Actions : null; if (!acts) return false;
  const scheduled = acts.filter((a: any) => SCHED_ACTS[Number(a?.ActID)]);
  if (!scheduled.length || new Set(scheduled.map((a: any) => Number(a.ActID))).size !== scheduled.length) return false;
  if (!countMatches(data, 'Num', acts.length)) return false;
  return scheduled.every((a: any) => {
    const days = outputDays(a);
    return [0, '0'].includes(a.ActParam?.TimeMode) && enabled(a.Enabled) !== null && validWeek(days) && countMatches(outputWeek(a), 'Num', days.length) && days.every((d: any) => {
      const w = watchfulDay(armed, wdayOf(Number(d.ID)));
      return !!w && validDay(d, 'TimeSectionInfos') && d.TimeSectionInfos.length <= OUT_SLOTS && d.TimeSectionInfos.every((s: any) => has(s, 'Enabled')) && sameRanges(dayRanges(d, 'TimeSectionInfos'), w);
    });
  }) && (expected === undefined || sameOutputWrite(data, expected));
}
/** The older intrusion page that the nightly schedule check reads (Day ID 0 = Sunday). The camera keeps it in step. */
export function legacyMatches(data: any, armed: Armed): boolean {
  const days = data?.Day; if (!validWeek(days, 0) || !countMatches(data, 'DayNum', days.length)) return false;
  return days.every((d: any) => { const w = watchfulDay(armed, Number(d.ID)); return !!w && validDay(d, 'TimeSection', 'SectionNum') && sameRanges(dayRanges(d, 'TimeSection'), w); });
}
/** The legacy and native pages must independently report the same observed coverage, even when no PUT was needed. */
export function legacyFollows(data: any, native: any): boolean {
  const p = planOf('intrusion', native);
  return !!p && validWeek(p.days) && countMatches(native, 'Num', p.days.length) && validWeek(data?.Day, 0) && countMatches(data, 'DayNum', data.Day.length) && p.days.every(d => {
    const old = data.Day.find((l: any) => Number(l.ID) === wdayOf(Number(d.ID)));
    return validDay(d, 'TimeSectionInfos') && validDay(old, 'TimeSection', 'SectionNum') && sameRanges(dayRanges(d, 'TimeSectionInfos'), dayRanges(old, 'TimeSection'));
  });
}
/** The current comparison RPC ignores Enabled. Do not label its refresh reliable when that would add disabled time. */
export function comparisonSafe(data: any): boolean {
  return validWeek(data?.Day, 0) && countMatches(data, 'DayNum', data.Day.length) && (!has(data, 'Enabled') || enabled(data.Enabled) === true) && data.Day.every((d: any) =>
    validDay(d, 'TimeSection', 'SectionNum') && dayOn(d) === true && d.TimeSection.every((s: any) => slotOn(s) === true || toSec(s.End)! <= toSec(s.Begin)!));
}
/** Intrusion's light (25 / 29) and voice (24 / 28) actions: switched on or not, as the camera has them. */
export function alarmOutputs(link: any): { light: boolean | null; sound: boolean | null } {
  const acts = Array.isArray(link?.Actions) ? link.Actions : null;
  if (!acts) return { light: null, sound: null };
  const on = (ids: number[]) => {
    const l = acts.filter((a: any) => ids.includes(Number(a?.ActID)));
    if (!l.length || l.some((a: any) => enabled(a?.Enabled) === null)) return null;
    return l.some((a: any) => enabled(a?.Enabled) === true);
  };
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

