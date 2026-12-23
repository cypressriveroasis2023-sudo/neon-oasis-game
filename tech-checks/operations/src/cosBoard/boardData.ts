import {readMhelpInventoryAuthority} from '../mhelpInventoryAuthority';
import {inventoryReview} from '../inventoryCheck';
import {inhandRouterReading} from '../inhandRouterStatus';
import type {CardNotice} from '../valarmPreview';
import {presentedCameraState, type CountUnit} from '../sharedFleetCounts';
import {unitVerdict, type UnitCameraStatus} from '../../shared/starUnitStatus';
import {exactUnitName, ROUTER_FRESHNESS_MS, type RouterRow} from '../../../supabase/functions/cos-operations-pages/routers';
import {CAMERA_FRESH_MS, RECON_FRESH_MS, type CameraRow} from '../cameraEvidence';
import type {MhelpAddressMapResult} from '../mhelpAddressMapPins';

/**
 * What the board screen is handed to draw.
 *
 * The board makes no calls of its own here. Shop or field, and up or down, come
 * from the same unit list the shared count reads (cameraFeedCensus), so a tile
 * on the board is always a slice of the app's own headline:
 *   Up = units online, Camera issues + Down = units offline, Unknown = unknown.
 */
import {boardPowerFor, type BoardPower} from './boardPower';

export type BoardVerdict = 'up' | 'issues' | 'down' | 'unknown';

export type BoardUnit = {
  /** The unit's own name in the camera feed. */
  k: string;
  /** What COS calls it, when a person corrected the provider's name. */
  nm?: string;
  /** Where the reading came from: Star4Live, COS's own IP check, or the Recon cloud. */
  s: 'v' | 'a' | 'r';
  o: string;
  pl: 'field' | 'shop';
  st: string;
  /** What the provider itself says, before anything a person set by hand: place, site and IP. */
  fp: 'field' | 'shop';
  fst: string;
  fip: string;
  n: number; on: number; off: number;
  /**
   * `t` is the reading time. `lo` is the last proof of a connection, in seconds,
   * and `lv` names who reported it. Both are 0 / '' when there is no proof.
   * `lr` is an offline reading time, shown apart from last seen. 0 when there is none.
   */
  t: number; lo: number; lv: string; lr: number;
  ip: string;
  /** Counted cameras that are not online, by name. */
  bad: string;
  pid: string;
  valarm?: readonly CardNotice[];
  fl: string;
  vd: BoardVerdict;
  /** In the shop and its cameras are answering. */
  so: boolean;
  /** Left out of every total: DO NOT USE or a named exception. */
  x: boolean;
  /** Which parts a person set by hand in COS, and each of those edits with who made it and when. */
  he: string[];
  hx: BoardHandEdit[];
  /** The address a person typed for this unit, and the revision the next address edit must name. */
  ta: string;
  ar: string | null;
  /** The point COS matched to an address typed by hand. */
  hp?: [number, number];
  ad?: string;
  rs: string; rt: number; rr: string; ro: number; rm: string; ri: ''; rp: '';
  /**
   * Set when COS's own check has gone quiet and the router's own report is what this
   * line shows: `t` is then the router report's time and `wt` the check's last answer.
   */
  w?: 'r'; wt?: number;
  /** Helios only: the Victron battery and solar reading for this unit, matched by exact Helios number. */
  pw?: BoardPower;
};

/** One hand edit that is in force. `at` is in milliseconds, 0 when the record has no time. */
export type BoardHandEdit = {f: string; b: string; by: string; role: string; at: number; why: string; pv: string};
export type BoardChange = BoardHandEdit & {k: string; nm: string};

/** p = the router's forwarded web port for this camera (1400/1500/1600/1700/1900), when COS knows it. */
export type BoardCamera = {deviceId?: number; name: string; type: string; model: string; fw: string; st: 1 | 0 | null; lo: number; p?: number};

export type BoardMhelpRecord = {
  review?: string;
  id: string; label: string; cat: string; flag: '' | 'D' | 'M'; place: 'field' | 'shop';
  cust: string; addr: string; lat: number; lng: number; pk: '' | 'm' | 'r';
};

