// Read-only evidence for one shop unit. A matched configuration does not
// establish a transition, an actual motion event, or monitoring coverage.
import type {CamSettings} from './cameraSettings';

export const SHOP_UNIT = 'SOLARSPOTTER 058';
export const SHOP_LABEL = 'Solar Spotter 058';
export const SHOP_DEVICES = [
  {id: 40, name: 'SolarSpotter 058 CAM 1', model: 'ALI-PB50-LUAIS'},
  {id: 39, name: 'SolarSpotter 058 CAM 2', model: 'ALI-PB50-LUAIS'},
  {id: 38, name: 'SolarSpotter 058 CAM 3', model: 'ALI-PB50-LUAIS'},
  {id: 37, name: 'SolarSpotter 058 CAM 4', model: 'ALI-PB50-LUAIS'},
] as const;
// Owner's Dec 21 shop pilot is explicitly cameras 2–4; camera 1 has a failing stream.
// Keep the full roster for identity checking and full-unit evidence, never interpret a partial test as 4/4.
export const SHOP_PILOT_DEVICES = SHOP_DEVICES.filter(d => d.id !== 40);
export const SHOP_KEYS = ['motion', 'motionGrid', 'motionPlan', 'motionLink', 'intrusion', 'intrusionAreas', 'intrusionPlan', 'intrusionLink', 'arming'];
export type ShopRead = Record<number, CamSettings | undefined>;
export type ShopRow = {
  id: number; name: string; identity: boolean; complete: boolean;
  motion: string; intrusion: string; sound: string; light: string; override: string;
  grid: string; motionHours: string; intrusionHours: string;
  areas: string; activeArea: boolean | null;
  allDay: boolean | null; issues: string[];
  comparison: 'same' | 'changed' | 'unknown' | 'none'; changes: string[];
};

type Data = Record<string, unknown>;
const obj = (x: unknown): Data | undefined => x && typeof x === 'object' && !Array.isArray(x) ? x as Data : undefined;
const flag = (v: unknown) => v === 1 || v === true || v === '1' ? true : v === 0 || v === false || v === '0' ? false : null;
const state = (v: boolean | null) => v === null ? 'unknown' : v ? 'on' : 'off';
const integer = (v: unknown) => (typeof v === 'number' || typeof v === 'string') && /^\d+$/.test(String(v)) && Number.isSafeInteger(Number(v)) ? Number(v) : null;
const time = (v: unknown) => typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(v) ? v : v === '24:00:00' ? v : null;
const enabled = (x: Data) => 'Enabled' in x ? flag(x.Enabled) : true;
const countOK = (x: Data, n: number) => !('Num' in x) || integer(x.Num) === n;

// COS's intrusion editor uses 3–10 distinct corners on the 0–9999 image grid.
// Reject collapsed or self-intersecting outlines, even when Enabled is true.
type Point = {X: number; Y: number};
function polygon(points: unknown[]) {
  if (points.length < 3 || points.length > 10) return false;
  const vertices: Point[] = [];
  for (const value of points) {
    const p = obj(value), X = integer(p?.X), Y = integer(p?.Y);
    if (X === null || Y === null || X > 9999 || Y > 9999 || vertices.some(v => X === v.X && Y === v.Y)) return false;
    vertices.push({X, Y});
  }
  const cross = (a: Point, b: Point, c: Point) => (b.X-a.X)*(c.Y-a.Y) - (b.Y-a.Y)*(c.X-a.X);
  const side = (a: Point, b: Point, c: Point) => Math.sign(cross(a, b, c));
  const n = vertices.length, next = (i: number) => vertices[(i + 1) % n];
  for (const [i, a] of vertices.entries()) {
    const b = next(i);
    if (!cross(a, b, next(i + 1))) return false;
    for (let j = i + 2; j < n; j++) {
      const c = vertices[j], d = next(j);
      if (a === d) continue;
      if (side(a,b,c) * side(a,b,d) <= 0 && side(c,d,a) * side(c,d,b) <= 0) return false;
    }
  }
  return true;
}

