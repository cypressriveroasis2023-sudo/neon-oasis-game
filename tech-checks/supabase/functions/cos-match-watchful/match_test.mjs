// node --test tech-checks/supabase/functions/cos-match-watchful/match_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from './match.ts';
const M = R.build ? R : R.default;
const U = '24:00:00';
const plan = (slots = 4, fill = [['00:00:00', '23:59:59']]) => ({ Num: 7, Enabled: 1, Days: [1, 2, 3, 4, 5, 6, 7].map(ID => ({ ID, Num: slots,
  TimeSectionInfos: Array.from({ length: slots }, (_, i) => ({ Begin: fill[i]?.[0] ?? U, End: fill[i]?.[1] ?? U })) })) });
const shield = (slots = 4) => ({ Mode: 0, ShieldWeekPlanInfo: { ShieldDayPlanList: [1, 2, 3, 4, 5, 6, 7].map(ID => ({ ID,
  ShieldTimeSectionList: Array.from({ length: slots }, () => ({ Begin: U, End: U })) })) } });
// Watchful: weekdays armed 00:00-05:00 and 18:00-24:00, weekends all day
const wk = ['00:00:00-05:00:00', '18:00:00-23:59:59'];
const armed = { 0: ['00:00:00-23:59:59'], 1: wk, 2: wk, 3: wk, 4: wk, 5: wk, 6: ['00:00:00-23:59:59'] };

test('seconds and midnight', () => {
  assert.equal(M.toSec('23:59:59'), 86400); assert.equal(M.toSec('24:00:00'), 86400); assert.equal(M.toSec('05:30'), 19800);
  assert.equal(M.fmt(86400), '23:59:59'); assert.equal(M.toSec('25:00:00'), null);
});
test('complement of armed time', () => {
  assert.deepEqual(M.complement([[0, 18000], [64800, 86400]]), [[18000, 64800]]);
  assert.deepEqual(M.complement([[0, 86400]]), []);
  assert.deepEqual(M.complement([]), [[0, 86400]]);
});
test('intrusion follows Watchful, Monday first', () => {
  const b = M.build('intrusion', plan(), armed);
  assert.equal(b.ok, true); assert.equal(b.changed, true);
  const mon = b.data.Days.find(d => d.ID === 1).TimeSectionInfos, sun = b.data.Days.find(d => d.ID === 7).TimeSectionInfos;
  assert.deepEqual(mon.slice(0, 3), [{ Begin: '00:00:00', End: '05:00:00' }, { Begin: '18:00:00', End: '23:59:59' }, { Begin: U, End: U }]);
  assert.deepEqual(sun[0], { Begin: '00:00:00', End: '23:59:59' });
  assert.equal(b.data.Days[0].Num, 4); // slot count kept
  assert.equal(M.matches('intrusion', b.data, armed), true);
  assert.equal(M.matches('intrusion', plan(), armed), false);
});
test('the camera disarm schedule can be lined up too (kept for later, not written today)', () => {
  const b = M.build('disarm', shield(), armed);
  const L = b.data.ShieldWeekPlanInfo.ShieldDayPlanList;
  assert.deepEqual(L.find(d => d.ID === 3).ShieldTimeSectionList[0], { Begin: '05:00:00', End: '18:00:00' });
  assert.equal(M.matches('disarm', b.data, armed), true);
});
// LinkageActions as Helios 012 Cam 001 showed it on 14 Dec 2026 (cut down): light 29 and voice 28 with their own week
const day1 = extra => [1, 2, 3, 4, 5, 6, 7].map(ID => ({ ID, Num: 1, TimeSectionInfos: [{ Enabled: 1, Begin: '00:00:00', End: '23:59:59', ...extra }] }));
const link = () => ({ Num: 4, Actions: [{ Enabled: 1, ActID: 16 }, { Enabled: 1, ActID: 25, ActParam: { Enabled: 1, Interval: 10, Luminance: 50 } },
  { Enabled: 1, ActID: 28, ActParam: { TimeMode: 0, AudioCustomInfo: { Num: 7, Days: day1({ AudioActParamInfo: { AudioFileID: 0, WarnCount: 3, AudioVolume: 242 } }) }, AudioDayNightInfo: { Num: 7 } } },
  { Enabled: 0, ActID: 29, ActParam: { TimeMode: 1, LightCustomInfo: { LightActParamInfo: { Interval: 10 }, LightWeekPlanInfo: { Num: 7, Days: day1({}) } } } }] });
