// Before-offline index lookup. Use the same login and read-only URLs as Camera Desk.
// The recorder's identity and the channel's identity must both match before playback.
import { CAM_PORTS, get, guarded, INFO, login, LOGIN, REC_CHANNELS, recSearch, SEARCH } from '../cos-camera-desk/camera.ts';
import { directPublicHost } from '../_shared/scheduledDirectService.ts';

type Target = {
  host: string; port: number; serial: string; source: 'alibi' | 'recorder';
  channel: number; channel_serial: string | null;
};
type Channel = { channel: number; serial: string };
type Segment = { begin: number; end: number };
type Result = { channels?: Channel[]; window?: Segment | null };
type Reason = 'auth' | 'identity' | 'unsupported' | 'transfer' | 'incomplete';
class IndexError extends Error { constructor(reason: Reason) { super(reason); } }

const MAX_BODY = 256 * 1024;
const LOOKBACK = 1200;

// Bound the actual decompressed bytes *before* the Desk helper calls .text() / .json().
// The login challenge, device info, channel list and records share one deadline.
function bounded(t: Target): typeof fetch {
  const request = guarded(t.host);
  const signal = AbortSignal.timeout(12_000);
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(input instanceof Request ? input.url : input);
    if (Number(u.port || 80) !== t.port) throw new IndexError('identity');
    const r = await request(input, { ...init, redirect: 'error', signal });
    const challenge = u.pathname === LOGIN && !new Headers(init?.headers).has('authorization');
    if (challenge || r.status !== 200) {
      await r.body?.cancel();
      if (challenge && r.status === 401 && /^Digest\s/i.test(r.headers.get('www-authenticate') ?? '')) {
        return new Response(null, { status: 401, headers: r.headers });
      }
      if (r.status === 401 || r.status === 403) throw new IndexError('auth');
      if ([404, 405, 501].includes(r.status) || (challenge && r.ok)) throw new IndexError('unsupported');
      throw new IndexError('transfer');
    }
    if (!r.body) throw new IndexError('incomplete');
    const reader = r.body.getReader(), bytes = new Uint8Array(MAX_BODY);
    let used = 0;
    try {
      if (Number(r.headers.get('content-length')) > MAX_BODY) throw new IndexError('transfer');
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.byteLength > MAX_BODY - used) throw new IndexError('transfer');
        bytes.set(value, used);
        used += value.byteLength;
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    return new Response(bytes.subarray(0, used), { status: r.status });
  }) as typeof fetch;
}

function integer(v: unknown): number {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw new IndexError('incomplete');
  return n;
}
function serial(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s || s.length > 128 || /[\x00-\x1f\x7f]/.test(s) || /^(?:0+|unknown|n\/a|null)$/i.test(s)) throw new IndexError('identity');
  return s;
}

function channels(data: Record<string, unknown>): Channel[] {
  const list = data.DeviceInfos;
  if (!Array.isArray(list) || list.length > 32 ||
      [data.Total, data.Nums].some(n => n !== undefined && integer(n) !== list.length)) throw new IndexError('incomplete');
  const out: Channel[] = [];
  for (const c of list) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) throw new IndexError('incomplete');
    // Unused inputs have no serial. Never fall back to channel 1.
    if (c?.SerialNumber == null || String(c.SerialNumber).trim() === '') continue;
    const n = integer(c.ID), sn = serial(c.SerialNumber);
    if (n < 1 || n > 32 || out.some(x => x.channel === n || x.serial === sn)) throw new IndexError('identity');
    out.push({ channel: n, serial: sn });
  }
  if (!out.length) throw new IndexError('incomplete');
  return out;
}

function latest(data: Record<string, unknown>, end: number): Segment | null {
  // Cameras report Total, recorders report Nums. Do not confuse a partial page or
  // missing result with positive evidence that the recording index was empty.
  const list = data.RecordInfos === undefined ? [] : data.RecordInfos;
  const counts = [data.Total, data.Nums].filter(v => v !== undefined);
  if (!Array.isArray(list) || !counts.length || counts.some(v => integer(v) !== list.length)) throw new IndexError('incomplete');
  if (!list.length) return null;
  const segments = list.map(x => {
    const begin = integer(x?.Begin), stop = integer(x?.End);
    if (begin === 0 || stop <= begin) throw new IndexError('incomplete');
    return { begin: Math.max(begin, end - LOOKBACK), end: Math.min(stop, end) };
  }).filter(x => x.end > x.begin).sort((a, b) => a.begin - b.begin);
  if (!segments.length) throw new IndexError('incomplete');
  // Continuous and motion entries may overlap. Never bridge a recording gap.
  let last = segments[0];
  for (const s of segments) {
    if (s.begin > last.end) last = s;
    else last.end = Math.max(last.end, s.end);
  }
  return { begin: Math.max(last.begin, last.end - 30), end: last.end };
}

export async function alibiRecords(t: Target, user: string, password: string, end: number): Promise<Result> {
  try {
    if (!CAM_PORTS.includes(t.port) || !['alibi', 'recorder'].includes(t.source)) throw new IndexError('unsupported');
    if (directPublicHost(t.host) !== t.host || !Number.isInteger(t.channel) || t.channel < 0 || t.channel > 32 ||
        (t.source === 'alibi' && t.channel !== 0)) throw new IndexError('identity');
    if (!Number.isSafeInteger(end) || end <= LOOKBACK || end > Date.now() / 1000) throw new IndexError('incomplete');
    if (!user || !password) throw new IndexError('auth');
    const expected = serial(t.serial), channelSerial = t.channel ? serial(t.channel_serial) : null;
    const session = await login(bounded(t), t.host, t.port, user, password);
    const read = async (path: string, query = ''): Promise<Record<string, unknown>> => {
      const { json } = await get(session, path, query);
      if ((json?.ResponseCode !== undefined && json.ResponseCode !== 0) || !json?.Data ||
          typeof json.Data !== 'object' || Array.isArray(json.Data)) throw new IndexError('incomplete');
      return json.Data;
    };
    if (serial((await read(INFO)).SerialNumber) !== expected) throw new IndexError('identity');
    if (t.source === 'recorder') {
      const current = channels(await read(REC_CHANNELS));
      if (!t.channel) return { channels: current };
      if (!current.some(c => c.channel === t.channel && c.serial === channelSerial)) throw new IndexError('identity');
    }
    const records = await read(t.channel ? recSearch(t.channel) : SEARCH, `Begin=${end - LOOKBACK}&End=${end}`);
    return { window: latest(records, end) };
  } catch (e) {
    if (e instanceof IndexError) throw e;
    if (e instanceof Error && e.message === 'login refused; not retried') throw new IndexError('auth');
    // Never surface raw transport messages, camera addresses or session IDs.
    throw new IndexError('transfer');
  }
}
