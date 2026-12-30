// node --experimental-strip-types --test autofix_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { afterRestart, decide, dueNow, FIRST_HOUR, listed, PHYSICAL, seedRows } from './autofix.ts';
import { mailFor, sdKind } from './rules.ts';

const row = (o = {}) => ({ id: 1, day: '2026-12-29', unit_key: 'SPOTTER 292', camera_device_id: 123, kind: 'recorder', problem: 'none', nights: 3, state: 'new', restarted_at: null, tries: 0, ...o });
const AT8 = Date.parse('2026-12-30T14:00:00Z');   // 8:00 AM Central

test('only card problems and unreadable cameras in the field are worked on, never power, Tech scheduled or the shop', () => {
  const cams = [
    { id: 1, unit: 'SOLARSPOTTER 009', placement: 'FIELD', verdict: 'red', recordedS: 0, nights: 1 },
    { id: 2, unit: 'SPOTTER 292', placement: 'FIELD', verdict: 'red', recordedS: 0, nights: 3, recorder: true },
    { id: 3, unit: 'SPOTTER 260', placement: 'FIELD', verdict: 'amber', cause: 'somecams', recordedS: 54000, nights: 19 },
    { id: 4, unit: 'SPOTTER 263', placement: 'FIELD', verdict: 'login', recordedS: null, nights: 9 },
    { id: 5, unit: 'HELIOS 012', placement: 'FIELD', verdict: 'amber', cause: 'power', recordedS: 50000 },
    { id: 6, unit: 'RANGER 007', placement: 'FIELD', verdict: 'offline', recordedS: null },
    { id: 7, unit: 'SHOP 1', placement: 'SHOP', verdict: 'red', recordedS: 0 },
    { id: 8, unit: 'SS040', placement: 'FIELD', verdict: 'amber', cause: 'cos', recordedS: 83000 },
    { id: 9, unit: 'LATER', placement: 'FIELD', verdict: 'red', recordedS: 0 },
  ];
  const s = seedRows(cams, [{ unit: 'LATER' }]);
  assert.deepEqual(s.map(x => [x.id, x.kind, x.problem]), [[1, 'camera', 'none'], [2, 'recorder', 'none'], [3, 'camera', 'partial'], [4, 'camera', 'access']]);
});

test('recording again: fixed, and it leaves the count', () => {
  const st = decide(row(), { reached: true, recording: true, live: 4, total: 4 }, AT8, 8);
  assert.equal(st.state, 'fixed'); assert.match(st.note, /recording again/);
  assert.equal(sdKind({ verdict: 'red', recordedS: 0, fix: { state: 'fixed' } }), 'fixed');
  assert.equal(sdKind({ verdict: 'red', recordedS: 0, fix: { state: 'physical' } }), 'card');
  assert.equal(sdKind({ verdict: 'offline', fix: { state: 'fixed' } }), 'power');
});

test('not recording: no restart before 7 AM, one restart after', () => {
  assert.equal(decide(row(), { reached: true, recording: false, live: 1, total: 4 }, AT8, 6).state, 'new');
  const st = decide(row(), { reached: true, recording: false, live: 1, total: 4 }, AT8, 8);
  assert.deepEqual([st.state, st.restart], ['restart_due', true]);
});

test('after the restart: wait, then fixed or somebody needs to look', () => {
  const r = row({ state: 'restarting', restarted_at: new Date(AT8 - 3 * 60000).toISOString() });
  assert.equal(decide(r, { reached: false }, AT8, 8).state, 'restarting');              // recorder: 10 min
  const late = row({ state: 'restarting', restarted_at: new Date(AT8 - 12 * 60000).toISOString() });
  assert.equal(decide(late, { reached: true, recording: true, live: 4, total: 4 }, AT8, 8).state, 'fixed');
  const no = decide(late, { reached: true, recording: false, live: 2, total: 4 }, AT8, 8);
  assert.equal(no.state, 'physical'); assert.match(no.why, /still not recording \(2 of 4 cameras recording\)/);
  const gone = row({ state: 'restarting', restarted_at: new Date(AT8 - 30 * 60000).toISOString() });
  assert.match(decide(gone, { reached: false }, AT8, 8).why, /has not come back/);
});

test('a camera losing part of the day night after night is a visit, not a restart', () => {
  const st = decide(row({ kind: 'camera', problem: 'partial', nights: 19 }), { reached: true, recording: true, live: 1, total: 1 }, AT8, 8);
  assert.equal(st.state, 'physical'); assert.match(st.why, /19 nights in a row/);
  assert.equal(decide(row({ kind: 'camera', problem: 'partial', nights: 1 }), { reached: true, recording: true, live: 1, total: 1 }, AT8, 8).state, 'fixed');
});

