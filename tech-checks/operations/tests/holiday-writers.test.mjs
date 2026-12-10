// Holiday schedule writers: the pure rules shared by holiday-schedule-window and holiday-nvr-window.
// James Martin, 10 Dec 2026: restore every camera that was changed, require the device's own success,
// reject a broken saved NVR schedule, alert IT (James on Bcc) once per phase.
import test from 'node:test';
import assert from 'node:assert/strict';
import {alertItems, alertMail, awaitingRestore, phaseRows, validNvrWeekPlan, writeAccepted} from '../../supabase/functions/holiday-shared/holiday.ts';

const row = (unit_key, applied_at = null, restored_at = null) => ({unit_key, applied_at, restored_at});
const choices = [
  {unit_key: 'HELIOS 012', choice: 'closed_both_holidays'},
  {unit_key: 'SPOTTER 221', choice: 'closed_christmas'},
  {unit_key: 'RANGER 004', choice: 'closed_whole_break'},
  {unit_key: 'SNIPER 1', choice: 'no_change'},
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
  const rows = [row('RANGER 004', '2026-12-24T23:31:00Z'), row('HELIOS 012', '2026-12-24T23:31:00Z')];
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
