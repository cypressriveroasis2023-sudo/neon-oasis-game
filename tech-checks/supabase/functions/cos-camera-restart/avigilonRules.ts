// Reset for Snipers and CAM Vs (James, 17 Dec 2026, 12:37 PM CT: "A then b", after "bring the reset for all units").
// A Sniper or CAM V is one COS record for the whole unit; its Avigilon cameras answer on the unit's address at router
// ports 1400 to 1900, one camera per port. A read-only check on 17 Dec (SNIPER 331, CAMV 013) found each camera answers
// the standard ONVIF device service at /onvif/device_service, with the Avigilon login COS already keeps (the one the
// Video Wall uses), and that this login is an Administrator, which the standard restart (SystemReboot) needs.
//
// Two requests only:
//   list:    which ports have a camera, with its model, serial and firmware (read only, no setting touched)
//   restart: ONE SystemReboot to ONE camera, after COS signs in and reads the same serial the list showed
// Everything else is fenced off: only POST to /onvif/device_service on this unit's address and one of these ports, and
// only the four request bodies below. Never a factory reset, never a Set* request.
import { unitKey } from './rules.ts';

export const AV_PORTS = [1400, 1500, 1600, 1700, 1800, 1900];
export const AV_PATH = '/onvif/device_service';
export const AV_GAP_MS = 10 * 60 * 1000;

export const BODIES = {
  time: '<tds:GetSystemDateAndTime/>',
  info: '<tds:GetDeviceInformation/>',
  reboot: '<tds:SystemReboot/>',
} as const;
export type AvBody = keyof typeof BODIES;
export const envelope = (what: AvBody) => `<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:tds="http://www.onvif.org/ver10/device/wsdl"><s:Body>${BODIES[what]}</s:Body></s:Envelope>`;

/** `{action:'avigilon_list', unit}` or `{action:'avigilon_restart', unit, port}`. `lab: true` (scheduler secret) only for the list. */
export type AvAsk = { action: 'list'; unit: string; lab: boolean } | { action: 'restart'; unit: string; port: number; lab: false };
export function readAvigilon(body: unknown): AvAsk | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>, keys = Object.keys(b).sort().join(','), unit = unitKey(b.unit);
  if (!unit) return null;
  if (b.action === 'avigilon_list' && (keys === 'action,unit' || (keys === 'action,lab,unit' && b.lab === true))) return { action: 'list', unit, lab: b.lab === true };
  if (b.action === 'avigilon_restart' && keys === 'action,port,unit' && typeof b.port === 'number' && AV_PORTS.includes(b.port)) return { action: 'restart', unit, port: b.port, lab: false };
  return null;
}
export const isAvigilonAction = (body: unknown) => !!body && typeof body === 'object' && /^avigilon_/.test(String((body as any).action ?? ''));

const squash = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const PRIVATE = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/;
export type AvRow = { id: number; unit_key?: unknown; device_model?: unknown; device_type?: unknown; public_ip?: unknown; activation_state?: unknown; do_not_use?: unknown };
export const isAvigilonRow = (d: AvRow) => d.device_model === 'Sniper' || /^(CAM ?V|Sniper)/i.test(String(d.device_type ?? ''));

/** The one Sniper / CAM V record for this unit, and its public address. Pure. */
export function unitTarget(rows: AvRow[] | null | undefined, unit: string): { ok: true; id: number; host: string; unit: string } | { ok: false; code: string; message: string } {
  const want = squash(unit);
  const mine = (rows ?? []).filter(d => isAvigilonRow(d) && squash(d.unit_key) === want && d.activation_state === 'active' && !d.do_not_use);
  if (!mine.length) return { ok: false, code: 'not_avigilon', message: 'COS has no active Sniper or CAM V record for this unit. Nothing was sent.' };
  const hosts = [...new Set(mine.map(d => String(d.public_ip ?? '').replace(/\/\d+$/, '')).filter(Boolean))];
  if (hosts.length > 1) return { ok: false, code: 'two_addresses', message: 'This unit has more than one address on record, so COS cannot be sure which one is it. Nothing was sent. Fix the unit IP under Fix the record.' };
  const host = hosts[0] ?? '';
  if (!IPV4.test(host) || PRIVATE.test(host)) return { ok: false, code: 'no_address', message: 'COS has no public address for this unit. Nothing was sent. Add it under Fix the record.' };
  const first = mine.sort((a, b) => a.id - b.id)[0];
  return { ok: true, id: first.id, host, unit: String(first.unit_key ?? unit) };
}

const pick = (t: string, n: string) => ((t.match(new RegExp(`<[^>]*:${n}>([^<]*)<`)) || [])[1] ?? '').trim();
export const readInfo = (t: string) => ({ maker: pick(t, 'Manufacturer'), model: pick(t, 'Model'), firmware: pick(t, 'FirmwareVersion'), serial: pick(t, 'SerialNumber') });
export const rebootAccepted = (status: number, t: string) => status === 200 && /SystemRebootResponse/.test(t);
export const cameraName = (unit: string, port: number) => unit + ' / Avigilon camera on ' + port;

/** The restart history of one port, newest first: rows of public.cos_cam_setting_recent_v1 whose `before.port` is this port. */
export const portRows = (recent: unknown, port: number) => Array.isArray(recent) ? recent.filter(r => r && Number(r.before?.port) === port) : [];

