// Synthetic camera responses only: mountFleet blocks all other external requests.
// These exercise the real card, client adapter, drafts, readback states and phone layout.
import {test, expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
import {createRequire} from 'node:module';

const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
const clone = v => structuredClone(v);
const baselineTime = '2026-10-06T07:26:00Z';
const checkedTime = '2026-10-06T18:16:00Z';
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const unit = {unit: 'SPOTTER 002', placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'RED',
  cameras: 1, online: 0, offline: 1, unknown: 0, down: [], onlineInShop: false, publicIp: '203.0.113.42', observedAt: fresh,
  cameraList: [{name: 'SPOTTER 002 / Cam 1', status: 'offline', atSite: true}], source: 'star4live'};
const report = {contract: 'COS_STAR_UNIT_STATUS_V1', units: [unit], counts: countUnits([unit]),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live'};

const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) =>
  (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);
const button = async (host, scope, text) => {
  const clicked = await inBoard(host, (root, [selector, label]) => {
    const box = root.querySelector(selector);
    if (box?.hidden) root.querySelector('[aria-controls="'+box.id+'"]').click();
    const el = [...root.querySelectorAll(selector + ' button')].find(b => b.textContent.trim() === label);
    if (!el || el.disabled) return false;
    el.click(); return true;
  }, [scope, text]);
  expect(clicked, `${scope}: ${text} is available`).toBe(true);
};
const pageText = host => inBoard(host, root => root.querySelector('#cardCamSet').textContent);
const scheduleText = host => inBoard(host, root => root.querySelector('#cardSched')?.textContent || '');
const motionDraft = host => inBoard(host, root => [...root.querySelectorAll('#cardCamSet .cs-page')]
  .find(p => p.querySelector('h5').textContent.startsWith('Motion detection')).querySelector('[role="switch"]').getAttribute('aria-checked'));
const motionToggle = host => inBoard(host, root => [...root.querySelectorAll('#cardCamSet .cs-page')]
  .find(p => p.querySelector('h5').textContent.startsWith('Motion detection')).querySelector('[role="switch"]').click());

async function pageSave(host, label) {
  const click = () => inBoard(host, (root, label) => {
    const p = [...root.querySelectorAll('#cardCamSet .cs-page')].find(p => p.querySelector('h5').textContent.startsWith(label));
    const b = [...p.querySelectorAll('.cs-acts button')].find(b => /^(Save|Tap again to save)/.test(b.textContent.trim()));
    if (!b || b.disabled) return false;
    b.click(); return true;
  }, label);
  expect(await click()).toBe(true);
  expect(await click()).toBe(true);
}

function days(extra = {}) {
  return weekdays.map((_, i) => ({ID: i + 1, Num: 2, TimeSectionInfos: [
    {Enabled: 1, Begin: '00:00:00', End: '06:00:00', ...clone(extra)},
    {Enabled: 1, Begin: '18:00:00', End: '23:59:59', ...clone(extra)},
  ]}));
}
function cameraPages(variedAudio = false) {
  const audio = days({AudioActParamInfo: {AudioFileID: 0, WarnCount: 1, AudioVolume: 20}});
  // The evening clip is deliberately different: a time edit must not overwrite it.
  if (variedAudio) audio[0].TimeSectionInfos[1].AudioActParamInfo = {AudioFileID: 9, WarnCount: 3, AudioVolume: 90};
  return {
    motion: {Enabled: 0, Mode: 0},
    intrusion: {Enabled: 1},
    intrusionPlan: {Enabled: 1, Num: 7, Days: days()},
    intrusionLink: {Num: 4, Actions: [
      {Enabled: 1, ActID: 16},
      {Enabled: 1, ActID: 25, ActParam: {Enabled: 1, Interval: 10, Luminance: 50}},
      {Enabled: 1, ActID: 28, ActParam: {TimeMode: 0, AudioCustomInfo: {Num: 7, Days: audio}, AudioDayNightInfo: {Num: 7}}},
      {Enabled: 0, ActID: 29, ActParam: {TimeMode: 0, LightCustomInfo: {LightActParamInfo: {Interval: 10}, LightWeekPlanInfo: {Num: 7, Days: days()}}}},
    ]},
    clips: {Num: 2, FileInfoList: [{ID: 0, FileName: 'Please leave.pcm'}, {ID: 9, FileName: 'Warning.pcm'}]},
  };
}
const meta = {
  motion: ['Motion', 'Motion detection', true, false],
  intrusion: ['Intrusion (Watchful)', 'Intrusion detection', true, true],
  intrusionPlan: ['Intrusion (Watchful)', 'Intrusion schedule', true, true],
  intrusionLink: ['Intrusion (Watchful)', 'What intrusion sets off', true, true],
  clips: ['Sound and light', 'Voice clips on the camera', false, false],
};

async function fixture(page, {comparison = false, it = false, variedAudio = false, unavailable = [], holiday = null, unlinked = false, recorder = false} = {}) {
  const {app, state} = await mountFleet(page, it, {cameraStatus: report, advancingClock: true});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const server = {unlinked, cam: cameraPages(variedAudio), reads: 0, sets: [], writes: 0, mode: 'verified', matchCalls: [], matches: false,
    sdReads: 0, sdQueue: [], sdCompleted: [], undo: null, lastHistory: null, recent: [], unavailable, checked: false, saveGate: null, holiday, recorder, recDone: []};
  const reply = (route, json, status = 200) => route.fulfill({status, headers: cors, json});
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({status: 204, headers: cors}) : reply(route, {cameras: [
      {id: 415, name: 'SPOTTER 002 / Cam 1', model: 'ALI-PB50-LUAIS-D', port: 1400},
      {id: 1004201, name: 'SPOTTER 002 / Recorder · Cam 1', model: 'ALI-NR080F-1', port: 81},
    ]}));
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({status: 204, headers: cors}) : reply(route, {cameras: []}));
  await page.route(/\/functions\/v1\/cos-camera-settings(\?|$)/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON();
    if (body.action === 'read') {
      server.reads++;
      return reply(route, {camera: 'SPOTTER 002 / Cam 1', unit: 'SPOTTER 002', model: 'ALI-PB50-LUAIS-D', firmware: 'fixture-firmware',
        read_at: checkedTime, partial: server.unavailable.length > 0,
        unavailable: server.unavailable.map(k => ({key: k, group: meta[k][0], label: meta[k][1]})),
        identity: {verified: true, stored_serial: 'synthetic-camera-415', observed_serial: 'synthetic-camera-415'},
        pages: Object.keys(server.cam).filter(k => !server.unavailable.includes(k))
          .map(k => ({key: k, group: meta[k][0], label: meta[k][1], write: meta[k][2], watchful: meta[k][3], data: clone(server.cam[k])})),
        supports: {grid: [22, 18], areas: 4, light: true, sound: true, talk: true}, recent: clone(server.recent)});
    }
    server.sets.push(clone(body));
    if (server.saveGate) await server.saveGate;
    const before = clone(server.cam[body.key]);
    if (JSON.stringify(body.expected) !== JSON.stringify(before)) return reply(route, {
      ok: false, status: 'conflict', verification: 'not_written', matches: false, attempted: false, observed: before, data: before,
      error: 'This setting changed on the camera after you read it. No change was sent. Read again and review your edit.',
    }, 409);
    server.writes++;
    if (server.mode === 'unknown') {
      server.cam[body.key] = clone(body.data); // the write reached the camera, but its readback did not reach COS
      return reply(route, {ok: false, status: 'unknown', verification: 'unknown', matches: false, attempted: true, acknowledged: true,
        data: null, observed: null, before, error: 'COS could not read this setting after the save. The outcome is unknown. Read the camera again before another change.'}, 502);
    }
    if (server.mode === 'mismatch') return reply(route, {ok: false, status: 'mismatch', verification: 'mismatch', matches: false, attempted: true,
      acknowledged: true, data: before, observed: before, before, error: 'The camera read back a different value from the one requested. The current observed setting is shown; review it before another change.'}, 409);
    server.cam[body.key] = clone(body.data);
    return reply(route, {ok: true, status: 'verified', verification: 'verified', matches: true, attempted: true, acknowledged: true,
      before, data: clone(body.data), observed: clone(body.data), recent: []});
  });
  await page.route(/\/functions\/v1\/cos-match-watchful(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); server.matchCalls.push(clone(body));
    if (body.action === 'holiday') return reply(route, {ok: true, unit: body.unit, holiday: clone(server.holiday), checked_at: checkedTime});
    if (body.action === 'last') return reply(route, {ok: true, live: true, last: clone(server.lastHistory), start_over: server.lastStartOver === true, running: false});
    if (body.action === 'link_options' || body.action === 'link_set') {
      if (body.action === 'link_set') server.unlinked = !body.watchful_project_id;
      const sites = [{id: '01a2c829-6188-7dd2-9113-69f933670e53', name: 'Fixture monitoring site', likely: true},
        {id: 'e750e99d-6188-4dd2-9113-69f933670e54', name: 'Another monitoring site', likely: false}];
      return reply(route, {ok: true, unit: body.unit, mhelp_site: 'Fixture customer: monitoring site', sites,
        link: server.unlinked ? null : {id: sites[0].id, name: sites[0].name, source: 'hand', by: 'fixture-owner@example.com'}});
    }
    if ((body.action === 'apply' || body.action === 'preview') && server.unlinked)
      return reply(route, {error: 'COS does not know which Watchful site this unit is on. Pick it below, once, and COS will remember it.', unlinked: true}, 409);
    if (server.recorder && (body.action === 'preview' || body.action === 'apply')) {
      // A recorder unit (31 Dec 2026): cameras behind the recorder, one channel at a time.
      if (body.action === 'apply') server.recDone.push(...(body.channel ? [body.channel] : [1, 2]));
      const was = weekdays.map(d => `${d} all day`), goal = weekdays.map(d => `${d} 00:00–06:00, 18:00–24:00`);
      const cam = ch => { const done = server.recDone.includes(ch);
        return {id: 1023500 + ch, camera: 'Spotter 002 recorder · camera ' + ch, recorder: {id: 235, channel: ch}, result: done ? 'matched' : 'would_change',
          checked_at: checkedTime, compare_refreshed: false, pages: {intrusion: {label: 'Intrusion schedule', result: done ? 'matched' : 'would_change', now: done ? goal : was, want: goal},
            outputs: {label: 'Lights and sound schedule', result: 'recorder_left', note: 'The recorder shows sound warning settings for this camera. Match Watchful reads them but does not change them on a recorder yet.'}}}; };
      const chans = body.action === 'apply' && body.channel ? [body.channel] : [1, 2];
      return reply(route, {ok: true, action: body.action, unit: 'SPOTTER 002', live: true, recorder: true, run_id: body.action === 'apply' ? 50 + server.recDone.length : null,
        checked_at: checkedTime, watchful_checked_at: checkedTime, compare_refreshed: false, start_over: false,
        compare_note: 'Cameras behind a recorder are not in the saved Schedule vs Watchful comparison yet. This live read is the check.',
        site: {name: 'Fixture monitoring site', week: goal}, cameras: chans.map(cam)});
    }
    server.checked = true;
    if (body.action === 'apply' && server.watchfulDown > 0) {
      server.watchfulDown--;
      return reply(route, {error: 'Watchful could not be read just now, so nothing was changed. Press Start over to try again. (fixture)', retry: true}, 502);
    }
    if (body.action === 'apply' && server.unfinished > 0) {
      // The press reached the camera and then lost it: nothing matched, and the server says to start over.
      server.unfinished--;
      server.lastHistory = {id: 40, at: checkedTime, status: 'partly', site: 'Fixture monitoring site',
        by: 'fixture-owner@example.com', undone_at: null, undo_id: null, undo_at: null};
      server.lastStartOver = true;
      const was = weekdays.map(d => `${d} 00:00–06:00, 18:00–24:00`), goal = weekdays.map(d => `${d} all day`);
      return reply(route, {ok: true, action: 'apply', unit: 'SPOTTER 002', live: true, run_id: 40, checked_at: checkedTime,
        watchful_checked_at: checkedTime, compare_refreshed: false, compare_note: 'The saved comparison could not be fully refreshed.', start_over: true,
        site: {name: 'Fixture monitoring site', week: goal}, cameras: [{id: 415, camera: 'SPOTTER 002 / Cam 1', result: 'partly', again: true, tries: 2,
          note: 'The camera stopped answering before COS could read this setting.', checked_at: checkedTime, compare_refreshed: false,
          outputs: {light: false, sound: true}, pages: {
            intrusion: {label: 'Intrusion schedule', result: 'held', note: 'The camera changed or could not be reread while preparing the change. Verify again before applying.', now: was, want: goal},
            outputs: {label: 'Lights and sound schedule', result: 'not_read', note: 'The camera stopped answering before COS could read this setting.', acts: []}}}]});
    }
    if (body.action === 'apply') server.lastStartOver = false;
    if (body.action === 'apply') {
      server.undo = clone(server.cam); server.matches = true;
      server.lastHistory = {id: 41, at: checkedTime, status: 'matched', site: 'Fixture monitoring site',
        by: 'fixture-owner@example.com', undone_at: null, undo_id: 41, undo_at: checkedTime};
      const allDay = days => { for (const d of days) { d.Num = 1; d.TimeSectionInfos = [{...d.TimeSectionInfos[0], Enabled: 1, Begin: '00:00:00', End: '23:59:59'}]; } };
      allDay(server.cam.intrusionPlan.Days);
      allDay(server.cam.intrusionLink.Actions.find(a => a.ActID === 28).ActParam.AudioCustomInfo.Days);
      allDay(server.cam.intrusionLink.Actions.find(a => a.ActID === 29).ActParam.LightCustomInfo.LightWeekPlanInfo.Days);
      if (body.enable_supported_warnings === true) server.cam.intrusionLink.Actions.find(a => a.ActID === 29).Enabled = 1;
    }
    if (body.action === 'undo') {
      if (!server.undo) return reply(route, {ok: false, error: 'There is no saved change to undo.'}, 409);
      server.cam = clone(server.undo); server.matches = false; server.undo = null;
      server.lastHistory = {...server.lastHistory, undone_at: checkedTime, undo_id: null, undo_at: null};
    }
    const result = body.action === 'undo' ? 'undone' : server.matches ? (body.action === 'apply' ? 'matched' : 'matches') : 'would_change';
    const now = server.matches ? weekdays.map(d => `${d} all day`) : weekdays.map(d => `${d} 00:00–06:00, 18:00–24:00`);
    const want = weekdays.map(d => `${d} all day`);
    const light = server.cam.intrusionLink.Actions.find(a => a.ActID === 29).Enabled === 1;
    return reply(route, {ok: true, action: body.action, unit: 'SPOTTER 002', live: true,
      run_id: body.action === 'preview' ? null : 41, checked_at: checkedTime, watchful_checked_at: checkedTime, compare_refreshed: true,
      site: {name: 'Fixture monitoring site', week: want}, cameras: [{id: 415, camera: 'SPOTTER 002 / Cam 1', result,
        checked_at: checkedTime, compare_refreshed: true,
        outputs: {light, sound: true}, pages: {
          intrusion: {label: 'Intrusion schedule', result, now, want},
          outputs: {label: 'Lights and sound schedule', result,
            note: result === 'would_change' && body.enable_supported_warnings && !light ? 'The light warning would turn on.' : null, acts: [
            {act: 'light', on: light, follows_week: true, now, want},
            {act: 'sound', on: true, follows_week: true, now, want},
          ]},
        }},
      ]});
  });
  await page.route(/\/functions\/v1\/cos-sd-check(\?|$)/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const sequence = ++server.sdReads;
    const queued = server.sdQueue.shift() || {};
    // Freeze the returned snapshot when its request starts, so a deliberately
    // delayed response really carries the older data when it is released.
    const payload = {day: '2026-10-06', checkedAt: checkedTime, counts: {}, cameras: [],
      schedule: {checkedAt: server.checked ? checkedTime : baselineTime, watchfulAt: server.checked ? checkedTime : baselineTime,
        counts: {gap: server.matches ? 0 : 1, match: server.matches ? 1 : 0, extra: 0, unlinked: 0}, cameras: [{
          id: queued.cameraId ?? 415, unit: 'SPOTTER 002', camera: 'SPOTTER 002 / Cam 1', site: 'Fixture yard', watchful: 'Fixture monitoring site',
          cameraAt: queued.cameraAt ?? (server.checked ? checkedTime : baselineTime),
          watchfulAt: queued.watchfulAt ?? (server.checked ? checkedTime : baselineTime),
          verdict: server.matches ? 'match' : 'gap', gapMin: server.matches ? 0 : 4350, extraMin: 0,
          gaps: server.matches ? [] : weekdays.slice(0, 5).map(d => `${d} 5:00 AM to 7:30 PM`), extras: [],
        }]}};
    queued.sequence = sequence;
    queued.payload = clone(payload);
    if (queued.gate) await queued.gate;
    await route.fulfill({status: 200, headers: {...cors, 'x-fixture-sd-sequence': String(sequence)}, json: payload});
    server.sdCompleted.push(sequence);
  });
  if (comparison) {
    await page.clock.fastForward(15 * 60000 + 10);
    await expect.poll(() => server.sdReads).toBeGreaterThan(0);
  }
  const opened = await inBoard(host, root => {
    // Advancing the fixture clock to the comparison poll can make the original
    // camera-health evidence stale. Locate the unit through its actual status.
    for (const kind of ['down', 'issues', 'unknown', 'up']) {
      root.querySelector('#tiles .t-' + kind)?.click();
      const row = [...root.querySelectorAll('#list .row')].find(item => item.querySelector('.name')?.textContent === 'Spotter 002');
      if (row) { row.click(); return true; }
    }
    return false;
  });
  expect(opened).toBe(true);
  await expect.poll(() => inBoard(host, root => root.querySelector('#pname')?.textContent)).toBe('Spotter 002');
  // The unit heading is set before its asynchronous camera sections finish mounting.
  // Wait for the real controls each test uses, rather than acting on that earlier heading.
  await expect.poll(() => inBoard(host, root => !!root.querySelector('#cardCamSet')
    && [...root.querySelectorAll('#cardMatch button')].some(b => b.textContent.trim() === 'Match Watchful' && !b.disabled)))
    .toBe(true);
  const openSettings = async () => {
    await inBoard(host, root => { if(root.querySelector('#cardCamSet').hidden) root.querySelector('[aria-controls="cardCamSet"]').click(); });
    await expect.poll(() => server.reads).toBeGreaterThan(0);
    await expect.poll(() => inBoard(host, root => root.querySelectorAll('#cardCamSet .cs-page').length)).toBe(5 - server.unavailable.length);
    await inBoard(host, root => { for (const g of root.querySelectorAll('#cardCamSet .cs-grp')) g.open = true; });
  };
  return {page, app, host, state, server, openSettings};
}

