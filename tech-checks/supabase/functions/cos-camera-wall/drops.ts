// Only the authenticated cron branch can claim work. No camera ID, host,
// recording token, login, time range or Storage path comes from a request.
import type { alibiRecords } from './alibi-records.ts';
import type { avigilonReplay } from './avigilon-replay.ts';
import type { pullClip, toMp4 } from './live.ts';
import { avcSize, hevcSize } from './sps.ts';
import { directPublicHost } from '../_shared/scheduledDirectService.ts';

const BUCKET = 'incident-review';
const MAX_MEDIA = 9 * 1024 * 1024;
type Runtime = {
  alibiRecords: typeof alibiRecords; avigilonReplay: typeof avigilonReplay;
  pullClip: typeof pullClip; toMp4: typeof toMp4; env: (key: string) => string | undefined;
};
type Job = {
  id: number; lease: string; camera_device_id: number; dropped_at: string; source: 'alibi' | 'recorder' | 'avigilon';
  serial: string; channel: number; channel_serial: string | null; host: string; port: number;
  rtsp_port: number; recording_token: string; login_index: number; hint: number | null;
  attempts: number; previous: string | null;
};
type Answer = { state: 'failed'; code: string } | { state: 'no_video' } |
  { state: 'expanded'; channels: { channel: number; serial: string }[] } |
  { state: 'pulled'; path: string; seconds: number; beginUnix: number; bytes: number };
const failed = (code: string): Answer => ({ state: 'failed', code });
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;

function failure(error: unknown) {
  const msg = error instanceof Error ? error.message : String(error);
  if (['identity','unsupported','incomplete','auth','credentials','storage'].includes(msg)) return failed(msg);
  if (/-> (401|403)|auth failed/i.test(msg)) return failed('auth');
  if (msg === 'memory limit') return failed('memory');
  if (msg === 'unverified replay time' || msg === 'recording gap') return failed('timing');
  // Includes 4xx, 5xx, timeout, missing packets, and errors containing private data.
  return failed('transfer');
}

async function login(db: any, job: Job, io: Runtime) {
  if (job.source === 'avigilon') {
    if (![0,1].includes(job.login_index)) throw new Error('credentials');
    return { user: io.env('avigilon_username'), password: io.env(job.login_index ? 'avigilon_password_2' : 'avigilon_password') };
  }
  const { data, error } = await db.rpc('get_camera_playback_secrets');
  if (error) throw new Error('transfer');
  const c = Array.isArray(data) ? data[0] : data;
  // Use the proven recorder index without filtering or reordering the password list.
  const slots = [c?.password, ...(Array.isArray(c?.alt_passwords) ? c.alt_passwords : [])];
  return { user: c?.username, password: slots[job.hint ?? 0] };
}

