import {test, expect} from '@playwright/test';
import {mountFleet, fresh, now} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

const unit = 'SPOTTER 002';
const version = 'GIPC-B6213.6.9.C00702.NB.260917', latest = 'GIPC-B6213.6.9.C00702.NB.261001';
const model = 'ALI-PB50-LUAIS-D';
const camera = (id, extra = {}) => ({
  id, camera: unit + ' / Cam ' + id, model, serial: 'TEST000000000000000' + id,
  version, latest, state: 'update', verified: true, ...extra,
});
const cameras = [
  camera(1), camera(2),
  camera(3, {state: 'blocked', verified: false, version: null, latest: null, actualModel: model, actualSerial: 'DIFFERENT', note: 'Serial number mismatch.'}),
  camera(4, {state: 'cloud_bad', latest: 'GIPC-B6213.6.9.C00702.NB.261012', note: 'Camera rejected this file.'}),
  camera(5, {model: null, serial: null, state: 'blocked', verified: false, version: null, latest: null}),
];
const units = [{
  unit, placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN',
  cameras: cameras.length, online: cameras.length, offline: 0, unknown: 0, down: [], onlineInShop: false, publicIp: null, observedAt: fresh,
  cameraList: cameras.map(c => ({name: c.camera, status: 'online', atSite: true})), source: 'star4live',
}];
const cameraStatus = {
  contract: 'COS_STAR_UNIT_STATUS_V1', units, counts: countUnits(units),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live',
};

// The jobs survive a reload in this fake service. No camera connections or live requests.
async function firmwareBoard(page, it = false, status = cameraStatus) {
  const {app, state} = await mountFleet(page, it, {cameraStatus: status});
  const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'POST,OPTIONS'};
  const calls = [], jobs = [], historyPages = [], live = structuredClone(cameras);
  await page.route(/\/functions\/v1\/cos-camera-firmware(\?|$)/, route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const body = req.postDataJSON();
    calls.push(body);
    if (body.action === 'history') {
      const records = historyPages.shift() ?? [];
      return route.fulfill({headers, json: {ok: true, records, more: historyPages.length > 0}});
    }
    if (body.action === 'check') return route.fulfill({headers, json: {ok: true, unit, live: true, cameras: live}});
    if (body.action === 'enqueue') {
      const at = new Date(now).toISOString();
      for (const c of body.cameras) jobs.push({
        ...c, id: 'job-' + c.id, batch: 'batch-1', unit, camera_id: c.id, camera: camera(c.id).camera,
        observed: null, state: 'queued', percent: null, note: null, created_at: at, updated_at: at,
        requested_by: it ? 'Fixture IT' : 'Fixture Owner', started_at: null, finished_at: null,
      });
    }
    return route.fulfill({headers, json: {ok: true, jobs}});
  });
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  // The board uses a closed shadow root. Reach controls through its host, then use browser clicks.
  const text = selector => host.evaluate((el, q) => el.cosBoardRoot.querySelector(q)?.textContent || '', selector);
  const press = async (selector, label) => {
    await expect.poll(() => host.evaluate((el, [q, word]) =>
      [...el.cosBoardRoot.querySelectorAll(q)].some(b => (!word || b.textContent === word) && !b.disabled && b.getClientRects().length > 0),
      [selector, label]), {message: 'Waiting for ' + (label || selector)}).toBe(true);
    const control = await host.evaluateHandle((el, [q, word]) =>
      [...el.cosBoardRoot.querySelectorAll(q)].find(b => !word || b.textContent === word), [selector, label]);
    await control.asElement().click();
  };
  const openCard = async () => {
    await press(status.units[0].offline ? '.tile.t-issues' : '.tile.t-up');
    await press('#list .row');
    await press('[aria-controls="cardFirmware"]');
    await expect.poll(() => text('#cardFirmware')).toContain(version);
  };
  return {host, state, calls, jobs, historyPages, live, text, press, openCard};
}

