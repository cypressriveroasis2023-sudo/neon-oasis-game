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
