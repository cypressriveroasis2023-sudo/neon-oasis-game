// The card's Holiday schedule words (src/cosBoard/boardHoliday.ts) and the client's reading of the server's answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {holidayWords, holidayCamera} from '../src/cosBoard/boardHoliday.ts';
import {parseHoliday} from '../src/unitHoliday.ts';

const wire = (over = {}) => ({label: 'x', name: 'Christmas and New Year', state: 'on', choice_text: 'Closed for Christmas', site: 'Atlas',
  windows: [{name: 'Christmas', start: '2026-12-24T18:00:00', end: '2026-12-26T07:00:00', start_at: '2026-12-25T00:00:00.000Z', end_at: '2026-12-26T13:00:00.000Z', now: true, done: false}],
  current: 0, next: null, cameras: [{id: 1, name: 'Cam 1', on: true, verified: true, checked_at: '2026-12-24T18:07:00Z'}], paused: true, hold_note: 'held', ...over});

test('the answer is read defensively', () => {
  assert.equal(parseHoliday(null), null); assert.equal(parseHoliday({state: 'odd', windows: []}), null);
  const x = parseHoliday(wire({current: 5}));
  assert.equal(x.current, null); assert.equal(x.cameras[0].on, true); assert.equal(x.holdNote, 'held');
});

test('each state reads in plain words', () => {
  const on = holidayWords(parseHoliday(wire()));
  assert.equal(on.title, 'On the Christmas and New Year holiday schedule'); assert.equal(on.tag.text, '24 hours now');
  assert.ok(on.lines.some(l => /Goes back to its normal hours Sat, Dec 26, 7:00 AM/.test(l.text)));
  assert.ok(on.lines.some(l => /Match Watchful leaves these cameras alone/.test(l.text)));
  const due = holidayWords(parseHoliday(wire({state: 'due'})));
  assert.equal(due.tone, 'bad'); assert.equal(due.tag.text, 'Not switched');
  const late = holidayWords(parseHoliday(wire({state: 'late', current: null, paused: false, windows: [{...wire().windows[0], now: false, done: true}]})));
  assert.match(late.lines.map(l => l.text).join(' '), /Put back to normal now/);
  const soon = holidayWords(parseHoliday(wire({state: 'soon', current: null, next: 0, paused: false, windows: [{...wire().windows[0], now: false}]})));
  assert.equal(soon.title, 'Christmas holiday schedule starts Thu, Dec 24, 6:00 PM');
  const hand = holidayWords(parseHoliday(wire({state: 'hand', hand: true, cameras: []})));
  assert.match(hand.lines.map(l => l.text).join(' '), /IT sets these cameras to 24 hours by hand/);
  assert.ok(!hand.lines.some(l => /Match Watchful/.test(l.text)));
});

test('a camera line says 24 hours, back, or why it was not switched', () => {
  assert.match(holidayCamera({on: true, verified: true, checkedAt: '2026-12-24T18:07:00Z'}, 'on').text, /^24 hours · checked Dec 24, 12:07 PM$/);
  assert.equal(holidayCamera({on: false, backAt: '2026-12-26T13:05:00Z'}, 'between').text, 'Normal hours · back Dec 26, 7:05 AM');
  const no = holidayCamera({on: false, last: {outcome: 'held', detail: 'camera refused the sign-in'}}, 'due');
  assert.equal(no.text, 'Not switched yet'); assert.equal(no.why, 'camera refused the sign-in');
});