const card = id => '#cardFirmware [data-camera="' + id + '"]';
const activity = id => '#fwJobs [data-job="job-' + id + '"]';
const requester = selector => selector + ' .fw-requester';
const requested = id => ({id, model, serial: camera(id).serial, version, latest});
const bar = (host, selector) => host.evaluate((el, q) =>
  el.cosBoardRoot.querySelector(q + ' [role="progressbar"]')?.getAttribute('aria-valuenow'), selector);
const fits = (host, selector) => host.evaluate((el, q) => {
  const box = el.cosBoardRoot.querySelector(q);
  return box.clientWidth > 0 && box.scrollWidth <= box.clientWidth + 1;
}, selector);

const reviewCamera = id => camera(id, {
  state: 'review_one', reviewKey: 71,
  note: 'Test unit 901 · Cam 4 rejected this build once from a different installed version. No update was sent to this camera.',
});

test('Four warnings show a single-camera review with cancellation, fresh evidence and no automatic retry', async ({page}) => {
  const {host, state, calls, jobs, live, text, press, openCard} = await firmwareBoard(page, true);
  live.splice(0, live.length, ...[1,2,3,4].map(reviewCamera));
  await openCard();
  expect(await text('#cardFirmware .fw-head.warn')).toContain('Choose one camera');
  expect(await text('#cardFirmware')).not.toContain('Update all');
  expect(await host.evaluate(el => el.cosBoardRoot.querySelectorAll('#cardFirmware .fw-review').length)).toBe(4);
  expect(await text(card(2))).toContain('Test unit 901 · Cam 4 rejected this build');
  expect(await text(card(2))).toContain('Model and serial verified');
  await press(card(2) + ' button', 'Review Cam 2');
  expect(await text(card(2) + ' .fw-sure')).toContain('Another camera rejected this exact build');
  expect(await text(card(2) + ' .fw-sure')).toContain(camera(2).serial);
  expect(await text(card(2) + ' .fw-sure')).toContain(latest);
  expect(await fits(host, card(2) + ' .fw-sure')).toBe(true);
  await press(card(2) + ' button', 'Cancel');
  await press(card(1) + ' button', 'Review Cam 1');
  Object.assign(live[0], {state:'cloud_bad',reviewKey:null,note:'This build failed twice. Wait for a different offer.'});
  live[1].reviewKey=72;
  await press('#cardFirmware button', 'Check again');
  await expect.poll(() => text(card(1))).toContain('Build on hold');
  expect(await text('#cardFirmware')).not.toContain('Update this camera');
  expect(await host.evaluate((el, q) => el.cosBoardRoot.querySelectorAll(q + ' button').length, card(1))).toBe(0);
  expect(calls.filter(c => c.action === 'enqueue')).toHaveLength(0);
  await press(card(2) + ' button', 'Review Cam 2');
  await press(card(2) + ' button', 'Update this camera');
  await expect.poll(() => text('#fwActivity')).toContain('1 pending');
  expect(calls.filter(c => c.action === 'enqueue')).toEqual([{action:'enqueue',unit,cameras:[{...requested(2),reviewKey:72}]}]);
  expect(await text(card(2))).toContain('Queued');
  expect(await host.evaluate(el => el.cosBoardRoot.querySelectorAll('#cardFirmware .fw-cam button').length)).toBe(0);
  Object.assign(jobs[0], {state:'failed',note:'File check failed.'});
  await press('#cardFirmware button', 'Firmware activity');
  await expect.poll(() => text(activity(2))).toContain('Update failed');
  expect(await text(requester(activity(2)))).toContain('Fixture IT');
  await press('#fwClose');
  await expect.poll(() => text('#cardFirmware .fw-head.err')).toContain('Cam 2 · Update failed');
  expect(await text(requester(card(2)))).toContain('Fixture IT');
  expect(await host.evaluate(el => el.cosBoardRoot.querySelectorAll('#cardFirmware .fw-cam button').length)).toBe(0);
  expect(await fits(host, '#cardFirmware')).toBe(true);
  expect(calls.filter(c => c.action === 'enqueue')).toHaveLength(1);
  expect(state.errors).toEqual([]);
});

