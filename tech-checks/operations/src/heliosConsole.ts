// The Helios unit console: what one Helios shows when its tile is opened on the Victron page.
// Pure and read-only. Every number is a saved Victron reading COS already has; a reading older than the
// page's 45-minute cutoff is never drawn as current, and nothing is estimated to fill a blank.
import type {SafeVrmPower} from '../../supabase/functions/cos-operations-pages/vrmSafePower';
import type {VrmUnit} from '../../supabase/functions/cos-operations-pages/vrm';
import type {PowerMetric, PowerObservation} from '../../supabase/functions/cos-operations-pages/vrmPower';
import {chargeReadings, dashboardPowerFor, lastConnected, primaryCharge, readingIsFresh, selectReading, victronAlarms, type VictronAlarm} from './vrmReadOnlyModel';
import {fullBy, type HistoryPoint} from './vrmHistory';
import {MPPT_FRESH_S, mpptFresh, solarDays, type HeliosExtra, type Mppt} from './vrmMppt';

export type ConsoleState = 'charging' | 'discharging' | 'idle' | 'full' | 'old' | 'none' | 'unavailable';
export type ConsoleTone = 'good' | 'fair' | 'low' | 'stale';
export type ConsoleSource = {key: string; label: string; line: string; observedAt: string; fresh: boolean};
export type ConsoleReading = {
  state: ConsoleState; tone: ConsoleTone; fresh: boolean;
  /** Battery %, also when it is an old reading (then `fresh` is false and the ring is grey). */
  soc: number | null;
  /** Current readings only: null means "not reported now" and is drawn as a dash. */
  volts: number | null; amps: number | null; battW: number | null; solarW: number | null; loadW: number | null;
  /** How full to draw the two side arcs, 0..1, against this unit's own recent peak. */
  solarShare: number; loadShare: number;
  /** When the newest reading was taken, and when the unit last sent Victron anything. */
  readAt: string | undefined; lastSeen: string | undefined;
  /** kWh the solar charger counted today (null when the charger cannot say). */
  madeToday: number | null; panelVolts: number | null;
  alarms: VictronAlarm[]; error: boolean; sources: ConsoleSource[];
  /** One plain sentence about where the power is going. Empty when it cannot be said from current readings. */
  story: string;
};

export const STATE_LABEL: Record<ConsoleState, string> = {
  charging: 'Charging', discharging: 'Discharging', idle: 'Idle', full: 'Full', old: 'Old reading', none: 'No reading', unavailable: 'Unavailable',
};
const round = (v: number, places: number) => { const k = 10 ** places; return Math.round(v * k) / k; };
const w = (v: number) => Math.round(Math.abs(v)) + ' W';

/** Signed number the way Victron prints it: a real minus sign in front of a drain. */
export function signed(v: number | null, places = 0): string {
  if (v === null) return '--';
  const r = round(v, places), text = Math.abs(r).toFixed(places);
  return (r < 0 ? '\u2212' : '') + text;
}

const SOURCE_NAME: Record<PowerObservation['source'], string> = {system: 'System', battery: 'Battery monitor', solarcharger: 'Solar charger'};
const ORDER: PowerMetric[] = ['battery_soc', 'battery_voltage', 'battery_current', 'battery_power', 'solar_power', 'load_power'];
const one = (m: PowerObservation) => m.unit === '%' ? Math.round(m.value) + '%' : m.unit === 'V' ? m.value.toFixed(2) + ' V'
  : m.unit === 'A' ? signed(m.value, 1) + ' A' : (m.metric === 'solar_power' ? 'solar ' : m.metric === 'load_power' ? 'loads ' : '') + signed(m.value) + ' W';

