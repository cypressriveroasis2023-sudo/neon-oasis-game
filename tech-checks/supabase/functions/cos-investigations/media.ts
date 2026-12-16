// Investigation worker only. Reuse Camera Desk's read-only LAPI, RTSP and MP4 code.
// A recording list indicates availability. Only decoded JPEGs are visual samples.
// All times are Unix seconds. Sample times are approximate playback offsets from
// the requested seek point: an NVR may return a neighboring keyframe.
import LibAV from 'npm:@voyagerx/libav.js@0.0.21';
import jpeg from 'npm:jpeg-js@0.4.4';
import {
  CAM_PORTS,
  get,
  guarded,
  INFO,
  login,
  REC_CHANNELS,
  recSearch,
  SEARCH,
} from '../cos-camera-desk/camera.ts';
import { pullClip, ReplayConnectTimeout, toMp4 } from '../cos-camera-desk/clip.ts';
import { omitAvcReplayMetadata } from '../cos-camera-desk/replayAccessUnits.ts';
import { avcSize, hevcSize } from '../cos-camera-desk/sps.ts';

type Target = { cameraId: number; unit: string; begin: number; channel?: number };
export type MediaTask = Target & { caseId: string; seconds: number; retry?: boolean };
export type Segment = { begin: number; end: number; motion: boolean; channel?: number };
export type MediaResult = {
  path: string | null;
  seconds: number;
  codec: string;
  sha256: string;
  // jpeg is transient, never serialize it to a job, log or client.
  frames: { at: number; path: string; jpeg: string }[];
  gaps: string[];
};
const BUCKET = 'cos-investigations';
const camera = { login, get, pullClip };
class Gap extends Error {}
const safe = (problem: unknown, otherwise: string) => problem instanceof Gap ? problem.message : otherwise;
const instant = (n: number) => Number.isSafeInteger(n) && n > 1_700_000_000 && n <= Date.now() / 1000;

function publicIPv4(value: string) {
  if (!/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(value)) return false;
  const numbers = value.split('.').map(Number);
  const [a, b] = numbers;
  return Math.max(...numbers) <= 255 && a > 0 && a < 224 && a !== 10 && a !== 127 &&
    !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && [0, 168].includes(b)) &&
    !(a === 198 && [18, 19].includes(b));
}

