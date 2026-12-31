import test from 'node:test'; import assert from 'node:assert/strict';
import {readAsk, sameUnit, unitList, plainError} from './rules.ts';
test('only known asks, a sane unit name', () => {
  assert.equal(readAsk({action: 'shelf'}), null); // no shelf for Service (James, 31 Dec 2026: "no shelf")
  assert.deepEqual(readAsk({action: 'pictures', unit: ' SPOTTER 247 '}), {action: 'pictures', unit: 'SPOTTER 247'});
  assert.equal(readAsk({action: 'pictures', unit: 'x'}), null);
  assert.equal(readAsk({action: 'set', unit: 'SPOTTER 247'}), null);
  assert.equal(readAsk({action: 'unit', unit: "a'; drop"}), null);
});
test('unit names match on letters and digits', () => { assert.ok(sameUnit('Solar Spotter 009', 'SOLARSPOTTER009')); assert.ok(!sameUnit('SPOTTER 24', 'SPOTTER 247')); });
test('one line per unit, numbers in order', () => {
  const r = (u, id, t) => ({camera_device_id: id, unit_key: u, camera: 'c', placement: 'FIELD', customer: 'A', taken_at: t, tried_at: t, ok: true, error: null});
  const l = unitList([r('SPOTTER 10', 1, '2026-12-31T10:00:00Z'), r('SPOTTER 9', 2, null), r('SPOTTER 10', 3, '2026-12-31T11:00:00Z')]);
  assert.deepEqual(l.map(x => [x.unit, x.cameras, x.newest]), [['SPOTTER 9', 1, null], ['SPOTTER 10', 2, '2026-12-31T11:00:00Z']]);
});
test('errors in plain words, never the raw text', () => {
  assert.match(plainError('camera refused COS\u2019s password'), /login/);
  assert.match(plainError('camera did not answer'), /did not answer/);
  assert.equal(plainError(null), '');
});
