// node --import tsx --test tech-checks/supabase/functions/cos-camera-wall/watchful_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W0 from './watchful.ts';
const W = W0.camName ? W0 : W0.default;
const { camName, ownerOf, unitNo } = W;

test('Watchful camera names find their Sniper', () => {
  assert.equal(unitNo('SNIPER 2 347'), '347');
  assert.equal(unitNo('CAMV 008'), '008');
  assert.deepEqual(camName('328- Camera 1 (New)'), { no: '328', n: 1 });
  assert.deepEqual(camName('193 - Camera 2 (new)'), { no: '193', n: 2 });
  assert.deepEqual(camName('338 Camera 1 (new)'), { no: '338', n: 1 });
  assert.deepEqual(camName('Camera 2'), { no: '', n: 2 });
  assert.deepEqual(camName('8.0C-H5A-BO1-IR(4236812)'), { no: '', n: 0 });
  // two Snipers on one site: the number decides, and a camera of the other unit is not taken
  assert.equal(ownerOf('328- Camera 1 (New)', ['SNIPER 190', 'SNIPER 328']), 'SNIPER 328');
  assert.equal(ownerOf('312 - Camera 2 (new)', ['SNIPER 228', 'SNIPER 312']), 'SNIPER 312');
  assert.equal(ownerOf('999 - Camera 1', ['SNIPER 228', 'SNIPER 312']), null);
  // no number: only when the site has one Sniper or CAM V
  assert.equal(ownerOf('Camera 1', ['SNIPER 2 347']), 'SNIPER 2 347');
  assert.equal(ownerOf('Camera 1', ['SNIPER 190', 'SNIPER 328']), null);
});

test('a Watchful backup file name carries its camera and alarm time', () => {
  const { wfFile, wfName } = W;
  const name = wfName(619, 'D2ABC56A-1111-2222', 1, '2026-12-15T11:59:00Z');
  assert.equal(name, '619-d2abc56a-1-1797336340.jpg'.replace('1797336340', String(Date.parse('2026-12-15T11:59:00Z') / 1000)));
  assert.deepEqual(wfFile(name), { name, device: 619, cam: 'd2abc56a', n: 1, at: '2026-12-15T11:59:00.000Z' });
  assert.equal(wfFile('619-d2abc56a.jpg'), null);
  assert.equal(wfFile('state.json'), null);
});