test('light and sound schedules follow Watchful armed time', () => {
  const b = M.buildOutputs(link(), armed);
  assert.equal(b.ok, true); assert.equal(b.changed, true);
  const snd = b.data.Actions.find(a => a.ActID === 28).ActParam.AudioCustomInfo.Days.find(d => d.ID === 2);
  assert.equal(snd.Num, 2);
  assert.deepEqual(snd.TimeSectionInfos[1], { Enabled: 1, Begin: '18:00:00', End: '23:59:59', AudioActParamInfo: { AudioFileID: 0, WarnCount: 3, AudioVolume: 242 } });
  const light = b.data.Actions.find(a => a.ActID === 29);
  assert.equal(light.ActParam.TimeMode, 0);    // set to follow its week plan
  assert.equal(light.Enabled, 0);              // not switched on by COS
  assert.equal(M.outputsMatch(b.data, armed), true);
  assert.equal(M.outputsMatch(link(), armed), false);
  assert.deepEqual(b.data.Actions[1], link().Actions[1]); // other actions untouched
  assert.equal(M.buildOutputs(b.data, armed).changed, false);
});
test('a day with no armed time switches the block off', () => {
  const b = M.buildOutputs(link(), { ...armed, 3: [] });
  const wed = b.data.Actions.find(a => a.ActID === 28).ActParam.AudioCustomInfo.Days.find(d => d.ID === 3);
  assert.equal(wed.TimeSectionInfos.length, 1); assert.equal(wed.TimeSectionInfos[0].Enabled, 0);
  assert.equal(M.outputsMatch(b.data, { ...armed, 3: [] }), true);
});
test('no light or sound schedule on the camera is fine', () => {
  const b = M.buildOutputs({ Actions: [{ ActID: 24, Enabled: 0 }] }, armed);
  assert.equal(b.ok, true); assert.equal(b.changed, false); assert.deepEqual(b.acts, []);
});
test('the nightly check page (Sunday first) is read the same way', () => {
  const sec = l => [...l.map(x => { const [B, E] = x.split('-'); return { Begin: B, End: E }; }), { Begin: U, End: U }];
  const legacy = { DayNum: 7, Day: [0, 1, 2, 3, 4, 5, 6].map(ID => ({ ID, SectionNum: 4, TimeSection: sec(armed[ID]) })) };
  assert.equal(M.legacyMatches(legacy, armed), true);
  legacy.Day[1].TimeSection[0].End = '06:00:00';
  assert.equal(M.legacyMatches(legacy, armed), false);
});
test('already matching is left alone', () => {
  const b1 = M.build('intrusion', plan(), armed); const b2 = M.build('intrusion', b1.data, armed);
  assert.equal(b2.changed, false); assert.equal(b2.data, b1.data);
});
test('too many blocks for the camera is held, never cut short', () => {
  const many = { ...armed, 1: ['01:00:00-02:00:00', '03:00:00-04:00:00', '05:00:00-06:00:00'] };
  const b = M.build('intrusion', plan(2), many);
  assert.equal(b.ok, false); assert.match(b.why, /3 blocks/);
});
test('an odd week is held', () => {
  const p = plan(); p.Days = p.Days.map(d => ({ ...d, ID: d.ID - 1 }));
  assert.equal(M.build('intrusion', p, armed).ok, false);
  assert.equal(M.build('intrusion', plan(), { 1: wk }).ok, false); // Watchful day missing
});
test('disabled slots count as off', () => {
  const p = plan(); p.Days[0].TimeSectionInfos[0].Enabled = 0;
  assert.deepEqual(M.camDay(p.Days[0].TimeSectionInfos), []);
});
test('light and sound switches', () => {
  assert.deepEqual(M.alarmOutputs({ Actions: [{ ActID: 25, Enabled: 1 }, { ActID: 24, Enabled: 0 }, { ActID: 12, Enabled: 1 }] }), { light: true, sound: false });
  assert.deepEqual(M.alarmOutputs({ Actions: [{ ActID: 25, Enabled: 0 }, { ActID: 29, Enabled: 1 }] }), { light: true, sound: null });
  assert.deepEqual(M.alarmOutputs(null), { light: null, sound: null });
});
test('saved values compare the same whatever the key order, and go back in the camera order', () => {
  const cam = { Num: 7, Enabled: 1, Days: [{ ID: 1, Num: 4, TimeSectionInfos: [{ Begin: '08:00:00', End: '17:00:00' }] }] };
  const fromDb = { Days: [{ ID: 1, Num: 4, TimeSectionInfos: [{ End: '17:00:00', Begin: '08:00:00' }] }], Enabled: 1, Num: 7 };
  assert.equal(M.same(cam, fromDb), true);
  assert.equal(M.same(cam, { ...fromDb, Enabled: 0 }), false);
  assert.equal(JSON.stringify(M.orderLike(cam, fromDb)), JSON.stringify(cam));
});