async function retrieve(db: any, job: Job, io: Runtime): Promise<Answer> {
  const cutoff = Math.floor(Date.parse(job.dropped_at) / 1000);
  const av = job.source === 'avigilon', recorder = job.source === 'recorder';
  if (!positive(job.id) || !positive(job.camera_device_id) || !uuid.test(job.lease) ||
      !job.host || directPublicHost(job.host) !== job.host || !positive(cutoff) || cutoff > Date.now()/1000 ||
      !['alibi','recorder','avigilon'].includes(job.source) || (av && !positive(job.channel))) return failed('identity');
  const { user, password } = await login(db, job, io);
  if (!user || !password) return failed('credentials');

  let path: string, begin = cutoff - 30, end = cutoff;
  if (av) {
    path = await io.avigilonReplay(job, user, password);
  } else {
    const records = await io.alibiRecords({ ...job, source: job.source as 'recorder' | 'alibi' }, user, password, cutoff);
    if (recorder && !job.channel) {
      return records.channels?.length ? { state: 'expanded', channels: records.channels } : failed('incomplete');
    }
    if (records.window === null) return { state: 'no_video' };
    if (!records.window) return failed('incomplete');
    ({ begin, end } = records.window);
    path = '/media/record1';
  }
  if (!Number.isSafeInteger(begin) || !Number.isSafeInteger(end) || end > cutoff ||
      end <= begin || begin < cutoff - 1200 || end - begin > 30) return failed('timing');

  // Retry the most recent portion, never an unchecked stream or another channel.
  // A failed high-bitrate attempt does not keep its frames in the next invocation.
  if (job.previous === 'memory') {
    begin = Math.max(begin, end - (job.attempts === 2 ? 10 : job.attempts === 3 ? 5 : 2));
  }
  // Some recorders stop several seconds before detection. A rejected ONVIF
  // range is not an empty index. Check earlier non-overlapping windows on retry.
  if (av && job.previous === 'timing') {
    const offset = [0, 30, 60, 120, 300, 600, 900][job.attempts-1] ?? 0;
    begin -= offset; end -= offset;
  }
  if (recorder) path = '/c' + job.channel + '/b' + begin + '/e' + end + '/replay/';
  const rtsp = av ? job.rtsp_port : job.port < 1000 ? 554 : job.port + 54;
  const request = (port: number, tunnel: boolean) => io.pullClip(job.host, port, path, begin, end-begin,
    user, password, false, 42_000, { recorder, onvif: av, tunnel });
  let r;
  try { r = await request(rtsp, false); }
  catch (e) {
    if (av || recorder || !/connection refused|no route to host/i.test(String(e))) throw e;
    r = await request(job.port, true); // Same camera's verified web port, as on the Wall.
  }
  if (!['duration reached','recording ended'].includes(r.stopReason)) {
    if (av && /-> 457$/.test(r.stopReason)) return failed('timing');
    return failure(r.stopReason);
  }
  if (r.aus.length < 2 || !r.aus[0].key || !r.sps || !r.pps || (r.hevc && !r.vps)) return failed('transfer');
  const beginUnix = r.rangeStart, seconds = r.durationSeconds;
  if (beginUnix == null || !Number.isFinite(beginUnix) || !Number.isFinite(seconds) || seconds <= 0 ||
      beginUnix < begin || beginUnix + seconds > end || seconds > 30) return failed('timing');
  const size = r.hevc ? hevcSize(r.sps) : avcSize(r.sps);
  if (!size) return failed('transfer');
  const [w,h] = size;
  const mp4 = io.toMp4(r.aus, r.sps, r.pps, w, h, r.hevc ? r.vps : null);
  r.aus.length = 0;
  if (mp4.length > MAX_MEDIA) return failed('memory');
  if (mp4.length < 32 || new TextDecoder().decode(mp4.subarray(4,8)) !== 'ftyp') return failed('transfer');
  const key = 'drops/v2/' + job.camera_device_id + '/' + job.id + '/' + job.lease + '.mp4';
  try {
    const { data, error } = await db.storage.from(BUCKET).upload(key, mp4, { contentType: 'video/mp4', upsert: false });
    if (error || data?.path !== key) return failed('storage');
  } catch { return failed('storage'); }
  return { state: 'pulled', path: key, seconds, beginUnix, bytes: mp4.length };
}

export async function runDrop(db: any, io: Runtime) {
  try {
    const { data: job, error } = await db.rpc('cos_drop_clips_claim_v2');
    if (error) return { ok: false, error: 'claim_failed' };
    if (!job) return { ok: true, drops: [] };
    let result: Answer;
    try { result = await retrieve(db, job, io); } catch (e) { result = failure(e); }
    const save = await db.rpc('cos_drop_clip_save_v2', { p_row: { id: job.id, lease: job.lease, ...result } });
    // A lost acknowledgement might have committed. Never delete a possibly
    // referenced object. Existing drops/ retention reclaims orphaned uploads.
    if (save.error || save.data !== true) return { ok: false, error: 'save_unconfirmed' };
    return { ok: true, drops: [{ id: job.id, outcome: result.state }] };
  } catch { return { ok: false, error: 'queue_unavailable' }; }
}

export async function readDropHistory(db: any) {
  const { data, error } = await db.rpc('cos_drop_clips_read_v2');
  if (error || !Array.isArray(data)) throw new Error('history');
  const rows = data.map(r => r.cos_drop_clips_read_v2 ?? r);
  const keys = rows.flatMap(r => {
    if (r.state !== 'pulled' || !r.path || !(r.seconds > 0 && r.seconds <= 30)) return [];
    if ('source' in r) {
      const prefix = 'drops/v2/' + r.cameraId + '/' + r.id + '/';
      return r.verified === true && r.path.startsWith(prefix) && uuid.test(r.path.slice(prefix.length,-4))
        && r.path.endsWith('.mp4') ? [r.path] : [];
    }
    return /^drops\/(?!v2\/)(?!.*\.\.)[\w.-]+\/[\w.-]+\/before_\d+\.mp4$/.test(r.path) ? [r.path] : [];
  });
  const urls = new Map<string,string>();
  for (let i=0; i<keys.length; i+=100) {
    const part = keys.slice(i,i+100);
    const { data: signed, error } = await db.storage.from(BUCKET).createSignedUrls(part, 3600);
    if (!error) for (const item of signed ?? []) {
      if (!item.error && item.signedUrl && part.includes(item.path)) urls.set(item.path, item.signedUrl);
    }
  }
  return rows.map(r => ({
    id:r.id, cameraId:r.cameraId, unit:r.unit, camera:r.camera, droppedAt:r.droppedAt, backAt:r.backAt,
    state:r.state, error:r.error, seconds:r.seconds, url:r.state==='pulled' ? urls.get(r.path) ?? null : null,
    ...('source' in r ? { source:r.source, productId:r.productId, verified:r.verified, partial:r.partial,
      detectedAt:r.detectedAt, beginUnix:r.beginUnix } : {}),
  }));
}
