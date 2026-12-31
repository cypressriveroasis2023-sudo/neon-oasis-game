import test from 'node:test'; import assert from 'node:assert/strict';
import { wepHealthRow } from './wepSweep.ts';
const now = Date.parse('2026-12-31T18:40:00Z');
test('all connected and recording', () => {
  const r = wepHealthRow(200, { ok: true, recorder: 'GOOD', cameras: [
    { name: 'C1', state: 'CONNECTED', active: true, recordedTo: '2026-12-31T18:39:00Z' },
    { name: 'C2', state: 'CONNECTED', active: true, recordedTo: '2026-12-31T18:38:00Z' }] }, now);
  assert.deepEqual([r.ok, r.total, r.up, r.recording, r.recorder], [true, 2, 2, 2, 'GOOD']);
});
test('one disconnected, one old recording', () => {
  const r = wepHealthRow(200, { ok: true, cameras: [
    { name: 'C1', state: 'CONNECTED', active: true, recordedTo: '2026-12-31T18:39:00Z' },
    { name: 'C2', state: 'DISCONNECTED', active: true, recordedTo: '2026-12-31T10:00:00Z' }] }, now);
  assert.deepEqual([r.total, r.up, r.recording], [2, 1, 1]);
});
test('refused sign-in keeps the reason and no cameras', () => {
  const r = wepHealthRow(502, { ok: false, error: 'The recorder refused the saved Avigilon sign-in.' }, now);
  assert.equal(r.ok, false); assert.equal(r.total, 0); assert.match(r.error, /refused/);
});
