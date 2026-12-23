// InHand router facts for the unit card and the Link router list (cos-router-details, Tech Check).
// Owner and IT only. Best-effort: when it cannot be read, the card says so and nothing else changes.
import {INHAND_ROUTER_FRESHNESS_MS, inhandRouterBrand} from './inhandRouterStatus';
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-router-details';
/** The one command COS sends to InHand (James, 12 Dec 2026). Owner and IT only; every rule is checked on the server. */
const RESTART_URL = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-router-restart';
/** The pull runs every 30 minutes. Two missed pulls and the reading is no longer called current. */
export const ROUTER_DETAIL_FRESH_MS = INHAND_ROUTER_FRESHNESS_MS;

export type RouterSignal = {level?: number; radio?: string; band?: string; rsrp?: number; rsrq?: number; sinr?: number; ts?: string};
export type RouterDetail = {
  unit: string; serial: string; productEntry?: boolean; model?: string; status?: 'online' | 'offline'; at?: string;
  ip?: string; ipFrom?: 'inhand' | 'cos'; cosDiffers?: boolean; port: number;
  sig?: RouterSignal; carrier?: string; fw?: string; gps?: {lat: number; lng: number; t?: string}; detailsAt?: string;
  /** Recent days (last 7) this router dropped overnight and came back in daylight: two or more means power, not the router. */
  nightDrops?: number;
  /** COS knows this router's InHand id, so a restart can be asked for (the server still checks it is online). */
  canRestart?: boolean;
  /** The last restart COS sent to this router, and who asked. */
  restartAt?: string; restartBy?: string;
  /** The other unit whose cameras are on this router's live address, when this unit's own cameras are not: the link is in doubt. */
  linkDoubt?: string; issue?: string;
};
export type UnmatchedRouter = {serial: string; name: string | null; model: string | null; online: boolean; lastSeen: string | null; at: string};
/** `restartShopOnly`: the restart is in its shop trial, so it is offered only on a unit in the shop (the server enforces it). */
export type RouterChecks = {
  hold?: string; site?: string; priorLabel?: string; category?: string; reportedBy?: string; sharedWith?: string;
  cameras?: number; cameraId?: string; ipAgrees?: boolean; provider?: string; serialEntry?: boolean; allowProduct?: boolean;
};
export type RouterInventory = {checks?: RouterChecks; productId: string; label: string; unit?: string; placement: 'FIELD' | 'SHOP'; issue?: string};
export type RouterDetails = {inventory?: RouterInventory[]; routers: RouterDetail[]; unmatched: UnmatchedRouter[]; units: string[]; restartShopOnly: boolean};
export type RouterDetailsResult = {ok: true; data: RouterDetails} | {ok: false; denied: boolean; message: string};

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const str = (v: unknown, max = 120) => typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
const time = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : undefined;
const fin = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : undefined;

/** Same key the board uses for a unit: whole name, spaces collapsed, case ignored. */
export const unitKeyOf = (name: string) => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();

// A label can change, and more than one camera shares a router. Only the stored unit
// association can connect them. Preserve disputed rows for review without selecting a winner.
export function indexRouters(routers: RouterDetail[]): Map<string, RouterDetail> {
  const byUnit = new Map<string, RouterDetail>();
  const serials = new Map<string, number>();
  for (const r of routers) {
    const serial = r.serial.trim().toUpperCase();
    serials.set(serial, (serials.get(serial) || 0) + 1);
  }
  for (const r of routers) {
    const key = unitKeyOf(r.unit), serial = r.serial.trim().toUpperCase();
    if (!key) continue;
    if (byUnit.has(key)) {
      byUnit.set(key, {unit: r.unit, serial: '', port: 8080, issue: 'Multiple routers are saved for this unit. Check the serial on the installed router.'});
    } else if (!serial || serials.get(serial) !== 1) {
      byUnit.set(key, {unit: r.unit, serial, port: 8080, issue: 'This router serial is missing or assigned more than once. Check the installed serial.'});
    } else byUnit.set(key, r);
  }
  return byUnit;
}

