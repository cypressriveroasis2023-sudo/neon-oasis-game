// Match Watchful (James, 14 Dec 2026: "Make a thing where all I have to do is press a button on cos in the camera to fix
// the schedule to match with watchful including the lights and sounds"). The client checks the answer before the card
// draws it, the card says per camera whether it matches, and Undo is offered only when the press changed something.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {matchWatchful, undoWatchful, lastWatchful, parseRun} from '../src/matchWatchful.ts';
import {mwWord, mwLines, mwSummary, mwCanUndo} from '../src/cosBoard/boardMatch.ts';
import {flipAct} from '../src/cosBoard/boardCamSet.ts';

const answer = (status, body) => async () => ({status, json: async () => body});
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');

// The shape Tech Check answered on the lab unit, 14 Dec 2026 (names kept generic).
const applied = {ok: true, action: 'apply', unit: 'LAB 1', live: true, run_id: 7,
  site: {name: 'Lab site', week: ['Mon 00:00–06:00, 18:00–24:00', 'Sun all day']},
  cameras: [
    {id: 1, camera: 'Cam 001', result: 'matched', outputs: {light: true, sound: true},
      pages: {intrusion: {label: 'Intrusion schedule', result: 'matched'}, outputs: {label: 'Lights and sound schedule', result: 'matched',
        acts: [{act: 'light', on: true, follows_week: true, now: ['Mon all day'], want: ['Mon 00:00–06:00']}]}}},
    {id: 2, camera: 'PTZ', result: 'needs_a_person', outputs: {light: null, sound: false},
      pages: {intrusion: {label: 'Intrusion schedule', result: 'not_confirmed', note: 'The camera took it but did not read back with Watchful\'s times. Someone needs to look.'},
        outputs: {label: 'Lights and sound schedule', result: 'matches'}}},
  ]};

test('one press sends apply for the unit and reads the answer', async () => {
  let sent = null;
  const f = async (url, init) => { sent = {url, body: JSON.parse(init.body), auth: init.headers.Authorization}; return {status: 200, json: async () => applied}; };
  const r = await matchWatchful('LAB 1', f, 'tok');
  assert.equal(r.ok, true);
  assert.deepEqual(sent.body, {action: 'apply', unit: 'LAB 1'});
  assert.equal(sent.auth, 'Bearer tok');
  assert.match(sent.url, /\/functions\/v1\/cos-match-watchful\?forceFunctionRegion=us-east-1$/);
  assert.equal(r.data.runId, 7);
  assert.equal(r.data.cameras[0].light, true);
  assert.equal(r.data.cameras[1].light, null);
  assert.equal(r.data.cameras[0].pages.outputs.acts[0].act, 'light');
});

test('the server words come through, and an unlinked unit is marked', async () => {
  const r = await matchWatchful('SS 1', answer(409, {error: 'This unit is not linked to a Watchful site in COS, so there is nothing to match.', unlinked: true}), 't');
  assert.deepEqual(r, {ok: false, error: 'This unit is not linked to a Watchful site in COS, so there is nothing to match.', unlinked: true});
  const none = await matchWatchful('SS 1', answer(200, {ok: true}), 't');
  assert.equal(none.ok, false);
  const out = await matchWatchful('SS 1', async () => { throw new Error('offline'); }, 't');
  assert.match(out.error, /could not tell whether the cameras were changed/);
  const signedOut = await matchWatchful('SS 1', answer(200, applied), null);
  assert.equal(signedOut.ok, false);
});

test('undo and last send what they should', async () => {
  let body = null;
  const f = async (_u, init) => { body = JSON.parse(init.body); return {status: 200, json: async () => ({...applied, action: 'undo'})}; };
  await undoWatchful(7, f, 't');
  assert.deepEqual(body, {action: 'undo', run_id: 7});
  const l = await lastWatchful('LAB 1', answer(200, {ok: true, live: false, last: {id: 3, at: '2026-12-14T05:00:00Z', status: 'matched', site: 'Lab site', by: 'it@example.com', undone_at: null}}), 't');
  assert.deepEqual(l, {ok: true, data: {live: false, last: {id: 3, at: '2026-12-14T05:00:00Z', status: 'matched', watchful: 'Lab site', by: 'it@example.com', undone: false}}});
});

