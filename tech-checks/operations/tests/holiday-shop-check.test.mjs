import test from 'node:test';
import assert from 'node:assert/strict';
import {SHOP_DEVICES, SHOP_PILOT_DEVICES, SHOP_KEYS, SHOP_UNIT, shopCheck} from '../src/holidayShopEvidence.ts';

const now = Date.parse('2026-12-20T16:00:00Z');
const iso = at => new Date(at).toISOString();
const week = (begin = '00:00:00') => ({
  Num: 7, Days: Array.from({length: 7}, (_, i) => ({
    ID: i + 1, Num: 1, TimeSectionInfos: [{Enabled: 1, Begin: begin, End: '23:59:59'}],
  })),
});
function read(at = now) {
  return Object.fromEntries(SHOP_DEVICES.map(({id, name, model}) => {
    const light = true;
    const links = [
      {ActID: 25, Enabled: 0, ActParam: {Enabled: 0}},
      {ActID: 28, Enabled: 1, ActParam: {TimeMode: 0, AudioCustomInfo: week()}},
    ];
    if (light) links.push({ActID: 29, Enabled: 1, ActParam: {TimeMode: 0, LightCustomInfo: {LightWeekPlanInfo: week()}}});
    const data = {
      motionGrid: {Enabled: 1, Sensitivity: 60, Grid: [0, 0, 1]},
      motion: {Enabled: 0}, motionPlan: week('08:00:00'), motionLink: {Num: 1, Actions: [{ActID: 24, Enabled: 0}]},
      intrusion: {Enabled: 1}, intrusionPlan: week(), intrusionLink: {Num: links.length, Actions: links}, arming: {Mode: 0},
      intrusionAreas: {PolygonNum: 1, PolygonInfoList: [{Enabled: 1, PointNum: 4,
        PointList: [{X: 0, Y: 0}, {X: 9999, Y: 0}, {X: 9999, Y: 9999}, {X: 0, Y: 9999}]}]},
    };
    return [id, {
      camera: name, unit: SHOP_UNIT, model, firmware: 'test1', partial: false, unavailable: [], recent: [],
      supports: {sound: true, light, talk: true, grid: [12, 16], areas: 4},
      identity: {verified: true, storedSerial: 'test-' + id, observedSerial: 'test-' + id},
      readAt: iso(at), pages: Object.entries(data).map(([key, value]) => ({
        key, label: key, group: 'test', data: value, write: true, watchful: false, readAt: iso(at - 1000),
      })),
    }];
  }));
}
const page = (s, key, id = 40) => s[id].pages.find(p => p.key === key).data;
const first = (s, before) => shopCheck(s, before, now)[0];

test('only the four shop devices are examined and distinct features are reported without a write', () => {
  const s = read(), copy = structuredClone(s);
  const rows = shopCheck({...s, 99: s[40]}, undefined, now);
  assert.deepEqual(rows.map(r => r.id), [40, 39, 38, 37]);
  assert.ok(rows.every(r => r.identity && r.complete && r.allDay && r.comparison === 'none'));
  assert.match(rows[0].motion, /Rule off, plan hours on 7\/7/);
  assert.match(rows[0].light, /action off, plan on \(24\/7\)/);
  assert.match(rows[3].light, /action off, plan on \(24\/7\)/);
  assert.match(rows[0].sound, /Intrusion action absent, plan on .*Motion action off/);
  assert.deepEqual(s, copy);
});

test('motion grid is independent of the motion master and compares the entire opaque page', () => {
  const s = read(), grid = page(s, 'motionGrid');
  assert.match(first(s).motion, /Rule off/);
  assert.equal(first(s).grid, 'Grid switch on, sensitivity 60 · coverage unverified');
  grid.Grid[0] = 1;
  assert.deepEqual(first(s, read(now - 10_000)).changes, ['motionGrid']);
  grid.Enabled = '0';
  grid.Sensitivity = 0;
  assert.match(first(s).grid, /switch off, sensitivity 0/);
  delete grid.Sensitivity;
  assert.equal(first(s).grid, 'Grid switch off · coverage unverified');
  assert.equal(first(s).complete, true);
  grid.Enabled = null;
  assert.match(first(s).grid, /switch unknown/);
  assert.equal(first(s).complete, false);
});

