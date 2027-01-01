/** Pure rules for cos-fix-list, kept apart so they can be tested without a server. */
export type Profile = {id: string; name: string; role: string; active: boolean};
export type TrackerLink = {productId: string; unitId: string; deviceId: string};
export type FixAsk =
  | {action: 'read'}
  | {action: 'refresh'}
  | {action: 'inventory'}
  | {action: 'release'; productId: string; unitNumber: string}
  | {action: 'trackers'}
  | {action: 'link_trackers'; links: TrackerLink[]}
  | {action: 'log'; kind: string; key: string; unit: string; result: string; detail: Record<string, unknown>}
  | {action: 'unit_swaps'}
  | {action: 'unit_swap_log'; old: string; new: string; note: string}
  | {action: 'unit_swap_cancel'; id: number};

export const RESULTS = ['fixed', 'not_fixed', 'applied', 'released', 'asked', 'failed'];

/** Owner and IT only, active. The database functions also require an approved IT account. */
export function allowed(profile: Profile | null): boolean {
  return !!profile && profile.active && (profile.role === 'owner' || profile.role === 'it');
}

const plain = (v: unknown, max: number) => typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);

export function readFixAsk(body: unknown): FixAsk | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>, n = Object.keys(b).length;
  if ((b.action === 'read' || b.action === 'refresh' || b.action === 'inventory' || b.action === 'trackers' || b.action === 'unit_swaps') && n === 1) return {action: b.action};
  // A unit swap logged by hand (James, 1 Jan 2027): the unit that came out, the unit that went in, an optional note.
  if (b.action === 'unit_swap_log' && (n === 3 || n === 4) && unitName(b.old) && unitName(b.new)
    && (b.note === undefined || plain(b.note, 500)) && (n === 3 || b.note !== undefined)) {
    const old = (b.old as string).trim(), nu = (b.new as string).trim();
    return old.toUpperCase() === nu.toUpperCase() ? null : {action: 'unit_swap_log', old, new: nu, note: typeof b.note === 'string' ? b.note.trim() : ''};
  }
  if (b.action === 'unit_swap_cancel' && n === 2 && Number.isSafeInteger(b.id) && (b.id as number) > 0) return {action: 'unit_swap_cancel', id: b.id as number};
  if (b.action === 'link_trackers' && n === 2) {
    const links = readTrackerLinks(b.links);
    return links ? {action: 'link_trackers', links} : null;
  }
  if (b.action === 'release' && n === 3 && typeof b.productId === 'string' && plain(b.unitNumber, 250)) {
    const productId = b.productId.trim(), unitNumber = b.unitNumber as string;
    return /^[1-9][0-9]{0,14}$/.test(productId) && unitNumber ? {action: 'release', productId, unitNumber} : null;
  }
  if (b.action === 'log' && n === 6 && typeof b.kind === 'string' && /^[a-z_]{1,32}$/.test(b.kind) && plain(b.key, 240) && (b.key as string)
    && plain(b.unit, 120) && typeof b.result === 'string' && RESULTS.includes(b.result)
    && b.detail && typeof b.detail === 'object' && !Array.isArray(b.detail) && JSON.stringify(b.detail).length < 4000) {
    return {action: 'log', kind: b.kind, key: b.key as string, unit: b.unit as string, result: b.result, detail: b.detail as Record<string, unknown>};
  }
  return null;
}

/** A unit name as a person types it: "Spotter 245", "SS HYBRID 252", "SS023.1". */
export function unitName(v: unknown): boolean {
  return typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9 .#()_-]{2,59}$/.test(v.trim()) && /[0-9]/.test(v);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The Owner's "Fix all" press: [{productId, unitId, deviceId}], 1 to 200, each A# once, nothing else on a line. */
export function readTrackerLinks(v: unknown): TrackerLink[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 200) return null;
  const out: TrackerLink[] = [], seen = new Set<string>();
  for (const l of v) {
    if (!l || typeof l !== 'object' || Array.isArray(l) || Object.keys(l).length !== 3) return null;
    const {productId, unitId, deviceId} = l as Record<string, unknown>;
    if (typeof productId !== 'string' || !/^[1-9][0-9]{0,14}$/.test(productId) || seen.has(productId)) return null;
    if (typeof unitId !== 'string' || !UUID.test(unitId) || typeof deviceId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(deviceId)) return null;
    seen.add(productId); out.push({productId, unitId: unitId.toLowerCase(), deviceId});
  }
  return out;
}

/** Linking a tracker unit to its A# changes what the board says, so only the Owner confirms it (James, 15 Dec 2026). */
export function mayLink(profile: Profile | null): boolean {
  return !!profile && profile.active && profile.role === 'owner';
}

/** How a person is named in the logs and on the mHelp release. */
export function actorName(p: Profile): string {
  return (p.name || 'COS user') + ' (' + (p.role === 'owner' ? 'Owner' : 'IT') + ', Fix list)';
}
