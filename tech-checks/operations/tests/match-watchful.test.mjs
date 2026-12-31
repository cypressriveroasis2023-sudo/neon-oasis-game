// Match Watchful (James, 14 Dec 2026: "Make a thing where all I have to do is press a button on cos in the camera to fix
// the schedule to match with watchful including the lights and sounds"). The client checks the answer before the card
// draws it, the card says per camera whether it matches, and Undo is offered only when the press changed something.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {matchWatchful, matchWatchfulChannel, previewWatchful, undoWatchful, lastWatchful, parseRun, linkOptions, linkSet} from '../src/matchWatchful.ts';
import {mwWord, mwLines, mwSummary, mwCanUndo, mwStartOver} from '../src/cosBoard/boardMatch.ts';
import {flipAct} from '../src/cosBoard/boardCamSet.ts';

const answer = (status, body) => async () => ({status, json: async () => body});
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');

const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => day + ' 00:00–06:00, 18:00–24:00');
const applied = {ok: true, action: 'apply', unit: 'LAB 1', live: true, run_id: 7,
  site: {name: 'Lab site', week},
  cameras: [
    {id: 1, camera: 'Cam 001', result: 'matched', outputs: {light: true, sound: true},
      pages: {intrusion: {label: 'Intrusion schedule', result: 'matched'}, outputs: {label: 'Lights and sound schedule', result: 'matched',
        acts: ['light', 'sound'].map(act => ({act, on: true, follows_week: true, now: week, want: week}))}}},
    {id: 2, camera: 'PTZ', result: 'needs_a_person', outputs: {light: null, sound: false},
      pages: {intrusion: {label: 'Intrusion schedule', result: 'not_confirmed', note: 'The camera took it but did not read back with Watchful\'s times. Someone needs to look.'},
        outputs: {label: 'Lights and sound schedule', result: 'matches'}}},
  ]};

test('one press sends apply for the unit and reads the answer', async () => {
  let sent = null;
  const f = async (url, init) => { sent = {url, body: JSON.parse(init.body), auth: init.headers.Authorization}; return {status: 200, json: async () => applied}; };
  const r = await matchWatchful('LAB 1', f, 'tok');
  assert.equal(r.ok, true);
  assert.deepEqual(sent.body, {action: 'apply', unit: 'LAB 1', enable_supported_warnings: true});
  assert.equal(sent.auth, 'Bearer tok');
  assert.match(sent.url, /\/functions\/v1\/cos-match-watchful\?forceFunctionRegion=us-east-1$/);
  assert.equal(r.data.runId, 7);
  assert.equal(r.data.cameras[0].light, true);
  assert.equal(r.data.cameras[1].light, null);
  assert.equal(r.data.cameras[0].pages.outputs.acts[0].act, 'light');
});

test('Verify now previews the same switch changes without applying them', async () => {
  const requests = [], note = 'The light warning would turn on.';
  const r = await previewWatchful('LAB 1', async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return {status: 200, json: async () => ({...applied, action: 'preview', run_id: null,
      cameras: [{result: 'would_change', pages: {intrusion: {result: 'matches'}, outputs: {result: 'would_change', note,
        acts: [{act: 'light', on: false, follows_week: true, now: week, want: week}]}}}]})};
  }, 'tok');
  assert.deepEqual(requests, [{action: 'preview', unit: 'LAB 1', enable_supported_warnings: true}]);
  assert.deepEqual(mwSummary(r.data), {text: 'This camera would change. No settings changed.', tone: 'warn'});
  assert.deepEqual(mwLines(r.data.cameras[0]).slice(1), [
    {text: 'Light warning schedule: would change (light off)'}, {text: note, note: true}]);
  assert.equal(mwCanUndo(r.data), false);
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
  await lastWatchful('LAB 1', f, 't');
  assert.deepEqual(body, {action: 'last', unit: 'LAB 1'});
  const l = await lastWatchful('LAB 1', answer(200, {ok: true, live: false, last: {id: 3, at: '2026-12-14T05:00:00Z', status: 'matched', site: 'Lab site', by: 'it@example.com', undone_at: null}}), 't');
  assert.deepEqual(l, {ok: true, data: {live: false, last: {id: 3, at: '2026-12-14T05:00:00Z', status: 'matched', watchful: 'Lab site', by: 'it@example.com', undone: false}, startOver: false, running: false}});
});