export type BoardMhelp = {
  meta: {at: number; total: number; field: number; shop: number; stands: number; standsField: number};
  recs: BoardMhelpRecord[];
  fieldSupport: BoardMhelpRecord[];
  shopSupport: BoardMhelpRecord[];
  observedMs: number;
  complete: boolean;
  sourceSha: string;
};

export type BoardData = {
  /** gen and v are times in seconds. rl says whether Fleet has read the routers yet. */
  meta: {gen: number; v: number; rl: boolean};
  units: BoardUnit[];
  cameras: Record<string, BoardCamera[]>;
  mhelp: BoardMhelp | null;
  /** Every hand edit in force across the fleet, newest first. */
  changes: BoardChange[];
  /** Camera-health rows, so an offline camera can be given its own last-online time. */
  health: readonly CameraRow[];
};

export type BoardTally = {up: number; issues: number; down: number; unknown: number; shop: number; shopOnline: number; excluded: number};

type Row = Record<string, unknown>;
const record = (value: unknown): value is Row => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const line = (value: unknown) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
const seconds = (value: unknown) => {
  const at = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? Math.round(at / 1000) : 0;
};

/** A time the feed already carries, in seconds. 0 when it is missing or still in the future. */
const pastSeconds = (value: unknown, nowMs: number) => {
  const sec = seconds(value);
  return sec > 0 && sec * 1000 <= nowMs + 60_000 ? sec : 0;
};

const SEEN_CLOCK = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', weekday: 'short', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: '2-digit', hour12: true,
});

/**
 * Which already-synced feed a last-connected time came from.
 * Live camera health only labels a provider Star4Live or Reconeyez
 * (`cameraEvidence`). VCC is accepted if a row ever arrives with that name;
 * the live read does not send it. COS check is a proof this program made:
 * a successful port probe, or a direct check that found the unit online.
 */
const providerVia = (source: string): 'Star4Live' | 'VCC' | 'Reconeyez' | null => {
  const name = source.trim().toLowerCase().replace(/\s+/g, ' ');
  if (name === 'star4live' || name === 'vigilant_star4live') return 'Star4Live';
  if (name === 'reconeyez' || name === 'recon') return 'Reconeyez';
  if (name === 'vcc' || name === 'vigilant control center' || name === 'vigilant_control_center' || name === 'videocloud' || name === 'video cloud') return 'VCC';
  return null;
};

export type LastSeen = {sec: number; via: string; read: number};

/** An offline observation, kept off the last-seen line. 0 when there is none. */
function offlineReading(unit: UnitCameraStatus, nowMs: number): number {
  if (unit.directCheck?.status === 'offline') {
    const at = pastSeconds(unit.directCheck.at, nowMs);
    if (at) return at;
  }
  if ((unit.online || 0) === 0 && (unit.offline || 0) > 0) return pastSeconds(unit.observedAt, nowMs);
  return 0;
}

/**
 * Last time this unit was connected, from data the board is already handed.
 * `nowMs` is the feed clock, the same clock the list uses to judge a reading.
 * Nothing is guessed, and an offline reading is not a connection.
 *
 * 1. Newest provider `lastOnlineAt` on this unit's camera-health rows.
 *    Star4Live and Reconeyez are what the live read sends. VCC is accepted too.
 * 2. `latestOnline` on a Star4Live or VCC row, when that read includes it.
 *    The sync stores it, and the health read does not send it yet.
 * 3. Only when neither provider has a time: a successful port probe
 *    (`serviceEvidence.lastOnlineAt`), or `directCheck.at` when that check
 *    was online. Labeled "COS check".
 * 4. Otherwise `sec` is 0 and the row says it was never recorded.
 * `read` is the offline observation, for a separate line. It never fills `sec`.
 */
