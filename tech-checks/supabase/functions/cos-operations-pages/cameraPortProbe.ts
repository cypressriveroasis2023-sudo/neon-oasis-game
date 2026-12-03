import {savedCameraConnection} from './cameraEvidence.ts';
import {CameraDiagnosticError} from './cameraDiagnostics.ts';

/**
 * Read-only port probe for "Check this unit now".
 *
 * NOT DEPLOYED. The live camera-health-check function writes: it updates a
 * router's current status, saves a camera offline after one short miss, and
 * increments failure counts. This path connects to the saved public address
 * and returns what answered. It does not call that function and it does not
 * write. The owner deploys cos-operations-pages before the card can use it.
 * Until that deploy, the route is missing and the card shows Check.
 */
export const CAMERA_PORT_PROBE_CONTRACT = 'COS_CAMERA_PORT_PROBE_V1' as const;

export type ProbeConnect = (host: string, port: number, signal: AbortSignal) => Promise<{close(): void}>;

export type CameraPortProbe = {
  contract: typeof CAMERA_PORT_PROBE_CONTRACT;
  probeOnly: true;
  deviceId: number;
  unitKey: string;
  publicIp: string;
  mode: 'ports';
  checkedAt: string;
  ports: {port: number; reachable: boolean; latencyMs: number | null}[];
};

function deny(message: string, status = 503): never {
  throw new CameraDiagnosticError(message, status);
}

/** One TCP attempt. A miss is not saved. A second attempt is the caller's choice. */
export async function connectPort(connect: ProbeConnect, host: string, port: number, signal: AbortSignal, timeoutMs = 2200): Promise<{reachable: boolean; latencyMs: number | null}> {
  const started = Date.now();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, {once: true});
  const timer = setTimeout(cancel, timeoutMs);
  let opened: {close(): void} | undefined;
  try {
    if (signal.aborted) return {reachable: false, latencyMs: null};
    opened = await connect(host, port, controller.signal);
    if (controller.signal.aborted) return {reachable: false, latencyMs: null};
    return {reachable: true, latencyMs: Math.max(0, Date.now() - started)};
  } catch {
    return {reachable: false, latencyMs: null};
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    try { opened?.close(); } catch { /* already closed */ }
  }
}

/** A single miss is tried once more. Two misses stay a miss. Nothing is written. */
export async function probePort(connect: ProbeConnect, host: string, port: number, signal: AbortSignal): Promise<{reachable: boolean; latencyMs: number | null}> {
  const first = await connectPort(connect, host, port, signal);
  if (first.reachable || signal.aborted) return first;
  return connectPort(connect, host, port, signal);
}

/**
 * The browser sends the address and ports it was shown. They are accepted
 * only when they still match the saved camera record. The saved record is
 * read. It is not updated.
 */
export async function probeSavedCamera(input: {
  id: string;
  body: unknown;
  headers: Record<string, string>;
  fetcher: typeof fetch;
  connect: ProbeConnect;
  signal?: AbortSignal;
}): Promise<CameraPortProbe> {
  const {id, body, headers, fetcher, connect} = input;
  if (!/^[1-9]\d{0,14}$/.test(id) || !Number.isSafeInteger(Number(id))) deny('Invalid camera record.', 400);
  const sent = body as {mode?: unknown; ports?: unknown; publicIp?: unknown; unitKey?: unknown};
  if (!sent || typeof sent !== 'object' || Array.isArray(sent) || Object.keys(sent).sort().join(',') !== 'mode,ports,publicIp,unitKey'
    || sent.mode !== 'ports' || typeof sent.unitKey !== 'string' || sent.unitKey.length > 250
    || typeof sent.publicIp !== 'string' || !Array.isArray(sent.ports) || !sent.ports.length || sent.ports.length > 32
    || sent.ports.some(port => !Number.isInteger(port) || Number(port) < 1 || Number(port) > 65535)) deny('Use the saved camera connection.', 400);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  input.signal?.addEventListener('abort', cancel, {once: true});
  if (input.signal?.aborted) cancel();
  const timer = setTimeout(cancel, 25000);
  const base = 'https://goqrnolcvqnirjmzaeyk.supabase.co';
  try {
    const saved = await fetcher(base + '/rest/v1/camera_devices?id=eq.' + id + '&select=id,unit_key,public_ip,expected_ports,monitoring_enabled', {headers, signal: controller.signal});
    if (!saved.ok) deny('The saved camera connection could not be verified.', [401, 403].includes(saved.status) ? saved.status : 503);
    const rows = await saved.json();
    if (!Array.isArray(rows) || rows.length !== 1) deny('This camera record is unavailable. Refresh the unit.', 409);
    const device = rows[0];
    const connection = savedCameraConnection(device.public_ip, device.expected_ports);
    if (!connection || device.monitoring_enabled === false) deny('This camera has no enabled public connection to check.', 409);
    const ports = [...new Set(sent.ports as number[])].sort((left, right) => left - right);
    if (device.unit_key !== sent.unitKey || connection.publicIp !== sent.publicIp || JSON.stringify(connection.ports) !== JSON.stringify(ports)) deny('The saved connection changed. Refresh this unit before checking it.', 409);
    const checked = await Promise.all(ports.map(async port => {
      const result = await probePort(connect, connection.publicIp, port, controller.signal);
      return {port, reachable: result.reachable, latencyMs: result.latencyMs};
    }));
    return {
      contract: CAMERA_PORT_PROBE_CONTRACT,
      probeOnly: true,
      deviceId: Number(id),
      unitKey: device.unit_key,
      publicIp: connection.publicIp,
      mode: 'ports',
      checkedAt: new Date().toISOString(),
      ports: checked,
    };
  } catch (error) {
    if (error instanceof CameraDiagnosticError) throw error;
    return deny('The read-only connection check could not be completed. Nothing was saved.');
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener('abort', cancel);
  }
}