export function routerCurrent(r: RouterDetail | null | undefined, now = Date.now()) {
  if (!r?.at || !r.status || r.issue || r.linkDoubt || inhandRouterBrand(null, r.model) !== 'other') return false;
  const at = Date.parse(r.at);
  return Number.isFinite(at) && at <= now && now - at <= ROUTER_DETAIL_FRESH_MS;
}

function parseInventory(rows: unknown): RouterInventory[] {
  if (!Array.isArray(rows)) throw Error('Router inventory unavailable');
  const ids = new Set<string>(), units = new Set<string>();
  return rows.map(row => {
    const productId = str(row?.productId, 32), label = str(row?.label, 160), unit = str(row?.unit, 80);
    const placement = row?.placement;
    if (row?.unit?.length > 80 || row?.productId?.length > 32 || !productId || !/^\d+$/.test(productId) || ids.has(productId) || !label ||
        (placement !== 'FIELD' && placement !== 'SHOP') || (unit && units.has(unitKeyOf(unit)))) throw Error('Invalid router inventory');
    ids.add(productId);
    if (unit) units.add(unitKeyOf(unit));
    const c = row.checks;
    const checks: RouterChecks | undefined = placement === 'FIELD' && c && typeof c === 'object' && !Array.isArray(c) ? {
      hold: str(c.hold, 40), site: str(c.site, 250), priorLabel: str(c.priorLabel, 160), category: str(c.category, 100),
      reportedBy: str(c.reportedBy, 240), sharedWith: str(c.sharedWith, 240),
      cameras: Number.isSafeInteger(c.cameras) && c.cameras >= 0 ? c.cameras : undefined,
      cameraId: typeof c.cameraId === 'string' && /^[1-9]\d{0,14}$/.test(c.cameraId) ? c.cameraId : undefined,
      ipAgrees: c.ipAgrees === true, provider: str(c.provider, 32), serialEntry: c.serialEntry === true, allowProduct: c.allowProduct === true,
    } : undefined;
    return {productId, label, unit, placement, issue: str(row.issue, 240), ...(checks && {checks})};
  });
}

