import test from 'node:test';
import assert from 'node:assert/strict';
import {fileName, readFile, canShareFile} from '../src/investigations/saveFile.tsx';
import {cameraRolls, rollSpan} from '../src/investigations/evidenceTools.ts';

test('saved file names keep only safe characters', () => {
  assert.equal(fileName(['Inteplast Warehouse', 'Dec 14, 2026', 'report'], 'pdf'), 'Inteplast Warehouse Dec 14 2026 report.pdf');
  assert.equal(fileName(['A&B #3 / Gate', "O'Neil"], 'video'), 'A B 3 Gate O Neil.mp4');
  assert.equal(fileName([undefined, ''], 'pdf'), 'COS case.pdf');
  assert.ok(fileName(['x'.repeat(200)], 'video').length <= 94);
});

test('a file is read with a running percent and the right type', async () => {
  const bytes = new Uint8Array(1000).fill(7);
  const seen = [];
  const fetcher = async () => new Response(new ReadableStream({start(c) { c.enqueue(bytes.slice(0, 400)); c.enqueue(bytes.slice(400)); c.close(); }}),
    {headers: {'content-length': '1000'}});
  const file = await readFile('https://x/y.pdf', 'pdf', 'r.pdf', p => seen.push(p), fetcher);
  assert.equal(file.size, 1000);
  assert.equal(file.type, 'application/pdf');
  assert.equal(file.name, 'r.pdf');
  assert.deepEqual(seen, [40, 99, 100]);
});

test('an expired private link says so', async () => {
  await assert.rejects(readFile('https://x', 'video', 'v.mp4', () => {}, async () => new Response('', {status: 400})), /expired/);
  await assert.rejects(readFile('https://x', 'video', 'v.mp4', () => {}, async () => new Response('', {status: 500})), /failed/);
});

test('sharing is only offered when the phone can share files', () => {
  const file = new File(['a'], 'a.pdf', {type: 'application/pdf'});
  assert.equal(canShareFile(file, {}), false);
  assert.equal(canShareFile(file, {share() {}, canShare: () => true}), true);
  assert.equal(canShareFile(file, {share() {}, canShare: () => false}), false);
  assert.equal(canShareFile(file, {share() {}, canShare: () => { throw Error('no'); }}), false);
});

const ev = (id, camera, at, extra = {}) => ({id, camera, at, seconds: 10, caption: '', url: 'u', ...extra});
test('footage so far groups by camera, oldest first, cameras with video first', () => {
  const rolls = cameraRolls([
    ev('3', 'SOLARSPOTTER 053 · SS053_2', '2026-12-14T11:20:00Z'),
    ev('1', 'SOLARSPOTTER 053 · SS053_1', '2026-12-14T11:30:00Z'),
    ev('2', 'SOLARSPOTTER 053 · SS053_1', '2026-12-14T11:05:00Z'),
    ev('4', 'SOLARSPOTTER 053 · SS053_2', '2026-12-14T11:10:00Z', {url: undefined, seconds: 0, still: 's'}),
  ]);
  assert.deepEqual(rolls.map(r => r.camera), ['SOLARSPOTTER 053 / Cam 1', 'SOLARSPOTTER 053 / Cam 2']);
  assert.deepEqual(rolls[0].entries.map(e => e.id), ['2', '1']);
  assert.equal(rolls[0].videos, 2);
  assert.equal(rolls[1].videos, 1);
  assert.equal(rollSpan(rolls[0]), '5:05 AM – 5:30 AM CT');
  assert.equal(rollSpan({...rolls[0], last: rolls[0].first}), '5:05 AM CT');
  assert.deepEqual(cameraRolls([]), []);
});
