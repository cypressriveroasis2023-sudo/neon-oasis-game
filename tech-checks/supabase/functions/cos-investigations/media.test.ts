// Run with deno test --allow-read media.test.ts. All endpoints are fakes.
// The codecs, MP4 muxer, JPEG encoder and integrity checks run for real.
import { acquireArchive, acquireMedia, searchRecording, verifyDecoder } from './media.ts';
import { INFO, REC_CHANNELS, recSearch, SEARCH } from '../cos-camera-desk/camera.ts';
function check(value: unknown, message = 'check failed'): asserts value {
  if (!value) throw new Error(message);
}
const task = { cameraId: 2, unit: 'UNIT-A', begin: 1_730_000_000, seconds: 5, caseId: 'demo' };
const toBytes = (b64: string) => Uint8Array.from(atob(b64), (x) => x.charCodeAt(0));
// Synthetic red 64x64 intra picture from ffmpeg color source, split by Annex B start code.
function fixture(hevc: boolean) {
  const encoded = hevc
    ? 'AAAAAUABDAH//wFgAAADAJAAAAMAAAMAHpWYCQAAAAFCAQEBYAAAAwCQAAADAAADAB6gIIEFllZpJMrwFoCAAAADAIAAAAyEAAAAAUQBwXK0IkAAAAEoAa8dgPfPgP/xzB/KXhczla8f'
    : 'AAAAAWdkAAqs2UQmwEQAAAMABAAAAwDIPEiWWAAAAAFo6+PLIsAAAAFliIQAK//+2OfzLJOXerfoNNpEtqlw6sva+BkJt0dCWC4DWD2j';
  const nals = atob(encoded).split(/\0\0\0?\x01/).slice(1).map((s) => toBytes(btoa(s)));
  const vps = hevc ? nals.shift()! : null;
  const [sps, pps, picture] = nals;
  return {
    aus: Array.from({ length: 6 }, (_, i) => ({ ts: 90000 * i, key: true, nals: [picture] })),
    sps,
    pps,
    vps,
    hevc,
    avcExtensions: false,
    width: 64,
    height: 64,
    playHead: '',
    stopReason: 'duration reached',
    wallMs: 3,
  };
}
function setup(recorder = false) {
  const row = {
    id: 2,
    unit_key: task.unit,
    activation_state: 'active',
    do_not_use: null,
    device_model: recorder ? 'ALI-NR000' : 'ALI-PB000',
    device_serial: 'test-serial',
    source_metadata: { identityStatus: 'verified', matchedBy: 'device_serial', resourceSerial: 'test-serial' },
  };
  const wall = { unit_key: task.unit, camera_device_id: 2, host: '203.0.113.123', port: recorder ? 81 : 1400 };
  const files = new Map<string, Blob>();
  const store = {
    async upload(key: string, blob: Blob, options: any) {
      check(key.startsWith(task.caseId + '/') && !options.upsert && blob.type === options.contentType);
      if (files.has(key)) return { error: { statusCode: '409' } };
      files.set(key, blob);
      return { error: null };
    },
    async download(key: string) {
      return { data: files.get(key) };
    },
  };
  const db = {
    from(table: string) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        async maybeSingle() {
          return { data: table === 'camera_devices' ? row : null };
        },
      };
    },
    async rpc(name: string) {
      if (name === 'cos_wall_targets_v1') return { data: [wall] };
      check(name === 'get_camera_playback_secrets');
      return { data: { username: 'fixture', password: 'PRIVATE_PASSWORD' } };
    },
    storage: {
      async getBucket() {
        return { data: { public: false } };
      },
      from(name: string) {
        check(name === 'cos-investigations');
        return store;
      },
    },
  };
  const events: string[] = [];
  const opts = { reportedSerial: row.device_serial, error: false, partial: false, hevc: false, broken: false };
  const io = {
    async login() {
      events.push('login');
      if (opts.error) throw Error('PRIVATE_PASSWORD');
      return {} as any;
    },
    async get(_session: any, path: string) {
      events.push(path);
      const Data = path === INFO ? { SerialNumber: opts.reportedSerial } : path === REC_CHANNELS
        ? {
          DeviceInfos: [{ ID: 1, SerialNumber: '1' }, { ID: 2, SerialNumber: '' }, { ID: 3, SerialNumber: '3' }],
        }
        : {
          Total: opts.partial ? 3 : 1,
          RecordInfos: [{ Begin: task.begin - 10, End: task.begin + 400, RecordType: recorder ? 132 : 1 }],
        };
      return { http: 200, json: { Data, ResponseCode: 0 }, text: undefined };
    },
    async pullClip(_host: string, port: number, replay: string) {
      events.push('play ' + port + replay);
      const video = fixture(opts.hevc);
      if (opts.broken) video.aus.forEach((a) => a.nals = [new Uint8Array([0xff])]);
      return video;
    },
  };
  return { db, io, events, files, row, opts, wall };
}

