// Offline only. No camera, service keys or provider accounts.
import { pullClip, toMp4 } from '../cos-camera-desk/clip.ts';
import { acquireArchive, acquireMedia, cameraCuts, compatibleMp4, ensurePlayback, muxTiming } from './media.ts';
import { type Capture, type Jobs, plan, step, type Task, type Work } from './process.ts';

function check(v: unknown, reason: string): asserts v {
  if (!v) throw new Error(reason);
}

const begin = 1730000000;
const camera = { id: 18, unit: 'Example unit', camera: 'Gate', source: 'example' };
const request = { cameraId: camera.id, unit: camera.unit, begin: begin + 20, seconds: 22,
  camera: 'Gate', channel: 2 };
const work = (): Work => ({
  site: 'Example', focus: 'yard', begin, end: begin + 100, cameras: [camera],
  gaps: [], timeline: [], tasks: [request], evidence: [], total: 1,
});
const record = (seconds = 4.96): Capture => ({
  path: 'test/movie.mp4', seconds, sha256: 'abc', codec: 'H.264', gaps: [],
  frames: [{ at: begin + 20.157, offset: .157, path: 'test/preview.jpg', jpeg: '/9j/abc' }],
});
const one = (w: Work, capture: Jobs['capture']) => step({
  from: () => ({ insert: () => ({ error: null }) }),
}, { id: 'test', phase: 'collect', work: w }, { capture, archive: capture } as unknown as Jobs);

Deno.test('new recovery step preserves the original, exact offset, channel and verified case window', async () => {
  const w = work();
  let calls = 0;
  const first = await one(w, async () => { calls++; return record(); });
  const original = w.evidence[0];
  check(calls === 1 && !first.phase && w.tasks?.length === 1, 'retry attempted in the same step');
  check(original.seconds === 4.96 && original.samples[0].offset === .157, 'rounded or missing evidence');
  const next = w.tasks[0];
  check(next.recoveryFor === original.id && next.cameraId === camera.id && next.channel === 2 &&
    next.begin === begin + 17 && next.seconds === 14, 'wrong recovery interval');
  const second = await one(w, async (_, t) => {
    check(t.recoveryFor === original.id && t.unit === camera.unit, 'recovery identity lost');
    return { ...record(14), path: 'test/recovered.mp4' };
  });
  check(second.phase === 'review' && w.evidence.length === 2, 'wrong final state');
  check(w.evidence[0].partialOf === original.id && w.evidence[1].id === original.id, 'original was replaced');
});

Deno.test('a repeated short seek retries at most once per camera and channel, with no runaway work', async () => {
  const w = work();
  const partial = async () => record(.4);
  await one(w, partial);
  const second = await one(w, partial);
  check(second.phase === 'review' && w.evidence.length === 2, 'repeated short capture recursed');
  check(w.gaps.some((g) => g.includes('five-second')), 'recovery limitation not disclosed');
  w.tasks = [request];
  const third = await one(w, partial);
  check(third.phase === 'review', 'same seek retried again');
});

Deno.test('recover discontinuous recordings if the photographed view lacks five continuous seconds', async () => {
  for (const [cut, retry] of [[3, true], [6, false]] as const) {
    const w = work();
    const result = await one(w, async () => ({ ...record(9), breaks: [cut] }));
    check(w.evidence[0].breaks?.[0] === cut, 'lost clock break');
    check((result.phase !== 'review') === retry, 'preview straddled a clock jump or repeated a good interval');
  }
});

Deno.test('retained RTP stalls including 1.999 and 2.000 seconds cannot enter a preview', () => {
  for (const jump of [179972, 180000]) {
    check(cameraCuts([0, jump, jump + 6000, jump + 12000]).join() === '1', 'missed initial stall');
    check(cameraCuts([0, 6000, 6000 + jump, 12000 + jump]).join() === '1,2', 'included frozen tail');
  }
  check(cameraCuts([0, 3600, 48600, 52200]).length === 0, 'half-second boundary');
  check(cameraCuts([0, 3600, 48601, 52201]).join() === '1,2', 'normal cadence stall');
  check(cameraCuts([0, 90000, 180000, 270000]).length === 0, 'regular low-cadence source');
  check(cameraCuts([0, 6000, 186001, 192001, 900]).join() === '2,4', 'repaired or reversed clock');
});

