import test from 'node:test';
import assert from 'node:assert/strict';
import {itPlan, itText, IT_WALKTHROUGH, IT_COPY} from '../../start-here/today.js';

// James, 27 Dec 2026: the step guide for IT too. IT's day is what waits on them.
test('IT: nothing offered until the counts are read', () => {
  const p = itPlan({known: false});
  assert.equal(p.known, false); assert.equal(p.next, null); assert.equal(p.allDone, false);
});
test('IT: returns first, then handoffs, then today\u2019s jobs', () => {
  let p = itPlan({known: true, returns: 2, awaiting: 1});
  assert.equal(p.next.key, 'returns');
  assert.equal(p.text.returns.lines[0], '2 units came back from Service.');
  p = itPlan({known: true, returns: 0, awaiting: 1});
  assert.equal(p.next.key, 'handoffs');
  p = itPlan({known: true, returns: 0, awaiting: 1, handoffsSeen: true});
  assert.equal(p.next.key, 'jobs');
  p = itPlan({known: true, returns: 0, awaiting: 0, review: 0, jobsSeen: true});
  assert.equal(p.allDone, true);
  assert.equal(p.copy, IT_COPY);
});
test('IT: a unit brought back later in the day opens returns again', () => {
  const p = itPlan({known: true, returns: 1, handoffsSeen: true, jobsSeen: true});
  assert.equal(p.allDone, false); assert.equal(p.next.key, 'returns');
});
test('IT: every step and page is short and plain', () => {
  for (const t of Object.values(itText({returns: 12, awaiting: 3, review: 2}))) {
    assert.equal(t.lines.length, 3);
    for (const l of t.lines) assert.ok(l.length <= 45, l);
  }
  assert.equal(IT_WALKTHROUGH.length, 4);
  assert.doesNotMatch(JSON.stringify(IT_WALKTHROUGH), /\p{Extended_Pictographic}/u);
});
