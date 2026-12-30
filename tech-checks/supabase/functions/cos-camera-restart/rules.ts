/** Pure rules for cos-camera-restart, kept apart so they can be tested without a server or a camera. */

export const LOGIN = '/LAPI/V1.0/System/Security/Login';
export const INFO = '/LAPI/V1.0/System/DeviceInfo';
export const REBOOT = '/LAPI/V1.0/System/Reboot';
/** A camera's own web port on its unit's address (192.168.10.14 is 1400 ... .17 is 1700). */
export const CAM_PORTS = [1400, 1500, 1600, 1700];
/** Every web port COS has proven on a unit's address: most Rangers answer on 80 and recorders on 81 (1900 on a few). */
export const WEB_PORTS = [80, 81, ...CAM_PORTS, 1900];
/** A recorder with no proven port answers on 81 (all proven recorders do). */
export const RECORDER_PORT = 81;
/** The log's name for a restart. The 13 and 15 Dec one-off restarts are logged under the same name. */
export const SETTING = 'reboot';
/** One restart of a camera, then ten minutes before the next: it needs about two to come back. */
export const GAP_MS = 10 * 60 * 1000;
/** A recorder takes every camera on the unit down with it and stops recording, so it waits thirty minutes. */
export const RECORDER_GAP_MS = 30 * 60 * 1000;
/** After a recorder refuses COS's login, no more tries for a day. */
export const RECORDER_REST_MS = 24 * 60 * 60 * 1000;
export type Kind = 'camera' | 'recorder';
export const gapFor = (kind: Kind) => kind === 'recorder' ? RECORDER_GAP_MS : GAP_MS;
/** Three tries on one camera in ten minutes, sent or not, and COS stops: a login tried over and over can lock the camera. */
export const TRIES = 3;
/** Where a test from the scheduler secret may restart a camera: the shop lab unit only. */
export const LAB_UNITS = new Set(['HELIOS 012']);

export const unitKey = (v: unknown) => typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 80) : '';
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const PRIVATE = /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;
export const publicHost = (ip: unknown): ip is string => typeof ip === 'string' && IPV4.test(ip) && !PRIVATE.test(ip);
const CAMERA_LOCAL = /^192\.168\.10\.(1[4-7])$/;
export const cameraPort = (localIp: unknown): number | null => {
  const m = CAMERA_LOCAL.exec(typeof localIp === 'string' ? localIp.trim() : '');
  return m ? Number(m[1]) * 100 : null;
};

export type Ask = { cameraId: number; unit: string; lab: boolean; auto?: boolean };
/** `{action:'restart', camera_id, unit}`; `lab: true` is the shop-lab test path (scheduler secret, never a person's sign-in). */
export function readRequest(body: unknown): Ask | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>, keys = Object.keys(b).sort().join(',');
  if (b.action !== 'restart' || (keys !== 'action,camera_id,unit' && !(keys === 'action,camera_id,lab,unit' && b.lab === true)
    && !(keys === 'action,auto,camera_id,unit' && b.auto === true))) return null;
  const id = b.camera_id, unit = unitKey(b.unit);
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || id >= 1_000_000 || !unit) return null;
  return { cameraId: id, unit, lab: b.lab === true, auto: b.auto === true };
}

export type Device = {
  id: number; unit_key: string | null; device_name: string | null; device_model: string | null; device_serial: string | null;
  public_ip: string | null; activation_state: string | null; monitoring_enabled: boolean | null; source: string | null;
  source_metadata: Record<string, unknown> | null;
};
export type Target = { ok: true; kind: Kind; host: string; port: number; serial: string; name: string; unit: string } | { ok: false; code: string; message: string };
/** Where COS's other camera tools reach this device (public.cos_wall_targets_v1 for one camera): the proven web port. */
export type Proven = { host?: unknown; port?: unknown } | null | undefined;