// Never derive endpoints, ports or credentials from an email or model response.
// Recheck the current registry and live serial on *every* leased task.
async function open(db: any, t: Target, io: typeof camera) {
  if (!Number.isSafeInteger(t.cameraId) || t.cameraId < 1 || !t.unit?.trim()) {
    throw new Gap('Missing camera assignment.');
  }
  const id = t.cameraId;
  const { data: c } = await db.from('camera_devices')
    .select('id,unit_key,device_serial,device_model,source_metadata,activation_state,do_not_use')
    .eq('id', id).maybeSingle();
  if (!c || Number(c.id) !== id || c.unit_key !== t.unit || c.activation_state !== 'active' || c.do_not_use) {
    throw new Gap('Camera assignment changed or is inactive. Playback held.');
  }
  if (!/^ALI-(?!HR)/i.test(c.device_model)) throw new Gap('Direct camera playback is unavailable for this model.');
  const m = c.source_metadata;
  const recorder = /^ALI-NR/i.test(c.device_model);
  if (
    !c.device_serial?.trim() || m?.identityStatus !== 'verified' ||
    m.matchedBy !== 'device_serial' || m.resourceSerial !== c.device_serial
  ) {
    throw new Gap('COS could not confirm the camera serial.');
  }
  if (t.channel != null && (!recorder || !Number.isInteger(t.channel) || t.channel < 1 || t.channel > 32)) {
    throw new Gap('Invalid recorder channel.');
  }
  const { data: wall } = await db.rpc('cos_wall_targets_v1', { p_camera: id, p_limit: 1 });
  const target = wall?.[0], host = String(target?.host ?? ''), port = Number(target?.port);
  if (
    Number(target?.camera_device_id) !== id || target.unit_key !== c.unit_key ||
    !publicIPv4(host) || !CAM_PORTS.includes(port) || recorder !== (port === 81)
  ) {
    throw new Gap('No verified COS playback address for this camera.');
  }
  // Use the camera's saved account. Never try another password after a refusal.
  const { data: hint } = await db.from('camera_login_hints').select('password_index').eq('camera_device_id', id)
    .maybeSingle();
  const { data: secrets } = await db.rpc('get_camera_playback_secrets');
  const account = Array.isArray(secrets) ? secrets[0] : secrets;
  const user = account?.username;
  const password = [account?.password, ...(account?.alt_passwords ?? [])][Number(hint?.password_index ?? 0)];
  if (!user || !password) throw new Gap('No saved playback account for this camera.');
  const allowed = guarded(host);
  const read =
    ((url: string, options: RequestInit) => allowed(url, { ...options, redirect: 'error' })) as typeof fetch;
  const session = await io.login(read, host, port, user, password);
  const info = await io.get(session, INFO);
  if (
    info.http !== 200 || Number(info.json?.ResponseCode) !== 0 ||
    String(info.json?.Data?.SerialNumber ?? '').trim() !== c.device_serial.trim()
  ) {
    throw new Gap('Live serial could not be matched to COS. Playback held.');
  }
  let channels = [0];
  if (recorder) {
    const result = await io.get(session, REC_CHANNELS);
    const list = result.json?.Data?.DeviceInfos;
    if (result.http !== 200 || Number(result.json?.ResponseCode) !== 0 || !Array.isArray(list)) {
      throw new Gap('Recorder channel list unavailable.');
    }
    const found = list.filter((x) => String(x?.SerialNumber ?? '').trim()).map((x) => Number(x.ID))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 32);
    if (
      !found.length || new Set(found).size !== found.length || (t.channel != null && !found.includes(t.channel))
    ) {
      throw new Gap('Recorder channel assignment could not be confirmed.');
    }
    channels = t.channel == null ? found : [t.channel];
  }
  return { host, port, user, password, session, recorder, channels };
}

export async function searchRecording(
  db: any,
  t: Target & { end: number },
  io = camera,
): Promise<{ segments: Segment[]; gaps: string[] }> {
  const segments: Segment[] = [], gaps: string[] = [];
  const deadline = Date.now() + 50_000;
  try {
    if (!instant(t.begin) || !instant(t.end) || t.end <= t.begin || t.end - t.begin > 86400) {
      throw new Gap('Recording search needs a past interval of up to 24 hours.');
    }
    const { session, channels } = await open(db, t, io);
    for (const channel of channels) {
      const label = channel ? 'Channel ' + channel : 'Camera';
      for (let from = t.begin; from < t.end; from += 21600) {
        if (Date.now() > deadline) throw new Gap('Recording search timed out before all channels were checked.');
        const to = Math.min(t.end, from + 21600);
        const result = await io.get(session, channel ? recSearch(channel) : SEARCH, 'Begin=' + from + '&End=' + to)
          .catch(() => null);
        const d = result?.json?.Data;
        if (
          !result || result.http !== 200 || Number(result.json?.ResponseCode ?? 0) !== 0 || !d ||
          (!Array.isArray(d.RecordInfos) && d.Nums !== 0 && d.Total !== 0)
        ) {
          gaps.push(label + ' did not return a readable recording index.');
          continue;
        }
        const records = Array.isArray(d.RecordInfos) ? d.RecordInfos : [];
        if (Number(d.Total ?? d.Nums ?? 0) > records.length) {
          gaps.push(label + ' returned only part of its recording index.');
        }
        for (const r of records) {
          const a = Number(r?.Begin), b = Number(r?.End), kind = Number(r?.RecordType);
          if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 1 || b <= a) {
            gaps.push(label + ' returned an invalid recording interval.');
            continue;
          }
          const begin = Math.max(from, a), end = Math.min(to, b);
          if (begin >= end) continue;
          // The direct camera distinguishes continuous (1) and event (other)
          // recordings. Recorders have an explicit motion bit.
          const motion = Number.isInteger(kind) && kind > 0 && (channel ? (kind & 4) !== 0 : kind !== 1);
          segments.push({ begin, end, motion, ...(channel ? { channel } : {}) });
        }
      }
      if (!segments.some((s) => (s.channel ?? 0) === channel)) {
        gaps.push(label + ' returned no recording intervals for this window.');
      }
    }
  } catch (e) {
    gaps.push(safe(e, 'Camera recording search unavailable.'));
  }
  return { segments: segments.sort((a, b) => a.begin - b.begin), gaps: [...new Set(gaps)] };
}