test('Mixed offers exclude the camera with a previous file warning from every bulk request', async ({page}) => {
  const {live, calls, state, text, press, openCard} = await firmwareBoard(page);
  live[2] = reviewCamera(3);
  await openCard();
  await press('#cardFirmware button', 'Update 2 ready cameras');
  expect(await text('#cardFirmware .fw-sure')).not.toContain(camera(3).serial);
  await press('#cardFirmware .fw-sure button', 'Update 2');
  await expect.poll(() => text('#fwActivity')).toContain('2 pending');
  expect(calls.filter(c => c.action === 'enqueue')).toEqual([{action:'enqueue',unit,cameras:[requested(1),requested(2)]}]);
  expect(state.errors).toEqual([]);
});

test('Firmware confirms exactly the verified cameras and follows a batch outside the card and across reload', async ({page}) => {
  const {host, state, calls, jobs, live, text, press, openCard} = await firmwareBoard(page);
  await openCard();
  expect(calls.filter(c => c.action === 'check')).toEqual([{action: 'check', unit}]);
  expect(await text(card(1))).toContain(model);
  expect(await text(card(1))).toContain(camera(1).serial);
  expect(await text(card(3))).toContain('Serial number mismatch');
  expect(await text(card(4))).toContain('rejected');
  expect(await text(card(5))).toContain('Missing');
  expect(await host.evaluate(el => el.cosBoardRoot.querySelectorAll('#cardFirmware .fw-cam button').length)).toBe(2);
  expect(await fits(host, '#cardFirmware')).toBe(true);
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/' + test.info().project.name + '-firmware.png'});
  await press('#cardFirmware button', 'Update all 2');
  const confirmation = await text('#cardFirmware .fw-sure');
  for (const c of cameras.slice(0, 2)) expect(confirmation).toContain(c.serial);
  expect(confirmation).toContain(latest);
  expect(confirmation).not.toContain(camera(3).serial);
  expect(jobs).toEqual([]);
  await press('#cardFirmware .fw-sure button', 'Update 2');
  await expect.poll(() => text('#fwActivity')).toContain('2 pending');
  expect(calls.filter(c => c.action === 'enqueue')).toEqual([{action: 'enqueue', unit, cameras: [requested(1), requested(2)]}]);
  expect(await bar(host, card(1))).toBe('0');
  expect(await text(requester(card(1)))).toContain('Requested by');
  expect(await text(requester(card(1)))).toContain('Fixture Owner');
  expect(await text(requester(card(2)))).toContain('Fixture Owner');
  await press('#panel .close');
  await press('#tabCams');
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/' + test.info().project.name + '-badge.png'});
  const started_at = new Date(now + 60_000).toISOString();
  Object.assign(jobs[0], {state: 'downloading', percent: 52, started_at, updated_at: started_at});
  await press('#fwActivity');
  await expect.poll(() => text(activity(1))).toContain('Downloading 52%');
  expect(await text(requester(activity(1)))).toContain('Fixture Owner');
  expect(await text(activity(2))).toContain('Queued');
  expect(await fits(host, '#fwJobs')).toBe(true);
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/' + test.info().project.name + '-activity.png'});
  const downloading = Number(await bar(host, activity(1)));
  expect(downloading).toBeGreaterThan(0);
  expect(downloading).toBeLessThan(100);
  await press('#fwClose');

  Object.assign(jobs[0], {state: 'verifying', percent: null});
  await page.reload();
  await expect(host).toBeVisible();
  await expect.poll(() => text('#fwActivity')).toContain('2 pending');
  await press('#fwActivity');
  await expect.poll(() => text(activity(1))).toContain('Verifying');
  expect(await text(requester(activity(1)))).toContain('Fixture Owner');
  const verifying = Number(await bar(host, activity(1)));
  expect(verifying).toBeGreaterThan(downloading);
  expect(verifying).toBeLessThan(100);
  await press(activity(1) + ' button', 'Open unit');
  await expect.poll(() => text(card(1))).toContain('Verifying');
  expect(await text(requester(card(1)))).toContain('Fixture Owner');
  expect(await host.evaluate(el => el.cosBoardRoot.querySelectorAll('#cardFirmware .fw-go').length)).toBe(0);

  Object.assign(live[0], {state: 'current', version: latest});
  const finished_at = new Date(now + 360_000).toISOString();
  Object.assign(jobs[0], {state: 'done', observed: latest, finished_at, updated_at: finished_at});
  Object.assign(jobs[1], {state: 'checking'});
  await press('#cardFirmware button', 'Firmware activity');
  await expect.poll(() => bar(host, activity(1))).toBe('100');
  expect(await text(requester(activity(1)))).toContain('Fixture Owner');
  expect(await text(activity(1))).toContain('1:06 PM');
  expect(await text(activity(1))).toContain(latest);
  expect(await text(activity(2))).toContain('Checking camera');
  await press('#fwClose');
  await expect.poll(() => bar(host, card(1))).toBe('100');
  expect(await text(requester(card(1)))).toContain('Fixture Owner');
  expect(await text('#fwActivity')).toContain('1 pending');
  expect(calls.filter(c => !['check', 'jobs'].includes(c.action))).toHaveLength(1);
  expect(state.errors).toEqual([]);
});

