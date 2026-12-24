// Whether a unit is in the middle of a holiday schedule (pure; tested in holiday_test.mjs).
// James, 24 Dec 2026: "i need the back end to work to match schedules. also, if the camera im looking at is in the middle
// of a holiday scheudle then there should be an area on the camera card when opened to see it."
//
// The holiday writers (holiday-schedule-window for cameras, holiday-nvr-window for recorder channels) save each camera's
// plan in holiday_schedule_baselines and stamp applied_at / restored_at as they switch it to 24 hours and back. This file
// reads those rows, the customer's answer and the site's window, and gives one answer for the unit card. Match Watchful
// uses the same answer, so a press never puts a camera back on its normal hours while the customer is closed.
//
// It also decides which Watchful site a unit belongs to (pickLink). Every holiday list carries the unit, because the
// Holiday calendar copies the last list for each new holiday; one list per unit was required until 24 Dec, and the first
// copied list (two cancelled Martin Luther King Jr. Day holidays, 20 and 24 Dec) stopped every Match press.

import * as M from './match.ts';

/** The schedule plan the camera writer switches. The intrusion-rule rows of 10 Dec (left on after the holidays) are not plans. */
export const CAMERA_PLAN = '/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone';
const RECORDER_PLAN = /^\/LAPI\/V1\.0\/Channels\/(\d{1,2})\/Smart\/IntrusionDetection\/WeekPlan$/;
/** 0 for a camera's own plan, the channel for a recorder channel's plan, null for anything else. */
export function planChannel(path: unknown): number | null {
  if (path === CAMERA_PLAN) return 0;
  const m = RECORDER_PLAN.exec(String(path ?? ''));
  return m ? Number(m[1]) : null;
}

/** Christmas and New Year 2026 run on their own jobs; these are their standard windows (holiday-schedule-window). */
export const LEGACY = {
  label: 'christmas_newyear_2026',
  christmas: ['2026-12-24T18:00:00', '2026-12-26T07:00:00'],
  newyear: ['2026-12-31T18:00:00', '2027-01-02T07:00:00'],
} as const;
/** The writers switch a camera from 30 minutes before a window starts, and put it back from its end. */
export const LEAD_MS = 30 * 60_000;
const SWITCHING_MS = 40 * 60_000;   // after the lead starts, a camera not switched yet is still "switching now"
const ENDING_MS = 45 * 60_000;      // after the end, a camera still on 24 hours is "going back now"
const SOON_MS = 72 * 3600_000;      // a window this close is shown before it starts
const BACK_MS = 12 * 3600_000;      // "back to normal" is shown this long after the last window

export const CHOICE_TEXT: Record<string, string> = {
  closed_christmas: 'Closed for Christmas',
  closed_both_holidays: 'Closed for Christmas and New Year',
  closed_whole_break: 'Closed the whole break',
  closed: 'Closed',
  normal: 'No change',
};
/** Snipers, CAM Vs (Avigilon) and Recons: Watchful switches them and IT sets the camera by hand (as holiday-cal). */
export const isHandUnit = (unit: string) => /^\s*(SNIP+ER|CAM\s*-?\s*V\b|RII)/i.test(String(unit ?? ''));

