// Pure decoders for the unwrapped LAPI replies from camera.ts. Keep errors safe to
// store in COS. Never include device-supplied text, addresses or serials in them.
type Reply = { http: number; json: unknown };
type Fields = Record<string, unknown>;
type Segment = { b: number; e: number; motion: boolean };
const object = (x: unknown): x is Fields => !!x && typeof x === 'object' && !Array.isArray(x);

function uint(value: unknown, error: string, max = Number.MAX_SAFE_INTEGER): number {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0 || n > max) throw new Error(error);
  return n;
}

function read(r: Reply, name: string): Fields {
  if (r?.http !== 200) {
    const code = Number.isInteger(r?.http) ? ' HTTP ' + r.http : ' unavailable';
    throw new Error(name + code);
  }
  const j = r.json;
  if (!object(j) || !object(j.Data) ||
      (j.ResponseCode !== undefined && j.ResponseCode !== 0 && j.ResponseCode !== '0')) {
    // The camera's own answer code, digits only (29 Dec 2026), so IT can tell a missing card from a refused page.
    const code = object(j) && /^\d{1,9}$/.test(String(j.ResponseCode ?? '')) ? ' (code ' + String(j.ResponseCode) + ')' : '';
    throw new Error(name + ' unreadable' + code);
  }
  return j.Data;
}

export function assertIdentity(r: Reply, serial: string | null): void {
  if (typeof serial !== 'string' || !serial.trim()) throw new Error('No saved device serial');
  const seen = read(r, 'Device serial').SerialNumber;
  if (typeof seen !== 'string' || !seen.trim()) throw new Error('Device serial unavailable');
  if (seen.trim() !== serial.trim()) throw new Error('Device serial mismatch');
}

export function storage(r: Reply, recorder: boolean): {
  sd_num: number; sd_status: number | null; total_mb: number | null; free_mb: number | null;
} {
  const d = read(r, 'Storage');
  const list = recorder ? d.LocalHDDList : d.SDList;
  const count = recorder ? d.LocalHDDNum : d.SDNum;
  const error = 'Storage details incomplete';
  const n = count === undefined ? undefined : uint(count, error);
  // Some devices omit an empty list. Only a zero count can stand in for it.
  const disks = list == null && n === 0 ? [] : list;
  if (!Array.isArray(disks) || (n !== undefined && n !== disks.length)) throw new Error(error);
  let status: number | null = null;
  let total: number | null = disks.length ? 0 : null;
  let free: number | null = disks.length ? 0 : null;
  for (const disk of disks) {
    if (!object(disk)) throw new Error(error);
    const code = uint(disk.Status, error, 2147483647);
    const size = disk.TotalCapacity == null ? null : uint(disk.TotalCapacity, error);
    const left = disk.RemainCapacity == null ? null : uint(disk.RemainCapacity, error);
    if ((code === 3 && !size) || (size !== null && left !== null && left > size)) throw new Error(error);
    // Status 3 is normal. A later drive warning must not be hidden by the first drive.
    if (status === null || status === 3) status = code;
    total = total === null || size === null ? null : uint(total + size, error);
    free = free === null || left === null ? null : uint(free + left, error);
  }
  return { sd_num: disks.length, sd_status: status, total_mb: total, free_mb: free };
}

export function channels(r: Reply): number[] {
  const list = read(r, 'Recorder channels').DeviceInfos;
  const error = 'Recorder channel list incomplete';
  if (!Array.isArray(list)) throw new Error(error);
  const ids = new Set<number>();
  for (const entry of list) {
    if (!object(entry) || typeof entry.SerialNumber !== 'string') throw new Error(error);
    if (!entry.SerialNumber.trim()) continue; // unassigned channel
    const id = uint(entry.ID, error, 32);
    if (!id || ids.has(id)) throw new Error(error);
    ids.add(id);
  }
  return [...ids];
}

export function recordPage(r: Reply, b: number, e: number, recorder: boolean): {
  partial: boolean; segments: Segment[];
} {
  const d = read(r, 'Record search');
  const error = 'Recording index incomplete';
  if (!Number.isSafeInteger(b) || !Number.isSafeInteger(e) || b >= e) throw new Error('Invalid recording window');
  const counts = [d.Total, d.Nums].filter(x => x !== undefined).map(x => uint(x, error));
  const list = d.RecordInfos == null && counts.includes(0) ? [] : d.RecordInfos;
  if (!Array.isArray(list) || counts.some(n => n < list.length)) throw new Error(error);
  const segments: Segment[] = [];
  for (const item of list) {
    if (!object(item)) throw new Error(error);
    const start = uint(item.Begin, error), end = uint(item.End, error);
    if (!start || end <= start || start > e || end < b) throw new Error(error);
    // Inclusive endpoints can appear in two adjoining queries. Only count this window.
    if (start === e || end === b) continue;
    const type = item.RecordType === undefined ? 0 : uint(item.RecordType, error);
    const motion = recorder ? (type & 4) !== 0 : type > 0 && type !== 1;
    segments.push({ b: Math.max(b, start), e: Math.min(e, end), motion });
  }
  return { partial: counts.some(n => n > list.length), segments };
}