test('calendar hours group consecutive matching days, preserve gaps and stay separate from the rule', () => {
  const s = read(), plan = page(s, 'motionPlan');
  assert.equal(first(s).intrusionHours, 'Mon–Sun 00:00–24:00');
  assert.equal(first(s).motionHours, 'Mon–Sun 08:00–24:00');
  for (const day of plan.Days.slice(0, 5)) day.TimeSectionInfos[0].End = '17:00:00';
  plan.Days[5].Enabled = 0;
  const sun = plan.Days[6];
  sun.TimeSectionInfos[0].End = '12:00:00';
  sun.TimeSectionInfos.push({Begin: '12:00:01', End: '17:00:00'}, {Begin: '17:00:00', End: '18:00:00'});
  sun.Num = 3;
  plan.Days.reverse();
  assert.equal(first(s).motionHours, 'Mon–Fri 08:00–17:00 · Sat off · Sun 08:00–12:00, 12:00:01–18:00');
  plan.Enabled = 0;
  assert.equal(first(s).motionHours, 'Mon–Sun off');
  plan.Days[1].ID = 7;
  assert.equal(first(s).motionHours, 'unknown');
});

test('invalid identities and duplicate serials cannot confirm an intrusion plan or match', () => {
  for (const change of [
    {camera: 'Other'}, {unit: 'SPOTTER 058'}, {model: 'Unknown'}, {identity: {...read()[40].identity, verified: false}},
    ...[['', ''], [' ', ' '], ['a', 'A'], ['test-39', 'test-39']].map(([storedSerial, observedSerial]) =>
      ({identity: {verified: true, storedSerial, observedSerial}})),
  ]) {
    const s = read();
    Object.assign(s[40], change);
    const r = first(s, read(now - 10_000));
    assert.equal(r.identity, false);
    assert.equal(r.allDay, null);
    assert.equal(r.comparison, 'unknown');
  }
  const s = read();
  s[40].identity = s[39].identity;
  assert.equal(shopCheck(s, undefined, now)[1].identity, false);
  assert.equal(first({}).complete, false);
});

test('all-day requires enabled intrusion and a gap-free native week, independent of warning override', () => {
  const s = read(), plan = page(s, 'intrusionPlan'), d = plan.Days[1];
  page(s, 'arming').Mode = '1';
  assert.match(first(s).override, /hold warnings off/);
  d.Num++;
  d.TimeSectionInfos[0].End = '12:00:00';
  d.TimeSectionInfos.push({Enabled: true, Begin: '12:00:00', End: '24:00:00'});
  assert.equal(first(s).allDay, true);
  d.TimeSectionInfos[1].Begin = '12:00:01';
  assert.equal(first(s).allDay, false);
  d.TimeSectionInfos[1].Begin = '12:00:00';
  for (const level of [page(s, 'intrusion'), plan, d, d.TimeSectionInfos[0]]) {
    level.Enabled = '0';
    assert.equal(first(s).allDay, false);
    level.Enabled = 'invalid';
    assert.equal(first(s).allDay, null);
    level.Enabled = '1';
  }
  d.ID = 1;
  assert.equal(first(s).allDay, null);
});

