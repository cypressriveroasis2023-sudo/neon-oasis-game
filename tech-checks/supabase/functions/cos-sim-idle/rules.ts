/** Pure rules for cos-sim-idle, kept apart so they can be tested without a server. */
export type Profile = { id: string; name: string; role: string; active: boolean };
export type Ask = { action: 'read' } | { action: 'keep'; serial: string; keep: boolean; unit: string };

/** Owner and IT read the list: it carries router serials, which Service techs do not see. */
export function allowed(profile: Profile | null): boolean {
  return !!profile && profile.active && (profile.role === 'owner' || profile.role === 'it');
}
/** Keeping or releasing a SIM is a spending decision: the Owner's alone. */
export function canKeep(profile: Profile | null): boolean {
  return !!profile && profile.active && profile.role === 'owner';
}

export function readRequest(body: unknown): Ask | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>, keys = Object.keys(b);
  if (b.action === 'read' && keys.length === 1) return { action: 'read' };
  if (b.action === 'keep' && typeof b.serial === 'string' && typeof b.keep === 'boolean'
    && keys.every(k => k === 'action' || k === 'serial' || k === 'keep' || k === 'unit')) {
    const serial = b.serial.trim().toUpperCase();
    if (!/^[A-Z0-9-]{6,40}$/.test(serial)) return null;
    if (b.unit !== undefined && typeof b.unit !== 'string') return null;
    const unit = typeof b.unit === 'string' ? b.unit.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 120) : '';
    return { action: 'keep', serial, keep: b.keep, unit };
  }
  return null;
}
