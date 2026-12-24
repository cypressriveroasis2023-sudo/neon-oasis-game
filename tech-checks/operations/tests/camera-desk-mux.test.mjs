import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import ts from 'typescript';
import {avcExtensionSignal, omitAvcReplayMetadata} from '../../supabase/functions/cos-camera-desk/replayAccessUnits.ts';
import {joinHevcMetadata, hevcReorderedTiming, markSignedCtts} from '../../supabase/functions/cos-camera-desk/hevcTiming.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/main-replay-pictures.json', import.meta.url), 'utf8'));
const highFixture = JSON.parse(readFileSync(new URL('./fixtures/high-replay-pictures.json', import.meta.url), 'utf8'));
const decode = s => Uint8Array.from(Buffer.from(s, 'base64'));
const sps = decode(fixture.sps), pps = decode(fixture.pps), pictures = fixture.pictures.map(decode);
const metadata = () => { const n = new Uint8Array(407); n.set([0x15, 0x01, 0x94, 0x00]); return n; };
const au = (...nals) => ({ts: 0, nals, key: false});

// Run the actual RTSP parser and mux timing in Node. Only Deno networking and the
// two remote runtime dependencies are replaced. The capturing Muxer checks every
// submitted sample byte, timestamp and duration; it does not certify decoding.
const clipSource = readFileSync(new URL('../../supabase/functions/cos-camera-desk/clip.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(clipSource.replace(/^import [^\n]+;\r?\n/gm, ''), {
  compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS},
}).outputText;

function harness(prefix = [], fixture_ = fixture) {
  const sps = decode(fixture_.sps), pps = decode(fixture_.pps), pictures = fixture_.pictures.map(decode);
  const packets = [], queue = [], chunks = [];
  let sequence = 0;
  function rtp(nal, timestamp) {
    const packet = new Uint8Array(16 + nal.length), view = new DataView(packet.buffer);
    packet[0] = 36; packet[1] = 0; view.setUint16(2, 12 + nal.length);
    packet[4] = 0x80; packet[5] = 96; view.setUint16(6, sequence++); view.setUint32(8, timestamp);
    packet.set(nal, 16); return packet;
  }
  for (const n of prefix) packets.push(rtp(n, 8_996_400));
  // Parameter sets/AUD remain parameters, not timed pictures. They also arrive
  // in-band so the parser's ordinary parameter handling is exercised.
  for (const n of [sps, pps, new Uint8Array([9, 0xf0])]) packets.push(rtp(n, 9_000_000));
  for (let i = 0; i < pictures.length; i++) {
    packets.push(rtp(pictures[i], 9_000_000 + i * 3600));
    if (i % 5 === 4) packets.push(rtp(metadata(), 0));
  }
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  const sdp = 'v=0\r\nm=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\n' +
    'a=fmtp:96 packetization-mode=1;sprop-parameter-sets=' + fixture_.sps + ',' + fixture_.pps + '\r\na=control:trackID=1\r\n';
  const connection = {
    async write(data) {
      const method = decoder.decode(data).split(' ')[0];
      if (method === 'DESCRIBE') queue.push(encoder.encode('RTSP/1.0 200 OK\r\nContent-Base: rtsp://127.0.0.1:554/replay/\r\nContent-Length: ' + encoder.encode(sdp).length + '\r\n\r\n' + sdp));
      else if (method === 'SETUP') queue.push(encoder.encode('RTSP/1.0 200 OK\r\nSession: synthetic\r\n\r\n'));
      else if (method === 'PLAY') queue.push(encoder.encode('RTSP/1.0 200 OK\r\n\r\n'), ...packets);
      return data.length;
    },
    async read(target) { const next = queue.shift(); if (!next) return null; target.set(next); return next.length; },
    close() {},
  };
  class Muxer {
    addVideoChunkRaw(data, key, timestamp, duration, meta) { chunks.push({data, key, timestamp, duration, meta}); }
    finalize() {}
  }
  class StreamTarget {}
  const scope = {exports: {}, Deno: {connect: async () => connection}, crypto: webcrypto,
    Muxer, StreamTarget, avcExtensionSignal, omitAvcReplayMetadata, joinHevcMetadata, hevcReorderedTiming, markSignedCtts,
    Uint8Array, TextEncoder, TextDecoder, Date, Blob, atob, setTimeout, clearTimeout};
  runInNewContext(compiled, scope, {filename: 'clip.ts'});
  return {chunks, ...scope.exports};
}

