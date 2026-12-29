import test from 'node:test';
import assert from 'node:assert/strict';
import {parseUpdown, spells, span} from '../src/unitUpdown.ts';

const H = 3600e3, now = Date.UTC(2026, 11, 29, 18), since = now - 30 * 24 * H;
const cam = (before, changes, first = since - H) => ({id: 1, name: 'x', first, before, changes: changes.map(([state, h]) => ({state, at: now - h * H}))});

test('down spells, state now and total', () => {
  const s = spells(cam('up', [['down', 50], ['up', 47], ['down', 5]]), since, now);
  assert.equal(s.down.length, 2); assert.equal(s.now, 'down'); assert.equal(s.downMs, 8 * H);
  assert.equal(s.down[1].to, null);
});
test('down before the window counts from the window start only, marked open', () => {
  const s = spells(cam('down', [['up', 10]]), since, now);
  assert.equal(s.down.length, 1); assert.equal(s.down[0].open, true); assert.equal(s.down[0].from, since); assert.equal(s.now, 'up');
});
test('repeated states are not new spells; no record is not up', () => {
  assert.equal(spells(cam('up', [['up', 20], ['down', 10], ['down', 9], ['up', 1]]), since, now).down.length, 1);
  const none = spells({id: 2, name: 'y', first: null, before: null, changes: []}, since, now);
  assert.deepEqual([none.now, none.known, none.down.length], [null, null, 0]);
});
test('spans and parsing', () => {
  assert.equal(span(45 * 60e3), '45 min'); assert.equal(span(130 * 60e3), '2 h 10 min'); assert.equal(span((3 * 24 + 4) * H), '3 days 4 h'); assert.equal(span(24 * H), '1 day');
  const p = parseUpdown({since: new Date(since).toISOString(), cameras: [{id: 1, name: 'C', first: null, before: 'sideways', changes: [{state: 'up', at: 'bad'}, {state: 'down', at: new Date(now).toISOString()}]}]});
  assert.equal(p.cameras[0].before, null); assert.equal(p.cameras[0].changes.length, 1);
  assert.equal(parseUpdown({cameras: []}), null);
});