export function lastSeenOf(unit: UnitCameraStatus, health: readonly CameraRow[] | null | undefined, nowMs: number): LastSeen {
  const key = exactUnitName(unit.unit);
  const read = offlineReading(unit, nowMs);
  let sec = 0;
  let via: 'Star4Live' | 'VCC' | 'Reconeyez' | '' = '';
  for (const row of health || []) {
    if (exactUnitName(row?.unit) !== key || !row.evidence || row.evidence.kind !== 'provider') continue;
    const who = providerVia(row.evidence.source || '');
    if (!who) continue;
    const at = pastSeconds(row.evidence.lastOnlineAt, nowMs);
    if (at > sec) { sec = at; via = who; }
    if (who === 'Reconeyez') continue;
    const star = pastSeconds((row as {latestOnline?: unknown}).latestOnline, nowMs);
    if (star > sec) { sec = star; via = 'Star4Live'; }
  }
  if (sec) return {sec, via, read};
  let check = 0;
  if (unit.directCheck?.status === 'online') {
    const at = pastSeconds(unit.directCheck.at, nowMs);
    if (at > check) check = at;
  }
  for (const row of health || []) {
    if (exactUnitName(row?.unit) !== key) continue;
    const probe = pastSeconds(row.serviceEvidence?.lastOnlineAt, nowMs);
    if (probe > check) check = probe;
  }
  return check ? {sec: check, via: 'COS check', read} : {sec: 0, via: '', read};
}

/**
 * One offline camera's own last-online time, in seconds. 0 when that camera has
 * none. This is never the unit's newest connection: a camera still online must
 * not lend its time to one that is off.
 */
export function offCameraSince(unitKey: string, cameraName: string, health: readonly CameraRow[] | null | undefined, nowMs: number): number {
  const unit = exactUnitName(unitKey);
  const name = exactUnitName(cameraName);
  if (!unit || !name) return 0;
  let best = 0;
  for (const row of health || []) {
    if (!row || exactUnitName(row.unit) !== unit || exactUnitName(row.name) !== name) continue;
    const at = pastSeconds(row.evidence?.lastOnlineAt, nowMs);
    if (at > best) best = at;
  }
  return best;
}

const seenClock = (sec: number) => {
  const parts = SEEN_CLOCK.formatToParts(new Date(sec * 1000));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value ?? '';
  return `${get('weekday')} ${get('month')}/${get('day')} ${get('hour')}:${get('minute')} ${get('dayPeriod')} CT`;
};

/** How long ago `sec` was, as `(1h 32m ago)`. Days drop the minutes. */
export function lastSeenAge(sec: number, nowMs: number): string {
  const mins = Math.max(0, Math.floor((nowMs / 1000 - sec) / 60));
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  const minutes = mins % 60;
  if (days > 0) return `(${days}d ${hours}h ago)`;
  if (hours > 0) return `(${hours}h ${minutes}m ago)`;
  return `(${minutes}m ago)`;
}

/** The down-row sentence. A missing time stays missing, and a real time names its source. */
export function lastSeenLine(sec: number, nowMs: number, via = ''): string {
  if (!Number.isFinite(sec) || sec <= 0) return 'Last seen: never recorded';
  return `Last seen ${seenClock(sec)}${via ? ` via ${via}` : ''} ${lastSeenAge(sec, nowMs)}`;
}

/** The same clock, without the "Last seen" prefix, for the unit card's label. */
export function lastSeenDetail(sec: number, nowMs: number, via = ''): string {
  if (!Number.isFinite(sec) || sec <= 0) return 'never recorded';
  return `${seenClock(sec)}${via ? ` via ${via}` : ''} ${lastSeenAge(sec, nowMs)}`;
}

/** An offline observation, worded so it cannot be read as a connection. */
export function offlineReadingLine(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '';
  return `Last reading (offline) ${seenClock(sec)}`;
}

const VERDICT: Record<UnitCameraStatus['state'], BoardVerdict> = {GREEN: 'up', YELLOW: 'issues', RED: 'down', UNKNOWN: 'unknown'};

type Call = {excluded: boolean; place: 'field' | 'shop'; verdict: BoardVerdict; online: number; offline: number; cameras: number};

/** Reconeyez reports by event, not on a clock, so it is judged by its own window. Everything else is polled. */
const freshWindow = (feed: UnitCameraStatus) => feed.source === 'reconeyez' ? RECON_FRESH_MS : CAMERA_FRESH_MS;

