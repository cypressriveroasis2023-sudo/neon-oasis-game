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

const reportFor = u => ({...report, units: [u], counts: countUnits([u])});
async function open(page, {checks = portChecks, restart, status = report, label = 'HELIOS 015', title = 'Helios 015'} = {}) {
  await page.addInitScript(() => { try { localStorage.setItem('cos.fleetBoard.shown', '1'); } catch {} });
  const calls = [];
  // Register the camera routes before navigation opens the unit card. Installing
  // them after mountFleet races the initial Avigilon list against its catch-all
  // network block, producing a false connection-error result.
  const installRoutes = async () => {
    await page.route(/\/functions\/v1\/cos-camera-recheck(\?|$)/, route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
      return checks ? route.fulfill({headers, json: checks}) : route.fulfill({status: 403, headers, json: {error: 'Camera checks are for COS Owner and IT accounts.'}});
    });
    await page.route(/\/functions\/v1\/cos-camera-restart(\?|$)/, async route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
      calls.push({body: route.request().postDataJSON(), auth: route.request().headers().authorization, url: route.request().url()});
      return restart(route);
    });
  };
  const {app, state} = await mountFleet(page, false, {hash: '#fleet-dashboard?unitLabel=' + encodeURIComponent(label), cameraStatus: status, advancingClock: true, installRoutes});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.getElementById('pname')?.textContent || '')).toBe(title);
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

/* James, 17 Dec 2026, 7:49 AM: "bring the reset for all units". A recorder's row gets Reset recorder, with its own
   warning (every camera on it drops), and a Ranger's camera row gets Reset like any other camera. */
test('a recorder row has Reset recorder, and its question says every camera drops', async ({page}) => {
  const spotter = {...unit, unit: 'SPOTTER 180', state: 'GREEN', cameras: 1, online: 1, offline: 0, down: [],
    cameraList: [{name: 'SPOTTER 180 / NVR', status: 'online', atSite: true, port: 1900}]};
  const {host, state, calls} = await open(page, {status: reportFor(spotter), label: 'SPOTTER 180', title: 'Spotter 180',
    checks: {cameras: [{id: 386, unit: 'SPOTTER 180', name: 'SPOTTER 180 / NVR', port: 1900, ip: '38.246.195.72', star: 'online', starAt: fresh, starOnlineAt: fresh, open: null, at: null, ms: null}]},
    restart: route => route.fulfill({headers, json: {ok: true, state: 'sent', kind: 'recorder', unit: 'SPOTTER 180', camera: 'SPOTTER 180 / NVR', at: readAt,
      message: 'Restart sent. The recorder and every camera on it are off for about 5 minutes, and nothing is recorded until it is back. Then check it again.'}})});
  await expect.poll(() => resets(host)).toEqual([{name: 'SPOTTER 180 / NVR', buttons: ['Reset recorder'], note: ''}]);
  await tap(host, 'SPOTTER 180 / NVR', 'Reset recorder');
  await expect.poll(() => resets(host)).toEqual([{name: 'SPOTTER 180 / NVR', buttons: ['Reset now', 'Cancel'],
    note: 'Restart this recorder now? Every camera on it drops and nothing is recorded for about 5 minutes. No setting is changed.'}]);
  expect(calls).toEqual([]);
  await tap(host, 'SPOTTER 180 / NVR', 'Reset now');
  await expect.poll(async () => (await resets(host))[0].note).toContain('The recorder and every camera on it are off for about 5 minutes');
  expect(calls.map(c => c.body)).toEqual([{action: 'restart', camera_id: 386, unit: 'SPOTTER 180'}]);
  // Ten minutes is a camera's wait; the recorder's Reset stays away for thirty.
  await page.clock.fastForward(15 * 60000 + 10);
  expect((await resets(host))[0].buttons).toEqual([]);
  await page.clock.fastForward(16 * 60000);
  await expect.poll(async () => (await resets(host))[0].buttons).toEqual(['Reset recorder']);
  expect(state.errors).toEqual([]);
});

test('a Ranger camera row has Reset', async ({page}) => {
  const ranger = {...unit, unit: 'RANGER 008', state: 'GREEN', cameras: 1, online: 1, offline: 0, down: [],
    cameraList: [{name: 'RANGER 008 / Cam 001', status: 'online', atSite: true, port: 1400}]};
  const {host, state, calls} = await open(page, {status: reportFor(ranger), label: 'RANGER 008', title: 'Ranger 008',
    checks: {cameras: [{id: 234, unit: 'RANGER 008', name: 'RANGER 008 / Cam 001', port: 1400, ip: '38.246.195.72', star: 'online', starAt: fresh, starOnlineAt: fresh, open: null, at: null, ms: null}]},
    restart: route => route.fulfill({headers, json: {ok: true, state: 'sent', kind: 'camera', message: 'Restart sent. The camera is off for about 2 minutes. Then check it again.', at: readAt}})});
  await expect.poll(() => resets(host)).toEqual([{name: 'RANGER 008 / Cam 001', buttons: ['Reset'], note: ''}]);
  await tap(host, 'RANGER 008 / Cam 001', 'Reset');
  await tap(host, 'RANGER 008 / Cam 001', 'Reset now');
  await expect.poll(async () => (await resets(host))[0].note).toBe('Restart sent. The camera is off for about 2 minutes. Then check it again.');
  expect(calls.map(c => c.body)).toEqual([{action: 'restart', camera_id: 234, unit: 'RANGER 008'}]);
  expect(state.errors).toEqual([]);
});

