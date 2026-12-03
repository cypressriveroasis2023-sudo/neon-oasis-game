import {exactUnitName} from '../../supabase/functions/cos-operations-pages/routers';

/**
 * The live unit check judged camera by camera.
 *
 * A saved service-port check on the unit's shared tracker address answers for
 * the router path only. It must not be reported as the unit being online while
 * a camera on that unit is down or still unconfirmed. A probe that fails or
 * gets no answer is Unknown ("Not answering"), never Offline. Offline is only
 * a status a camera source has already confirmed, and that source stays on the line.
 */

export type ProbeResult = 'answering' | 'not_answering' | 'error' | 'none';
export type ProviderStatus = 'online' | 'offline' | 'unknown';

export type ListedCamera = {
  name: string;
  status: ProviderStatus;
  port: number | null;
  removed: boolean;
  /** In the shop, or otherwise not at the site. Shown on the card, not judged as a field outage. */
  away: boolean;
  /** On the unit for the live check. A spare and a camera taken off by hand are not. */
  onUnit: boolean;
};

type FeedCamera = {
  name?: string | null;
  status?: string | null;
  port?: number | null;
  removed?: boolean;
  atSite?: boolean;
};

export type CameraFeedUnit = {
  source?: string | null;
  cameraList?: readonly FeedCamera[] | null;
  down?: readonly {name?: string | null; status?: string | null}[] | null;
  awayFromSite?: readonly {name?: string | null; status?: string | null}[] | null;
};

const asStatus = (value: unknown): ProviderStatus => value === 'online' || value === 'offline' ? value : 'unknown';

/**
 * Every camera the card should list. Star4Live's own list comes first. A camera
 * the feed or a provider health row names, and the list left out, is added with
 * that camera's own status. Avigilon units stay one line: they have no per-camera feed.
 */
export function camerasOnUnit(unit: CameraFeedUnit, extras: readonly {name: string; status: ProviderStatus}[] = []): ListedCamera[] {
  const list = Array.isArray(unit.cameraList) ? unit.cameraList : [];
  const removed = new Set(list.filter(camera => camera?.removed && camera.name).map(camera => String(camera.name).trim().toUpperCase()));
  const out: ListedCamera[] = [];
  const seen = new Set<string>();
  const same = (left: string, right: string) => {
    const a = left.trim().toUpperCase();
    const b = right.trim().toUpperCase();
    return a === b || (cameraShortName(left).toUpperCase() === cameraShortName(right).toUpperCase() && cameraShortName(left).length > 0);
  };
  const worse = (left: ProviderStatus, right: ProviderStatus): ProviderStatus =>
    left === 'offline' || right === 'offline' ? 'offline' : left === 'online' || right === 'online' ? 'online' : 'unknown';
  const add = (name: string, status: ProviderStatus, port: number | null, removedFlag: boolean, away: boolean) => {
    const trimmed = name.trim();
    const key = trimmed.toUpperCase();
    if (!key || (removed.has(key) && !removedFlag)) return;
    const index = out.findIndex(camera => same(camera.name, trimmed));
    if (index >= 0) {
      const held = out[index];
      if (held.removed || removedFlag) return;
      if (trimmed.includes('/') && !held.name.includes('/')) held.name = trimmed;
      held.status = worse(held.status, removedFlag ? 'unknown' : status);
      if (held.port == null && port != null) held.port = port;
      // Away wins. A camera also named on the down list is still away, and is not probed.
      if (away) held.away = true;
      held.onUnit = !held.removed && !held.away;
      seen.add(key);
      return;
    }
    if (seen.has(key)) return;
    seen.add(key);
    out.push({name: trimmed, status: removedFlag ? 'unknown' : status, port, removed: removedFlag, away, onUnit: !removedFlag && !away});
  };
  for (const camera of list) {
    if (!camera?.name) continue;
    add(camera.name, asStatus(camera.status), typeof camera.port === 'number' ? camera.port : null, camera.removed === true, camera.atSite === false);
  }
  // Avigilon is one unit line. Its synthetic "down" name is not a camera to add.
  if (unit.source === 'ip_check') return out;
  for (const camera of unit.down || []) if (camera?.name) add(camera.name, asStatus(camera.status), null, false, false);
  for (const camera of unit.awayFromSite || []) if (camera?.name) add(camera.name, asStatus(camera.status), null, false, true);
  for (const camera of extras) add(camera.name, camera.status, null, false, false);
  return out;
}

/** Provider camera rows (Star4Live / VCC), not a unit-level service-port row. */
export function providerCameras(
  rows: readonly {unit?: string; name?: string; evidence?: {kind?: string; status?: string} | null}[] | null | undefined,
  unitKey: string,
): {name: string; status: ProviderStatus}[] {
  const key = exactUnitName(unitKey);
  if (!key || !Array.isArray(rows)) return [];
  const out: {name: string; status: ProviderStatus}[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (exactUnitName(row?.unit) !== key || row?.evidence?.kind !== 'provider') continue;
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (!name || exactUnitName(name) === key || seen.has(name.toUpperCase())) continue;
    seen.add(name.toUpperCase());
    out.push({name, status: asStatus(row.evidence.status)});
  }
  return out;
}

