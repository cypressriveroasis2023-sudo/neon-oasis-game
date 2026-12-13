/** Pure rules for cos-router-restart, kept apart so they can be tested without a server. */
export type Profile = { id: string; name: string; role: string; active: boolean };

/** Owner and IT only, active, not archived. */
export function allowed(profile: Profile | null): boolean {
  return !!profile && profile.active && (profile.role === 'owner' || profile.role === 'it');
}

/** `{action:'restart', unit}`; `test: true` is the shop-only test path (scheduler secret, never a person's sign-in). */
export function readRequest(body: unknown): { unit: string; test: boolean } | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const keys = Object.keys(b).sort().join(',');
  if (b.action !== 'restart' || typeof b.unit !== 'string' || (keys !== 'action,unit' && !(keys === 'action,test,unit' && b.test === true))) return null;
  const unit = b.unit.trim();
  return unit && unit.length <= 80 ? { unit, test: b.test === true } : null;
}

/** InHand's own device id: letters and digits only, so it can sit in a path. */
export const deviceIdOk = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9]{12,40}$/.test(id);

/** InHand's own error word or number only. Never echoes anything COS sent. */
export function reasonOf(status: number, body: any): string {
  const raw = [body?.error_code, body?.error, body?.code].find(v => typeof v === 'string' || typeof v === 'number');
  const code = raw == null ? '' : String(raw).toLowerCase().replace(/[^a-z0-9_. -]/g, '').trim().slice(0, 60);
  return status + (code ? ':' + code : '');
}

export type Outcome = { state: 'sent' | 'refused' | 'failed'; detail: string; message: string };

/**
 * What InHand's answer to POST /api/device/<id>/methods {"method":"reboot"} means.
 * A router that restarts at once often cannot answer in time, so a timeout is reported as sent, not confirmed.
 */
export function outcomeOf(status: number, body: any): Outcome {
  const detail = reasonOf(status, body);
  const said = (JSON.stringify(body ?? '') || '').toLowerCase();
  if (status === 401 || status === 403) return { state: 'refused', detail, message: 'InHand did not accept COS\'s sign-in for this. Nothing was restarted. Try again after the next router read.' };
  if (status >= 200 && status < 300 && !(body && typeof body === 'object' && body.error)) {
    return { state: 'sent', detail, message: 'Restart sent. The router drops for about 2 minutes, and its cameras come back after it does.' };
  }
  if (status === 408 || status === 504 || /time ?out|timed out/.test(said)) {
    return { state: 'sent', detail, message: 'Restart sent, but the router did not confirm it in time. It may already be restarting. Give it 5 minutes before trying again.' };
  }
  if (/offline|not online|not connected/.test(said)) {
    return { state: 'failed', detail, message: 'InHand says this router is offline, so the restart did not reach it. Check power, the SIM and the antenna.' };
  }
  return { state: 'failed', detail, message: 'InHand did not take the restart (' + detail + '). Nothing was changed.' };
}
