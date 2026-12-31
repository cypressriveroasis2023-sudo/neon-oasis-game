/** Pure rules for cos-health, kept apart so they can be tested without a server. */
export type Profile = { id: string; name: string; role: string; active: boolean };
export type Ask = { action: 'read' };

/** Owner and IT read COS Health: it names the server's jobs and what the systems behind COS answered. */
export function allowed(profile: Profile | null): boolean {
  return !!profile && profile.active && (profile.role === 'owner' || profile.role === 'it');
}

/** The one thing this function does is read. Anything else in the request is refused. */
export function readRequest(body: unknown): Ask | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  return b.action === 'read' && Object.keys(b).length === 1 ? { action: 'read' } : null;
}
