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
export type MediaTask = Target & { caseId: string; revision?: number; seconds: number; retry?: boolean; recoveryFor?: string };
export type Segment = { begin: number; end: number; motion: boolean; channel?: number };
export type MediaResult = {
  path: string | null;
  playbackPath?: string;
  playbackSha256?: string;
  playbackSeconds?: number;
  seconds: number;
  codec: string;
  sha256: string;
  // jpeg is transient, never serialize it to a job, log or client.
  frames: { at: number; offset: number; path: string; jpeg: string }[];
  // Boundaries in the saved file across which camera time was discontinuous.
  breaks?: number[];
  // A legacy export can count non-picture packets as video time. Keep the
  // original available but do not promise a real-time preview until verified.
  posterOnly?: boolean;
  canRecover?: boolean;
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
  const path = prefix + (prefix.endsWith('/') ? '' : '-') + sha256 + (blob.type === 'video/mp4' ? '.mp4' : '.jpg');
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

// For the single video track written by toMp4, use the actual media and sample
// clocks. A tenth-of-a-second approximation can incorrectly turn 4.96 s into 5.
// Read only the MP4 headers and index, never another copy of the video payload.
export async function muxTiming(file: Blob, count: number) {
  const invalid = () => new Gap('Could not verify MP4 sample times.');
  const name = (v: DataView, p: number) =>
    String.fromCharCode(v.getUint8(p + 4), v.getUint8(p + 5), v.getUint8(p + 6), v.getUint8(p + 7));
  if (!Number.isSafeInteger(count) || count < 1 || count > 10000) throw invalid();
  let movie: DataView | undefined;
  for (let p = 0, n = 0; p + 8 <= file.size && n < 16; n++) {
    const h = new DataView(await file.slice(p, p + 8).arrayBuffer());
    const size = h.getUint32(0);
    if (size < 8 || p + size > file.size) throw invalid();
    if (name(h, 0) === 'moov') {
      if (size > 2_000_000) throw invalid();
      movie = new DataView(await file.slice(p + 8, p + size).arrayBuffer());
      break;
    }
    p += size;
  }
  if (!movie) throw invalid();
  const box = (parent: DataView, type: string) => {
    for (let p = 0; p + 8 <= parent.byteLength;) {
      const size = parent.getUint32(p);
      if (size < 8 || p + size > parent.byteLength) throw invalid();
      if (name(parent, p) === type) return new DataView(parent.buffer, parent.byteOffset + p + 8, size - 8);
      p += size;
    }
    throw invalid();
  };
  const media = box(box(movie, 'trak'), 'mdia');
  const clock = box(media, 'mdhd');
  const stts = box(box(box(media, 'minf'), 'stbl'), 'stts');
  if (clock.byteLength < 20 || clock.getUint8(0) !== 0 || stts.byteLength < 16) throw invalid();
  const scale = clock.getUint32(12), duration = clock.getUint32(16);
  const rows = stts.getUint32(4);
  if (!scale || !duration || rows * 8 + 8 !== stts.byteLength) throw invalid();
  const times: number[] = [];
  let elapsed = 0;
  for (let i = 0; i < rows; i++) {
    const samples = stts.getUint32(8 + i * 8), delta = stts.getUint32(12 + i * 8);
    if (!samples || !delta || times.length + samples > count) throw invalid();
    for (let j = 0; j < samples; j++) {
      times.push(elapsed / scale);
      elapsed += delta;
    }
  }
  const seconds = Math.min(duration, elapsed) / scale;
  if (times.length !== count || times[count - 1] >= seconds) throw invalid();
  return { times, seconds };
}

// A narrow compatibility copy for the observed COS AVC cameras. Keep the full
// original private. These specific side-data units confuse browser decoders.
// Never drop extensions by type, change picture bytes, infer FPS or retime video.
const sideData = new Map<number, string>([
  [21, '060511200000'], [67, '06053f200000'], [163, '06059f210000'], [319, '0605ff3b1032'], [320, '0605ff3c1032'],
  [365, '0605ff691000'], [5, '0621013380'], [15, '10000c000000'], [123, '110078000000'],
]);

// Accept only the single-track, single-slice, length-prefixed layout produced
// by our muxer. Preserve SPS, PPS, sync index and every picture's integer ticks.
// Compact a private byte copy, then rebuild the chunk tables for one chunk.
export async function compatibleMp4(source: Blob): Promise<{ file: Blob; seconds: number } | null> {
  if (!source.size || source.size > 32 * 1024 * 1024) return null;
  const bytes = new Uint8Array(await source.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const get = (at: number) => view.getUint32(at);
  const set = (at: number, n: number) => view.setUint32(at, n);
  const check = (ok: unknown) => { if (!ok) throw new Gap('Unrecognized camera recording.'); };
  const tag = (p: number) => String.fromCharCode(...bytes.subarray(p + 4, p + 8));
  function boxes(start: number, end: number, names: string[]) {
    let p = start;
    const positions = names.map((name) => {
      const here = p;
      check(p + 8 <= end && tag(p) === name && get(p) >= 8 && p + get(p) <= end);
      p += get(p);
      return here;
    });
    check(p === end);
    return positions;
  }
  const children = (p: number, ...names: string[]) => boxes(p + 8, p + get(p), names);
  try {
    const [, data, movie] = boxes(0, bytes.length, ['ftyp', 'mdat', 'moov']);
    const [mvhd, track] = children(movie, 'mvhd', 'trak');
    const [tkhd, media] = children(track, 'tkhd', 'mdia');
    const [mdhd, , minf] = children(media, 'mdhd', 'hdlr', 'minf');
    const [, , table] = children(minf, 'vmhd', 'dinf', 'stbl');
    const [desc, clock, sync, groups, sizes, chunks] = children(table, 'stsd', 'stts', 'stss', 'stsc', 'stsz', 'stco');
    const [entry] = boxes(desc + 16, desc + get(desc), ['avc1']);
    const [config] = boxes(entry + 86, entry + get(entry), ['avcC']);
    const width = view.getUint16(entry + 32), height = view.getUint16(entry + 34);
    check((width === 1920 && height === 1080) || (width === 2688 && height === 1520));
    check(get(desc + 12) === 1 && bytes[config + 8] === 1 && bytes[config + 9] === 100 &&
      bytes[config + 12] === 255 && get(sizes + 12) === 0 && bytes[mdhd + 8] === 0 &&
      bytes[tkhd + 8] === 0 && bytes[mvhd + 8] === 0 && get(mvhd + 20) === 1000 && get(mdhd + 20) === 57600);
    const count = get(sizes + 16), parts = get(chunks + 12), rows = get(groups + 12);
    const ticks = get(clock + 12), keys = get(sync + 12);
    check(count > 1 && count <= 10000 && get(sizes) === 20 + 4 * count && parts > 0 &&
      get(chunks) === 16 + 4 * parts && rows > 0 && get(groups) === 16 + 12 * rows &&
      ticks > 0 && get(clock) === 16 + 8 * ticks && keys > 0 && get(sync) === 16 + 4 * keys);
    const before = await muxTiming(source, count);
    let read = data + 16, write = read, group = 0, sample = 0, key = 0, omitted = 0, tail = false;
    check(get(groups + 16) === 1 && get(sync + 16) === 1);
    for (let part = 1; part <= parts; part++) {
      if (group + 1 < rows && get(groups + 28 + group * 12) === part) group++;
      const groupPos = groups + 16 + group * 12;
      const length = get(groupPos + 4);
      check(length && get(groupPos + 8) === 1 && get(chunks + 12 + part * 4) === read && sample + length <= count);
      for (let j = 0; j < length; j++, sample++) {
        const size = sizes + 20 + sample * 4, end = read + get(size);
        check(read < end && end <= movie);
        let picture = 0;
        while (read < end) {
          const n = get(read), unit = read + 4;
          check(n > 0 && unit + n <= end);
          const header = bytes[unit];
          if (header === 0x61 || header === 0x65) {
            const intra = key < keys && get(sync + 16 + key * 4) === sample + 1;
            check(!picture && (header === 0x65) === intra);
            if (intra) key++;
            picture = n + 4;
            bytes.copyWithin(write, read, unit + n);
            write += picture;
          } else {
            const prefix = sideData.get(n);
            const signature = Array.from(bytes.subarray(unit, unit + Math.min(6, n)),
              (v) => v.toString(16).padStart(2, '0')).join('');
            check(signature === prefix || (n === 5 && signature === '0621013080'));
            omitted++;
          }
          read = unit + n;
        }
        if (!picture) {
          check(sample === count - 1);
          tail = true;
        }
        set(size, picture);
      }
    }
    check(omitted && read === movie && group === rows - 1 && sample === count && key === keys);
    const pictures = count - Number(tail);
    let total = 0, duration = 0;
    const steps = new Set<number>();
    for (let i = 0; i < ticks; i++) {
      const p = clock + 16 + i * 8;
      const n = get(p), step = get(p + 4);
      check(n > 0 && step > 0);
      steps.add(step);
      total += n;
      duration += n * step;
    }
    // With a cadence change, our muxer's mdhd uses the usual final duration
    // while stts can repeat the prior frame's duration. Keep both tables as
    // written for real pictures. Allow a discrepancy only within the final
    // sample, at an observed cadence (or one clock tick of rounding), capped
    // at 10 ms and 25% of the sample. Never lengthen a playable recording.
    const diff = get(mdhd + 24) - duration;
    const lastStep = get(clock + 12 + ticks * 8);
    check(total === count && (diff === 0 ||
      ((diff < 0 || tail) && Math.abs(diff) <= Math.min(576, lastStep / 4) &&
        (Math.abs(diff) <= 1 || steps.has(lastStep + diff)))));
    if (tail) {
      const last = clock + 8 + ticks * 8;
      duration -= get(last + 4);
      set(last, get(last) - 1);
      if (!get(last)) {
        set(clock + 12, ticks - 1);
        set(clock, get(clock) - 8);
      }
      set(mdhd + 24, duration);
      set(mvhd + 24, Math.round(duration * 1000 / 57600));
      set(tkhd + 28, Math.round(duration * 1000 / 57600));
    }
    set(groups, 28);
    set(groups + 12, 1);
    set(groups + 20, pictures);
    set(sizes, 20 + 4 * pictures);
    set(sizes + 16, pictures);
    set(chunks, 20);
    set(chunks + 12, 1);
    set(data, write - data);
    const saved = bytes.length - movie - (clock - movie + get(clock) + get(sync) + 28 + get(sizes) + 20);
    for (const p of [movie, track, media, minf, table]) set(p, get(p) - saved);
    const file = new Blob([
      bytes.subarray(0, write), bytes.subarray(movie, clock + get(clock)),
      bytes.subarray(sync, groups + 28), bytes.subarray(sizes, sizes + get(sizes)), bytes.subarray(chunks, chunks + 20),
    ], { type: 'video/mp4' });
    const after = await muxTiming(file, pictures);
    check(after.seconds === (tail ? before.times[pictures] : before.seconds) &&
      after.times.every((t, i) => t === before.times[i]));
    return { file, seconds: after.seconds };
  } catch {
    return null;
  }
}

export async function ensurePlayback(db: any, caseId: string, path: string, sha256: string, revision: number, source?: Blob) {
  if (!Number.isSafeInteger(revision) || revision < 1 ||
    !/^[a-zA-Z0-9_-]{1,80}$/.test(caseId) || !/^[0-9a-f]{64}$/.test(sha256) ||
    !path.startsWith(caseId + '/') || !/^(?:archive\/)?[0-9-]+[0-9a-f]{64}\.mp4$/.test(path.slice(caseId.length + 1)) ||
    !path.endsWith('-' + sha256 + '.mp4')) return null;
  if (!source) {
    const { data: bucket } = await db.storage.getBucket(BUCKET);
    if (bucket?.public !== false) return null;
    const { data } = await db.storage.from(BUCKET).download(path);
    if (!data || data.size > 32 * 1024 * 1024 || await hash(data) !== sha256) return null;
    source = data;
  }
  const copy = await compatibleMp4(source!);
  if (!copy) return null;
  const saved = await preserve(db, caseId + '/vision/' + revision + '/', copy.file);
  return { playbackPath: saved.path, playbackSha256: saved.sha256, playbackSeconds: copy.seconds };
}

// RTP uses 90,000 ticks/second. The muxer repairs jumps over two seconds,
// but a smaller camera stall remains visible in the file. Exclude both ends
// of a retained stall so no five-second window can include its frozen tail.
export function cameraCuts(timestamps: number[]): number[] {
  const intervals = timestamps.slice(1).map((t, i) => t - timestamps[i]);
  const forward = intervals.filter((d) => d > 0 && d <= 180000).sort((a, b) => a - b);
  const regularVideo = forward.length && forward[(forward.length - 1) >> 1] <= 45000;
  const cuts = new Set<number>();
  for (const [i, delta] of intervals.entries()) {
    if (delta <= 0 || delta > 180000) cuts.add(i + 1);
    else if ((regularVideo && delta > 45000) || delta >= 135000) {
      if (i > 0) cuts.add(i);
      cuts.add(i + 1);
    }
  }
  return [...cuts];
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
    // Never perform a second cellular replay inside the same lease. A short
    // transfer gets one separately scheduled, paced request with extra context.
    const r = await pull(!(t.recoveryFor || t.retry));
    const { aus, sps, pps, hevc, vps } = r;
    const replayAllowed = !t.recoveryFor && !/401|403|auth|refused/i.test(r.stopReason);
    result.canRecover = replayAllowed;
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
    const cuts = cameraCuts(aus.map((a) => a.ts));
    const mp4 = toMp4(aus, sps, pps, size[0], size[1], hevc ? vps : null, r.avcExtensions);
    result.canRecover = false;
    const { data: bucket } = await db.storage.getBucket(BUCKET);
    if (bucket?.public !== false) throw new Gap('A private evidence bucket could not be verified.');
    if (mp4.size > 32 * 1024 * 1024) result.gaps.push('Clip exceeded the private evidence transfer limit.');
    else {try {
        Object.assign(result, await preserve(db, prefix, mp4));
        result.canRecover = replayAllowed;
      } catch (e) {
        result.gaps.push(safe(e, 'Private video storage unavailable.'));
      }}
    const timing = await muxTiming(mp4, aus.length);
    result.seconds = timing.seconds;
    if (!hevc && result.path && t.revision) {
      try {
        const playback = await ensurePlayback(db, t.caseId, result.path, result.sha256, t.revision, mp4);
        if (playback) Object.assign(result, playback);
      } catch {
        result.gaps.push('Playback copy unavailable. The private original was retained.');
      }
    }
    if (cuts.length) {
      result.breaks = cuts.map((i) => timing.times[i]);
      result.gaps.push('The camera clock jumped. Do not use a preview spanning a clock break.');
    }
    if (result.seconds < t.seconds - 0.5) result.gaps.push('Only part of the requested clip was recovered.');
    if (result.seconds > t.seconds + 2) {
      result.gaps.push('Playback exceeded the requested interval. Verify time against the camera overlay.');
    }
    for (const { i, nals } of samples) {
      try {
        const offset = timing.times[i];
        const at = t.begin + offset;
        const image = await decode(annexB([...(hevc && vps ? [vps] : []), sps, pps, ...nals]), hevc);
        const { path } = await preserve(db, prefix + '-f' + i, new Blob([image], { type: 'image/jpeg' }));
        result.frames.push({ at, offset, path, jpeg: base64(image) });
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
        result.seconds = s.duration;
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
            // Older COS files muxed this exact standalone 407-byte NAL as a
            // picture. Its clock can drift in either direction. Never infer a
            // corrected frame rate or rewrite the source file from its PTS.
            if (!hevc && !result.posterOnly && p.data.length === 411 &&
              new DataView(p.data.buffer, p.data.byteOffset, 4).getUint32(0) === 407 &&
              p.data[4] === 0x15 && p.data[5] === 1 && p.data[6] === 0x94 && p.data[7] === 0) {
              result.posterOnly = true;
              result.gaps.push('This legacy recording counts metadata as pictures. Verify the camera clock before using it in a preview.');
            }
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
            result.frames.push({ at: t.begin + seconds, offset: seconds, path, jpeg: base64(image) });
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
