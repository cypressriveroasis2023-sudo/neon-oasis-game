// Video wall client (James, 11 Dec 2026): only Tech Check camera-wall links reach the board.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWall, readWall, snapWall} from '../src/cameraWall.ts';
const good = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/415.mp4?token=t';
test('a wall row keeps only a camera-wall link', () => {
  const rows = parseWall({cameras: [{id: 415, unit: 'SOLARSPOTTER 030', camera: 'SS030_4', ok: true, url: good}, {id: 2, unit: 'X', camera: 'Y', url: 'https://evil.example/a.mp4'}, {id: 'x'}]});
  assert.equal(rows.length, 2);
  assert.equal(rows[0].url, good);
  assert.equal(rows[1].url, null);
  assert.equal(parseWall({}), null);
});
test('read and snap', async () => {
  assert.deepEqual(await readWall(async () => ({status: 403, json: async () => ({})}), 't'), {ok: false, status: 403});
  assert.deepEqual(await snapWall(415, async () => ({status: 200, json: async () => ({url: good, takenAt: '2026-12-11T21:00:00Z'})}), 't'), {ok: true, url: good, takenAt: '2026-12-11T21:00:00Z'});
  assert.equal((await snapWall(415, async () => ({status: 502, json: async () => ({error: 'No picture: camera did not answer.'})}), 't')).error, 'No picture: camera did not answer.');
});

// James, 14 Dec 2026 ("I Need this video wall to work all the time"): the newest JPEG any device made is kept for a tile
// to show while the current picture is made; only Tech Check's own camera-wall links pass.
test('parseWall keeps the last kept JPEG and its time, and drops foreign links', () => {
  const good = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/thumbs/98-1797305000.jpg?token=t';
  const [a, b] = parseWall({cameras: [
    {id: 98, unit: 'HELIOS 001', camera: 'Helios 001 / Cam 001', ok: true, lastThumb: good, lastThumbAt: '2026-12-15T02:56:00.000Z'},
    {id: 97, unit: 'HELIOS 001', camera: 'Helios 001 / Cam 002', ok: true, lastThumb: 'https://evil.example/x.jpg', lastThumbAt: 5}]});
  assert.equal(a.lastThumb, good);
  assert.equal(a.lastThumbAt, '2026-12-15T02:56:00.000Z');
  assert.equal(b.lastThumb, null);
  assert.equal(b.lastThumbAt, null);
});

// James, 15 Dec 2026 ("make a work around to get it"): Sniper and CAM V cameras' still pictures; only camera-wall links pass.
test('readAvigs keeps each camera and drops foreign links', async () => {
  const {readAvigs} = await import('../src/cameraWall.ts');
  const ok = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/avigilon/648-1400.jpg?token=t';
  const r = await readAvigs(async () => ({status: 200, json: async () => ({avigs: [
    {device: 648, unit: 'CAMV 008', port: 1400, camera: 'Camera 1', at: '2026-12-15T15:00:00Z', url: ok, skip: null},
    {device: 648, unit: 'CAMV 008', port: 1500, camera: 'Camera 2', at: '2026-12-15T15:00:00Z', url: 'https://evil.example/x.jpg'},
    {device: 'x', unit: 'CAMV 008', port: 1600}]})}), 't');
  assert.equal(r.ok, true);
  assert.equal(r.data.length, 2);
  assert.equal(r.data[0].url, ok);
  assert.equal(r.data[1].url, null);
  assert.deepEqual(await readAvigs(async () => ({status: 403, json: async () => ({})}), 't'), {ok: false, status: 403});
});
