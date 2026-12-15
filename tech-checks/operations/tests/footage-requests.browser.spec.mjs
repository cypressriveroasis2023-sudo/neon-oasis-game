import {test, expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
import {readFileSync} from 'node:fs';
import {syntheticFootageDecoder} from './helpers/footage-decoder-fixture.mjs';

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
    if (body.action === 'clip' && body.to === 'phone') return route.fulfill(phoneClip(cors, {camera: cam, begin: body.begin, seconds: body.seconds === 30 ? 14 : body.seconds, bytes: CLIP.length, case: body.case}));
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
  // a 10-minute window: the length list offers the whole window (pulled as 55-second parts); pull Cam 1's motion clip instead
  expect(await inBoard(host, root => [...root.querySelector('#footBody .ft-cam select').options].map(o => o.textContent))).toEqual(['15 s', '30 s', '1 min (2 parts)', '2 min (3 parts)', '5 min (6 parts)', 'Whole window · 9 min 59 s (11 parts)']);
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-cam')][0].querySelector('.dk-go.alt').click());
  // the clip lands on this phone: it plays from the phone, Save / Send is ready at once, nothing kept in COS
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-mine .ft-clip').length)).toBe(1);
  expect(asked.find(a => a.action === 'clip')).toMatchObject({camera_id: 415, seconds: 30, case: 'Fixture request 88', to: 'phone'});
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-mine video').getAttribute('src'))).toMatch(/^blob:/);
  expect(await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-mine button')].map(b => b.textContent))).toEqual(['Save / Send', 'Keep in Drive', 'Pull the missing 16 s']);
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-mine .ft-clip').textContent)).toContain('14 s video · 30 s requested');
  // Keep in Drive re-pulls the original 30-second request even when the first MP4 is only 14 seconds.
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-mine button')].find(b => b.textContent === 'Keep in Drive').click());
  await expect.poll(() => asked.find(a => a.action === 'clip' && a.to === 'drive')).toMatchObject({camera_id: 415, begin: asked.find(a => a.action === 'clip').begin, seconds: 30, case: 'Fixture request 88'});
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

// 15 Dec 2026 (James: "Need better controls for it ... make it easier for my team and myself"). On 14 Dec a police review
// was pulled by hand 55 seconds at a time and some parts came back short. One Pull now takes up to 30 minutes as parts
// back to back: a short part is picked up where its video stopped, time the camera did not record is skipped, one
// press keeps every clip in Drive, and Straight to Drive saves evidence without a second pull.
test('a long stretch comes back to back, picks up after a short part, skips unrecorded time and can go straight to Drive', async ({page}) => {
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(units)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const b = Date.UTC(2026, 9, 5, 10, 0, 0) / 1000, asked = [], kept = [];
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    if (body.action === 'clip' && body.to === 'phone') return route.fulfill(phoneClip(cors, {camera: 'SPOTTER 002 / Cam 1', begin: body.begin, seconds: body.begin === b ? 20 : body.seconds, bytes: CLIP.length, case: body.case}));
    if (body.action === 'clip' && body.to === 'drive') { const c = {camera: 'SPOTTER 002 / Cam 1', begin: body.begin, seconds: body.seconds, bytes: CLIP.length, case: body.case, url: 'https://drive.google.com/file/d/s' + kept.length + '/view', drive: true}; kept.push(c); return route.fulfill({status: 200, headers: cors, json: c}); }
    const json = body.action === 'requests' ? {clips: kept.map((c, i) => ({...c, id: i + 1, at: '2026-10-06T08:00:00Z', unit: 'SPOTTER 002'}))}
      : body.action === 'cameras' ? {cameras: [{id: 415, name: 'SPOTTER 002 / Cam 1', model: 'ALI-PB81-AI-D', port: 1400}]}
      : body.action === 'search' ? {segments: [{begin: b, end: b + 100, motion: false}, {begin: b + 160, end: body.end, motion: false}]}
      : {};
    return route.fulfill({status: 200, headers: cors, json});
  });
  await inBoard(host, root => { root.getElementById('tabFoot').hidden = false; root.getElementById('tabFoot').click(); });
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody input[aria-label="Unit"]') !== null)).toBe(true);
  await inBoard(host, root => {
    const set = (l, v) => { const i = root.querySelector('#footBody input[aria-label="' + l + '"]'); i.value = v; i.dispatchEvent(new Event('change')); };
    set('Unit', 'SPOTTER 002'); set('Day', '2026-10-05'); set('From', '05:00'); set('To', '05:09'); set('Request name', 'Police review');
    [...root.querySelectorAll('#footBody .dk-go')].find(b => b.textContent === 'Find footage on every camera').click();
  });
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-cam .dk-bar').length)).toBe(1);
  // the start moves with the nudge buttons and shows on the bar
  await inBoard(host, root => { const t = root.querySelector('#footBody .ft-cam input[type="time"]'); t.value = '05:00:20'; t.dispatchEvent(new Event('change')); });
  await inBoard(host, root => root.querySelector('#footBody .ft-cam button[aria-label="Back 10 s SPOTTER 002 / Cam 1"]').click());
  await inBoard(host, root => root.querySelector('#footBody .ft-cam button[aria-label="Back 10 s SPOTTER 002 / Cam 1"]').click());
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-cam input[type="time"]').value)).toBe('05:00:00');
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-cam .dk-bar .ft-at') !== null)).toBe(true);
  await inBoard(host, root => { const l = root.querySelector('#footBody .ft-cam select'); l.value = '300'; l.dispatchEvent(new Event('change')); });
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-cam button')].find(x => x.textContent === 'Pull 5 min of video').click());
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-mine .ft-clip').length), {timeout: 20000}).toBe(6);
  const parts = asked.filter(a => a.action === 'clip' && a.to === 'phone').map(a => [a.begin - b, a.seconds]);
  expect(parts).toEqual([[0, 55], [20, 55], [75, 55], [160, 55], [215, 55], [270, 30]]);
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-search-msg').textContent)).toBe('6 clips are on this phone below. Save / Send, or Keep in Drive. 30 s had no recording on the camera and was skipped.');
  // one press keeps them all in Drive, each with the length that was asked
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-mine button')].find(x => x.textContent === 'Keep all 6 in Drive').click());
  await expect.poll(() => kept.length, {timeout: 20000}).toBe(6);
  expect(asked.filter(a => a.action === 'clip' && a.to === 'drive').map(a => [a.begin - b, a.seconds])).toEqual([[0, 55], [20, 55], [75, 55], [160, 55], [215, 55], [270, 30]]);
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody .ft-search-msg')?.textContent || '')).toBe('6 clips are in Drive.');
  // straight to Drive: one pull, no copy on the phone first
  // the choice shows which one is on, and it is not the To time (15 Dec: both were FT.to, so neither lit and Drive broke To)
  const pressed = () => inBoard(host, root => [...root.querySelectorAll('#footBody .ft-dest button')].map(x => x.textContent + '=' + x.getAttribute('aria-pressed')));
  expect(await pressed()).toEqual(['To this phone=true', 'Straight to Drive=false']);
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-dest button')].find(x => x.textContent === 'Straight to Drive').click());
  expect(await pressed()).toEqual(['To this phone=false', 'Straight to Drive=true']);
  expect(await inBoard(host, root => root.querySelector('#footBody input[aria-label="To"]').value)).toBe('05:09');
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-dest small').textContent)).toContain('“Police review”');
  await inBoard(host, root => { const t = root.querySelector('#footBody .ft-cam input[type="time"]'); t.value = '05:03:00'; t.dispatchEvent(new Event('change')); });
  await inBoard(host, root => { const l = root.querySelector('#footBody .ft-cam select'); l.value = '60'; l.dispatchEvent(new Event('change')); });
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-cam button')].find(x => x.textContent === 'Pull 1 min of video').click());
  await expect.poll(() => kept.length, {timeout: 20000}).toBe(8);
  expect(asked.filter(a => a.action === 'clip' && a.to === 'drive').slice(6).map(a => [a.begin - b, a.seconds])).toEqual([[180, 55], [235, 5]]);
  expect(asked.filter(a => a.action === 'clip' && a.to === 'phone')).toHaveLength(6);
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody .ft-search-msg')?.textContent || '')).toBe('2 clips are in Drive under “Police review”.');
  expect(await inBoard(host, root => root.querySelectorAll('#footBody .ft-mine .ft-clip.drive').length)).toBe(2);
  expect(await inBoard(host, root => root.querySelectorAll('#footBody .ft-mine .ft-clip.drive video').length)).toBe(0);
  if (process.env.SHOT_DIR) {
    await inBoard(host, root => root.querySelector('#footBody .ft-result').scrollIntoView({block: 'start'})); await page.waitForTimeout(300);
    await page.screenshot({path: process.env.SHOT_DIR + '/' + test.info().project.name + '-foot-controls.png'});
  }
  expect(state.errors).toEqual([]);
});

