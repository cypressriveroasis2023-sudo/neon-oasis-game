// node --experimental-strip-types --test holiday-schedule-window/wfsource_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {useDaily, goodWeek, sourceOf, DAILY_MAX_AGE_MS} from './wfsource.ts';

const now = Date.parse('2027-01-03T15:00:00Z');
const week = (start) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), ['00:00:00-06:00:00', `${start}-23:59:59`]]));
const saved = () => new Map([['AGI Richey', {site_label: 'AGI Richey', armed_by_day: week('18:00:00'), captured_at: '2026-12-24T08:06:21Z'}],
  ['E-Z Bel', {site_label: 'E-Z Bel', armed_by_day: week('19:00:00')}]]);
const row = (site, over, read_at = '2027-01-03T06:59:06Z', armed = week('20:00:00')) => ({site_label: site, armed_by_day: armed, read_at, holiday_over: over});

test('a site whose holiday is over goes back to this morning\'s Watchful schedule', () => {
  const m = saved();
  assert.deepEqual(useDaily(m, [row('AGI Richey', true)], now), ['AGI Richey']);
  assert.deepEqual(m.get('AGI Richey').armed_by_day['1'], ['00:00:00-06:00:00', '20:00:00-23:59:59']);
  assert.equal(sourceOf(m.get('AGI Richey')), 'daily');
});

test('a holiday still running keeps the copy saved before it', () => {
  const m = saved();
  assert.deepEqual(useDaily(m, [row('E-Z Bel', false), row('E-Z Bel', null)], now), []);
  assert.deepEqual(m.get('E-Z Bel').armed_by_day['1'][1], '19:00:00-23:59:59');
  assert.equal(sourceOf(m.get('E-Z Bel')), 'saved');
});

test('an old, future or broken morning read keeps the saved copy', () => {
  const old = new Date(now - DAILY_MAX_AGE_MS - 1000).toISOString();
  const m = saved();
  assert.deepEqual(useDaily(m, [row('AGI Richey', true, old), row('AGI Richey', true, '2027-01-04T00:00:00Z'),
    row('AGI Richey', true, 'nonsense'), row('AGI Richey', true, undefined, {1: ['8pm to 6am']}),
    row('AGI Richey', true, undefined, {9: ['00:00:00-06:00:00']}), row('AGI Richey', true, undefined, [])], now), []);
  assert.equal(sourceOf(m.get('AGI Richey')), 'saved');
});

test('no answer (the database piece not there yet) changes nothing', () => {
  const m = saved();
  assert.deepEqual(useDaily(m, null, now), []);
  assert.deepEqual(useDaily(m, undefined, now), []);
  assert.deepEqual([...m.keys()], ['AGI Richey', 'E-Z Bel']);
});

test('a site with no saved copy can use the morning read once its holiday is over', () => {
  const m = new Map();
  assert.deepEqual(useDaily(m, [row('New site', true)], now), ['New site']);
  assert.equal(goodWeek(m.get('New site').armed_by_day), true);
});

test('both writers carry the same rule file', () => {
  const a = readFileSync(new URL('./wfsource.ts', import.meta.url), 'utf8');
  const b = readFileSync(new URL('../holiday-nvr-window/wfsource.ts', import.meta.url), 'utf8');
  assert.equal(a, b);
});
