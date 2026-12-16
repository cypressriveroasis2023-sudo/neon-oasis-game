// node --test tech-checks/supabase/functions/cos-camera-wall/live_test.mjs (Node 24)
// By default the Deno imports and socket are stubbed. No network or credentials.
// Optional real media tests require ffmpeg with libx264/libx265, ffprobe and
// mp4-muxer 5.2.2. In a temporary directory install the package with
// npm install --prefix "$tmp" --no-save mp4-muxer@5.2.2
// Then from here run COS_MP4_MUXER="$tmp/node_modules/mp4-muxer/build/mp4-muxer.mjs" node --test live_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const realMuxer = process.env.COS_MP4_MUXER;
const muxerURL = realMuxer ? pathToFileURL(realMuxer).href : 'data:text/javascript,export class Muxer {} export class ArrayBufferTarget {}';
const shim = registerHooks({
  resolve(id, context, next) {
    if (id === 'jsr:@std/crypto@1') return { shortCircuit: true, url: 'data:text/javascript,export const crypto=globalThis.crypto' };
    if (id === 'npm:mp4-muxer@5') return { shortCircuit: true, url: muxerURL };
    return next(id, context);
  },
});
const { pullClip, toMp4 } = await import('./live.ts');
shim.deregister();

const t = Date.parse('2026-12-15T23:59:58Z') / 1000;
const clock = 'Range: clock=20261215T235958Z-20261216T000000Z';
const idr = [0x65, 0x88, 0x84], delta = [0x41, 0x9a, 0x3b];
const h264 = 'a=rtpmap:96 H264/90000\r\na=fmtp:96 sprop-parameter-sets=Z2QACqyyCPYCIAAAAwAgAAADAQHiRMk=,aOvDyyLA';
const h265 = 'a=rtpmap:96 H265/90000\r\na=fmtp:96 sprop-vps=QAEMAf//AWAAAAMAkAAAAwAAAwAekoCQ;sprop-sps=QgEBAWAAAAMAkAAAAwAAAwAeoCCDFlkq5MrwFoCAAAADAIAAAAMCBA==; sprop-pps=RAHBc9CJ';

function packet(seq, ts, nal, { mark = true, utc, flags = 0 } = {}) {
  const p = Buffer.alloc(16 + (utc ? 16 : 0) + nal.length);
  p[0] = 0x24; p.writeUInt16BE(p.length - 4, 2);
  p[4] = utc ? 0x90 : 0x80;
  p[5] = (mark ? 128 : 0) | 96;
  p.writeUInt16BE(seq & 65535, 6);
  p.writeUInt32BE(ts >>> 0, 8);
  if (utc) {
    p.writeUInt32BE(0xabac0003, 16);
    p.writeUInt32BE(Math.floor(utc) + 2208988800, 20);
    p.writeUInt32BE(Math.floor((utc % 1) * 2 ** 32), 24);
    p[28] = flags;
  }
  p.set(nal, p.length - nal.length);
  return p;
}
const video = [packet(1, 0, idr), packet(2, 90000, delta), packet(3, 180000, delta)];
function session({ range = clock, codec = h264, frames = video, control = 'trackID=1', base = '' } = {}) {
  const sdp = 'm=video 0 RTP/AVP 96\r\n' + codec + '\r\na=control:' + control + '\r\n';
  const response = (seq, headers, body = '') => Buffer.from('RTSP/1.0 200 OK\r\nCSeq: ' + seq + '\r\n' + headers + '\r\n\r\n' + body);
  return Buffer.concat([
    response(1, base + 'Content-Length: ' + sdp.length, sdp),
    response(2, 'Session: 42'),
    response(3, range),
    ...frames,
  ]);
}
function socket(data, chunk = 4096) {
  let at = 0;
  return {
    writes: [], closed: 0,
    close() { this.closed++; },
    async write(bytes) { this.writes.push(Buffer.from(bytes).toString()); return bytes.length; },
    async read(bytes) {
      if (at >= data.length) return null;
      const size = Math.min(bytes.length, chunk, data.length - at);
      bytes.set(data.subarray(at, at + size)); at += size;
      return size;
    },
  };
}
async function run({ input, chunk, opts = {}, path = '/media/record1', still = false, ...params } = {}) {
  const conn = socket(input ?? session(params), chunk);
  globalThis.Deno = { connect: async () => conn };
  const result = await pullClip('192.0.2.1', 554, path, still ? 0 : t, still ? 0 : 2, '', '', false, 5000, opts);
  assert.equal(conn.closed, 1);
  return { ...result, requests: conn.writes.join('') };
}
async function rejected(params, reason) {
  const r = await run(params);
  assert.deepEqual(r.aus, []); assert.equal(r.rangeStart, null); assert.equal(r.durationSeconds, 0);
  if (reason) assert.match(r.stopReason, reason);
}