/**
 * Which device, and where it answers. An Alibi camera or recorder of this unit on a public address, with a serial COS
 * can check before anything is sent. The address is the one COS has proven for it (a Ranger's camera on 80, a recorder
 * on 81); without one, a camera's own port from its place in the unit, and 81 for a recorder.
 */
export function targetOf(d: Device | null, unit: string, proven?: Proven): Target {
  const no = (code: string, message: string): Target => ({ ok: false, code, message });
  if (!d || unitKey(d.unit_key) !== unit) return no('not_found', 'COS could not find that camera on this unit.');
  if (d.source !== 'vigilant_control_center' || (typeof d.activation_state === 'string' && d.activation_state.toLowerCase() !== 'active')) {
    return no('not_active', 'This camera is not an active Star4Live camera in COS, so it is not restarted from here.');
  }
  const model = String(d.device_model ?? '').trim();
  if (!/^ALI-/i.test(model)) return no('not_alibi', 'Restart from COS works on Alibi cameras and recorders only.');
  const kind: Kind = /^ALI-(NR|HR)/i.test(model) ? 'recorder' : 'camera';
  const word = kind === 'recorder' ? 'recorder' : 'camera';
  const provenPort = Number(proven?.port);
  const known = !!proven && publicHost(proven.host) && WEB_PORTS.includes(provenPort);
  const host = known ? proven!.host as string : d.public_ip;
  const port = known ? provenPort : kind === 'recorder' ? RECORDER_PORT : cameraPort(d.source_metadata?.localIp);
  if (!port || !publicHost(host)) return no('no_address', 'COS has no address for this ' + word + '. Add the unit IP under Fix the record.');
  const serial = String(d.device_serial ?? '').trim();
  if (!serial) return no('no_serial', 'COS has no serial number for this ' + word + ', so it cannot be sure which device is at this address.');
  return { ok: true, kind, host, port, serial, name: String(d.device_name ?? '').trim().slice(0, 120) || (kind === 'recorder' ? 'Recorder' : 'Camera'), unit };
}

/**
 * A recorder gets ONE sign-in try, with the saved password it is known to take (camera_login_hints.password_index:
 * 0 or none = the main one). A recorder locks its account after wrong passwords, so the others are never tried.
 */
export function passwordsFor(kind: Kind, main: unknown, spare: unknown, hint: unknown): string[] {
  const all = [main, ...(Array.isArray(spare) ? spare : [])].filter((x): x is string => typeof x === 'string' && !!x);
  if (kind === 'camera') return all.filter((x, i, a) => a.indexOf(x) === i);
  const k = Number.isInteger(hint) && (hint as number) > 0 ? hint as number : 0;
  const one = k === 0 ? main : (Array.isArray(spare) ? spare[k - 1] : null) ?? main;
  return typeof one === 'string' && one ? [one] : [];
}

