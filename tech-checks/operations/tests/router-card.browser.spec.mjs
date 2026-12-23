import {test, expect} from '@playwright/test';
import {mountFleet, fresh, field} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
import {mountRouterFixture} from './fixtures/routers.mjs';

/* The InHand router box on a unit card, and the Link router list on the InHand Routers screen. Both read the
   Tech Check cos-router-details function; these stand-ins answer the way it does. */
const DETAILS = '**/functions/v1/cos-router-details';
const unit = (name, extra = {}) => ({
  unit: name, placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN',
  cameras: 1, online: 1, offline: 0, unknown: 0, down: [], onlineInShop: false, publicIp: null, observedAt: fresh,
  cameraList: [{name: name + ' / Cam 1', status: 'online', atSite: true}], source: 'star4live', ...extra,
});
const rows = [unit('HELIOS 001'), unit('SPOTTER 002', {state: 'RED', online: 0, offline: 1, cameraList: [{name: 'SPOTTER 002 / Cam 1', status: 'offline', atSite: true}]})];
const report = {contract: 'COS_STAR_UNIT_STATUS_V1', units: rows, counts: countUnits(rows),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live'};
const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) => (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);
const openUnit = async (host, name) => {
  await expect.poll(() => inBoard(host, (root, wanted) => { const row = [...root.querySelectorAll('#list .row')].find(r => r.querySelector('.name').textContent === wanted); row?.click(); return root.getElementById('pname')?.textContent || ''; }, name)).toBe(name);
};
const refreshed = host => expect.poll(() => inBoard(host, root => root.getElementById('refresh').disabled)).toBe(false);

async function detailsServer(page, body) {
  const seen = [];
  await page.route(DETAILS, async route => {
    const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const req = route.request().postDataJSON(); seen.push(req);
    const answer = typeof body === 'function' ? body(req) : {status: 200, json: body};
    return route.fulfill({status: answer.status, headers, json: answer.json});
  });
  return seen;
}

test('a unit card shows its router: Connected, the :8080 button, signal and carrier, and no SIM numbers', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const {app} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  await detailsServer(page, {routers: [{unit: 'SPOTTER 002', serial: 'RF6150001', model: 'IR615', status: 'online', at: fresh,
    ip: '203.0.113.42', ipFrom: 'inhand', cosDiffers: true, port: 8080, sig: {level: 4, radio: '4G', band: 'B12', rsrp: -88},
    carrier: 'T-Mobile', fw: 'V2.3.0', gps: {lat: 45, lng: -120}}], unmatched: [], units: []});
  // The camera feed's server answers too, so Refresh works and re-reads the routers with it.
  await page.route('**/functions/v1/cos-unit-camera-status', route => route.request().method() === 'OPTIONS'
    ? route.fulfill({status: 204, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}})
    : route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'}, json: report}));
  await inBoard(host, root => root.getElementById('refresh').click());
  await refreshed(host);
  await openUnit(host, 'Spotter 002');
  await expect.poll(() => inBoard(host, root => root.getElementById('rtrBox')?.textContent || '')).toContain('Connected');
  const box = await inBoard(host, root => { const b = root.getElementById('rtrBox'); const a = b.querySelector('a.rbtn'); return {text: b.textContent, href: a?.href, target: a?.target, rel: a?.rel}; });
  expect(box.href).toBe('http://203.0.113.42:8080/');
  expect(box.target).toBe('_blank');
  expect(box.rel).toContain('noopener');
  expect(box.text).toContain('Open router (:8080)');
  expect(box.text).not.toContain('No public IP for this router yet');
  expect(box.text).toContain('Good · 4G · band B12 · -88 dBm');
  expect(box.text).toContain('T-Mobile');
  expect(box.text).toContain('InHand reports a different public IP');
  expect(box.text).toContain('Router status is a hint, not camera health');
  expect(box.text).not.toMatch(/iccid|imsi|89\d{15,}/i);
  // A field unit with no router linked says so, and points to the InHand Routers screen.
  await inBoard(host, root => root.querySelector('#panel .close').click());
  await inBoard(host, root => [...root.querySelectorAll('.tile')].find(t => t.querySelector('.lab').textContent === 'Up')?.click());
  await openUnit(host, 'Helios 001');
  await expect.poll(() => inBoard(host, root => root.getElementById('panel').textContent)).toContain('No InHand router is linked to this unit');
});

