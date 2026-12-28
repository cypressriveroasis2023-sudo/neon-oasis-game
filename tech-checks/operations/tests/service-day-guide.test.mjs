import test from 'node:test';
import assert from 'node:assert/strict';
import {todayPlan, STEP_HELP, WALKTHROUGH} from '../../start-here/today.js';

test('the day guide offers the first check not done, in order', () => {
  let p = todayPlan({inspect: 'todo', inventory: 'todo', count: false});
  assert.deepEqual(p.steps.map(s => s.key), ['inspect', 'inventory']);
  assert.equal(p.next.key, 'inspect'); assert.equal(p.allDone, false);
  p = todayPlan({inspect: 'done', inventory: 'todo', count: false});
  assert.equal(p.next.key, 'inventory');
  p = todayPlan({inspect: 'done', inventory: 'done', count: false});
  assert.equal(p.next, null); assert.equal(p.allDone, true);
});

test('a truck count that is due comes first', () => {
  const p = todayPlan({inspect: 'todo', inventory: 'todo', count: true});
  assert.deepEqual(p.steps.map(s => s.key), ['count', 'inspect', 'inventory']);
  assert.equal(p.next.key, 'count');
});

test('nothing is offered while an earlier check is still loading, and never called done', () => {
  let p = todayPlan({inspect: 'unknown', inventory: 'todo', count: false});
  assert.equal(p.next, null); assert.equal(p.allDone, false); assert.equal(p.known, false);
  p = todayPlan({inspect: 'done', inventory: 'unknown', count: false});
  assert.equal(p.next, null); assert.equal(p.allDone, false);
});

test('every step has plain help, and the walkthrough says the same words', () => {
  for (const key of ['count', 'inspect', 'inventory']) assert.ok(STEP_HELP[key].length >= 2);
  assert.equal(WALKTHROUGH.length, 4);
  assert.deepEqual(WALKTHROUGH[1].lines, STEP_HELP.inspect);
  assert.deepEqual(WALKTHROUGH[2].lines, STEP_HELP.inventory);
  const words = JSON.stringify([STEP_HELP, WALKTHROUGH]);
  assert.doesNotMatch(words, /\p{Extended_Pictographic}/u);
});

test('each step screen says three short lines and one button', async () => {
  const {STEP_TEXT} = await import('../../start-here/today.js');
  for (const key of ['count', 'inspect', 'inventory']) {
    const t = STEP_TEXT[key];
    assert.equal(t.lines.length, 3);
    for (const line of t.lines) assert.ok(line.length <= 45, key + ': ' + line);
    assert.ok(t.title && t.go && t.icon);
  }
});

test('what IT sent is signed for before anything else, and only while the day is not done', () => {
  let p = todayPlan({inspect: 'done', inventory: 'todo', count: true, sign: 2});
  assert.deepEqual(p.steps.map(s => s.key), ['sign', 'count', 'inspect', 'inventory']); assert.equal(p.next.key, 'sign');
  p = todayPlan({inspect: 'done', inventory: 'todo', count: true, sign: 0}); assert.equal(p.next.key, 'count');
  p = todayPlan({inspect: 'todo', inventory: 'todo', count: false, sign: 'unknown'}); assert.equal(p.next, null); assert.equal(p.known, false);
  p = todayPlan({inspect: 'done', inventory: 'done', count: false, sign: 1}); assert.equal(p.allDone, true);
});
