// Holiday schedule writers: the pure rules shared by holiday-schedule-window and holiday-nvr-window.
// James Martin, 10 Dec 2026: restore every camera that was changed, require the device's own success,
// reject a broken saved NVR schedule, alert IT (James on Bcc) once per phase.
import test from 'node:test';
import assert from 'node:assert/strict';
import {alertItems, alertMail, applyUnits, awaitingRestore, Hold, missingOriginals, phaseRows, restoreDueFor, runStep, validNvrWeekPlan, writeAccepted} from '../../supabase/functions/holiday-shared/holiday.ts';

const row = (unit_key, applied_at = null, restored_at = null, restore_due = null) => ({unit_key, applied_at, restored_at, restore_due});
const ok = '2026-12-10T16:20:37Z';
const choices = [
  {unit_key: 'HELIOS 012', choice: 'closed_both_holidays', approved_at: ok},
  {unit_key: 'SPOTTER 221', choice: 'closed_christmas', approved_at: ok},
  {unit_key: 'RANGER 004', choice: 'closed_whole_break', approved_at: ok},
  {unit_key: 'SNIPER 1', choice: 'no_change', approved_at: ok},
  {unit_key: 'NOT APPROVED', choice: 'closed_both_holidays', approved_at: null},
];

test('apply picks only sites whose current answer needs the phase', () => {
  const rows = [row('HELIOS 012'), row('SPOTTER 221'), row('RANGER 004'), row('SNIPER 1'), row('NOT ASKED')];
  assert.deepEqual(phaseRows('apply_christmas', rows, choices).map(r => r.unit_key), ['HELIOS 012', 'SPOTTER 221', 'RANGER 004']);
  assert.deepEqual(phaseRows('apply_newyear', rows, choices).map(r => r.unit_key), ['HELIOS 012', 'RANGER 004']);
});

test('restore puts back what was applied, even after the customer changes the answer', () => {
  const t = '2026-12-24T23:31:00Z', back = '2026-12-26T13:05:00Z';
  const rows = [row('SNIPER 1', t), row('HELIOS 012', t), row('NEVER APPLIED'), row('ALREADY BACK', t, back)];
  // SNIPER 1 now says no_change, but it was applied: it must come back.
  assert.deepEqual(phaseRows('restore_christmas', rows, choices).map(r => r.unit_key), ['SNIPER 1', 'HELIOS 012']);
});

test('the Christmas restore leaves a whole-break site on 24/7; the New Year restore puts it back', () => {
  const t = '2026-12-24T23:31:00Z';
  const rows = [row('RANGER 004', t, null, restoreDueFor('apply_christmas', 'closed_whole_break')),
    row('HELIOS 012', t, null, restoreDueFor('apply_christmas', 'closed_both_holidays'))];
  assert.deepEqual(phaseRows('restore_christmas', rows, choices).map(r => r.unit_key), ['HELIOS 012']);
  assert.deepEqual(phaseRows('restore_newyear', rows, choices).map(r => r.unit_key), ['RANGER 004', 'HELIOS 012']);
});

test('a site restored at Christmas and applied again at New Year is restored again', () => {
  const r = row('HELIOS 012', '2026-12-31T23:31:00Z', '2026-12-26T13:05:00Z');
  assert.equal(awaitingRestore(r), true);
  assert.equal(awaitingRestore(row('HELIOS 012', '2026-12-24T23:31:00Z', '2026-12-26T13:05:00Z')), false);
  assert.deepEqual(phaseRows('restore_newyear', [r], choices).length, 1);
});

test('a units filter narrows both apply and restore', () => {
  const rows = [row('HELIOS 012', '2026-12-24T23:31:00Z'), row('SPOTTER 221', '2026-12-24T23:31:00Z')];
  assert.deepEqual(phaseRows('restore_christmas', rows, choices, ['helios 012']).map(r => r.unit_key), ['HELIOS 012']);
  assert.deepEqual(phaseRows('apply_christmas', rows, choices, ['SPOTTER 221']).map(r => r.unit_key), ['SPOTTER 221']);
});