test('a stale router reading shows Unknown, never Connected or Offline', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const {app} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const old = new Date(Date.parse(fresh) - 3 * 3600e3).toISOString();
  await detailsServer(page, {routers: [{unit: 'SPOTTER 002', serial: 'RF6150001', status: 'offline', at: old, port: 8080}], unmatched: [], units: []});
  await page.route('**/functions/v1/cos-unit-camera-status', route => route.request().method() === 'OPTIONS'
    ? route.fulfill({status: 204, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}})
    : route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'}, json: report}));
  await inBoard(host, root => root.getElementById('refresh').click());
  await refreshed(host);
  await openUnit(host, 'Spotter 002');
  await expect.poll(() => inBoard(host, root => root.getElementById('rtrBox')?.querySelector('.cst')?.textContent || '')).toBe('Unknown');
  expect(await inBoard(host, root => root.getElementById('rtrBox').textContent)).toContain('No public IP for this router yet');
});

test('Owner links an InHand router to its unit from the InHand Routers screen', async ({page}) => {
  const {frame} = await mountRouterFixture(page);
  let linked = false;
  const seen = await detailsServer(page, req => req.action === 'link'
    ? (linked = true, {status: 200, json: {ok: true, message: 'Linked RF6159999 to SOLARSPOTTER 052.'}})
    : {status: 200, json: {routers: [], unmatched: linked ? [] : [{serial: 'RF6159999', name: 'SS 052', model: 'IR615', online: true, lastSeen: null, at: new Date().toISOString()}], units: ['SOLARSPOTTER 052', 'SPOTTER 183']}});
  await frame.getByRole('navigation', {name: 'Equipment systems'}).getByRole('button', {name: 'Router connections', exact: true}).click();
  const list = frame.getByRole('region', {name: 'InHand routers not linked to a unit'});
  await expect(list).toContainText('SS 052');
  const pick = list.getByRole('combobox', {name: 'COS unit for router RF6159999'});
  await expect(pick).toHaveValue('SOLARSPOTTER 052');
  await pick.fill('NOT A UNIT');
  await expect(list.getByRole('button', {name: 'Link'})).toBeDisabled();
  await pick.fill('SOLARSPOTTER 052');
  await list.getByRole('button', {name: 'Link'}).click();
  await expect(list).toContainText('Every InHand router is linked to a unit.');
  expect(seen.filter(r => r.action === 'link')).toEqual([{action: 'link', unit: 'SOLARSPOTTER 052', serial: 'RF6159999'}]);
});

test('anyone who is not Owner or IT never sees the Link router list', async ({page}) => {
  const {frame} = await mountRouterFixture(page);
  await detailsServer(page, () => ({status: 403, json: {error: 'Owner or IT only.'}}));
  await frame.getByRole('navigation', {name: 'Equipment systems'}).getByRole('button', {name: 'Router connections', exact: true}).click();
  await expect(frame.getByRole('heading', {name: 'InHand router status'})).toBeVisible();
  await expect(frame.getByRole('region', {name: 'InHand routers not linked to a unit'})).toHaveCount(0);
  await expect(frame.getByText('Owner or IT only.')).toHaveCount(0);
});

test('an offline router reads Offline everywhere on the card, and its button is grey, not green', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const {app} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  await detailsServer(page, {routers: [{unit: 'SPOTTER 002', serial: 'RF3022412359403', model: 'InHand IR300', status: 'offline', at: fresh,
    ip: '203.0.113.42', ipFrom: 'inhand', port: 8080, sig: {level: 4, radio: '4G', band: '66', rsrp: -81}, carrier: 'AT&T'}], unmatched: [], units: []});
  await page.route('**/functions/v1/cos-unit-camera-status', route => route.request().method() === 'OPTIONS'
    ? route.fulfill({status: 204, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}})
    : route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'}, json: report}));
  await inBoard(host, root => root.getElementById('refresh').click());
  await refreshed(host);
  await openUnit(host, 'Spotter 002');
  await expect.poll(() => inBoard(host, root => root.getElementById('rtrBox')?.querySelector('.cst')?.textContent || '')).toBe('Offline');
  const card = await inBoard(host, root => ({panel: root.getElementById('panel').textContent, off: root.querySelector('#rtrBox a.rbtn')?.classList.contains('off')}));
  expect(card.off).toBe(true);
  expect(card.panel).toMatch(/Router, InHand says.{0,20}Offline · /);
  expect(card.panel).not.toContain('Router readings have not loaded yet');
  expect(card.panel).toContain('The router is offline, so its page will not open');
  expect(card.panel).toContain('Last signal');
});

