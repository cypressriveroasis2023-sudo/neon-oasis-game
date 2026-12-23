// node --test evidence_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertIdentity, channels, recordPage, storage } from './evidence.ts';

const ok = Data => ({ http: 200, json: { ResponseCode: 0, Data } });
const disk = { Status: '3', TotalCapacity: '953869', RemainCapacity: 0 };
const normal = { Begin: 90, End: 160, RecordType: 1 };
const page = data => recordPage(ok(data), 100, 200, false);

test('only a nonempty exact serial match permits attribution', () => {
  const reply = ok({ SerialNumber: ' 001Ab ' });
  assertIdentity(reply, '001Ab');
  for (const serial of [null, '', '   ', '001AB', '1Ab', '001Abc']) {
    assert.throws(() => assertIdentity(reply, serial), /serial/);
  }
  assert.throws(() => assertIdentity(ok({}), '001Ab'), /serial/);
  assert.throws(() => assertIdentity(ok({ SerialNumber: 'private' }), 'other'),
    e => /mismatch/.test(e.message) && !/private|other/.test(e.message));
});

test('HTTP and device errors cannot be interpreted as successful reads, even with plausible data', () => {
  const Data = { SerialNumber: 'id', DeviceInfos: [{ ID: 1, SerialNumber: 'id' }], SDNum: 0, Total: 0 };
  for (const bad of [
    { ...ok(Data), http: 401 }, { ...ok(Data), http: 503 }, { http: 200, json: null },
    { http: 200, json: { Data, ResponseCode: 12, ResponseString: 'private' } },
    { http: 200, json: { Data, ResponseCode: null } }, ok(null), ok([]),
  ]) {
    for (const run of [() => assertIdentity(bad, 'id'), () => storage(bad, false), () => channels(bad),
      () => recordPage(bad, 100, 200, false)]) {
      assert.throws(run, e => !e.message.includes('private'));
    }
  }
});

test('a normal full card has zero free space, distinct from missing capacity information', () => {
  assert.deepEqual(storage(ok({ SDNum: '1', SDList: [disk] }), false),
    { sd_num: 1, sd_status: 3, total_mb: 953869, free_mb: 0 });
  assert.deepEqual(storage(ok({ SDList: [{ Status: 5 }] }), false),
    { sd_num: 1, sd_status: 5, total_mb: null, free_mb: null });
});

test('drive totals include all disks and retain warnings from secondary drives', () => {
  const drive = { Status: 4, TotalCapacity: 10000, RemainCapacity: 25 };
  assert.deepEqual(storage(ok({ LocalHDDNum: 2, LocalHDDList: [disk, drive] }), true),
    { sd_num: 2, sd_status: 4, total_mb: 963869, free_mb: 25 });
});

test('only an explicit empty storage list or zero count establishes absence', () => {
  assert.equal(storage(ok({ SDNum: 0 }), false).sd_num, 0);
  assert.equal(storage(ok({ LocalHDDList: [] }), true).sd_num, 0);
  for (const d of [{}, { SDNum: null }, { SDList: 'none' }, { SDNum: 1 }, { SDNum: 0, SDList: [disk] },
    { SDNum: -1, SDList: [] }, { SDList: [null] }, { SDList: [{}] }, { SDList: [{ Status: 3 }] },
    { SDList: [{ ...disk, TotalCapacity: 0 }] }, { SDList: [{ ...disk, RemainCapacity: 1000000 }] },
    { SDList: [{ ...disk, Status: false }] }, { SDList: [{ ...disk, TotalCapacity: '10.5' }] }]) {
    assert.throws(() => storage(ok(d), false), /Storage/);
  }
  assert.throws(() => storage(ok({ SDNum: 0 }), true), /Storage/);
});

test('the recorder lists assigned channels once and skips empty slots', () => {
  const active = { ID: '1', SerialNumber: 'one' };
  assert.deepEqual(channels(ok({ DeviceInfos: [active, { ID: 2, SerialNumber: '' }, { ID: 3, SerialNumber: 'three' }] })), [1, 3]);
  assert.deepEqual(channels(ok({ DeviceInfos: [] })), []);
  for (const list of [undefined, [null], [{}], [active, active], [{ ...active, ID: 0 }],
    [{ ...active, ID: 33 }], [{ ...active, ID: '2.5' }]]) {
    assert.throws(() => channels(ok({ DeviceInfos: list })), /channel/);
  }
});

test('explicit empty index is distinct from unavailable or malformed evidence', () => {
  for (const d of [{ Total: 0 }, { Nums: '0' }, { RecordInfos: [] }]) {
    assert.deepEqual(page(d), { partial: false, segments: [] });
  }
  for (const d of [{}, { Total: null }, { Total: '' }, { Nums: false }, { Total: 2 },
    { Total: 0, RecordInfos: [normal] }, { RecordInfos: {} }, { Total: -1, RecordInfos: [] }]) {
    assert.throws(() => page(d), /index/);
  }
});

test('camera and recorder truncation are detected before clipping', () => {
  for (const counts of [{ Total: 3 }, { Nums: '3' }, { Total: 3, Nums: 1 }]) {
    assert.equal(page({ ...counts, RecordInfos: [normal] }).partial, true);
  }
  assert.equal(page({ Total: 1, RecordInfos: [{ Begin: 200, End: 220 }] }).partial, false);
});

test('intervals clip to each query and camera events and recorder motion flags remain distinct', () => {
  const result = page({ Total: 3, RecordInfos: [normal, { Begin: '150', End: 210, RecordType: 2 }, { Begin: 200, End: 220 }] });
  assert.deepEqual(result, { partial: false, segments: [
    { b: 100, e: 160, motion: false }, { b: 150, e: 200, motion: true },
  ] });
  const rec = recordPage(ok({ Nums: 2, RecordInfos: [{ ...normal, RecordType: 128 }, { ...normal, RecordType: 132 }] }), 100, 200, true);
  assert.deepEqual(rec.segments.map(s => s.motion), [false, true]);
});

test('one corrupt or unrelated interval invalidates the page', () => {
  for (const item of [null, {}, { Begin: 110, End: 90 }, { Begin: 0, End: 200 }, { Begin: 100, End: 100 },
    { Begin: 250, End: 300 }, { Begin: 10, End: 20 }, { ...normal, End: 120.5 }, { ...normal, End: Infinity }]) {
    assert.throws(() => page({ RecordInfos: [normal, item] }), /index/);
  }
});