function areaSummary(page?: Data) {
  const list = page?.PolygonInfoList;
  if (!page || !Array.isArray(list) || !countOK(page, list.length) ||
      ('PolygonNum' in page && integer(page.PolygonNum) !== list.length)) return null;
  let active = 0, unknown = false;
  const labels = list.map((raw, i) => {
    const area = obj(raw), points = area?.PointList, on = flag(area?.Enabled);
    const known = area && Array.isArray(points) && integer(area.PointNum) === points.length;
    const valid = known && polygon(points);
    if (on === null || !known || (on && !valid)) unknown = true;
    if (on && valid) active++;
    return 'Area ' + (i + 1) + ' ' + state(on) + (valid ? ' (polygon)' : on === false && known ? '' : ' (shape unverified)');
  });
  return {label: labels.join(' · ') || 'No areas reported', active: active > 0 ? true : unknown ? null : false, unknown};
}

// Preserve nonzero seconds so small gaps remain visible. Camera schedules
// use 23:59:59 as the end of the day, also written 24:00:00.
const clock = (v: string) => v.endsWith(':00') ? v.slice(0, 5) : v;
function groupedHours(hours: string[]) {
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], parts: string[] = [];
  for (let start = 0; start < names.length;) {
    let end = start;
    while (end + 1 < names.length && hours[end + 1] === hours[start]) end++;
    parts.push(names[start] + (end > start ? '–' + names[end] : '') + ' ' + hours[start]);
    start = end + 1;
  }
  return parts.join(' · ');
}

// Alibi uses 1–7 for Monday–Sunday. Disabled days and slots never add coverage.
// Reject gaps in the evidence (duplicate days, incomplete slot lists, bad flags).
function week(x?: Data, warning = false) {
  if (!x || !Array.isArray(x.Days) || x.Days.length !== 7 || !countOK(x, 7) || enabled(x) === null) return null;
  const seen = new Set<number>(), hours: string[] = [];
  let full = 0, active = 0;
  for (const d of x.Days) {
    const day = obj(d), id = integer(day?.ID), slots = day?.TimeSectionInfos;
    if (!day || !id || id > 7 || seen.has(id) || enabled(day) === null || !Array.isArray(slots)
      || !slots.length || !countOK(day, slots.length) || (warning && slots.length > 4)) return null;
    seen.add(id);
    const ranges: [string, string][] = [];
    for (const s of slots) {
      const slot = obj(s), begin = time(slot?.Begin), end = time(slot?.End);
      if (!slot || !begin || !end || end < begin || enabled(slot) === null || (warning && !('Enabled' in slot))) return null;
      if (enabled(x) && enabled(day) && enabled(slot) && end > begin) ranges.push([begin, end === '23:59:59' ? '24:00:00' : end]);
    }
    if (ranges.length) active++;
    const merged: [string, string][] = [];
    for (const [begin, end] of ranges.sort()) {
      const last = merged.at(-1);
      if (!last || begin > last[1]) merged.push([begin, end]);
      else if (end > last[1]) last[1] = end;
    }
    if (merged.length === 1 && merged[0][0] === '00:00:00' && merged[0][1] === '24:00:00') full++;
    hours[id - 1] = merged.map(([a,b]) => clock(a) + '–' + clock(b)).join(', ') || 'off';
  }
  return {all: full === 7, hours: groupedHours(hours),
    label: !enabled(x) ? 'off' : full === 7 ? '24/7' : !active ? 'no hours' : 'hours on ' + active + '/7 days'};
}

function actions(x?: Data) {
  if (!x || !Array.isArray(x.Actions) || !countOK(x, x.Actions.length)) return null;
  const found = new Map<number, Data>();
  for (const raw of x.Actions) {
    const a = obj(raw), id = integer(a?.ActID);
    if (!a || id === null || found.has(id)) return null;
    found.set(id, a);
  }
  return found;
}

