import {test, expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
import {readFileSync} from 'node:fs';

// 13 Dec 2026 (James: offload to the phone, keep nothing unless needed, then Drive): a clip comes back as the video itself
const CLIP = readFileSync(new URL('./fixtures/wall-one-frame.mp4', import.meta.url));
const phoneClip = (cors, meta) => ({status: 200, headers: {...cors, 'access-control-expose-headers': 'x-clip', 'content-type': 'video/mp4', 'x-clip': encodeURIComponent(JSON.stringify(meta))}, body: CLIP});

// Footage requests (James, 12 Dec 2026: "I get requests for footage from time to time I would like to have an area where
// I can investigate on COS"). The Footage tab: pick the unit and the time, COS asks every camera, pull clips under the
// request's name, and the request lists its clips with links to copy or email.
const unit = (name, extra = {}) => ({
  unit: name, placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN',
  cameras: 1, online: 1, offline: 0, unknown: 0, down: [], onlineInShop: false, publicIp: null, observedAt: fresh,
  cameraList: [{name: name + ' / Cam 1', status: 'online', atSite: true}], source: 'star4live', ...extra,
});
const units = [unit('HELIOS 001'), unit('SPOTTER 002')];
const reportOf = rows => ({
  contract: 'COS_STAR_UNIT_STATUS_V1', units: rows, counts: countUnits(rows),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live',
});
// The board draws inside a closed shadow root; read it through the host's own handle.
const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) => (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);

test('the Footage tab finds footage on every camera, pulls clips under a request and lists them to send', async ({page}) => {
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(units)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const asked = [], kept = [];
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    const cam = body.camera_id === 415 ? 'SPOTTER 002 / Cam 1' : 'SPOTTER 002 / Cam 2';
    if (body.action === 'clip' && body.to === 'phone') return route.fulfill(phoneClip(cors, {camera: cam, begin: body.begin, seconds: body.seconds, bytes: CLIP.length, case: body.case}));
    if (body.action === 'clip' && body.to === 'drive') { const c = {camera: cam, begin: body.begin, seconds: body.seconds, bytes: CLIP.length, case: body.case, url: 'https://drive.google.com/file/d/f' + kept.length + '/view', drive: true}; kept.push(c); return route.fulfill({status: 200, headers: cors, json: c}); }
    const json = body.action === 'requests' ? {clips: kept.map((c, i) => ({...c, id: i + 1, at: '2026-10-06T08:00:00Z', unit: 'SPOTTER 002'}))}
      : body.action === 'cameras' ? {cameras: [{id: 415, name: 'SPOTTER 002 / Cam 1', model: 'ALI-PB81-AI-D', port: 1400}, {id: 416, name: 'SPOTTER 002 / Cam 2', model: 'ALI-PB81-AI-D', port: 1500}]}
      : body.action === 'search' ? {segments: [{begin: body.begin, end: body.end, motion: false}, {begin: body.begin + 120, end: body.begin + 140, motion: true}]}
      : {};
    return route.fulfill({status: 200, headers: cors, json});
  });
  await inBoard(host, root => { root.getElementById('tabFoot').hidden = false; root.getElementById('tabFoot').click(); });
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody input[aria-label="Unit"]') !== null)).toBe(true);
  await inBoard(host, root => {
    const set = (l, v) => { const i = root.querySelector('#footBody input[aria-label="' + l + '"]'); i.value = v; i.dispatchEvent(new Event('change')); };
    set('Unit', 'SPOTTER 002'); set('Day', '2026-10-05'); set('From', '05:00'); set('To', '05:09'); set('Request name', 'Fixture request 88');
    [...root.querySelectorAll('#footBody .dk-go')].find(b => b.textContent === 'Find footage on every camera').click();
  });
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-cam .dk-bar').length)).toBe(2);
  expect(asked.filter(a => a.action === 'search').map(a => a.camera_id)).toEqual([415, 416]);
  // a 10-minute window: the whole window is 11 clips of up to 55 s; pull Cam 1's motion clip instead
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-cam').textContent)).toContain('Pull the whole window (11 clips)');
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-cam')][0].querySelector('.dk-go.alt').click());
  // the clip lands on this phone: it plays from the phone, Save / Send is ready at once, nothing kept in COS
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-mine .ft-clip').length)).toBe(1);
  expect(asked.find(a => a.action === 'clip')).toMatchObject({camera_id: 415, seconds: 30, case: 'Fixture request 88', to: 'phone'});
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-mine video').getAttribute('src'))).toMatch(/^blob:/);
  expect(await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-mine button')].map(b => b.textContent))).toEqual(['Save / Send', 'Keep in Drive']);
  // Keep in Drive: the same moment is saved to Drive under the request, and the request lists it
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-mine button')].find(b => b.textContent === 'Keep in Drive').click());
  await expect.poll(() => asked.find(a => a.action === 'clip' && a.to === 'drive')).toMatchObject({camera_id: 415, case: 'Fixture request 88'});
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody .ft-req.drive b')?.textContent || '')).toBe('Fixture request 88');
  expect(await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-mine a')].map(a => a.textContent))).toEqual(['In Drive ✓ · Open']);
  // pull at a chosen time (James, 13 Dec 2026: a camera with no motion marks and a long window had nothing to pull)
  await inBoard(host, root => {
    const cam2 = [...root.querySelectorAll('#footBody .ft-cam')][1];
    const t = cam2.querySelector('input[type="time"]'); t.value = '05:03:10'; t.dispatchEvent(new Event('change'));
    const l = cam2.querySelector('select'); l.value = '15'; l.dispatchEvent(new Event('change'));
    [...cam2.querySelectorAll('button')].find(b => b.textContent === 'Pull this clip').click();
  });
  await expect.poll(() => asked.filter(a => a.action === 'clip' && a.to === 'phone').length).toBe(2);
  const second = asked.filter(a => a.action === 'clip' && a.to === 'phone')[1];
  expect(second).toMatchObject({camera_id: 416, seconds: 15, case: 'Fixture request 88'});
  expect(new Date(second.begin * 1000).toISOString()).toBe('2026-10-05T10:03:10.000Z');
  if (process.env.SHOT_DIR) {
    const shot = async (sel, n) => { await inBoard(host, (root, q) => root.querySelector(q).scrollIntoView({block: 'start'}), sel); await page.waitForTimeout(300); await page.screenshot({path: process.env.SHOT_DIR + '/' + test.info().project.name + '-foot-' + n + '.png'}); };
    await shot('#footBody .ft-hero', 1); await shot('#footBody .ft-mine', 2);
  }
  expect(state.errors).toEqual([]);
});