test('a write counts only when the device says success', () => {
  assert.equal(writeAccepted({http: 200, ResponseCode: 0, StatusCode: 0, StatusString: 'Succeed'}), true);
  assert.equal(writeAccepted({http: 200, ResponseCode: 0}), true);
  assert.equal(writeAccepted({http: 200, ResponseCode: 0, StatusCode: 1}), false);
  assert.equal(writeAccepted({http: 200, ResponseCode: 3}), false);
  assert.equal(writeAccepted({http: 200}), false);
  assert.equal(writeAccepted({http: 500, ResponseCode: 0}), false);
  assert.equal(writeAccepted(null), false);
});

const day = (ID, n = 1) => ({ID, Num: n, TimeSectionInfos: Array.from({length: n}, (_, i) => ({Begin: i ? '18:00:00' : '00:00:00', End: i ? '24:00:00' : '06:00:00', ArmingType: 0}))});
const plan = days => ({Num: days.length, Days: days});

test('the NVR check accepts the saved shape and refuses a broken one', () => {
  assert.equal(validNvrWeekPlan(plan([1, 2, 3, 4, 5, 6, 7, 8].map(i => day(i, i < 6 ? 2 : 1)))), null);
  assert.equal(validNvrWeekPlan(plan([1, 2, 3, 4, 5, 6, 7].map(i => day(i)))), null, 'day 8 is optional');
  assert.match(validNvrWeekPlan(plan([1, 2, 3, 4, 5, 6].map(i => day(i)))), /day 7 missing/);
  assert.match(validNvrWeekPlan(plan([1, 1, 2, 3, 4, 5, 6, 7].map(i => day(i)))), /listed twice/);
  assert.match(validNvrWeekPlan({Num: 9, Days: [1, 2, 3, 4, 5, 6, 7, 8].map(i => day(i))}), /day count/);
  assert.match(validNvrWeekPlan(plan([1, 2, 3, 4, 5, 6, 7].map(i => ({...day(i), Num: 2})))), /section count/);
  assert.match(validNvrWeekPlan(plan([1, 2, 3, 4, 5, 6, 9].map(i => day(i)))), /bad day ID/);
  assert.match(validNvrWeekPlan(plan([1, 2, 3, 4, 5, 6, 7].map(i => ({...day(i), TimeSectionInfos: [{Begin: '25:00:00', End: '24:00:00'}]})))), /bad time/);
});

test('alerts: held and failed at once; unreachable only on the last call; each camera once', () => {
  const results = [
    {unit: 'HELIOS 012', camera: 'Cam 1', camera_device_id: 3313, result: 'held', detail: 'COS address changed'},
    {unit: 'HELIOS 012', camera: 'Cam 2', camera_device_id: 3314, result: 'unreachable', detail: 'timeout'},
    {unit: 'HELIOS 012', camera: 'Cam 3', camera_device_id: 3315, result: 'written_verified'},
    {unit: 'RANGER 004', camera: 'Cam 1', camera_device_id: 77, result: 'written_NOT_verified', detail: 'readback DOES NOT match'},
  ];
  assert.deepEqual(alertItems(results, 'camera', false, new Set()).map(x => x.key), ['cam:3313', 'cam:77']);
  assert.deepEqual(alertItems(results, 'camera', true, new Set()).map(x => x.key), ['cam:3313', 'cam:3314', 'cam:77']);
  assert.deepEqual(alertItems(results, 'camera', true, new Set(['cam:3313', 'cam:77'])).map(x => x.key), ['cam:3314']);
  const nvr = alertItems([{unit: 'SPOTTER 221', nvr_id: 399, channel: 2, result: 'held', detail: 'x'}], 'nvr', false, new Set());
  assert.deepEqual(nvr.map(x => [x.key, x.what]), [['nvr:399/2', 'NVR channel 2']]);
});