test('Punch list: Router problems lists field units with an offline router, down units first, and copies for the IT sheet', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const record = (id, unitNumber, category) => ({recordId: 'mhelp_product:' + id, productId: String(id), unitNumber, category, placement: 'FIELD', uploadLifecycle: 'UNFLAGGED', customer: 'Fixture Homes'});
  const value = structuredClone(field);
  value.uploadInventory = {
    contract: 'COS_MHELP_UPLOAD_INVENTORY_V1', source: 'mhelpdesk_api', countBasis: 'mhelp_product_records_not_unique_physical_units', sourceSha256: 'a'.repeat(64), receivedAt: fresh, lastApiReadAt: fresh,
    records: [record(1, 'Helios 001', 'Helios Solar Tower'), record(2, 'Spotter 002', 'Spotter'), record(3, 'Spotter 003', 'Spotter')],
    summary: {totalRecords: 3, fieldRecords: 3, shopRecords: 0, unflaggedFieldRecords: 3, doNotUseRecords: 0, missingRecords: 0},
  };
  const linkedReport = {...report, units: report.units.map((row, index) => ({...row, productId: String(index + 1)}))};
  const {app} = await mountFleet(page, false, {cameraStatus: linkedReport, field: value});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  await detailsServer(page, {routers: [
    {unit: 'SPOTTER 002', serial: 'RF3022412359403', status: 'offline', at: fresh, port: 8080},
    {unit: 'HELIOS 001', serial: 'RF3022412359404', status: 'online', at: fresh, ip: '203.0.113.9', port: 8080, sig: {level: 1, rsrp: -112}}], unmatched: [], units: []});
  await page.route('**/functions/v1/cos-unit-camera-status', route => route.request().method() === 'OPTIONS'
    ? route.fulfill({status: 204, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}})
    : route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'}, json: linkedReport}));
  await inBoard(host, root => root.getElementById('refresh').click());
  await refreshed(host);
  await inBoard(host, root => root.getElementById('tabPunch').click());
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].map(c => c.textContent).find(t => t.startsWith('Router problems')) || '')).toBe('Router problems · 2');
  await inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].find(c => c.textContent.startsWith('Router problems')).click());
  const rows = await inBoard(host, root => [...root.querySelectorAll('#punchList .prow .pmain')].map(r => r.textContent));
  expect(rows.length).toBe(2);
  expect(rows[0]).toContain('Spotter 002'); expect(rows[0]).toContain('Router offline'); expect(rows[0]).toContain('Check power at the unit first');
  expect(rows[1]).toContain('Helios 001'); expect(rows[1]).toContain('Poor signal (-112 dBm)');
  expect(await inBoard(host, root => root.querySelector('#punchList .pdone')?.textContent)).toBe('Copy list for the IT sheet');
});

test('the router box draws 7 days of signal and says when it is getting weaker', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const {app} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const hour = 3600e3, end = Date.parse(fresh);
  const points = Array.from({length: 150}, (_, i) => ({t: new Date(end - (149 - i) * hour).toISOString(), rsrp: i > 125 ? -100 : -85, on: true}));
  await detailsServer(page, req => req.action === 'trend'
    ? {status: 200, json: {unit: req.unit, since: points[0].t, points, recent: -100, before: -85, verdict: 'worse'}}
    : {status: 200, json: {routers: [{unit: 'SPOTTER 002', serial: 'RF6150001', status: 'online', at: fresh, ip: '203.0.113.42', ipFrom: 'inhand', port: 8080, sig: {level: 3, rsrp: -100}}], unmatched: [], units: []}});
  await page.route('**/functions/v1/cos-unit-camera-status', route => route.request().method() === 'OPTIONS'
    ? route.fulfill({status: 204, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}})
    : route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'}, json: report}));
  await inBoard(host, root => root.getElementById('refresh').click());
  await refreshed(host);
  await openUnit(host, 'Spotter 002');
  await expect.poll(() => inBoard(host, root => root.querySelector('#rtrBox .trend')?.textContent || '')).toContain('Getting weaker: about 15 dB below the week before');
  const svg = await inBoard(host, root => { const s = root.querySelector('#rtrBox .trend svg.spark'); return s ? {path: s.querySelector('path.ln')?.getAttribute('d') || '', refs: s.querySelectorAll('line.ref').length, label: s.getAttribute('aria-label')} : null; });
  expect(svg.refs).toBe(2);
  expect(svg.path.startsWith('M')).toBe(true);
  expect(svg.label).toContain('Getting weaker');
});