// Motion (James, 13 Dec 2026): motion read from every camera's card, busiest unit first, Flag and Pull clip.
// 13 Dec 2026 (James: "a way to pull up equipment by customer names also" and "guy stealing a box. Cos would look for that
// in the footage"): type part of a customer's name, pick its unit, say what to look for; COS turns each motion moment
// into a still on the phone, the server scores each, and the best match comes first with Pull 30 s here.
test('the Footage tab finds a unit by customer and lets COS look for what was asked', async ({page}) => {
  const rows = [unit('HELIOS 001', {site: 'Acme Lumber'}), unit('SPOTTER 002', {site: 'Kiewit Bridge'}), unit('SPOTTER 003', {site: 'Kiewit Bridge'})];
  // the finder runs on the phone; here a stand-in sees a person and a bag in the second still only
  await page.addInitScript(() => { let n = 0; window.__COS_TEST_DETECT__ = async () => (++n === 2
    ? [{cls: 'person', score: 0.91, box: [10, 10, 40, 80]}, {cls: 'backpack', score: 0.55, box: [40, 40, 20, 20]}]
    : [{cls: 'car', score: 0.6, box: [100, 50, 80, 40]}]); });
  const {app} = await mountFleet(page, false, {cameraStatus: reportOf(rows)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const asked = [];
  let base = 0;
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    if (body.action === 'clip' && body.to === 'phone') return route.fulfill(phoneClip(cors, {camera: 'SPOTTER 003 / Cam 1', begin: body.begin, seconds: body.seconds, bytes: CLIP.length}));
    if (body.action === 'search') base = body.begin;
    const json = body.action === 'requests' ? {clips: []}
      : body.action === 'cameras' ? {cameras: [{id: 417, name: 'SPOTTER 003 / Cam 1', model: 'ALI-PB81-AI-D', port: 1400}]}
      : body.action === 'search' ? {segments: [{begin: body.begin, end: body.end, motion: false},
          {begin: body.begin + 100, end: body.begin + 110, motion: true}, {begin: body.begin + 300, end: body.begin + 312, motion: true}, {begin: body.begin + 500, end: body.begin + 505, motion: true}]}
      : {};
    return route.fulfill({status: 200, headers: cors, json});
  });
  await inBoard(host, root => { root.getElementById('tabFoot').hidden = false; root.getElementById('tabFoot').click(); });
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody input[aria-label="Unit"]') !== null)).toBe(true);
  // part of the customer's name lists the customer with its two units; tap it, then the unit
  await inBoard(host, root => { const i = root.querySelector('#footBody input[aria-label="Unit"]'); i.value = 'kiew'; i.dispatchEvent(new Event('input')); });
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#footBody .ft-sugi.cust')].map(b => b.textContent))).toEqual(['Kiewit Bridge2 units · customer']);
  await inBoard(host, root => root.querySelector('#footBody .ft-sugi.cust').click());
  expect(await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-custunits .ft-quick')].map(b => b.textContent))).toEqual(['Spotter 002', 'Spotter 003']);
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-custunits .ft-quick')][1].click());
  if (process.env.SHOT_DIR) {
    await inBoard(host, root => { const i = root.querySelector('#footBody input[aria-label="Unit"]'); i.value = 'kiew'; i.dispatchEvent(new Event('input')); });
    await page.waitForTimeout(300); await page.screenshot({path: process.env.SHOT_DIR + '/' + test.info().project.name + '-customer.png'});
    await inBoard(host, root => root.querySelector('#footBody .ft-sugi.cust').click());
    await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-custunits .ft-quick')][1].click());
  }
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-sel').textContent)).toBe('Spotter 003 · Kiewit Bridge');
  // say what to look for; the button says Find it
  await inBoard(host, root => {
    const set = (l, v) => { const i = root.querySelector('#footBody input[aria-label="' + l + '"]'); i.value = v; i.dispatchEvent(new Event('change')); };
    set('Day', '2026-10-05'); set('From', '05:00'); set('To', '05:30'); set('Looking for', 'man carrying a box');
  });
  await inBoard(host, root => [...root.querySelectorAll('#footBody .dk-go')].find(b => b.textContent === 'Find it on every camera').click());
  // three motion moments, each pulled as a 5-second look and checked on the phone; nothing is sent to an AI service
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-lookbox .ft-look.hit').length), {timeout: 20000}).toBe(1);
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody .ft-lookbox .ft-prog') === null)).toBe(true);
  expect(asked.filter(a => a.action === 'clip').map(a => [a.camera_id, a.seconds, a.to])).toEqual([[417, 5, 'phone'], [417, 5, 'phone'], [417, 5, 'phone']]);
  expect(asked.filter(a => a.action === 'look').length).toBe(0);
  const hit = await inBoard(host, root => root.querySelector('#footBody .ft-look.hit').textContent);
  expect(hit).toContain('Clear');
  expect(hit).toContain('Seen: Person 91%, Bag 55%');
  expect(hit).toContain('5:05:01 AM');
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-lookbox > p.note').textContent)).toContain('looks on this phone for people, bags');
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-look.hit img').getAttribute('src'))).toMatch(/^blob:/);
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-lookbox details summary').textContent)).toBe('Not it (2)');
  if (process.env.SHOT_DIR) {
    await inBoard(host, root => root.querySelector('#footBody .ft-lookbox').scrollIntoView({block: 'start'})); await page.waitForTimeout(300);
    await page.screenshot({path: process.env.SHOT_DIR + '/' + test.info().project.name + '-look.png'});
  }
  // Pull 30 s here: from 10 s before the moment, to the phone
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-look.hit button')].find(b => b.textContent === 'Pull 30 s here').click());
  await expect.poll(() => asked.filter(a => a.action === 'clip' && a.seconds === 30).length).toBe(1);
  expect(asked.find(a => a.action === 'clip' && a.seconds === 30)).toMatchObject({camera_id: 417, begin: base + 291, to: 'phone'});
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-mine .ft-clip').length)).toBe(1);
});

test('the Motion tab lists motion by unit, flags an event and pulls its clip', async ({page}) => {
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(units)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const asked = [];
  let flagged = false;
  const ev = (cameraId, camera, unit, begin) => ({cameraId, camera, unit, begin, end: begin + 12, flagged: false});
  await page.route(/\/functions\/v1\/cos-camera-motion(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    if (body.action === 'flag') { flagged = true; return route.fulfill({status: 200, headers: cors, json: {ok: true}}); }
    const events = [ev(415, 'SPOTTER 002 / Cam 1', 'SPOTTER 002', 1791200000), ev(416, 'SPOTTER 002 / Cam 2', 'SPOTTER 002', 1791199000), ev(9, 'HELIOS 001 / Cam 001', 'HELIOS 001', 1791198000)];
    if (flagged) events[0].flagged = true;
    return route.fulfill({status: 200, headers: cors, json: {at: '2026-10-06T08:00:00Z', hours: body.hours, scan: {cameras: 269, reached: 265, lastRun: '2026-10-06T07:53:00Z'}, events, flagged: flagged ? [events[0]] : []}});
  });
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    if (body.action === 'clip') return route.fulfill(phoneClip(cors, {camera: 'SPOTTER 002 / Cam 1', begin: body.begin, seconds: body.seconds, bytes: CLIP.length, case: body.case}));
    const json = body.action === 'requests' ? {clips: []} : {};
    return route.fulfill({status: 200, headers: cors, json});
  });
  await inBoard(host, root => { root.getElementById('tabMotion').hidden = false; root.getElementById('tabMotion').click(); });
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#motBody .ft-req').length)).toBe(2);
  expect(await inBoard(host, root => [...root.querySelectorAll('#motBody .ft-req b')].map(b => b.textContent))).toEqual(['SPOTTER 002', 'HELIOS 001']);
  expect(await inBoard(host, root => root.querySelector('#motBody .note').textContent)).toContain('269 cameras read in the last 2 hours (4 did not answer)');
  await inBoard(host, root => [...root.querySelectorAll('#motBody .ft-clips li')][0].querySelector('button').click());
  await expect.poll(() => asked.find(a => a.action === 'flag')).toMatchObject({camera_id: 415, begin: 1791200000, on: true});
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#motBody .chips .chip')].map(c => c.textContent).join('|'))).toContain('Flagged (1)');
  await inBoard(host, root => [...root.querySelectorAll('#motBody .ft-clips li')][0].querySelectorAll('button')[1].click());
  await expect.poll(() => asked.find(a => a.action === 'clip')).toMatchObject({camera_id: 415, begin: 1791199995, seconds: 22});
  expect(asked.find(a => a.action === 'clip').case).toMatch(/^Motion \d{4}-\d{2}-\d{2}$/);
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#motBody .ft-clips li')][0].textContent)).toContain('Save / Send');
  expect(await inBoard(host, root => [...root.querySelectorAll('#motBody .ft-clips li')][0].textContent)).toContain('Keep in Drive');
  expect(state.errors).toEqual([]);
});

