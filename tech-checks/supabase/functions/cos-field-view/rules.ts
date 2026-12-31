// Pure rules for cos-field-view (tested by rules_test.mjs).
export type WallRow = {camera_device_id: number; unit_key: string; camera: string; placement: string | null; customer: string | null;
  taken_at: string | null; tried_at: string | null; ok: boolean; error: string | null};
export type Ask = {action: 'units'} | {action: 'unit'; unit: string} | {action: 'pictures'; unit: string};

const UNIT = /^[A-Za-z0-9][A-Za-z0-9 ._#()\/-]{1,59}$/;
/** What the screen sent, checked. A unit is named as COS names it; nothing else is taken from the request. */
export function readAsk(v: unknown): Ask | null {
  const a = v as {action?: unknown; unit?: unknown};
  if (a?.action === 'units') return {action: a.action};
  if ((a?.action === 'unit' || a?.action === 'pictures') && typeof a.unit === 'string' && UNIT.test(a.unit.trim())) return {action: a.action, unit: a.unit.trim()};
  return null;
}
export const sameUnit = (a: string, b: string) => a.replace(/[^a-z0-9]/gi, '').toUpperCase() === b.replace(/[^a-z0-9]/gi, '').toUpperCase();
export const thumbPath = (id: number, takenAt: string) => 'thumbs/' + id + '-' + Math.floor(Date.parse(takenAt) / 1000) + '.jpg';
/** One line per unit for the search list: its name, customer, where it is and how many cameras COS can picture. */
export function unitList(rows: WallRow[]) {
  const by = new Map<string, {unit: string; customer: string; placement: string; cameras: number; newest: string | null}>();
  for (const r of rows) {
    if (!r.unit_key) continue;
    const u = by.get(r.unit_key) ?? {unit: r.unit_key, customer: r.customer ?? '', placement: r.placement ?? '', cameras: 0, newest: null};
    u.cameras++;
    if (r.taken_at && (!u.newest || r.taken_at > u.newest)) u.newest = r.taken_at;
    if (!u.customer && r.customer) u.customer = r.customer;
    by.set(r.unit_key, u);
  }
  return [...by.values()].sort((a, b) => a.unit.localeCompare(b.unit, 'en', {numeric: true}));
}
/** Why a picture did not come, in plain words a tech can act on. Never an address or a password. */
export function plainError(e: string | null | undefined): string {
  const t = String(e ?? '').toLowerCase();
  if (!t) return '';
  if (/password|401|403|refused cos|login/.test(t)) return 'The camera turned COS\u2019s login away. Tell IT.';
  if (/did not answer|timed out|timeout|no route|unreachable|refused/.test(t)) return 'The camera did not answer. Check its power and the router.';
  if (/stopped sending|no video|no picture/.test(t)) return 'The camera answers but sends no video. Restart it, or tell IT.';
  return 'No picture came back.';
}

// Snipers and CAM Vs (James, 31 Dec 2026: "yes" to adding them). One COS record per unit; each camera behind its own router
// port, pictured by cos-camera-wall (avigilon.ts), or the last Watchful alarm picture when there is no direct one in 3 hours.
export type AvUnit = {camera_device_id: number; unit_key: string; placement: string | null; customer: string | null};
export type AvPic = {device: number; unit: string; port: number; camera: string; at: string; url: string | null; skip: string | null; src?: 'direct' | 'watchful'};
/** Search list lines for Snipers / CAM Vs: cameras = pictures COS keeps for the unit (at least 1). */
export function avigUnitList(units: AvUnit[], pics: AvPic[]) {
  return units.map(u => {
    const mine = pics.filter(p => p.device === u.camera_device_id);
    const newest = mine.reduce<string | null>((a, p) => !a || p.at > a ? p.at : a, null);
    return {unit: u.unit_key, customer: u.customer ?? '', placement: u.placement ?? '', cameras: Math.max(1, mine.length), newest};
  });
}
/** One unit's Sniper / CAM V cameras as the screen draws them. Never an address or port. */
export function avigCameras(unit: AvUnit, pics: AvPic[]) {
  return pics.filter(p => p.device === unit.camera_device_id).sort((a, b) => a.camera.localeCompare(b.camera, 'en', {numeric: true}))
    .map((p, i) => ({id: p.device + '-' + (i + 1), camera: unit.unit_key + ' ' + p.camera, takenAt: p.at || null, triedAt: null, ok: !!p.url,
      why: p.skip === 'refused the login' ? plainError('login') : '', note: p.src === 'watchful' ? 'Last alarm picture from Watchful' : '',
      thumb: p.url, video: null, src: p.src ?? 'direct'}));
}
