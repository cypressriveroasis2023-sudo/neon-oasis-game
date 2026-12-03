import test from 'node:test';
import assert from 'node:assert/strict';
import {cosTime} from '../src/cosTime.ts';
const now = Date.parse('2026-12-03T22:00:00Z'); // Thu 4:00 PM Central
test('one COS time format: weekday within six days, month and day before that, Central time', () => {
  assert.equal(cosTime('2026-12-03T15:03:00Z', 'x', now), 'Thu 9:03 AM');
  assert.equal(cosTime('2026-11-25T15:03:00Z', 'x', now), 'Nov 25, 9:03 AM');
  assert.equal(cosTime(null, 'Not recorded', now), 'Not recorded');
  assert.equal(cosTime('not a date', 'Not recorded', now), 'Not recorded');
});