Deno.test('synthetic AVC and HEVC frames pass visual deployment check', async () => check(await verifyDecoder()));
Deno.test('read-only camera index is clipped to the requested period and flags partial results', async () => {
  const { db, io, opts, events } = setup();
  opts.partial = true;
  const r = await searchRecording(db, { ...task, end: task.begin + 100 }, io);
  check(
    r.segments.length === 1 && !r.segments[0].motion && r.segments[0].begin === task.begin &&
      r.segments[0].end === task.begin + 100,
  );
  check(r.gaps.some((g) => g.includes('part')) && events.join(',') === ['login', INFO, SEARCH].join(','));
});
Deno.test('recorders search verified channels only and identify motion, unconfirmed channel cannot play', async () => {
  const { db, io, events } = setup(true);
  const r = await searchRecording(db, { ...task, end: task.begin + 200 }, io);
  check(
    !r.gaps.length && r.segments.map((s) => s.channel).join(',') === '1,3' && r.segments.every((s) => s.motion),
  );
  check(events.slice(2).join(',') === [REC_CHANNELS, recSearch(1), recSearch(3)].join(','));
  for (const channel of [undefined, 2, 34]) {
    const grab = await acquireMedia(db, { ...task, channel }, io);
    check(!grab.path && !grab.frames.length && grab.gaps.length);
  }
  check(!events.some((x) => x.startsWith('play')));
});
Deno.test('reject changed units, serial conflicts, internal endpoints, invalid windows and unsafe storage prefixes', async () => {
  const { db, io, events, files, row, wall, opts } = setup();
  for (const bad of [{ unit: 'WRONG' }, { caseId: '../bad' }, { seconds: 31 }, { begin: 2 ** 32 }]) {
    const r = await acquireMedia(db, { ...task, ...bad }, io);
    check(!r.path && r.gaps.length);
  }
  row.source_metadata.identityStatus = 'held';
  check(!(await acquireMedia(db, task, io)).path);
  row.source_metadata.identityStatus = 'verified';
  const oldHost = wall.host;
  for (
    const h of ['100.64.0.5', '127.0.0.1', '0.0.0.0', '172.16.0.1', '192.168.0.1', '[::1]', '169.254.169.254']
  ) {
    wall.host = h;
    check(!(await acquireMedia(db, task, io)).path);
  }
  check(events.length === 0);
  wall.host = oldHost;
  opts.reportedSerial = 'MISMATCH';
  const r = await acquireMedia(db, task, io);
  check(r.gaps[0].includes('serial') && events.join(',') === ['login', INFO].join(',') && !files.size);
});
Deno.test('an interrupted transfer can preserve an excerpt with one decoded preview', async () => {
  const { db, io, files } = setup();
  const r = await acquireMedia(db, { ...task, retry: true }, io);
  check(r.path && r.frames.length === 1 && r.frames[0].jpeg.startsWith('/9j/') && files.size === 2);
});
Deno.test('a login error stays private, with no playback or credential retries', async () => {
  const { db, io, events, opts } = setup();
  opts.error = true;
  const r = await acquireMedia(db, task, io);
  check(!r.path && events.join(',') === 'login' && !JSON.stringify(r).includes('PRIVATE_PASSWORD'));
});
for (const hevc of [false, true]) {
  Deno.test(
    'private evidence includes hashed MP4 and actual JPEGs for ' + (hevc ? 'HEVC recorder' : 'AVC camera'),
    async () => {
      // mp4-muxer writes creation time to moov. Freeze it to exercise exact, byte-identical retries.
      const now = Date.now;
      Date.now = () => 1_750_000_000_000;
      try {
        const { db, io, files, opts, events } = setup(hevc);
        opts.hevc = hevc;
        const t = hevc ? { ...task, channel: 3 } : task;
        const result = await acquireMedia(db, t, io);
        check(!result.gaps.length, JSON.stringify(result.gaps));
        check(result.path && result.path.endsWith(result.sha256 + '.mp4') && result.sha256.length === 64);
        check(result.frames.length === 3 && result.seconds === 6 && files.size === 4);
        check(events.includes(hevc ? 'play 554/c3/b1730000000/e1730000005/replay/' : 'play 1454/media/record1'));
        for (const f of result.frames) {
          check(f.jpeg.startsWith('/9j/') && f.at >= t.begin && f.at < t.begin + t.seconds);
          check(files.get(f.path)?.size === atob(f.jpeg).length);
        }
        const mp4 = files.get(result.path)!;
        check(await mp4.slice(4, 8).text() === 'ftyp');
        const retry = await acquireMedia(db, t, io);
        check(retry.path === result.path && files.size === 4 && !retry.gaps.length);
        files.set(result.path, new Blob(['wrong']));
        const mismatch = await acquireMedia(db, t, io);
        check(!mismatch.path && mismatch.gaps[0].includes('verify'));
      } finally {
        Date.now = now;
      }
    },
  );
}
Deno.test('decode failure preserves original clip, no false visual review', async () => {
  const { db, io, opts } = setup();
  opts.broken = true;
  const r = await acquireMedia(db, task, io);
  check(r.path && !r.frames.length && r.gaps.length);
});
Deno.test('a public bucket cannot receive incident evidence', async () => {
  const { db, io, files } = setup();
  db.storage.getBucket = async () => ({ data: { public: true } });
  const r = await acquireMedia(db, task, io);
  check(!r.path && !r.frames.length && r.gaps[0].includes('private') && !files.size);
});