/**
 * One unit's place and verdict, decided the way selectFleetCounts decides it:
 * DO NOT USE and exceptions are out of every total, a shop unit is never down,
 * an unknown placement is Unknown, and a field unit is judged on its fresh camera readings.
 */
function call(feed: UnitCameraStatus, unit: CountUnit | undefined, now: number): Call {
  if (!unit) return {excluded: false, place: 'field', verdict: 'unknown', online: 0, offline: 0, cameras: feed.cameras || 0};
  const excluded = unit.exception === true || unit.doNotUse === true;
  if (unit.placement === 'shop') {
    return {excluded, place: 'shop', verdict: VERDICT[feed.state] || 'unknown', online: feed.online || 0, offline: feed.offline || 0, cameras: feed.cameras || 0};
  }
  if (unit.placement === 'unknown') {
    return {excluded, place: 'field', verdict: 'unknown', online: 0, offline: 0, cameras: unit.cameras.length};
  }
  const states = unit.cameras.map(camera => presentedCameraState(camera, now, freshWindow(feed)));
  const online = states.filter(state => state === 'online').length;
  const offline = states.filter(state => state === 'offline').length;
  return {excluded, place: 'field', verdict: VERDICT[unitVerdict(online, offline, states.length - online - offline)], online, offline, cameras: states.length};
}

function cameraRows(feed: UnitCameraStatus, now: number): BoardCamera[] {
  // The server projects both arrays in the same order, including removed rows.
  const ids = (feed.deviceIds || []).map(Number);
  const aligned = ids.length === feed.cameraList?.length && ids.every(n => Number.isSafeInteger(n) && n > 0) && new Set(ids).size === ids.length;
  return (feed.cameraList || []).map((camera, index) => {
    const state = camera.removed ? 'unknown' : presentedCameraState({state: camera.status, observedAt: feed.observedAt}, now, freshWindow(feed));
    return {
      ...(aligned ? {deviceId: ids[index]} : {}),
      name: camera.name,
      type: camera.removed ? 'Taken off this unit by hand' : camera.atSite === false ? 'In the shop, not at the site' : '',
      model: '', fw: '',
      st: state === 'online' ? 1 : state === 'offline' ? 0 : null,
      lo: 0,
      ...(typeof camera.port === 'number' && [1400, 1500, 1600, 1700, 1900].includes(camera.port) ? {p: camera.port} : {}),
    };
  });
}

function notOnline(feed: UnitCameraStatus, place: 'field' | 'shop', now: number): string {
  const listed = (feed.cameraList || []).filter(camera => !camera.removed && (place !== 'field' || camera.atSite !== false));
  const names = listed.length
    ? listed.filter(camera => presentedCameraState({state: camera.status, observedAt: feed.observedAt}, now, freshWindow(feed)) !== 'online').map(camera => camera.name)
    : (feed.down || []).map(camera => camera.name);
  return names.map(name => line(name).replace(/;/g, ',')).filter(Boolean).join(';');
}

/**
 * The router's own cloud report. InHand is pulled every 30 minutes and does not
 * go through COS's checker, so it still arrives when the checker cannot reach a
 * carrier. No other router source counts: the rest are COS's own probe or imports.
 */
export const ROUTER_WITNESS_SOURCE = 'InHand live pull';
/** A pull every 30 minutes, so a report older than 45 is no longer current. */
export const ROUTER_WITNESS_FRESH_MS = 45 * 60 * 1000;
/** How long a router report may stand in for a check that has gone quiet. */
export const ROUTER_WITNESS_MAX_GAP_MS = 6 * 60 * 60 * 1000;

export type RouterWitness = {state: 'online' | 'offline'; at: string; checkAt: string};

/**
 * COS's own check of a Sniper or CAM V can go quiet while the unit is fine: on
 * 26 Nov 2026 the carrier refused the checker for three and a half hours and the
 * routers reported online throughout. When that check is no longer current, the
 * unit's router may speak for it, but only to agree with what the check last found:
 *
 *   the check last said Online, and the router now reports online   -> Up
 *   the check last confirmed an outage, and the router reports offline -> Down
 *
 * Everything else stays Not verified: no saved check, no router or more than one
 * on the name, a report from any source but InHand's own, an old report, a report
 * no newer than the check, a check quiet for more than six hours, a single
 * unconfirmed miss, or the router and the check disagreeing. A router that is
 * online does not prove the cameras are, which is why it can only uphold a
 * reading the check itself made, and why the card says which one it is showing.
 */
