// These are network-free client regressions. A PUT acknowledgement is not proof of a camera setting.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSettings, readCamSettings, saveCamSetting} from '../src/cameraSettings.ts';
import {parseSched} from '../src/sdCards.ts';
import {parseLast, parseRun} from '../src/matchWatchful.ts';

const answer = (status, body) => async () => ({status, json: async () => structuredClone(body)});
const expected = {Enabled: 0, Mode: 1};
const wanted = {Enabled: 1, Mode: 1};
const confirmed = {ok: true, status: 'verified', verification: 'verified', attempted: true,
  acknowledged: true, data: wanted, observed: wanted, before: expected, matches: true, recent: []};

test('a settings save sends its original baseline and returns only the verified device reading', async () => {
  let sent;
  const f = async (url, init) => {
    sent = {url, ...init, body: JSON.parse(init.body)};
    return {status: 200, json: async () => structuredClone(confirmed)};
  };
  const r = await saveCamSetting(415, 'motion', wanted, f, 'synthetic-token', expected);
  assert.equal(r.ok, true);
  assert.deepEqual(sent.body, {action: 'set', camera_id: 415, key: 'motion', data: wanted, expected});
  assert.equal(sent.headers.Authorization, 'Bearer synthetic-token');
  assert.equal(sent.cache, 'no-store');
  assert.match(sent.url, /\/functions\/v1\/cos-camera-settings\?forceFunctionRegion=us-east-1$/);
  assert.equal(r.data.matches, true);
  assert.deepEqual(r.data.data, wanted);
  assert.deepEqual(expected, {Enabled: 0, Mode: 1});
});

test('a verified no-op is still an actual observed reading', async () => {
  const r = await saveCamSetting(415, 'motion', wanted,
    answer(200, {...confirmed, status: 'unchanged', unchanged: true, attempted: false, data: wanted}), 't', wanted);
  assert.equal(r.ok, true);
  assert.equal(r.data.unchanged, true);
  assert.equal(r.data.matches, true);
  assert.deepEqual(r.data.data, wanted);
});

test('old or malformed success responses without positive readback verification are not accepted', async () => {
  for (const json of [
    {ok: true, data: wanted, matches: false},
    {ok: true, data: wanted},
    {ok: true, data: null, matches: true},
    {ok: true, matches: true},
    {ok: true, unchanged: true, data: wanted, matches: false},
  ]) {
    const r = await saveCamSetting(415, 'motion', wanted, answer(200, json), 't', expected);
    assert.equal(r.ok, false, JSON.stringify(json));
    assert.match(r.error, /verif|read|confirm/i);
  }
});

test('a mismatched device reading is returned as a failed verification, never as automatic adjustment', async () => {
  const observed = {Enabled: 0, Mode: 1};
  const r = await saveCamSetting(415, 'motion', wanted, answer(409, {
    ok: false, status: 'mismatch', verification: 'mismatch', matches: false, attempted: true,
    acknowledged: true, error: 'Not verified. The camera reads back a different value.', data: observed, observed, before: expected,
  }), 't', expected);
  assert.equal(r.ok, false);
  assert.equal(r.status, 'mismatch');
  assert.equal(r.verification, 'mismatch');
  assert.deepEqual(r.observed, observed);
  assert.equal(r.attempted, true);
  assert.doesNotMatch(r.error, /adjusted.*itself|saved successfully/i);
});

test('a concurrent edit is not hidden and its actual value remains available for review', async () => {
  const observed = {Enabled: 0, Mode: 2};
  const r = await saveCamSetting(415, 'motion', wanted, answer(409, {
    ok: false, status: 'conflict', verification: 'not_written', matches: false, attempted: false,
    error: 'This setting changed since you read it. Read again and review your change.', data: observed, observed,
  }), 't', expected);
  assert.equal(r.ok, false);
  assert.equal(r.status, 'conflict');
  assert.equal(r.verification, 'not_written');
  assert.equal(r.attempted, false);
  assert.deepEqual(r.observed, observed);
  assert.match(r.error, /changed since/);
});

test('missing readback has no observed value and never substitutes the submitted draft', async () => {
  const r = await saveCamSetting(415, 'motion', wanted, answer(502, {
    ok: false, status: 'unknown', verification: 'unknown', matches: false, attempted: true,
    error: 'Not verified. The camera could not be read after the save. Read again.', data: null, observed: null, before: expected,
  }), 't', expected);
  assert.equal(r.ok, false);
  assert.equal(r.status, 'unknown');
  assert.equal(r.verification, 'unknown');
  assert.equal(r.observed, null);
  assert.equal(r.attempted, true);
});

test('a lost save response is unknown; it cannot prove that nothing changed', async () => {
  let attempted = false;
  const r = await saveCamSetting(415, 'motion', wanted, async () => { attempted = true; throw new Error('network lost'); }, 't', expected);
  assert.equal(attempted, true);
  assert.equal(r.ok, false);
  assert.equal(r.verification, 'unknown');
  assert.match(r.error, /unknown|could not (?:tell|confirm)|not verified/i);
  assert.match(r.error, /read again|verify/i);
  assert.doesNotMatch(r.error, /nothing was changed|still has.*old/i);
});

test('signed-out settings requests make no camera request', async () => {
  const noRequest = () => { throw new Error('must not be called'); };
  const read = await readCamSettings(415, noRequest, null);
  const save = await saveCamSetting(415, 'motion', wanted, noRequest, null, expected);
  assert.equal(read.ok, false);
  assert.equal(save.ok, false);
  assert.match(read.error, /Sign in/);
  assert.match(save.error, /Sign in/);
});