test('a partial settings read names the unread page without presenting its controls as verified', async ({page}) => {
  const {host, state, server, openSettings} = await fixture(page, {unavailable: ['intrusionLink']});
  await openSettings();
  expect(await pageText(host)).toContain('Some settings could not be read');
  expect(await pageText(host)).toContain('What intrusion sets off');
  expect(await inBoard(host, root => root.querySelectorAll('#cardCamSet [role="switch"][aria-label="Light warning schedule"]').length)).toBe(0);
  expect(server.sets).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('a partial reread retains an existing draft without making the unread page writable', async ({page}) => {
  const {host, state, server, openSettings} = await fixture(page);
  await openSettings();
  await motionToggle(host);
  server.unavailable = ['motion'];
  const reads = server.reads;
  await button(host, '#cardCamSet', 'Read again');
  await expect.poll(() => server.reads).toBe(reads + 1);
  await expect.poll(() => pageText(host)).toContain('previous values and unsaved draft are retained');
  expect(await motionDraft(host)).toBe('true');
  const pageState = await inBoard(host, root => {
    const p = [...root.querySelectorAll('#cardCamSet .cs-page')].find(p => p.querySelector('h5').textContent.startsWith('Motion detection'));
    return {switchDisabled: p.querySelector('[role="switch"]').disabled,
      canSave: [...p.querySelectorAll('button')].some(b => /^(Save|Tap again to save)/.test(b.textContent.trim()) && !b.disabled)};
  });
  expect(pageState).toEqual({switchDisabled: true, canSave: false});
  expect(server.sets).toEqual([]);
  server.unavailable = [];
  await button(host, '#cardCamSet', 'Read again');
  await expect.poll(() => server.reads).toBe(reads + 2);
  await expect.poll(() => inBoard(host, root => root.querySelector('#cardCamSet .cs-head button').disabled)).toBe(false);
  expect(await motionDraft(host)).toBe('true');
  await pageSave(host, 'Motion detection');
  await expect.poll(() => server.sets.length).toBe(1);
  expect(server.sets[0].expected).toEqual({Enabled: 0, Mode: 0});
  await expect.poll(() => pageText(host)).toMatch(/Saved.*reads back the same/);
  expect(state.errors).toEqual([]);
});

test('a pending settings save prevents a concurrent Match or Verify operation on the same unit', async ({page}) => {
  const {host, state, server, openSettings} = await fixture(page);
  await openSettings();
  let release;
  server.saveGate = new Promise(resolve => { release = resolve; });
  try {
    await motionToggle(host);
    await pageSave(host, 'Motion detection');
    await expect.poll(() => server.sets.length).toBe(1);
    await button(host, '#cardMatch', 'Match Watchful');
    await expect.poll(() => inBoard(host, root => root.querySelector('#cardMatch').textContent)).toContain('settings operation is still running');
    expect(server.matchCalls.some(c => c.action === 'apply')).toBe(false);
    await button(host, '#cardMatch', 'Verify now');
    expect(server.matchCalls.some(c => c.action === 'preview')).toBe(false);
    expect(await inBoard(host, root => [...root.querySelectorAll('#cardCamSet fieldset')].every(f => f.disabled))).toBe(true);
    expect(server.writes).toBe(0);
    release();
    server.saveGate = null;
    await expect.poll(() => pageText(host)).toMatch(/Saved.*reads back the same/);
    await button(host, '#cardMatch', 'Match Watchful');
    await expect.poll(() => server.matchCalls.filter(c => c.action === 'apply').length).toBe(1);
    expect(server.writes).toBe(1);
    expect(state.errors).toEqual([]);
  } finally { release?.(); }
});

test('Verify now reads schedules without writing and shows both warning schedules and the proposed times', async ({page}, info) => {
  const {host, state, server} = await fixture(page);
  await button(host, '#cardMatch', 'Verify now');
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'preview').length).toBe(1);
  await expect.poll(() => inBoard(host, root => root.querySelector('#cardMatch').textContent)).toContain('00:00–06:00, 18:00–24:00');
  const text = await inBoard(host, root => root.querySelector('#cardMatch').textContent);
  expect(text).toContain('all day');
  expect(text).toMatch(/light off/i);
  expect(text).toMatch(/sound on/i);
  expect(text).toContain('turns on supported light and voice warnings');
  expect(text).toContain('The light warning would turn on.');
  expect(server.matchCalls.find(c => c.action === 'preview').enable_supported_warnings).toBe(true);
  expect(server.matchCalls.some(c => c.action === 'apply')).toBe(false);
  expect(server.sets).toEqual([]);
  if (info.project.name === 'mobile-390') {
    await inBoard(host, root => root.getElementById('cardMatch').scrollIntoView({block: 'start'}));
    await page.screenshot({path: info.outputPath('verify-schedules.png')});
  }
  expect(state.errors).toEqual([]);
});