test('the alert email goes to IT with James on Bcc and names each camera', () => {
  const items = alertItems([{unit: 'HELIOS 012', camera: 'Cam 1', camera_device_id: 3313, result: 'held', detail: 'COS address changed'}], 'camera', false, new Set());
  const m = alertMail('restore_christmas', 'camera', items, 'IT@camerasonsite.com', 'jmartin@camerasonsite.com');
  assert.deepEqual([m.to, m.cc, m.bcc], [['IT@camerasonsite.com'], [], ['jmartin@camerasonsite.com']]);
  assert.match(m.subject, /Christmas holiday schedule OFF.*1 need a person/);
  assert.match(m.body, /HELIOS 012 \/ Cam 1: held/);
  assert.match(m.body, /still be on the 24-hour holiday schedule/);
});

// ---- review of #732 (GPT, 10 Dec): approvals, saved restore date, missing originals, lost reply ----

test('apply uses approved answers only', () => {
  const rows = [row('HELIOS 012'), row('NOT APPROVED')];
  assert.deepEqual(phaseRows('apply_christmas', rows, choices).map(r => r.unit_key), ['HELIOS 012']);
  assert.deepEqual(applyUnits('apply_newyear', choices), ['HELIOS 012', 'RANGER 004']);
});

test('the restore date is the one saved at apply: an answer edited later cannot postpone it', () => {
  // GPT's case: Christmas-only at apply, answer changed to whole break before Dec 26.
  const due = restoreDueFor('apply_christmas', 'closed_christmas');
  assert.equal(due, 'restore_christmas');
  const r = row('SPOTTER 221', '2026-12-24T23:31:00Z', null, due);
  const edited = choices.map(c => c.unit_key === 'SPOTTER 221' ? {...c, choice: 'closed_whole_break'} : c);
  assert.deepEqual(phaseRows('restore_christmas', [r], edited).map(x => x.unit_key), ['SPOTTER 221']);
  // ...nor skip it: a row due at Christmas that was missed is still picked up at New Year.
  assert.equal(phaseRows('restore_newyear', [r], edited).length, 1);
  // A row due at New Year is not touched at Christmas.
  assert.equal(phaseRows('restore_christmas', [row('RANGER 004', '2026-12-24T23:31:00Z', null, 'restore_newyear')], choices).length, 0);
  assert.equal(restoreDueFor('apply_newyear', 'closed_christmas'), 'restore_newyear');
});

test('an approved camera with no saved original is reported held, not dropped', () => {
  const devices = [
    {id: 3313, unit_key: 'HELIOS 012', device_name: 'Helios 012 / Cam 001', device_model: 'ALI-PB50-LUAIS-D'},
    {id: 3315, unit_key: 'HELIOS 012', device_name: 'Helios 012 / PTZ Cam 003 & 004', device_model: 'ALI-PZ40-UZAI-D'},
    {id: 399, unit_key: 'SPOTTER 221', device_name: 'Spotter 221', device_model: 'ALI-NR040F-1'},
  ];
  const cams = missingOriginals('camera', ['HELIOS 012', 'SPOTTER 221', 'GHOST 1'], devices, new Set([3313]));
  assert.deepEqual(cams.map(m => [m.unit, m.camera_device_id, m.result]),
    [['HELIOS 012', 3315, 'held'], ['GHOST 1', null, 'held']], 'NVR units are left to the NVR writer');
  assert.deepEqual(missingOriginals('nvr', ['SPOTTER 221'], devices, new Set()).map(m => m.camera_device_id), [399]);
  assert.deepEqual(missingOriginals('nvr', ['SPOTTER 221'], devices, new Set([399])), []);
  const keys = alertItems([...cams.map(m => ({...m})), {unit: 'SPOTTER 221', nvr_id: 399, channel: null, result: 'held'}].slice(0, 2), 'camera', false, new Set()).map(x => x.key);
  assert.deepEqual(keys, ['unit:GHOST 1', 'cam:3315']);
  assert.deepEqual(alertItems([{unit: 'SPOTTER 221', nvr_id: 399, channel: null, result: 'held'}], 'nvr', false, new Set()).map(x => [x.key, x.what]), [['nvr:399/all', 'NVR (all channels)']]);
});

