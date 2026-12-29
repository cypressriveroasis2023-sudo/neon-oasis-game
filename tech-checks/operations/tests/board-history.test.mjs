// Up / down history on the board (boardHistory.ts): a unit's drops are its cameras' outages merged where they overlap,
// counts cover 7 and 30 days, a closed-for-no-reading outage is never called back up, and a unit with 3 drops in 7 days
// keeps dropping.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHistory, unitDrops, unitHistory, historyLine, span} from '../src/cosBoard/boardHistory.ts';

const NOW = Date.parse('2026-12-29T12:00:00Z'), H = 36e5, D = 864e5;
const iso = t => new Date(t).toISOString();
const o = (unit, camera, down, up, how = up ? 'back_up' : null, before = false) => ({unit, camera, name: unit + ' cam ' + camera, source: 'camera', down: iso(down), seen: iso(down + 120000), up: up ? iso(up) : null, how, before});

test('parseHistory groups outages by unit, letters and digits only, and refuses a bad answer', () => {
  assert.equal(parseHistory(null), null);
  assert.equal(parseHistory({outages: 'x'}), null);
  const h = parseHistory({since: iso(NOW - 2 * D), at: iso(NOW), days: 30, outages: [o('SPOTTER 900', 1, NOW - H, NOW), o('SOLARSPOTTER 004', 2, NOW - 2 * H, null), {unit: '', down: iso(NOW)}]});
  assert.equal(h.byUnit.size, 2);
  assert.ok(h.byUnit.has('SPOTTER900') && h.byUnit.has('SOLARSPOTTER004'));
  assert.equal(h.since, NOW - 2 * D);
});

test('cameras going down together are one drop; an open outage runs to now', () => {
  const h = parseHistory({outages: [o('S', 1, NOW - 5 * H, NOW - 3 * H), o('S', 2, NOW - 4 * H, NOW - 2 * H), o('S', 1, NOW - H, null)]});
  const d = unitDrops(h.byUnit.get('S'), NOW);
  assert.equal(d.length, 2);
  assert.deepEqual(d[1], {down: NOW - 5 * H, up: NOW - 2 * H, open: false, lost: false, before: false, cameras: 2});
  assert.equal(d[0].open, true); assert.equal(d[0].up, NOW);
});

test('counts, time down and keeps dropping', () => {
  const list = parseHistory({outages: [o('S', 1, NOW - 1 * D, NOW - 1 * D + H), o('S', 1, NOW - 2 * D, NOW - 2 * D + H), o('S', 1, NOW - 3 * D, NOW - 3 * D + 2 * H),
    o('S', 1, NOW - 20 * D, NOW - 20 * D + H), o('S', 1, NOW - 40 * D, NOW - 40 * D + H)]}).byUnit.get('S');
  const hx = unitHistory(list, NOW);
  assert.equal(hx.drops7, 3); assert.equal(hx.drops30, 4); assert.equal(hx.repeat, true);
  assert.equal(hx.downMs30, 5 * H);
  assert.equal(historyLine(hx), '3 drops in 7 days · 4 in 30 days · down 5 h in all');
  assert.equal(historyLine(unitHistory([], NOW)), 'No drops in 30 days');
  assert.equal(historyLine(unitHistory(parseHistory({outages: [o('S', 1, NOW - 10 * D, NOW - 10 * D + 30 * 60000)]}).byUnit.get('S'), NOW)), '1 drop in 30 days · down 30 min in all');
});

test('an outage closed for lack of readings is not back up, and one COS saw start late says so', () => {
  const d = unitDrops(parseHistory({outages: [o('S', 1, NOW - 30 * H, NOW - 25 * H, 'no_reading', true)]}).byUnit.get('S'), NOW)[0];
  assert.equal(d.lost, true); assert.equal(d.before, true); assert.equal(d.open, false);
});

test('span reads like a person', () => {
  assert.equal(span(45 * 60000), '45 min'); assert.equal(span(3 * H + 20 * 60000), '3 h 20 min'); assert.equal(span(52 * H), '2 days 4 h');
});
