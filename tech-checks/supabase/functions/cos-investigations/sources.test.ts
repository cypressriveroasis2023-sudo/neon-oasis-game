import { gatherSources, resolveSite } from './sources.ts';

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw Error('Expected ' + JSON.stringify(expected) + ' but saw ' + JSON.stringify(actual));
  }
}
const project = '9827ac24-14ef-48ad-bdf2-d83c16204973';
const caseId = '1ac88f8a-ec18-436e-b417-dd3c4b81c526';
const q = { site: 'Example Cedar Rd', begin: 1740902400, end: 1740906000 };
const row = {
  id: 1,
  customer: 'Example: Cedar Heights',
  address: '71 Cedar Road, Test, TX',
  label: 'Cedar Heights',
  unit: 'UNIT 001',
  camera: 'Test angle 1',
  source: 'vigilant_control_center',
  assigned: '2025-01-01T00:00:00Z',
  project,
  alias: 'Example Cedar',
  issue: null as string | null,
};
const second = { ...row, id: 2, unit: 'UNIT 002', camera: 'Test angle 2' };
const other = {
  ...row,
  id: 3,
  unit: 'UNIT 003',
  project: null,
  address: '88 Pine Road',
  customer: 'Example: Pine Crest',
  label: 'Pine Crest',
  alias: 'Example Pine',
};
const at = (s = 30) => new Date((q.begin + s) * 1000).toISOString();

Deno.test('Unique customer plus street returns all verified angles. Unit hints cannot redirect a conflicting site.', () => {
  const result = resolveSite([row, second, other], { ...q, unit: 'unit001' });
  equal(result.hold, null);
  equal(result.cameras.map((c) => c.id), [1, 2]);
  equal(result.project, project);
  equal(resolveSite([row, second, other], { ...q, unit: 'UNIT 003' }).cameras, []);
  equal(resolveSite([row, second, other], { ...q, site: 'Example' }).cameras, []);
  equal(resolveSite([row, second, other], { ...q, site: 'Example', unit: 'UNIT 003' }).cameras.map((c) => c.id), [
    3,
  ]);
  equal(resolveSite([row], { ...q, site: 'Cedar Roadway' }).cameras, []);
});

Deno.test('An exact unit at its written street address matches despite extra words; nothing looser does.', () => {
  const site = 'Example Cedar Heights - 71 Cedar Road, Test, TX - Example / Renamed Builders';
  // Combined unit hint: one part is exactly a unit in the register.
  equal(resolveSite([row, second, other], { ...q, site, unit: 'UNIT 001 / Unit 001 Cam 1' }).cameras.map((c) => c.id), [1, 2]);
  // Without the unit the extra word still holds the request.
  equal(resolveSite([row, second, other], { ...q, site }).cameras, []);
  // The unit must stand at the written street: another site's unit is held.
  equal(resolveSite([row, second, other], { ...q, site, unit: 'UNIT 003' }).cameras, []);
  // Street name alone, or a different number, is not enough.
  equal(resolveSite([row, other], { ...q, site: 'Cedar Road Renamed', unit: 'UNIT 001' }).cameras, []);
  equal(resolveSite([row, other], { ...q, site: '72 Cedar Road Renamed', unit: 'UNIT 001' }).cameras, []);
  // Two parts that are both units stay strict.
  equal(resolveSite([row, second, other], { ...q, site, unit: 'UNIT 001 / UNIT 002' }).cameras, []);
});

Deno.test('An intervening move, unverified ID or shared provider project cannot select the wrong camera or incident.', () => {
  const held = { ...row, issue: 'Assignment changed' };
  equal(resolveSite([held], q).cameras, []);
  equal(resolveSite([held, second], q).cameras.map((c) => c.id), [2]);
  equal(resolveSite([held, second], { ...q, unit: 'UNIT 001' }).cameras, []);
  equal(resolveSite([row, { ...other, project }], q).project, null);
  equal(resolveSite([row, { ...second, project: caseId }], q).project, null);
  equal(resolveSite([row, { ...other, alias: 'Example Cedar Road' }], q).cameras, []);
});

function fixture(rows = [row], blocked = false) {
  const calls: string[] = [], paths: string[] = [];
  const db = {
    rpc: (n: string, a: any) => {
      calls.push(n);
      if (n === 'cos_investigation_roster_v1') return { data: rows };
      equal(n, 'cos_investigation_records_v1');
      equal(a.p_ids, [1]);
      return {
        data: {
          motion: [{ id: 1, begin: q.begin, end: q.begin + 20 }],
          routers: [{ unit: row.unit, at: at(), online: false }],
          health: [{ id: 1, status: 'camera offline', at: at() }],
          clips: [{ id: 1, begin: q.begin, seconds: 10, path: 'a/b.mp4' }, {
            id: 1,
            begin: q.begin,
            seconds: 10,
            path: 'https://example.org/a.mp4',
          }],
        },
      };
    },
    storage: {
      getBucket: () => ({ data: { public: blocked } }),
      from: (name: string) => ({
        upload: (path: string, _b: unknown, options: any) => {
          equal(name, 'cos-investigations');
          equal(options.upsert, false);
          paths.push(path);
          return { error: null };
        },
      }),
    },
  };
  return { db, calls, paths };
}

Deno.test('Holds and invalid windows stop before provider calls or access to media.', async () => {
  const { db, calls } = fixture([{ ...row, issue: 'No dated product link' }]);
  let reads = 0;
  const read = async () => {
    reads++;
    return {};
  };
  const invalid = await gatherSources(db, { ...q, end: q.begin - 1 }, caseId, read);
  equal(!!invalid.hold, true);
  equal(calls, []);
  const held = await gatherSources(db, q, caseId, read);
  equal(!!held.hold, true);
  equal(reads, 0);
  equal(calls, ['cos_investigation_roster_v1']);
});

