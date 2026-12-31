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

test('Snipers and CAM Vs: one line per unit, cameras by port order, Watchful backups say so, no port shown', async () => {
  const {avigUnitList, avigCameras} = await import('./rules.ts');
  const u = {camera_device_id: 609, unit_key: 'SNIPER 318', placement: 'FIELD', customer: 'Rock Creek'};
  const pics = [
    {device: 609, unit: 'SNIPER 318', port: 1500, camera: 'Camera 2', at: '2026-12-31T17:00:00Z', url: 'https://x/2', skip: 'refused the login', src: 'direct'},
    {device: 609, unit: 'SNIPER 318', port: 1400, camera: 'Camera 1', at: '2026-12-31T17:05:00Z', url: 'https://x/1', skip: null, src: 'direct'},
    {device: 700, unit: 'CAMV 013', port: 0, camera: 'Camera 1', at: '2026-12-31T10:00:00Z', url: 'https://x/w', skip: null, src: 'watchful'}];
  assert.deepEqual(avigUnitList([u], pics), [{unit: 'SNIPER 318', customer: 'Rock Creek', placement: 'FIELD', cameras: 2, newest: '2026-12-31T17:05:00Z'}]);
  const cams = avigCameras(u, pics);
  assert.deepEqual(cams.map(c => c.camera), ['SNIPER 318 Camera 1', 'SNIPER 318 Camera 2']);
  assert.match(cams[1].why, /login/);
  assert.equal(JSON.stringify(cams).includes('1500'), false);
  const w = avigCameras({camera_device_id: 700, unit_key: 'CAMV 013', placement: 'FIELD', customer: ''}, pics);
  assert.equal(w[0].note, 'Last alarm picture from Watchful');
  assert.deepEqual(avigUnitList([{camera_device_id: 9, unit_key: 'SNIPER 1', placement: null, customer: null}], []), [{unit: 'SNIPER 1', customer: '', placement: '', cameras: 1, newest: null}]);
});