test('the Footage tab says whether Watchful dispatched at the picked site and pulls footage at that alarm', async ({page}) => {
  // James, 13 Dec 2026: "Mario trying to figure out if we dispatched on them ... I need to be able to get it"
  const rows = [unit('SPOTTER 292', {site: 'Blazer Building Southwest: Hartwood at Windstone'})];
  const {app} = await mountFleet(page, false, {cameraStatus: reportOf(rows)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const asked = [];
  const now = await page.evaluate(() => Date.now());
  const ago = m => new Date(now - m * 60000).toISOString();
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    const json = body.action === 'requests' ? {clips: []}
      : body.action === 'alarms' ? {site: {id: '8122503e-1ac1-41b8-a5e0-4a9c225a9c53', name: 'Blazer Building Southwest - Hartwood at Windstone'}, hours: body.hours, readAt: ago(0), alarms: [
          {ref: 'A-3', at: ago(10), status: 'other', title: 'Activity', seen: 'Two individuals are observed walking on site.', by: 'Monitoring Team Watchful', outcome: 'Recorded as other', done: [], doneAt: null, open: false, handled: 'Monitoring Team Watchful'},
          {ref: 'A-2', at: ago(40), status: 'intruder', title: 'Intruder', seen: 'A person is walking across the construction site.', by: 'AI', outcome: 'Recorded as trespass', done: ['police'], doneAt: ago(14), open: false, handled: 'Monitoring Team Watchful'},
          {ref: 'A-1', at: ago(90), status: 'false alarm', title: 'False alarm', seen: 'A car on the road.', by: 'AI', outcome: 'Confirmed as a false alarm', done: [], doneAt: null, open: false, handled: 'Quill'}]}
      : body.action === 'cameras' ? {cameras: [{id: 501, name: 'SPOTTER 292 / Cam 1', model: 'ALI-PB81-AI-D', port: 1400}]}
      : body.action === 'search' ? {segments: []}
      : {};
    return route.fulfill({status: 200, headers: cors, json});
  });
  await inBoard(host, root => { root.getElementById('tabFoot').hidden = false; root.getElementById('tabFoot').click(); });
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody input[aria-label="Unit"]') !== null)).toBe(true);
  await inBoard(host, root => { const i = root.querySelector('#footBody input[aria-label="Unit"]'); i.value = 'hartwood'; i.dispatchEvent(new Event('input')); });
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-sugi.cust').length)).toBe(1);
  await inBoard(host, root => root.querySelector('#footBody .ft-sugi.cust').click());
  // the site's alarms are read at once; the answer is on top
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody .ft-al-head b')?.textContent)).toBe('Yes: police called 1 time');
  const alarm = asked.find(a => a.action === 'alarms');
  expect(alarm.site).toBe('Blazer Building Southwest: Hartwood at Windstone');
  expect(alarm.hours).toBe(24);
  // the police one and the open "other" one are listed; the false alarm is folded
  expect(await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-alarms > .ft-als .ft-al-b')].map(b => b.textContent))).toEqual(['No dispatch', 'Police called']);
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-alarms details summary').textContent)).toBe('False alarms and no threat (1)');
  if (process.env.SHOT_DIR) {
    await inBoard(host, root => root.querySelector('#footBody .ft-alarms').scrollIntoView({block: 'start'})); await page.waitForTimeout(300);
    await page.screenshot({path: process.env.SHOT_DIR + '/' + test.info().project.name + '-alarms.png'});
  }
  // Footage at this time searches the unit's cameras from 5 min before to 10 min after the alarm
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-al.sent .dk-go')][0].click());
  await expect.poll(() => asked.filter(a => a.action === 'search').length).toBe(1);
  const search = asked.find(a => a.action === 'search');
  const at = Math.floor((now - 40 * 60000) / 1000);
  expect(Math.abs(search.begin - (at - 300))).toBeLessThan(120);
  // 3 days asks again
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-alarms .ft-quick')].find(b => b.textContent === 'Last 3 days').click());
  await expect.poll(() => asked.filter(a => a.action === 'alarms').map(a => a.hours)).toEqual([24, 72]);
});
// These tests intercept every fixture request: a denied export must neither
// reach the clip action nor silently add anything to the phone or Drive.
async function boundedSearch(page) {
  const {app} = await mountFleet(page, false, {cameraStatus: reportOf(units)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const calls=[];
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status:204, headers:cors});
    const body=route.request().postDataJSON(); calls.push(body);
    if(body.action==='clip') return route.fulfill(phoneClip(cors,{camera:'Fixture / Cam',begin:body.begin,seconds:body.seconds,case:body.case,bytes:CLIP.length}));
    const cameras=body.unit==='HELIOS 001' ? [{id:501,name:'HELIOS 001 / Cam 1'}] : [{id:415,name:'SPOTTER 002 / Cam 1'},{id:416,name:'SPOTTER 002 / Cam 2'}];
    const json=body.action==='cameras' ? {cameras} : body.action==='search' ? {segments:[{begin:body.begin,end:body.end,motion:false}]} : {clips:[]};
    return route.fulfill({status:200, headers:cors, json});
  });
  await inBoard(host, root => { root.getElementById('tabFoot').hidden=false; root.getElementById('tabFoot').click(); });
  await expect.poll(() => inBoard(host, root => !!root.querySelector('#footBody input[aria-label="Unit"]'))).toBe(true);
  const edit=values=>inBoard(host,(root,updates)=>{
    for(const [label,value] of Object.entries(updates)){const input=root.querySelector('#footBody input[aria-label="'+label+'"]'); input.value=value; input.dispatchEvent(new Event('change'));}
  },values);
  const read=label=>inBoard(host,(root,label)=>root.querySelector('#footBody input[aria-label="'+label+'"]').value,label);
  const click=(label,under='#footBody')=>inBoard(host,(root,{label,under})=>[...root.querySelectorAll(under+' button')].find(b=>b.textContent===label)?.click(),{label,under});
  const ready=()=>expect.poll(()=>inBoard(host,root=>root.querySelectorAll('#footBody .ft-cam .dk-bar').length)).toBe(2);
  const result=()=>inBoard(host,root=>root.querySelector('#footBody .dk-msg')?.textContent||'');
  const exports=()=>calls.filter(x=>x.action==='clip');
  await edit({Unit:'Spotter 002',Day:'2026-10-05',From:'05:00',To:'05:09'});
  await click('Find footage on every camera'); await ready();
  return {host,read,edit,click,ready,result,exports};
}

