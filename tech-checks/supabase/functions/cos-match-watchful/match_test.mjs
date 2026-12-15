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
test('a switch alone is not a plan, but a valid light-only or sound-only plan follows the same regular week', () => {
  const b = M.buildOutputs({ Actions: [{ ActID: 24, Enabled: 0 }] }, armed);
  assert.equal(b.ok, false); assert.match(b.why, /no independent light or sound warning week plan/);
  assert.equal(M.outputsMatch({ Actions: [] }, armed), false);
  for (const missing of [28, 29]) {
    const l = link(); l.Actions = l.Actions.filter(a => a.ActID !== missing);
    assert.equal(M.outputsMatch(l, armed), false);
    assert.match(M.buildOutputs(l, armed).why, /action count/);
    l.Num = l.Actions.length;
    const built = M.buildOutputs(l, armed);
    assert.equal(built.ok, true);
    assert.deepEqual(built.acts.map(a => a.act), [missing === 29 ? 'sound' : 'light']);
    assert.equal(M.outputsMatch(built.data, armed, built.data), true);
    assert.equal(M.outputsMatch(built.data, armed, M.buildOutputs(link(), armed).data), false);
    assert.equal(M.buildOutputs(built.data, armed).changed, false);
  }
});
test('the nightly check page (Sunday first) is read the same way', () => {
  const sec = l => Array.from({ length: 4 }, (_, i) => { const [B, E] = l[i]?.split('-') ?? [U, U]; return { Begin: B, End: E }; });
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

const allDay = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, ['00:00:00-23:59:59']]));
const legacyOf = p => ({ DayNum: 7, Day: p.Days.map(d => ({ ID: M.wdayOf(d.ID), SectionNum: d.TimeSectionInfos.length, TimeSection: structuredClone(d.TimeSectionInfos) })) });

test('duplicate or missing day IDs fail both preview and readback on every schedule format', () => {
  const p = plan(); p.Days[6].ID = 1;
  assert.equal(M.build('intrusion', p, allDay).ok, false);
  assert.equal(M.matches('intrusion', p, allDay), false);
  const l = M.buildOutputs(link(), allDay).data;
  M.outputDays(l.Actions.find(a => a.ActID === 28))[6].ID = 1;
  assert.equal(M.buildOutputs(l, allDay).ok, false);
  assert.equal(M.outputsMatch(l, allDay), false);
  const legacy = legacyOf(plan()); legacy.Day[0].ID = legacy.Day[1].ID;
  assert.equal(M.legacyMatches(legacy, allDay), false);
  assert.equal(M.comparisonSafe(legacy), false);
  const malformed = legacyOf(plan()); malformed.Day.find(d => d.ID === 0).ID = null;
  assert.equal(M.legacyMatches(malformed, allDay), false);
  const booleanDay = plan(); booleanDay.Days[0].ID = true;
  assert.equal(M.matches('intrusion', booleanDay, allDay), false);
});

test('numeric, boolean and string off flags never contribute detection time', () => {
  for (const off of [0, false, '0']) {
    const p = plan(); p.Days[0].TimeSectionInfos[0].Enabled = off;
    assert.deepEqual(M.camDay(p.Days[0].TimeSectionInfos), []);
    assert.equal(M.matches('intrusion', p, allDay), false);
    const legacy = legacyOf(p);
    assert.equal(M.legacyMatches(legacy, allDay), false);
    assert.equal(M.comparisonSafe(legacy), false);
  }
  for (const unknown of [null, 'yes', 2]) {
    const p = plan(); p.Days[0].TimeSectionInfos[0].Enabled = unknown;
    assert.equal(M.build('intrusion', p, allDay).ok, false);
    assert.equal(M.matches('intrusion', p, allDay), false);
  }
});

test('the intrusion root switch is preserved and distinct from the times comparison', () => {
  const p = plan(); p.Enabled = false;
  assert.equal(M.matches('intrusion', p, allDay), true);
  const b = M.build('intrusion', p, armed);
  assert.equal(b.ok, true); assert.equal(b.data.Enabled, false);
  assert.equal(M.enabled(b.data.Enabled), false);
});

test('missing or unknown warning modes and switches cannot default to a verified week plan', () => {
  for (const mode of [undefined, null, 2, 'auto']) {
    const l = M.buildOutputs(link(), allDay).data;
    l.Actions.find(a => a.ActID === 28).ActParam.TimeMode = mode;
    assert.equal(M.outputsMatch(l, allDay), false);
    assert.equal(M.buildOutputs(l, allDay).ok, false);
  }
  const l = link(); delete l.Actions.find(a => a.ActID === 29).Enabled;
  assert.equal(M.buildOutputs(l, armed).ok, false);
  assert.equal(M.alarmOutputs(l).light, null);
});

