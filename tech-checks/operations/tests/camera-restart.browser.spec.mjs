import {test, expect} from '@playwright/test';
import {mountFleet, fresh, now} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

/* James (17 Dec 2026): "I want there to be a reset button on the camera card somewhere in COS." Each camera row on the
   unit card has Reset: two taps restart that one camera (no setting changes), and the row says what happened. Phone and
   desktop (the config's projects). */
const readAt = new Date(now).toISOString();
const unit = {unit: 'HELIOS 015', placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'RED',
  cameras: 2, online: 1, offline: 1, unknown: 0, down: ['HELIOS 015 / Cam 001'], onlineInShop: false, publicIp: '38.246.195.72', observedAt: readAt,
  cameraList: [
    {name: 'HELIOS 015 / Cam 001', status: 'offline', atSite: true, port: 1400},
    {name: 'HELIOS 015 / Cam 002', status: 'online', atSite: true, port: 1500},
  ], source: 'star4live'};
const report = {contract: 'COS_STAR_UNIT_STATUS_V1', units: [unit], counts: countUnits([unit]),
  feed: {provider: 'star4live', syncedAt: readAt, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: readAt, source: 'Star4Live'};
const portChecks = {cameras: [
  {id: 3322, unit: 'HELIOS 015', name: 'HELIOS 015 / Cam 001', port: 1400, ip: '38.246.195.72', star: 'offline', starAt: fresh, starOnlineAt: '2026-10-04T20:48:00Z', open: true, at: fresh, ms: 82},
  {id: 3323, unit: 'HELIOS 015', name: 'HELIOS 015 / Cam 002', port: 1500, ip: '38.246.195.72', star: 'online', starAt: fresh, starOnlineAt: fresh, open: true, at: fresh, ms: 75},
]};
const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) => (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);

async function open(page, {checks = portChecks, restart} = {}) {
  await page.addInitScript(() => { try { localStorage.setItem('cos.fleetBoard.shown', '1'); } catch {} });
  const {app, state} = await mountFleet(page, false, {hash: '#fleet-dashboard?unitLabel=HELIOS%20015', cameraStatus: report, advancingClock: true});
  await page.route(/\/functions\/v1\/cos-camera-recheck(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    return checks ? route.fulfill({headers, json: checks}) : route.fulfill({status: 403, headers, json: {error: 'Camera checks are for COS Owner and IT accounts.'}});
  });
  const calls = [];
  await page.route(/\/functions\/v1\/cos-camera-restart(\?|$)/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    calls.push({body: route.request().postDataJSON(), auth: route.request().headers().authorization, url: route.request().url()});
    return restart(route);
  });
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.getElementById('pname')?.textContent || '')).toBe('Helios 015');
  // The board reads the port checks (which carry each camera's COS id) on its 15-minute tick.
  await page.clock.fastForward(15 * 60000 + 10);
  return {host, state, calls};
}
const resets = host => inBoard(host, root => [...root.querySelectorAll('#cameraRows .cam')].map(row => ({
  name: row.getAttribute('aria-label'), buttons: [...row.querySelectorAll('.camreset button')].map(b => b.textContent + (b.disabled ? ' (off)' : '')),
  note: row.querySelector('.camreset .note')?.textContent || ''})));
const tap = (host, name, label) => inBoard(host, (root, [n, l]) => {
  const row = [...root.querySelectorAll('#cameraRows .cam')].find(r => r.getAttribute('aria-label') === n);
  [...row.querySelectorAll('.camreset button')].find(b => b.textContent === l).click();
}, [name, label]);