Deno.test('legacy MP4 with invalid picture cadence keeps the original but requires verified preview footage', async () => {
  const red = 'AAAAAWdkAAqs2UQmwEQAAAMABAAAAwDIPEiWWAAAAAFo6+PLIsAAAAFliIQAK//+2OfzLJOXerfoNNpEtqlw6sva+BkJt0dCWC4DWD2j';
  const [sps, pps, picture] = atob(red).split(/\0\0\0?\x01/).slice(1).map((s) => Uint8Array.from(s, (c) => c.charCodeAt(0)));
  const noise = new Uint8Array(407);
  noise.set([0x15, 1, 0x94, 0]);
  const aus = Array.from({ length: 150 }, (_, i) => ({
    ts: i * 3600, key: i % 6 !== 1, nals: [i % 6 === 1 ? noise : picture],
  }));
  // Simulate a legacy writer, bypassing the modern live recorder filter.
  const film = toMp4(aus, sps, pps, 64, 64, null, true);
  const db = {
    from: (table: string) => ({
      select() { return this; }, eq() { return this; }, order() { return this; }, limit() { return this; },
      maybeSingle: () => ({data: table === 'camera_devices' ? { unit_key: camera.unit }
        : { camera_device_id: camera.id, begin_unix: request.begin, seconds: 6, bytes: film.size }}),
    }),
    storage: { getBucket: () => ({data:{public:false}}),
      from: () => ({ download: () => ({ data: film }), upload: () => ({ error: null }) }) },
  };
  const out = await acquireArchive(db, { ...request, seconds: 6, caseId: 'test', path: 'example.mp4' });
  check(out.path && out.frames.length && out.posterOnly && out.seconds === 6, 'legacy timing passed as a preview');
  const w = work();
  await one(w, async () => out);
  check(w.evidence[0].posterOnly && w.tasks?.[0]?.recoveryFor, 'legacy preview was offered without verification');
});

Deno.test('recovery respects site, owner selection, private storage failure, time bounds and exact 5 s', async () => {
  const scenario = async (patch: Partial<Task>, window: Partial<Work>, out: Partial<Capture>) => {
    const w = { ...work(), ...window, tasks: [{ ...request, ...patch }] };
    return await one(w, async () => ({ ...record(), ...out }));
  };
  const auth = { clipId: 2, ownerId: 'owner', sha256: 'a'.repeat(64) };
  const conditions = [
    scenario({ archive: 'drive:example', authorized: auth }, {}, {}),
    scenario({}, { cameras: [] }, {}),
    scenario({}, { end: begin + 4 }, {}),
    scenario({ unit: 'other' }, {}, {}),
    scenario({}, {}, { path: null, canRecover: false }),
    scenario({}, {}, { seconds: 5 }),
  ];
  for (const result of await Promise.all(conditions)) check(result.phase === 'review', 'unsafe or unnecessary recovery');
  const nearEnd = await scenario({ begin: begin + 96, seconds: 4 }, {}, { seconds: 3 });
  const next = nearEnd.work.tasks[0];
  check(next.begin === begin + 86 && next.seconds === 14, 'past end of verified interval');
});

Deno.test('adjacent short segments provide pre-roll without merging gaps or crossing channels', () => {
  const w = work();
  w.timeline.push({ source: 'Central Station', text: 'A-1 · Alert', at: new Date((begin + 2) * 1000).toISOString() });
  const rows = plan(camera, [
    { begin, end: begin + 3, motion: true, channel: 2 },
    { begin: begin + 3, end: begin + 9, motion: false, channel: 2 },
    { begin: begin + 12, end: begin + 14, motion: true, channel: 2 },
    { begin: begin + 3, end: begin + 14, motion: true, channel: 3 },
  ], w);
  check(rows.some((t) => t.begin === begin && t.seconds === 9), 'contiguous segments split');
  check(rows.some((t) => t.begin === begin + 12 && t.seconds === 2), 'lost isolated short segment');
  check(rows.some((t) => t.channel === 3 && t.begin === begin + 3 && t.seconds === 11), 'mixed recorder channel');
});

Deno.test('MP4 sample clock distinguishes 4.96 from 5.00 seconds and rejects malformed metadata', async () => {
  for (const n of [124, 125]) {
    const samples = Array.from({ length: n }, (_, i) => ({
      ts: 90000 + 3600 * i, nals: [Uint8Array.of(i ? 1 : 5, 0)], key: i === 0,
    }));
    const film = toMp4(samples, Uint8Array.of(103,100,0,40), Uint8Array.of(104,0), 64, 64);
    const { seconds, times } = await muxTiming(film, n);
    check(seconds === n / 25 && times[20] === .8 && times[n - 1] === (n - 1) / 25, 'wrong MP4 duration or offset');
    for (const [file,count] of [[film,n+1],[film.slice(0,-12),n]] as const) {
      let rejected = false;
      try { await muxTiming(file, count); } catch { rejected = true; }
      check(rejected, 'accepted inconsistent MP4');
    }
  }
});