function warning(link: ReturnType<typeof actions>, kind: 'sound' | 'light') {
  if (!link) return null;
  const voice = kind === 'sound', action = link.get(voice ? 24 : 25), plan = link.get(voice ? 28 : 29);
  const switchText = (a: Data) => {
    const param = obj(a.ActParam), on = flag(a.Enabled);
    if (on === null || (param && 'Enabled' in param && flag(param.Enabled) === null)) return null;
    return state(on) + (param && 'Enabled' in param && enabled(param) !== on ? ' (inner switch ' + state(enabled(param)) + ')' : '');
  };
  const act = action ? switchText(action) : 'absent';
  if (!act) return null;
  const prefix = 'action ' + act + ', plan ';
  if (!plan) return prefix + 'absent';
  const p = obj(plan.ActParam), mode = integer(p?.TimeMode), sw = switchText(plan);
  const hours = week(voice ? obj(p?.AudioCustomInfo) : obj(obj(p?.LightCustomInfo)?.LightWeekPlanInfo), true);
  if (!sw || !hours || (mode !== 0 && mode !== 1)) return null;
  return prefix + sw + (mode === 0 ? ' (' + hours.label + ')' : ' (non-weekly mode)');
}

const FRESH_MS = 5 * 60_000;
const at = (s?: string | null) => s && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(s)
  && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 19) === s.slice(0, 19) ? Date.parse(s) : NaN;
const serial = (s?: CamSettings) => s?.identity?.observedSerial?.trim().toUpperCase();
function inspect(read: ShopRead, device: typeof SHOP_DEVICES[number], now: number): ShopRow {
  const {id, name, model} = device, s = read[id];
  const row: ShopRow = {id, name, identity: false, complete: false, motion: 'unknown', intrusion: 'unknown',
    grid: 'unknown', motionHours: 'unknown', intrusionHours: 'unknown',
    sound: 'unknown', light: 'unknown', override: 'unknown', areas: 'unknown', activeArea: null,
    allDay: null, issues: [], comparison: 'none', changes: []};
  if (!s) { row.issues.push('No live read.'); return row; }
  const i = s.identity;
  row.identity = s.unit?.trim().toUpperCase() === SHOP_UNIT && s.camera === name && s.model === model &&
    i?.verified === true && !!serial(s) && i.storedSerial === i.observedSerial &&
    !SHOP_DEVICES.some(d => d.id !== id && serial(read[d.id]) === serial(s));
  if (!row.identity) { row.issues.push('Check shop unit, camera, model and unique verified serial.'); return row; }
  if (!s.firmware?.trim()) { row.issues.push('Missing firmware version.'); return row; }
  const caps = s.supports;
  if (!Array.isArray(caps?.grid) || caps.grid.length !== 2 || caps.grid.some(n => integer(n) === null)
      || integer(caps?.areas) === null || typeof caps?.talk !== 'boolean') row.issues.push('Incomplete capability data.');
  const end = at(s.readAt);
  if (!(end <= now && end >= now - FRESH_MS)) { row.issues.push('Missing or stale timestamp. Read again.'); return row; }
  if (s.partial || s.unavailable.length) row.issues.push('Incomplete camera read.');
  const pages: Record<string, Data | undefined> = {};
  for (const key of SHOP_KEYS) {
    const found = s.pages.filter(p => p.key === key), stamp = at(found[0]?.readAt);
    if (found.length === 1 && stamp >= now - FRESH_MS && stamp <= end && !s.unavailable.some(p => p.key === key))
      pages[key] = obj(found[0].data);
    if (!pages[key]) row.issues.push('Missing, duplicate or stale ' + key + '.');
  }
  for (const kind of ['motion', 'intrusion'] as const) {
    const rule = flag(pages[kind]?.Enabled), plan = week(pages[kind + 'Plan']);
    row[kind] = 'Rule ' + state(rule) + ', plan ' + (plan?.label ?? 'unknown');
    row[kind === 'motion' ? 'motionHours' : 'intrusionHours'] = plan?.hours ?? 'unknown';
    if (rule === null || !plan) row.issues.push('Check ' + kind + ' rule and weekly plan.');
    else if (kind === 'intrusion') row.allDay = rule && plan.all;
  }
  const grid = pages.motionGrid;
  if (grid) {
    const on = flag(grid.Enabled), sensitivity = integer(grid.Sensitivity);
    const reported = 'Sensitivity' in grid;
    const valid = sensitivity !== null && sensitivity <= 100;
    row.grid = 'Grid switch ' + state(on) + (reported ? ', sensitivity ' + (valid ? sensitivity : 'unknown') : '') +
      ' · coverage unverified';
    if (on === null || (reported && !valid)) row.issues.push('Check motion grid settings.');
  }
  const areas = areaSummary(pages.intrusionAreas);
  row.areas = areas?.label ?? 'unknown';
  row.activeArea = areas?.active ?? null;
  if (!areas || areas.unknown) row.issues.push('Check intrusion area switches and shapes.');
  const override = integer(pages.arming?.Mode);
  if (override === null) row.issues.push('Unknown disarm override.');
  else row.override = override === 0 ? 'Off' : 'Mode ' + override + ' can hold warnings off';
  const intrusion = actions(pages.intrusionLink), motion = actions(pages.motionLink);
  // supports.light also counts generic illuminators. A complete, sound-only
  for (const kind of ['sound', 'light'] as const) {
    const supported = s.supports?.[kind];
    const intr = warning(intrusion, kind), mot = warning(motion, kind);
    const capability = supported === true ? (kind === 'light' ? 'Light control reported' : 'Support reported') : 'Support unconfirmed';
    row[kind] = capability +
      ' · Intrusion ' + (intr ?? 'unknown') + ' · Motion ' + (mot ?? 'unknown');
    if (!intr || !mot || typeof supported !== 'boolean' || !intrusion?.has(kind === 'sound' ? 28 : 29))
      row.issues.push('Check ' + kind + ' links and plans.');
  }
  row.complete = !row.issues.length;
  return row;
}

