import test from 'node:test';
import assert from 'node:assert/strict';
import * as importedVerification from './verification.ts';
const {sameJson, validateSetting, verifyObserved} = importedVerification.sameJson ? importedVerification : importedVerification.default;

const clone = value => JSON.parse(JSON.stringify(value));
const week = (withEnabled = false) => ({Num: 7, Enabled: 1, Days: [1, 2, 3, 4, 5, 6, 7].map(ID => ({ID, Num: 4,
  TimeSectionInfos: Array.from({length: 4}, (_, i) => ({...(withEnabled ? {Enabled: i ? 0 : 1} : {}),
    Begin: i ? '24:00:00' : '00:00:00', End: i ? '24:00:00' : '23:59:59'}))}))});
const link = () => ({Num: 2, Actions: [
  {ActID: 28, Enabled: 1, ActParam: {TimeMode: 0, AudioCustomInfo: week(true)}},
  {ActID: 29, Enabled: 0, ActParam: {TimeMode: 0, LightCustomInfo: {LightWeekPlanInfo: week(true)}}},
]});

test('canonical equality ignores object key order and preserves array order and types', () => {
  assert.equal(sameJson({Days: [{ID: 1, Enabled: 0}], Num: 1}, {Num: 1, Days: [{Enabled: 0, ID: 1}]}), true);
  assert.equal(sameJson([1, 2], [2, 1]), false);
  assert.equal(sameJson({Enabled: 0}, {Enabled: false}), false);
});

test('only matching observed JSON is verified; missing and different observations are distinct', () => {
  assert.equal(verifyObserved({Enabled: 0}, undefined), 'unknown');
  assert.equal(verifyObserved({Enabled: 0}, null), 'unknown');
  assert.equal(verifyObserved({Enabled: 0}, {Enabled: 1}), 'mismatch');
  assert.equal(verifyObserved({Enabled: 0, Num: 1}, {Num: 1, Enabled: 0}), 'verified');
});

test('known weekly plans allow all-day time, unused slots and explicit disabled slots', () => {
  assert.equal(validateSetting('intrusionPlan', week()), null);
  assert.equal(validateSetting('motionPlan', week(true)), null);
  assert.equal(validateSetting('intrusionLink', link()), null);
  const disabled = week(true);
  disabled.Days[0].TimeSectionInfos[1] = {Enabled: false, Begin: '08:00:00', End: '10:00:00'};
  assert.equal(validateSetting('motionPlan', disabled), null);
});

test('duplicate days, missing days and mismatching counts cannot be manually saved', () => {
  const duplicate = week(); duplicate.Days[6].ID = 1;
  assert.match(validateSetting('intrusionPlan', duplicate), /exactly once/);
  const missing = week(); missing.Days.pop(); missing.Num = 6;
  assert.match(validateSetting('intrusionPlan', missing), /seven days/);
  const count = week(); count.Days[0].Num = 3;
  assert.match(validateSetting('intrusionPlan', count), /Num must match/);
});

test('invalid, empty, reversed and overlapping active times are rejected', () => {
  for (const [begin, end] of [['25:00:00', '26:00:00'], ['18:00:00', '06:00:00'], ['12:00:00', '12:00:00'], ['not a time', '17:00:00']]) {
    const value = week(); Object.assign(value.Days[0].TimeSectionInfos[0], {Begin: begin, End: end});
    assert.notEqual(validateSetting('intrusionPlan', value), null, `${begin} to ${end}`);
  }
  const value = week(); value.Days[0].TimeSectionInfos[1] = {Begin: '08:00:00', End: '09:00:00'};
  assert.match(validateSetting('intrusionPlan', value), /must not overlap/);
});

test('touching windows are valid and unrecognized enable values are rejected', () => {
  const value = week(true), slots = value.Days[0].TimeSectionInfos;
  Object.assign(slots[0], {Begin: '00:00:00', End: '06:00:00'});
  Object.assign(slots[1], {Enabled: 1, Begin: '06:00:00', End: '09:00:00'});
  assert.equal(validateSetting('motionPlan', value), null);
  slots[1].Enabled = '0';
  assert.match(validateSetting('motionPlan', value), /Enabled/);
});

test('scheduled outputs require a known mode and a valid separate week for each action', () => {
  const value = link(); delete value.Actions[0].ActParam.TimeMode;
  assert.match(validateSetting('intrusionLink', value), /explicitly/);
  value.Actions[0].ActParam.TimeMode = 1;
  assert.equal(validateSetting('intrusionLink', value), null);
  value.Actions[1].ActParam.LightCustomInfo.LightWeekPlanInfo.Days[6].ID = 1;
  assert.match(validateSetting('intrusionLink', value), /Light schedule.*exactly once/);
});

test('scheduled output slots need explicit switches; duplicate actions and wrong action count fail', () => {
  const noSwitch = link(); delete noSwitch.Actions[0].ActParam.AudioCustomInfo.Days[0].TimeSectionInfos[0].Enabled;
  assert.match(validateSetting('intrusionLink', noSwitch), /Enabled/);
  const duplicate = link(); duplicate.Actions.push(clone(duplicate.Actions[0])); duplicate.Num++;
  assert.match(validateSetting('intrusionLink', duplicate), /at most once/);
  const count = link(); count.Num = 1;
  assert.match(validateSetting('intrusionLink', count), /action count/);
});

test('validation leaves unrelated pages and non-scheduled intrusion actions to their existing shape rules', () => {
  assert.equal(validateSetting('picture', {Days: 'not a schedule', Enabled: 9}), null);
  assert.equal(validateSetting('intrusionLink', {Num: 1, Actions: [{ActID: 16, Enabled: 1}]}), null);
});