async function exportFixture() {
  const { db, io, files } = setup();
  const original = await acquireMedia(db, task, io);
  check(original.path);
  const movie = files.get(original.path)!;
  files.clear();
  const authorized = { clipId: 9, ownerId: '12345678-1234-1234-1234-123456789abc', sha256: original.sha256 };
  const item = { ...task, seconds: original.seconds, unit: 'UNIT A', path: 'drive:cos_test-file_001/UNIT_A', authorized };
  const row = {
    id: authorized.clipId, requested_by: authorized.ownerId, path: item.path, camera_device_id: item.cameraId,
    begin_unix: item.begin, seconds: item.seconds, bytes: movie.size,
  };
  const archive = {
    storage: db.storage,
    from(table: string) {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          return { data: table === 'camera_devices' ? { unit_key: 'UNIT A', do_not_use: false } : row };
        },
      };
    },
  };
  const calls: string[] = [];
  const drive = {
    env: () => 'private-credential',
    async request(url: string, options: RequestInit) {
      calls.push(url);
      check(options.redirect === 'error' && options.signal);
      if (options.method === 'POST') {
        check(url === 'https://oauth2.googleapis.com/token');
        return Response.json({ access_token: 'private-token' });
      }
      check(url === 'https://www.googleapis.com/drive/v3/files/cos_test-file_001?alt=media');
      check(options.method === 'GET' && new Headers(options.headers).get('authorization') === 'Bearer private-token');
      return new Response(movie);
    },
  };
  return { archive, item, row, drive, calls, files, movie };
}

Deno.test('verified Drive export copies exact bytes and samples early, 30% and 65% keyframes', async () => {
  const { archive, item, drive, calls, files } = await exportFixture();
  const result = await acquireArchive(archive, item, drive);
  check(result.path && result.sha256 === item.authorized.sha256 && !result.gaps.length, JSON.stringify(result.gaps));
  check(result.frames.map((f) => f.at - item.begin).join(',') === '0,2,4');
  check(calls.length === 2 && files.size === 4 && !JSON.stringify(result).includes('private-token'));
});

