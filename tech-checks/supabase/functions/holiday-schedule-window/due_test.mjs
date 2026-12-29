import test from 'node:test';
import assert from 'node:assert/strict';
import * as cam from './due.ts';
import * as nvr from '../holiday-nvr-window/due.ts';
import { readFileSync } from 'node:fs';

const min = 60_000;
// Blazer Hartwood, Christmas 2026: own end 28 Dec 6:00 AM CT (12:00 UTC).
const start = Date.UTC(2026, 11, 24, 0, 0), end = Date.UTC(2026, 11, 28, 12, 0);

for (const [name, m] of [['camera writer', cam], ['recorder writer', nvr]]) {
  test(`${name}: the 24-hour switch and the put-back are never due together`, () => {
    for (let t = start - 60 * min; t <= end + 60 * min; t += min) {
      assert.ok(!(m.applyDue(t, start, end) && m.restoreDue(t, end)), new Date(t).toISOString());
    }
  });
  test(`${name}: the 24-hour switch runs from 30 min before the start until 30 min before the end`, () => {
    assert.equal(m.applyDue(start - 31 * min, start, end), false);
    assert.equal(m.applyDue(start - 30 * min, start, end), true);
    assert.equal(m.applyDue(end - 31 * min, start, end), true);
    // 5:37 AM CT on 28 Dec is when the old rule switched Blazer back to 24 hours; now it does not.
    assert.equal(m.applyDue(end - 23 * min, start, end), false);
    assert.equal(m.applyDue(end, start, end), false);
  });
  test(`${name}: the put-back is due from 30 min before the end, as before`, () => {
    assert.equal(m.restoreDue(end - 31 * min, end), false);
    assert.equal(m.restoreDue(end - 30 * min, end), true);
    assert.equal(m.restoreDue(end + 600 * min, end), true);
  });
}

test('both writers use the shared rule and no longer carry the old one', () => {
  for (const f of ['./index.ts', '../holiday-nvr-window/index.ts']) {
    const s = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.match(s, /from "\.\/due\.ts"/);
    assert.equal((s.match(/applyDue\(/g) ?? []).length, 2, f);
    assert.doesNotMatch(s, /now < centralMs\(e\.end\)|now < at\(e\.end\)/, f);
  }
  assert.equal(readFileSync(new URL('./due.ts', import.meta.url), 'utf8'), readFileSync(new URL('../holiday-nvr-window/due.ts', import.meta.url), 'utf8'));
});