test('One fleet queue shows the active camera and moves waiting cameras up after verification across units', async ({page}) => {
  const {host, state, calls, jobs, text, press, openCard} = await firmwareBoard(page);
  const other = 'HELIOS 901', summary = '#fwJobs .fw-queue-summary';
  const position = selector => selector + ' .fw-queue-position';
  const at = new Date(now).toISOString();
  const waiting = id => ({
    ...camera(id), id: 'job-' + id, camera_id: id, unit, batch: 'batch-1', requested_by: 'Alex Tech',
    state: 'queued', queue_position: id, created_at: at, updated_at: at, started_at: null, finished_at: null,
  });
  const running = {
    ...waiting(6), unit: other, camera: other + ' / Cam 6', batch: 'batch-2', requested_by: 'Pat Tech',
    created_at: fresh, started_at: fresh, state: 'verifying', queue_position: null,
  };
  await openCard();
  const first = waiting(1), second = waiting(2);
  // Server positions determine the order, even with identical request times and a newer batch on top.
  jobs.push(second, first, running);
  await press('#cardFirmware button', 'Check again');
  await expect.poll(() => text(position(card(1)))).toContain('Next in line');
  expect(await text(position(card(2)))).toContain('Queue position 2');
  expect(await text('#cardFirmware')).not.toContain('Update Cam 1');
  await press('#panel .close');
  await press('#tabCams');
  await press('#fwActivity');
  await expect.poll(() => text(summary)).toContain(other);
  expect(await text(summary)).toContain('Cam 6');
  expect(await text(summary)).toMatch(/2 (?:waiting|queued)/i);
  expect(await text(requester(activity(6)))).toContain('Pat Tech');
  expect(await text(requester(activity(1)))).toContain('Alex Tech');
  expect(await text(position(activity(6)))).toBe('');
  expect(await text(position(activity(1)))).toContain('Next in line');
  expect(await text(position(activity(2)))).toContain('Queue position 2');
  expect(await bar(host, activity(1))).toBe('0');
  expect(await bar(host, activity(2))).toBe('0');
  expect(await fits(host, '#fwJobs')).toBe(true);
  // Only a new status from the service can advance the queue.
  Object.assign(running, {state:'done', observed:latest, finished_at:at});
  Object.assign(first, {state:'downloading', percent:12, started_at:at, queue_position:null});
  second.queue_position = 1;
  await press('#fwRefresh');
  await expect.poll(() => text(summary)).toContain(unit);
  expect(await text(summary)).toContain('Cam 1');
  expect(await text(summary)).toMatch(/1 (?:waiting|queued)/i);
  expect(await bar(host, activity(6))).toBe('100');
  expect(await text(activity(1))).toContain('Downloading 12%');
  expect(await text(position(activity(1)))).toBe('');
  expect(await text(position(activity(2)))).toContain('Next in line');
  expect(await bar(host, activity(2))).toBe('0');
  await press(activity(2) + ' button', 'Open unit');
  await expect.poll(() => text(position(card(2)))).toContain('Next in line');
  expect(await text(card(1))).toContain('Downloading 12%');
  expect(calls.every(c => c.action === 'check' || c.action === 'jobs')).toBe(true);
  expect(state.errors).toEqual([]);
});

