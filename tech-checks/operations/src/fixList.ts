// The COS Board Fix list's server calls (cos-fix-list, Tech Check). Owner and approved IT only.
// read: mHelp name holds and the last week of Continues. refresh: ask every source for a reading now.
// release: take one mHelp name hold off for its exact current name. log: record what a Continue found.
import {readParentAccessToken} from './cosPowerAlarms';
import type {UnitSwap} from './cosBoard/boardUnitSwaps';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-fix-list';

export type FixHold = {productId: string; unitNumber: string; category: string; placement: 'FIELD' | 'SHOP' | string; customer: string};
export type FixRecent = {at: string; by: string; kind: string; key: string; unit: string | null; result: string; detail: Record<string, unknown>};
export type FixRead = {holds: FixHold[] | null; holdsError?: string; recent: FixRecent[]};
export type FixRefresh = {reason: 'started' | 'asked_recently'; askedAt: string | null; waitSeconds: number};

async function call(body: unknown, fetcher: typeof fetch = fetch, token?: string | null): Promise<any> {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) throw new Error('Sign in to COS to continue.');
  let response: Response;
  try {
    response = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store', ...((body as any)?.action === 'inventory' ? {signal: AbortSignal.timeout(155000)} : {})});
  } catch { throw new Error('COS could not be reached. Check your connection and try again.'); }
  let json: any = null;
  try { json = await response.json(); } catch { /* no body */ }
  if (!response.ok) throw Object.assign(new Error((json && typeof json.error === 'string' && json.error) || 'The Fix list is unavailable right now.'), {status: response.status});
  return json;
}

const str = (v: unknown, max = 250) => typeof v === 'string' && v.length <= max ? v : '';

export function parseFixRead(v: any): FixRead {
  if (!v || v.contract !== 'COS_FIX_LIST_V1') throw new Error('The Fix list answer could not be read.');
  const holds = Array.isArray(v.mhelpHolds) ? v.mhelpHolds.flatMap((h: any) => h && /^[1-9][0-9]{0,14}$/.test(String(h.productId)) && str(h.unitNumber)
    ? [{productId: String(h.productId), unitNumber: h.unitNumber, category: str(h.category), placement: str(h.placement, 10), customer: str(h.customer)}] : []) : null;
  const recent = Array.isArray(v.recent) ? v.recent.flatMap((r: any) => r && typeof r.at === 'string' && typeof r.key === 'string'
    ? [{at: r.at, by: str(r.by, 160), kind: str(r.kind, 32), key: r.key, unit: str(r.unit, 120) || null, result: str(r.result, 20), detail: r.detail && typeof r.detail === 'object' ? r.detail : {}}] : []) : [];
  return {holds, holdsError: typeof v.holdsError === 'string' ? v.holdsError : undefined, recent};
}

export async function readFixList(fetcher?: typeof fetch, token?: string | null): Promise<FixRead> { return parseFixRead(await call({action: 'read'}, fetcher, token)); }

export const askInventory = () => call({action: 'inventory'});

export async function askFreshReading(fetcher?: typeof fetch, token?: string | null): Promise<FixRefresh> {
  const v = await call({action: 'refresh'}, fetcher, token);
  if (!v || v.contract !== 'COS_FIX_REFRESH_V1') throw new Error('COS could not confirm a new reading was asked for.');
  const wait = Number(v.waitSeconds);
  return {reason: v.reason === 'started' ? 'started' : 'asked_recently', askedAt: typeof v.askedAt === 'string' ? v.askedAt : null,
    waitSeconds: Number.isFinite(wait) ? Math.max(0, Math.min(180, Math.round(wait))) : 100};
}

export async function releaseHold(productId: string, unitNumber: string, fetcher?: typeof fetch, token?: string | null): Promise<{already: boolean}> {
  const v = await call({action: 'release', productId, unitNumber}, fetcher, token);
  if (!v || v.contract !== 'COS_FIX_HOLD_RELEASED_V1' || v.productId !== productId) throw new Error('COS could not confirm the hold came off. Tap Continue again.');
  return {already: v.already === true};
}

export async function logContinue(kind: string, key: string, unit: string, result: string, detail: Record<string, unknown>, fetcher?: typeof fetch, token?: string | null): Promise<void> {
  await call({action: 'log', kind, key: key.slice(0, 240), unit: unit.slice(0, 120), result, detail}, fetcher, token);
}

