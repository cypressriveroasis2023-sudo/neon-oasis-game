/** Pure rules for cos-fix-list, kept apart so they can be tested without a server. */
export type Profile = {id: string; name: string; role: string; active: boolean};
export type FixAsk =
  | {action: 'read'}
  | {action: 'refresh'}
  | {action: 'release'; productId: string; unitNumber: string}
  | {action: 'log'; kind: string; key: string; unit: string; result: string; detail: Record<string, unknown>};

export const RESULTS = ['fixed', 'not_fixed', 'applied', 'released', 'asked', 'failed'];

/** Owner and IT only, active. The database functions also require an approved IT account. */
export function allowed(profile: Profile | null): boolean {
  return !!profile && profile.active && (profile.role === 'owner' || profile.role === 'it');
}

const plain = (v: unknown, max: number) => typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);

export function readFixAsk(body: unknown): FixAsk | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>, n = Object.keys(b).length;
  if ((b.action === 'read' || b.action === 'refresh') && n === 1) return {action: b.action};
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

/** How a person is named in the logs and on the mHelp release. */
export function actorName(p: Profile): string {
  return (p.name || 'COS user') + ' (' + (p.role === 'owner' ? 'Owner' : 'IT') + ', Fix list)';
}