for(const [label,change,button] of [
  ['unit and date',{Unit:'Helios 001',Day:'2026-10-04'},'Pull this clip'],
  ['From time',{From:'05:01'},"Pull each camera's chosen time"],
  ['To time',{To:'05:07'},'Pull this clip'],
  ['Last hour quick pick','Last hour','Pull this clip'],
  ['Today quick pick','Today',"Pull each camera's chosen time"],
  ['Yesterday quick pick','Yesterday','Pull this clip'],
  ['Last night quick pick','Last night','Pull this clip'],
]){
  test('Footage requires a fresh search after editing '+label,async({page})=>{
    const {host,read,edit,click,result,exports}=await boundedSearch(page);
    if(typeof change==='string'){
      await click(change);
      if(change==='Today'||change==='Yesterday') expect(await read('From')).toBe('00:00');
      if(change==='Yesterday'||change==='Last night') expect(await read('To')).toBe('23:59');
      if(change==='Last night') expect(await read('From')).toBe('18:00');
      if(change==='Last hour') expect(await read('From')).not.toBe('05:00');
    }else { await edit(change); for(const [key,val] of Object.entries(change)) expect(await read(key)).toBe(val); }
    await click(button);
    await expect.poll(async()=>({message:await result(),exports:exports().length}),{timeout:2500})
      .toMatchObject({message:expect.stringContaining('Find footage again'),exports:0});
    expect(await inBoard(host,root=>root.querySelectorAll('.ft-mine .ft-clip').length)).toBe(0);
  });
}

