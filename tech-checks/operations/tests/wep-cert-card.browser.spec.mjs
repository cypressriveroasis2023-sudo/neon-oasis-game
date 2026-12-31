import {readFileSync} from 'node:fs';
// Recorder video on a Sniper's card. A recorder that is not on yet shows one Turn on button (James, 31 Dec 2026: COS
// trusts the recorder's own factory certificate; the five certificate steps are gone because a COS certificate on a
// recorder broke the customers' Avigilon app). Synthetic answers only: mountFleet blocks every other outside request.
import {test, expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS', 'access-control-expose-headers': 'x-wep'};
const unit = {unit: 'SNIPER 193', placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN',
  cameras: 1, online: 1, offline: 0, unknown: 0, down: [], onlineInShop: false, publicIp: '203.0.113.65', observedAt: fresh, source: 'ip_check'};
const report = {contract: 'COS_STAR_UNIT_STATUS_V1', units: [unit], counts: countUnits([unit]),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live'};
const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) => (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);

test('a Sniper that is not on yet shows one Turn on button, and it turns Recorder video on', async ({page}) => {
  const {app, state} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const calls = []; let on = false, refuse = true;
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const b = route.request().postDataJSON(); calls.push(b);
    if (b.action === 'wep' && b.op === 'cameras') return on
      ? route.fulfill({status: 200, headers: cors, json: {ok: true, at: fresh, recorder: 'GOOD', cameras: [{id: 'CamA', name: '193 - Camera 1', state: 'CONNECTED', active: true, model: 'M', recordedFrom: fresh, recordedTo: fresh, motion: []}]}})
      : route.fulfill({status: 404, headers: cors, json: {ok: false, error: 'This unit is not set up for the Avigilon Web Endpoint yet.'}});
    if (b.action === 'wep_pin') {
      if (refuse) { refuse = false; return route.fulfill({status: 409, headers: cors, json: {ok: false, unit: 'SNIPER 193', error: 'COS has no current, confirmed address for this recorder. It may be offline.'}}); }
      on = true; return route.fulfill({status: 200, headers: cors, json: {ok: true, unit: 'SNIPER 193', fingerprint: 'ab'.repeat(32), health: 'GOOD', replaced: false}});
    }
    return route.fulfill({status: 403, headers: cors, json: {error: 'fixture'}});
  });
  const opened = await inBoard(host, root => {
    for (const kind of ['up', 'issues', 'unknown', 'down']) {
      root.querySelector('#tiles .t-' + kind)?.click();
      const row = [...root.querySelectorAll('#list .row')].find(item => /Sniper 193/i.test(item.querySelector('.name')?.textContent || ''));
      if (row) { row.click(); return true; }
    }
    return false;
  });
  expect(opened).toBe(true);
  await expect.poll(() => inBoard(host, root => !!root.querySelector('[aria-controls="cardWep"]'))).toBe(true);
  await inBoard(host, root => root.querySelector('[aria-controls="cardWep"]').click());
  const text = () => inBoard(host, root => root.querySelector('#cardWep')?.textContent || '');
  await expect.poll(text).toContain('Not on yet');
  await expect.poll(text).toContain('Turn on Recorder video');
  const t = await text();
  for (const words of ['about 10 seconds', 'nothing on it changes', 'Avigilon app keeps working']) expect(t, words).toContain(words);
  for (const gone of ['Open admin page', 'Common name', 'request file', 'Save certificate', 'Check the recorder']) expect(t, gone).not.toContain(gone);
  expect(await inBoard(host, root => root.querySelectorAll('#cardWep input, #cardWep a').length)).toBe(0);
  const fits = await inBoard(host, root => { const box = root.querySelector('#cardWep').getBoundingClientRect(), b = root.querySelector('#cardWep .wep-go').getBoundingClientRect();
    return b.right <= innerWidth + 1 && b.height >= 44 && b.left >= box.left + 12 && b.right <= box.right - 12 && b.bottom <= box.bottom - 10; });
  expect(fits).toBe(true);
  if (process.env.SHOT_DIR) {
    const clip = await inBoard(host, root => { const el = root.querySelector('#cardWep'); el.scrollIntoView({block: 'start'});
      const r = el.getBoundingClientRect(), y = Math.max(0, r.y); return {x: Math.max(0, r.x), y, width: r.width, height: Math.min(r.height, innerHeight - y)}; });
    await page.screenshot({path: `${process.env.SHOT_DIR}/wep-turn-on-${page.viewportSize().width}.png`, clip});
  }
  const press = () => inBoard(host, root => root.querySelector('#cardWep .wep-go').click());
  await press();
  await expect.poll(text).toContain('It may be offline');
  expect(await text()).toContain('Turn on Recorder video');
  await press();
  await expect.poll(text).toContain('193 - Camera 1');
  expect(await text()).toContain('1 of 1 cameras connected');
  expect(calls.filter(c => c.action === 'wep_pin')).toEqual([{action: 'wep_pin', unit: 'SNIPER 193'}, {action: 'wep_pin', unit: 'SNIPER 193'}]);
  expect(calls.some(c => c.action === 'wep_cert')).toBe(false);
  expect(state.errors).toEqual([]);
});

