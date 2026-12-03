import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSpeakers, readSpeakers, SPEAKER_PORT} from '../src/heliosSpeakers.ts';

test('the speaker check answer is read strictly: Helios units only, a real IP, a time and a yes/no', () => {
  const list = parseSpeakers({speakers: [
    {unit: 'HELIOS 005', ip: '166.203.204.130', ok: false, at: '2026-12-03T16:46:00Z', lastOk: null},
    {unit: 'HELIOS 006', ip: '38.246.195.40', ok: true, at: '2026-12-03T16:46:00Z', ms: 264},
    {unit: 'SNIPER 168', ip: '1.2.3.4', ok: true, at: '2026-12-03T16:46:00Z'},
    {unit: 'HELIOS 007', ip: 'not-an-ip', ok: true, at: '2026-12-03T16:46:00Z'},
  ]});
  assert.deepEqual(list.map(s => s.unit), ['HELIOS 005', 'HELIOS 006']);
  assert.equal(list[0].ok, false);
  assert.equal(SPEAKER_PORT, 1700);
  assert.throws(() => parseSpeakers({}));
});

test('a refused or failed read leaves the speaker out instead of guessing', async () => {
  const refused = async () => new Response('{"error":"no"}', {status: 403});
  assert.deepEqual(await readSpeakers(refused, 'token'), {ok: false});
  assert.deepEqual(await readSpeakers(async () => { throw Error('offline'); }, 'token'), {ok: false});
  assert.deepEqual(await readSpeakers(refused, null), {ok: false});
});