const incident = (
  siteId: string = project,
  seconds = 30,
  url = 'https://storage.googleapis.com/fixture.jpg?signature=private',
) => ({
  alert: { id: 'id' + seconds, reference: 'A-33', siteId, occurred: at(seconds), title: 'Example' },
  progression: {
    classifiedBy: { kind: 'INCIDENT_AUTHOR_KIND_AI' },
    response: [{ kind: 'police-called', at: at(40) }],
  },
  snapshot: { cameraId: 'cam', camera: 'North entrance', url, at: at(seconds) },
});

Deno.test('Only private, scoped provider snapshots enter the case. A call marker remains a call marker.', async () => {
  const { db, paths } = fixture();
  const real = globalThis.fetch;
  let reads = 0;
  try {
    globalThis.fetch = async (input, init) => {
      reads++;
      equal(new URL(String(input)).origin, 'https://storage.googleapis.com');
      equal(init?.redirect, 'error');
      return new Response(Uint8Array.from([255, 216, 255, ...new Array(700).fill(1)]));
    };
    const out = await gatherSources(db, q, caseId, async (path) => {
      equal(new URL(path, 'https://example.org').searchParams.get('siteId'), project);
      return {
        incidents: [
          incident(),
          incident(caseId),
          incident(project, 3700),
          incident(project, 45, 'https://other.invalid/p.jpg'),
        ],
      };
    });
    equal(out.alarms.length, 2);
    equal(out.alarms[0].by, 'AI');
    equal(out.alarms[0].actions, [{ kind: 'police', at: at(40) }]);
    equal(out.snapshots.length, 1);
    equal(paths.length, 1);
    equal(reads, 1);
    equal(paths[0].startsWith(caseId + '/events/'), true);
    equal(JSON.stringify(out).includes('signature='), false);
    equal(out.clips.length, 1);
    equal(out.routers[0].online, false);
    equal(out.gaps.some((m) => m.includes('photos could not')), true);
    const denied = await gatherSources(
      fixture([row], true).db,
      q,
      caseId,
      async () => ({ incidents: [incident()] }),
    );
    equal(denied.snapshots, []);
    equal(reads, 1);
  } finally {
    globalThis.fetch = real;
  }
});

Deno.test('Provider failures disclose the gap and preserve independent local evidence.', async () => {
  const { db } = fixture();
  const out = await gatherSources(db, q, caseId, async () => {
    throw Error('private detail');
  });
  equal(out.hold, null);
  equal(out.alarms, []);
  equal(out.motion.length, 1);
  equal(out.health.length, 1);
  equal(out.gaps.some((m) => m.includes('Watchful did not return')), true);
  equal(JSON.stringify(out).includes('private detail'), false);
});

Deno.test('Missing alert scope cannot be counted as a response at the requested property.', async () => {
  const { db } = fixture();
  const x = incident('');
  const out = await gatherSources(db, q, caseId, async () => ({ incidents: [x] }));
  equal(out.alarms, []);
  equal(out.snapshots, []);
  equal(out.gaps.length >= 2, true);
});

Deno.test('A Reconeyez photo must have the assigned camera ID and a verified archive digest.', async () => {
  const camera = { ...row, source: 'reconeyez', project: null };
  const { db, paths } = fixture([camera as any]);
  const bytes = new TextEncoder().encode(
    JSON.stringify({
      binary: [{ type: 'image/jpeg', data: btoa(String.fromCharCode(255, 216, 255) + 'X'.repeat(800)) }],
    }),
  );
  const sha256 = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    (v) => v.toString(16).padStart(2, '0'),
  ).join('');
  const packed = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  const marker = {
    version: 1,
    bucket: 'camera-event-archives',
    path: 'reconeyez/' + sha256 + '.json.gz',
    sha256,
    jsonBytes: bytes.length,
    storedBytes: packed.size,
  };
  const archive = {
    rpc: db.rpc,
    storage: {
      ...db.storage,
      from: (bucket: string) =>
        bucket === 'cos-investigations' ? db.storage.from(bucket) : {
          download: (path: string) => {
            equal(path, marker.path);
            return { data: packed };
          },
        },
    },
    from: (name: string) => {
      equal(name, 'camera_integration_events');
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        in() {
          return this;
        },
        gte() {
          return this;
        },
        lt() {
          return this;
        },
        not() {
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return {
            data: [{ id: 505, camera_device_id: 1, event_type: 'BA', observed_at: at() }, {
              id: 507,
              camera_device_id: 123,
              event_type: 'BA',
              observed_at: at(),
            }],
          };
        },
        maybeSingle() {
          return { data: { provider: 'reconeyez', cos_private_archive: marker } };
        },
      };
    },
  };
  const out = await gatherSources(archive, q, caseId);
  equal(out.snapshots.map((s) => s.ref), ['BA #505']);
  equal(paths.length, 1);
  marker.sha256 = '0'.repeat(64);
  marker.path = 'reconeyez/' + marker.sha256 + '.json.gz';
  const denied = await gatherSources(archive, q, caseId);
  equal(denied.snapshots, []);
  equal(paths.length, 1);
});

Deno.test('A site picked from the register ("Customer · Address") names exactly that location.', () => {
  const site = 'Example: Cedar Heights · 71 Cedar Road, Test, TX';
  equal(resolveSite([row, second, other], { ...q, site }).cameras.map((c) => c.id), [1, 2]);
  equal(resolveSite([row, second, other], { ...q, site, unit: 'UNIT 002' }).cameras.map((c) => c.id), [1, 2]);
  equal(resolveSite([row, second, other], { ...q, site, unit: 'UNIT 003' }).cameras, []);
});