/* James, 17 Dec 2026, 12:37 PM: "A then b". A Sniper or CAM V is one COS record; opening its card asks the unit which
   ports have an Avigilon camera, and each one gets its own Reset (by port). */
test('a Sniper card lists its Avigilon cameras, each with its own Reset', async ({page}) => {
  const sniper = {...unit, unit: 'SNIPER 331', state: 'GREEN', cameras: 1, online: 1, offline: 0, down: [], source: 'ip_check', publicIp: '166.203.204.81',
    cameraList: [{name: 'SNIPER 331', status: 'online'}]};
  const {host, state, calls} = await open(page, {status: reportFor(sniper), label: 'SNIPER 331', title: 'Sniper 331', checks: {cameras: []},
    restart: route => {
      const b = route.request().postDataJSON();
      if (b.action === 'avigilon_list') return route.fulfill({headers, json: {ok: true, unit: 'SNIPER 331', at: readAt, cameras: [
        {port: 1600, model: '6.0C-H5A-BO1-IR', serial: 'S1', firmware: '4.12.0.56', login: true, restarted: null},
        {port: 1700, model: '6.0C-H5A-BO1-IR', serial: 'S2', firmware: '4.12.0.56', login: false, restarted: null}]}});
      return route.fulfill({headers, json: {ok: true, state: 'sent', kind: 'avigilon', port: b.port, at: readAt, message: 'Restart sent. The camera is off for about 3 minutes. Then check it again.'}});
    }});
  await inBoard(host, root => { if (!root.getElementById('cameraRows').getClientRects().length) root.querySelector('[aria-controls="cameraRows"]')?.click(); });
  await expect.poll(() => resets(host).then(r => r.filter(x => /^Camera on/.test(x.name || '')))).toEqual([
    {name: 'Camera on 1600', buttons: ['Reset'], note: ''},
    {name: 'Camera on 1700', buttons: [], note: ''},
  ]);
  await tap(host, 'Camera on 1600', 'Reset');
  await expect.poll(async () => (await resets(host)).find(x => x.name === 'Camera on 1600')).toEqual(
    {name: 'Camera on 1600', buttons: ['Reset now', 'Cancel'], note: 'Restart the camera on port 1600 now? It is off for about 3 minutes. No setting is changed.'});
  const fit = await inBoard(host, root => {
    const box = root.getElementById('cameraRows'), bs = [...box.querySelectorAll('.camreset button')].map(b => b.getBoundingClientRect());
    const r = box.getBoundingClientRect();
    return {tall: bs.every(b => b.height >= 44), inside: bs.every(b => b.left >= r.left - 1 && b.right <= r.right + 1)};
  });
  expect(fit).toEqual({tall: true, inside: true});
  await tap(host, 'Camera on 1600', 'Reset now');
  await expect.poll(async () => (await resets(host)).find(x => x.name === 'Camera on 1600').note).toBe('Restart sent. The camera is off for about 3 minutes. Then check it again.');
  // The list is asked on opening and again on the board's 15-minute refresh; only one restart is sent, for that port.
  expect(calls.map(c => c.body).filter(b => b.action !== 'avigilon_list')).toEqual([{action: 'avigilon_restart', unit: 'SNIPER 331', port: 1600}]);
  expect(calls.every(c => c.body.action !== 'avigilon_list' || (c.body.unit === 'SNIPER 331' && Object.keys(c.body).length === 2))).toBe(true);
  expect(calls.every(c => /forceFunctionRegion=us-east-1/.test(c.url) && c.auth === 'Bearer synthetic-fleet-dashboard-only')).toBe(true);
  expect(state.errors).toEqual([]);
});

test('when the Sniper does not answer, the card says so and can ask again', async ({page}) => {
  const sniper = {...unit, unit: 'SNIPER 331', state: 'GREEN', cameras: 1, online: 1, offline: 0, down: [], source: 'ip_check', publicIp: '166.203.204.81',
    cameraList: [{name: 'SNIPER 331', status: 'online'}]};
  let answers = false;
  const {host, calls} = await open(page, {status: reportFor(sniper), label: 'SNIPER 331', title: 'Sniper 331', checks: {cameras: []},
    restart: route => route.fulfill({headers, json: {ok: true, unit: 'SNIPER 331', at: readAt, cameras: answers ? [{port: 1600, model: 'H5A', serial: 'S1', firmware: 'F', login: true, restarted: null}] : []}})});
  const text = () => inBoard(host, root => root.querySelector('#cameraRows .avcams')?.textContent || '');
  await expect.poll(text).toContain('No Avigilon camera answered on ports 1400 to 1900 just now');
  const asked = calls.length;
  answers = true;
  await inBoard(host, root => [...root.querySelectorAll('#cameraRows .avcams button')].find(b => b.textContent === 'Ask again').click());
  await expect.poll(text).toContain('Camera on 1600');
  expect(calls.length).toBe(asked + 1);
});