for (const it of [false, true]) test(`${it ? 'IT' : 'Owner'} edits the real light and sound weekly plans with switches and clip settings preserved`, async ({page}, info) => {
  const {host, state, server, openSettings} = await fixture(page, {it, variedAudio: true});
  await openSettings();
  const before = clone(server.cam.intrusionLink);
  expect(await inBoard(host, root => root.querySelectorAll('#cardCamSet .dk-cams[aria-label="Camera"] .dk-cam').length)).toBe(1);
  for (const [label, target, value] of [['Light warning schedule', 'Mon from', '00:30'], ['Sound warning schedule', 'Mon to', '05:45']]) {
    const changed = await inBoard(host, (root, [label, target, value]) => {
      const sw = root.querySelector(`[role="switch"][aria-label="${label}"]`);
      const area = sw?.closest('.cs-sub');
      const input = area?.querySelector(`input[type="time"][aria-label="${target}"]`);
      if (!input || input.disabled) return false;
      input.value = value; input.dispatchEvent(new Event('change', {bubbles: true})); return true;
    }, [label, target, value]);
    expect(changed, `${label} exposes its weekly times`).toBe(true);
  }
  expect(server.sets).toEqual([]); // draft edits alone cannot reach a device
  await pageSave(host, 'What intrusion sets off');
  await expect.poll(() => server.sets.length).toBe(1);
  const sent = server.sets[0];
  expect(sent.expected).toEqual(before);
  const sound = sent.data.Actions.find(a => a.ActID === 28);
  const light = sent.data.Actions.find(a => a.ActID === 29);
  expect(sound.Enabled).toBe(1);
  expect(light.Enabled).toBe(0);
  expect(sound.ActParam.TimeMode).toBe(0);
  expect(light.ActParam.TimeMode).toBe(0);
  expect(light.ActParam.LightCustomInfo.LightWeekPlanInfo.Days[0].TimeSectionInfos[0].Begin).toBe('00:30:00');
  expect(sound.ActParam.AudioCustomInfo.Days[0].TimeSectionInfos[0].End).toBe('05:45:00');
  expect(sound.ActParam.AudioCustomInfo.Days[0].TimeSectionInfos.map(s => s.AudioActParamInfo)).toEqual(
    before.Actions.find(a => a.ActID === 28).ActParam.AudioCustomInfo.Days[0].TimeSectionInfos.map(s => s.AudioActParamInfo));
  expect(sent.data.Actions.slice(0, 2)).toEqual(before.Actions.slice(0, 2));
  await expect.poll(() => pageText(host)).toMatch(/Saved.*reads back the same/);
  const layout = await inBoard(host, root => {
    const card = root.getElementById('cardCamSet');
    return {overflow: card.scrollWidth - card.clientWidth,
      rowsFit: [...card.querySelectorAll('.cs-slot')].every(el => el.scrollWidth <= el.clientWidth + 1)};
  });
  expect(layout.overflow).toBeLessThanOrEqual(2);
  expect(layout.rowsFit).toBe(true);
  if (info.project.name === 'mobile-390' && !it) {
    await inBoard(host, root => root.querySelector('[role="switch"][aria-label="Sound warning schedule"]').scrollIntoView({block: 'start'}));
    await page.screenshot({path: info.outputPath('sound-weekly-controls.png')});
    await inBoard(host, root => root.querySelector('[role="switch"][aria-label="Light warning schedule"]').scrollIntoView({block: 'start'}));
    await page.screenshot({path: info.outputPath('light-sound-weekly-controls.png')});
  }
  expect(state.errors).toEqual([]);
});