// The npm package contains the single-thread H.264/HEVC WASM decoder. No
// remote transcoder, public media URL, native subprocess, browser or GPU.
async function createDecoder() {
  const av = await LibAV.LibAV({ noworker: true, nothreads: true });
  await av.av_log_set_level(av.AV_LOG_QUIET);
  return av;
}
let ready: ReturnType<typeof createDecoder> | undefined;
const decoder = () =>
  ready ??= createDecoder().catch((e) => {
    ready = undefined;
    throw e;
  });
async function decode(data: Uint8Array, hevc: boolean, codecpar?: number) {
  const av = await decoder();
  const [, ctx, packet, frame] = await av.ff_init_decoder(hevc ? 'hevc' : 'h264', { codecpar });
  try {
    const frames = await av.ff_decode_multi(ctx, packet, frame, [{ data, flags: 1, pts: 0, dts: 0 }], true);
    const f = frames[0];
    if (
      frames.length !== 1 || !(f.data instanceof Uint8Array) || f.layout?.length !== 3 ||
      !f.width || !f.height || ![0, 12].includes(f.format)
    ) throw new Gap('Unsupported recording pixel format.');
    const [y, u, v] = f.layout;
    const full = f.format === 12 || ('color_range' in f && f.color_range === 2);
    // Downsample 8-bit planar YUV420 to a compact RGB preview. Keep the source
    // video at its native resolution for owner review.
    const scale = Math.min(1, 800 / f.width, 600 / f.height);
    const width = Math.max(1, Math.round(f.width * scale)), height = Math.max(1, Math.round(f.height * scale));
    const rgba = new Uint8ClampedArray(width * height * 4);
    let i = 0;
    for (let row = 0; row < height; row++) {
      const sy = Math.floor(row * f.height / height);
      const yi = y.offset + sy * y.stride,
        ui = u.offset + (sy >> 1) * u.stride,
        vi = v.offset + (sy >> 1) * v.stride;
      for (let col = 0; col < width; col++) {
        const sx = Math.floor(col * f.width / width), luma = f.data[yi + sx];
        const l = full ? luma : (luma - 16) * 255 / 219;
        const cb = (f.data[ui + (sx >> 1)] - 128) * (full ? 1 : 255 / 224);
        const cr = (f.data[vi + (sx >> 1)] - 128) * (full ? 1 : 255 / 224);
        rgba[i++] = l + 1.402 * cr;
        rgba[i++] = l - 0.344136 * cb - 0.714136 * cr;
        rgba[i++] = l + 1.772 * cb;
        rgba[i++] = 255;
      }
    }
    return new Uint8Array(jpeg.encode({ data: new Uint8Array(rgba.buffer), width, height }, 75).data);
  } finally {
    await av.ff_free_decoder(ctx, packet, frame);
  }
}

