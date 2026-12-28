import test from 'node:test';
import assert from 'node:assert/strict';
import {unitAnswer, sameProblems} from '../../start-here/truck-check.js';
test('a zero in front never matters, and each unit says what to do', () => {
  const truck = {kinds: [{type: 'Solar Spotter', slot: '52', extras: []}, {type: 'Sniper', slot: null, extras: []}], fromIt: [], coming: [{type: 'Sniper', tag: '331', from: 'Josh'}]};
  assert.deepEqual(unitAnswer('Solar Spotter', '052', truck), {state: 'mine', tag: '52'});
  assert.equal(unitAnswer('Solar Spotter', '53', truck).state, 'missing');
  assert.equal(unitAnswer('Sniper', '331', truck).state, 'take');
  assert.equal(unitAnswer('Sniper', '332', truck, [{type: 'Sniper', tag: '332'}]).state, 'sign');
  assert.equal(unitAnswer('Sniper', '', truck).state, 'unknown');
});
test('Yes is held only for something missing or short', () => {
  const s = {units: [{type: 'Sniper', tag: '1'}], sims: ['89000001', '89000002', '89000003'], stock: {recon_battery_qty: 25, agm_12v_110ah_qty: 4, litime_12v_100ah_qty: 2, battery_12v_35ah_qty: 4}};
  assert.deepEqual(sameProblems(s), []);
  assert.equal(sameProblems({...s, units: [{type: 'Sniper', tag: null}], sims: ['', '', ''], stock: {}}).length, 6);
});