const FMT = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const isLocal = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?/.test(v);
/** A Central wall time ("2026-12-24T18:00:00") as an instant, with summer time. NaN when it cannot be read. */
export function centralMs(local: unknown): number {
  if (!isLocal(local)) return NaN;
  const s = local.length >= 19 ? local.slice(0, 19) : local.slice(0, 16) + ':00';
  const base = Date.parse(s + 'Z');
  if (!Number.isFinite(base)) return NaN;
  const wall = (ms: number) => { const q = Object.fromEntries(FMT.formatToParts(new Date(ms)).map(x => [x.type, x.value])); return Date.UTC(+q.year, +q.month - 1, +q.day, +q.hour % 24, +q.minute, +q.second); };
  let g = base + 6 * 3600_000;
  for (let i = 0; i < 3; i++) g += base - wall(g);
  return g;
}
/** "Sat, Dec 26, 7:00 AM" in Central time. */
export function whenText(ms: number): string {
  return new Date(ms).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export type Window = { name: string; start: string; end: string };
type Holiday = { label: string; name?: string | null; status?: string | null; legacy?: boolean | null; practice?: boolean | null; start_local?: string | null; end_local?: string | null; created_at?: string | null };
type SiteWindow = { holiday_label?: string; site_label?: string; christmas_start_local?: string | null; christmas_end_local?: string | null; newyear_start_local?: string | null; newyear_end_local?: string | null };

/** The windows a site's answer gives it, the way the camera writer times them (own times first, then the standard ones). */
export function windowsFor(h: Holiday, choice: string | null | undefined, sw: SiteWindow | null | undefined): Window[] {
  if (!choice || choice === 'normal') return [];
  if (h.legacy === true || h.label === LEGACY.label) {
    const xs = sw?.christmas_start_local || LEGACY.christmas[0], xe = sw?.christmas_end_local || LEGACY.christmas[1];
    const ns = sw?.newyear_start_local || LEGACY.newyear[0], ne = sw?.newyear_end_local || LEGACY.newyear[1];
    if (choice === 'closed_christmas') return [{ name: 'Christmas', start: xs, end: xe }];
    if (choice === 'closed_both_holidays') return [{ name: 'Christmas', start: xs, end: xe }, { name: 'New Year', start: ns, end: ne }];
    if (choice === 'closed_whole_break') return [{ name: 'Christmas through New Year', start: xs, end: ne }];
    return [];
  }
  if (choice !== 'closed' || !isLocal(h.start_local) || !isLocal(h.end_local)) return [];
  return [{ name: String(h.name || 'Holiday'), start: sw?.christmas_start_local || h.start_local, end: sw?.christmas_end_local || h.end_local }];
}

type Link = { holiday_label?: string | null; site_label?: string | null; send_status?: string | null };
type Binding = { holiday_label?: string | null; site_label?: string | null; watchful_project_id?: string | null; watchful_name?: string | null; confirmed?: boolean | null };
const removed = (l: Link) => /^removed$/i.test(String(l.send_status ?? '').trim());
const newestFirst = (holidays: Holiday[]) => {
  const at = new Map(holidays.map(h => [h.label, Date.parse(String(h.created_at ?? '')) || 0]));
  return (a: string, b: string) => (at.get(b) ?? 0) - (at.get(a) ?? 0) || (a < b ? 1 : a > b ? -1 : 0);
};

export type LinkPick = { id: string | null; name?: string | null; label?: string; error?: string; sites?: string[]; others?: string[] };
/** The one confirmed Watchful site of a unit, from every holiday list that is not cancelled. The newest list that names a
 *  confirmed site decides (the newest list is the one being kept up to date); two different sites in that list are never
 *  guessed between. A list row marked Removed, or a site with no single confirmed binding, does not count. */
export function pickLink(links: Link[], holidays: Holiday[], bindings: Binding[]): LinkPick {
  const status = new Map(holidays.map(h => [h.label, String(h.status ?? '')]));
  const byLabel = new Map<string, Map<string, string | null>>();
  const sitesOf = new Map<string, Set<string>>();
  for (const l of links) {
    const label = String(l.holiday_label ?? ''), site = String(l.site_label ?? '');
    if (!label || !site || removed(l) || status.get(label) === 'cancelled') continue;
    sitesOf.set(label, new Set([...(sitesOf.get(label) ?? []), site]));
    const b = bindings.filter(x => x.holiday_label === label && x.site_label === site);
    if (b.length !== 1 || b[0].confirmed !== true || !b[0].watchful_project_id) continue;
    const ids = byLabel.get(label) ?? new Map<string, string | null>();
    ids.set(String(b[0].watchful_project_id), b[0].watchful_name ?? site);
    byLabel.set(label, ids);
  }
  const labels = [...byLabel.keys()].sort(newestFirst(holidays));
  if (!labels.length) return { id: null };
  const top = byLabel.get(labels[0])!;
  // A list that puts the unit on two sites is not guessed from, even when only one of them has a confirmed binding.
  if ((sitesOf.get(labels[0])?.size ?? 0) > 1) return { id: null, label: labels[0], error: 'two_sites', sites: [...sitesOf.get(labels[0])!].sort() };
  if (top.size !== 1) return { id: null, label: labels[0], error: 'two_sites', sites: [...top.values()].map(v => String(v ?? '')).sort() };
  const [id, name] = [...top.entries()][0];
  const others = [...new Set(labels.slice(1).flatMap(l => [...byLabel.get(l)!.entries()].filter(([x]) => x !== id).map(([, n]) => String(n ?? ''))))].sort();
  return { id, name, label: labels[0], ...(others.length ? { others } : {}) };
}

type Choice = { holiday_label?: string | null; site_label?: string | null; choice?: string | null; responded_at?: string | null; response_source?: string | null };
type Plan = { holiday_label?: string | null; camera_device_id?: number | string | null; channel?: number | null; rule_path?: string | null; applied_at?: string | null; applied_verified?: boolean | null; restored_at?: string | null; restored_verified?: boolean | null; last_error?: string | null };
type Ev = { camera_device_id?: number | string | null; action?: string | null; outcome?: string | null; detail?: string | null; observed_at?: string | null };
type Dev = { id: number | string; device_name?: string | null; device_model?: string | null; activation_state?: string | null; monitoring_enabled?: boolean | null };
type Normal = { holiday_label?: string | null; site_label?: string | null; armed_by_day?: M.Armed | null; captured_at?: string | null };
type WEvent = { holiday_label?: string | null; site_label?: string | null; event_name?: string | null; start_local?: string | null; end_local?: string | null; action?: string | null; observed_at?: string | null };
export type HolidayInput = { now: number; unit: string; links: Link[]; holidays: Holiday[]; choices: Choice[]; windows: SiteWindow[];
  bindings: Binding[]; plans: Plan[]; events: Ev[]; devices: Dev[]; normal: Normal[]; watchfulEvents: WEvent[] };

const ms = (v: unknown) => { const t = Date.parse(String(v ?? '')); return Number.isFinite(t) ? t : NaN; };
/** A plan row is on the 24-hour plan when it was switched after it was last put back. */
export function planOn(p: Plan): boolean {
  const a = ms(p.applied_at), r = ms(p.restored_at);
  return Number.isFinite(a) && (!Number.isFinite(r) || r < a);
}
const RANK: Record<string, number> = { late: 9, on: 8, ending: 7, due: 6, starting: 5, hand: 4, soon: 3, between: 2, back: 1 };
/** States in which Match leaves every camera of the unit alone: a window is running, about to, or just ended. */
const PAUSED = new Set(['on', 'starting', 'due', 'ending', 'hand']);

/** One holiday answer for one unit, or null when it has nothing holiday-related going on now. */
export function unitHoliday(i: HolidayInput) {
  const now = i.now, hand = isHandUnit(i.unit);
  const live = i.holidays.filter(h => h && h.label && h.status !== 'cancelled');
  const answers: any[] = [];
  for (const h of live) {
    const mine = i.links.filter(l => l.holiday_label === h.label && l.site_label && !removed(l));
    const choice = i.choices.find(c => c.holiday_label === h.label) ?? null;
    const site = String(choice?.site_label || mine[0]?.site_label || '') || null;
    const sw = site ? i.windows.find(w => w.holiday_label === h.label && w.site_label === site) ?? null : null;
    const wins = windowsFor(h, choice?.choice, sw).map(w => ({ ...w, s: centralMs(w.start), e: centralMs(w.end) })).filter(w => Number.isFinite(w.s) && Number.isFinite(w.e) && w.e > w.s);
    const plans = i.plans.filter(p => p.holiday_label === h.label && planChannel(p.rule_path) !== null);
    if (!wins.length && !plans.some(planOn)) continue;
    const cur = wins.findIndex(w => now >= w.s - LEAD_MS && now < w.e);
    const nextI = wins.findIndex(w => w.s - LEAD_MS > now);
    const prevs = wins.map((w, k) => [w, k] as const).filter(([w]) => w.e <= now);
    const prevI = prevs.length ? prevs[prevs.length - 1][1] : -1;
    const anyOn = plans.some(planOn);
    const dev = new Map(i.devices.map(d => [Number(d.id), d]));
    const lastEv = (id: number) => i.events.find(e => Number(e.camera_device_id) === id) ?? null;
    const cameras = plans.map(p => {
      const id = Number(p.camera_device_id), ch = planChannel(p.rule_path)!, d = dev.get(id), ev = lastEv(id);
      const base = String(d?.device_name || 'Camera ' + id);
      const on = planOn(p), back = Number.isFinite(ms(p.restored_at)) && !on;
      return { id, name: ch ? base + ' · camera ' + ch : base, recorder: ch > 0, channel: ch, on,
        verified: on ? p.applied_verified === true : null, checked_at: on ? p.applied_at ?? null : null,
        back_at: back ? p.restored_at ?? null : null, back_verified: back ? p.restored_verified === true : null,
        error: p.last_error ? String(p.last_error).slice(0, 200) : null,
        last: ev ? { action: String(ev.action ?? ''), outcome: String(ev.outcome ?? ''), detail: ev.detail ? String(ev.detail).slice(0, 240) : null, at: ev.observed_at ?? null } : null };
    }).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }) || a.channel - b.channel);
    let state: string | null = null;
    if (hand && !anyOn) state = cur >= 0 ? 'hand' : null;
    else if (anyOn) state = cur >= 0 ? 'on' : prevI >= 0 && now < wins[prevI].e + ENDING_MS ? 'ending' : 'late';
    else if (cur >= 0) state = now < wins[cur].s - LEAD_MS + SWITCHING_MS ? 'starting' : 'due';
    if (!state) {
      if (nextI >= 0 && wins[nextI].s - now <= SOON_MS) state = 'soon';
      else if (nextI >= 0 && prevI >= 0) state = 'between';
      else if (prevI >= 0 && now - wins[prevI].e <= BACK_MS) state = 'back';
    }
    if (!state) continue;
    const bind = site ? i.bindings.find(b => b.holiday_label === h.label && b.site_label === site) : null;
    const normal = site ? i.normal.find(n => n.holiday_label === h.label && n.site_label === site && n.armed_by_day) : null;
    const lines = normal?.armed_by_day ? M.weekLines(normal.armed_by_day) : null;
    const seen = new Map<string, WEvent>();
    for (const e of i.watchfulEvents) if (e.holiday_label === h.label && e.site_label === site && e.event_name && !seen.has(e.event_name)) seen.set(e.event_name, e);
    const entries = [...seen.values()].filter(e => e.action === 'added' || e.action === 'kept')
      .map(e => ({ name: String(e.event_name), start: String(e.start_local ?? '').slice(0, 19), end: String(e.end_local ?? '').slice(0, 19), at: e.observed_at ?? null }))
      .sort((a, b) => a.start.localeCompare(b.start));
    const used = new Set(plans.map(p => Number(p.camera_device_id)));
    const others = i.devices.filter(d => !used.has(Number(d.id)) && /^ALI-/i.test(String(d.device_model ?? '')) && d.activation_state !== 'deactivated').length;
    const w = cur >= 0 ? wins[cur] : prevI >= 0 ? wins[prevI] : null;
    const label = String(h.name || 'holiday');
    const holdNote = state === 'late'
      ? 'Still on the 24-hour ' + label + ' plan, though it was due back ' + (w ? whenText(w.e) : 'already') + '. Match leaves it alone: use Put back to normal now on the Holiday calendar.'
      : PAUSED.has(state) && w
        ? 'On the ' + label + ' holiday schedule (24 hours, the customer is closed) until ' + whenText(w.e) + '. Match leaves these cameras alone so the site stays covered. They go back to Watchful\'s normal hours by themselves.'
        : null;
    answers.push({
      label: h.label, name: label, practice: h.practice === true, state, hand,
      site, watchful: bind?.watchful_name ?? null,
      choice: choice?.choice ?? null, choice_text: CHOICE_TEXT[String(choice?.choice ?? '')] ?? null,
      answered_at: choice?.responded_at ?? null, answered_by: choice?.response_source ?? null,
      windows: wins.map((x, k) => ({ name: x.name, start: x.start.slice(0, 19), end: x.end.slice(0, 19), start_at: new Date(x.s).toISOString(), end_at: new Date(x.e).toISOString(),
        now: k === cur, done: x.e <= now })),
      current: cur >= 0 ? cur : null, next: nextI >= 0 ? nextI : null,
      cameras, others, normal: lines, normal_at: normal?.captured_at ?? null, watchful_entries: entries,
      paused: PAUSED.has(state), hold_note: holdNote,
    });
  }
  answers.sort((a, b) => (RANK[b.state] ?? 0) - (RANK[a.state] ?? 0));
  return answers[0] ?? null;
}

/** Why Match must leave this camera alone now, or null. A camera on the 24-hour plan is always left; while a window runs,
 *  every camera of the unit is left (the writer may be switching one this minute). */
export function holdFor(h: ReturnType<typeof unitHoliday>, cameraId: number): string | null {
  if (!h) return null;
  const on = h.cameras.some((c: any) => c.id === Number(cameraId) && c.on);
  return on || h.paused ? h.hold_note || 'On its holiday schedule now. Match leaves it alone until it goes back to normal.' : null;
}