// Known synthetic 64x64 red intra pictures for a deployment check (no camera I/O).
export async function verifyDecoder(): Promise<boolean> {
  const samples = [
    'AAAAAWdkAAqs2UQmwEQAAAMABAAAAwDIPEiWWAAAAAFo6+PLIsAAAAFliIQAK//+2OfzLJOXerfoNNpEtqlw6sva+BkJt0dCWC4DWD2j',
    'AAAAAUABDAH//wFgAAADAJAAAAMAAAMAHpWYCQAAAAFCAQEBYAAAAwCQAAADAAADAB6gIIEFllZpJMrwFoCAAAADAIAAAAyEAAAAAUQBwXK0IkAAAAEoAa8dgPfPgP/xzB/KXhczla8f',
  ];
  try {
    for (const [i, sample] of samples.entries()) {
      const picture = jpeg.decode(await decode(Uint8Array.from(atob(sample), (c) => c.charCodeAt(0)), i === 1), {
        useTArray: true,
      });
      if (
        picture.width !== 64 || picture.height !== 64 || picture.data[0] < 220 || picture.data[1] > 30 ||
        picture.data[2] > 30
      ) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function annexB(nals: Uint8Array[]) {
  const size = nals.reduce((total, n) => total + 4 + n.length, 0);
  if (size > 4_000_000) throw new Gap('Keyframe exceeded the preview size limit.');
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const n of nals) {
    bytes[at + 3] = 1;
    bytes.set(n, at + 4);
    at += 4 + n.length;
  }
  return bytes;
}
const hash = async (blob: Blob) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
function base64(data: Uint8Array) {
  let binary = '';
  for (let i = 0; i < data.length; i += 16384) binary += String.fromCharCode(...data.subarray(i, i + 16384));
  return btoa(binary);
}
// Content-addressed keys make retries idempotent. Never overwrite existing media.
async function preserve(db: any, prefix: string, blob: Blob) {
  const sha256 = await hash(blob);
  const path = prefix + '-' + sha256 + (blob.type === 'video/mp4' ? '.mp4' : '.jpg');
  const bucket = db.storage.from(BUCKET);
  const { error } = await bucket.upload(path, blob, { contentType: blob.type, upsert: false, cacheControl: '0' });
  if (error) {
    if (String(error.statusCode ?? error.status) !== '409' && error.error !== 'Duplicate') {
      throw new Gap('COS could not privately save this evidence.');
    }
    const { data } = await bucket.download(path);
    if (!data || data.size !== blob.size || await hash(data) !== sha256) {
      throw new Gap('COS could not verify the existing evidence.');
    }
  }
  return { path, sha256 };
}

export async function acquireMedia(db: any, t: MediaTask, io = camera): Promise<MediaResult> {
  const result: MediaResult = { path: null, seconds: 0, codec: '', sha256: '', frames: [], gaps: [] };
  try {
    if (
      !/^[a-zA-Z0-9_-]{1,80}$/.test(t.caseId) || !instant(t.begin) ||
      !Number.isInteger(t.seconds) || t.seconds < 1 || t.seconds > 30 || !instant(t.begin + t.seconds)
    ) {
      throw new Gap('Expected a past playback request of 1–30 seconds.');
    }
    const { host, port, user, password, recorder, channels } = await open(db, t, io);
    if (recorder && !t.channel) throw new Gap('Recorder playback needs a verified channel.');
    const channel = channels[0];
    const replay = recorder
      ? '/c' + channel + '/b' + t.begin + '/e' + (t.begin + t.seconds) + '/replay/'
      : '/media/record1';
    const pull = (fast: boolean) =>
      io.pullClip(
        host,
        port < 1000 ? 554 : port + 54,
        replay,
        t.begin,
        t.seconds,
        user,
        password,
        fast,
        fast ? 22000 : 38000,
        recorder,
        8000,
      );
    let r = await pull(true);
    if (!r.aus.length && !/401|403|auth|refused/i.test(r.stopReason)) r = await pull(false);
    const { aus, sps, pps, hevc, vps } = r;
    if (aus.length < 2 || !sps || !pps || (hevc && !vps)) {
      throw new Gap('No usable video was returned. Recording or transfer may be incomplete.');
    }
    const size = hevc ? hevcSize(sps) : avcSize(sps);
    if (!size || size[0] * size[1] > 4096 * 2160) throw new Gap('Recording dimensions unavailable or too large.');
    if (!hevc) omitAvcReplayMetadata(aus, sps, r.avcExtensions);
    const keys = aus.map((a, i) => a.key ? i : -1).filter((i) => i >= 0 && i < aus.length - 1);
    if (!keys.length) throw new Gap('No usable keyframe was returned.');
    // toMp4 frees each packet while muxing. Retain only selected intra frames,
    // then take their offsets from the muxer's repaired timestamp sequence.
    const count = size[0] * size[1] > 5_000_000 ? 2 : 3;
    const indexes = new Set(t.retry
      ? [keys[Math.floor(keys.length / 2)]]
      : Array.from({ length: count }, (_, i) => keys[Math.round((keys.length - 1) * i / (count - 1))]));
    const samples = [...indexes].map((i) => ({ i, nals: aus[i].nals }));
    const prefix = t.caseId + '/' + t.cameraId + '-' + channel + '-' + t.begin;
    result.codec = hevc ? 'H.265' : 'H.264';
    const mp4 = toMp4(aus, sps, pps, size[0], size[1], hevc ? vps : null, r.avcExtensions);
    // The final picture occupies one median frame interval in the muxed file.
    const steps = aus.slice(1).map((a, i) => a.ts - aus[i].ts).sort((a, b) => a - b);
    result.seconds = Math.round((aus[aus.length - 1].ts + (steps[steps.length >> 1] || 3600)) / 9000) / 10;
    if (result.seconds < t.seconds - 0.5) result.gaps.push('Only part of the requested clip was recovered.');
    if (result.seconds > t.seconds + 2) {
      result.gaps.push('Playback exceeded the requested interval. Verify time against the camera overlay.');
    }
    const { data: bucket } = await db.storage.getBucket(BUCKET);
    if (bucket?.public !== false) throw new Gap('A private evidence bucket could not be verified.');
    if (mp4.size > 32 * 1024 * 1024) result.gaps.push('Clip exceeded the private evidence transfer limit.');
    else {try {
        Object.assign(result, await preserve(db, prefix, mp4));
      } catch (e) {
        result.gaps.push(safe(e, 'Private video storage unavailable.'));
      }}
    for (const { i, nals } of samples) {
      try {
        const at = t.begin + Math.round(aus[i].ts / 90000);
        const image = await decode(annexB([...(hevc && vps ? [vps] : []), sps, pps, ...nals]), hevc);
        const { path } = await preserve(db, prefix + '-f' + i, new Blob([image], { type: 'image/jpeg' }));
        result.frames.push({ at, path, jpeg: base64(image) });
      } catch (e) {
        result.gaps.push(safe(e, 'A sampled recording frame could not be decoded or saved.'));
      }
    }
  } catch (e) {
    result.gaps.push(e instanceof ReplayConnectTimeout ? 'Video connection timed out.' : safe(e, 'Camera playback unavailable.'));
  }
  result.gaps = [...new Set(result.gaps)];
  return result;
}

type ArchiveTask = MediaTask & {
  path: string;
  // Populated only by the private, case-bound export manifest.
  authorized?: { clipId: number; ownerId: string; sha256: string };
};
type DriveIO = {
  env: (key: string) => string | undefined;
  request: (url: string, options: RequestInit) => Promise<Response>;
};

// Enforce the byte ceiling even without Content-Length. Never include provider
// responses, account details, identifiers or HTTP headers in an error message.
async function readLimited(r: Response, limit: number, exact = false) {
  const fail = () => new Gap('The saved export could not be retrieved or verified.');
  const size = r.headers.get('content-length');
  if (
    r.status !== 200 || r.redirected || !r.body ||
    (size !== null && (!/^\d+$/.test(size) || (exact ? Number(size) !== limit : Number(size) > limit)))
  ) {
    await r.body?.cancel().catch(() => {});
    throw fail();
  }
  const reader = r.body.getReader();
  const bytes = new Uint8Array(limit);
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (n + value.length > limit) throw fail();
      bytes.set(value, n);
      n += value.length;
    }
    if (!n || (exact && n !== limit)) throw fail();
    return bytes.subarray(0, n);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function downloadExport(id: string, bytes: number, io: DriveIO) {
  const [client_id, client_secret, refresh_token] =
    ['TECHCHECK_GOOGLE_CLIENT_ID', 'TECHCHECK_GOOGLE_CLIENT_SECRET', 'TECHCHECK_GOOGLE_REFRESH_TOKEN']
      .map((key) => io.env(key) || '');
  if (!client_id || !client_secret || !refresh_token) throw new Gap('The COS export account is unavailable.');
  const auth = await io.request('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' }),
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  const token = JSON.parse(new TextDecoder().decode(await readLimited(auth, 16384)))?.access_token;
  if (typeof token !== 'string' || !/^[\x21-\x7e]{1,8192}$/.test(token)) {
    throw new Gap('The COS export account is unavailable.');
  }
  const data = await io.request('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media', {
    method: 'GET',
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
  });
  return new Blob([await readLimited(data, bytes, true)], { type: 'video/mp4' });
}

// No camera access. A saved Drive export must match the private manifest and
// Camera Desk index. Never follow a shared link, pasted URL or stored signed URL.
export async function acquireArchive(
  db: any,
  t: ArchiveTask,
  io: DriveIO = { env: (key) => Deno.env.get(key), request: (url, options) => fetch(url, options) },
): Promise<MediaResult> {
  const result: MediaResult = { path: null, seconds: 0, codec: '', sha256: '', frames: [], gaps: [] };
  try {
    const drive = /^drive:([A-Za-z0-9_-]{10,180})\/([A-Za-z0-9_.-]{1,160})$/.exec(t.path);
    const auth = t.authorized;
    if (
      !/^[a-zA-Z0-9_-]{1,80}$/.test(t.caseId) || !instant(t.begin) ||
      !Number.isSafeInteger(t.cameraId) || t.cameraId < 1 || !t.unit?.trim() ||
      !Number.isFinite(t.seconds) || t.seconds <= 0 || t.seconds > 120 ||
      t.path.includes('..') || (drive
        ? !auth || drive[2] !== t.unit.replace(/[^A-Za-z0-9_.-]+/g, '_') ||
          !Number.isSafeInteger(auth.clipId) || auth.clipId < 1 ||
          !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(auth.ownerId) ||
          !/^[0-9a-f]{64}$/.test(auth.sha256)
        : auth !== undefined || !/^[\w.-]+(?:\/[\w.-]+)*\.mp4$/i.test(t.path))
    ) {
      throw new Gap('Invalid recording archive reference.');
    }
    const source = 'incident-review';
    const query = db.from('incident_review_clips').select('id,camera_device_id,begin_unix,seconds,bytes,path,requested_by')
      .eq('path', t.path);
    const [device, clip, from, to] = await Promise.all([
      db.from('camera_devices').select('unit_key,do_not_use').eq('id', t.cameraId).maybeSingle(),
      auth ? query.eq('id', auth.clipId).eq('requested_by', auth.ownerId).maybeSingle()
        : query.order('created_at', { ascending: false }).limit(1).maybeSingle(),
      drive ? null : db.storage.getBucket(source),
      db.storage.getBucket(BUCKET),
    ]);
    const record = clip.data;
    if (
      device.error || clip.error || to.error || (auth && (Number(record?.id) !== auth.clipId ||
        record?.requested_by !== auth.ownerId || record?.path !== t.path)) ||
      device.data?.unit_key !== t.unit || device.data.do_not_use || !record ||
      Number(record.camera_device_id) !== t.cameraId || Number(record.begin_unix) !== t.begin ||
      Number(record.seconds) !== t.seconds || !Number.isSafeInteger(+record.bytes) || record.bytes < 32 ||
      record.bytes > 32 * 1024 * 1024 || (!drive && from?.data?.public !== false) || to.data?.public !== false
    ) {
      throw new Gap('Could not verify the saved video, size, camera assignment or private storage.');
    }
    const blob: Blob | null = drive ? await downloadExport(drive[1], Number(record.bytes), io)
      : (await db.storage.from(source).download(t.path)).data;
    if (!blob || blob.size !== Number(record.bytes) || await blob.slice(4, 8).text() !== 'ftyp' ||
      (auth && await hash(blob) !== auth.sha256)) {
      throw new Gap('The archived video was unavailable or inconsistent with its index.');
    }
    const prefix = t.caseId + '/archive/' + t.cameraId + '-' + t.begin;
    const mp4: Blob = blob.slice(0, blob.size, 'video/mp4');
    if (!drive) Object.assign(result, await preserve(db, prefix, mp4));
    result.seconds = t.seconds;
    const av = await decoder();
    const name = crypto.randomUUID() + '.mp4';
    await av.writeFile(name, new Uint8Array(await mp4.arrayBuffer()));
    try {
      const [fmt, streams] = await av.ff_init_demuxer_file(name, 'mov');
      const pkt = await av.av_packet_alloc();
      try {
        const videos = streams.filter((s) => s.codec_type === av.AVMEDIA_TYPE_VIDEO);
        const s = videos[0];
        if (videos.length !== 1 || ![27, 173].includes(s.codec_id) || !(s.duration > 0) || s.duration > 125) {
          throw new Gap('Archived media has an unsupported video stream.');
        }
        const { width, height } = await av.ff_copyout_codecpar(s.codecpar);
        if (!width || !height || width * height > 4096 * 2160) {
          throw new Gap('Unsupported archived video dimensions.');
        }
        if (drive) Object.assign(result, await preserve(db, prefix, mp4));
        const hevc = s.codec_id === 173;
        result.codec = hevc ? 'H.265' : 'H.264';
        result.seconds = Math.round(s.duration * 10) / 10;
        if (Math.abs(result.seconds - t.seconds) > 2) {
          result.gaps.push('Archived video duration differs from its index. Verify camera time.');
        }
        // Select at most three intra pictures as the demuxer advances, releasing
        // inter-frame packets after each bounded page.
        const offsets = drive ? [0, 0.30, 0.65] : width * height > 5_000_000 ? [0, 0.5] : [0, 0.45, 0.8];
        let last = -1, skipped = 0;
        for (let page = 0; page < 64 && offsets.length; page++) {
          const [code, packets] = await av.ff_read_frame_multi(fmt, pkt, {
            limit: 1_000_000,
            maxPackets: 250,
            index: s.index,
          });
          for (const p of packets[s.index] ?? []) {
            if (!((p.flags || 0) & av.AV_PKT_FLAG_KEY) || !Number.isFinite(p.pts)) continue;
            const seconds = Number(p.pts) * s.time_base_num / s.time_base_den;
            if (seconds < 0 || seconds > s.duration || seconds <= last || seconds < s.duration * offsets[0]) {
              continue;
            }
            let image;
            try {
              image = await decode(p.data, hevc, s.codecpar);
            } catch (e) {
              if (!drive || ++skipped > 3) throw e;
              if (skipped === 1) result.gaps.push('One or more archived keyframes could not be decoded.');
              continue;
            }
            const { path } = await preserve(
              db,
              prefix + '-' + result.sha256 + '-f' + p.pts,
              new Blob([image], { type: 'image/jpeg' }),
            );
            result.frames.push({ at: t.begin + Math.round(seconds), path, jpeg: base64(image) });
            last = seconds;
            offsets.shift();
            if (!offsets.length) break;
          }
          if (code === av.AVERROR_EOF) break;
          if (code !== 0 && code !== -av.EAGAIN) {
            throw new Gap('The archived recording index could not be read in full.');
          }
        }
        if (!result.frames.length) result.gaps.push('No decodable archived keyframe was available.');
      } finally {
        await av.av_packet_free_js(pkt);
        await av.avformat_close_input_js(fmt);
      }
    } finally {
      await av.unlink(name);
    }
  } catch (e) {
    result.gaps.push(
      safe(e, result.path ? 'Archived video could not be fully sampled.' : 'Archived video unavailable.'),
    );
  }
  return result;
}