test('warning periods with different clips, counts or volumes are held when times need changing', () => {
  const l = link();
  const days = M.outputDays(l.Actions.find(a => a.ActID === 28));
  const morning = days[0].TimeSectionInfos[0];
  morning.End = '05:00:00'; morning.AudioActParamInfo = { AudioFileID: 0, WarnCount: 1, AudioVolume: 20 };
  days[0].TimeSectionInfos.push({ Enabled: 1, Begin: '18:00:00', End: '23:59:59', AudioActParamInfo: { AudioFileID: 2, WarnCount: 3, AudioVolume: 90 } });
  days[0].Num = 2;
  const original = structuredClone(l);
  const b = M.buildOutputs(l, allDay);
  assert.equal(b.ok, false); assert.match(b.why, /different settings.*day 1/);
  assert.deepEqual(l, original);
  // An already matching day keeps its distinct periods. No template replaces them.
  const keep = M.buildOutputs(l, armed);
  assert.equal(keep.ok, true);
  assert.deepEqual(M.outputDays(keep.data.Actions.find(a => a.ActID === 28))[0], days[0]);
});

test('readback verifies the retained warning switch, clip, count, volume and other actions', () => {
  const expected = M.buildOutputs(link(), armed).data;
  const changes = [
    l => { l.Actions.find(a => a.ActID === 29).Enabled = 1; },
    l => { M.outputDays(l.Actions.find(a => a.ActID === 28))[0].TimeSectionInfos[0].AudioActParamInfo.AudioFileID = 2; },
    l => { M.outputDays(l.Actions.find(a => a.ActID === 28))[0].TimeSectionInfos[0].AudioActParamInfo.WarnCount = 7; },
    l => { M.outputDays(l.Actions.find(a => a.ActID === 28))[0].TimeSectionInfos[0].AudioActParamInfo.AudioVolume = 12; },
    l => { l.Actions.find(a => a.ActID === 25).ActParam.Luminance = 99; },
  ];
  for (const change of changes) {
    const observed = structuredClone(expected); change(observed);
    assert.equal(M.outputsMatch(observed, armed), true); // times alone still match
    assert.equal(M.outputsMatch(observed, armed, expected), false);
  }
  const reordered = Object.fromEntries(Object.entries(expected).reverse());
  assert.equal(M.outputsMatch(reordered, armed, expected), true);
});

test('the native and legacy read must agree even when the native schedule already matched', () => {
  const native = M.build('intrusion', plan(), armed).data;
  const legacy = legacyOf(native);
  assert.equal(M.legacyFollows(legacy, native), true);
  assert.equal(M.comparisonSafe(legacy), true);
  legacy.Day[0].TimeSection[0].End = '04:00:00';
  assert.equal(M.legacyFollows(legacy, native), false);
  assert.equal(M.legacyFollows(undefined, native), false);
  assert.equal(M.legacyFollows(legacy, undefined), false);
});

test('malformed Watchful ranges are held rather than interpreted as off', () => {
  for (const range of ['18:00:00-05:00:00', '05:00:00-05:00:00', '00:00:00-23:59:59-extra', 'no time']) {
    const bad = { ...armed, 1: [range] };
    assert.equal(M.watchfulDay(bad, 1), null);
    assert.equal(M.build('intrusion', plan(), bad).ok, false);
    assert.equal(M.buildOutputs(link(), bad).ok, false);
  }
});

test('output capacity is never truncated and duplicate action IDs are held', () => {
  const many = { ...armed, 1: ['01:00-02:00', '03:00-04:00', '05:00-06:00', '07:00-08:00', '09:00-10:00'] };
  assert.match(M.buildOutputs(link(), many).why, /5 blocks/);
  const l = link(); l.Actions.push(structuredClone(l.Actions.find(a => a.ActID === 28)));
  assert.equal(M.buildOutputs(l, armed).ok, false);
  assert.equal(M.outputsMatch(l, armed), false);
});

test('reported day and slot counts must match the actual arrays', () => {
  for (const change of [p => { p.Num = 6; }, p => { p.Days[0].Num = 1; }]) {
    const p = plan(); change(p);
    assert.equal(M.build('intrusion', p, allDay).ok, false);
    assert.equal(M.matches('intrusion', p, allDay), false);
    assert.equal(M.readIntrusionDays(p), null);
  }
  const l = M.buildOutputs(link(), allDay).data;
  M.outputDays(l.Actions.find(a => a.ActID === 28))[0].Num = 0;
  assert.equal(M.buildOutputs(l, allDay).ok, false);
  assert.equal(M.outputsMatch(l, allDay), false);
  const old = legacyOf(plan()); old.Day[0].SectionNum = 0;
  assert.equal(M.legacyMatches(old, allDay), false);
  assert.equal(M.comparisonSafe(old), false);
});