Deno.test('non-picture timestamps cannot truncate an investigation replay, default Camera Desk is unchanged', async () => {
  const text = new TextEncoder();
  const sdp = 'm=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\n';
  const ok = 'RTSP/1.0 200 OK\r\n';
  const header = text.encode(ok + 'Content-Length: ' + sdp.length + '\r\n\r\n' + sdp +
    ok + 'Session: test\r\n\r\n' + ok + '\r\n');
  const packets: Uint8Array[] = [];
  const append = (ts: number, payload: Uint8Array) => {
    const wire = new Uint8Array(16 + payload.length);
    wire.set([36, 0, 0, 0, 128, 96]);
    const h = new DataView(wire.buffer);
    h.setUint16(2, wire.length - 4);
    h.setUint16(6, packets.length);
    h.setUint32(8, ts);
    wire.set(payload, 16);
    packets.push(wire);
  };
  for (let i = 0; i < 130; i++) {
    // Includes an RTP clock wrap and a timestamp unrelated to picture cadence.
    const ts = (2 ** 32 - 90000 + i * 3600) >>> 0;
    append(ts, Uint8Array.of(i ? 0x61 : 0x65, 1));
    if (i === 1) append(1800000, Uint8Array.of(0x67, 100, 0, 40));
  }
  const data = new Uint8Array(await new Blob([header, ...packets]).arrayBuffer());
  const real = Deno.connect;
  Deno.connect = (async () => {
    let done = false;
    return {
      async read(b: Uint8Array) {
        if (done) return null;
        b.set(data);
        done = true;
        return data.length;
      },
      async write(b: Uint8Array) { return b.length; },
      close() {},
    } as unknown as Deno.TcpConn;
  }) as unknown as typeof Deno.connect;
  try {
    const play = (ms?: number) => pullClip('192.0.2.7', 1454, '/media/record1', begin, 5,
      'test', 'test', true, 22000, false, ms);
    check((await play()).aus.length === 2, 'default path changed');
    const replay = await play(8000);
    check(replay.aus.length === 125, 'replay ended on a stray timestamp or included a partial tail');
    check(replay.aus.every((a, i) => a.ts === replay.aus[0].ts + i * 3600), 'metadata advanced the RTP epoch');
  } finally { Deno.connect = real; }
});

Deno.test('one replay per lease with a paced recovery, no inline transfer or repeat after refusal', async () => {
  let reason = 'camera closed the stream';
  const rates: boolean[] = [];
  const row = { unit_key: camera.unit, id: camera.id, device_model: 'ALI-PB', activation_state: 'active',
    device_serial: 'test', source_metadata: { identityStatus:'verified', matchedBy:'device_serial', resourceSerial:'test' } };
  const db = {
    from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: () => ({ data: row }) }),
    rpc: (query: string) => query === 'cos_wall_targets_v1'
      ? {data:[{unit_key:camera.unit,camera_device_id:camera.id,host:'203.0.113.42',port:1400}]}
      : {data:{username:'test',password:'test'}},
  };
  const io = {
    login: async () => ({}),
    get: async () => ({ http: 200, json: { ResponseCode: 0, Data: { SerialNumber: 'test' } } }),
    pullClip: async (...args: unknown[]) => {
      rates.push(Boolean(args[7]));
      return { aus: [], stopReason: reason };
    },
  } as unknown as Parameters<typeof acquireMedia>[2];
  const input = { caseId: 'test', ...request, channel: undefined };
  const initial = await acquireMedia(db, input, io);
  check(initial.canRecover && rates.length === 1, 'multiple network calls for one step');
  check(!(await acquireMedia(db, { ...input, recoveryFor: 'test' }, io)).canRecover &&
    rates.join() === 'true,false', 'wrong retry mode');
  reason = '401';
  check(!(await acquireMedia(db, input, io)).canRecover && rates.join() === 'true,false,true', 'credential retry');
});

import { handler } from './api.ts';
const fixture = (extra: Uint8Array, interior = false) => toMp4(
  Array.from({ length: 61 }, (_, i) => ({
    ts: i * 7500, key: i === 0,
    nals: i === 60 || (interior && i === 5) ? [extra] : [Uint8Array.of(i ? 0x61 : 0x65, 1, 2, i), extra],
  })),
  Uint8Array.of(0x67, 100, 0, 40), Uint8Array.of(0x68, 0), 1920, 1080,
);