test('clock range across midnight, partial socket reads, exclusive end and teardown', async () => {
  const r = await run({ chunk: 7 });
  assert.equal(r.rangeStart, t);
  assert.equal(r.stopReason, 'duration reached');
  assert.equal(r.durationSeconds, 2);
  assert.deepEqual(r.aus.map(f => f.ts), [0, 90000]);
  assert.deepEqual([...r.aus[0].nals[0]], idr);
  assert.ok(r.requests.includes(clock));
  assert.match(r.requests, /TEARDOWN/);
});
test('Wall still remains a single key frame, never accepted as a clip', async () => {
  const frames = [packet(1, 0, idr)];
  const r = await run({ frames, still: true, range: 'Range: npt=0-' });
  assert.equal(r.aus.length, 1);
  assert.equal(r.rangeStart, null);
  assert.match(r.requests, /Range: npt=0\.000-/);
  await rejected({ frames });
  await rejected({ frames: [frames[0], packet(2, 90000, [6, 1, 2])] }); // metadata only
  await rejected({ frames: [packet(1, 0, delta), packet(2, 90000, delta)] }); // no IDR
});
test('RTCP end must match the video source and a complete frame', async () => {
  const bye = Buffer.from([36, 1, 0, 8, 0x81, 203, 0, 1, 0, 0, 0, 0]);
  const frames = [...video.slice(0, 2), bye, packet(3, 1000, delta)];
  assert.equal((await run({ frames })).stopReason, 'recording ended');
  bye[11] = 1;
  await rejected({ frames }, /recording gap/);
  const other = Buffer.from(video[1]);
  other[5] = 128 | 97;
  await rejected({ frames: [video[0], other] }, /unexpected video format/);
  await rejected({ codec: h264.replace(/sprop-.*/, 'sprop-parameter-sets=Zw==,aA==') }, /incomplete recording/);
});
test('a live, absent, invalid or wrong UTC range cannot masquerade as historical playback', async () => {
  for (const range of ['Range: npt=now-', 'Range: npt=0-', 'Date: today',
    'Range: clock=20261216T000000Z-', 'Range: clock=20260231T235958Z-', clock + '\r\n' + clock]) {
    await rejected({ range }, /unverified replay time/);
  }
});
test('real initial key frame time follows a late start, timestamp and sequence wrap are valid', async () => {
  const r = await run({ range: 'Range: clock=20261215T235958.125Z-', frames: [
    packet(65534, 0xffff0000, delta), packet(65535, 0xffff0000 + 45000, idr), packet(0, 0xffff0000 + 90000, delta),
  ] });
  assert.equal(r.rangeStart, t + 0.625);
  assert.equal(r.stopReason, 'recording ended');
  assert.deepEqual(r.aus.map(f => f.ts), [45000, 90000]);
});
test('last sample duration is included and never extends past the requested end', async () => {
  const r = await run({ range: 'Range: clock=20261215T235958.250Z-', frames: [
    packet(1, 0, idr), packet(2, 45000, delta), packet(3, 90000, delta), packet(4, 135000, delta),
  ] });
  assert.equal(r.aus.length, 3);
  assert.equal(r.durationSeconds, 1.5);
  assert.ok(r.rangeStart + r.durationSeconds <= t + 2);
});
test('ONVIF replay uses ordinary speed and original frame UTC, stops at end flag', async () => {
  const r = await run({ opts: { onvif: true }, path: '/replay/123', range: 'Session: 42', frames: [
    packet(1, 0, idr, { utc: t, flags: 128 }), packet(2, 45000, delta, { utc: t + 0.5, flags: 64 }),
    packet(3, 90000, delta, { utc: t + 20 }),
  ] });
  assert.equal(r.aus.length, 2); assert.equal(r.rangeStart, t);
  assert.equal(r.stopReason, 'recording ended');
  assert.match(r.requests, /Require: onvif-replay/);
  assert.doesNotMatch(r.requests, /Rate-Control/);
  await rejected({ frames: [packet(1, 0, idr, { utc: t + 7200 })] }, /unverified replay time/);
});
test('recorder accepts NPT only on a channel-specific exact bounded playback URI', async () => {
  const opts = { recorder: true };
  const path = '/c3/b' + t + '/e' + (t + 2) + '/replay/';
  const r = await run({ opts, path, range: 'Range: npt=0.000-2.000' });
  assert.equal(r.rangeStart, t);
  assert.ok(r.requests.includes('PLAY rtsp://192.0.2.1:554' + path));
  assert.match(r.requests, /Range: npt=0\.000-/);
  await assert.rejects(run({ opts, path: path.replace(String(t), String(t - 1)) }), /invalid recorder range/);
});
test('SDP redirect and alternate live track are rejected before SETUP', async () => {
  for (const params of [{ base: 'Content-Base: rtsp://other.invalid:554/media/record1/\r\n' }, { control: '../video1' }]) {
    const r = await run({ opts: { onvif: true }, ...params });
    assert.equal(r.stopReason, 'unexpected replay target');
    assert.doesNotMatch(r.requests, /SETUP|other.invalid|video1/);
  }
});
test('a recording with competing video tracks or controls has no single verified channel', async () => {
  await rejected({ codec: h264 + '\r\nm=video 0 RTP/AVP 97\r\n' + h265 }, /ambiguous video track/);
  await rejected({ control: 'trackID=1\r\na=control:trackID=2' }, /ambiguous video track/);
});
test('fragmented H.265 PTZ frames are assembled across socket reads', async () => {
  const r = await run({ codec: h265, chunk: 11, frames: [
    packet(1, 0, [98, 1, 128 | 20, 0xaf], { mark: false }),
    packet(2, 0, [98, 1, 64 | 20, 0x58]),
    packet(3, 90000, [2, 1, 0xd0]),
  ] });
  assert.equal(r.hevc, true);
  assert.deepEqual([...r.aus[0].nals[0]], [40, 1, 0xaf, 0x58]);
  assert.equal(r.aus.length, 2);
});
test('reject missing packets, broken fragments and partial frames even after good frames', async () => {
  for (const bad of [packet(4, 135000, delta), packet(3, 135000, [0x7c, 0x45, 0x88]),
    packet(3, 135000, [0x7c, 0x85, 0x88], { mark: false }), packet(3, 135000, [24, 0, 40, 1]),
    packet(3, 135000, delta).subarray(0, 12), packet(3, 135000, delta, { mark: false })]) {
    await rejected({ frames: [...video.slice(0, 2), bad] });
  }
});
test('do not fabricate a continuous clip across a recording gap or reverse clock', async () => {
  for (const bad of [packet(3, 400000, delta), packet(3, 2000, delta), packet(3, 135000, delta, { utc: t + 1.5, flags: 32 })]) {
    await rejected({ frames: [...video.slice(0, 2), bad] }, /recording gap/);
  }
});
test('payload and unfinished fragment budgets stop playback with no usable partial clip', async () => {
  await rejected({ opts: { maxBytes: 7 } }, /memory limit/);
  const frames = Array.from({ length: 8193 }, (_, i) => packet(i, 0, [0x7c, i === 0 ? 0x85 : 5, 0x88], { mark: false }));
  await rejected({ frames }, /memory limit/);
});
test('header, wire, frame-count and pre-mux memory budgets are hard limits', async () => {
  for (const input of [Buffer.from('x'.repeat(9000)), Buffer.from('RTSP/1.0 200 OK\r\nContent-Length: 900000000\r\n\r\n')]) {
    await rejected({ input }, /memory limit/);
  }
  const frames = Array.from({ length: 2049 }, (_, i) => packet(i, i * 20, i ? delta : idr));
  await rejected({ frames }, /memory limit/);
  const large = Buffer.alloc(60000, 1);
  await rejected({ frames: Array.from({ length: 150 }, (_, i) => packet(i, i, large)), opts: { maxBytes: Infinity } }, /memory limit/);
  const nal = new Uint8Array(1024 * 1024);
  assert.throws(() => toMp4([{ ts: 0, key: true, nals: Array(9).fill(nal) }], Uint8Array.of(1), Uint8Array.of(2), 64, 48), /memory limit/);
});
test('stalled socket, tunnel failure and late connect close every opened connection', async () => {
  const call = () => pullClip('192.0.2.1', 554, '/media/record1', t, 2, '', '', false, 1000, { tunnel: true, waitMs: 10 });
  const read = socket(Buffer.from('HTTP/1.0 200 OK\r\nContent-Type: application/x-rtsp-tunnelled\r\n\r\n'));
  const post = socket(Buffer.alloc(0));
  const queue = [read, post];
  globalThis.Deno = { connect: async () => queue.shift() };
  post.write = () => new Promise(() => {});
  assert.equal((await call()).stopReason, 'camera write timed out');
  assert.equal(read.closed, 1); assert.equal(post.closed, 1);
  const stalled = socket(Buffer.alloc(0));
  stalled.read = () => new Promise(() => {});
  globalThis.Deno = { connect: async () => stalled };
  assert.equal((await call()).stopReason, 'camera stopped sending');
  assert.equal(stalled.closed, 1);
  const late = socket(Buffer.alloc(0));
  let finish;
  globalThis.Deno = { connect: () => new Promise(resolve => { finish = resolve; }) };
  await assert.rejects(call(), /connect timed out/);
  finish(late);
  await Promise.resolve();
  assert.equal(late.closed, 1);
});

