import test from 'node:test';
import assert from 'node:assert/strict';
import {trackerLinks, trackerOutcome, trackerNeedSteps} from '../src/cosBoard/boardTrackers.ts';
import {parseTrackerRead, parseTrackerLinked} from '../src/fixList.ts';

const U = '9eef7ad6-c0b6-443a-bd09-fced09e39aec';
const ready = {productId: '2223245', unitNumber: 'Sniper 210', customer: 'A', unitId: U, trackerName: 'Sniper 210', deviceId: '545', checkStatus: 'online', verdict: 'link', need: null};
const off = {...ready, productId: '2223246', unitNumber: 'Sniper 323', deviceId: '546', checkStatus: 'offline'};
const needs = {...ready, productId: '2223247', unitNumber: 'Sniper 318', unitId: null, deviceId: null, verdict: 'needs', need: 'no_cos_unit'};

test('the press sends only the lines the server marked ready', () => {
  assert.deepEqual(trackerLinks([ready, needs, {...ready, productId: '9', deviceId: null}]), [{productId: '2223245', unitId: U, deviceId: '545'}]);
});

test('a link line without its unit or camera check is read as needing a look', () => {
  const r = parseTrackerRead({contract: 'COS_FIX_TRACKER_UNITS_V1', boardAt: 'x', items: [{...ready, unitId: 'not-a-uuid'}, ready, ready]});
  assert.equal(r.items.length, 1);
  const bad = parseTrackerRead({contract: 'COS_FIX_TRACKER_UNITS_V1', items: [{...ready, unitId: 'nope'}]});
  assert.equal(bad.items[0].verdict, 'needs');
  assert.throws(() => parseTrackerRead({contract: 'X', items: []}));
  assert.deepEqual(parseTrackerLinked({contract: 'COS_FIX_TRACKER_LINKED_V1', savedProductIds: ['1', 'x'], refused: [{productId: '2', unitNumber: 'S', need: 'name_differs'}]}),
    {saved: 1, savedProductIds: ['1'], refused: [{productId: '2', unitNumber: 'S', need: 'name_differs'}]});
});

test('the answer says what got fixed, what waits for the board and what still needs James', () => {
  const after = [{...ready, verdict: 'needs', need: 'already_linked'}, needs];
  const t = trackerOutcome(2, 2, [ready, off, needs], after);
  assert.match(t, /^Linked 2 of 2\./);
  assert.match(t, /1 are off the unknown list/);
  assert.match(t, /1 show on the board after its next run/);
  assert.match(t, /1 have their cameras off/);
  assert.match(t, /1 still need you/);
  assert.match(trackerOutcome(0, 0, [needs], [needs]), /Nothing here can be fixed with the button/);
});

test('every reason has plain steps that end in what to do', () => {
  for (const need of ['no_check', 'no_cos_unit', 'name_differs', 'tracker_mhelp_disagree', 'many_units', 'no_tracker_ip', 'device_taken', 'placement_held', 'has_identity', 'not_tracker_unit', 'already_linked', 'something_new']) {
    const s = trackerNeedSteps({need, unitNumber: 'SNIPER 317 ES', trackerName: 'Sniper 317', customer: 'AT&T'});
    assert.equal(s.length, 2, need);
    assert.ok(s.every(x => x.length > 10), need);
  }
  assert.match(trackerNeedSteps({need: 'name_differs', unitNumber: 'SNIPER 317 ES', trackerName: 'Sniper 317', customer: ''})[1], /Rename/);
});