// 15 Dec 2026 (James: "make it easier for my team and myself"). Every change drew the panel again and dropped the cursor
// to the top or back to the search box; it took 21 Tab presses from the search box to Find. Now the cursor stays on the
// control that was pressed, a picked unit moves it to the time picks, a time pick moves it to Find, Enter in a text box
// runs Find, and the cursor lands on the clips that came back.
test('the Footage tab keeps the cursor in place and moves it to the next step', async ({page}) => {
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(units)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const asked = [];
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    const json = body.action === 'requests' ? {clips: []}
      : body.action === 'cameras' ? {cameras: [{id: 415, name: 'SPOTTER 002 / Cam 1', model: 'ALI-PB81-AI-D', port: 1400}]}
      : body.action === 'search' ? {segments: [{begin: body.begin, end: body.end, motion: false}]}
      : {};
    return route.fulfill({status: 200, headers: cors, json});
  });
  await inBoard(host, root => { root.getElementById('tabFoot').hidden = false; root.getElementById('tabFoot').click(); });
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody input[aria-label="Unit"]') !== null)).toBe(true);
  const focused = () => inBoard(host, root => { const a = root.activeElement; return a ? (a.getAttribute('data-fk') || a.getAttribute('aria-label') || a.textContent.trim()) : ''; });
  const focusOn = (sel, text) => inBoard(host, (root, [q, t]) => { const el = [...root.querySelectorAll(q)].find(x => !t || x.textContent.trim() === t); el.focus(); }, [sel, text]);
  await focusOn('#footBody input[aria-label="Unit"]');
  await page.keyboard.type('SPOTTER 002');
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-sugi').length)).toBeGreaterThan(0);
  await focusOn('#footBody .ft-sugi');
  await page.keyboard.press('Enter');
  await expect.poll(focused).toBe('Last hour');
  // Tab to Yesterday and press it: the cursor goes to Find, not back to the top
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  await expect.poll(focused).toBe('Yesterday');
  await page.keyboard.press('Enter');
  await expect.poll(focused).toBe('find');
  // Enter in the request name runs Find, and the cursor lands on the clips to pull
  await focusOn('#footBody input[aria-label="Request name"]');
  await page.keyboard.press('End'); await page.keyboard.type(' ticket 5');
  await page.keyboard.press('Enter');
  await expect.poll(() => asked.filter(a => a.action === 'search').length).toBe(1);
  await expect.poll(focused).toBe('pull');
  // the phone / Drive choice keeps the cursor on the button that was pressed
  await focusOn('#footBody .ft-dest button', 'Straight to Drive');
  await page.keyboard.press('Enter');
  await expect.poll(focused).toBe('Straight to Drive');
  expect(await inBoard(host, root => root.activeElement.getAttribute('aria-pressed'))).toBe('true');
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Enter');
  await expect.poll(focused).toBe('To this phone');
  expect(state.errors).toEqual([]);
});