/** A camera in memory: the schedule it holds, and what each save wrote to its record. */
function fakeCamera({holds, writeFails = false, acceptsBeforeFailing = true}) {
  const cam = {holds, saved: []};
  const canon = p => JSON.stringify(p);
  return {cam, step: (kind, live = true) => runStep({
    kind, live, restoreDue: 'restore_christmas', original: 'NORMAL', holiday: '24/7', canon,
    read: async () => cam.holds,
    write: async plan => {
      if (writeFails) { if (acceptsBeforeFailing) cam.holds = plan; throw new Error('reply lost (timeout)'); }
      cam.holds = plan; return {http: 200, ResponseCode: 0, StatusCode: 0};
    },
    save: async patch => { cam.saved.push(patch); },
  })};
}
const record = saved => Object.assign({unit_key: 'HELIOS 012'}, ...saved);

test('lost reply: the camera took the write, the reply never came, and the restore still finds it', async () => {
  const {cam, step} = fakeCamera({holds: 'NORMAL', writeFails: true});
  await assert.rejects(step('apply'), /reply lost/);
  assert.equal(cam.holds, '24/7', 'the camera did change');
  const r = record(cam.saved);
  assert.equal(r.applied_verified, false);
  assert.equal(r.restore_due, 'restore_christmas');
  assert.equal(phaseRows('restore_christmas', [r], choices).length, 1, 'saved before the write, so the restore picks it up');
  // The restore then reads the camera, finds the holiday plan, and puts the original back.
  const back = fakeCamera({holds: cam.holds});
  assert.equal((await back.step('restore')).result, 'written_verified');
  assert.equal(back.cam.holds, 'NORMAL');
});

test('lost reply on a write the camera refused: the restore finds the original and only marks it done', async () => {
  const {cam, step} = fakeCamera({holds: 'NORMAL', writeFails: true, acceptsBeforeFailing: false});
  await assert.rejects(step('apply'), /reply lost/);
  assert.equal(phaseRows('restore_christmas', [record(cam.saved)], choices).length, 1);
  const back = fakeCamera({holds: cam.holds});
  assert.equal((await back.step('restore')).result, 'already_in_place');
  assert.equal(back.cam.saved.at(-1).restored_verified, true);
});

test('the step saves the restore obligation before writing, and nothing at all on a dry run', async () => {
  const {cam, step} = fakeCamera({holds: 'NORMAL'});
  const res = await step('apply');
  assert.equal(res.result, 'written_verified');
  assert.deepEqual([cam.saved[0].applied_verified, cam.saved[0].last_error], [false, 'apply sent, not yet confirmed']);
  assert.deepEqual([cam.saved[1].applied_verified, cam.saved[1].last_error], [true, null]);
  const dry = fakeCamera({holds: 'NORMAL'});
  assert.equal((await dry.step('apply', false)).result, 'would_write');
  assert.deepEqual(dry.cam.saved, []);
  assert.equal(dry.cam.holds, 'NORMAL');
});

test('a camera someone changed by hand is held, not overwritten', async () => {
  const {cam, step} = fakeCamera({holds: 'SOMETHING ELSE'});
  await assert.rejects(step('apply'), e => e instanceof Hold);
  await assert.rejects(fakeCamera({holds: 'SOMETHING ELSE'}).step('restore'), e => e instanceof Hold);
  assert.deepEqual(cam.saved, []);
});