// Unknown Field Snipers/CAMVs (James, 15 Dec 2026: "there should be a button where i can push it and it fixes what
// the issues are and if its not fixed it will tell me what i need to do"). trackers: each one, ready to link to its
// 2027 tracker unit or with what is missing. link_trackers (Owner only): the server saves only links it still offers.
export type TrackerNeed = 'already_linked' | 'placement_held' | 'name_differs' | 'no_cos_unit' | 'many_units' | 'not_tracker_unit'
  | 'has_identity' | 'tracker_mhelp_disagree' | 'no_tracker_ip' | 'no_check' | 'device_taken' | string;
export type TrackerUnit = {productId: string; unitNumber: string; category: string; customer: string; unitId: string | null; trackerName: string;
  deviceId: string | null; checkStatus: string; checkedAt: string | null; checkReason: string; verdict: 'link' | 'needs'; need: TrackerNeed | null};
/** A Field Recon the saved board shows Unknown or Down, with each Reconeyez detector of its site (15 Dec 2026). */
export type ReconDetector = {name: string; status: string; observedAt: string | null; battery: number | null};
export type ReconUnit = {productId: string; unitNumber: string; status: 'unverified' | 'offline'; site: string; detectors: ReconDetector[]};
export type TrackerRead = {boardAt: string | null; items: TrackerUnit[]; recons: ReconUnit[]};
export type TrackerLinked = {saved: number; savedProductIds: string[]; refused: {productId: string; unitNumber: string; need: string}[]};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AN = /^[1-9][0-9]{0,14}$/, DEV = /^[1-9][0-9]{0,18}$/;

export function parseTrackerRead(v: any): TrackerRead {
  if (!v || v.contract !== 'COS_FIX_TRACKER_UNITS_V1' || !Array.isArray(v.items)) throw new Error('The unknown Sniper list could not be read.');
  const seen = new Set<string>();
  const items = v.items.flatMap((i: any): TrackerUnit[] => {
    if (!i || !AN.test(String(i.productId)) || !str(i.unitNumber) || seen.has(String(i.productId))) return [];
    const unitId = typeof i.unitId === 'string' && UUID.test(i.unitId) ? i.unitId.toLowerCase() : null;
    const deviceId = i.deviceId != null && DEV.test(String(i.deviceId)) ? String(i.deviceId) : null;
    // A "link" line is only kept when it carries exactly what a link needs; otherwise it shows as needing a look.
    const ready = i.verdict === 'link' && !!unitId && !!deviceId;
    seen.add(String(i.productId));
    return [{productId: String(i.productId), unitNumber: i.unitNumber, category: str(i.category, 60), customer: str(i.customer), unitId,
      trackerName: str(i.trackerName, 120), deviceId, checkStatus: str(i.checkStatus, 20), checkedAt: typeof i.checkedAt === 'string' ? i.checkedAt : null,
      checkReason: str(i.checkReason, 400), verdict: ready ? 'link' : 'needs', need: ready ? null : (str(i.need, 40) || 'no_check')}];
  });
  const recons = Array.isArray(v.recons) ? v.recons.flatMap((r: any): ReconUnit[] => {
    if (!r || !AN.test(String(r.productId)) || !str(r.unitNumber) || !['unverified', 'offline'].includes(r.status)) return [];
    const detectors = Array.isArray(r.detectors) ? r.detectors.slice(0, 40).flatMap((d: any): ReconDetector[] => d && str(d.name, 120) ? [{
      name: d.name, status: str(d.status, 20) || 'unknown',
      observedAt: typeof d.observedAt === 'string' && Number.isFinite(Date.parse(d.observedAt)) ? d.observedAt : null,
      battery: typeof d.battery === 'number' && Number.isFinite(d.battery) && d.battery >= 0 && d.battery <= 100 ? d.battery : null}] : []) : [];
    return [{productId: String(r.productId), unitNumber: r.unitNumber, status: r.status, site: str(r.site, 160), detectors}];
  }) : [];
  return {boardAt: typeof v.boardAt === 'string' ? v.boardAt : null, items, recons};
}