for (const [name, data] of [['Main', fixture], ['High', highFixture]]) test(name + ' recorder metadata never becomes a picture or inflates the returned clip timeline', async () => {
  const sps = decode(data.sps), pps = decode(data.pps), pictures = data.pictures.map(decode);
  assert.equal(sps[1], name === 'Main' ? 77 : 100);
  const h = harness([], data);
  const r = await h.pullClip('127.0.0.1', 554, '/replay/', 1_797_200_000, 3, 'synthetic', 'synthetic', true, 10_000, true);
  assert.equal(r.aus.length, 30);
  assert.equal(r.avcExtensions, false);
  assert.deepEqual(r.sps, sps); assert.deepEqual(r.pps, pps);
  const originalArray = r.aus;
  h.toMp4(r.aus, r.sps, r.pps, 64, 64, null, r.avcExtensions);
  assert.equal(r.aus, originalArray);
  assert.equal(r.aus.length, 25, 'caller duration must use the same compacted array');
  assert.equal(h.chunks.length, 25);
  assert.equal(h.chunks.at(-1).timestamp + h.chunks.at(-1).duration, 1_000_000);
  assert.equal(r.aus.at(-1).ts, 24 * 3600);
  for (let i = 0; i < pictures.length; i++) {
    const c = h.chunks[i];
    assert.deepEqual(c.data.subarray(4), pictures[i], 'every picture NAL byte is preserved');
    assert.equal(new DataView(c.data.buffer).getUint32(0), pictures[i].length);
    assert.equal(c.timestamp, i * 40_000); assert.equal(c.duration, 40_000);
    assert.equal(c.key, i === 0 ? 'key' : 'delta');
    assert.equal(r.aus[i].nals.length, 0, 'muxed NAL buffers are still released');
  }
});

test('extension signalling before the first IDR disables the narrow metadata repair', async () => {
  for (const data of [fixture, highFixture]) for (const type of [13, 14, 15, 16, 19, 20]) {
    const h = harness([new Uint8Array([type, 1, 0, 1])], data);
    const r = await h.pullClip('127.0.0.1', 554, '/replay/', 1_797_200_000, 3, 'synthetic', 'synthetic', true, 10_000, true);
    assert.equal(r.avcExtensions, true, 'pre-IDR extension type ' + type);
    h.toMp4(r.aus, r.sps, r.pps, 64, 64, null, r.avcExtensions);
    assert.equal(h.chunks.length, 30);
  }
});

test('picture-containing units, parameters, other profiles and unknown type-21 forms are preserved', () => {
  const validReserved = metadata(); validReserved[3] |= 1;
  const avc3d = metadata(); avc3d[1] |= 0x80;
  const anotherHeader = metadata(); anotherHeader[2]++;
  const anotherLength = metadata().subarray(0, 406);
  for (const nals of [[pictures[0], metadata()], [sps], [pps], [new Uint8Array([6, 1])], [],
    [validReserved], [avc3d], [anotherHeader], [anotherLength]]) {
    const a = au(...nals), list = [a];
    assert.equal(omitAvcReplayMetadata(list, sps), 0);
    assert.equal(omitAvcReplayMetadata(list, decode(highFixture.sps)), 0);
    assert.equal(list[0], a); assert.deepEqual(list[0].nals, nals);
  }
  for (const profile of [66, 88, 110, 118, 122, 128, 138, 139, 244]) {
    const otherSps = sps.slice(); otherSps[1] = profile;
    assert.equal(omitAvcReplayMetadata([au(metadata())], otherSps), 0);
  }
  assert.equal(omitAvcReplayMetadata([au(metadata())], new Uint8Array()), 0);
  assert.equal(omitAvcReplayMetadata([au(metadata())], sps, true), 0);
  assert.equal(omitAvcReplayMetadata([au(metadata())], decode(highFixture.sps), true), 0);
});

test('retained extension signalling prevents removal elsewhere in the same AVC stream', () => {
  const a = au(metadata()), list = [a, au(new Uint8Array([15, 1, 2]))];
  assert.equal(omitAvcReplayMetadata(list, sps), 0);
  assert.equal(omitAvcReplayMetadata(list, decode(highFixture.sps)), 0); assert.equal(list[0], a);
});

test('the HEVC mux path bypasses the AVC metadata repair', () => {
  const h = harness(), list = [au(metadata())]; list[0].key = true;
  h.toMp4(list, new Uint8Array([0x42, 77, ...new Array(20).fill(0)]), new Uint8Array([0x44, 1]), 64, 64, new Uint8Array([0x40, 1]));
  assert.equal(h.chunks.length, 1);
  assert.deepEqual(h.chunks[0].data.subarray(4), metadata());
  assert.match(h.chunks[0].meta.decoderConfig.codec, /^hvc1/);
});