export function parseRouterDetails(value: unknown): RouterDetails {
  const v = value as Record<string, unknown>;
  if (!v || !Array.isArray(v.routers) || !Array.isArray(v.unmatched) || !Array.isArray(v.units)) throw Error('Router details unavailable');
  const routers = (v.routers as any[]).flatMap((r): RouterDetail[] => {
    const unit = str(r?.unit, 80), serial = str(r?.serial, 40);
    if (!unit || !serial) return [];
    if (r.unit.trim().length > 80 || r.serial.trim().length > 40) throw Error('Router identity exceeds maximum length');
    const s = r.sig && typeof r.sig === 'object' ? r.sig : null;
    const sig: RouterSignal | undefined = s ? {level: fin(s.level), radio: str(s.radio, 8), band: str(s.band, 8), rsrp: fin(s.rsrp), rsrq: fin(s.rsrq), sinr: fin(s.sinr), ts: time(s.ts)} : undefined;
    const g = r.gps && typeof r.gps === 'object' ? r.gps : null;
    const gps = g && fin(g.lat) !== undefined && fin(g.lng) !== undefined && Math.abs(g.lat) <= 90 && Math.abs(g.lng) <= 180 ? {lat: g.lat, lng: g.lng, t: time(g.t)} : undefined;
    return [{
      unit, serial, ...(r.productEntry === true && {productEntry:true}), model: str(r.model, 40),
      status: r.status === 'online' || r.status === 'offline' ? r.status : undefined, at: time(r.at),
      ip: typeof r.ip === 'string' && IPV4.test(r.ip) ? r.ip : undefined,
      ipFrom: r.ipFrom === 'inhand' || r.ipFrom === 'cos' ? r.ipFrom : undefined, cosDiffers: r.cosDiffers === true,
      port: 8080, sig, carrier: str(r.carrier, 24), fw: str(r.fw, 24), gps, detailsAt: time(r.detailsAt),
      nightDrops: typeof r.nightDrops === 'number' && r.nightDrops > 0 && r.nightDrops <= 7 ? Math.round(r.nightDrops) : undefined,
      canRestart: r.canRestart === true ? true : undefined, restartAt: time(r.restartAt), restartBy: str(r.restartBy, 120),
      linkDoubt: str(r.linkDoubt, 200),
    }];
  });
  const unmatched = (v.unmatched as any[]).flatMap((u): UnmatchedRouter[] => {
    const serial = str(u?.serial, 40);
    return serial && /^[A-Z0-9-]{6,40}$/.test(serial) ? [{serial, name: str(u.name, 80) ?? null, model: str(u.model, 24) ?? null,
      online: u.online === true, lastSeen: time(u.lastSeen) ?? null, at: time(u.at) ?? ''}] : [];
  });
  const units = (v.units as unknown[]).flatMap(u => typeof u === 'string' && u.trim() ? [u.trim().slice(0, 80)] : []);
  const inventory = v.inventory === undefined ? undefined : parseInventory(v.inventory);
  if (inventory) {
    const byUnit = new Map(inventory.filter(item => item.unit).map(item => [unitKeyOf(item.unit!), item]));
    for (const r of routers) {
      const item = byUnit.get(unitKeyOf(r.unit));
      r.issue = item ? item.issue : 'No exact mHelp Product ID link. Confirm the unit and installed router serial.';
      if (r.issue || r.linkDoubt) r.canRestart = undefined;
    }
  }
  return {routers, unmatched, units, inventory, restartShopOnly: v.restartShopOnly !== false};
}

async function call(body: unknown, fetcher: typeof fetch, token?: string | null, url = URL_) {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) return {status: 401, json: {error: 'Sign in to COS to continue.'}};
  const response = await fetcher(url, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
  let json: any = null;
  try { json = await response.json(); } catch { /* no body */ }
  return {status: response.status, json};
}

export async function readRouterDetails(fetcher: typeof fetch = fetch, token?: string | null): Promise<RouterDetailsResult> {
  try {
    const {status, json} = await call({action: 'read'}, fetcher, token);
    if (status === 200) return {ok: true, data: parseRouterDetails(json)};
    return {ok: false, denied: status === 401 || status === 403, message: (json && typeof json.error === 'string' && json.error) || 'Router details are unavailable right now.'};
  } catch { return {ok: false, denied: false, message: 'Router details are unavailable right now.'}; }
}