if (realMuxer) for (const hevc of [false, true]) {
  const format = hevc ? 'hevc' : 'h264';
  test('real ' + format + ' samples decode identically before and after replay and mux', async () => {
    const binary = execFileSync('ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=64x48:rate=4:duration=2',
      '-pix_fmt', 'yuv420p', '-c:v', hevc ? 'libx265' : 'libx264',
      ...(hevc ? ['-x265-params', 'bframes=0:keyint=8:log-level=error:pools=none'] : ['-x264-params', 'bframes=0:keyint=8']),
      '-f', format, 'pipe:1',
    ]);
    const units = binary.toString('latin1').split(/\x00\x00\x00?\x01/g).slice(1).map(n => Buffer.from(n, 'latin1'));
    const kind = n => hevc ? (n[0] >> 1) & 63 : n[0] & 31;
    const header = id => units.find(n => kind(n) === id).toString('base64');
    const codec = hevc
      ? 'a=rtpmap:96 H265/90000\r\na=fmtp:96 sprop-vps=' + header(32) + ';sprop-sps=' + header(33) + ';sprop-pps=' + header(34)
      : 'a=rtpmap:96 H264/90000\r\na=fmtp:96 sprop-parameter-sets=' + header(7) + ',' + header(8);
    const frames = units.filter(n => hevc ? kind(n) < 32 : [1, 5].includes(kind(n))).map((n, i) => packet(i, i * 22500, n));
    const r = await run({ codec, frames, chunk: 128 });
    assert.equal(r.aus.length, 8);
    assert.equal(r.durationSeconds, 2);
    const mp4 = toMp4(r.aus, r.sps, r.pps, 64, 48, r.vps);
    const { streams } = JSON.parse(execFileSync('ffprobe', [
      '-v', 'error', '-count_frames', '-show_entries', 'stream=codec_name,nb_read_frames,duration', '-of', 'json', 'pipe:0',
    ], { input: mp4 }));
    assert.equal(streams[0].codec_name, format);
    assert.equal(Number(streams[0].duration), r.durationSeconds);
    assert.equal(Number(streams[0].nb_read_frames), 8);
    const decode = input => execFileSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-f', 'rawvideo', 'pipe:1'], { input });
    assert.deepEqual(decode(mp4), decode(binary));
  });
}