test('Owner sees each technician on their own update, keeps unknown accounts explicit and reads long names as text', async ({page}) => {
  const {host, state, calls, jobs, live, text, press, openCard} = await firmwareBoard(page);
  await openCard();
  const name = 'Casey <i>Test</i> ' + 'LongName'.repeat(6);
  const at = new Date(now).toISOString();
  const row = (id, requested_by, extra) => ({
    ...camera(id), id: 'job-' + id, camera_id: id, batch: 'batch-' + id, unit, requested_by,
    created_at: fresh, updated_at: at, started_at: fresh, finished_at: at, ...extra,
  });
  jobs.push(
    row(1, name, {state: 'installing', finished_at: null}),
    row(2, 'Pat Smith', {state: 'done', observed: latest}),
    row(3, null, {state: 'timeout', by_email: 'hidden@fixture.invalid', by_user: 'private-profile-id'}),
  );
  Object.assign(live[1], {state: 'current', version: latest});
  await press('#cardFirmware button', 'Check again');
  await expect.poll(() => text(card(1))).toContain('Installing');
  await expect.poll(() => bar(host, card(2))).toBe('100');
  expect(await text(requester(card(1)))).toContain(name);
  expect(await text(requester(card(2)))).toContain('Pat Smith');
  expect(await fits(host, card(1))).toBe(true);
  await press('#cardFirmware button', 'Firmware activity');
  await expect.poll(() => text(requester(activity(1)))).toContain(name);
  expect(await text(requester(activity(2)))).toContain('Pat Smith');
  expect(await text(requester(activity(3)))).toContain('Account unavailable');
  expect(await text('#fwJobs')).not.toMatch(/Fixture Owner|hidden@fixture|private-profile-id/);
  expect(await fits(host, activity(1))).toBe(true);
  expect(await fits(host, '#fwJobs')).toBe(true);
  expect(calls.some(c => c.action === 'enqueue')).toBe(false);
  expect(state.errors).toEqual([]);
});

test('Full history pages through earlier updates and lab records without replacing pending activity', async ({page}) => {
  const {host, state, calls, jobs, historyPages, text, press} = await firmwareBoard(page);
  jobs.push({...camera(3), id: 'job-3', camera_id: 3, unit, batch: 'batch-3', state: 'checking',
    created_at: fresh, updated_at: fresh, requested_by: 'Morgan Lee'});
  const first = {
    key: 'job:00000000-0000-4000-8000-000000000123', at: '2026-09-23T15:48:00.123456Z',
    requested_by: 'Terry Lane', unit, camera: camera(1).camera, camera_id: 1, model, serial: camera(1).serial,
    state: 'done', version, latest, observed: latest, note: null,
    created_at: '2026-09-23T15:38:00Z', started_at: '2026-09-23T15:39:00Z',
  };
  historyPages.push([first], [{
    ...first, key: 'log:104', at: '2026-09-22T12:03:00Z', requested_by: 'Lab test',
    camera: camera(2).camera, camera_id: 2, model: null, serial: null, created_at: null, started_at: null,
  }]);
  await page.reload();
  await expect.poll(() => text('#fwActivity')).toContain('1 pending');
  await press('#fwActivity');
  await expect.poll(() => text(requester(activity(3)))).toContain('Morgan Lee');
  expect(calls.some(c => c.action === 'history')).toBe(false);
  await press('#fwHistory', 'Full history');
  await expect.poll(() => text('#fwJobs')).toContain('Terry Lane');
  expect(await text('#fwJobs')).toContain(camera(1).serial);
  expect(await text('#fwJobs')).not.toContain('Lab test');
  await press('#fwMore', 'Load older updates');
  await expect.poll(() => text('#fwJobs')).toContain('Lab test');
  expect(await text('#fwJobs')).toContain('Terry Lane');
  expect(await text('#fwJobs')).toContain('Cam 2');
  expect(await text('#fwJobs')).not.toContain(camera(2).serial);
  expect(await text('#fwJobs')).not.toContain('Load older updates');
  expect(await fits(host, '#fwJobs')).toBe(true);
  expect(await text('#fwActivity')).toContain('1 pending');
  await press('#fwRecent', 'Recent activity');
  await expect.poll(() => text(requester(activity(3)))).toContain('Morgan Lee');
  expect(await text('#fwJobs')).not.toContain('Lab test');
  expect(calls.filter(c => c.action !== 'jobs')).toEqual([
    {action: 'history'}, {action: 'history', before: first.at, key: first.key},
  ]);
  expect(state.errors).toEqual([]);
});