test('the card says per camera whether it matches, with lights and sound', () => {
  const run = parseRun(applied);
  assert.deepEqual(mwWord('matched'), {text: 'Matches Watchful now', tone: 'ok'});
  assert.equal(mwWord('needs_a_person').tone, 'bad');
  assert.deepEqual(mwLines(run.cameras[0]).map(x => x.text), ['Intrusion schedule: matches Watchful now', 'Lights and sound schedule: matches Watchful now (light on, sound on)']);
  const ptz = mwLines(run.cameras[1]);
  assert.equal(ptz[0].text, 'Intrusion schedule: did not read back right');
  assert.equal(ptz[1].text, 'Warning schedule: not verified');
  assert.equal(ptz[2].note, true);
  assert.deepEqual(mwSummary(run), {text: '1 of 2 cameras match Watchful. 1 needs a person to look.', tone: 'err'});
  const all = parseRun({...applied, cameras: [applied.cameras[0]]});
  assert.equal(mwSummary(all).text, 'One camera matches Watchful (Lab site).');
});

test('a camera with no supported warning plans only claims an intrusion match', () => {
  const run = parseRun({...applied, cameras: [{result: 'matched', outputs: {light: true, sound: true},
    pages: {intrusion: {result: 'matched'}, outputs: {result: 'not_supported'}}}]});
  assert.equal(mwLines(run.cameras[0])[1].text, 'Warning schedule: not supported on this camera');
  assert.match(mwSummary(run).text, /supported schedules only/);
  assert.equal(mwCanUndo(run), true);
});

test('a mixed unit can match on two full warning pairs and a sound-only PTZ without claiming a light match', () => {
  const two = applied.cameras[0], ptz = structuredClone(two);
  ptz.pages.outputs.acts = ptz.pages.outputs.acts.filter(a => a.act === 'sound');
  ptz.pages.outputs.note = 'This PTZ reports a sound schedule only. No separate warning light schedule is available.';
  ptz.outputs.light = false;
  const run = parseRun({...applied, cameras: [two, {...two, id: 2}, {...ptz, id: 3}]});
  assert.equal(mwSummary(run).tone, 'ok');
  assert.match(mwSummary(run).text, /All 3 cameras match Watchful for supported schedules only/);
  assert.deepEqual(mwLines(run.cameras[2]).slice(1), [
    {text: 'Sound warning schedule: matches Watchful now (sound on)'},
    {note: true, text: ptz.pages.outputs.note},
  ]);
  run.cameras[2].pages.outputs.acts[0].on = false;
  assert.equal(mwSummary(run).tone, 'err');
});

test('missing, off or unverified warnings cannot pass as an enabled schedule, even on a stale success response', () => {
  for (const patch of [{on: false}, {follows_week: false}, {now: []}, {want: []}, {now: ['Mon off', ...week.slice(1)]}]) {
    const cam = structuredClone(applied.cameras[0]);
    Object.assign(cam.pages.outputs.acts[0], patch);
    const run = parseRun({...applied, cameras: [cam]});
    assert.match(mwLines(run.cameras[0])[1].text, /not verified/);
    assert.equal(mwSummary(run).tone, 'err');
    assert.equal(mwCanUndo(run), true);
  }
});

for (const [act, missing] of [['light', 'sound'], ['sound', 'light']]) {
  test('the card names only the verified ' + act + ' schedule and keeps the missing plan warning and Undo', () => {
    const note = 'No independent ' + missing + ' warning week plan was reported.';
    const run = parseRun({...applied, cameras: [{id: 1, camera: 'PTZ', result: 'partly', note,
      outputs: {light: true, sound: true}, pages: {intrusion: {result: 'matches'}, outputs: {result: 'matched',
        acts: [{act, on: true, follows_week: true, now: applied.site.week, want: applied.site.week}]}}}]});
    const lines = mwLines(run.cameras[0]);
    assert.equal(lines[1].text, (act === 'light' ? 'Light' : 'Sound') + ' warning schedule: matches Watchful now (' + act + ' on)');
    assert.deepEqual(lines[2], {text: note, note: true});
    assert.equal(mwSummary(run).tone, 'err');
    assert.equal(mwCanUndo(run), true);
  });
}