test('Footage blocks out-of-window export and trims an in-window clip at the end',async({page})=>{
  const {edit,click,result,exports}=await boundedSearch(page);
  await edit({'Start at SPOTTER 002 / Cam 1':'04:59:00'});
  await click('Pull this clip');
  await expect.poll(async()=>({message:await result(),exports:exports().length}),{timeout:2500})
    .toMatchObject({message:expect.stringContaining('Pick a clip start inside the searched window'),exports:0});
  await edit({'Start at SPOTTER 002 / Cam 1':'05:09:49'});
  await click('Pull this clip');
  await expect.poll(()=>exports().length).toBe(1);
  expect(exports()[0]).toMatchObject({camera_id:415,to:'phone',seconds:10});
  expect(new Date(exports()[0].begin*1000).toISOString()).toBe('2026-10-05T10:09:49.000Z');
});

test('Footage regenerates its default label but keeps a deliberate request name',async({page})=>{
  const {read,edit,click,ready}=await boundedSearch(page);
  expect(await read('Request name')).toMatch(/Spotter 002 2026-10-05/i);
  await edit({Day:'2026-10-04'}); await click('Find footage on every camera'); await ready();
  expect(await read('Request name')).toMatch(/Spotter 002 2026-10-04/i);
  await edit({Day:'2026-10-03','Request name':'Keep this case'}); await click('Find footage on every camera'); await ready();
  expect(await read('Request name')).toBe('Keep this case');
});