Deno.test('unauthorized Drive paths and index mismatches fail before account access', async () => {
  const { archive, item, row, drive, calls, files } = await exportFixture();
  const auth = item.authorized;
  for (const bad of [
    { authorized: undefined }, { authorized: { ...auth, clipId: 10 } },
    { authorized: { ...auth, ownerId: '00000000-0000-0000-0000-000000000000' } },
    { authorized: { ...auth, sha256: 'unverified' } },
    { path: 'drive:cos_test-file_002/UNIT_A' }, { path: 'drive:cos_test-file_001/UNIT_B' },
    { path: 'drive:cos_test-file_001?query/UNIT_A' }, { path: 'wrong.mp4' },
    { unit: 'Wrong' }, { seconds: 11 }, { begin: item.begin - 20 }, { cameraId: 3 },
  ]) {
    const r = await acquireArchive(archive, { ...item, ...bad }, drive);
    check(!r.path && r.gaps.length);
  }
  archive.storage.getBucket = async () => ({ data: { public: true } });
  check(!(await acquireArchive(archive, item, drive)).path);
  archive.storage.getBucket = async () => ({ data: { public: false } });
  row.bytes = 32 * 1024 * 1024 + 1;
  check(!(await acquireArchive(archive, item, drive)).path);
  check(!calls.length && !files.size);
});

Deno.test('Drive integrity, size, redirects and provider errors fail without leaking or writing', async () => {
  const { archive, item, drive, files, movie } = await exportFixture();
  for (const respond of [
    () => new Response(movie.slice(1)),
    () => new Response(new Blob([movie, 'x'])),
    () => new Response(new Blob([movie.slice(0, -1), 'x'])),
    () => new Response(movie, { headers: { 'Content-Length': '2147483648' } }),
    () => Response.redirect('https://example.invalid/private-token'),
    () => { throw Error('private-credential private-token'); },
  ]) {
    const r = await acquireArchive(archive, item, {
      ...drive,
      request: async (url, options) => options.method === 'GET' ? respond() : drive.request(url, options),
    });
    check(!r.path && !r.frames.length && r.gaps.length && !files.size);
    check(!/private-credential|private-token/.test(JSON.stringify(r)));
  }
  const bad = { ...item, authorized: { ...item.authorized, sha256: 'a'.repeat(64) } };
  check(!(await acquireArchive(archive, bad, drive)).path && !files.size);
});

for (const hevc of [false, true]) {
  Deno.test(
    'offline archive ' + (hevc ? 'HEVC' : 'AVC') +
      ' checks ownership, copies identical bytes and decodes stored MP4 without camera access',
    async () => {
      const { db, io, files, opts, events } = setup();
      opts.hevc = hevc;
      const original = await acquireMedia(db, task, io);
      const count = events.length;
      check(original.path);
      const bytes = files.get(original.path)!.size;
      const playback = { ...task, path: original.path, seconds: original.seconds };
      const archiveDB = {
        from(table: string) {
          return {
            select() {
              return this;
            },
            eq() {
              return this;
            },
            order() {
              return this;
            },
            limit() {
              return this;
            },
            async maybeSingle() {
              return {
                data: table === 'camera_devices'
                  ? { unit_key: task.unit }
                  : { camera_device_id: task.cameraId, begin_unix: task.begin, seconds: original.seconds, bytes },
              };
            },
          };
        },
        storage: {
          ...db.storage,
          from(name: string) {
            check(name === 'incident-review' || name === 'cos-investigations');
            return db.storage.from('cos-investigations');
          },
        },
      };
      for (
        const incorrect of [
          { unit: 'wrong' },
          { cameraId: 3 },
          { path: 'https://example.invalid/clip.mp4' },
          { path: '../wrong.mp4' },
          { begin: task.begin - 30 },
          { seconds: 10 },
        ]
      ) {
        const r = await acquireArchive(archiveDB, { ...playback, ...incorrect });
        check(!r.path && !r.frames.length && r.gaps.length);
      }
      const r = await acquireArchive(archiveDB, playback);
      check(!r.gaps.length, JSON.stringify(r.gaps));
      check(r.path?.startsWith('demo/archive/') && r.sha256 === original.sha256 && r.frames.length === 3);
      check(events.length === count && r.frames[0].jpeg === original.frames[0].jpeg);
    },
  );
}
