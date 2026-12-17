import {test, expect} from '@playwright/test';
import {mountFleet, fresh, now} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

/* James (16 Dec 2026): "Why am I still seeing things offline when I can get to it from the web link on COS? There has to be
   a way to make this to where I can press a button and fix it." A camera Star4Live calls offline, but whose own port
   answered COS's check, reads Reachable; Recheck cameras checks the unit now. Phone and desktop (the config's projects). */
/* Read at the fixture's own now, so the camera list is still fresh (20 minutes) after the board's 15-minute tick below. */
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
const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) => (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);

test('a camera Star4Live calls offline but whose port answers reads Reachable, and Recheck cameras checks it now', async ({page}) => {
  await page.addInitScript(() => { try { localStorage.setItem('cos.fleetBoard.shown', '1'); } catch {} });
  const {app, state} = await mountFleet(page, false, {hash: '#fleet-dashboard?unitLabel=HELIOS%20015', cameraStatus: report, advancingClock: true});
  const calls = [];
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  await page.route(/\/functions\/v1\/cos-camera-recheck(\?|$)/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const body = route.request().postDataJSON();
    calls.push({body, auth: route.request().headers().authorization});
    if (body.action === 'read') return route.fulfill({headers, json: portChecks});
    await held;
    return route.fulfill({headers, json: {ok: true, unit: 'HELIOS 015', checkedAt: new Date(now + 16 * 60000).toISOString(), starRead: true, cameras: [
      {id: 3322, name: 'HELIOS 015 / Cam 001', port: 1400, open: true, ms: 80, error: null, web: 200, star: 'offline', starLive: true, starOnlineAt: '2026-10-04T20:48:00Z', verdict: 'reachable'},
      {id: 3323, name: 'HELIOS 015 / Cam 002', port: 1500, open: true, ms: 70, error: null, web: 200, star: 'online', starLive: true, starOnlineAt: fresh, verdict: 'online'},
    ]}});
  });
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.getElementById('pname')?.textContent || '')).toBe('Helios 015');
  // The board reads the port checks again on its 15-minute tick.
  await page.clock.fastForward(15 * 60000 + 10);
  const rows = () => inBoard(host, root => root.getElementById('cameraRows')?.innerText || '');
  await expect.poll(rows).toContain('Reachable');
  expect(await rows()).toContain('Camera answered on port 1400');
  expect(calls[0]).toEqual({body: {action: 'read'}, auth: 'Bearer synthetic-fleet-dashboard-only'});
  // Cam 002 stays Online: a Star4Live Online is never overruled.
  expect(await inBoard(host, root => [...root.querySelectorAll('#cameraRows .cst')].map(e => e.textContent.trim()))).toEqual(expect.arrayContaining(['Reachable', 'Online']));

  const button = () => inBoard(host, root => { const b = [...root.querySelectorAll('#cameraRows .recheck button')][0]; return b ? {text: b.textContent, disabled: b.disabled} : null; });
  expect(await button()).toEqual({text: 'Recheck cameras', disabled: false});
  await inBoard(host, root => root.querySelector('#cameraRows .recheck button').click());
  await expect.poll(button).toEqual({text: 'Checking…', disabled: true});
  release();
  await expect.poll(() => inBoard(host, root => root.querySelector('#cameraRows .recheck .note')?.textContent || '')).toContain('1 online, 1 reachable with Star4Live down');
  expect(await button()).toEqual({text: 'Recheck cameras', disabled: false});
  expect(calls.at(-1).body).toEqual({action: 'check', unit: 'HELIOS 015'});

  // Fits the screen: the button is a full touch target and nothing runs off the side.
  // Open the card's Cameras section, as James does, so it is laid out on screen.
  await inBoard(host, root => { if (!root.getElementById('cameraRows').getClientRects().length) root.querySelector('[aria-controls="cameraRows"]').click(); });
  await expect.poll(() => inBoard(host, root => root.getElementById('cameraRows').getClientRects().length > 0)).toBe(true);
  const fit = await inBoard(host, root => {
    const box = root.getElementById('cameraRows'), b = root.querySelector('#cameraRows .recheck button').getBoundingClientRect();
    return {overflow: box.scrollWidth > box.clientWidth + 1, right: b.right <= innerWidth + 1, tall: b.height >= 43 || 'button is ' + Math.round(b.height) + 'px tall'};
  });
  expect(fit).toEqual({overflow: false, right: true, tall: true});
  expect(state.errors).toEqual([]);
});

test('when the recheck fails, the card says so and keeps the Star4Live reading', async ({page}) => {
  await page.addInitScript(() => { try { localStorage.setItem('cos.fleetBoard.shown', '1'); } catch {} });
  const {app, state} = await mountFleet(page, false, {hash: '#fleet-dashboard?unitLabel=HELIOS%20015', cameraStatus: report, advancingClock: true});
  const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  await page.route(/\/functions\/v1\/cos-camera-recheck(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    return route.fulfill({status: 503, headers, json: {error: 'Star4Live did not answer. Try again.'}});
  });
  const host = app.locator('.cos-board-host');
  await expect.poll(() => inBoard(host, root => root.getElementById('pname')?.textContent || '')).toBe('Helios 015');
  await page.clock.fastForward(15 * 60000 + 10);
  const rows = () => inBoard(host, root => root.getElementById('cameraRows')?.innerText || '');
  await expect.poll(rows).toContain('Offline');
  expect(await rows()).not.toContain('Reachable');
  await inBoard(host, root => root.querySelector('#cameraRows .recheck button').click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#cameraRows .recheck .note')?.textContent || '')).toContain('Star4Live did not answer. Try again.');
  expect(state.errors).toEqual([]);
});