test('Punch list: Router far from site lists field units whose router is over 25 miles from the COS pin, farthest first', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const record = (id, unitNumber, category) => ({recordId: 'mhelp_product:' + id, productId: String(id), unitNumber, category, placement: 'FIELD', uploadLifecycle: 'UNFLAGGED', customer: 'Fixture Homes'});
  const value = structuredClone(field);
  value.uploadInventory = {
    contract: 'COS_MHELP_UPLOAD_INVENTORY_V1', source: 'mhelpdesk_api', countBasis: 'mhelp_product_records_not_unique_physical_units', sourceSha256: 'a'.repeat(64), receivedAt: fresh, lastApiReadAt: fresh,
    records: [record(1, 'Helios 001', 'Helios Solar Tower'), record(2, 'Spotter 002', 'Spotter'), record(3, 'Spotter 003', 'Spotter')],
    summary: {totalRecords: 3, fieldRecords: 3, shopRecords: 0, unflaggedFieldRecords: 3, doNotUseRecords: 0, missingRecords: 0},
  };
  const at = (latitude, longitude) => ({location: {latitude, longitude, matchedAddress: null, source: 'hand'}});
  const placedRows = [unit('HELIOS 001', {...at(29.76, -95.37), productId:'1'}), unit('SPOTTER 002', {...at(29.76, -95.37), productId:'2'})];
  const placedReport = {...report, units: placedRows, counts: countUnits(placedRows)};
  const {app} = await mountFleet(page, false, {cameraStatus: placedReport, field: value});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  await detailsServer(page, {routers: [
    {unit: 'HELIOS 001', serial: 'RF1', status: 'online', at: fresh, port: 8080, gps: {lat: 29.77, lng: -95.36}},            // about a mile: fine
    {unit: 'SPOTTER 002', serial: 'RF2', status: 'online', at: fresh, port: 8080, gps: {lat: 30.27, lng: -97.74, t: fresh}}], unmatched: [], units: []}); // Austin, ~145 mi
  await page.route('**/functions/v1/cos-unit-camera-status', route => route.request().method() === 'OPTIONS'
    ? route.fulfill({status: 204, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}})
    : route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'}, json: placedReport}));
  await inBoard(host, root => root.getElementById('refresh').click());
  await refreshed(host);
  await inBoard(host, root => root.getElementById('tabPunch').click());
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].map(c => c.textContent).find(t => t.startsWith('Router far')) || '')).toBe('Router far from site · 1');
  await inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].find(c => c.textContent.startsWith('Router far')).click());
  const rows = await inBoard(host, root => [...root.querySelectorAll('#punchList .prow')].filter(r => r.querySelector('.pmain')).map(r => ({text: r.textContent, map: r.querySelector('a.lk')?.href || ''})));
  expect(rows.length).toBe(1);
  expect(rows[0].text).toContain('Spotter 002');
  expect(rows[0].text).toMatch(/1[34]\d mi/);
  expect(rows[0].text).toContain('Is the unit at the COS site?');
  expect(rows[0].map).toContain('https://www.google.com/maps/dir/30.27000,-97.74000/29.76000,-95.37000');
});

test('a router that drops overnight says power, not the router, on the card and in Router problems', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const {app} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  await detailsServer(page, {routers: [{unit: 'SPOTTER 002', serial: 'RF6150001', status: 'online', at: fresh, ip: '203.0.113.42', ipFrom: 'inhand', port: 8080, nightDrops: 3}], unmatched: [], units: []});
  await page.route('**/functions/v1/cos-unit-camera-status', route => route.request().method() === 'OPTIONS'
    ? route.fulfill({status: 204, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}})
    : route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'}, json: report}));
  await inBoard(host, root => root.getElementById('refresh').click());
  await refreshed(host);
  await openUnit(host, 'Spotter 002');
  await expect.poll(() => inBoard(host, root => root.querySelector('#rtrBox .note.power')?.textContent || '')).toContain('Power, not the router: Dropped overnight on 3 of the last 7 days');
});