/** Each thing that reports on this unit (the system, a battery monitor, a solar charger) with its own newest readings. */
export function consoleSources(row: SafeVrmPower | undefined, now: number): ConsoleSource[] {
  const groups = new Map<string, PowerObservation[]>();
  for (const m of row?.measurements ?? []) {
    if (m.unit === 'state') continue;
    const key = m.source + ':' + m.instance;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const rank = (key: string) => key.startsWith('system') ? 0 : key.startsWith('battery') ? 1 : 2;
  return [...groups].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0], undefined, {numeric: true})).map(([key, list]) => {
    const newest = list.reduce((a, b) => Date.parse(b.observedAt) > Date.parse(a.observedAt) ? b : a);
    const latest = ORDER.flatMap(metric => { const of = list.filter(m => m.metric === metric).sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt))[0]; return of ? [of] : []; });
    const source = list[0].source;
    return {key, label: SOURCE_NAME[source] + (source === 'system' ? '' : ' ' + list[0].instance), line: latest.map(one).join(' \u00b7 '), observedAt: newest.observedAt, fresh: readingIsFresh(newest, now)};
  });
}

/** Loads over the saved history: solar in minus battery in, when both were read. */
const loadsOf = (points: readonly HistoryPoint[]) => points.flatMap(p => p[2] !== null && p[3] !== null && p[2] - p[3] > 0 ? [p[2] - p[3]] : []);
const top = (values: number[]) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] : 0; };

export function consoleReading(unit: VrmUnit, rows: SafeVrmPower[], now: number, points?: readonly HistoryPoint[] | null, mppt?: Mppt | null): ConsoleReading {
  const row = dashboardPowerFor(unit, rows);
  const error = Boolean(row?.errorCode);
  const soc = primaryCharge(chargeReadings(row, now), now);
  const fresh = Boolean(soc && readingIsFresh(soc, now)) && !error && unit.available !== false;
  // A current reading of one metric, or nothing: an old watt figure is not drawn beside a current battery.
  const live = (metric: PowerMetric) => { const r = selectReading(row, metric, now); return r && !error && unit.available !== false && readingIsFresh(r, now) ? r.value : null; };
  const volts = live('battery_voltage'), amps = live('battery_current'), battW = live('battery_power'), solarW = live('solar_power'), loadW = live('load_power');
  const flow = battW ?? (amps !== null && volts !== null ? amps * volts : null);
  const state: ConsoleState = unit.available === false ? 'unavailable' : !soc ? 'none' : !fresh ? 'old'
    : soc.value >= 99.5 && (flow === null || Math.abs(flow) < 10) ? 'full'
    : flow === null ? 'idle' : flow >= 3 ? 'charging' : flow <= -3 ? 'discharging' : 'idle';
  const alarms = victronAlarms(row, now), worst = Math.max(0, ...alarms.map(a => a.level));
  let tone: ConsoleTone = !soc || !fresh ? 'stale' : soc.value < 20 ? 'low' : soc.value < 50 ? 'fair' : 'good';
  if (worst === 2 && tone !== 'stale') tone = 'low'; else if (worst === 1 && tone === 'good') tone = 'fair';
  const history = points ?? [];
  const m = mpptFresh(mppt, now) ? mppt : null, days = mppt ? solarDays(mppt, now) : null;
  const solarPeak = Math.max(100, ...history.map(p => p[2] ?? 0), mppt?.peakToday ?? 0, mppt?.peakYesterday ?? 0);
  const loadPeak = Math.max(60, top(loadsOf(history)) * 1.25, loadW !== null ? Math.abs(loadW) : 0);
  const share = (v: number | null, peak: number) => v === null || v <= 0 ? 0 : Math.max(0.02, Math.min(1, v / peak));
  const times = (row?.measurements ?? []).map(x => Date.parse(x.observedAt)).filter(Number.isFinite);
  const story = !fresh || flow === null ? '' : solarW === null ? 'Solar is not reported right now.'
    : state === 'full' ? (solarW > 5 ? 'Battery full. The sun is covering the ' + (loadW !== null ? w(loadW) + ' ' : '') + 'load.' : 'Battery full.')
    : state === 'charging' ? 'The sun is covering the ' + (loadW !== null ? w(loadW) + ' ' : '') + 'load and putting ' + w(flow) + ' into the battery.'
    : state === 'discharging' ? (solarW > 5 ? 'Not enough sun: the battery is making up ' + w(flow) + '.' : 'Running on battery: ' + w(flow) + ' out, no sun.')
    : 'Sun and load are about even.';
  return {
    state, tone, fresh, soc: soc ? soc.value : null, volts, amps, battW, solarW, loadW,
    solarShare: share(solarW, solarPeak), loadShare: share(loadW === null ? null : Math.abs(loadW), loadPeak),
    readAt: times.length ? new Date(Math.max(...times)).toISOString() : undefined, lastSeen: lastConnected(unit, row),
    madeToday: days?.today ?? null, panelVolts: m?.panelVolts ?? null,
    alarms, error, sources: consoleSources(row, now), story,
  };
}