test('the card says per camera whether it matches, with lights and sound', () => {
  const run = parseRun(applied);
  assert.deepEqual(mwWord('matched'), {text: 'Matches Watchful now', tone: 'ok'});
  assert.equal(mwWord('needs_a_person').tone, 'bad');
  assert.deepEqual(mwLines(run.cameras[0]).map(x => x.text), ['Intrusion schedule: matches Watchful now', 'Lights and sound schedule: matches Watchful now (light on, sound on)']);
  const ptz = mwLines(run.cameras[1]);
  assert.equal(ptz[0].text, 'Intrusion schedule: did not read back right');
  assert.equal(ptz[1].text, 'Lights and sound schedule: already matched (sound off)');
  assert.equal(ptz[2].note, true);
  assert.deepEqual(mwSummary(run), {text: '1 of 2 cameras match Watchful. 1 needs a person to look.', tone: 'err'});
  const all = parseRun({...applied, cameras: [applied.cameras[0]]});
  assert.equal(mwSummary(all).text, 'All 1 camera match Watchful (Lab site).');
});

test('undo is offered only after a press that changed something', () => {
  assert.equal(mwCanUndo(parseRun(applied)), true);
  const nothing = parseRun({...applied, cameras: [{id: 1, camera: 'A', result: 'matches', pages: {intrusion: {result: 'matches'}, outputs: {result: 'matches'}}}]});
  assert.equal(mwCanUndo(nothing), false);
  assert.equal(mwCanUndo(parseRun({...applied, action: 'undo'})), false);
  assert.equal(mwCanUndo(null), false);
});

test('the button is wired on the card for Owner and IT and sends only through the hook', () => {
  const app = read('../src/cosBoard/boardApp.ts'), card = read('../src/cosBoard/boardMatch.ts'), landing = read('../src/CosBoardLanding.tsx');
  assert.match(app, /matchBox\(v\), camSetBox\(v\)/);
  assert.match(card, /dep\.can\(\)!==true/);
  assert.match(card, /hooks\(\)\.apply\(v\.k\)/);
  assert.doesNotMatch(card, /\bfetch\(|supabase\.co/);
  assert.match(landing, /match: \{apply: \(unit: string\) => matchWatchful\(unit\)/);
});

// James, 14 Dec 2026: "Also when I change the schedules ... when does it reduce the numbers". A press saves each camera's
// plan again, and the card reads Schedule vs Watchful again, instead of waiting for the overnight read.
test('a press refreshes Schedule vs Watchful right away', () => {
  const fn = read('../../supabase/functions/cos-match-watchful/index.ts'), card = read('../src/cosBoard/boardMatch.ts'), app = read('../src/cosBoard/boardApp.ts');
  assert.match(fn, /read\(LEGACY\)[\s\S]*plans\.push\(\{ camera_device_id: cam\.id, unit_key: unit, camera: cam\.device_name, plan \}\)/);
  assert.match(fn, /db\.rpc\('cos_sched_plan_save_v1', \{ p_rows: plans \}\)/);
  assert.equal((card.match(/if\(dep\.after\) dep\.after\(v\);/g) || []).length, 2);
  assert.match(app, /after:v2=>\{ void loadSd\(\)\.then/);
  assert.match(app, /read overnight and again after each Match Watchful press/);
});

// James, 14 Dec 2026 ("Fix both"): the camera kept the white light on until its schedule (#29) was off too.
test('the white light switch takes its schedule with it, and #29 has a name', () => {
  const acts = [{ActID: 24, Enabled: 1}, {ActID: 25, Enabled: 1, ActParam: {Enabled: 1, Interval: 10, Luminance: 50}}, {ActID: 29, Enabled: 1, ActParam: {TimeMode: 0}}];
  flipAct(acts, acts[1]);
  assert.equal(acts[1].Enabled, 0); assert.equal(acts[1].ActParam.Enabled, 0); assert.equal(acts[2].Enabled, 0);
  assert.equal('Enabled' in acts[2].ActParam, false);
  flipAct(acts, acts[1]);
  assert.equal(acts[1].Enabled, 1); assert.equal(acts[2].Enabled, 1);
  flipAct(acts, acts[0]);
  assert.equal(acts[0].Enabled, 0); assert.equal(acts[2].Enabled, 1);
  const noSched = [{ActID: 25, Enabled: 1}];
  assert.equal(flipAct(noSched, noSched[0]), null); assert.equal(noSched[0].Enabled, 0);
  assert.match(read('../src/cosBoard/boardCamSet.ts'), /29:"White light on a schedule"/);
});
