import {test, expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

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
  const asked = [], pulled = [];
  const url = n => 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/incident-review/desk/c' + n + '.mp4?token=t';
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    const json = body.action === 'requests' ? {clips: pulled.map((c, i) => ({...c, id: i + 1, at: '2026-10-06T08:00:00Z', unit: 'SPOTTER 002'}))}
      : body.action === 'cameras' ? {cameras: [{id: 415, name: 'SPOTTER 002 / Cam 1', model: 'ALI-PB81-AI-D', port: 1400}, {id: 416, name: 'SPOTTER 002 / Cam 2', model: 'ALI-PB81-AI-D', port: 1500}]}
      : body.action === 'search' ? {segments: [{begin: body.begin, end: body.end, motion: false}, {begin: body.begin + 120, end: body.begin + 140, motion: true}]}
      : body.action === 'clip' ? (() => { const c = {camera: body.camera_id === 415 ? 'SPOTTER 002 / Cam 1' : 'SPOTTER 002 / Cam 2', begin: body.begin, seconds: body.seconds, bytes: 2000000, url: url(pulled.length), case: body.case}; pulled.push(c); return c; })()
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
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody .ft-req b')?.textContent || '')).toBe('Fixture request 88');
  expect(asked.find(a => a.action === 'clip')).toMatchObject({camera_id: 415, seconds: 30, case: 'Fixture request 88'});
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-req').textContent)).toContain('1 clip');
  const mail = await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-req a')].find(a => a.textContent === 'Email links').getAttribute('href'));
  expect(decodeURIComponent(mail)).toContain('Camera footage · Fixture request 88');
  expect(decodeURIComponent(mail)).toContain(url(0));
  // pull at a chosen time (James, 13 Dec 2026: a camera with no motion marks and a long window had nothing to pull)
  await inBoard(host, root => {
    const cam2 = [...root.querySelectorAll('#footBody .ft-cam')][1];
    const t = cam2.querySelector('input[type="time"]'); t.value = '05:03:10'; t.dispatchEvent(new Event('change'));
    const l = cam2.querySelector('select'); l.value = '15'; l.dispatchEvent(new Event('change'));
    [...cam2.querySelectorAll('button')].find(b => b.textContent === 'Pull this clip').click();
  });
  await expect.poll(() => asked.filter(a => a.action === 'clip').length).toBe(2);
  const second = asked.filter(a => a.action === 'clip')[1];
  expect(second).toMatchObject({camera_id: 416, seconds: 15, case: 'Fixture request 88'});
  expect(new Date(second.begin * 1000).toISOString()).toBe('2026-10-05T10:03:10.000Z');
  await inBoard(host, root => {
    const cam = root.querySelector('#footBody .ft-cam');
    const i = cam.querySelector('input[type="time"]'); i.value = '04:50:00'; i.dispatchEvent(new Event('change'));
    [...cam.querySelectorAll('button')].find(b => b.textContent === 'Pull this clip').click();
  });
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody .dk-msg')?.textContent || '')).toContain('Pick a clip start inside the searched window');
  expect(asked.filter(a => a.action === 'clip')).toHaveLength(2);
  // The visible results still belong to the original search. Editing the next
  // unit/date must not send a clip request to an old camera at the new date.
  await inBoard(host, root => {
    const set = (l, v) => { const i = root.querySelector('#footBody input[aria-label="' + l + '"]'); i.value = v; i.dispatchEvent(new Event('change')); };
    set('Unit', 'HELIOS 001'); set('Day', '2026-10-04');
    [...root.querySelectorAll('#footBody .ft-cam button')].find(b => b.textContent === 'Pull this clip').click();
  });
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody .dk-msg')?.textContent || '')).toContain('Find footage again');
  expect(asked.filter(a => a.action === 'clip')).toHaveLength(2);
  expect(await inBoard(host, root => root.querySelectorAll('#footBody .ft-cam').length)).toBe(0);
  // An explicitly chosen case name stays when the operator re-searches.
  const search = name => inBoard(host, (root, name) => {
    const i = root.querySelector('#footBody input[aria-label="Request name"]');
    if (name!==null) { i.value=name; i.dispatchEvent(new Event('change')); }
    [...root.querySelectorAll('#footBody button')].find(b => b.textContent === 'Find footage on every camera').click();
  }, name);
  const requestName = () => inBoard(host, root => root.querySelector('#footBody input[aria-label="Request name"]').value);
  await search(null);
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-cam .dk-bar').length)).toBe(2);
  expect(await requestName()).toBe('Fixture request 88');
  await search('');
  await expect.poll(requestName).toBe('Helios 001 2026-10-04');
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody input[aria-label="Day"]').disabled)).toBe(false);
  await inBoard(host, root => {
    const i = root.querySelector('#footBody input[aria-label="Day"]'); i.value='2026-10-03'; i.dispatchEvent(new Event('change'));
  });
  await search(null);
  await expect.poll(requestName).toBe('Helios 001 2026-10-03');
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody input[aria-label="Day"]').disabled)).toBe(false);

  expect(state.errors).toEqual([]);
});

// Motion (James, 13 Dec 2026): motion read from every camera's card, busiest unit first, Flag and Pull clip.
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
    const json = body.action === 'clip' ? {camera: 'SPOTTER 002 / Cam 1', begin: body.begin, seconds: body.seconds, bytes: 100, url: 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/incident-review/desk/m.mp4?token=t', case: body.case}
      : body.action === 'requests' ? {clips: []} : {};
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
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#motBody .ft-clips li')][0].textContent)).toContain('Save video');
  expect(state.errors).toEqual([]);
});