test('a login turned away, or no answer three times, is a visit', () => {
  assert.equal(decide(row({ kind: 'camera' }), { reached: false, refused: true }, AT8, 8).state, 'physical');
  assert.equal(decide(row({ kind: 'camera' }), { reached: false, error: 'Request timed out' }, AT8, 8).state, 'new');
  assert.equal(decide(row({ kind: 'camera', tries: 3 }), { reached: false, error: 'Request timed out' }, AT8, 8).state, 'physical');
  assert.equal(decide(row({ kind: 'camera', problem: 'access', nights: 9 }), { reached: false, error: 'Storage unreadable' }, AT8, 8).state, 'physical');
});

test('the restart answer', () => {
  assert.equal(afterRestart(row(), 200, { ok: true, state: 'sent' }).state, 'restarting');
  assert.equal(afterRestart(row(), 409, { ok: false, code: 'too_soon', message: 'Wait 8 minutes.' }).state, 'restart_due');
  const st = afterRestart(row(), 409, { ok: false, code: 'identity', message: 'The recorder at this address is not the one COS has. Nothing was sent.' });
  assert.equal(st.state, 'physical'); assert.doesNotMatch(st.why, /Nothing was sent/);
});

test('listed: any overlap with the window', () => {
  assert.equal(listed([{ b: 10, e: 20 }], 15, 30), true);
  assert.equal(listed([{ b: 10, e: 20 }], 21, 30), false);
});

test('the morning email says what COS fixed and which units need a visit', () => {
  const cam = (unit, verdict, fix, extra = {}) => ({ id: Math.random(), unit, camera: unit + ' / Cam 1', placement: 'FIELD', customer: 'Site', verdict, reason: 'No recordings', recordedS: 0, nights: 3, fix, ...extra });
  const m = mailFor({ day: '2026-12-29', counts: { field: 3, green: 0 }, followups: true, cameras: [
    cam('SPOTTER 292', 'red', { state: 'physical', why: 'COS restarted the recorder at 7:04 AM, but it is still not recording.' }),
    cam('SOLARSPOTTER 009', 'red', { state: 'fixed', note: 'COS restarted the camera at 7:06 AM and it is recording again.' }),
    cam('SPOTTER 260', 'red', { state: 'restarting', note: null }),
  ] }, ['a@b.co']);
  assert.match(m.subject, /2 card problems/);
  assert.match(m.body, /1 unit fixed by COS this morning/);
  assert.match(m.body, /FIXED BY COS THIS MORNING[\s\S]*SOLARSPOTTER 009[\s\S]*recording again/);
  assert.match(m.body, new RegExp(PHYSICAL.replace('.', '\\.') + ' COS restarted the recorder'));
  assert.ok(m.body.indexOf('SPOTTER 292') < m.body.indexOf('SPOTTER 260'));      // the visit first
  assert.match(m.html, /color:#ff8a8a;font-weight:bold[^>]*>Somebody needs to physically look/);
});

test('5 AM first look: one look per camera before 7, no restart, says it needs a visit if 7:00 does not fix it', () => {
  assert.equal(FIRST_HOUR, 5);
  assert.equal(dueNow({ checked_at: null }, 5), true);
  assert.equal(dueNow({ checked_at: '2026-12-31T11:01:00Z' }, 5), false);
  assert.equal(dueNow({ checked_at: '2026-12-31T11:01:00Z' }, 6), false);
  assert.equal(dueNow({ checked_at: '2026-12-31T11:01:00Z' }, 7), true);
  const f = { id: 1, day: '2026-12-30', unit_key: 'SPOTTER 292', camera_device_id: 9, kind: 'recorder', problem: 'none', nights: 1, state: 'new', restarted_at: null, tries: 0, checked_at: null };
  const at5 = Date.parse('2026-12-31T11:01:00Z');
  const s = decide(f, { reached: true, recording: false, live: 1, total: 4 }, at5, 5);
  assert.equal(s.state, 'new');
  assert.equal(s.restart, undefined);
  assert.match(s.note, /^Not recording at 5:01 AM \(1 of 4 cameras recording\)\. COS restarts it at 7:00 AM; if that does not fix it, it needs a visit\.$/);
  assert.equal(decide(f, { reached: true, recording: true }, at5, 5).state, 'fixed');
  assert.equal(decide({ ...f, problem: 'partial', nights: 4 }, { reached: true, recording: true }, at5, 5).state, 'physical');
});