export function routerWitness(feed: UnitCameraStatus, routers: readonly RouterRow[], now: number): RouterWitness | null {
  const check = feed.directCheck;
  if (feed.source !== 'ip_check' || !line(feed.publicIp) || !check || routers.length !== 1) return null;
  const checked = Date.parse(check.at), router = routers[0], reported = router.reportedAt ? Date.parse(router.reportedAt) : NaN;
  if (!Number.isFinite(checked) || checked > now || now - checked > ROUTER_WITNESS_MAX_GAP_MS) return null;
  if (router.reportedSource !== ROUTER_WITNESS_SOURCE || !Number.isFinite(reported) || reported > now || now - reported > ROUTER_WITNESS_FRESH_MS || reported <= checked) return null;
  const says = line(router.reportedStatus).toLowerCase();
  if (check.status === 'online' && says === 'online') return {state: 'online', at: router.reportedAt!, checkAt: check.at};
  if (check.status === 'offline' && check.confirmed === true && says === 'offline') return {state: 'offline', at: router.reportedAt!, checkAt: check.at};
  return null;
}

/** A router reading is reference only. An old or missing reading is Unknown, never Offline. */
function routerFields(row: RouterRow | undefined, now: number) {
  if (!row) return {rs: '', rt: 0, rr: '', ro: 0, rm: ''};
  const fresh = (at: string | null) => {
    const time = at ? Date.parse(at) : NaN;
    return Number.isFinite(time) && time <= now && now - time <= ROUTER_FRESHNESS_MS;
  };
  const word = (status: string, at: string | null) => !fresh(at) ? 'un' : status === 'online' ? 'on' : status === 'offline' ? 'of' : 'un';
  const live = inhandRouterReading({matched: row.match === 'exact_name', model: row.model,
    reportedStatus: row.reportedStatus, reportedAt: row.reportedAt, statusSource: row.reportedSource}, now);
  return {
    rs: word(row.probeStatus, row.checkedAt), rt: seconds(row.checkedAt),
    rr: live.state === 'online' ? 'on' : live.state === 'offline' ? 'of' : '', ro: seconds(row.reportedAt),
    rm: line(row.model),
  };
}

const HAND: Record<string, string> = {placement: 'place', site: 'site', name: 'name', public_ip: 'ip', address: 'address', camera: 'camera'};

function handEdits(unit: UnitCameraStatus): BoardHandEdit[] {
  const list: BoardHandEdit[] = [];
  for (const [field, edit] of Object.entries(unit.handEdits || {})) {
    if (!edit) continue;
    const time = edit.at ? Date.parse(edit.at) : NaN;
    list.push({
      f: HAND[field] || field, b: line(edit.value), by: line(edit.by) || 'Unknown', role: line(edit.role),
      at: Number.isFinite(time) ? time : 0, why: line(edit.reason), pv: line(edit.providerValue),
    });
  }
  return list.sort((left, right) => right.at - left.at || left.f.localeCompare(right.f));
}

/** mHelp counts stands, poles and skids, separately from cameras in both locations. */
const STANDS = new Set(['Stand', 'Solar Stand 72', 'Solar Pole 72', 'Solar Skid 144']);

function address(value: unknown): string {
  if (!record(value)) return '';
  const street = line(value.street), city = line(value.city), region = [line(value.state), line(value.zip)].filter(Boolean).join(' ');
  return [street, city, region].filter(Boolean).join(', ');
}