test('Firmware explains an earlier Star4Live reading without clearing other offline cameras', async ({page}) => {
  const status = structuredClone(cameraStatus);
  const u = status.units[0];
  Object.assign(u, {state: 'YELLOW', offline: 2, online: 3});
  u.cameraList[0].status = u.cameraList[1].status = 'offline';
  status.counts = countUnits(status.units);
  const {host, jobs, live, text, press, openCard, state} = await firmwareBoard(page, false, status);
  await openCard();
  expect(await text('#panel .diag')).toContain('12:55 PM');
  expect(await text('#panel .diag')).toContain('Offline at last check');
  const at = new Date(now).toISOString();
  jobs.push({...camera(1), id: 'job-1', camera_id: 1, batch: 'batch-1', unit, state: 'restarting', created_at: fresh, updated_at: at});
  await press('#cardFirmware button', 'Firmware activity');
  await expect.poll(() => text('#panel .diag .cause')).toContain('Cam 1 has a firmware update in progress');
  expect(await text('#panel .diag .cause')).not.toContain('cabling');
  Object.assign(live[0], {state: 'current', version: latest});
  Object.assign(jobs[0], {state: 'done', observed: latest});
  await press('#fwRefresh');
  await expect.poll(() => bar(host, card(1))).toBe('100');
  await expect.poll(() => text('#panel .diag .cause')).toContain('Waiting for a newer Star4Live reading');
  expect(await text('#panel .diag')).toContain('3 of 5 online, 2 offline');
  expect(await text('#panel .diag')).toContain(camera(2).camera);
  expect(await text('#cameraRows')).toContain('Offline');
  // A later provider reading or a different unit invalidates the explanatory note.
  jobs[0].updated_at = fresh;
  jobs.push({...jobs[0], id: 'elsewhere', unit: 'SPOTTER 003', updated_at: at});
  await press('#fwRefresh');
  await expect.poll(() => text('#panel .diag .cause')).toContain('cabling');
  expect(state.errors).toEqual([]);
});

test('A pending request stays with its original serial if the camera changes during an update', async ({page}) => {
  const {jobs, live, calls, text, press, openCard, state} = await firmwareBoard(page);
  await openCard();
  jobs.push({...camera(1), id:'job-1', camera_id:1, batch:'batch-1', unit, state:'checking',
    created_at:fresh,updated_at:fresh,requested_by:'Previous device account'});
  for(const change of [{actualSerial:'UNEXPECTED',state:'blocked',verified:false},{serial:'NEW-SERIAL'}]){
    live[0]=camera(1,change);
    await press('#cardFirmware button','Check again');
    await expect.poll(()=>text(card(1))).toContain(change.serial || change.actualSerial);
    expect(await text(requester(card(1)))).toBe('');
    expect(await text('#cardFirmware')).not.toContain('Update Cam 1');
    await press('#cardFirmware button','Firmware activity');
    await expect.poll(()=>text(requester(activity(1)))).toContain('Previous device account');
    expect(await text(activity(1))).toContain(camera(1).serial);
    await press('#fwClose');
  }
  expect(calls.some(c=>c.action==='enqueue')).toBe(false);
  expect(state.errors).toEqual([]);
});