// Motion (James, 13 Dec 2026): motion read from every camera's card, busiest unit first, Flag and Pull clip.
// 13 Dec 2026 (James: "a way to pull up equipment by customer names also" and "guy stealing a box. Cos would look for that
// in the footage"): type part of a customer's name, pick its unit, say what to look for; COS turns each motion moment
// into a still on the phone, the server scores each, and the best match comes first with Pull 30 s here.
test('the Footage tab finds a unit by customer and lets COS look for what was asked', async ({page}) => {
  await syntheticFootageDecoder(page);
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
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-sel').textContent)).toBe('Spotter 003 · Kiewit Bridge · Camera recordings');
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
  expect(hit).toContain('Subject detected');
  expect(hit).toContain('Seen: Person 91%, Bag 55%');
  expect(hit).toContain('5:05:01 AM');
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-lookbox > p.note').textContent)).toContain('looks on this phone for people in sampled still pictures');
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-look.hit img').getAttribute('src'))).toMatch(/^blob:/);
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-lookbox details summary').textContent)).toBe('No subject detected in these samples (2)');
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

test('Watchful keeps incident observations separate from events and searches only the explicitly selected unit', async ({page}) => {
  // James, 13 Dec 2026: "Mario trying to figure out if we dispatched on them ... I need to be able to get it"
  const rows = [unit('SPOTTER 012', {site: 'Example Builder: Project Alpha'})];
  const {app} = await mountFleet(page, false, {cameraStatus: reportOf(rows)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const asked = [];
  const now = Math.floor(await page.evaluate(() => Date.now()) / 60000) * 60000;
  const ago = m => new Date(now - m * 60000).toISOString();
  const siteId = '11111111-1111-4111-8111-111111111111';
  const reviewUrl = 'https://v2.watchful.co.nz/customer/22222222-2222-4222-8222-222222222222/project/' + siteId + '?tab=alerts&alertId=A-2';
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    const json = body.action === 'requests' ? {clips: []}
      : body.action === 'alarms' ? {site: {id: siteId, name: 'Example Builder - Project Alpha'}, hours: body.hours, range: {begin: body.begin || Math.floor(now/1000-body.hours*3600),end:body.end || Math.floor(now/1000)}, complete:true, readAt: ago(0), alarms: [
          {ref: 'A-3', at: ago(10), status: 'other', title: 'Activity', seen: 'Two individuals are observed walking on site.', by: 'Monitoring Team Watchful', outcome: 'Recorded as other', done: [], doneAt: null, open: false, handled: 'Monitoring Team Watchful'},
          {ref: 'A-2', at: ago(40), status: 'intruder', title: 'Intruder', seen: 'A person is walking across the construction site.', by: 'AI', outcome: 'Recorded as trespass', done: ['keyholder', 'police'], doneAt: ago(18),
            actions: body.hours === 72 ? undefined : [{kind: 'keyholder', at: ago(18)}, {kind: 'police', at: ago(14)}], reviewUrl, open: false, handled: 'Monitoring Team Watchful'},
          {ref: 'A-1', at: ago(90), status: 'false alarm', title: 'False alarm', seen: 'A car on the road.', by: 'AI', outcome: 'Confirmed as a false alarm', done: [], doneAt: null, open: false, handled: 'Quill'}]}
      : body.action === 'cameras' ? {cameras: [{id: 501, name: 'SPOTTER 012 / Cam 1', model: 'ALI-PB81-AI-D', port: 1400}]}
      : body.action === 'search' ? {segments: []}
      : {};
    return route.fulfill({status: 200, headers: cors, json});
  });
  await inBoard(host, root => { root.getElementById('tabFoot').hidden = false; root.getElementById('tabFoot').click(); });
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody input[aria-label="Unit"]') !== null)).toBe(true);
  await inBoard(host, root => { const i = root.querySelector('#footBody input[aria-label="Unit"]'); i.value = 'alpha'; i.dispatchEvent(new Event('input')); });
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-sugi.cust').length)).toBe(1);
  await inBoard(host, root => root.querySelector('#footBody .ft-sugi.cust').click());
  // the site's alarms are read at once; the answer is on top
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody .ft-al-head b')?.textContent)).toBe('Police call recorded in 1 incident');
  const alarm = asked.find(a => a.action === 'alarms');
  expect(alarm.site).toBe('Example Builder: Project Alpha');
  expect(alarm.hours).toBe(24);
  // the police one and the open "other" one are listed; the false alarm is folded
  expect(await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-alarms > .ft-als .ft-al-b')].map(b => b.textContent))).toEqual(['No dispatch action recorded', 'Keyholder reached', 'Police called']);
  const callTime = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'}).format(new Date(ago(14))).replace(/\u202f/g, ' ');
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-al-head span').textContent)).toContain('Latest recorded call at ' + callTime);
  const row = await inBoard(host, root => { const r = root.querySelector('#footBody .ft-al.sent'); return {text: r.textContent, href: r.querySelector('a').href, target: r.querySelector('a').target, button: r.querySelector('button').textContent}; });
  expect(row.text).toContain('Incident occurrence'); expect(row.text).toContain('Latest incident observation');
  const context = await inBoard(host, root => root.querySelector('#footBody .ft-alarms').textContent);
  expect(context).toContain('Individual event times and cameras are not included here');
  expect(context).toContain('Watchful time and the camera’s on-screen clock can differ');
  expect(context.split('Individual event times and cameras are not included here')).toHaveLength(2);
  expect(row.href).toBe(reviewUrl); expect(row.target).toBe('_blank'); expect(row.button).toMatch(/Search .*012 near incident time/);
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-alarms details summary').textContent)).toBe('False alarms and no threat (1)');
  if (process.env.SHOT_DIR) {
    await inBoard(host, root => root.querySelector('#footBody .ft-alarms').scrollIntoView({block: 'start'})); await page.waitForTimeout(300);
    await page.screenshot({path: process.env.SHOT_DIR + '/' + test.info().project.name + '-alarms.png'});
  }
  // This explicitly searches the selected unit around the incident occurrence; it does not pull a Watchful event.
  await inBoard(host, root => root.querySelector('#footBody .ft-al.sent button.dk-go').click());
  await expect.poll(() => asked.filter(a => a.action === 'search').length).toBe(1);
  const search = asked.find(a => a.action === 'search');
  expect(search.camera_id).toBe(501); expect(asked.some(a => a.action === 'clip')).toBe(false);
  const at = Math.floor((now - 40 * 60000) / 1000);
  expect(Math.abs(search.begin - (at - 300))).toBeLessThan(120);
  // 3 days asks again
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-alarms .ft-quick')].find(b => b.textContent === 'Last 3 days').click());
  await expect.poll(() => asked.filter(a => a.action === 'alarms').at(-1)?.hours).toBe(72);
  expect(asked.filter(a=>a.action==='alarms').at(-1)?.begin).toBeUndefined();
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody .ft-al-head span').textContent)).toContain('Police-call time not supplied');
});