/** A firmware update that has not finished on this camera. A restart in the middle of one can ruin the camera. */
export function firmwareBusy(jobs: unknown, cameraId: number): boolean | null {
  if (!Array.isArray(jobs)) return null;
  return jobs.some(j => j && typeof j === 'object' && Number((j as any).camera_id) === cameraId && (j as any).finished_at == null);
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });
/** The restart log for this device, newest first, as public.cos_cam_setting_recent_v1 gives it. Null means go ahead. */
export function tooSoon(recent: unknown, now: number, kind: Kind = 'camera'): { code: string; message: string } | null | undefined {
  if (!Array.isArray(recent)) return undefined;
  const gap = gapFor(kind), word = kind === 'recorder' ? 'recorder' : 'camera';
  const all = recent.filter(r => r && r.setting === SETTING).map(r => ({ at: Date.parse(String(r.at)), answer: String(r.answer ?? ''), by: String(r.by ?? '') }))
    .filter(r => Number.isFinite(r.at) && now - r.at > -60_000);
  const rows = all.filter(r => now - r.at < GAP_MS);
  // A recorder that refused COS's login is not tried again that day (as the nightly SD check does): more wrong tries lock it.
  if (kind === 'recorder' && all.some(r => now - r.at < RECORDER_REST_MS && /^not sent: recorder refused the COS login/i.test(r.answer))) {
    return { code: 'login_rest', message: 'This recorder refused COS\'s login earlier today. COS does not try it again for a day, so its account is not locked. The saved login for this recorder needs fixing first.' };
  }
  // Each restart writes a "requested" line and then its result. A result that says nothing was sent does not start the wait.
  const sent = all.find(r => now - r.at < gap && /^sent\b|^Succeed\b/i.test(r.answer));
  if (sent) return { code: 'too_soon', message: 'This ' + word + ' was restarted at ' + clock(sent.at) + (sent.by ? ' by ' + sent.by : '') + '. Wait ' + gap / 60000 + ' minutes between restarts.' };
  if (rows.filter(r => /^requested\b/i.test(r.answer)).length >= TRIES) {
    return { code: 'too_many_tries', message: 'Three tries on this ' + word + ' in 10 minutes did not go through. Wait a few minutes, then try again.' };
  }
  return null;
}

export type Outcome = { state: 'sent' | 'unconfirmed' | 'refused' | 'failed'; answer: string; message: string };
/**
 * What the camera's answer to PUT /LAPI/V1.0/System/Reboot means. A camera that restarts at once can drop the connection
 * before it answers, so no answer is reported as sent but not confirmed, never as a failure.
 */
export function outcomeOf(reply: { http: number; code: unknown; text: string } | null, kind: Kind = 'camera'): Outcome {
  const rec = kind === 'recorder', word = rec ? 'recorder' : 'camera', mins = rec ? 5 : 2;
  if (!reply) return { state: 'unconfirmed', answer: 'sent, not confirmed: no answer from the ' + word,
    message: 'Restart sent, but the ' + word + ' did not confirm it. It may already be restarting. Give it ' + mins + ' minutes, then check it again.' };
  const said = String(reply.text || '').replace(/[^\x20-\x7e]/g, '').slice(0, 60), detail = 'HTTP ' + reply.http + (reply.code == null ? '' : ', code ' + String(reply.code).slice(0, 12));
  if (reply.http === 200 && (reply.code === 0 || reply.code === '0')) return { state: 'sent', answer: 'sent: ' + (said || 'Succeed'),
    message: rec ? 'Restart sent. The recorder and every camera on it are off for about 5 minutes, and nothing is recorded until it is back. Then check it again.'
      : 'Restart sent. The camera is off for about 2 minutes. Then check it again.' };
  if (reply.http === 401 || reply.http === 403) return { state: 'refused', answer: 'not sent: ' + word + ' refused (' + detail + ')',
    message: 'The ' + word + ' did not accept the restart from COS\'s login. Nothing was restarted.' };
  return { state: 'failed', answer: 'not sent: ' + detail + (said ? ' ' + said : ''),
    message: 'The ' + word + ' did not take the restart (' + detail + '). Nothing was changed.' };
}

/** Plain words for a sign-in or connection failure. Never the raw error: it can carry an address. */
export function plainError(e: unknown, kind: Kind = 'camera'): string {
  const m = String((e as Error)?.message || e), word = kind === 'recorder' ? 'recorder' : 'camera';
  if (/login refused|digest/i.test(m)) return 'The ' + word + ' refused the stored COS login. Nothing was sent.' + (kind === 'recorder' ? ' COS tries a recorder once only, so its account is not locked.' : '');
  if (/refused|timed? ?out|abort|unreachable|connect|reset|network/i.test(m)) return 'The ' + word + ' did not answer, so the restart could not reach it. It may be off, or its router may be down. Try Restart router, or send a tech.';
  return 'COS could not reach the ' + word + '. Nothing was sent.';
}