/* Restart router (James, 12 Dec 2026): the one command COS sends to InHand. Two taps on the card, then one POST to
   cos-router-restart with the unit; the server's own words are shown. */
const RESTART = '**/functions/v1/cos-router-restart';
async function restartServer(page, answer) {
  const seen = [];
  await page.route(RESTART, async route => {
    const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    seen.push(route.request().postDataJSON());
    return route.fulfill({status: answer.status, headers, json: answer.json});
  });
  return seen;
}
const restartRouterRow = extra => ({unit: 'SPOTTER 002', serial: 'RF6150001', model: 'IR615', status: 'online', at: fresh,
  ip: '203.0.113.42', ipFrom: 'inhand', port: 8080, canRestart: true, ...extra});
async function openRouterCard(page, details, expected = 'Open router (:8080)', cameraReport = report) {
  const {app} = await mountFleet(page, false, {cameraStatus: cameraReport});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  await detailsServer(page, details);
  await page.route('**/functions/v1/cos-unit-camera-status', route => route.request().method() === 'OPTIONS'
    ? route.fulfill({status: 204, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}})
    : route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'}, json: cameraReport}));
  await inBoard(host, root => root.getElementById('refresh').click());
  await refreshed(host);
  await openUnit(host, 'Spotter 002');
  await expect.poll(() => inBoard(host, root => root.getElementById('rtrBox')?.textContent || '')).toContain(expected);
  return host;
}
const restartText = host => inBoard(host, root => root.getElementById('rtrRestart')?.textContent ?? null);

test('Restart router takes two taps, sends one request for that unit, and shows what the server said', async ({page}, info) => {
  const host = await openRouterCard(page, {routers: [restartRouterRow({restartAt: fresh, restartBy: 'Teddy (IT)'})], unmatched: [], units: [], restartShopOnly: false});
  const seen = await restartServer(page, {status: 200, json: {ok: true, state: 'sent', unit: 'SPOTTER 002', message: 'Restart sent. The router drops for about 2 minutes, and its cameras come back after it does.'}});
  await expect.poll(() => restartText(host)).toContain('Restart router');
  expect(await restartText(host)).toContain('by Teddy (IT)');
  await inBoard(host, root => root.querySelector('[aria-controls="rtrBox"]').click());
  const size = await inBoard(host, root => { const b = root.getElementById('rtrRestartAsk').getBoundingClientRect(); const box = root.getElementById('rtrBox').getBoundingClientRect(); return {h: b.height, inside: b.left >= box.left - 1 && b.right <= box.right + 1}; });
  expect(size.h).toBeGreaterThanOrEqual(44);
  expect(size.inside, info.project.name).toBe(true);
  // First tap only asks. Nothing is sent, and Cancel puts the button back.
  await inBoard(host, root => root.getElementById('rtrRestartAsk').click());
  await expect.poll(() => restartText(host)).toContain('Restart this router now? It drops for about 2 minutes');
  expect(seen).toEqual([]);
  await inBoard(host, root => root.getElementById('rtrRestartNo').click());
  await expect.poll(() => inBoard(host, root => !!root.getElementById('rtrRestartAsk'))).toBe(true);
  expect(seen).toEqual([]);
  // Second time through: Restart now sends exactly one request.
  await inBoard(host, root => root.getElementById('rtrRestartAsk').click());
  await expect.poll(() => inBoard(host, root => !!root.getElementById('rtrRestartGo'))).toBe(true);
  await inBoard(host, root => root.getElementById('rtrRestartGo').click());
  await expect.poll(() => restartText(host)).toContain('Restart sent. The router drops for about 2 minutes');
  expect(seen).toEqual([{action: 'restart', unit: 'SPOTTER 002'}]);
  expect(await inBoard(host, root => !!root.getElementById('rtrRestartAsk'))).toBe(false);
});

test('a restart the server turns down says why and offers the button again', async ({page}) => {
  const host = await openRouterCard(page, {routers: [restartRouterRow()], unmatched: [], units: [], restartShopOnly: false});
  const seen = await restartServer(page, {status: 409, json: {ok: false, code: 'too_soon', message: 'This router was restarted at 9:14 PM by James Martin (Owner). Wait 30 minutes between restarts.'}});
  await expect.poll(() => inBoard(host, root => !!root.getElementById('rtrRestartAsk'))).toBe(true);
  await inBoard(host, root => root.getElementById('rtrRestartAsk').click());
  await expect.poll(() => inBoard(host, root => !!root.getElementById('rtrRestartGo'))).toBe(true);
  await inBoard(host, root => root.getElementById('rtrRestartGo').click());
  await expect.poll(() => restartText(host)).toContain('Wait 30 minutes between restarts.');
  expect(seen.length).toBe(1);
  expect(await inBoard(host, root => !!root.getElementById('rtrRestartAsk'))).toBe(true);
});