test('each camera row has Reset: two taps restart that one camera and the row says so', async ({page}) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const {host, state, calls} = await open(page, {restart: async route => { await held;
    return route.fulfill({headers, json: {ok: true, state: 'sent', unit: 'HELIOS 015', camera: 'HELIOS 015 / Cam 001', at: new Date(now + 16 * 60000).toISOString(),
      message: 'Restart sent. The camera is off for about 2 minutes. Then tap Recheck cameras.'}}); }});
  await expect.poll(() => resets(host)).toEqual([
    {name: 'HELIOS 015 / Cam 001', buttons: ['Reset'], note: ''},
    {name: 'HELIOS 015 / Cam 002', buttons: ['Reset'], note: ''},
  ]);

  // First tap only asks. Nothing is sent, and Cancel puts the row back.
  await tap(host, 'HELIOS 015 / Cam 001', 'Reset');
  await expect.poll(() => resets(host)).toEqual([
    {name: 'HELIOS 015 / Cam 001', buttons: ['Reset now', 'Cancel'], note: 'Restart Cam 001 now? It is off for about 2 minutes. No setting is changed.'},
    {name: 'HELIOS 015 / Cam 002', buttons: ['Reset'], note: ''},
  ]);
  await tap(host, 'HELIOS 015 / Cam 001', 'Cancel');
  await expect.poll(async () => (await resets(host))[0].buttons).toEqual(['Reset']);
  expect(calls).toEqual([]);

  // Fits the screen while the question is open: full touch targets, nothing off the side.
  await tap(host, 'HELIOS 015 / Cam 001', 'Reset');
  await inBoard(host, root => { if (!root.getElementById('cameraRows').getClientRects().length) root.querySelector('[aria-controls="cameraRows"]').click(); });
  await expect.poll(() => inBoard(host, root => root.getElementById('cameraRows').getClientRects().length > 0)).toBe(true);
  const fit = await inBoard(host, root => {
    const box = root.getElementById('cameraRows'), buttons = [...root.querySelectorAll('#cameraRows .camreset button')].map(b => b.getBoundingClientRect());
    return {count: buttons.length, overflow: box.scrollWidth > box.clientWidth + 1, right: buttons.every(b => b.right <= innerWidth + 1),
      tall: buttons.every(b => b.height >= 43) || buttons.map(b => Math.round(b.height)).join(',')};
  });
  expect(fit).toEqual({count: 3, overflow: false, right: true, tall: true});

  // Second tap sends it, for this camera of this unit, with the person's own sign-in.
  await tap(host, 'HELIOS 015 / Cam 001', 'Reset now');
  await expect.poll(async () => (await resets(host))[0]).toEqual({name: 'HELIOS 015 / Cam 001', buttons: ['Sending… (off)'], note: 'Sending the restart to the camera…'});
  release();
  await expect.poll(async () => (await resets(host))[0]).toEqual({name: 'HELIOS 015 / Cam 001', buttons: [], note: 'Restart sent. The camera is off for about 2 minutes. Then tap Recheck cameras.'});
  expect(calls).toHaveLength(1);
  expect(calls[0].body).toEqual({action: 'restart', camera_id: 3322, unit: 'HELIOS 015'});
  expect(calls[0].auth).toBe('Bearer synthetic-fleet-dashboard-only');
  expect(calls[0].url).toContain('forceFunctionRegion=us-east-1');
  // The other camera was not touched and still offers its own Reset.
  expect((await resets(host))[1]).toEqual({name: 'HELIOS 015 / Cam 002', buttons: ['Reset'], note: ''});
  // Reset comes back when the server's ten minutes between restarts have passed.
  await page.clock.fastForward(15 * 60000 + 10);
  await expect.poll(async () => (await resets(host))[0].buttons).toEqual(['Reset']);
  expect(state.errors).toEqual([]);
});

test('when the server refuses, the row says why and Reset stays', async ({page}) => {
  const {host, state, calls} = await open(page, {restart: route => route.fulfill({status: 409, headers,
    json: {ok: false, code: 'firmware', message: 'This camera has a firmware update in progress. A restart now could ruin it. Wait until the update is done.'}})});
  await expect.poll(async () => (await resets(host))[1]?.buttons).toEqual(['Reset']);
  await tap(host, 'HELIOS 015 / Cam 002', 'Reset');
  await tap(host, 'HELIOS 015 / Cam 002', 'Reset now');
  await expect.poll(async () => (await resets(host))[1]).toEqual({name: 'HELIOS 015 / Cam 002', buttons: ['Reset'],
    note: 'This camera has a firmware update in progress. A restart now could ruin it. Wait until the update is done.'});
  expect(calls[0].body).toEqual({action: 'restart', camera_id: 3323, unit: 'HELIOS 015'});
  expect(state.errors).toEqual([]);
});

test('without the Owner and IT camera list there is no Reset', async ({page}) => {
  const {host, calls} = await open(page, {checks: null, restart: route => route.fulfill({status: 403, headers, json: {ok: false, message: 'no'}})});
  await expect.poll(async () => (await resets(host)).map(r => r.name)).toEqual(['HELIOS 015 / Cam 001', 'HELIOS 015 / Cam 002']);
  expect((await resets(host)).flatMap(r => r.buttons)).toEqual([]);
  expect(calls).toEqual([]);
});