test('a disabled day stays off and needs review before adding armed time', () => {
  const p = plan(); p.Days[0].Enabled = false;
  assert.deepEqual(M.readIntrusionDays(p)[0].now, []);
  assert.equal(M.matches('intrusion', p, allDay), false);
  assert.match(M.build('intrusion', p, allDay).why, /day 1 is switched off/);
  const offMonday = { ...allDay, 1: [] };
  assert.equal(M.matches('intrusion', p, offMonday), true);
  assert.equal(M.build('intrusion', p, offMonday).data.Days[0].Enabled, false);
  const l = M.buildOutputs(link(), allDay).data;
  M.outputDays(l.Actions.find(a => a.ActID === 28))[0].Enabled = 0;
  assert.equal(M.outputsMatch(l, allDay), false);
  assert.match(M.buildOutputs(l, allDay).why, /switched off for day 1/);
});

test('warning updates preserve the active profile when earlier disabled and sentinel slots have other defaults', () => {
  for (const flag of [1, true, '1']) for (const twoActive of [false, true]) {
    const current = link(), sound = current.Actions.find(a => a.ActID === 28);
    const day = M.outputDays(sound)[0], profile = {AudioFileID: 7, WarnCount: 2, AudioVolume: 81};
    const off = typeof flag === 'boolean' ? false : typeof flag === 'string' ? '0' : 0;
    day.TimeSectionInfos = [
      {Enabled: off, Begin: '00:00:00', End: '23:59:59', AudioActParamInfo: {AudioFileID: 0, WarnCount: 1, AudioVolume: 0}},
      {Enabled: flag, Begin: '00:00:00', End: '05:00:00', AudioActParamInfo: structuredClone(profile)},
      ...(twoActive ? [{Enabled: flag, Begin: '18:00:00', End: '23:59:59', AudioActParamInfo: structuredClone(profile)}] : []),
      {Enabled: flag, Begin: U, End: U, AudioActParamInfo: {AudioFileID: 2, WarnCount: 9, AudioVolume: 10}},
    ];
    day.Num = day.TimeSectionInfos.length;
    const before = structuredClone(current), b = M.buildOutputs(current, allDay);
    assert.equal(b.ok, true); assert.equal(b.changed, true);
    const after = M.outputDays(b.data.Actions.find(a => a.ActID === 28))[0];
    assert.equal(after.Num, 1);
    assert.deepEqual(after.TimeSectionInfos[0], {Enabled: flag, Begin: '00:00:00', End: '23:59:59', AudioActParamInfo: profile});
    assert.deepEqual(b.data.Actions.map(a => [a.ActID, a.Enabled]), before.Actions.map(a => [a.ActID, a.Enabled]));
    assert.deepEqual(current, before);
    assert.equal(M.outputsMatch(b.data, allDay, b.data), true);
  }
});

test('inactive defaults cannot excuse differing active profiles or choose an ambiguous all-off profile', () => {
  for (const active of [true, false]) {
    const current = link(), day = M.outputDays(current.Actions.find(a => a.ActID === 28))[0];
    day.TimeSectionInfos = [
      {Enabled: 0, Begin: U, End: U, AudioActParamInfo: {AudioFileID: 0, WarnCount: 1, AudioVolume: 0}},
      {Enabled: active ? 1 : 0, Begin: '00:00:00', End: '05:00:00', AudioActParamInfo: {AudioFileID: 1, WarnCount: 2, AudioVolume: 80}},
      {Enabled: active ? 1 : 0, Begin: '18:00:00', End: '23:59:59', AudioActParamInfo: {AudioFileID: 2, WarnCount: 2, AudioVolume: 80}},
    ];
    day.Num = 3;
    const before = structuredClone(current), b = M.buildOutputs(current, allDay);
    assert.equal(b.ok, false); assert.match(b.why, /different settings.*day 1/);
    assert.deepEqual(current, before);
  }
});

test('malformed inactive warning slots are still held before template selection', () => {
  for (const invalid of [
    {Enabled: 0, Begin: 'not-a-time', End: U},
    {Enabled: 'unknown', Begin: U, End: U},
    {Enabled: 0, Begin: '18:00:00', End: '05:00:00'},
  ]) {
    const current = link(), day = M.outputDays(current.Actions.find(a => a.ActID === 28))[0];
    day.TimeSectionInfos.push({...invalid, AudioActParamInfo: {AudioFileID: 99}});
    day.Num = 2;
    const before = structuredClone(current), b = M.buildOutputs(current, armed);
    assert.equal(b.ok, false); assert.match(b.why, /time slots or enabled flags/);
    assert.deepEqual(current, before);
  }
});