test('boolean warning switches preserve camera value types and saved-baseline history is labelled separately', async ({page}) => {
  const {host, state, server, openSettings} = await fixture(page);
  for (const a of server.cam.intrusionLink.Actions.filter(a => a.ActID === 28 || a.ActID === 29)) {
    a.Enabled = a.Enabled === 1;
    a.ActParam.Enabled = a.Enabled;
    const days = a.ActID === 28 ? a.ActParam.AudioCustomInfo.Days : a.ActParam.LightCustomInfo.LightWeekPlanInfo.Days;
    for (const d of days) for (const s of d.TimeSectionInfos) s.Enabled = s.Enabled === 1;
  }
  server.recent = [
    {at: checkedTime, setting: 'intrusionLink', ok: false, answer: 'pending: baseline saved before camera write', by: 'fixture-owner@example.com'},
    {at: baselineTime, setting: 'motion', ok: false, answer: 'unknown: no camera readback', by: 'fixture-owner@example.com'},
  ];
  const before = clone(server.cam.intrusionLink);
  await openSettings();
  const history = await inBoard(host, root => [...root.querySelectorAll('#cardCamSet .cs-recent li')].map(el => el.textContent));
  expect(history[0]).toContain('baseline saved before change');
  expect(history[0]).not.toContain('not verified');
  expect(history[1]).toContain('not verified');
  for (const label of ['Light warning schedule', 'Sound warning schedule']) {
    await inBoard(host, (root, label) => root.querySelector(`[role="switch"][aria-label="${label}"]`).click(), label);
  }
  expect(server.sets).toEqual([]);
  await pageSave(host, 'What intrusion sets off');
  await expect.poll(() => server.sets.length).toBe(1);
  const sent = server.sets[0];
  expect(sent.expected).toEqual(before);
  const sound = sent.data.Actions.find(a => a.ActID === 28), light = sent.data.Actions.find(a => a.ActID === 29);
  expect(sound.Enabled).toBe(false);
  expect(sound.ActParam.Enabled).toBe(false);
  expect(light.Enabled).toBe(true);
  expect(light.ActParam.Enabled).toBe(true);
  expect(sound.ActParam.AudioCustomInfo.Days).toEqual(before.Actions.find(a => a.ActID === 28).ActParam.AudioCustomInfo.Days);
  expect(light.ActParam.LightCustomInfo.LightWeekPlanInfo.Days).toEqual(before.Actions.find(a => a.ActID === 29).ActParam.LightCustomInfo.LightWeekPlanInfo.Days);
  await expect.poll(() => pageText(host)).toMatch(/Saved.*reads back the same/);
  expect(state.errors).toEqual([]);
});

for (const mode of ['unknown', 'mismatch']) test(`a ${mode} save stays unverified and requires a fresh camera read`, async ({page}) => {
  const {host, state, server, openSettings} = await fixture(page);
  await openSettings();
  server.mode = mode;
  await motionToggle(host);
  await pageSave(host, 'Motion detection');
  await expect.poll(() => server.sets.length).toBe(1);
  await expect.poll(() => pageText(host)).toContain('Not verified');
  expect(await inBoard(host, root => root.querySelector('#toast').textContent)).not.toMatch(/Saved to|Put back/);
  const canSave = await inBoard(host, root => {
    const p = [...root.querySelectorAll('#cardCamSet .cs-page')].find(p => p.querySelector('h5').textContent.startsWith('Motion detection'));
    return [...p.querySelectorAll('button')].some(b => /^(Save|Tap again to save)/.test(b.textContent.trim()) && !b.disabled);
  });
  expect(canSave).toBe(false);
  expect(server.sets[0].expected).toEqual({Enabled: 0, Mode: 0});
  const reads = server.reads;
  await button(host, '#cardCamSet', 'Read again');
  await expect.poll(() => server.reads).toBe(reads + 1);
  await expect.poll(() => inBoard(host, root => root.querySelector('#cardCamSet .cs-head button').disabled)).toBe(false);
  // Reading never silently throws away the user's draft. Explicitly accept the
  // fresh observed value, or discard the unsaved retry when the camera stayed off.
  if (mode === 'unknown') {
    await inBoard(host, root => [...root.querySelectorAll('#cardCamSet button')]
      .find(b => b.textContent.trim() === 'Use latest camera values')?.click());
  } else {
    expect(await motionDraft(host)).toBe('true');
    await button(host, '#cardCamSet', 'Discard');
  }
  await expect.poll(() => motionDraft(host)).toBe(mode === 'unknown' ? 'true' : 'false');
  expect(server.sets.length).toBe(1);
  expect(state.errors).toEqual([]);
});

test('a concurrent edit blocks a stale save and keeps the unsaved draft available for review', async ({page}) => {
  const {host, state, server, openSettings} = await fixture(page);
  await openSettings();
  server.cam.motion.Mode = 2; // somebody changed the actual camera after this card read it
  await motionToggle(host);
  await pageSave(host, 'Motion detection');
  await expect.poll(() => server.sets.length).toBe(1);
  await expect.poll(() => pageText(host)).toContain('changed on the camera after you read it');
  expect(server.writes).toBe(0);
  expect(server.cam.motion).toEqual({Enabled: 0, Mode: 2});
  expect(await motionDraft(host)).toBe('true');
  expect(await inBoard(host, root => root.querySelector('#toast').textContent)).not.toMatch(/Saved to/);
  expect(state.errors).toEqual([]);
});

test('the comparison shows all missing weekdays without text overlap and refreshes after a match', async ({page}, info) => {
  const {host, state, server} = await fixture(page, {comparison: true});
  await inBoard(host, root => { root.querySelector('[aria-controls="cardSched"]').click(); });
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#cardSched .schtimes span').length)).toBe(5);
  expect(await inBoard(host, root => root.querySelector('#cardSched').textContent)).toContain('Fri 5:00 AM to 7:30 PM');
  const geometry = await inBoard(host, root => {
    const card = root.getElementById('cardSched'), times = card.querySelector('.schtimes'), todo = card.querySelector('.sdtodo');
    return {overflow: card.scrollWidth - card.clientWidth, noOverlap: times.getBoundingClientRect().bottom <= todo.getBoundingClientRect().top + 1};
  });
  expect(geometry.overflow).toBeLessThanOrEqual(2);
  expect(geometry.noOverlap).toBe(true);
  const reads = server.sdReads;
  await button(host, '#cardMatch', 'Match Watchful');
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'apply').length).toBe(1);
  await expect.poll(() => server.sdReads).toBeGreaterThan(reads);
  await expect.poll(() => inBoard(host, root => root.querySelector('#cardSched').textContent)).not.toContain('73 h');
  expect(await inBoard(host, root => root.querySelector('#cardSched').textContent)).toMatch(/Matches|Covers Watchful/);
  expect(await inBoard(host, root => root.querySelector('#cardSched').textContent)).toContain('Comparison refreshed from the camera and Watchful');
  if (info.project.name === 'mobile-390') {
    await inBoard(host, root => root.getElementById('cardMatch').scrollIntoView({block: 'start'}));
    await page.screenshot({path: info.outputPath('verified-match-and-comparison.png')});
  }
  expect(state.errors).toEqual([]);
});

