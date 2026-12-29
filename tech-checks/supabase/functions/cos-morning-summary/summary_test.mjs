import test from 'node:test';
import assert from 'node:assert/strict';
import { centralDay, centralHour, message } from './summary.ts';

test('6:45 Central in winter and summer', () => {
  assert.equal(centralHour(new Date('2026-12-30T12:45:00Z')), 6);
  assert.equal(centralHour(new Date('2026-07-01T11:45:00Z')), 6);
  assert.equal(centralDay(new Date('2026-12-30T12:45:00Z')), '2026-12-30');
});

test('lists what is down, and says so when nothing is', () => {
  const row = { unit: 'SPOTTER 269', cameras: 1, since: '2026-12-29T19:00:00Z', router: 'offline' };
  const m = message({ down: [row], older: [] }, new Date('2026-12-30T12:45:00Z'));
  assert.equal(m.title, 'COS morning: 1 unit down');
  assert.match(m.text, /- SPOTTER 269: 1 camera, since Dec 29, 1:00 PM, router offline/);
  assert.equal(message({ down: [], older: [] }, new Date()).title, 'COS morning: nothing down');
});
