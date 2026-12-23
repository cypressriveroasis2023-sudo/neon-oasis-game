// node --test tech-checks/supabase/functions/cos-camera-firmware/firmware_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from './firmware.ts';

test('progress codes', () => {
  assert.deepEqual(F.step(1037), { phase: 'downloading', percent: 37, text: 'Downloading the update' });
  assert.equal(F.step(2).phase, 'downloading');
  assert.equal(F.step(15).phase, 'downloading');
  assert.equal(F.step(0).phase, 'installing');
  assert.equal(F.step(4).phase, 'installed');
  assert.equal(F.step(16).phase, 'installed');
  assert.equal(F.step(9).phase, 'failed');
  assert.match(F.step(23).text, /no file/);
  assert.equal(F.step('x').phase, 'unknown');
  assert.equal(F.step(99).phase, 'unknown');
});
test('version dates', () => {
  assert.equal(F.stamp('GIPC-B6213.6.9.C00702.NB.260917'), '260917');
  assert.equal(F.newer('GIPC-B6213.6.9.C00702.NB.260917', 'GIPC-B6213.6.9.C00706.NB.261102'), true);
  assert.equal(F.newer('GIPC-B6213.6.9.C00706.NB.261102', 'GIPC-B6213.6.9.C00706.NB.261102'), false);
  assert.equal(F.newer('', 'x'), null);
});
test('failures say whether a fresh try can work', () => {
  assert.equal(F.step(5).retry, true);
  assert.equal(F.step(14).retry, true);
  assert.equal(F.step(18).retry, true);
  assert.equal(F.step(8).retry, false);
  assert.equal(F.step(23).retry, false);
  assert.equal(F.step(0).retry, undefined);
});