test('stale, incomplete and malformed data cannot produce a matched comparison', () => {
  const before = read(now - 600_000);
  const changes = [
    s => s[40].partial = true,
    s => s[40].firmware = null,
    s => s[40].supports.grid = [],
    s => delete s[40].supports.talk,
    s => s[40].readAt = iso(now + 1),
    s => s[40].pages[0].readAt = iso(now - 301_000),
    s => s[40].pages.push(s[40].pages[0]),
    s => s[40].unavailable = [{key: 'intrusionPlan', alternateHours: {week: []}}],
    s => page(s, 'motionPlan').Days[0].Num = 2,
    s => page(s, 'intrusionPlan').Days[0].TimeSectionInfos[0].End = '24:01:00',
    s => page(s, 'intrusionLink').Actions[1].ActParam.TimeMode = -1,
    s => page(s, 'intrusionLink').Actions[2].ActParam.LightCustomInfo = {},
    s => page(s, 'intrusionLink').Actions[2].ActID = 28,
    s => page(s, 'arming').Mode = null,
    ...SHOP_KEYS.map(key => s => s[40].pages = s[40].pages.filter(p => p.key !== key)),
  ];
  for (const change of changes) {
    const s = read();
    change(s);
    const r = first(s, before);
    assert.equal(r.complete, false, String(change));
    assert.equal(r.comparison, 'unknown');
  }
  assert.equal(first(before, before).comparison, 'unknown');
  assert.equal(first(read(), read()).comparison, 'unknown');
  assert.equal(first(read(), {}).comparison, 'unknown');
});

test('a direct switch alone never implies an independent plan or warning output', () => {
  const s = read(), link = page(s, 'intrusionLink');
  link.Actions.pop();
  link.Num--;
  const r = first(s);
  assert.match(r.light, /Light control reported · Intrusion action off, plan absent/);
  assert.equal(r.complete, false);
  assert.ok(r.issues.some(v => v.includes('light')));
});

test('missing, wrong or offline fourth camera prevents complete shop evidence', () => {
  const s = read(), before = read(now - 20000);
  delete s[37];
  const rows = shopCheck(s, before, now);
  assert.equal(rows.length, 4);
  assert.equal(rows[3].identity, false);
  assert.equal(rows[3].complete, false);
  assert.equal(rows[3].comparison, 'unknown');
  assert.equal(rows.every(r => r.complete), false);
  const wrong = read();
  wrong[37].unit = 'SPOTTER 058'; // separate mHelp asset, not Solar Spotter
  assert.equal(shopCheck(wrong, before, now)[3].identity, false);
});

test('intrusion areas require an enabled, valid polygon independently of the master and plan', () => {
  const s = read(), areas = page(s, 'intrusionAreas'), polygon = areas.PolygonInfoList[0];
  assert.equal(first(s).activeArea, true);
  polygon.Enabled = 0;
  assert.equal(first(s).activeArea, false);
  assert.match(first(s).areas, /Area 1 off/);
  assert.equal(first(s).allDay, true);
  assert.deepEqual(first(s, read(now - 20_000)).changes, ['intrusionAreas']);
  page(s, 'intrusion').Enabled = 0;
  polygon.Enabled = 1;
  assert.equal(first(s).allDay, false);
  assert.equal(first(s).activeArea, true);
  const valid = structuredClone(polygon);
  for (const change of [
    p => delete p.Enabled,
    p => p.PointNum = 3,
    p => p.PointList[0].X = 10000,
    p => p.PointList[0].X = null,
    p => p.PointList[0] = p.PointList[2],
    p => p.PointList[1] = {X: 500, Y: 500},
    p => [p.PointList[0], p.PointList[1]] = [p.PointList[1], p.PointList[0]],
  ]) {
    areas.PolygonInfoList[0] = structuredClone(valid);
    change(areas.PolygonInfoList[0]);
    assert.equal(first(s).activeArea, null, String(change));
    assert.equal(first(s).comparison, 'none');
    assert.equal(first(s, read(now - 20_000)).comparison, 'unknown');
  }
  areas.PolygonInfoList = [{Enabled: 0, PointNum: 0, PointList: []}, valid];
  areas.PolygonNum = 2;
  assert.equal(first(s).activeArea, true);
  areas.PolygonNum = 1;
  assert.equal(first(s).activeArea, null);
});