// Object key order varies in JSON responses. Array order and all fields matter.
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  const x = obj(v);
  return x ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canonical(x[k])])) : v;
}
const same = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

export function shopCheck(current: ShopRead, before?: ShopRead, now = Date.now(), scope: 'full' | 'working-pilot' = 'full'): ShopRow[] {
  const devices = scope === 'working-pilot' ? SHOP_PILOT_DEVICES : SHOP_DEVICES;
  return devices.map(device => {
    const row = inspect(current, device, now);
    if (!before) return row;
    row.comparison = 'unknown';
    const a = before[device.id], b = current[device.id];
    if (!a || !b) return row;
    const captured = at(a.readAt);
    // An older baseline remains valid if it was complete when captured.
    if (!inspect(before, device, captured).complete) { row.issues.push('Missing complete baseline.'); return row; }
    if (!same(a.identity, b.identity) || a.camera !== b.camera || a.model !== b.model || a.unit !== b.unit) row.changes.push('identity');
    if (a.firmware !== b.firmware) row.changes.push('firmware');
    if (!same(a.supports, b.supports)) row.changes.push('capabilities');
    if (!row.complete) return row;
    if (!b.pages.filter(p => SHOP_KEYS.includes(p.key)).every(p => at(p.readAt) > captured)) {
      row.issues.push('Read every page again after the baseline.');
      return row;
    }
    for (const key of SHOP_KEYS) {
      const data = (s: CamSettings) => s.pages.find(p => p.key === key)?.data;
      if (!same(data(a), data(b))) row.changes.push(key);
    }
    row.comparison = row.changes.length ? 'changed' : 'same';
    return row;
  });
}