test('an older background report released after a fresh Match cannot replace the verified comparison', async ({page}) => {
  const {host, state, server} = await fixture(page, {comparison: true});
  let release;
  const delayed = {gate: new Promise(resolve => { release = resolve; })};
  server.sdQueue.push(delayed);
  const reads = server.sdReads;
  try {
    await page.clock.fastForward(15 * 60000 + 10);
    await expect.poll(() => server.sdReads).toBe(reads + 1);
    expect(delayed.payload.schedule.cameras[0].gapMin).toBe(4350);
    expect(delayed.payload.schedule.cameras[0].cameraAt).toBe(baselineTime);
    expect(server.sdCompleted).not.toContain(delayed.sequence);
    await button(host, '#cardMatch', 'Match Watchful');
    await expect.poll(() => server.sdReads).toBe(reads + 2);
    await expect.poll(() => scheduleText(host)).toContain('Comparison refreshed from the camera and Watchful');
    expect(await scheduleText(host)).not.toContain('73 h');
    const oldResponse = page.waitForResponse(r => r.url().includes('/functions/v1/cos-sd-check') &&
      r.headers()['x-fixture-sd-sequence'] === String(delayed.sequence));
    release();
    const completed = await oldResponse;
    await completed.finished();
    await expect.poll(() => server.sdCompleted.includes(delayed.sequence)).toBe(true);
    // Deliver the completed fetch and render frames before asserting that its
    // stale payload did not change either the displayed data or freshness label.
    await page.clock.runFor(32);
    const text = await scheduleText(host);
    expect(text).toContain('Comparison refreshed from the camera and Watchful');
    expect(text).toContain("Covers Watchful's armed time");
    expect(text).not.toContain('73 h');
    expect(text).not.toContain('verification needed');
    expect(state.errors).toEqual([]);
  } finally { release?.(); }
});

test('a newer report with older reading times or a different camera ID revokes the verified comparison label', async ({page}) => {
  const {host, state, server} = await fixture(page, {comparison: true});
  await button(host, '#cardMatch', 'Match Watchful');
  await expect.poll(() => scheduleText(host)).toContain('Comparison refreshed from the camera and Watchful');
  const misleadingReports = [
    {cameraAt: baselineTime, watchfulAt: checkedTime},
    {cameraAt: checkedTime, watchfulAt: baselineTime},
    // Same camera name and fresh timestamps cannot substitute for exact identity.
    {cameraId: 999, cameraAt: checkedTime, watchfulAt: checkedTime},
  ];
  for (const [i, queued] of misleadingReports.entries()) {
    const reads = server.sdReads;
    server.sdQueue.push(queued);
    await page.clock.fastForward(15 * 60000 + 10);
    await expect.poll(() => server.sdReads).toBe(reads + 1);
    await expect.poll(() => scheduleText(host)).toContain('Saved comparison · verification needed');
    const text = await scheduleText(host);
    expect(text).not.toContain('Comparison refreshed from the camera and Watchful');
    // A global report timestamp remains fresh; the row itself must prove its
    // camera identity and both source readings before the label can return.
    expect(queued.payload.schedule.checkedAt).toBe(checkedTime);
    if (i < misleadingReports.length - 1) {
      await button(host, '#cardMatch', 'Verify now');
      await expect.poll(() => scheduleText(host)).toContain('Comparison refreshed from the camera and Watchful');
    }
  }
  expect(state.errors).toEqual([]);
});

test('a Match result invalidates cached settings without silently discarding an unsaved draft', async ({page}) => {
  const {host, state, server, openSettings} = await fixture(page);
  await openSettings();
  await motionToggle(host);
  expect(await motionDraft(host)).toBe('true');
  await button(host, '#cardMatch', 'Match Watchful');
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'apply').length).toBe(1);
  await expect.poll(() => pageText(host)).toMatch(/read again|review.*draft|draft.*review/i);
  expect(await motionDraft(host)).toBe('true');
  expect(server.sets).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('a Match result refreshes an open settings card from the camera when there is no unsaved draft', async ({page}) => {
  const {host, state, server, openSettings} = await fixture(page);
  await openSettings();
  const endTime = () => inBoard(host, root => [...root.querySelectorAll('#cardCamSet .cs-page')]
    .find(p => p.querySelector('h5').textContent.startsWith('Intrusion schedule'))
    .querySelector('input[aria-label="Mon to"]').value);
  expect(await endTime()).toBe('06:00');
  const reads = server.reads;
  await button(host, '#cardMatch', 'Match Watchful');
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'apply').length).toBe(1);
  await expect.poll(() => server.reads).toBeGreaterThan(reads);
  await expect.poll(endTime).toBe('23:59');
  expect(server.matchCalls.find(c => c.action === 'apply').enable_supported_warnings).toBe(true);
  expect(await inBoard(host, root => root.querySelector('[role="switch"][aria-label="Light warning schedule"]').getAttribute('aria-checked'))).toBe('true');
  expect(await inBoard(host, root => root.querySelector('#cardMatch').textContent)).toContain('light on');
  expect(server.sets).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('a later read-only verification keeps the previous change available for Undo', async ({page}) => {
  const {host, state, server} = await fixture(page);
  await button(host, '#cardMatch', 'Match Watchful');
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'apply').length).toBe(1);
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#cardMatch button')].some(b => b.textContent.trim() === 'Undo'))).toBe(true);
  await button(host, '#cardMatch', 'Verify now');
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'preview').length).toBe(1);
  await button(host, '#cardMatch', 'Undo');
  await button(host, '#cardMatch', 'Tap again to undo');
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'undo').length).toBe(1);
  expect(server.matchCalls.find(c => c.action === 'undo')).toEqual({action: 'undo', run_id: 41});
  expect(server.cam.intrusionLink.Actions.find(a => a.ActID === 29).Enabled).toBe(0);
  expect(state.errors).toEqual([]);
});

test('reloading and reopening the camera card recovers Undo for the saved change rather than the latest no-op', async ({page}) => {
  const {host, state, server} = await fixture(page);
  // A later no-op run must not hide the earlier recoverable change. This data
  // lives in the simulated server, not in the card's in-memory undoRun state.
  server.undo = clone(server.cam);
  server.lastHistory = {id: 42, at: checkedTime, status: 'matched', site: 'Fixture monitoring site',
    by: 'fixture-owner@example.com', undone_at: null, undo_id: 41, undo_at: baselineTime};
  const reads = server.matchCalls.filter(c => c.action === 'last').length;
  await page.reload();
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root?.querySelectorAll('#tiles .tile').length || 0)).toBe(4);
  const opened = await inBoard(host, root => {
    for (const kind of ['down', 'issues', 'unknown', 'up']) {
      root.querySelector('#tiles .t-' + kind)?.click();
      const row = [...root.querySelectorAll('#list .row')].find(el => el.querySelector('.name')?.textContent === 'Spotter 002');
      if (row) { row.click(); return true; }
    }
    return false;
  });
  expect(opened).toBe(true);
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'last').length).toBeGreaterThan(reads);
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#cardMatch button')].some(b => b.textContent.trim() === 'Undo'))).toBe(true);
  expect(server.matchCalls.some(c => c.action === 'apply')).toBe(false);
  await button(host, '#cardMatch', 'Undo');
  expect(server.matchCalls.some(c => c.action === 'undo')).toBe(false);
  await button(host, '#cardMatch', 'Tap again to undo');
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'undo').length).toBe(1);
  expect(server.matchCalls.find(c => c.action === 'undo')).toEqual({action: 'undo', run_id: 41});
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#cardMatch button')].some(b => b.textContent.trim() === 'Undo'))).toBe(false);
  expect(state.errors).toEqual([]);
});