export async function linkRouter(unit: string, serial: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<{ok: boolean; message: string}> {
  try {
    const {status, json} = await call({action: 'link', unit, serial}, fetcher, token);
    const message = (json && (typeof json.message === 'string' ? json.message : typeof json.error === 'string' ? json.error : '')) || 'The link could not be saved.';
    return {ok: status === 200 && json?.ok === true, message};
  } catch { return {ok: false, message: 'The link could not be saved. Check your connection and try again.'}; }
}

/** Ask InHand to restart one unit's router. `ok` only when the restart was sent; the message is the server's own words. */
export async function restartRouter(unit: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<{ok: boolean; message: string}> {
  try {
    const {status, json} = await call({action: 'restart', unit}, fetcher, token, RESTART_URL);
    const message = (json && (typeof json.message === 'string' ? json.message : typeof json.error === 'string' ? json.error : '')) || 'The restart was not sent.';
    return {ok: status === 200 && json?.ok === true, message};
  } catch { return {ok: false, message: 'The restart was not sent. Check your connection and try again.'}; }
}

/** Signal in plain words, by LTE RSRP when known, else InHand's 0-5 level. */
export function signalWord(sig?: RouterSignal): 'Good' | 'Fair' | 'Poor' | null {
  if (!sig) return null;
  if (sig.rsrp !== undefined) return sig.rsrp >= -90 ? 'Good' : sig.rsrp >= -105 ? 'Fair' : 'Poor';
  if (sig.level !== undefined) return sig.level >= 4 ? 'Good' : sig.level >= 2 ? 'Fair' : 'Poor';
  return null;
}

/** Miles between two points. */
export function milesBetween(a: {lat: number; lng: number}, b: {lat: number; lng: number}): number {
  const r = (d: number) => d * Math.PI / 180, R = 3958.8;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}

/** A suggested COS unit for an unlinked InHand router: same name once spaces and case are ignored, and only if exactly one. */
export function suggestUnit(name: string | null, units: string[]): string | null {
  if (!name) return null;
  const key = name.replace(/[^A-Za-z0-9]/g, '').toUpperCase().replace(/^SS(?=\d)/, 'SOLARSPOTTER');
  const hits = units.filter(u => u.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === key);
  return hits.length === 1 ? hits[0] : null;
}

/** 7 days of one router's signal, hourly, for the unit card (James, 25 Nov: tell a failing antenna from a one-off drop). */
export type TrendPoint = {t: string; rsrp?: number; level?: number; on: boolean};
export type RouterTrend = {unit: string; since: string | null; points: TrendPoint[]; recent: number | null; before: number | null;
  verdict: 'none' | 'offline' | 'young' | 'worse' | 'better' | 'steady'};
const VERDICTS = new Set(['none', 'offline', 'young', 'worse', 'better', 'steady']);
export function parseTrend(json: any): RouterTrend | null {
  if (!json || typeof json !== 'object' || !Array.isArray(json.points)) return null;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > -200 && v < 100 ? v : undefined;
  const points: TrendPoint[] = json.points.slice(-200).filter((p: any) => p && typeof p.t === 'string' && Number.isFinite(Date.parse(p.t)))
    .map((p: any) => ({t: p.t, rsrp: num(p.rsrp), level: typeof p.level === 'number' && p.level >= 0 && p.level <= 5 ? p.level : undefined, on: p.on === true}));
  return {unit: String(json.unit || ''), since: typeof json.since === 'string' ? json.since : null, points,
    recent: num(json.recent) ?? null, before: num(json.before) ?? null, verdict: VERDICTS.has(json.verdict) ? json.verdict : 'none'};
}
export async function readRouterTrend(unit: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<RouterTrend | null> {
  try {
    const {status, json} = await call({action: 'trend', unit}, fetcher, token);
    return status === 200 ? parseTrend(json) : null;
  } catch { return null; }
}
/** The trend in one plain sentence. */
export function trendWords(t: RouterTrend | null): string {
  if (!t) return '';
  const d = t.recent !== null && t.before !== null ? Math.abs(Math.round(t.recent - t.before)) : 0;
  switch (t.verdict) {
    case 'worse': return 'Getting weaker: about ' + d + ' dB below the week before. A slow drop like this usually means the antenna, its cable or something new blocking it.';
    case 'better': return 'Better than the week before by about ' + d + ' dB.';
    case 'steady': return 'Steady over the week.';
    case 'offline': return 'Offline for most of the last day, so there is no recent signal to compare.';
    case 'young': return 'Signal history started ' + (t.since ? new Date(t.since).toLocaleDateString() : 'recently') + '; the week fills in day by day.';
    default: return 'No signal history yet.';
  }
}

/** The power advice for a router that drops overnight (James, 26 Nov: bring a battery, not a router). */
export function powerHint(nightDrops: number | undefined): string {
  return nightDrops && nightDrops >= 2
    ? 'Dropped overnight on ' + nightDrops + ' of the last 7 days and came back after sunrise: almost always power (a weak battery or a dirty or shaded solar panel), not the router. Bring a charged battery and check the panel.'
    : '';
}