/** The mHelp list as the board reads it. Null when the reviewed inventory has not loaded. */
export function boardMhelp(upload: unknown, addresses?: MhelpAddressMapResult | null): BoardMhelp | null {
  if (!record(upload) || !Array.isArray(upload.records)) return null;
  const pins = new Map((addresses?.pins || []).map(pin => [pin.productId, pin]));
  const recs: BoardMhelpRecord[] = [], fieldSupport: BoardMhelpRecord[] = [], shopSupport: BoardMhelpRecord[] = [];
  let field = 0, stands = 0, standsField = 0, total = 0;
  for (const item of upload.records) {
    if (!record(item) || typeof item.productId !== 'string') continue;
    total += 1;
    const place = item.placement === 'FIELD' ? 'field' : 'shop', cat = line(item.category);
    if (place === 'field') field += 1;
    const isStand = STANDS.has(cat);
    if (isStand) { stands += 1; if (place === 'field') standsField += 1; }
    const pin = pins.get(item.productId);
    const review = inventoryReview(item);
    (isStand ? (place === 'field' ? fieldSupport : shopSupport) : recs).push({
      ...(review ? {review} : {}),
      id: item.productId, label: line(item.unitNumber), cat,
      flag: item.uploadLifecycle === 'DO_NOT_USE' ? 'D' : item.uploadLifecycle === 'MISSING' ? 'M' : '',
      place,
      cust: place === 'field' ? line(item.customer) : '',
      addr: place === 'field' ? address(item.sourceAddress) : '',
      lat: place === 'field' && pin ? pin.point[0] : 0, lng: place === 'field' && pin ? pin.point[1] : 0,
      pk: place === 'field' && pin ? (pin.state === 'matched' ? 'm' : 'r') : '',
    });
  }
  recs.sort((left, right) => left.cat.localeCompare(right.cat) || left.label.localeCompare(right.label, undefined, {numeric: true}));
  const at = seconds(upload.source === 'mhelpdesk_api' ? upload.lastApiReadAt : upload.receivedAt);
  return {meta: {at, total, field, shop: total - field, stands, standsField}, recs, fieldSupport, shopSupport,
    complete: Boolean(readMhelpInventoryAuthority(upload)), sourceSha: line(upload.sourceSha256),
    observedMs: upload.source === 'mhelpdesk_api' && typeof upload.lastApiReadAt === 'string' ? Date.parse(upload.lastApiReadAt) || 0 : 0};
}

export type BoardInput = {
  /** The camera feed, and the counted unit for each feed unit in the same order (cameraFeedCensus). */
  feed: readonly UnitCameraStatus[];
  census: readonly CountUnit[];
  now: number;
  routers?: readonly RouterRow[] | null;
  upload?: unknown;
  addresses?: MhelpAddressMapResult | null;
  /** Victron power by exact Helios number (boardPowerByUnit). Absent until the Victron fleet has been read. */
  power?: Map<string, BoardPower> | null;
  /** Camera-health rows already loaded for Fleet. They carry VCC/Star4Live last-online times. */
  health?: readonly CameraRow[] | null;
  valarm?: ReadonlyMap<string,CardNotice[]>;
};