test('a late Schedule tile preserves the active section and opens verification without applying changes', async ({page}) => {
  const {host, state, server} = await fixture(page);
  const selected = () => inBoard(host,root=>[...root.querySelectorAll('#cardSections > :not([hidden])')].map(b=>b.id));
  const select = id => inBoard(host,(root,id)=>root.querySelector('#cardTools [aria-controls="'+id+'"]').click(),id);
  await select('cardMatch');
  expect(await selected()).toEqual(['cardMatch']);
  expect(server.matchCalls.every(c=>['last','holiday'].includes(c.action))).toBe(true);
  await select('cardDetails');
  await page.clock.fastForward(15 * 60000 + 10);
  await expect.poll(()=>inBoard(host,root=>root.querySelectorAll('[aria-controls="cardSched"]').length)).toBe(1);
  const labels=await inBoard(host,root=>[...root.getElementById('cardTools').children].map(t=>t.firstChild.textContent));
  expect(labels).toEqual([...labels].sort((a,b)=>a.localeCompare(b,'en')));
  expect(await selected()).toEqual(['cardDetails']);
  await select('cardSched');
  expect(await selected()).toEqual(['cardSched']);
  await button(host,'#cardSched','Verify now');
  await expect.poll(()=>server.matchCalls.filter(c=>c.action==='preview').length).toBe(1);
  expect(await selected()).toEqual(['cardMatch']);
  await expect.poll(()=>scheduleText(host)).toContain('Comparison refreshed from the camera and Watchful');
  await button(host,'#cardMatch','Adjust camera settings');
  expect(await selected()).toEqual(['cardCamSet']);
  expect(server.matchCalls.every(c=>['preview','last','holiday'].includes(c.action))).toBe(true);
  expect(server.sets).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('IT sees every group, finds a setting and retries one missing page without changing a different draft', async ({page}, info) => {
  const {host, server, state} = await fixture(page, {it:true});
  const {PAGES} = createRequire(import.meta.url)('../../supabase/functions/cos-camera-settings/pages.ts');
  const catalog = PAGES.map(({key, label, group}) => ({key,label,group}));
  const attempts = [];
  let retry = false, refused = false;
  const first = new Set(['motion','motionGrid','motionAreaType','motionLink','intrusion']);
  await page.route(/\/functions\/v1\/cos-camera-settings(\?|$)/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status:204,headers:cors});
    const body = route.request().postDataJSON();
    attempts.push(body);
    if (refused) return route.fulfill({status:403, headers:cors, json:{error:'Access refused.'}});
    const subset = catalog.filter(p => body.keys.includes(p.key));
    const available = p => first.has(p.key) || (retry && p.key !== 'power');
    return route.fulfill({headers:cors,json:{
      catalog, unit:'SPOTTER 002', camera:'SPOTTER 002 / Cam 1', model:'ALI-PB50-LUAIS-D', firmware:'fixture',
      identity:{verified:true,stored_serial:'fixture-1',observed_serial:'fixture-1'},
      read_at:retry ? '2026-10-06T18:20:00Z' : checkedTime,
      pages:subset.filter(available).map(p=>({...p,write:true,data:server.cam[p.key]||{Enabled:1}})),
      unavailable:subset.filter(p=>!available(p)).map(p=>({...p,reason:p.key==='power'?'unsupported':'timeout',retryable:p.key!=='power'})),
    }});
  });
  await inBoard(host,root=>{root.querySelector('[aria-controls="cardCamSet"]').click();});
  const health = () => inBoard(host,root=>root.querySelector('#cardCamSet .cs-health')?.textContent);
  await expect.poll(health).toContain('5 of 34');
  expect(await inBoard(host,root=>root.querySelectorAll('#cardCamSet .cs-grp').length)).toBe(8);
  expect(await inBoard(host,root=>root.querySelectorAll('#cardCamSet .cs-missing').length)).toBe(29);
  await inBoard(host,root=>root.querySelector('#cardCamSet').scrollIntoView({block:'start'}));
  await page.screenshot({path:info.outputPath('settings-index.png')});
  const find = value => inBoard(host,(root,value)=>{
    const input=root.querySelector('#cardCamSet input[type=search]');
    input.value=value;input.dispatchEvent(new Event('input'));
    return [...root.querySelectorAll('#cardCamSet .cs-entry:not([hidden])')].map(e=>e.textContent);
  }, value);
  expect((await find('motion detection')).length).toBe(1);
  await motionToggle(host);
  expect((await find('privacy')).length).toBe(1);
  expect(await inBoard(host,root=>root.querySelector('.cs-entry:not([hidden]) .cs-missing small').textContent)).toBe('Camera timed out');
  retry=true;
  await button(host,'#cardCamSet .cs-entry:not([hidden])','Retry');
  await expect.poll(health).toContain('6 of 34');
  expect(attempts.at(-1).keys).toEqual(['privacy']);
  expect(await motionDraft(host)).toBe('true');
  await find('');
  await button(host,'#cardCamSet','Retry missing');
  await expect.poll(health).toContain('33 of 34 pages loaded · 1 unsupported');
  expect(attempts.filter(b=>b.keys.includes('power'))).toHaveLength(1);
  expect(attempts.filter(b=>b.keys.includes('motion'))).toHaveLength(1);
  expect(await motionDraft(host)).toBe('true');
  expect(await inBoard(host,root=>root.querySelectorAll('#cardCamSet .cs-missing button').length)).toBe(0);
  expect(await inBoard(host,root=>root.querySelector('#cardCamSet').scrollWidth-root.querySelector('#cardCamSet').clientWidth)).toBeLessThanOrEqual(2);
  refused=true;
  await button(host,'#cardCamSet','Read again');
  await expect.poll(health).toContain('Previous readings only');
  expect(await inBoard(host,root=>root.querySelectorAll('#cardCamSet .cs-page [role=switch]:enabled').length)).toBe(0);
  expect(attempts.every(b=>b.action==='read' && b.camera_id===415)).toBe(true);
  expect(state.errors).toEqual([]);
});

test('alternate camera hours are read only and disappear when the editable intrusion page returns', async ({page}) => {
  const {host,server,state} = await fixture(page,{it:true});
  const catalog = Object.entries(meta).map(([key,[group,label]]) => ({key,group,label}));
  const requests = [];
  const hours = weekdays.map((_,day) => ({day,periods:day===0 ? [{begin:'00:00:00',end:'23:59:59'}]
    : day===6 ? [] : [{begin:'00:00:00',end:'06:00:00'},{begin:'18:10:15',end:'24:00:00'}]}));
  const readAt = '2026-10-06T18:16:03Z';
  let recovered = false;
  await page.route(/\/functions\/v1\/cos-camera-settings(\?|$)/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status:204,headers:cors});
    const body = route.request().postDataJSON();
    requests.push(body);
    const subset = catalog.filter(p=>body.keys.includes(p.key));
    const available = p => recovered || !['intrusionPlan','clips'].includes(p.key);
    return route.fulfill({headers:cors,json:{
      catalog, unit:'SPOTTER 002', camera:'SPOTTER 002 / Cam 1', model:'ALI-PB50-LUAIS-D', firmware:'fixture',
      identity:{verified:true,stored_serial:'fixture-1',observed_serial:'fixture-1'},read_at:checkedTime,
      pages:subset.filter(available).map(p=>({...p,write:p.key!=='clips',data:server.cam[p.key]})),
      unavailable:subset.filter(p=>!available(p)).map(p=>({...p,reason:'incomplete',retryable:true,
        ...(p.key==='intrusionPlan' && requests.length===1 ? {hours,hours_read_at:readAt} : {})})),
    }});
  });
  await inBoard(host,root=>{root.querySelector('[aria-controls="cardCamSet"]').click();});
  const health = () => inBoard(host,root=>root.querySelector('#cardCamSet .cs-health')?.textContent);
  await expect.poll(health).toContain('3 of 5');
  await button(host,'#cardCamSet','Missing (2)');
  const view = () => inBoard(host, root => {
    const el = root.querySelector('#cardCamSet .cs-hours');
    return el && {text:el.textContent,stamp:el.querySelector('time').dateTime,
      rows:[...el.querySelectorAll('dl>div')].map(row=>[row.querySelector('dt').textContent,row.querySelector('dd').innerText]),
      editing:!!el.querySelector('input,select,textarea,button'),overflow:el.scrollWidth-el.clientWidth,
      hasEditor:!!root.querySelector('#cardCamSet [data-setting=intrusionPlan]')};
  });
  const read = await view();
  expect(read.text).toContain('Read only');
  expect(read.text).toContain('Camera local time');
  expect(read.text).toContain('Central');
  expect(read.stamp).toBe(readAt);
  expect(read.rows).toHaveLength(7);
  expect(read.rows[0]).toEqual(['Sun','All day']);
  expect(read.rows[1]).toEqual(['Mon','12:00 AM – 6:00 AM\n6:10:15 PM – midnight']);
  expect(read.rows[6]).toEqual(['Sat','Off']);
  expect(read.editing).toBe(false);
  expect(read.hasEditor).toBe(false);
  expect(read.overflow).toBeLessThanOrEqual(2);
  recovered=true;
  await inBoard(host,root=>root.querySelector('#cardCamSet [aria-label="Retry Voice clips on the camera"]').click());
  await expect.poll(health).toContain('4 of 5');
  expect((await view()).stamp).toBe(readAt);
  await inBoard(host,root=>root.querySelector('#cardCamSet [aria-label="Retry Intrusion schedule"]').click());
  await expect.poll(health).toContain('5 of 5');
  expect(await view()).toBeNull();
  expect(await inBoard(host,root=>!!root.querySelector('#cardCamSet [data-setting=intrusionPlan]'))).toBe(true);
  expect(requests.every(r=>r.action==='read')).toBe(true);
  expect(state.errors).toEqual([]);
});