test('a set-up Sniper shows the recorder picture and counts the recorder as proof', async ({page}) => {
  const {app, state} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const jpeg = readFileSync(new URL('./fixtures/site-pic.jpg', import.meta.url));
  const calls = [];
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const b = route.request().postDataJSON(); calls.push(b);
    if (b.action === 'wep' && b.op === 'cameras') return route.fulfill({status: 200, headers: cors, json: {ok: true, at: new Date().toISOString(), recorder: 'GOOD',
      cameras: ['1', '2'].map(n => ({id: 'Cam' + n, name: '193 - Camera ' + n, state: 'CONNECTED', active: true, model: 'M', recordedFrom: fresh, recordedTo: new Date().toISOString(), motion: []}))}});
    if (b.action === 'wep' && b.op === 'snapshot') return route.fulfill({status: 200, headers: {...cors, 'content-type': 'image/jpeg', 'x-wep': JSON.stringify({camera: b.camera, at: new Date().toISOString()}), 'access-control-expose-headers': 'x-wep'}, body: jpeg});
    return route.fulfill({status: 403, headers: cors, json: {error: 'fixture'}});
  });
  const opened = await inBoard(host, root => {
    for (const kind of ['up', 'issues', 'unknown', 'down']) {
      root.querySelector('#tiles .t-' + kind)?.click();
      const row = [...root.querySelectorAll('#list .row')].find(item => /Sniper 193/i.test(item.querySelector('.name')?.textContent || ''));
      if (row) { row.click(); return true; }
    }
    return false;
  });
  expect(opened).toBe(true);
  const pic = () => inBoard(host, root => { const s = root.querySelector('#unitPicture'); return s && !s.hidden ? s.textContent : ''; });
  await expect.poll(pic).toContain('Recorder');
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#unitPicture .pic-choice').length)).toBe(2);
  expect(await inBoard(host, root => root.querySelector('#unitPicture .pic-frame img')?.getAttribute('src') || '')).toMatch(/^blob:/);
  const card = () => inBoard(host, root => root.getElementById('sheet')?.textContent || '');
  await expect.poll(card).toContain('2 of 2 cameras connected, recording now');
  expect(await card()).toContain('all 2 cameras are connected and recording');
  expect(calls.filter(c => c.op === 'snapshot').map(c => c.camera)).toEqual(['Cam1', 'Cam2']);
  expect(state.errors).toEqual([]);
});

test('COS\'s scheduled recorder check marks the row verified without opening the card', async ({page}) => {
  const calls = [];
  const installRoutes = pg => pg.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const b = route.request().postDataJSON(); calls.push(b);
    if (b.action === 'wep_health') return route.fulfill({status: 200, headers: cors, json: {ok: true, units: [
      {unit: 'SNIPER 193', at: new Date().toISOString(), ok: true, total: 2, up: 2, recording: 2, recorder: 'GOOD', error: null}]}});
    return route.fulfill({status: 403, headers: cors, json: {error: 'fixture'}});
  });
  const {app, state} = await mountFleet(page, false, {cameraStatus: report, installRoutes});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const rowText = () => inBoard(host, root => {
    for (const kind of ['up', 'issues', 'unknown', 'down']) {
      root.querySelector('#tiles .t-' + kind)?.click();
      const row = [...root.querySelectorAll('#list .row')].find(item => /Sniper 193/i.test(item.querySelector('.name')?.textContent || ''));
      if (row) return row.textContent;
    }
    return '';
  });
  await expect.poll(rowText).toMatch(/recorder verified/i);
  expect(calls.some(c => c.action === 'wep' && c.op === 'cameras')).toBe(false);
  expect(state.errors).toEqual([]);
});