test('shop trial: a field unit\'s card has no Restart router, a shop unit\'s card does', async ({page}) => {
  // The server's default until the first restart is confirmed on a shop router.
  const shopRows = [...rows, unit('SPOTTER 003', {placement: 'SHOP', state: 'RED', online: 0, offline: 1, cameraList: [{name: 'SPOTTER 003 / Cam 1', status: 'offline', atSite: false}]})];
  const shopReport = {...report, units: shopRows, counts: countUnits(shopRows)};
  const {app} = await mountFleet(page, false, {cameraStatus: shopReport});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  await detailsServer(page, {routers: [restartRouterRow(), restartRouterRow({unit: 'SPOTTER 003', serial: 'RF6150003'})], unmatched: [], units: [], restartShopOnly: true});
  await page.route('**/functions/v1/cos-unit-camera-status', route => route.request().method() === 'OPTIONS'
    ? route.fulfill({status: 204, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}})
    : route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'}, json: shopReport}));
  await inBoard(host, root => root.getElementById('refresh').click());
  await refreshed(host);
  await openUnit(host, 'Spotter 002');
  await expect.poll(() => inBoard(host, root => root.getElementById('rtrBox')?.textContent || '')).toContain('Open router (:8080)');
  expect(await restartText(host)).toBe(null);
  // Find a unit reaches the shop unit; its card offers the restart.
  await inBoard(host, root => { root.getElementById('pclose')?.click(); const q = root.getElementById('q'); q.value = 'Spotter 003'; q.dispatchEvent(new Event('input', {bubbles: true})); });
  await openUnit(host, 'Spotter 003');
  await expect.poll(() => inBoard(host, root => root.getElementById('rtrBox')?.textContent || '')).toContain('Open router (:8080)');
  await expect.poll(() => restartText(host)).toContain('Restart router');
});
test('Restart router is not offered when COS cannot address the router', async ({page}) => {
  const host = await openRouterCard(page, {routers: [restartRouterRow({canRestart: undefined})], unmatched: [], units: [], restartShopOnly: false});
  expect(await restartText(host)).toBe(null);
});
test('an offline router has no Restart router button', async ({page}) => {
  const {app} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  await detailsServer(page, {routers: [restartRouterRow({status: 'offline'})], unmatched: [], units: [], restartShopOnly: false});
  await page.route('**/functions/v1/cos-unit-camera-status', route => route.request().method() === 'OPTIONS'
    ? route.fulfill({status: 204, headers: {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}})
    : route.fulfill({status: 200, headers: {'access-control-allow-origin': '*'}, json: report}));
  await inBoard(host, root => root.getElementById('refresh').click());
  await refreshed(host);
  await openUnit(host, 'Spotter 002');
  await expect.poll(() => inBoard(host, root => root.getElementById('rtrBox')?.querySelector('.cst')?.textContent || '')).toBe('Offline');
  expect(await restartText(host)).toBe(null);
});

test('a router whose link is in doubt says so on the card and offers no restart', async ({page}) => {
  const host = await openRouterCard(page, {routers: [restartRouterRow({linkDoubt: 'SPOTTER 224'})], unmatched: [], units: [], restartShopOnly: false}, 'Not confirmed');
  expect(await inBoard(host, root => !!root.querySelector('#rtrBox a.rbtn'))).toBe(false);
  expect(await inBoard(host, root => root.querySelector('.diag .chk').textContent)).toContain('Link in doubt');
  await expect.poll(() => inBoard(host, root => root.getElementById('rtrLinkDoubt')?.textContent || '')).toContain("matches the cameras on SPOTTER 224, not this unit's");
  expect(await restartText(host)).toBe(null);
});

test('a different tracker label uses the saved unit link on every part of the card', async ({page}) => {
  const host = await openRouterCard(page, {routers: [restartRouterRow()], unmatched: [], units: [],
    inventory: [{productId: '700002', unit: 'SPOTTER 002', label: 'Spotter 002HDC2', placement: 'FIELD'}]});
  expect(await inBoard(host, root => root.querySelector('#rtrBox').textContent)).toContain('A# 700002');
  expect(await inBoard(host, root => root.querySelector('.diag .chk').textContent)).toContain('InHand saysOK · Online');
});