test('Completed history cannot cover an unreachable, replaced, or changed camera on a fresh scan', async ({page}) => {
  const {host, jobs, live, calls, text, press, openCard, state} = await firmwareBoard(page);
  await openCard();
  await press(card(1) + ' button', 'Update Cam 1');
  await press(card(1) + ' button', 'Update now');
  await expect.poll(() => text('#fwActivity')).toContain('1 pending');
  Object.assign(live[0], {state: 'offline', verified: false, version: null, latest: null});
  Object.assign(jobs[0], {state: 'done', observed: latest});
  await press('#cardFirmware button', 'Firmware activity');
  await expect.poll(() => bar(host, activity(1))).toBe('100');
  await expect.poll(() => text(card(1))).toContain('Not answering');
  await press('#fwClose');
  live[0] = camera(1, {state: 'current', serial: 'REPLACED', version: latest});
  await press('#cardFirmware button', 'Check again');
  await expect.poll(() => text(card(1))).toContain('REPLACED');
  expect(await bar(host, card(1))).not.toBe('100');
  expect(await text(requester(card(1)))).toBe('');
  live[0] = camera(1, {version: latest, latest: 'GIPC-B6213.6.9.C00702.NB.261201'});
  await press('#cardFirmware button', 'Check again');
  await expect.poll(() => text(card(1))).toContain('Update available');
  expect(calls.filter(c => c.action === 'enqueue')).toHaveLength(1);
  expect(state.errors).toEqual([]);
});

test('IT can cancel, queue a single camera and see an unexpected readback held for review', async ({page}) => {
  const {host, state, calls, jobs, text, press, openCard} = await firmwareBoard(page, true);
  await openCard();
  await press(card(2) + ' button', 'Update Cam 2');
  await press(card(2) + ' button', 'Cancel');
  expect(jobs).toEqual([]);
  await press(card(2) + ' button', 'Update Cam 2');
  await press(card(2) + ' button', 'Update now');
  await expect.poll(() => text('#fwActivity')).toContain('1 pending');
  expect(calls.filter(c => c.action === 'enqueue')).toEqual([{action: 'enqueue', unit, cameras: [requested(2)]}]);
  await press('#panel .close');
  await press('#fwActivity');
  await expect.poll(() => text(activity(2))).toContain('Queued');
  Object.assign(jobs[0], {state: 'done', observed: 'GIPC-B6213.6.9.C00702.NB.260918'});
  await press('#fwRefresh');
  await expect.poll(() => text(activity(2))).toContain('On hold');
  expect(await text(requester(activity(2)))).toContain('Fixture IT');
  expect(await text('#fwJobs')).toContain('Needs attention');
  expect(await text('#fwJobs')).not.toContain('Completed');
  expect(await bar(host, activity(2))).not.toBe('100');
  expect(state.errors).toEqual([]);
});

test('Stopped updates show one row per unit with Restart that needs two taps', async ({page}) => {
  const {host, state, jobs, text, press, openCard} = await firmwareBoard(page);
  const restarts = [];
  await page.route(/\/functions\/v1\/cos-camera-restart(\?|$)/, route => {
    const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    restarts.push(route.request().postDataJSON());
    return route.fulfill({headers, json: {ok: true, message: 'Restart sent.'}});
  });
  const at = new Date(now).toISOString();
  for (const [id, stateName, note] of [[1, 'failed', "The update file failed the camera's check."], [2, 'held', 'Not started.']]) jobs.push({
    id: 'job-' + id, batch: 'b', unit, camera_id: id, camera: camera(id).camera, model, serial: camera(id).serial, version, latest,
    observed: null, state: stateName, percent: null, note, created_at: at, updated_at: at, started_at: null, finished_at: at, requested_by: 'Fixture Owner',
  });
  await openCard();
  await press('#panel .close');
  await press('#tabCams');
  await press('#fwActivity');
  await expect.poll(() => text('#fwJobs .fw-unit')).toContain('1 camera did not update · 1 camera on hold');
  expect(await host.evaluate(el => el.cosBoardRoot.querySelectorAll('#fwJobs .fw-unit').length)).toBe(1);
  expect(await fits(host, '#fwJobs')).toBe(true);
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/' + test.info().project.name + '-units.png'});
  await press('#fwJobs [data-job="job-1"] button', 'Restart');
  expect(restarts).toEqual([]);
  await press('#fwJobs [data-job="job-1"] button', 'Restart now');
  await expect.poll(() => text('#fwJobs [data-job="job-1"]')).toContain('Restart sent.');
  expect(restarts).toHaveLength(1);
  expect(state.errors).toEqual([]);
});
