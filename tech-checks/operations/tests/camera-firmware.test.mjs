// The Firmware tab on the unit card (James, 14 Dec 2026). Words and steps only; the camera rules live in Tech Check's
// cos-camera-firmware (and its firmware_test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fwWord, fwBusy, fwCanUpdate, fwCanTry, fwNext, fwSummary, fwBuild, fwName, fwStage, fwChips} from '../src/cosBoard/boardFirmware.ts';
import {parseCheck, parseStep, checkFirmware, startFirmware} from '../src/cameraFirmware.ts';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const cam = (state, more = {}) => ({id: 1, camera: 'Cam 001', version: 'A.260917', latest: 'A.261102', state, progress: null, note: null, ...more});

test('tags say where each camera stands', () => {
  assert.equal(fwWord(cam('current')).text, 'Up to date');
  assert.equal(fwWord(cam('update')).tone, 'warn');
  assert.equal(fwWord(cam('updating', {progress: {phase: 'downloading', percent: 42}})).text, 'Downloading 42%');
  assert.equal(fwWord(cam('updating', {progress: {phase: 'installing', percent: null}})).text, 'Installing');
  assert.equal(fwWord(cam('done')).text, 'Updated');
  assert.equal(fwWord(cam('failed')).tone, 'bad');
  assert.equal(fwWord(cam('offline')).text, 'Not answering');
  assert.equal(fwWord({}).text, 'Not checked');
});

test('an update is offered only when the cloud has a newer one and the unit is switched on', () => {
  assert.equal(fwCanUpdate(cam('update'), true), true);
  assert.equal(fwCanUpdate(cam('update'), false), false);
  assert.equal(fwCanUpdate(cam('current'), true), false);
  assert.equal(fwCanUpdate(cam('update', {latest: null}), true), false);
  assert.equal(fwBusy(cam('restarting')), true);
  assert.equal(fwBusy(cam('done')), false);
});

test('a cloud file the fleet saw rejected is marked, with Try anyway behind it (15 Dec 2026)', () => {
  const c = cam('cloud_bad');
  assert.equal(fwWord(c).text, 'Cloud file rejected');
  assert.equal(fwCanUpdate(c, true), false);
  assert.equal(fwCanTry(c, true), true);
  assert.equal(fwCanTry(c, false), false);
  assert.match(fwSummary([c, cam('current')]).text, /1 of 2 cameras cannot take the cloud's file/);
  assert.match(fwSummary([c, cam('update')]).text, /1 of 2 cameras have newer firmware\. 1 cannot take/);
});

test('tiles read in plain words', () => {
  assert.equal(fwBuild('GIPC-B6202.18.5.C00737.NB.261012'), 'Oct 12, 2026 build');
  assert.equal(fwBuild(null), 'Not read');
  assert.equal(fwBuild('odd'), 'odd');
  assert.equal(fwName('Helios 012 / Cam 001'), 'Cam 001');
  assert.equal(fwName('SolarSpotter 029_4'), 'Cam 4');
  assert.equal(fwStage(cam('updating', {progress: {phase: 'installing'}})), 1);
  assert.equal(fwStage(cam('restarting')), 2);
  assert.equal(fwStage(cam('current')), -1);
  assert.deepEqual(fwChips([cam('current'), cam('update'), cam('offline')]).map(x => x.text), ['1 up to date', '1 to update', '1 not answering']);
});

test('following one update', () => {
  const t0 = 1_000_000, c = cam('updating');
  assert.equal(fwNext(c, {state: 'done', version: 'A.261102'}, t0, t0 + 60e3).state, 'done');
  assert.equal(fwNext(c, {state: 'failed', note: 'x'}, t0, t0 + 60e3).note, 'x');
  assert.equal(fwNext(c, {state: 'restarting'}, t0, t0 + 60e3).state, 'restarting');
  // the camera may still read idle and old for a little while after the start
  assert.equal(fwNext(c, {state: 'not_updated'}, t0, t0 + 60e3).state, 'updating');
  assert.equal(fwNext(c, {state: 'not_updated'}, t0, t0 + 4 * 60e3).state, 'not_updated');
  assert.equal(fwNext(c, {state: 'idle'}, t0, t0 + 26 * 60e3).state, 'timeout');
});

test('one line for the unit', () => {
  assert.match(fwSummary([cam('update'), cam('current')]).text, /1 of 2 cameras have newer firmware/);
  assert.match(fwSummary([cam('current'), cam('current')]).text, /All 2 cameras are on the newest/);
  assert.equal(fwSummary([cam('updating')]).tone, 'run');
  assert.equal(fwSummary([cam('failed'), cam('done')]).tone, 'err');
  assert.equal(fwSummary([]).tone, 'warn');
});

test('answers are read defensively', () => {
  const ok = parseCheck({ok: true, unit: 'HELIOS 012', live: true, cameras: [{id: '3313', camera: 'Cam 001', version: 'A', latest: 'B', state: 'update', progress: {phase: 'downloading', percent: 140, text: 't'}}]});
  assert.equal(ok.cameras[0].id, 3313);
  assert.equal(ok.cameras[0].progress.percent, 100);
  assert.equal(parseCheck({ok: false}), null);
  assert.equal(parseStep({ok: true, state: 'updating', latest: 'B'}).latest, 'B');
});

test('the client sends only to cos-camera-firmware with the COS sign-in', async () => {
  const sent = [];
  const fake = async (url, init) => { sent.push({url, init}); return new Response(JSON.stringify({ok: true, unit: 'U', live: false, cameras: []}), {status: 200}); };
  const r = await checkFirmware('U', fake, 'tok');
  assert.equal(r.ok, true);
  assert.match(sent[0].url, /functions\/v1\/cos-camera-firmware\?forceFunctionRegion=us-east-1$/);
  assert.equal(sent[0].init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(sent[0].init.body), {action: 'check', unit: 'U'});
  const refused = await startFirmware(5, async () => new Response(JSON.stringify({error: 'Not switched on', live: false}), {status: 409}), 'tok');
  assert.equal(refused.ok, false); assert.equal(refused.notLive, true);
  const none = await checkFirmware('U', fake, null);
  assert.equal(none.ok, false);
});

test('the tab is wired on the card for Owner and IT and sends only through the hook', () => {
  const app = read('../src/cosBoard/boardApp.ts'), card = read('../src/cosBoard/boardFirmware.ts'), landing = read('../src/CosBoardLanding.tsx');
  assert.match(app, /camSetBox\(v\), fwBox\(v\)/);
  assert.match(card, /dep\.can\(\)!==true/);
  assert.match(card, /hooks\(\)\.start\(c\.id\)/);
  assert.doesNotMatch(card, /\bfetch\(|supabase\.co/);
  assert.match(landing, /firmware: \{check: \(unit: string\) => checkFirmware\(unit\)/);
});
