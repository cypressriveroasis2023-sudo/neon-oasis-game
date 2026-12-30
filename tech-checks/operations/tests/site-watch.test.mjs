// Sites nobody is watching, on the Needs you list. Synthetic only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {needList} from '../src/needsYou.ts';
import {parseWatch, watchWhen, WATCH_FRESH_MS} from '../src/siteWatch.ts';
const now = Date.parse('2026-12-30T16:00:00Z');
const site = (o = {}) => ({key: 'a', name: 'Synthetic High School', units: ['Spotter 900'], state: 'bad', code: 'testmode', problem: 'In Watchful but in Test', todo: 'Put it back on Auto.', reason: '', changedBy: 'Synthetic Tech', changedAt: '2026-12-09T18:42:00Z', since: '2026-12-30T12:00:00Z', ...o});
const src = watch => ({board: {at: now, official: true, down: 0, issues: 0, unknown: 0, up: 1, downUnits: []}, holidays: {today: '2026-12-30', holidays: []}, cases: [], manager: undefined, fixHolds: 0, desk: {jobs: [], pos: []}, watch});
test('an unwatched site is first, says since when and who, and quiet sites stay quiet', () => {
  const l = needList(src({okAt: now, sites: [site(), site({key: 'b', state: 'ok'}), site({key: 'c', state: 'off'}), site({key: 'd', state: 'ask', code: 'missing', name: 'Synthetic Yard', changedAt: null, changedBy: ''})]}), now);
  assert.deepEqual(l.items.map(i => i.id), ['watch:a', 'watch:d']);
  assert.equal(l.items[0].title, 'Nobody is watching Synthetic High School');
  assert.match(l.items[0].detail, /In Watchful but in Test · Since Dec 9 \(20 days\), changed by Synthetic Tech · Spotter 900/);
  assert.equal(l.items[0].watch.ask, false); assert.equal(l.items[1].watch.ask, true);
});
test('unread or old is never "nobody is missing"', () => {
  assert.deepEqual(needList(src(null), now).unread, ['Site monitoring check']);
  assert.deepEqual(needList(src(undefined), now).unread, []);
  assert.match(needList(src({okAt: now - WATCH_FRESH_MS - 1, sites: [site({state: 'ok'})]}), now).unread[0], /over 20 hours old/);
  assert.equal(parseWatch({okAt: null, sites: []}), null);
  assert.equal(parseWatch({okAt: '2026-12-30T16:00:00Z', sites: []}), null);
});
test('with no log, it says when COS first saw it', () => assert.equal(watchWhen(site({changedAt: null}), now), 'COS first saw it Dec 30'));