test('a shared serial, a held Product ID and a missing link stay reviewable without router controls', async ({page}) => {
  for (const [routers, issue, why] of [
    [[restartRouterRow(), restartRouterRow({unit:'HELIOS 001'})], undefined, 'assigned more than once'],
    [[restartRouterRow()], 'Check the installed serial.', 'Check the installed serial.'],
    [[], 'No InHand serial linked.', 'No InHand serial linked.']
  ]) {
    const host = await openRouterCard(page, {routers, unmatched: [], units: [], restartShopOnly:false,
      inventory:[{productId:'700002', unit:'SPOTTER 002', label:'Spotter 002HDC2', placement:'FIELD',issue}]}, why);
    const result = await inBoard(host, root => {
      const box=root.getElementById('rtrBox');
      root.querySelector('.card-shortcuts [aria-controls="rtrBox"]').click();
      return {open:box.open, controls:!!box.querySelector('#rtrRestart, a.rbtn'), text:root.querySelector('.diag .chk').textContent};
    });
    expect(result.open).toBe(true);
    expect(result.controls).toBe(false);
    expect(result.text).toContain(why);
    expect(result.text).not.toContain('InHand saysOK');
    await page.unroute(DETAILS);
  }
});

const fieldRouter = (item, routers = [restartRouterRow()]) => ({
  inventory:[{productId:'700002', unit:'SPOTTER 002', label:'Spotter 002HDC2', placement:'FIELD', ...item}],
  routers, unmatched:[], units:[], restartShopOnly:false
});
const missingSerial = fieldRouter({issue:'No InHand serial linked. Confirm the router provider and serial.'}, []);
const openCheck = host => inBoard(host, root => root.querySelector('.card-shortcuts [aria-controls="rtrBox"]').click());
const check = host => inBoard(host, root => root.getElementById('rtrCheck').click());
const result = host => inBoard(host, root => root.getElementById('rtrCheckResult')?.textContent || '');
const hasControls = host => inBoard(host, root => !!root.querySelector('#rtrRestart, #rtrBox a.rbtn, #cardApps a[href*=":8080"]'));

test('Check & Fix checks the current A# again and explains an address conflict before showing a resolved link', async ({page}) => {
  const host = await openRouterCard(page, missingSerial, 'No InHand serial');
  await openCheck(host);
  const size=await inBoard(host,root=>{
    const button=root.getElementById('rtrCheck'), b=button.getBoundingClientRect(), box=root.getElementById('rtrBox').getBoundingClientRect();
    return {name:button.textContent,h:b.height,inside:b.left>=box.left && b.right<=box.right};
  });
  expect(size.name).toBe('Check & Fix');
  expect(size.h).toBeGreaterThanOrEqual(44);
  expect(size.inside).toBe(true);
  await page.unroute(DETAILS);
  let next=fieldRouter({},[restartRouterRow({linkDoubt:'SPOTTER 224'})]);
  const seen=await detailsServer(page,()=>({status:200,json:next}));
  // The original element and its replacement cannot queue a second read while the first is pending.
  await inBoard(host,root=>{root.getElementById('rtrCheck').click(); root.getElementById('rtrCheck').click();});
  await expect.poll(()=>result(host)).toContain('SPOTTER 224');
  expect(seen).toEqual([{action:'read'}]);
  expect(await hasControls(host)).toBe(false);
  expect(await inBoard(host,root=>root.querySelector('#rtrCheckResult span')?.textContent.length || 0)).toBeGreaterThan(12);
  next=fieldRouter({});
  await check(host);
  await expect.poll(()=>inBoard(host,root=>root.querySelector('#rtrBox summary .fl')?.textContent || '')).toContain('Connected');
  expect(await inBoard(host,root=>root.querySelector('.diag .chk').textContent)).toContain('InHand saysOK · Online');
  expect(await inBoard(host,root=>!!root.getElementById('diagRouterFix'))).toBe(false);
  expect(await hasControls(host)).toBe(true);
  expect(seen.filter(r=>r.action!=='trend')).toEqual([{action:'read'},{action:'read'}]);
});