// Victron's own state numbers, in its own words. A number not listed is shown as its number, never guessed.
const INVERTER_STATE: Record<number, string> = {0: 'Off', 1: 'Low power', 2: 'Fault', 3: 'Bulk', 4: 'Absorption', 5: 'Float', 6: 'Storage', 7: 'Equalize',
  8: 'Passthru', 9: 'Inverting', 10: 'Power assist', 11: 'Power supply', 244: 'Sustain', 252: 'External control'};
const INVERTER_MODE: Record<number, string> = {1: 'Charger only', 2: 'Inverter only', 3: 'On', 4: 'Off'};
/** How long a "what reports on this unit" read stays good for saying a unit has no inverter. */
export const EXTRA_KNOWN_S = 7 * 86400;

export type ConsoleExtras = {
  /** Battery temperature in °C, only from a current reading. */
  tempC: number | null;
  /** The Inverter / charger card: Victron's word for its state, or why there is none. `on` = something to show. */
  inverter: {label: string; sub: string; on: boolean};
  /** The AC loads card: watts from a current reading, and one line under it. */
  acW: number | null; acSub: string;
};
/**
 * Battery temperature, inverter / charger and AC loads for the console.
 * `undefined` = the server does not send these yet (the console keeps its older layout);
 * `null` = it does, but this unit has not been read.
 */
export function consoleExtras(extra: HeliosExtra | null | undefined, now: number): ConsoleExtras | null {
  if (extra === undefined) return null;
  const fresh = (at: number | null) => at !== null && now / 1000 - at <= MPPT_FRESH_S;
  if (extra === null) return {tempC: null, inverter: {label: '--', sub: 'Not read yet', on: false}, acW: null, acSub: 'Not read yet'};
  const known = now / 1000 - extra.checkedAt <= EXTRA_KNOWN_S, none = known && !extra.hasInverter;
  const state = extra.hasInverter && extra.inverterState !== null && fresh(extra.inverterAt) ? extra.inverterState : null;
  const inverter = state !== null
    ? {label: INVERTER_STATE[state] ?? 'State ' + state, on: true,
      sub: extra.inverterMode !== null && INVERTER_MODE[extra.inverterMode] ? 'Switch: ' + INVERTER_MODE[extra.inverterMode] : 'Reporting now'}
    // No inverter on the unit: Victron's console still prints its system state there, which reads "Off".
    : none ? {label: extra.systemState === 0 && fresh(extra.systemStateAt) ? 'Off' : 'None', sub: 'No inverter on this unit', on: false}
    : {label: '--', sub: known ? 'Not reported right now' : 'Not read lately', on: false};
  const acW = extra.acLoad !== null && fresh(extra.acLoadAt) ? Math.round(extra.acLoad) : null;
  return {
    tempC: extra.batteryTemp !== null && fresh(extra.batteryTempAt) ? extra.batteryTemp : null,
    inverter, acW, acSub: acW !== null ? 'AC power in use' : none ? 'No AC power on this unit' : known ? 'Not reported right now' : 'Not read lately',
  };
}
/** "14 °C · 57 °F": Victron's own unit first, then the one the crew reads. */
export const tempText = (c: number) => Math.round(c) + ' \u00b0C \u00b7 ' + Math.round(c * 9 / 5 + 32) + ' \u00b0F';