export function cameraShortName(name: string): string {
  const parts = name.split('/').map(part => part.trim()).filter(Boolean);
  return parts.length > 1 ? parts[parts.length - 1] : name.trim();
}

export type DeviceProbe = {
  ports: readonly number[];
  outcome: 'error' | 'unavailable' | readonly {port: number; reachable: boolean}[];
};

export type ProbeTarget = {id: string; publicIp: string; ports: number[]};

/** One probe per saved address and port list. Records that share it reuse the result. */
export function probeTargets(devices: readonly {id: string; publicIp: string; ports: readonly number[]}[]): ProbeTarget[] {
  const grouped = new Map<string, ProbeTarget>();
  for (const device of devices) {
    const ports = [...new Set(device.ports.filter(port => Number.isInteger(port) && port >= 1 && port <= 65535))].sort((left, right) => left - right);
    if (!device.publicIp || !ports.length || !/^[1-9]\d{0,14}$/.test(device.id)) continue;
    const key = device.publicIp + '\n' + ports.join(',');
    if (!grouped.has(key)) grouped.set(key, {id: device.id, publicIp: device.publicIp, ports});
  }
  return [...grouped.values()];
}

/**
 * The result of this camera's own port. Records that share a port set carry
 * the same result. No answer and a broken probe stay distinct from a
 * confirmed offline. A missing read-only probe is unavailable, not a miss.
 */
export function assignProbes(cameras: readonly {port: number | null}[], devices: readonly DeviceProbe[]): ProbeResult[] {
  const read = (device: DeviceProbe, port: number): ProbeResult => {
    if (device.outcome === 'unavailable') return 'none';
    if (device.outcome === 'error') return 'error';
    const found = device.outcome.find(item => item.port === port);
    if (!found || typeof found.reachable !== 'boolean') return 'error';
    return found.reachable ? 'answering' : 'not_answering';
  };
  return cameras.map(camera => {
    if (camera.port == null) return 'none';
    const hits = devices.filter(device => device.ports.includes(camera.port as number)).map(device => read(device, camera.port as number));
    if (!hits.length) return 'none';
    const distinct = new Set(hits);
    if (distinct.size !== 1) return 'error';
    return hits[0];
  });
}

/** Avigilon keeps the unit service-port result. Every other unit with no listed camera is Check, never Online. */
export function unitCheckPath(source: string | null | undefined, onUnitCameras: number): 'avigilon' | 'cameras' | 'unlisted' {
  if (source === 'ip_check') return 'avigilon';
  return onUnitCameras > 0 ? 'cameras' : 'unlisted';
}

export type LiveCameraFact = {
  name: string;
  port: number | null;
  provider: ProviderStatus | null;
  providerLabel: string | null;
  probe: ProbeResult;
};

export type LiveCameraLine = {
  name: string;
  short: string;
  state: 'answering' | 'not_answering' | 'offline' | 'unknown';
  label: string;
};

export type LiveCheckCard = {
  tone: 'up' | 'problem' | 'check';
  detail: string;
  lines: LiveCameraLine[];
};

function lineOf(camera: LiveCameraFact): LiveCameraLine {
  const short = cameraShortName(camera.name);
  const source = camera.providerLabel || 'the camera source';
  if (camera.provider === 'offline') return {name: camera.name, short, state: 'offline', label: 'Offline · ' + source};
  if (camera.probe === 'error') return {name: camera.name, short, state: 'unknown', label: 'Unknown'};
  if (camera.probe === 'not_answering') return {name: camera.name, short, state: 'not_answering', label: 'Not answering'};
  if (camera.probe === 'answering') return {name: camera.name, short, state: 'answering', label: 'Answering'};
  if (camera.provider === 'online' && camera.providerLabel) return {name: camera.name, short, state: 'unknown', label: 'Online · ' + camera.providerLabel};
  return {name: camera.name, short, state: 'unknown', label: 'Unknown'};
}

function named(line: LiveCameraLine, camera: LiveCameraFact): string {
  if (line.state === 'offline') return line.short + ' offline (' + (camera.providerLabel || 'the camera source') + ')';
  if (line.state === 'not_answering') return line.short + ' not answering';
  if (line.label.startsWith('Online · ')) return line.short + ' not confirmed live';
  return line.short + ' unknown';
}

/** Router online and every camera answering is Online. A source that says offline is Problem. One miss, a probe error, or an unknown router is Check. */
export function liveCameraCard(input: {router: 'online' | 'offline' | 'unknown'; cameras: readonly LiveCameraFact[]}): LiveCheckCard {
  const lines = input.cameras.map(lineOf);
  const answering = lines.filter(line => line.state === 'answering').length;
  const confirmedDown = lines.some(line => line.state === 'offline');
  const allAnswering = lines.length > 0 && answering === lines.length;
  const tone: LiveCheckCard['tone'] = confirmedDown ? 'problem' : !allAnswering || input.router !== 'online' ? 'check' : 'up';
  const router = input.router === 'online' ? 'Router online' : input.router === 'offline' ? 'Router offline' : 'Router not confirmed';
  const pending = lines.flatMap((line, index) => line.state === 'answering' ? [] : [named(line, input.cameras[index])]);
  const detail = router + ' · ' + answering + ' of ' + lines.length + ' cameras answering' + (pending.length ? ' · ' + pending.join(' · ') : '');
  return {tone, detail, lines};
}