// James, 17 Dec 2026: "make sure that the programming is perfect to where it will update and not fail, but if it does
// there has to be a way to just start over". Runs at the phone and both desktop widths.
const goldButtons = host => inBoard(host, root => [...root.querySelectorAll('#cardMatch button.mw-go')].map(b => b.textContent.trim()));
const matchText = host => inBoard(host, root => root.querySelector('#cardMatch').textContent);

test('a press that could not finish offers Start over, and Start over runs the whole match again', async ({page}) => {
  const {host, state, server} = await fixture(page);
  server.unfinished = 1;
  await button(host, '#cardMatch', 'Match Watchful');
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'apply').length).toBe(1);
  await expect.poll(() => goldButtons(host)).toEqual(['Start over']);
  const text = await matchText(host);
  expect(text).toContain('0 of 1 cameras match Watchful. 1 did not finish.');
  expect(text).toContain('This press did not finish.');
  expect(text).toContain('Start over runs the whole match again from the top');
  expect(text).toContain('Did not finish');
  expect(text).toContain('COS tried this camera twice in this press.');
  expect(text).not.toContain('Someone needs to look');
  // The button and its explanation are on screen and inside the card at this width.
  const fits = await inBoard(host, root => {
    const card = root.querySelector('#cardMatch').getBoundingClientRect();
    return [root.querySelector('#cardMatch button.mw-go'), root.querySelector('#mwAgain')].every(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height >= 40 && r.left >= card.left - 1 && r.right <= card.right + 1 && r.right <= innerWidth + 1;
    });
  });
  expect(fits).toBe(true);
  if (process.env.SHOT_DIR) {   // look pictures, only when asked for
    const clip = await inBoard(host, root => { const el = root.querySelector('#cardMatch'); el.scrollIntoView({block: 'start'});
      const r = el.getBoundingClientRect(), y = Math.max(0, r.y); return {x: Math.max(0, r.x), y, width: r.width, height: Math.min(r.height, innerHeight - y)}; });
    await page.screenshot({path: `${process.env.SHOT_DIR}/match-start-over-${page.viewportSize().width}.png`, clip});
  }
  await button(host, '#cardMatch', 'Start over');
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'apply').length).toBe(2);
  await expect.poll(() => goldButtons(host)).toEqual(['Match Watchful']);
  expect(server.matchCalls.filter(c => c.action === 'apply')[1]).toEqual({action: 'apply', unit: 'SPOTTER 002', enable_supported_warnings: true});
  const after = await matchText(host);
  expect(after).toContain('One camera matches Watchful');
  expect(await inBoard(host, root => !!root.querySelector('#mwAgain'))).toBe(false);
  expect(server.cam.intrusionLink.Actions.find(a => a.ActID === 29).Enabled).toBe(1);
  expect(state.errors).toEqual([]);
});

test('a press that failed before reaching a camera offers Start over with the reason', async ({page}) => {
  const {host, server} = await fixture(page);
  server.watchfulDown = 1;
  await button(host, '#cardMatch', 'Match Watchful');
  await expect.poll(() => goldButtons(host)).toEqual(['Start over']);
  expect(await matchText(host)).toContain('Watchful could not be read just now, so nothing was changed.');
  await button(host, '#cardMatch', 'Start over');
  await expect.poll(() => goldButtons(host)).toEqual(['Match Watchful']);
  expect(await matchText(host)).toContain('One camera matches Watchful');
});

test('reopening the card after a press that did not finish still offers Start over', async ({page}) => {
  const {host, state, server} = await fixture(page);
  server.lastHistory = {id: 40, at: checkedTime, status: 'partly', site: 'Fixture monitoring site',
    by: 'fixture-owner@example.com', undone_at: null, undo_id: null, undo_at: null};
  server.lastStartOver = true;
  const reads = server.matchCalls.filter(c => c.action === 'last').length;
  await page.reload();
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root?.querySelectorAll('#tiles .tile').length || 0)).toBe(4);
  const opened = await inBoard(host, root => {
    for (const kind of ['down', 'issues', 'unknown', 'up']) {
      root.querySelector('#tiles .t-' + kind)?.click();
      const row = [...root.querySelectorAll('#list .row')].find(el => el.querySelector('.name')?.textContent === 'Spotter 002');
      if (row) { row.click(); return true; }
    }
    return false;
  });
  expect(opened).toBe(true);
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'last').length).toBeGreaterThan(reads);
  await expect.poll(() => goldButtons(host)).toEqual(['Start over']);
  const text = await matchText(host);
  expect(text).toContain('The last press did not finish.');
  expect(text).toContain('partly matched');
  expect(server.matchCalls.some(c => c.action === 'apply')).toBe(false);
  await button(host, '#cardMatch', 'Start over');
  await expect.poll(() => goldButtons(host)).toEqual(['Match Watchful']);
  expect(state.errors).toEqual([]);
});

// James, 24 Dec 2026: "if the camera im looking at is in the middle of a holiday scheudle then there should be an area on
// the camera card when opened to see it". Runs at the phone and both desktop widths.
const holidayOn = {label: 'christmas_newyear_2026', name: 'Christmas and New Year', practice: false, state: 'on', hand: false,
  site: 'Fixture yard', watchful: 'Fixture monitoring site', choice: 'closed_both_holidays', choice_text: 'Closed for Christmas and New Year',
  answered_at: '2026-12-18T15:40:00Z', answered_by: 'google_form',
  windows: [{name: 'Christmas', start: '2026-12-24T00:00:00', end: '2026-12-26T07:00:00', start_at: '2026-12-24T06:00:00.000Z', end_at: '2026-12-26T13:00:00.000Z', now: true, done: false},
    {name: 'New Year', start: '2026-12-31T18:00:00', end: '2027-01-02T07:00:00', start_at: '2027-01-01T00:00:00.000Z', end_at: '2027-01-02T13:00:00.000Z', now: false, done: false}],
  current: 0, next: 1, others: 0,
  cameras: [{id: 415, name: 'SPOTTER 002 / Cam 1', recorder: false, channel: 0, on: true, verified: true, checked_at: '2026-12-24T18:07:06Z', back_at: null, error: null, last: null}],
  normal: weekdays.map(d => `${d} 00:00–06:00, 18:00–24:00`), watchful_entries: [{name: 'COS Holiday - Christmas', start: '2026-12-24T00:00:00', end: '2026-12-26T07:00:00'}],
  coverage:{phase:'active',window:{start:'2026-12-24T00:00:00',end:'2026-12-26T07:00:00'},
    watchful:{matched:true,at:'2026-12-23T19:26:00Z',reason:'Exact armed calendar entry read'},
    complete:true,unknown:[],manual:[],targets:[{key:'415:0',unit:'SPOTTER 002',name:'SPOTTER 002 / Cam 1',channel:0,
      state:'verified',reason:'Saved camera readback and exact approved Watchful window match.',verified_at:'2026-12-24T18:07:06Z',restored_at:null}]},
  paused: true, hold_note: 'On the Christmas and New Year holiday schedule (24 hours, the customer is closed) until Sat, Dec 26, 7:00 AM. Match leaves these cameras alone so the site stays covered. They go back to Watchful\'s normal hours by themselves.'};