test('Check & Fix rejects failed reads and a different A# and removes the previous result when access expires', async ({page}) => {
  const host = await openRouterCard(page, missingSerial, 'No InHand serial');
  await openCheck(host);
  await page.unroute(DETAILS);
  let answer={status:503,json:{error:'Unavailable'}};
  const seen=await detailsServer(page,()=>answer);
  await check(host);
  await expect.poll(()=>result(host)).toContain('Check incomplete');
  expect(await hasControls(host)).toBe(false);
  answer={status:200,json:fieldRouter({productId:'999999'})};
  await check(host);
  await expect.poll(()=>result(host)).toContain('Product ID changed');
  expect(await hasControls(host)).toBe(false);
  answer={status:403,json:{error:'Denied'}};
  await check(host);
  await expect.poll(()=>inBoard(host,root=>!!root.getElementById('rtrBox'))).toBe(false);
  expect(await inBoard(host,root=>!!root.getElementById('diagRouterFix'))).toBe(false);
  expect(await inBoard(host,root=>root.getElementById('panel').textContent)).not.toContain('RF6150001');
  expect(seen).toEqual([{action:'read'},{action:'read'},{action:'read'}]);
});

test('a camera without a saved unit link can check its exact Product ID while an unrelated same-label ID stays out', async ({page}) => {
  const data=fieldRouter({unit:undefined, issue:'No camera unit linked to this Product ID.'},[]);
  data.inventory.unshift({...data.inventory[0],productId:'777777',issue:'Unrelated hold'});
  const withPid={...report,units:rows.map(row=>row.unit==='SPOTTER 002' ? {...row,productId:'700002'} : row)};
  const host=await openRouterCard(page,data,'No camera unit linked',withPid);
  await openCheck(host);
  await check(host);
  await expect.poll(()=>result(host)).not.toBe('');
  const text=await inBoard(host,root=>root.getElementById('rtrBox').textContent);
  expect(text).toContain('700002');
  expect(text).not.toMatch(/777777|Unrelated hold|Check incomplete|Product ID changed/);
  expect(await hasControls(host)).toBe(false);
});

test('a confirmed non-InHand modem shows its own provider and next step on the card', async ({page}) => {
  const data=fieldRouter({issue:'Other router provider. Check its own status.',checks:{provider:'MoFi',cameras:1}},[]);
  const host=await openRouterCard(page,data,'MoFi');
  expect(await inBoard(host,root=>root.querySelector('.diag .chk').textContent)).toContain('ConnectivityMoFi');
  expect(await inBoard(host,root=>!!root.getElementById('diagRouterFix'))).toBe(false);
  expect(await inBoard(host,root=>root.querySelector('.card-shortcuts [aria-controls="rtrBox"]').textContent)).not.toContain('Check link');
  await openCheck(host);
  await check(host);
  await expect.poll(()=>result(host)).toContain('MoFi');
  expect(await hasControls(host)).toBe(false);
});

for (const entry of ['Fix router link in the diagnosis', 'Open InHand Routers']) {
test(entry+' takes the user straight to the exact A# without putting it in the URL', async ({page}) => {
  const data=structuredClone(missingSerial);
  data.inventory.unshift({...data.inventory[0],productId:'700001',unit:'HELIOS 001',label:'Helios 001'});
  const host=await openRouterCard(page,data,'No InHand serial');
  if(entry==='Open InHand Routers'){
    await openCheck(host);
    await check(host);
    await expect.poll(()=>result(host)).toContain('700002');
    await inBoard(host,root=>root.getElementById('rtrReview').click());
  }else{
    const button=await inBoard(host,root=>{
      const fix=root.querySelector('.diag .chk #diagRouterFix'), b=fix.getBoundingClientRect(), box=root.querySelector('.diag').getBoundingClientRect();
      return {name:fix.textContent,height:b.height,inside:b.left>=box.left && b.right<=box.right,routerOpen:root.getElementById('rtrBox').open};
    });
    expect(button).toMatchObject({name:'Fix router link',inside:true,routerOpen:false});
    expect(button.height).toBeGreaterThanOrEqual(44);
    await inBoard(host,root=>root.getElementById('diagRouterFix').click());
  }
  const current=page.frameLocator('iframe').locator('.router-check-current');
  await expect(current).toContainText('A#700002');
  await expect(current).not.toContainText('A#700001');
  expect(await page.locator('iframe').evaluate(el=>el.contentWindow.location.href)).not.toContain('700002');
});
}
