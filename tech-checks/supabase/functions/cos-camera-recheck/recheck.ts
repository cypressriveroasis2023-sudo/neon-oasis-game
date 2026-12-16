// Pure parts of cos-camera-recheck, kept apart so they can be tested without the network.

/** Camera local addresses on a COS unit and their web port (192.168.10.14 is port 1400, .15 is 1500 ...). */
const CAMERA_LOCAL = /^192\.168\.10\.(1[4-79])$/;
export const cameraWebPort = (localIp: unknown): number | null => {
  const m = CAMERA_LOCAL.exec(typeof localIp === 'string' ? localIp.trim() : '');
  return m ? Number(m[1]) * 100 : null;
};
export const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const PRIVATE = /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;
export const publicHost = (ip: unknown): ip is string => typeof ip === 'string' && IPV4.test(ip) && !PRIVATE.test(ip);
export const unitKey = (v: unknown) => typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 80) : '';

export type Device = {
  id: number; unit_key: string | null; device_name: string | null; public_ip: string | null; device_serial: string | null;
  source_status: string | null; source_last_seen_at: string | null; last_online_at: string | null; last_probe_online_at: string | null;
  monitoring_enabled: boolean | null; activation_state: string | null; source: string | null; source_metadata: Record<string, unknown> | null;
};
export type Health = {camera_device_id: number; checked_at: string | null; port_status: Record<string, any> | null};

/** One camera as the card shows it: what Star4Live says, and what COS's own check of the camera's own port found. */
export type CameraCheck = {
  id: number; unit: string; name: string; port: number; ip: string;
  star: 'online' | 'offline' | 'unknown'; starAt: string | null; starOnlineAt: string | null;
  open: boolean | null; at: string | null; ms: number | null;
};

const iso = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null;
const star = (v: unknown): CameraCheck['star'] => { const s = typeof v === 'string' ? v.trim().toLowerCase() : ''; return s === 'online' || s === 'offline' ? s : 'unknown'; };

/** Star4Live cameras that sit on a known camera port of a public unit address. Anything else is left out, never guessed. */
export function cameraChecks(devices: Device[], health: Health[]): CameraCheck[] {
  const byId = new Map(health.map(h => [Number(h.camera_device_id), h]));
  const out: CameraCheck[] = [];
  for (const d of devices) {
    if (!d || d.source !== 'vigilant_control_center' || d.monitoring_enabled === false) continue;
    if (typeof d.activation_state === 'string' && d.activation_state.toLowerCase() !== 'active') continue;
    const port = cameraWebPort(d.source_metadata?.localIp), unit = unitKey(d.unit_key);
    if (!port || !unit || !publicHost(d.public_ip)) continue;
    const h = byId.get(Number(d.id)), p = h?.port_status && typeof h.port_status === 'object' ? h.port_status[String(port)] : null;
    const open = p && typeof p.online === 'boolean' ? p.online : null;
    out.push({
      id: Number(d.id), unit, name: String(d.device_name || '').trim().slice(0, 120), port, ip: d.public_ip,
      star: star(d.source_status), starAt: iso(d.source_last_seen_at), starOnlineAt: iso(d.last_online_at),
      // checked_at is rewritten to Star4Live's time every 15 minutes (cron job 13), so the time the port answered is the
      // sweep's own last_probe_online_at. It is a unit-level time, so it is used only where this camera's own port answered.
      open, at: open === true ? iso(d.last_probe_online_at) : null, ms: open && typeof p.latency_ms === 'number' && Number.isFinite(p.latency_ms) ? Math.round(p.latency_ms) : null,
    });
  }
  return out.sort((a, b) => a.unit.localeCompare(b.unit, 'en', {numeric: true}) || a.port - b.port);
}

/** The Star4Live search word for a unit: its number, as Tech Check's Star4Live sync searches it. */
export function starQuery(unit: string): string | null {
  const m = /(\d{1,3}(?:\.\d+)?)\s*$/.exec(unit) || /(\d{1,3}(?:\.\d+)?)/.exec(unit);
  if (!m) return null;
  const [base, ...rest] = m[1].split('.');
  return base.padStart(3, '0') + (rest.length ? '.' + rest.join('.') : '');
}

/** Star4Live's answer for each serial we asked about. A serial listed twice with different answers is unknown. */
export function starBySerial(resources: any[], serials: string[]): Map<string, 'online' | 'offline' | 'unknown'> {
  const want = new Set(serials.map(s => s.trim().toLowerCase()).filter(Boolean)), seen = new Map<string, Set<string>>();
  for (const r of resources || []) {
    const s = String(r?.deviceSerial || '').trim().toLowerCase();
    if (!want.has(s)) continue;
    const v = r?.status === 1 || r?.status === '1' ? 'online' : r?.status === 0 || r?.status === '0' ? 'offline' : 'unknown';
    seen.set(s, (seen.get(s) || new Set()).add(v));
  }
  const out = new Map<string, 'online' | 'offline' | 'unknown'>();
  for (const [s, v] of seen) out.set(s, v.size === 1 ? [...v][0] as 'online' | 'offline' | 'unknown' : 'unknown');
  return out;
}

/** What the card should say after a live check. */
export function verdict(star: string, tcp: boolean, http: number | null): 'online' | 'reachable' | 'offline' | 'unknown' {
  if (star === 'online') return 'online';
  if (tcp && http !== null) return 'reachable';
  if (!tcp && star === 'offline') return 'offline';
  return 'unknown';
}

/**
 * The quick Star4Live pass (every 5 minutes between the full syncs): only the status of cameras the full sync has
 * already matched by serial. A serial Star4Live lists twice with different answers, or does not list, is left to the
 * full sync. Returns the device ids to mark online and offline, and the ones whose status changed.
 */
export function quickStatus(devices: Pick<Device, 'id' | 'device_serial' | 'source_status' | 'source_metadata'>[], resources: any[]) {
  const matched = devices.filter(d => d.device_serial && (d.source_metadata as any)?.identityStatus === 'verified' && (d.source_metadata as any)?.matchedBy);
  const answers = starBySerial(resources, matched.map(d => String(d.device_serial)));
  const online: number[] = [], offline: number[] = [], changed: {id: number; from: string; to: string}[] = [];
  for (const d of matched) {
    const a = answers.get(String(d.device_serial).trim().toLowerCase());
    if (a !== 'online' && a !== 'offline') continue;
    (a === 'online' ? online : offline).push(Number(d.id));
    const from = String(d.source_status || '').toLowerCase();
    if (from !== a) changed.push({id: Number(d.id), from: from || 'unknown', to: a});
  }
  return {online, offline, changed, skipped: matched.length - online.length - offline.length};
}