export function parseTrackerLinked(v: any): TrackerLinked {
  if (!v || v.contract !== 'COS_FIX_TRACKER_LINKED_V1') throw new Error('COS could not confirm the links were saved. Tap Fix again.');
  const savedProductIds = Array.isArray(v.savedProductIds) ? v.savedProductIds.filter((x: unknown) => typeof x === 'string' && AN.test(x)) : [];
  const refused = Array.isArray(v.refused) ? v.refused.flatMap((r: any) => r && AN.test(String(r.productId))
    ? [{productId: String(r.productId), unitNumber: str(r.unitNumber), need: str(r.need, 40) || 'changed'}] : []) : [];
  return {saved: savedProductIds.length, savedProductIds, refused};
}

export async function readTrackerUnits(fetcher?: typeof fetch, token?: string | null): Promise<TrackerRead> {
  return parseTrackerRead(await call({action: 'trackers'}, fetcher, token));
}

export async function linkTrackerUnits(links: {productId: string; unitId: string; deviceId: string}[], fetcher?: typeof fetch, token?: string | null): Promise<TrackerLinked> {
  return parseTrackerLinked(await call({action: 'link_trackers', links: links.slice(0, 200)}, fetcher, token));
}

// Unit swaps (James, 1 Jan 2027: "My way every time"). COS keeps its own record of each swap and follows it on the holiday
// lists; the mHelp API cannot move a unit, so each swap says what is still to change in mHelp by hand.

const when_ = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null;

const CONFLICTS = ['mhelp_new_elsewhere', 'new_flagged', 'new_twice', 'old_twice'];
const PROOFS = ['match', 'unsure', 'far', 'none'];
export function parseUnitSwaps(v: any): UnitSwap[] {
  if (!v || v.contract !== 'COS_UNIT_SWAPS_V1' || !Array.isArray(v.swaps)) throw new Error('The unit swaps could not be read.');
  return v.swaps.flatMap((s: any): UnitSwap[] => {
    if (!s || !Number.isSafeInteger(s.id) || !str(s.old, 60) || !str(s.new, 60) || !when_(s.at)) return [];
    const mhelp = s.mhelp === 'done' || s.mhelp === 'to_fix' ? s.mhelp : 'unknown';
    return [{id: s.id, old: s.old, new: s.new, site: str(s.site) || null, source: s.source === 'techcheck' ? 'techcheck' : 'cos',
      note: str(s.note, 500) || null, by: str(s.by, 160) || 'COS user', at: s.at, cancelledAt: when_(s.cancelledAt), cancelledBy: str(s.cancelledBy, 160) || null,
      newAt: str(s.newAt) || null, oldAt: str(s.oldAt) || null, mhelp, newIn: s.newIn === true, oldOut: s.oldOut === true,
      conflict: CONFLICTS.includes(s.conflict) ? s.conflict : null, proof: PROOFS.includes(s.proof) ? s.proof : 'none',
      km: typeof s.km === 'number' && Number.isFinite(s.km) ? s.km : null,
      // Only a server that says so, in so many words, moves a unit on the Board. Anything else moves nothing.
      follow: s.follow === true && s.ok === true && mhelp === 'to_fix' && !s.cancelledAt}];
  });
}

export async function readUnitSwaps(fetcher?: typeof fetch, token?: string | null): Promise<UnitSwap[]> {
  return parseUnitSwaps(await call({action: 'unit_swaps'}, fetcher, token));
}

export async function logUnitSwap(old: string, nu: string, note: string, fetcher?: typeof fetch, token?: string | null): Promise<{id: number; old: string; new: string}> {
  const v = await call(note ? {action: 'unit_swap_log', old, new: nu, note} : {action: 'unit_swap_log', old, new: nu}, fetcher, token);
  const s = v?.swap;
  if (!v || v.contract !== 'COS_UNIT_SWAP_LOGGED_V1' || !s || !Number.isSafeInteger(s.id)) throw new Error('COS could not confirm the swap was logged. Read the list again before logging it twice.');
  return {id: s.id, old: str(s.old_unit, 60) || old, new: str(s.new_unit, 60) || nu};
}

export async function cancelUnitSwap(id: number, fetcher?: typeof fetch, token?: string | null): Promise<void> {
  const v = await call({action: 'unit_swap_cancel', id}, fetcher, token);
  if (!v || v.contract !== 'COS_UNIT_SWAP_CANCELLED_V1') throw new Error('COS could not confirm the swap was taken back.');
}
