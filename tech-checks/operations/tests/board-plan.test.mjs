// Run: node --import tsx --test tech-checks/operations/tests/board-plan.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {downPlan, planLine} from '../src/cosBoard/boardPlan.ts';

const base = {router: '', lowBattery: null, nightDrops: 0, siteMatesDown: 0};

/* James, 12 Dec 2026: all 11 units down had their router off too, so none was a camera job, and the board did not say so. */
test('a down unit says what it most likely needs and what to bring', () => {
  const off = downPlan({...base, router: 'off'});
  assert.equal(off.likely, 'Likely power, SIM or signal: the router is off too.');
  assert.match(off.next, /A camera will not fix this\.$/);
  const on = downPlan({...base, router: 'on'});
  assert.equal(on.likely, 'Likely behind the router: it is on, the cameras are not.');
  assert.match(on.next, /^Bring a spare camera/);
  assert.deepEqual(downPlan(base), {likely: 'No router reading to narrow it down.', next: 'Start with site power.'});
  // Neighbours down at the same site point at site power even with no router reading.
  assert.equal(downPlan({...base, siteMatesDown: 1}).likely, 'Likely site power: 1 more unit down at this site (no router reading).');
});

test('two units down at one site with the router off is site power, and says how many', () => {
  assert.equal(downPlan({...base, router: 'off', siteMatesDown: 1}).likely, 'Likely site power: router off too, and 1 more unit down at this site.');
  assert.equal(downPlan({...base, router: 'off', siteMatesDown: 2}).likely, 'Likely site power: router off too, and 2 more units down at this site.');
  // A router that is still on is not a site power job, however many neighbours are down.
  assert.match(downPlan({...base, router: 'on', siteMatesDown: 3}).likely, /^Likely behind the router/);
});

test('a low battery or a router that drops at night is a power job first', () => {
  assert.equal(downPlan({...base, router: 'off', lowBattery: 12, siteMatesDown: 2}).likely, 'Likely out of power: battery at 12%.');
  assert.equal(downPlan({...base, router: 'off', nightDrops: 3}).likely, 'Likely power: router off too, and it dropped overnight on 3 of the last 7 days.');
  assert.match(downPlan({...base, router: 'off', nightDrops: 1}).likely, /^Likely power, SIM or signal/);
});

test('every line is a likelihood, never a verdict, and reads as one sentence pair', () => {
  for (const router of ['on', 'off']) assert.match(downPlan({...base, router}).likely, /^Likely /);
  assert.equal(planLine({likely: 'Likely x.', next: 'Bring y.'}), 'Likely x. Bring y.');
});