test('new reads compare all page contents, verified identity, firmware and capabilities exactly', () => {
  const before = read(now - 600_000), s = read();
  s[40].pages.reverse();
  const p = page(s, 'intrusionPlan');
  delete p.Num;
  p.Num = 7;
  assert.equal(first(s, before).comparison, 'same');
  for (const key of SHOP_KEYS) page(s, key).extra = {test: true};
  Object.assign(s[40].identity, {observedSerial: 'new-serial', storedSerial: 'new-serial'});
  s[40].firmware = 'test2';
  s[40].supports.talk = false;
  const r = first(s, before);
  assert.equal(r.comparison, 'changed');
  assert.deepEqual(r.changes, ['identity', 'firmware', 'capabilities', ...SHOP_KEYS]);
  before[40].pages[0].data = null;
  assert.equal(first(s, before).comparison, 'unknown');
});

test('four-device simulated normal → holiday → normal readback preserves the full reference', () => {
  const baseline = read(now - 120000);
  for (const {id} of SHOP_DEVICES) {
    const normal = page(baseline, 'intrusionPlan', id);
    for (const [i, day] of normal.Days.entries()) {
      if (i < 5) {
        day.TimeSectionInfos[0].End = '05:00:00';
        day.TimeSectionInfos.push({Enabled: 1, Begin: '21:00:00', End: '23:59:59'});
        day.Num = 2;
      }
    }
  }
  const replayAt = (settings, at) => {
    const replay = structuredClone(settings);
    for (const obj of Object.values(replay)) {
      obj.readAt = iso(at);
      for (const p of obj.pages) p.readAt = iso(at - 1000);
    }
    return replay;
  };
  assert.ok(shopCheck(baseline, undefined, now).every(r => r.complete && !r.allDay));
  const during = replayAt(baseline, now - 60000);
  for (const {id} of SHOP_DEVICES) {
    during[id].pages.find(p => p.key === 'intrusionPlan').data = week();
  }
  assert.ok(shopCheck(during, baseline, now).every(r =>
    r.complete && r.allDay && r.comparison === 'changed' && r.changes.join() === 'intrusionPlan'));
  const after = replayAt(baseline, now);
  assert.ok(shopCheck(after, baseline, now).every(r =>
    r.complete && !r.allDay && r.comparison === 'same'));
  // A hidden motion-grid change must prevent a clean round-trip result.
  page(after, 'motionGrid', 37).Grid[0] = 1;
  assert.equal(shopCheck(after, baseline, now)[3].comparison, 'changed');
});

test('explicit working-camera pilot tests only 2–4 without treating it as a full-unit pass', () => {
  assert.deepEqual(SHOP_PILOT_DEVICES.map(d => d.id), [39,38,37]);
  const baseline = read(now - 120000);
  for (const {id} of SHOP_PILOT_DEVICES) {
    const plan = page(baseline, 'intrusionPlan', id);
    for (const day of plan.Days) day.TimeSectionInfos[0].Begin = '08:00:00';
  }
  delete baseline[40];
  const during = read(now - 60000);
  delete during[40];
  const selected = shopCheck(during, baseline, now, 'working-pilot');
  assert.deepEqual(selected.map(r => r.id), [39,38,37]);
  assert.ok(selected.every(r => r.complete && r.allDay && r.comparison === 'changed' && r.changes.join() === 'intrusionPlan'));
  const after = structuredClone(baseline);
  for (const cam of Object.values(after)) {
    cam.readAt = iso(now);
    for (const p of cam.pages) p.readAt = iso(now - 1000);
  }
  assert.ok(shopCheck(after, baseline, now, 'working-pilot').every(r => r.complete && !r.allDay && r.comparison === 'same'));
  assert.equal(shopCheck(after, baseline, now).every(r => r.complete), false);
  delete after[37];
  assert.equal(shopCheck(after, baseline, now, 'working-pilot').every(r => r.complete), false);
});