Deno.test('compatible copy preserves bytes and ticks, trims a sole terminal SEI and refuses mixed unknown data', async () => {
  const extra = Uint8Array.of(6,33,1,51,128);
  const source = fixture(extra);
  const initial = await source.arrayBuffer();
  const out = await compatibleMp4(source);
  check(out && out.seconds === 5, 'incorrect playback seconds');
  const before = await muxTiming(source, 61), after = await muxTiming(out.file, 60);
  check(after.times.every((t,i) => t === before.times[i]), 'shifted timeline');
  const original = new Uint8Array(initial), preserved = new Uint8Array(await source.arrayBuffer());
  check(original.every((b,i) => b === preserved[i]), 'source changed');
  const frames = new Uint8Array(await out.file.arrayBuffer());
  for (let i = 0; i < 60; i++) {
    check(frames[44+i*8+7] === i && frames[44+i*8+4] === (i ? 0x61 : 0x65), 'wrong picture bytes');
  }
  check(!(await compatibleMp4(fixture(extra, true))), 'ignored interior metadata clock');
  check((await compatibleMp4(fixture(Uint8Array.of(6,33,1,48,128))))?.seconds === 5, 'known SEI variant');
  const alternate = new Uint8Array(67);
  alternate.set([6,5,63,32,0,0]);
  check((await compatibleMp4(fixture(alternate)))?.seconds === 5, 'known short SEI variant');
  check(!(await compatibleMp4(fixture(Uint8Array.of(6,33,1,52,128)))), 'stripped unknown metadata');
  check(!(await compatibleMp4(source.slice(0,-3))), 'accepted truncated source');
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', initial)),
    b => b.toString(16).padStart(2,'0')).join('');
  const path = 'test/42-0-1730000000-' + digest + '.mp4';
  let uploads = 0;
  const db = {storage: {getBucket: () => ({data:{public:false}}), from: () => ({
    download: () => ({data:source}),
    upload: (key: string, _blob: Blob, options: {upsert:boolean}) => {
      check(/^test\/vision\/3\/[a-f0-9]{64}\.mp4$/.test(key) && !options.upsert, 'incorrect private revision path');
      uploads++;
      return {error:null};
    },
  })}};
  check(!(await ensurePlayback(db, 'other', path, digest, 3)), 'case boundary');
  check(!(await ensurePlayback(db, 'test', path, 'a'.repeat(64), 3)), 'hash boundary');
  const saved = await ensurePlayback(db,'test',path,digest,3);
  check(saved?.playbackSeconds === 5 && uploads === 1, 'copy not saved');
});

Deno.test('a small observed final cadence difference keeps every integer picture timestamp', async () => {
  const build = (slow: boolean, tail: boolean) => {
    let clock = 0;
    const data = Array.from({ length: 80 }, (_, i) => {
      const ts = clock;
      clock += (i < 60) === slow ? 7000 : 7500;
      const nals = [Uint8Array.of(6,33,1,51,128)];
      if (!tail || i !== 79) nals.push(Uint8Array.of(i ? 0x61 : 0x65, 1, i));
      return {ts,key:i === 0,nals};
    });
    return toMp4(data, Uint8Array.of(0x67,100,0,40), Uint8Array.of(0x68,0),1920,1080);
  };
  for (const tail of [false,true]) {
    const source = build(!tail,tail);
    const before = await muxTiming(source,80);
    const copy = await compatibleMp4(source);
    check(copy, 'rejected legitimate ending cadence');
    const after = await muxTiming(copy.file,tail ? 79 : 80);
    check(after.times.every((p,i) => p === before.times[i]), 'retimed a picture');
    check(after.seconds === (tail ? before.times[79] : before.seconds), 'changed final picture duration');
  }
  check(!(await compatibleMp4(build(false,false))), 'added time to the final real picture');
  const bytes = new Uint8Array(await build(true,false).arrayBuffer());
  const at = bytes.findIndex((v,i) => v === 109 && bytes[i+1] === 100 && bytes[i+2] === 104 && bytes[i+3] === 100);
  const view = new DataView(bytes.buffer);
  view.setUint32(at+20,view.getUint32(at+20)-900);
  check(!(await compatibleMp4(new Blob([bytes]))), 'accepted conflicting duration outside tolerance');
});

Deno.test('scheduled repair rejects browser origins, bad secrets and caller-provided paths', async () => {
  let calls = 0;
  const id = '12345678-1234-1234-1234-123456789abc';
  const test = handler({
    db:{rpc: (_name:string, options:{candidate:string})=>({data:options.candidate==='secret'})},
    run:async()=>null,probe:async()=>null,repairPlayback:async()=>{calls++;return {playbackSeconds:5}},
  });
  const post = (headers: Record<string,string>,extra={}) => test(new Request('https://localhost/',{
    method:'POST',headers,body:JSON.stringify({action:'repairPlayback',caseId:id,entryId:id,...extra}),
  }));
  const server = {'x-camera-cron-secret':'secret'};
  check((await post({})).status===403 && (await post({'x-camera-cron-secret':'wrong'})).status===403, 'secret bypass');
  check((await post({...server,Origin:'https://cypressriveroasis2023-sudo.github.io'})).status===403,'browser accepted');
  check((await post(server,{path:'evil.mp4'})).status===400 && (await post(server,{revision:0})).status===400,'unsafe body');
  check((await post(server)).status===200 && calls===1, 'scheduled repair unreachable');
});