export function boardData({feed, census, now, routers, upload, addresses, power, health, valarm}: BoardInput): BoardData {
  const productCounts=new Map<string,number>();
  if(valarm) for(const unit of feed) {
    const pid=line(unit.productId);
    if(pid) productCounts.set(pid,(productCounts.get(pid)??0)+1);
  }
  const routersByUnit = new Map<string, RouterRow[]>();
  for (const router of routers || []) {
    const key = exactUnitName(router.unitKey);
    routersByUnit.set(key, [...routersByUnit.get(key) || [], router]);
  }
  const cameras: Record<string, BoardCamera[]> = {};
  const changes: BoardChange[] = [];
  let newestStar = 0;
  const units = feed.map((unit, index): BoardUnit => {
    const counted = census[index] && census[index].name === unit.unit ? census[index] : undefined;
    const own = call(unit, counted, now);
    // Only a counted field unit whose own check has no current reading can be
    // spoken for by its router. A current reading always wins.
    const unitRouters = routersByUnit.get(exactUnitName(unit.unit)) || [];
    const witness = counted?.placement === 'field' && own.place === 'field' && own.verdict === 'unknown'
      ? routerWitness(unit, unitRouters, now) : null;
    const decided: Call = witness
      ? {...own, verdict: witness.state === 'online' ? 'up' : 'down', online: witness.state === 'online' ? 1 : 0, offline: witness.state === 'offline' ? 1 : 0, cameras: 1}
      : own;
    const source = unit.source === 'ip_check' ? 'a' : unit.source === 'reconeyez' ? 'r' : 'v';
    const observed = witness ? seconds(witness.at) : seconds(unit.observedAt);
    if (source === 'v' && observed > newestStar) newestStar = observed;
    const list = cameraRows(unit, now);
    if (list.length) cameras[unit.unit] = list;
    const point = unit.location && Number.isFinite(unit.location.latitude) && Number.isFinite(unit.location.longitude)
      ? [unit.location.latitude, unit.location.longitude] as [number, number] : undefined;
    const typed = line(unit.location?.matchedAddress) || line(unit.address);
    const edits = handEdits(unit);
    for (const edit of edits) changes.push({...edit, k: unit.unit, nm: line(unit.displayName)});
    return {
      k: unit.unit,
      ...(line(unit.displayName) ? {nm: line(unit.displayName)} : {}),
      s: source,
      o: line(unit.providerSite),
      pl: decided.place,
      st: line(unit.site),
      fp: (unit.providerPlacement ?? unit.placement) === 'SHOP' ? 'shop' : 'field',
      fst: line(unit.providerSite !== undefined ? unit.providerSite : unit.site),
      fip: line(unit.providerPublicIp !== undefined ? unit.providerPublicIp : unit.publicIp),
      n: decided.cameras, on: decided.online, off: decided.offline,
      t: observed, ...((seen => ({lo: seen.sec, lv: seen.via, lr: seen.read}))(lastSeenOf(unit, health, now))),
      ip: line(unit.publicIp),
      bad: witness?.state === 'online' ? '' : notOnline(unit, decided.place, now),
      pid: line(unit.productId),
      ...(valarm&&decided.place==='field'&&!decided.excluded&&productCounts.get(line(unit.productId))===1
        ? {valarm:valarm.get(line(unit.productId))} : {}),
      fl: counted?.doNotUse === true || counted?.exception === true ? 'x' : '',
      vd: decided.verdict,
      so: decided.place === 'shop' && (unit.onlineInShop === true || (unit.placement !== 'SHOP' && (unit.online || 0) > 0)),
      x: decided.excluded,
      he: Object.keys(unit.handEdits || {}).map(field => HAND[field] || field),
      hx: edits,
      // Exactly as the person typed it: this is what the address form opens with.
      ta: typeof unit.address === 'string' ? unit.address.trim() : '',
      ar: typeof unit.addressRevision === 'string' ? unit.addressRevision : null,
      ...(point && decided.place === 'field' ? {hp: point} : {}),
      ...(typed ? {ad: typed} : {}),
      ...routerFields(unitRouters.length === 1 ? unitRouters[0] : undefined, now),
      ...(witness ? {w: 'r' as const, wt: seconds(witness.checkAt)} : {}),
      ri: '', rp: '',
      ...((pw => pw ? {pw} : {})(boardPowerFor(power, unit.unit) ?? boardPowerFor(power, line(unit.displayName)))),
    };
  });
  changes.sort((left, right) => right.at - left.at || left.k.localeCompare(right.k, undefined, {numeric: true}) || left.f.localeCompare(right.f));
  return {meta: {gen: Math.round(now / 1000), v: newestStar, rl: Array.isArray(routers)}, units, cameras, mhelp: boardMhelp(upload, addresses), changes, health: health || []};
}

/** The board's tiles when it counts by the camera systems. Checked against the shared count in the tests. */
export function boardTally(units: readonly BoardUnit[]): BoardTally {
  const tally: BoardTally = {up: 0, issues: 0, down: 0, unknown: 0, shop: 0, shopOnline: 0, excluded: 0};
  for (const unit of units) {
    if (unit.x) tally.excluded += 1;
    else if (unit.pl === 'shop') { tally.shop += 1; if (unit.so) tally.shopOnline += 1; }
    else tally[unit.vd] += 1;
  }
  return tally;
}