test('unreadable settings are rejected rather than rendered as an empty verified camera', async () => {
  assert.equal(parseSettings(null), null);
  assert.equal(parseSettings({camera: 'Fixture camera'}), null);
  const r = await readCamSettings(415, answer(200, {error: 'not a settings response'}), 't');
  assert.equal(r.ok, false);
});

test('a partial read preserves its checked time, camera identity, and named missing settings', () => {
  const unavailable = [{key: 'intrusionLink', label: 'What intrusion sets off', group: 'Intrusion (Watchful)'}];
  const identity = {verified: true, storedSerial: 'synthetic-camera-415', observedSerial: 'synthetic-camera-415'};
  const parsed = parseSettings({camera: 'Fixture camera', unit: 'SPOTTER 002', read_at: '2026-10-06T18:16:00Z', partial: true,
    unavailable, identity: {verified: true, stored_serial: identity.storedSerial, observed_serial: identity.observedSerial},
    pages: [{key: 'motion', group: 'Motion', label: 'Motion detection', write: true, watchful: false, data: wanted}],
    supports: {}, recent: []});
  assert.equal(parsed.partial, true);
  assert.equal(parsed.readAt, '2026-10-06T18:16:00Z');
  assert.deepEqual(parsed.unavailable, unavailable);
  assert.deepEqual(parsed.identity, identity);
  assert.equal(parsed.pages.length, 1);
  assert.equal(parsed.pages[0].key, 'motion');
});

test('a camera that exposes no readable setting cannot pass the read adapter', async () => {
  const r = await readCamSettings(415, answer(502, {ok: false, status: 'read_unavailable', verification: 'not_written',
    error: 'The camera answered, but no settings pages could be read. Try Read again.', unavailable: [{key: 'motion', label: 'Motion detection', group: 'Motion'}]}), 't');
  assert.equal(r.ok, false);
  assert.match(r.error, /no settings pages could be read/);
});

test('pending baseline history retains the server answer separately from verified camera changes', () => {
  const pending = {at: '2026-10-06T18:16:00Z', setting: 'motion', before: expected, after: null, ok: false,
    answer: 'pending: baseline saved before camera write', by: 'fixture-owner@example.com'};
  const verified = {...pending, after: wanted, ok: true, answer: 'verified: PUT 200/0: Succeed'};
  const parsed = parseSettings({pages: [], recent: [pending, verified]});
  assert.deepEqual(parsed.recent.map(r => ({ok: r.ok, answer: r.answer, after: r.after})), [
    {ok: false, answer: pending.answer, after: null}, {ok: true, answer: verified.answer, after: wanted},
  ]);
});

test('an audit-history warning accompanies a verified save without changing its observed device result', async () => {
  const warning = 'The camera result is shown, but COS could not save the change history.';
  const r = await saveCamSetting(415, 'motion', wanted, answer(200, {...confirmed, warning}), 't', expected);
  assert.equal(r.ok, true);
  assert.equal(r.data.matches, true);
  assert.deepEqual(r.data.data, wanted);
  assert.equal(r.data.warning, warning);
});

test('the last-run adapter preserves an earlier recoverable change and validates its undo identifier', () => {
  const last = {id: 42, at: '2026-10-06T18:16:00Z', status: 'matched', site: 'Fixture site', by: 'fixture-owner@example.com', undone_at: null};
  const r = parseLast({last: {...last, undo_id: 41, undo_at: '2026-10-06T18:10:00Z'}});
  assert.equal(r.id, 42);
  assert.equal(r.undoId, 41);
  assert.equal(r.undoAt, '2026-10-06T18:10:00Z');
  assert.equal('undoId' in parseLast({last}), false); // older responses remain compatible
  for (const undo_id of [null, 0, -1, 1.5, '41']) assert.equal(parseLast({last: {...last, undo_id}}).undoId, null);
});

test('a schedule run keeps the Watchful reading time separate from the camera reading time', () => {
  const r = parseRun({ok: true, action: 'preview', unit: 'SPOTTER 002', run_id: null, checked_at: '2026-10-06T18:16:02Z',
    watchful_checked_at: '2026-10-06T18:16:00Z', compare_refreshed: true, cameras: [{id: 415, camera: 'Fixture camera',
      result: 'matches', checked_at: '2026-10-06T18:16:01Z', compare_refreshed: true, pages: {}}]});
  assert.equal(r.checkedAt, '2026-10-06T18:16:02Z');
  assert.equal(r.watchfulReadAt, '2026-10-06T18:16:00Z');
  assert.equal(r.cameras[0].checkedAt, '2026-10-06T18:16:01Z');
  assert.equal(r.cameras[0].compareRefreshed, true);
});

test('comparison retains every weekday responsible for the reported weekly gap', () => {
  const gaps = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map(day => `${day} 5:00 AM to 7:30 PM`);
  const parsed = parseSched({checkedAt: '2026-10-06T07:26:00Z', watchfulAt: '2026-10-06T06:59:00Z',
    counts: {gap: 1, extra: 0, match: 0, unlinked: 0}, cameras: [{unit: 'SPOTTER 002', camera: 'SPOTTER 002 / Cam 1',
      verdict: 'gap', gapMin: 4350, extraMin: 0, gaps, extras: []}]});
  assert.deepEqual(parsed.cameras[0].gaps, gaps);
  assert.equal(parsed.cameras[0].gapMin, 4350);
});

test('a failed settings read preserves the serial verification failure for the picture editor', async () => {
  for (const status of ['identity_mismatch', 'identity_unverified']) {
    const result = await readCamSettings(415, answer(409, {status, error: 'Identity check failed.'}), 't');
    assert.equal(result.ok, false);
    assert.equal(result.status, status);
  }
});
