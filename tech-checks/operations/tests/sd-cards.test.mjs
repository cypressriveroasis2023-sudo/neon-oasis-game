// SD cards client (James, 11 Dec 2026): only well-formed rows reach the board.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSdReport, readSdCards} from '../src/sdCards.ts';
test('a report keeps known verdicts only', () => {
  const r = parseSdReport({day: '2026-12-10', counts: {red: 2}, cameras: [{unit: 'A', camera: 'A1', verdict: 'red', reason: 'x'}, {unit: 'B', camera: 'B1', verdict: 'purple'}]});
  assert.equal(r.cameras.length, 1);
  assert.deepEqual(r.counts, {red: 2, offline: 0, login: 0, amber: 0, green: 0, grey: 0, notChecked: 0, underWeek: 0});
  assert.equal(r.schedule, null);
  assert.equal(parseSdReport({day: 'yesterday'}), null);
});
test('a refused read hides the tab', async () => {
  assert.deepEqual(await readSdCards(async () => ({status: 403, json: async () => ({})}), 't'), {ok: false, status: 403});
  assert.deepEqual(await readSdCards(async () => ({status: 200}), null), {ok: false, status: 401});
});
test('offline cameras and the Watchful schedule come through', () => {
  const r = parseSdReport({day: '2026-12-10', counts: {offline: 3}, cameras: [{unit: 'A', camera: 'A1', verdict: 'offline', reason: 'Offline in the field'}],
    schedule: {counts: {gap: 1, extra: 0, match: 2, unlinked: 0}, cameras: [{unit: 'H', camera: 'H2', verdict: 'gap', gapMin: 60, gaps: ['Mon 5:00 AM to 6:00 AM', 7]}, {unit: 'X', camera: 'X1', verdict: 'match'}]}});
  assert.equal(r.cameras[0].verdict, 'offline');
  assert.equal(r.counts.offline, 3);
  assert.equal(r.schedule.cameras.length, 2);   // match rows come too, for the unit card
  assert.equal(r.schedule.cameras[1].verdict, 'match');
  assert.deepEqual(r.schedule.cameras[0].gaps, ['Mon 5:00 AM to 6:00 AM']);
});