export type SolarBar = {from: number; watts: number | null};
/** Average solar watts for each of the last 24 clock hours, oldest first. An hour with no reading stays blank. */
export function solarBars(points: readonly HistoryPoint[] | null | undefined, now: number): SolarBar[] {
  const end = new Date(now); end.setMinutes(0, 0, 0);
  const last = end.getTime() / 1000 + 3600;
  return Array.from({length: 24}, (_, i) => {
    const from = last - (24 - i) * 3600;
    const inside = (points ?? []).flatMap(p => p[2] !== null && p[0] >= from && p[0] < from + 3600 ? [p[2]] : []);
    return {from, watts: inside.length ? Math.round(inside.reduce((a, b) => a + b, 0) / inside.length) : null};
  });
}

/** "9:11 PM" for today, "Dec 3" for an older day. Central time is the browser's own on COS devices. */
export function readingClock(value: string | undefined, now: number): string {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(now).toDateString() === date.toDateString()
    ? date.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'})
    : date.toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
}

/** The "Full charge" card and the line under the Brief dial: when the sun will have this battery full. */
export type ConsoleCharge = {head: string; sub: string; tone: 'good' | 'fair' | 'low' | 'mute'; line: string};
const quarter = (s: number) => new Date(Math.round(s / 900) * 900 * 1000).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'});
const span = (hours: number) => { const m = Math.max(5, Math.round(hours * 12) * 5); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : ''); };
export function consoleCharge(points: readonly HistoryPoint[] | null | undefined, now: number, fresh: boolean): ConsoleCharge | null {
  const f = fresh ? fullBy(points, now) : null;
  if (!f) return null;
  switch (f.kind) {
    case 'full': return {head: 'Full', sub: 'nothing more to take', tone: 'good', line: ''};
    case 'topping': return {head: 'Topping off', sub: 'reads full, still charging', tone: 'good', line: 'Reads full and is still topping off.'};
    case 'eta': return {head: quarter(f.at), sub: 'about ' + span(f.hours) + ' at this sun', tone: 'good', line: 'Full by about ' + quarter(f.at) + ' at this sun.'};
    case 'short': return {head: 'Not today', sub: 'about ' + f.reach + '% by sundown', tone: f.reach < 30 ? 'low' : 'fair', line: 'Will not fill today at this sun: about ' + f.reach + '% by sundown.'};
    case 'flat': return {head: 'Not gaining', sub: 'needs more sun to charge', tone: 'fair', line: 'Not gaining charge right now, so there is no full time yet.'};
    case 'early': return {head: '--', sub: 'too early to tell', tone: 'mute', line: ''};
    default: return {head: '--', sub: 'charges after sunrise', tone: 'mute', line: ''};
  }
}

/** Firmware per device for the Details tab. `behind` = what most Helios devices of the same kind and model run, when this one differs. */
export type ConsoleFirmware = {key: string; label: string; version: string; behind: string | null; note: string};
const DEVICE_NAME: Record<string, string> = {solarcharger: 'Solar charger', battery: 'Battery monitor', bms: 'Battery BMS', vebus: 'Inverter / charger', inverter: 'Inverter', multi: 'Inverter / charger', platform: 'Victron hub (GX)'};
export function consoleFirmware(extra: HeliosExtra | null | undefined): ConsoleFirmware[] {
  return (extra?.devices ?? []).flatMap(d => DEVICE_NAME[d.service] ? [{key: d.service + '-' + d.instance,
    label: DEVICE_NAME[d.service] + (d.service === 'platform' ? '' : ' ' + d.instance), version: d.version,
    behind: d.common && d.common !== d.version ? d.common : null,
    note: !d.common ? 'Too few like it to compare' : d.common === d.version ? 'Same as most units like this' : 'Most units like this run ' + d.common}] : []);
}
