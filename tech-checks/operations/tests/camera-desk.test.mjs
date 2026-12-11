// Camera Desk client (James, 11 Dec 2026): times are Central, answers are checked before the board draws them,
// and a link is only ever a Tech Check storage link.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {centralToUnix, unixToCentral, deskSearch, deskClip, deskCameras, parseClip} from '../src/cameraDesk.ts';

test('Central wall time to unix and back, in winter and summer', () => {
  // 10 Dec 2026 1:15:20 PM CST = 19:15:20 UTC
  assert.equal(centralToUnix('2026-12-10', '13:15:20'), Date.UTC(2026, 11, 10, 19, 15, 20) / 1000);
  // 4 Jul 2026 9:00 AM CDT = 14:00 UTC
  assert.equal(centralToUnix('2026-07-04', '09:00'), Date.UTC(2026, 6, 4, 14, 0, 0) / 1000);
  assert.deepEqual(unixToCentral(Date.UTC(2026, 11, 10, 19, 15, 20) / 1000), {date: '2026-12-10', time: '13:15:20'});
  assert.ok(Number.isNaN(centralToUnix('12/10/2026', '13:15')));
});

const answer = (status, body) => async () => ({status, json: async () => body});

test('search keeps only real segments and says motion', async () => {
  const r = await deskSearch(415, 1, 2, answer(200, {segments: [{begin: 10, end: 20, motion: true}, {begin: 30, end: 25}, {begin: 'x'}]}), 't');
  assert.deepEqual(r, {ok: true, data: [{begin: 10, end: 20, motion: true}]});
});

test('the server error is shown in its own words', async () => {
  const r = await deskSearch(415, 1, 2, answer(502, {error: 'The camera did not answer. It may be offline or its router may be down.'}), 't');
  assert.deepEqual(r, {ok: false, error: 'The camera did not answer. It may be offline or its router may be down.'});
  const none = await deskCameras('SS 030', answer(200, {}), null);
  assert.equal(none.ok, false);
});

test('a clip link must be a Tech Check storage link', async () => {
  const good = await deskClip(415, 1797000000, 30, answer(200, {camera: 'SS030_4', begin: 1797000000, seconds: 30, bytes: 5, url: 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/x.mp4?token=a'}), 't');
  assert.equal(good.ok, true);
  const bad = await deskClip(415, 1797000000, 30, answer(200, {camera: 'SS030_4', begin: 1797000000, seconds: 30, url: 'https://evil.example/x.mp4'}), 't');
  assert.equal(bad.ok, false);
  assert.equal(parseClip({camera: 'a', begin: 0}), null);
});

test('the desk sits on the unit card for Owner and IT, on Star4Live units only', () => {
  const src = readFileSync(new URL('../src/cosBoard/boardApp.ts', import.meta.url), 'utf8');
  assert.match(src, /function deskBox\(v\)\{\n  if\(!hooks \|\| !hooks\.desk \|\| S\.can!==true \|\| !v\.u \|\| v\.u\.s!=="v" \|\| v\.mhOnly\) return null;/);
  assert.match(src, /deskBox\(v\) \|\| h\("p",\{class:"note card-playback"/);
  const host = readFileSync(new URL('../src/CosBoardLanding.tsx', import.meta.url), 'utf8');
  assert.match(host, /desk: \{\n\s+cameras: \(unit: string\) => deskCameras\(unit\)/);
});