test('Footage at a midnight alarm includes the actual alarm time', async ({page}) => {
  // James, 13 Dec 2026: "Mario trying to figure out if we dispatched on them ... I need to be able to get it"
  const rows = [unit('SPOTTER 292', {site: 'Blazer Building Southwest: Hartwood at Windstone'})];
  const {app} = await mountFleet(page, false, {cameraStatus: reportOf(rows)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const asked = [];
  const now = Date.parse('2026-12-13T06:42:00Z');
  await page.clock.setFixedTime(new Date(now));
  const ago = m => new Date(now - m * 60000).toISOString();
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    if (body.action === 'clip') return route.fulfill(phoneClip(cors, {camera:'SPOTTER 292 / Cam 1',begin:body.begin,seconds:body.seconds,case:body.case,bytes:CLIP.length}));
    const json = body.action === 'requests' ? {clips: []}
      : body.action === 'alarms' ? {site: {id: '8122503e-1ac1-41b8-a5e0-4a9c225a9c53', name: 'Blazer Building Southwest - Hartwood at Windstone'}, hours: body.hours, readAt: ago(0), alarms: [
          {ref: 'A-3', at: ago(10), status: 'other', title: 'Activity', seen: 'Two individuals are observed walking on site.', by: 'Monitoring Team Watchful', outcome: 'Recorded as other', done: [], doneAt: null, open: false, handled: 'Monitoring Team Watchful'},
          {ref: 'A-2', at: ago(40), status: 'intruder', title: 'Intruder', seen: 'A person is walking across the construction site.', by: 'AI', outcome: 'Recorded as trespass', done: ['police'], doneAt: ago(14), open: false, handled: 'Monitoring Team Watchful'},
          {ref: 'A-1', at: ago(90), status: 'false alarm', title: 'False alarm', seen: 'A car on the road.', by: 'AI', outcome: 'Confirmed as a false alarm', done: [], doneAt: null, open: false, handled: 'Quill'}]}
      : body.action === 'cameras' ? {cameras: [{id: 501, name: 'SPOTTER 292 / Cam 1', model: 'ALI-PB81-AI-D', port: 1400}]}
      : body.action === 'search' ? {segments: [{begin:body.begin,end:body.end,motion:false}]}
      : {};
    return route.fulfill({status: 200, headers: cors, json});
  });
  await inBoard(host, root => { root.getElementById('tabFoot').hidden = false; root.getElementById('tabFoot').click(); });
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody input[aria-label="Unit"]') !== null)).toBe(true);
  await inBoard(host, root => { const i = root.querySelector('#footBody input[aria-label="Unit"]'); i.value = 'hartwood'; i.dispatchEvent(new Event('input')); });
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-sugi.cust').length)).toBe(1);
  await inBoard(host, root => root.querySelector('#footBody .ft-sugi.cust').click());
  // the site's alarms are read at once; the answer is on top
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody .ft-al-head b')?.textContent)).toBe('Yes: police called 1 time');
  const alarm = asked.find(a => a.action === 'alarms');
  expect(alarm.site).toBe('Blazer Building Southwest: Hartwood at Windstone');
  expect(alarm.hours).toBe(24);
  // the police one and the open "other" one are listed; the false alarm is folded
  expect(await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-alarms > .ft-als .ft-al-b')].map(b => b.textContent))).toEqual(['No dispatch', 'Police called']);
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-alarms details summary').textContent)).toBe('False alarms and no threat (1)');
  if (process.env.SHOT_DIR) {
    await inBoard(host, root => root.querySelector('#footBody .ft-alarms').scrollIntoView({block: 'start'})); await page.waitForTimeout(300);
    await page.screenshot({path: process.env.SHOT_DIR + '/' + test.info().project.name + '-alarms.png'});
  }
  // Footage at this time searches the unit's cameras from 5 min before to 10 min after the alarm
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-al.sent .dk-go')][0].click());
  await expect.poll(() => asked.filter(a => a.action === 'search').length).toBe(1);
  const search = asked.find(a => a.action === 'search');
  const at = Math.floor((now - 40 * 60000) / 1000);
  expect(search).toMatchObject({camera_id:501, begin:at-300, end:at+600});
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody .ft-cam input[type="datetime-local"]') !== null)).toBe(true);
  await inBoard(host, root => {
    const input=root.querySelector('#footBody .ft-cam input[type="datetime-local"]');
    input.value='2026-12-13T00:02';
    input.dispatchEvent(new Event('change'));
    [...root.querySelectorAll('#footBody .ft-cam button')].find(b=>b.textContent==='Pull this clip').click();
  });
  await expect.poll(() => asked.find(a => a.action === 'clip')).toMatchObject({camera_id:501, begin:at, to:'phone'});
  // 3 days asks again
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-alarms .ft-quick')].find(b => b.textContent === 'Last 3 days').click());
  await expect.poll(() => asked.filter(a => a.action === 'alarms').map(a => a.hours)).toEqual([24, 72]);
});