test('undo is offered only after a press that changed something', () => {
  assert.equal(mwCanUndo(parseRun(applied)), true);
  const nothing = parseRun({...applied, cameras: [{id: 1, camera: 'A', result: 'matches', pages: {intrusion: {result: 'matches'}, outputs: {result: 'matches'}}}]});
  assert.equal(mwCanUndo(nothing), false);
  assert.equal(mwCanUndo(parseRun({...applied, action: 'undo'})), false);
  assert.equal(mwCanUndo(null), false);
});

test('the button is wired on the card for Owner and IT and sends only through the hook', () => {
  const app = read('../src/cosBoard/boardApp.ts'), card = read('../src/cosBoard/boardMatch.ts'), landing = read('../src/CosBoardLanding.tsx');
  assert.match(app, /label:"Camera settings",box:camSetBox\(v\)[\s\S]*label:"Match Watchful",box:matchBox\(v\)/);
  assert.match(card, /dep\.can\(\)!==true/);
  assert.match(card, /hooks\(\)\.apply\(v\.k\)/);
  assert.doesNotMatch(card, /\bfetch\(|supabase\.co/);
  assert.match(landing, /match: \{apply: \(unit: string\) => matchWatchful\(unit\)/);
});

// James, 14 Dec 2026 ("Fix both"): the camera kept the white light on until its schedule (#29) was off too.
test('the white light switch takes its light warning schedule with it', () => {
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
  assert.match(read('../src/cosBoard/boardCamSet.ts'), /29:"Light warning schedule"/);
  const bools = [{ActID: 25, Enabled: true, ActParam: {Enabled: true}}, {ActID: 29, Enabled: true}];
  flipAct(bools, bools[0]);
  assert.equal(bools[0].Enabled, false); assert.equal(bools[0].ActParam.Enabled, false); assert.equal(bools[1].Enabled, false);
});

// ---------- Start over (James, 17 Dec 2026: "if it does [fail] there has to be a way to just start over")
test('a press that could not finish offers Start over, and a finished or blocked one does not', async () => {
  const unfinished = {...applied, start_over: true, cameras: [applied.cameras[0],
    {id: 2, camera: 'PTZ', result: 'partly', again: true, tries: 2, note: 'The camera stopped answering before COS could read this setting.',
      pages: {intrusion: {result: 'matched'}, outputs: {result: 'not_read'}}}]};
  const r = await matchWatchful('LAB 1', answer(200, unfinished), 't');
  assert.equal(r.data.startOver, true); assert.equal(r.data.cameras[1].again, true); assert.equal(r.data.cameras[1].tries, 2);
  assert.equal(mwStartOver(r), true);
  assert.deepEqual(mwSummary(r.data), {text: '1 of 2 cameras match Watchful. 1 did not finish.', tone: 'err'});
  assert.equal(mwCanUndo(r.data), true, 'what the press did change can still be put back');
  const done = await matchWatchful('LAB 1', answer(200, {...applied, cameras: [applied.cameras[0]]}), 't');
  assert.equal(done.data.startOver, false); assert.equal(mwStartOver(done), false);
  const preview = await previewWatchful('LAB 1', answer(200, {...unfinished, action: 'preview'}), 't');
  assert.equal(mwStartOver(preview), false, 'Verify now never changes the button');
});

test('a press that failed outright offers Start over only when another press can clear it', async () => {
  const watchful = await matchWatchful('SS 1', answer(502, {error: 'Watchful could not be read just now, so nothing was changed. Press Start over to try again.', retry: true}), 't');
  assert.equal(mwStartOver(watchful), true);
  const busy = await matchWatchful('SS 1', answer(409, {error: 'A match is already running on SS 1.', busy: true, retry: true}), 't');
  assert.equal(busy.busy, true); assert.equal(mwStartOver(busy), true);
  const gateway = await matchWatchful('SS 1', answer(504, null), 't');
  assert.equal(mwStartOver(gateway), true);
  const offline = await matchWatchful('SS 1', async () => { throw new Error('offline'); }, 't');
  assert.equal(mwStartOver(offline), true);
  const unlinked = await matchWatchful('SS 1', answer(409, {error: 'COS could not verify one confirmed Watchful site for this unit.', unlinked: true}), 't');
  assert.equal(mwStartOver(unlinked), false);
  const refused = await matchWatchful('SS 1', answer(502, {error: 'Watchful could not be read just now.', retry: false}), 't');
  assert.equal(mwStartOver(refused), true, 'a server error without a camera change can always be tried again');
  assert.equal(mwStartOver(null), false);
});

test('the last press carries whether Start over is offered when the card opens', async () => {
  const l = await lastWatchful('LAB 1', answer(200, {ok: true, live: true, start_over: true, running: false, last: {id: 9, at: '2026-12-17T12:40:00Z', status: 'partly', site: 'Lab site', by: 'owner@example.com', undone_at: null}}), 't');
  assert.equal(l.data.startOver, true); assert.equal(l.data.running, false);
});

// 31 Dec 2026 (James: "A yes"): a unit on no holiday list gets its Watchful site from a pick on the card.
test('the card asks for the Watchful sites and saves the one picked', async () => {
  const sent = [];
  const opts = {ok: true, unit: 'SOLAR SPOTTER 009', link: null, mhelp_site: 'Duke Construction: Rock Creek Phase II',
    sites: [{id: '01a2c829-6188-7dd2-9113-69f933670e53', name: 'Duke Construction - Rock Creek Phase II', likely: true},
      {id: 'e750e99d-0000-4000-8000-000000000001', name: 'Other site', likely: false}, {name: 'no id'}]};
  const f = async (url, init) => { sent.push(JSON.parse(init.body)); return {status: 200, json: async () => opts}; };
  const r = await linkOptions('SOLAR SPOTTER 009', f, 't');
  assert.equal(r.ok, true);
  assert.equal(r.data.mhelpSite, 'Duke Construction: Rock Creek Phase II');
  assert.equal(r.data.sites.length, 2);
  assert.equal(r.data.sites[0].likely, true);
  assert.deepEqual(sent[0], {action: 'link_options', unit: 'SOLAR SPOTTER 009'});
  const saved = {...opts, link: {id: opts.sites[0].id, name: opts.sites[0].name, source: 'hand', by: 'jmartin@camerasonsite.com'}};
  const s = await linkSet('SOLAR SPOTTER 009', opts.sites[0].id, async (u, init) => { sent.push(JSON.parse(init.body)); return {status: 200, json: async () => saved}; }, 't');
  assert.deepEqual(sent[1], {action: 'link_set', unit: 'SOLAR SPOTTER 009', watchful_project_id: opts.sites[0].id});
  assert.equal(s.data.link.source, 'hand');
  const refused = await linkSet('X', 'bad', answer(400, {error: 'Pick a Watchful site from the list.'}), 't');
  assert.equal(refused.ok, false);
});

test('a recorder unit: one camera at a time, and its light and sound are shown but never claimed', async () => {
  let sent = null;
  const recRun = {...applied, recorder: true, cameras: [
    {id: 1023501, camera: 'Spotter 283HD · camera 1', result: 'matched', recorder: {id: 235, channel: 1},
      pages: {intrusion: {label: 'Intrusion schedule', result: 'matched'}, outputs: {label: 'Lights and sound schedule', result: 'recorder_left', note: 'The recorder shows sound warning settings for this camera. Match Watchful reads them but does not change them on a recorder yet.'}}}]};
  const r = await matchWatchfulChannel('SPOTTER 283', 1, async (url, init) => { sent = JSON.parse(init.body); return {status: 200, json: async () => recRun}; }, 't');
  assert.deepEqual(sent, {action: 'apply', unit: 'SPOTTER 283', channel: 1, enable_supported_warnings: true});
  assert.equal(r.ok, true); assert.equal(r.data.recorder, true);
  assert.deepEqual(r.data.cameras[0].recorder, {id: 235, channel: 1});
  assert.deepEqual(mwLines(r.data.cameras[0]).map(x => x.text).slice(0, 2), ['Intrusion schedule: matches Watchful now', 'Warning schedule: left as they are on the recorder']);
  assert.equal(mwSummary(r.data).text, 'One camera matches Watchful for supported schedules only (Lab site).');
  const card = read('../src/cosBoard/boardMatch.ts');
  assert.match(card, /Match this camera only/);
  assert.match(read('../src/CosBoardLanding.tsx'), /applyChannel: \(unit: string, channel: number\) => matchWatchfulChannel\(unit, channel\)/);
});