const holidayText = host => inBoard(host, root => { const el = root.querySelector('#cardHoliday'); return el && !el.hidden ? el.textContent : ''; });

test('a unit on its holiday schedule shows a Holiday schedule area on the card, and Match says it leaves it alone', async ({page}) => {
  const {host, state, server} = await fixture(page, {holiday: holidayOn});
  await expect.poll(() => holidayText(host)).toContain('On the Christmas and New Year holiday schedule');
  const text = await holidayText(host);
  for (const words of ['Holiday schedule', '24 hours now', 'Customer: Closed for Christmas and New Year · Fixture yard',
    'Goes back to its normal hours Sat, Dec 26, 7:00 AM', 'Christmas', 'New Year', 'Now', 'Next', 'SPOTTER 002 / Cam 1', '1 of 1 known channels verified matching', '✓ CAMERAS CHANGED & VERIFIED', '✓ MATCHES WATCHFUL HOLIDAY WINDOW',
    'Camera readback Thu, Dec 24, 12:07 PM', 'Watchful read: Wed, Dec 23, 1:26 PM',
    'Match Watchful leaves these cameras alone', 'Open the Holiday calendar'])
    expect(text, words).toContain(words);
  // Visible on opening the card: above the card's tools, inside the card and the screen at this width.
  const placed = await inBoard(host, root => {
    const el = root.querySelector('#cardHoliday'), tools = root.querySelector('#cardTools'), r = el.getBoundingClientRect(), card = root.querySelector('#panel').getBoundingClientRect();
    return {above: r.bottom <= tools.getBoundingClientRect().top + 1, inside: r.left >= card.left - 1 && r.right <= card.right + 1 && r.right <= innerWidth + 1, wide: r.width > 200};
  });
  expect(placed).toEqual({above: true, inside: true, wide: true});
  const evidence = await inBoard(host, root=>{const e=root.querySelector('#cardHoliday .hol-evidence');return {green:e.classList.contains('good'),headings:[...e.querySelectorAll('strong')].map(x=>x.textContent)};});
  expect(evidence).toEqual({green:true,headings:['✓ CAMERAS CHANGED & VERIFIED','✓ MATCHES WATCHFUL HOLIDAY WINDOW']});
  await inBoard(host, root=>root.querySelector('#cardHoliday .hol-more > summary')?.click());
  const details=await inBoard(host,root=>{const e=root.querySelector('#cardHoliday .hol-more');return {open:e.open,text:e.textContent};});
  expect(details.open).toBe(true);expect(details.text).toContain('On the Watchful calendar: Christmas');
  await inBoard(host, root => root.querySelector('[aria-controls="cardMatch"]')?.click());
  await expect.poll(() => matchText(host)).toContain('Match leaves these cameras alone so the site stays covered');
  if (process.env.SHOT_DIR) {
    const clip = await inBoard(host, root => { const el = root.querySelector('#cardHoliday'); el.scrollIntoView({block: 'start'});
      const r = el.getBoundingClientRect(), y = Math.max(0, r.y); return {x: Math.max(0, r.x), y, width: r.width, height: Math.min(r.height, innerHeight - y)}; });
    await page.screenshot({path: `${process.env.SHOT_DIR}/holiday-card-${page.viewportSize().width}.png`, clip});
  }
  expect(server.matchCalls.filter(c => c.action === 'holiday').length).toBeGreaterThan(0);
  expect(server.matchCalls.some(c => c.action==='apply'||c.action==='undo')).toBe(false);
  expect(server.writes).toBe(0);
  expect(state.errors).toEqual([]);
});

for (const [label,coverage,headline] of [
  ['absent',null,'EXACT WINDOW MATCH NOT VERIFIED'],
  ['incomplete',{...holidayOn.coverage,targets:holidayOn.coverage.targets.map(t=>({...t,state:'attention',reason:'Latest camera readback failed'}))},'VERIFICATION INCOMPLETE'],
]) test('a holiday with '+label+' exact evidence never presents an all-clear',async({page})=>{
  const {host,state,server}=await fixture(page,{holiday:{...holidayOn,coverage}});
  await expect.poll(()=>holidayText(host)).toContain('Holiday schedule needs verification');
  const text=await holidayText(host);
  expect(text).toContain(headline);
  expect(text).toContain('Readback incomplete');
  expect(text).not.toContain('CAMERAS CHANGED & VERIFIED');
  expect(text).not.toContain('24 hours now');
  const tone=await inBoard(host,root=>root.querySelector('#cardHoliday .hol-evidence')?.className);
  expect(tone).toContain('warn');expect(tone).not.toContain('good');
  await inBoard(host,root=>root.querySelector('[aria-controls="cardMatch"]')?.click());
  await expect.poll(()=>matchText(host)).toContain('Match leaves these cameras alone so the site stays covered');
  expect(server.matchCalls.some(c=>c.action==='apply'||c.action==='undo')).toBe(false);
  expect(server.writes).toBe(0);expect(state.errors).toEqual([]);
});

test('a unit with no holiday going on shows no Holiday schedule area', async ({page}) => {
  const {host, server} = await fixture(page);
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'holiday').length).toBeGreaterThan(0);
  expect(await holidayText(host)).toBe('');
});

// 31 Dec 2026 (James: "A yes"; Victor's card on Solar Spotter 009 said it could not look at the schedule):
// a unit on no holiday list gets a picker, the pick is saved once, and the card checks against it straight away.
test('an unlinked unit offers the Watchful site picker and checks after Save', async ({page}) => {
  const {host, state, server} = await fixture(page, {unlinked: true});
  await button(host, '#cardMatch', 'Verify now');
  await expect.poll(() => inBoard(host, root => !!root.querySelector('#mwLink select'))).toBe(true);
  expect(await inBoard(host, root => root.querySelector('#cardMatch').textContent)).toContain('Pick it below');
  expect(await inBoard(host, root => root.querySelector('#mwLink select').value)).toBe('01a2c829-6188-7dd2-9113-69f933670e53');
  expect(await inBoard(host, root => [...root.querySelectorAll('#mwLink optgroup')].map(g => g.label))).toEqual(['Likely', 'All other sites']);
  await button(host, '#mwLink', 'Save');
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'link_set').length).toBe(1);
  expect(server.matchCalls.find(c => c.action === 'link_set').watchful_project_id).toBe('01a2c829-6188-7dd2-9113-69f933670e53');
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'preview').length).toBe(2);
  await expect.poll(() => inBoard(host, root => !root.querySelector('#mwLink'))).toBe(true);
  expect(server.matchCalls.some(c => c.action === 'apply')).toBe(false);
  expect(server.writes).toBe(0);
  expect(state.errors).toEqual([]);
});

test('a recorder unit: Verify lists each camera behind the recorder, and Match this camera only does just one', async ({page}, info) => {
  const {host, state, server} = await fixture(page, {recorder: true});
  await button(host, '#cardMatch', 'Verify now');
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#cardMatch .mw-one').length)).toBe(2);
  expect(await inBoard(host, root => root.querySelector('#mwRecorder')?.textContent)).toContain('one at a time');
  expect(await inBoard(host, root => root.querySelector('#cardMatch').textContent)).toContain('left as they are on the recorder');
  await inBoard(host, root => [...root.querySelectorAll('#cardMatch .mw-cam')].find(c => c.textContent.includes('camera 2')).querySelector('.mw-one').click());
  await expect.poll(() => server.matchCalls.filter(c => c.action === 'apply').map(c => c.channel)).toEqual([2]);
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#cardMatch .mw-cam')].map(c => [c.querySelector('h5').textContent, !!c.querySelector('.mw-one')]))).toEqual([
    ['Spotter 002 recorder · camera 1Would change', true], ['Spotter 002 recorder · camera 2Intrusion matches Watchful', false]]);
  expect(await inBoard(host, root => [...root.querySelectorAll('#cardMatch button.mw-go')].map(b => b.textContent.trim()))).toEqual(['Match Watchful']);
  const overflow = await inBoard(host, root => { const c = root.getElementById('cardMatch'); return c.scrollWidth - c.clientWidth; });
  expect(overflow).toBeLessThanOrEqual(2);
  if (info.project.name === 'mobile-390') {
    await inBoard(host, root => root.getElementById('cardMatch').scrollIntoView({block: 'start'}));
    await page.screenshot({path: info.outputPath('recorder-match-one-camera.png')});
  }
  expect(state.errors).toEqual([]);
});
