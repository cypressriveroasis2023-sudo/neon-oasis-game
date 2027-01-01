import {test, expect} from '@playwright/test';
import {mountFleet, field, fresh, units as fleetUnits} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
import {syntheticFootageDecoder} from './helpers/footage-decoder-fixture.mjs';

const unit = (name, extra = {}) => ({
  unit: name, placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN',
  cameras: 1, online: 1, offline: 0, unknown: 0, down: [], onlineInShop: false, publicIp: null, observedAt: fresh,
  cameraList: [{name: name + ' / Cam 1', status: 'online', atSite: true}], source: 'star4live', ...extra,
});
const units = [
  unit('HELIOS 001'),
  unit('SPOTTER 002', {state: 'RED', online: 0, offline: 1, site: 'Fixture depot', publicIp: '203.0.113.42', cameraList: [{name: 'SPOTTER 002 / Cam 1', status: 'offline', atSite: true}]}),
  unit('SPOTTER 003', {state: 'YELLOW', cameras: 2, offline: 1, cameraList: [{name: 'SPOTTER 003 / Cam 1', status: 'online', atSite: true}, {name: 'SPOTTER 003 / Cam 2', status: 'offline', atSite: true}]}),
  unit('SPOTTER 004', {state: 'UNKNOWN', online: 0, unknown: 1, observedAt: '2026-10-01T00:00:00Z', cameraList: [{name: 'SPOTTER 004 / Cam 1', status: 'offline', atSite: true}]}),
  unit('SNIPER 4-100', {placement: 'SHOP', site: null, state: 'RED', online: 0, offline: 1, source: 'ip_check', cameraList: [{name: 'SNIPER 4-100 / Cam 1', status: 'offline', atSite: true}]}),
];
const reportOf = (rows, extra = {}) => ({
  contract: 'COS_STAR_UNIT_STATUS_V1', units: rows, counts: countUnits(rows),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live', ...extra,
});
const report = reportOf(units);
const byProductId = (rows, ids) => rows.map(row => ids[row.unit] ? {...row, productId: ids[row.unit]} : row);
const commonIds = {'HELIOS 001':'1','SPOTTER 002':'2','SPOTTER 003':'3'};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REVISION = '11111111-2222-4333-8444-555555555555';

// The board draws inside a closed shadow root, so page-wide lookups elsewhere in COS never match it. These tests read it through the host's own handle.
const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) => (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);
// The older Fleet readout. It is read by its own markup because it may be folded away under the board.
const readout = app => app.locator(".cos-phone-landing p[aria-label='Camera units online, offline and unknown'] b");
const tiles = host => inBoard(host, root => Object.fromEntries([...root.querySelectorAll('.tile')].map(tile => [tile.querySelector('.lab').textContent, tile.querySelector('.num').textContent])));
const minis = host => inBoard(host, root => [...root.querySelectorAll('.mini')].map(mini => mini.textContent));
const panel = host => inBoard(host, root => root.getElementById('panel').textContent);
const fixButtons = host => inBoard(host, root => [...root.querySelectorAll('#panel .fixbtn')].map(button => button.textContent));
const toastText = host => inBoard(host, root => root.getElementById('toast').textContent);
const openUnit = async (host, name) => {
  expect(await inBoard(host, (root, wanted) => { const row = [...root.querySelectorAll('#list .row')].find(item => item.querySelector('.name').textContent === wanted); row?.click(); return Boolean(row); }, name)).toBe(true);
  await expect.poll(() => inBoard(host, root => root.getElementById('pname')?.textContent)).toBe(name);
};
const pressFix = async (host, label) => {
  expect(await inBoard(host, (root, wanted) => { const button = [...root.querySelectorAll('#panel .fixbtn, #panel button.lk')].find(item => item.textContent === wanted); const box = button?.closest('#cardSections > *');
    if (box?.hidden) root.querySelector('[aria-controls="'+box.id+'"]').click();
    button?.click(); return Boolean(button); }, label)).toBe(true);
};
const typeAndSave = async (host, id, value) => {
  await inBoard(host, (root, [field, text]) => { const input = root.getElementById(field); input.value = text; input.form.requestSubmit(); }, [id, value]);
};

/** A stand-in for the edit route: it records what was sent and answers the way the server does. */
async function editServer(page, start = units, flags = {}) {
  const server = {units: structuredClone(start), sent: [], fail: null, pinNote: null, reads: 0, checks: 0};
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const edit = (row, field, value, clear) => {
    const hand = {...(row.handEdits || {})};
    const provider = {placement: row.providerPlacement ?? row.placement, site: row.providerSite !== undefined ? row.providerSite : row.site, public_ip: row.providerPublicIp !== undefined ? row.providerPublicIp : row.publicIp};
    if (clear) delete hand[field];
    else hand[field] = {value, by: 'Fixture Owner', role: 'owner', at: fresh, reason: null, providerValue: provider[field] ?? null, providerAgrees: false};
    const placement = hand.placement?.value || provider.placement;
    return {
      ...row, handEdits: hand, placement, site: placement === 'FIELD' ? (hand.site?.value ?? provider.site) : null,
      publicIp: hand.public_ip?.value ?? provider.public_ip, onlineInShop: placement === 'SHOP' && row.online > 0,
      providerPlacement: provider.placement, providerSite: provider.site, providerPublicIp: provider.public_ip,
      ...(hand.name ? {displayName: hand.name.value} : {displayName: undefined}),
      address: placement === 'FIELD' ? (hand.address?.value ?? null) : null,
      ...(field === 'address' ? {addressRevision: REVISION, location: !clear && !server.pinNote ? {latitude: 29.76, longitude: -95.36, matchedAddress: null, source: 'hand'} : null} : {}),
    };
  };
  await page.route('**/functions/v1/cos-unit-camera-status', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = JSON.parse(route.request().postData() || '{}');
    if (body.path === '/api/unit-camera-status/check-now') server.checks++;
    if (body.path === '/api/unit-camera-status/link-a') {
      server.linked = [...(server.linked || []), body.body];
      server.units = server.units.map(row => row.unit === body.body.unitKey ? {...row, productId: body.body.productId} : row);
      return route.fulfill({status: 200, headers: cors, json: {...reportOf(server.units, flags), linked: {unit: body.body.unitKey, productId: body.body.productId, label: 'SNIPER 200', by: 'Fixture Owner', duplicate: false}}});
    }
    if (!(body.path && body.path.endsWith('/edit'))) { server.reads += 1; return route.fulfill({status: 200, headers: cors, json: reportOf(server.units, flags)}); }
    server.sent.push(body.body);
    if (server.fail) return route.fulfill({status: server.fail.status, headers: cors, json: {error: server.fail.error}});
    const clear = body.body.action === 'clear';
    server.units = server.units.map(row => row.unit === body.body.unitKey ? edit(row, body.body.field, body.body.value ?? null, clear) : row);
    return route.fulfill({status: 200, headers: cors, json: {...reportOf(server.units, flags), recorded: {
      unit: body.body.unitKey, field: body.body.field, action: body.body.action || 'set', value: body.body.value ?? null, by: 'Fixture Owner', role: 'owner', duplicate: false,
      ...(body.body.field === 'address' && !clear ? {pinned: !server.pinNote, pinNote: server.pinNote} : {}),
    }}});
  });
  return server;
}

async function phoneBoard(page, start = units, flags = {}) {
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(start, flags)});
  const server = await editServer(page, start, flags);
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  return {app, state, host, server};
}

test('Fleet opens on the board, counted by the shared count', async ({page}, info) => {
  const phone = info.project.name === 'mobile-390';
  const {app, state} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  expect(await minis(host)).toEqual(['1in the shop', '0online in shop']);
  // The board's five tabs, as on the board itself.
  expect(await inBoard(host, root => [...root.querySelectorAll('.tab')].filter(tab => !tab.hidden).map(tab => tab.textContent))).toEqual(['Board', 'Sites', 'Map', 'Cameras', 'Tech check', 'Punch list', 'Changes']);
  // The board is the Fleet screen at every width. Nothing of the older screen is on it: not its view, not its
  // row of tabs, not its jump button, and no button to bring any of them back.
  const board = app.locator('.cos-board-landing');
  await expect(board).toHaveAttribute('data-board', 'on');
  await expect(app.locator('.cos-fleet-content')).toBeHidden();
  await expect(app.locator('.cos-fleet-map-jump')).toBeHidden();
  await expect(app.locator('nav.cos-fleet-tabs')).toBeHidden();
  await expect(app.getByRole('navigation', {name: 'Fleet dashboard views', exact: true})).toHaveCount(0);
  await expect(app.getByRole('region', {name: 'Phone technician landing'})).toHaveCount(0);
  await expect(board.locator('button')).toHaveCount(0);
  await expect(app.getByText('older Fleet', {exact: false})).toHaveCount(0);
  const box = await board.boundingBox();
  if (phone) {
    // On a phone it runs edge to edge, and the frame Fleet draws round its screen is gone with the rest.
    expect(Math.round(box.x)).toBe(0);
    expect(Math.round(box.width)).toBe(390);
    expect(await app.locator('.cos-fleet-dashboard').evaluate(element => getComputedStyle(element).borderTopColor)).toBe('rgba(0, 0, 0, 0)');
  }
  // The older screen's count is still kept underneath, out of sight, and it is the same count: Up is online, Down plus Camera issues is offline.
  await expect(readout(app)).toHaveText(['1', '2', '1']);
  // It opens on what is down. A shop unit is never listed as down.
  expect(await inBoard(host, root => [root.getElementById('count').textContent, ...[...root.querySelectorAll('#list .row .name')].map(name => name.textContent)])).toEqual(['1 field unit down', 'Spotter 002']);
  // An offline check is not a connection. The row says so, and names the offline reading apart from it.
  expect(await inBoard(host, root => root.querySelector('#list .row .seen').textContent)).toBe('Last seen: never recorded');
  expect(await inBoard(host, root => root.querySelector('#list .row .read').textContent)).toBe('Last reading (offline) Tue 10/6 12:55 PM CT');
  expect(await inBoard(host, root => {
    const row = root.querySelector('#list .row');
    const seen = row.querySelector('.seen');
    const read = row.querySelector('.read');
    return row.scrollWidth <= row.clientWidth + 2 && seen.scrollWidth <= seen.clientWidth + 2 && read.scrollWidth <= read.clientWidth + 2;
  })).toBe(true);
  expect(await inBoard(host, root => {
    const ip = root.querySelector('#list .row .saved-unit-ip');
    return [ip.querySelector('span').textContent, ip.querySelector('code').textContent, ip.scrollWidth <= ip.clientWidth + 1];
  })).toEqual(['Saved IP', '203.0.113.42', true]);
  // A unit page: diagnosis, cameras, and the matching full saved IP.
  await openUnit(host, 'Spotter 002');
  const sheet = await panel(host);
  expect(await inBoard(host, root => root.getElementById('sheet').classList.contains('open'))).toBe(true);
  expect(sheet).toContain('Star4Live: 0 of 1 online, 1 offline');
  expect(sheet).toContain('never recorded');
  expect(sheet).toContain('Last reading (offline) Tue 10/6 12:55 PM CT');
  expect(sheet).not.toContain('via COS check');
  expect(sheet).toContain('SPOTTER 002 / Cam 1');
  // James, 3 Dec 2026: the card shows the full IP to him and IT.
  expect(sheet).toContain('Unit IP203.0.113.42');
  expect(sheet).not.toContain('ending .42');
  await inBoard(host, root => root.querySelector('#panel .close').click());
  expect(await inBoard(host, root => root.getElementById('sheet').classList.contains('open'))).toBe(false);
  // Unknown is its own tile, never Down.
  await inBoard(host, root => root.querySelector('.tile.t-issues').click());
  expect(await inBoard(host, root => root.querySelector('#list .row .seen').textContent)).toBe('Last seen: never recorded');
  expect(await inBoard(host, root => root.querySelector('#list .row .read'))).toBeNull();
  await inBoard(host, root => root.querySelector('.tile.t-unknown').click());
  expect(await inBoard(host, root => [...root.querySelectorAll('#list .row .name')].map(name => name.textContent))).toEqual(['Spotter 004']);
  expect(await inBoard(host, root => root.querySelector('#list .row .seen'))).toBeNull();
  // Nothing of the board is reachable by a page-wide lookup, so the rest of COS is found exactly as before.
  await expect(app.getByRole('button', {name: 'Refresh', exact: true})).toHaveCount(0);
  await expect(app.getByText('Camera issues', {exact: true})).toHaveCount(0);
  expect(await host.evaluate(element => element.shadowRoot)).toBeNull();
  expect(state.errors).toEqual([]);
});

for (const it of [false, true]) test('Camera Health opens on the same board, for ' + (it ? 'an IT tech' : 'the owner'), async ({page}) => {
  // Camera Health is the other way into this screen. It used to open the older Fleet health view.
  const {app, state} = await mountFleet(page, it, {hash: '#camera-health', cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  await expect(app.locator('.cos-board-landing')).toHaveAttribute('data-board', 'on');
  await expect(app.locator('.cos-fleet-content')).toBeHidden();
  await expect(app.locator('nav.cos-fleet-tabs')).toBeHidden();
  await expect(app.getByRole('navigation', {name: 'Fleet dashboard views', exact: true})).toHaveCount(0);
  await expect(app.locator('.cos-board-landing button')).toHaveCount(0);
  expect(state.errors).toEqual([]);
});

/* James, 12 Dec 2026: "Helios 004" typed into Find a unit answered "0 field units down · None right now", because the
   box only narrowed the list that was open and the board opens on the down list. */
test('Find a unit looks through every unit on the board, whichever count is open, and clearing it goes back', async ({page}) => {
  const {app} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  const find = text => inBoard(host, (root, value) => { const box = root.getElementById('q'); box.value = value; box.dispatchEvent(new Event('input', {bubbles: true})); }, text);
  const shown = () => inBoard(host, root => [root.getElementById('count').textContent, ...[...root.querySelectorAll('#list .row .name')].map(name => name.textContent), ...[...root.querySelectorAll('#list .empty')].map(empty => empty.textContent)]);
  expect(await shown()).toEqual(['1 field unit down', 'Spotter 002']);
  // An Up unit is found from the down list.
  await find('helios 001');
  expect(await shown()).toEqual(['1 unit matching “helios 001”', 'Helios 001']);
  // So is a unit in the shop.
  await find('SNIPER 4');
  expect(await shown()).toEqual(['1 unit matching “SNIPER 4”', 'Sniper 4-100']);
  // A site name finds every unit there, down ones first.
  await find('fixture');
  expect((await shown())[0]).toBe('4 units matching “fixture”');
  expect((await shown())[1]).toBe('Spotter 002');
  // The tiles do not move while searching: a search narrows the list, never the counts.
  expect(await tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  // A family chip still narrows the search, and says so when that is why nothing matched.
  await inBoard(host, root => [...root.querySelectorAll('#fam .chip')].find(chip => chip.textContent === 'Recon II').click());
  expect(await shown()).toEqual(['0 units matching “fixture” · Recon II', 'Nothing matches in Recon II. Tap All to look through every unit.']);
  await inBoard(host, root => [...root.querySelectorAll('#fam .chip')].find(chip => chip.textContent === 'All').click());
  await find('no such unit');
  expect(await shown()).toEqual(['0 units matching “no such unit”', 'Nothing matches. Check the spelling, or try the unit number alone.']);
  // Clearing the box puts back the list that was open.
  await find('');
  expect(await shown()).toEqual(['1 field unit down', 'Spotter 002']);
});

test('Refresh on the board reads the camera feed again and Fleet follows', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const {app, state, host, server} = await phoneBoard(page);
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  // Spotter 002 comes back before the next read.
  server.units = server.units.map(row => row.unit === 'SPOTTER 002' ? unit('SPOTTER 002', {observedAt: '2026-10-06T17:58:00Z'}) : row);
  const mapReads = () => state.calls.filter(call => call.path === '/api/field-map').length, before = mapReads();
  await inBoard(host, root => root.getElementById('refresh').click());
  await expect.poll(() => tiles(host)).toEqual({Down: '0', 'Camera Issues': '1', Unknown: '1', Up: '2'});
  // The mHelp list (the Fleet map) is read again too, so an open phone never keeps an old mHelp copy (James, 28 Nov).
  await expect.poll(mapReads).toBeGreaterThan(before);
  await expect(readout(app)).toHaveText(['2', '1', '1']);
  await expect.poll(() => toastText(host)).toContain('New reading: Star4Live');
  // The message sits above COS's bottom bar, never on top of it.
  // 31 Dec 2026: the Owner has no bar across the bottom any more (the tray is across the top), so the message only has to
  // be inside the screen. A shell that still shows the bar keeps the old rule.
  const bar = await app.locator('.operations-bottom-nav:visible').count() ? await app.locator('.operations-bottom-nav').boundingBox() : null;
  if (bar) expect(bar.height).toBeGreaterThan(40);
  const said = await inBoard(host, root => { const box = root.getElementById('toast').getBoundingClientRect(); return {shown: root.getElementById('toast').classList.contains('show'), bottom: box.bottom}; });
  expect(said.shown).toBe(true);
  expect(said.bottom).toBeLessThanOrEqual(bar ? bar.y - 8 : page.viewportSize().height - 8);
  // Asked again before Star4Live has been read again, it says so. It does not call the same reading new.
  await inBoard(host, root => root.getElementById('refresh').click());
  await expect.poll(() => toastText(host)).toMatch(/^No newer Star4Live reading yet\. Last read .+\.$/);
  await expect.poll(() => tiles(host)).toEqual({Down: '0', 'Camera Issues': '1', Unknown: '1', Up: '2'});
  expect(server.sent).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('Fleet Refresh shows the saved feed before the check responds, shares the active run and follows changes', async ({page}) => {
  const {app, state} = await mountFleet(page, false, {cameraStatus: report, advancingClock: true});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => tiles(host)).toMatchObject({Down: '1'});
  const server = await editServer(page);
  let grant;
  const gate = new Promise(resolve => { grant = resolve; });
  let checks = 0;
  await page.route('**/functions/v1/cos-unit-camera-status', async route => {
    if (route.request().method() === 'OPTIONS' || route.request().postDataJSON().path !== '/api/unit-camera-status/check-now') return route.fallback();
    checks++;
    await gate;
    return route.fulfill({headers: {'access-control-allow-origin': '*'}, json: {
      contract: 'COS_CHECK_NOW_STARTED_V1', started: true, reason: 'started', waitSeconds: 75,
    }});
  });
  const click = () => inBoard(host, root => root.getElementById('refresh').click());
  server.units = units.map(row => row.unit === 'SPOTTER 002' ? unit(row.unit) : row);
  await click();
  await expect.poll(() => checks).toBe(1);
  await expect.poll(() => tiles(host)).toMatchObject({Down: '0', Up: '2'});
  grant();
  await expect.poll(() => toastText(host)).toContain('running in the background');
  const before = server.reads;
  await click();
  await expect.poll(() => server.reads).toBeGreaterThan(before);
  await expect.poll(() => inBoard(host, root => root.getElementById('refresh').disabled)).toBe(false);
  server.units = units;
  await page.clock.fastForward(16000);
  await expect.poll(() => tiles(host)).toMatchObject({Down: '1', Up: '1'});
  server.units = units.map(row => row.unit === 'SPOTTER 002' ? unit(row.unit) : row);
  await page.clock.fastForward(61000);
  await expect.poll(() => tiles(host)).toMatchObject({Down: '0', Up: '2'});
  expect(checks).toBe(1);
  expect(state.errors).toEqual([]);
});

for (const it of [false, true]) test((it ? 'IT' : 'Owner') + ' sees saved Fleet status update each minute without opening a card or starting checks', async ({page}) => {
  const {app, state} = await mountFleet(page, it, {cameraStatus: report, advancingClock: true});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => tiles(host)).toMatchObject({Down: '1'});
  const server = await editServer(page);
  const actions = [];
  await page.route(/\/functions\/v1\/cos-camera-(recheck|wall)\b/, route => {
    const headers = {'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST,OPTIONS', 'access-control-allow-headers': '*'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    actions.push(route.request().postDataJSON().action);
    return route.fulfill({headers, json: {cameras: []}});
  });
  await page.clock.fastForward(5000);
  actions.length = 0;
  server.units = units.map(row => row.unit === 'SPOTTER 002' ? unit(row.unit) : row);
  await page.clock.fastForward(60000);
  await expect.poll(() => tiles(host)).toMatchObject({Down: '0', Up: '2'});
  await expect.poll(() => actions).toEqual(['read']);
  const reads = server.reads;
  await inBoard(host, root => { Object.defineProperty(root.ownerDocument, 'visibilityState', {value: 'hidden', configurable: true}); });
  await page.clock.fastForward(60000);
  expect(server.reads).toBe(reads);
  expect(actions).toEqual(['read']);
  await inBoard(host, root => {
    delete root.ownerDocument.visibilityState;
    root.ownerDocument.dispatchEvent(new Event('visibilitychange'));
    root.ownerDocument.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => actions).toEqual(['read', 'read']);
  await expect.poll(() => server.reads).toBe(reads + 1);
  expect(server.checks).toBe(0);
  expect(server.sent).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('the board has one count: mHelp once its list has loaded, with no other way of counting to pick', async ({page}) => {
  // A device that had picked the camera-systems count does not keep it.
  await page.addInitScript(() => { try { localStorage.setItem('cos-count-mode', 'feeds'); } catch {} });
  const record = (id, unitNumber, category, placement, customer) => ({recordId: 'mhelp_product:' + id, productId: String(id), unitNumber, category, placement, uploadLifecycle: 'UNFLAGGED', customer});
  const value = structuredClone(field);
  value.uploadInventory = {
    contract: 'COS_MHELP_UPLOAD_INVENTORY_V1', source: 'mhelpdesk_api', countBasis: 'mhelp_product_records_not_unique_physical_units', sourceSha256: 'a'.repeat(64), receivedAt: fresh, lastApiReadAt: fresh,
    // mHelp has Spotter 002 back in the shop and lists a Spotter 009 the camera systems do not see. It lists neither Spotter 004 nor the Sniper.
    records: [record(1, 'Helios 001', 'Helios Solar Tower', 'FIELD', 'Fixture Homes'), record(2, 'Spotter 002', 'Spotter', 'SHOP', 'Shop'), record(3, 'Spotter 003', 'Spotter', 'FIELD', 'Fixture Homes: Lot 3'), record(9, 'Spotter 009', 'Spotter', 'FIELD', 'Fixture Homes: Lot 9')],
    summary: {totalRecords: 4, fieldRecords: 3, shopRecords: 1, unflaggedFieldRecords: 3, doNotUseRecords: 0, missingRecords: 0},
  };
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(byProductId(units, commonIds)), field: value});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  // The count is mHelp's: the unit mHelp has in the shop is not down, the one only mHelp lists is counted, and the two it does not list are set aside.
  await expect.poll(() => tiles(host)).toEqual({Down: '0', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  expect(await minis(host)).toEqual(['1in the shop', '0online in shop', '2identity held']);
  await inBoard(host, root=>root.querySelector('#shoprow .mini').click());
  await openUnit(host, 'Spotter 002');
  expect(await panel(host)).toContain('Shop · per mHelp');
  expect(await inBoard(host, root=>root.querySelector('#panel .tool.t-ck').disabled)).toBe(true);
  await inBoard(host, root=>root.querySelector('#panel .close').click());
  const chrome = await inBoard(host, root => ({
    duplicateTitle: Boolean(root.querySelector('.top .logo')),
    refresh: root.getElementById('refresh').textContent,
    detailsHidden: root.getElementById('modeRow').hidden,
    read: root.getElementById('asofSub').textContent,
    staleGuidance: root.getElementById('modeRow').textContent,
  }));
  expect(chrome).toMatchObject({duplicateTitle:false, refresh:'Refresh', detailsHidden:true, read:/mHelp read .+/, staleGuidance:''});
  // There is nothing to pick, here or on the TV board, and the old choice is forgotten.
  expect(await inBoard(host, root => [root.querySelectorAll('#modeRow button').length, root.getElementById('tvMode'), root.getElementById('cosb').textContent.includes('Camera systems')])).toEqual([0, null, false]);
  expect(await app.locator('body').evaluate(() => localStorage.getItem('cos-count-mode'))).toBeNull();
  expect(state.errors).toEqual([]);
});

test('until the mHelp list has loaded the board marks its count as not the official one', async ({page}) => {
  // James read the board twice within a minute and got two different counts, because the first read came before
  // the mHelp list arrived. Both were honest: without mHelp the board counts the camera records COS holds, a
  // different set of units. That count still shows, because a board with no numbers is worse, but it is marked
  // so it cannot be taken for the official one. A sentence above the tiles did not do that; this does.
  const {host, state} = await phoneBoard(page);
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  expect(await inBoard(host, root => [root.getElementById('modeRow').hidden, root.getElementById('modeRow').textContent])).toEqual([true, '']);
  expect(await minis(host)).toEqual(['1in the shop', '0online in shop']);
  // The mark sits with the numbers: the block carries it, and the caveat is inside the counts, not above them.
  expect(await inBoard(host, root => [
    root.getElementById('kpi').classList.contains('prov'),
    root.getElementById('provNote').hidden,
    root.getElementById('provNote').textContent,
  ])).toEqual([true, false, 'Not the official count. These are what the camera systems can see, until mHelp has loaded.']);
  expect(state.errors).toEqual([]);
});

test('what is fixed by hand is off the punch list and stays off', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const record = (id, unitNumber, category, placement, customer) => ({recordId: 'mhelp_product:' + id, productId: String(id), unitNumber, category, placement, uploadLifecycle: 'UNFLAGGED', customer});
  const value = structuredClone(field);
  value.uploadInventory = {
    contract: 'COS_MHELP_UPLOAD_INVENTORY_V1', source: 'mhelpdesk_api', countBasis: 'mhelp_product_records_not_unique_physical_units', sourceSha256: 'a'.repeat(64), receivedAt: fresh, lastApiReadAt: fresh,
    // mHelp has both Spotters in the field. Star4Live has Spotter 002 in the shop; a person moved Spotter 003 to the shop by hand.
    records: [record(1, 'Helios 001', 'Helios Solar Tower', 'FIELD', 'Fixture Homes'), record(2, 'Spotter 002', 'Spotter', 'FIELD', 'Fixture Homes: Lot 2'), record(3, 'Spotter 003', 'Spotter', 'FIELD', 'Fixture Homes: Lot 3')],
    summary: {totalRecords: 3, fieldRecords: 3, shopRecords: 0, unflaggedFieldRecords: 3, doNotUseRecords: 0, missingRecords: 0},
  };
  const byHand = {placement: {value: 'SHOP', by: 'Fixture Owner', role: 'owner', at: fresh, reason: null, providerValue: 'FIELD', providerAgrees: false}};
  const rows = [
    units[0],
    {...units[1], placement: 'SHOP', site: null},
    {...units[2], placement: 'SHOP', site: null, providerPlacement: 'FIELD', providerSite: 'Fixture yard', providerPublicIp: null, handEdits: byHand},
  ];
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(byProductId(rows, commonIds)), field: value});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  // mHelp wins over Star4Live for Spotter 002, so it is in the field and down. The hand fix wins for Spotter 003, so it is in the shop.
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '0', Unknown: '0', Up: '1'});
  expect(await minis(host)).toEqual(['1in the shop', '1online in shop', '0identity held']);
  // A tile and the list under it can never disagree. Picking a family none of
  // these units belongs to empties the list, so every tile reads zero too. The
  // tiles used to count every unit whatever the chips said, which is how the
  // board came to show "1 online in shop" over a list that said nothing matches.
  await inBoard(host, root => [...root.querySelectorAll('#fam .chip')].find(chip => chip.textContent === 'Recon II').click());
  expect(await minis(host)).toEqual(['0in the shop', '0online in shop', '0identity held']);
  await expect.poll(() => tiles(host)).toEqual({Down: '0', 'Camera Issues': '0', Unknown: '0', Up: '0'});
  await inBoard(host, root => [...root.querySelectorAll('#fam .chip')].find(chip => chip.textContent === 'All').click());
  expect(await minis(host)).toEqual(['1in the shop', '1online in shop', '0identity held']);
  await inBoard(host, root => root.getElementById('tabPunch').click());
  const chips = () => inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].map(chip => chip.textContent));
  // Only the unit nobody has settled is open. The one set by hand is under its own heading, with what mHelp still says.
  // The Fix list (James, 3 Dec) comes first and opens by default; its own cards are tested in board-fix-list.test.mjs.
  await expect.poll(async () => (await chips()).slice(1)).toEqual(['Router problems · No data', 'Placed differently · 1', 'Field, no IP in COS · 0', 'Field, no camera feed · 0', 'Field feed, identity held · 0', 'Names differ · 0', 'Shop, no camera feed · 0', 'Shop feed, identity held · 0', 'Router far from site · No data', 'Fixed by hand · 1']);
  expect((await chips())[0]).toMatch(/^Fix list · \d+$/);
  await inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].find(chip => chip.textContent.startsWith('Placed differently')).click());
  expect(await inBoard(host, root => [root.querySelector('#punchTop .big').textContent, ...[...root.querySelectorAll('#punchList .prow .name')].map(name => name.textContent)])).toEqual(['1 place where the camera systems disagree with mHelp', 'Spotter 002']);
  await inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].find(chip => chip.textContent.startsWith('Fixed by hand')).click());
  expect(await inBoard(host, root => [root.getElementById('punchCount').textContent, ...[...root.querySelectorAll('#punchList .prow')].map(row => row.textContent)])).toEqual([
    'Set by hand in COS, so these are off the list and stay off. mHelp still shows them differently: make the same change there when you can.',
    'Spotter 003mHelp: Field at Fixture Homes: Lot 3COS, by hand: Shop']);
  expect(state.errors).toEqual([]);
});

test('a corrected IP is saved, and the save says that Up or Down still comes from Star4Live', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const {host, state, server} = await phoneBoard(page);
  await openUnit(host, 'Spotter 002');
  await pressFix(host, 'Correct IP');
  await typeAndSave(host, 'fixInput', '203.0.113.77');
  await expect.poll(() => server.sent.length).toBe(1);
  expect(server.sent[0]).toMatchObject({unitKey: 'SPOTTER 002', field: 'public_ip', value: '203.0.113.77'});
  await expect.poll(() => toastText(host)).toBe("Saved. Spotter 002 still shows Down: Up or Down comes from Star4Live's own reading of its cameras, so it clears when Star4Live sees them online.");
  // The unit is still down, and the corrected IP is kept on its card as a hand fix.
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  expect(await fixButtons(host)).toContain('Undo hand edits');
  expect(state.errors).toEqual([]);
});

test('a hand fix on the board is saved through the Camera status route and shows who made it', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const {app, state, host, server} = await phoneBoard(page);
  await openUnit(host, 'Spotter 002');
  // None of these fixture units has an A#, so Add A# is offered with the other record fixes (James, 25 Nov).
  await expect.poll(() => fixButtons(host)).toEqual(['Move to shop', 'Change site', 'Rename', 'Correct IP', 'Add A#']);
  // The diagnosis stays first. The panels follow the alphabetical tiles, including Fix record, Other apps and Router.
  const heads = await inBoard(host, root => [...root.querySelectorAll('#panel .box > h3, #panel details.fold > summary .ft')].map(head => head.textContent));
  expect(heads[0]).toBe("What's going on");
  expect(heads).toContain('Open in other apps');
  expect(heads).toContain('Fix the record');
  expect(heads.indexOf('Fix the record')).toBeLessThan(heads.indexOf('Open in other apps'));
  expect(await inBoard(host, root => root.getElementById('cardSections').hidden)).toBe(true);
  expect(await inBoard(host, root => root.querySelectorAll('#panel button.fixbtn, #panel .tools .tool').length)).toBeGreaterThan(0);
  expect(await inBoard(host, root => [...root.querySelectorAll('#panel button')].filter(b => /^Check this unit now/.test(b.textContent)).length)).toBeLessThan(2);
  await pressFix(host, 'Move to shop');
  // The save says what it did to the count, once the saved reading is on the board.
  await expect.poll(() => toastText(host)).toBe('Saved. The count changed: Down 1 to 0.');
  // Exactly what Camera status sends: the unit's own key, one field, a fresh request id, and nothing about who is asking.
  expect(server.sent).toHaveLength(1);
  expect(Object.keys(server.sent[0]).sort()).toEqual(['field', 'requestId', 'unitKey', 'value']);
  expect(server.sent[0]).toMatchObject({unitKey: 'SPOTTER 002', field: 'placement', value: 'SHOP'});
  expect(server.sent[0].requestId).toMatch(UUID);
  // A unit in the shop is never down, on the board and in the Fleet count alike.
  await expect.poll(() => tiles(host)).toEqual({Down: '0', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  expect(await minis(host)).toEqual(['2in the shop', '0online in shop']);
  await expect(readout(app)).toHaveText(['1', '1', '1']);
  // The unit page says it was set by hand, by whom, and offers the way back.
  const sheet = await panel(host);
  expect(sheet).toContain('Shop · set by hand');
  expect(sheet).toContain('Set by hand');
  expect(sheet).toContain('Fixture Owner set placement to “Shop”');
  await inBoard(host,root=>root.querySelector('[aria-controls="cardHistory"]').click());
  expect(await inBoard(host,root=>root.querySelector('#cardHistory .hist').checkVisibility())).toBe(true);
  expect(await fixButtons(host)).toEqual(['Move to field', 'Change site', 'Rename', 'Correct IP', 'Add A#', 'Undo hand edits']);
  // The Changes tab lists every hand fix in force.
  await inBoard(host, root => root.querySelector('#panel .close').click());
  await inBoard(host, root => root.getElementById('tabActivity').click());
  expect(await inBoard(host, root => [root.getElementById('actNote').textContent, ...[...root.querySelectorAll('#activity li')].map(item => item.textContent.replace(/[A-Z][a-z]{2} \d.*$/, '').trim())])).toEqual(['Every hand fix in force in COS, newest first.', 'Spotter 002: Fixture Owner set placement to “Shop”']);
  // Undo asks first, then clears exactly what was set by hand.
  await inBoard(host, root => root.getElementById('tabBoard').click());
  await inBoard(host, root => [...root.querySelectorAll('.mini')].find(mini => /in the shop/.test(mini.textContent)).click());
  await openUnit(host, 'Spotter 002');
  await pressFix(host, 'Undo hand edits');
  expect(server.sent).toHaveLength(1);
  expect(await panel(host)).toContain('This clears what was set by hand on Spotter 002: placement. The unit goes back to what Star4Live reports.');
  await pressFix(host, 'Clear them');
  await expect.poll(() => server.sent.length).toBe(2);
  expect(server.sent[1]).toMatchObject({unitKey: 'SPOTTER 002', field: 'placement', action: 'clear'});
  expect('value' in server.sent[1]).toBe(false);
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  await expect.poll(() => fixButtons(host)).toEqual(['Move to shop', 'Change site', 'Rename', 'Correct IP', 'Add A#']);
  expect(state.errors).toEqual([]);
});

test('moving a shop unit to a site sends the placement, then the site', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const {state, host, server} = await phoneBoard(page);
  await inBoard(host, root => [...root.querySelectorAll('.mini')].find(mini => /in the shop/.test(mini.textContent)).click());
  await openUnit(host, 'Sniper 4-100');
  // Every unit can have its IP put right by hand, an Avigilon unit included: COS checks it at that address.
  await expect.poll(() => fixButtons(host)).toEqual(['Move to field', 'Change site', 'Rename', 'Correct IP', 'Add A#']);
  await pressFix(host, 'Move to field');
  expect(await panel(host)).toContain('Which site is it on?');
  await typeAndSave(host, 'fixInput', 'Fixture yard 2');
  await expect.poll(() => server.sent.length).toBe(2);
  expect(server.sent.map(edit => [edit.unitKey, edit.field, edit.value])).toEqual([['SNIPER 4-100', 'placement', 'FIELD'], ['SNIPER 4-100', 'site', 'Fixture yard 2']]);
  expect(server.sent[0].requestId).not.toBe(server.sent[1].requestId);
  await expect.poll(() => minis(host)).toEqual(['0in the shop', '0online in shop']);
  const sheet = await panel(host);
  expect(sheet).toContain('Field · set by hand');
  expect(sheet).toContain('Fixture yard 2');
  // A rename keeps the unit's own key and can be taken back by leaving the name empty.
  await pressFix(host, 'Rename');
  await typeAndSave(host, 'fixInput', 'Sniper 4-100 East');
  await expect.poll(() => inBoard(host, root => root.getElementById('pname').textContent)).toBe('Sniper 4-100 East');
  expect(server.sent[2]).toMatchObject({unitKey: 'SNIPER 4-100', field: 'name', value: 'Sniper 4-100 East'});
  await pressFix(host, 'Rename');
  await typeAndSave(host, 'fixInput', '');
  await expect.poll(() => inBoard(host, root => root.getElementById('pname').textContent)).toBe('Sniper 4-100');
  expect(server.sent[3]).toMatchObject({unitKey: 'SNIPER 4-100', field: 'name', action: 'clear'});
  expect(state.errors).toEqual([]);
});

test('an address is saved as typed, against the revision it was read with, and says when it has no pin', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const start = units.map(row => row.unit === 'SPOTTER 002' ? {...row, address: '100 Old Road, Houston, TX 77001', addressRevision: REVISION, handEdits: {address: {value: '100 Old Road, Houston, TX 77001', by: 'Fixture IT', role: 'it', at: fresh, reason: null, providerValue: null, providerAgrees: false}}} : row);
  const {state, host, server} = await phoneBoard(page, start);
  await openUnit(host, 'Spotter 002');
  expect(await panel(host)).toContain('100 Old Road, Houston, TX 77001');
  expect(await panel(host)).toContain('This address was typed by hand in COS. COS could not place a pin for it, so it is not on the map.');
  await pressFix(host, 'Change the address');
  expect(await inBoard(host, root => root.getElementById('pinInput').value)).toBe('100 Old Road, Houston, TX 77001');
  server.pinNote = 'The address service found no single location.';
  await typeAndSave(host, 'pinInput', '  200 new rd   houston tx  ');
  await expect.poll(() => server.sent.length).toBe(1);
  expect(server.sent[0]).toMatchObject({unitKey: 'SPOTTER 002', field: 'address', value: '200 new rd   houston tx', expectedAddressRevision: REVISION});
  await expect.poll(() => toastText(host)).toBe('Saved. The address is saved without a pin: The address service found no single location.');
  expect(await panel(host)).toContain('200 new rd   houston tx');
  // A unit with no address typed yet sends a null revision, and a placed address becomes the unit's pin.
  await inBoard(host, root => root.querySelector('#panel .close').click());
  await inBoard(host, root => root.querySelector('.tile.t-issues').click());
  await openUnit(host, 'Spotter 003');
  server.pinNote = null;
  await pressFix(host, 'Set the address');
  await typeAndSave(host, 'pinInput', '300 Main St, Houston, TX 77002');
  await expect.poll(() => server.sent.length).toBe(2);
  expect(server.sent[1]).toMatchObject({unitKey: 'SPOTTER 003', field: 'address', value: '300 Main St, Houston, TX 77002', expectedAddressRevision: null});
  await expect.poll(() => panel(host)).toContain('Pin is from the address typed by hand in COS.');
  expect(state.errors).toEqual([]);
});

test('a save that cannot be confirmed stops hand fixes until the person refreshes', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const {state, host, server} = await phoneBoard(page);
  await openUnit(host, 'Spotter 002');
  await expect.poll(() => fixButtons(host)).toContain('Change site');
  server.fail = {status: 400, error: 'Use the Shop setting to put a unit in the shop; root is not a site name.'};
  await pressFix(host, 'Change site');
  await typeAndSave(host, 'fixInput', 'root');
  await expect.poll(() => toastText(host)).toBe('Not saved. Use the Shop setting to put a unit in the shop; root is not a site name. Tap Refresh before making another fix.');
  expect(server.sent).toHaveLength(1);
  // Nothing is sent again by itself, and nothing more can be sent until a fresh reading is on screen.
  await expect.poll(() => fixButtons(host)).toEqual([]);
  expect(await panel(host)).toContain('The last save could not be confirmed. Tap Refresh before making another fix.');
  expect(await inBoard(host, root => [...root.querySelectorAll('#panel button.lk')].map(button => button.textContent))).not.toContain('Set the address');
  server.fail = null;
  const reads = server.reads;
  await inBoard(host, root => root.getElementById('refresh').click());
  await expect.poll(() => fixButtons(host)).toEqual(['Move to shop', 'Change site', 'Rename', 'Correct IP', 'Add A#']);
  expect(server.reads).toBeGreaterThan(reads);
  expect(server.sent).toHaveLength(1);
  expect(state.errors).toEqual([]);
});

for (const [title, flags, says] of [
  ['saved hand fixes that could not be read', {handEditsRead: false}, 'The saved hand fixes could not be read, so a new one cannot be made safely. Tap Refresh to try again.'],
  ['a person who may not edit', {canEdit: false}, 'Hand fixes are for the Owner and IT.'],
]) test('the board only reads for ' + title, async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const {state, host, server} = await phoneBoard(page, units, flags);
  await openUnit(host, 'Spotter 002');
  await expect.poll(() => panel(host)).toContain(says);
  expect(await fixButtons(host)).toEqual([]);
  // What is left is looking, not changing.
  expect(await inBoard(host, root => [...root.querySelectorAll('#panel button.lk')].map(button => button.textContent))).toEqual(['Copy', 'Copy IP']);
  expect(server.sent).toEqual([]);
  // Read-only tools open without a Fix record tile or a write.
  expect(await inBoard(host, root => [...root.querySelectorAll('#cardTools > *')].map(tile => tile.firstChild.textContent))).toEqual(['Cameras', 'Details', 'Email a vendor', 'Email customer', 'Other apps', 'Router', 'Star4Live', 'Up and down', 'VCC', 'Web ports', 'Where it is']);
  await inBoard(host, root => { for (const button of root.querySelectorAll('#panel .card-shortcuts button')) button.click(); });
  expect(server.sent).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('the Tech check tab opens the Tech Check screen COS already has', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const {app, host} = await phoneBoard(page);
  await inBoard(host, root => root.getElementById('tabTech').click());
  await expect.poll(() => app.locator('body').evaluate(() => location.hash)).toBe('#tech-check');
  await expect(app.locator('.cos-board-host')).toHaveCount(0);
});

test('the Tech check tab hands an IT sign-in to its own tech checks', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const {app, host} = await phoneBoard(page);
  // An IT sign-in is the one whose manager read is refused. The board then sends the tab to the Tech Check app.
  await inBoard(host, root => root.getElementById('tabTech').click());
  await expect.poll(() => app.locator('body').evaluate(() => location.hash)).toBe('#tech-check');
});

test('a unit asked for from another screen that cannot be opened is explained above the board', async ({page}, info) => {
  const phone = info.project.name === 'mobile-390';
  const {app, state} = await mountFleet(page, false, {hash: '#fleet-dashboard?unitLabel=RANGER%20999', cameraStatus: report});
  const host = app.locator('.cos-board-host'), board = app.locator('.cos-board-landing');
  await expect(host).toBeVisible();
  // Fleet's own words for it, once, where they are seen: above the board.
  const notice = app.locator('.cos-board-notice'), below = app.locator(".cos-fleet-content>p.cos-fleet-message[role='status']");
  await expect(notice).toBeVisible();
  await expect(notice).toHaveText('This unit is not in the current inventory. Shop / ROOT and unresolved placement remain available through the placement filters.');
  await expect(below).toHaveText(await notice.textContent());
  await expect(below).toBeHidden();
  await expect(app.getByRole('status').filter({hasText: 'not in the current inventory'})).toHaveCount(1);
  const said = await notice.boundingBox(), drawn = await host.boundingBox();
  expect(said.y + said.height).toBeLessThanOrEqual(drawn.y + 1);
  // On a phone it spans the screen, as the board under it does.
  if (phone) { expect(Math.round(said.x)).toBe(0); expect(Math.round(said.width)).toBe(390); }
  // It is still only the board underneath, and the board is whole: every unit, not only the one asked for.
  await expect(board).toHaveAttribute('data-board', 'on');
  await expect(app.locator('.cos-fleet-content')).toBeHidden();
  await expect(app.locator('nav.cos-fleet-tabs')).toBeHidden();
  await expect(app.locator('.cos-fleet-drawer')).toHaveCount(0);
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  expect(state.errors).toEqual([]);
});

test('a unit opened from another screen shows in its own panel, and closing it leaves only the board', async ({page}) => {
  const {app, state} = await mountFleet(page, false, {hash: '#fleet-dashboard?unit=' + fleetUnits[1].id, cameraStatus: report});
  const host = app.locator('.cos-board-host'), board = app.locator('.cos-board-landing');
  await expect(app.locator('.cos-fleet-drawer>h2')).toHaveText('Spotter 1');
  await expect(host).toBeAttached();
  await expect(app.locator('.cos-board-notice')).toHaveCount(0);
  await app.getByRole('button', {name: 'Close unit details', exact: true}).click();
  await expect(app.locator('.cos-fleet-drawer')).toHaveCount(0);
  await expect(board).toHaveAttribute('data-board', 'on');
  await expect(host).toBeVisible();
  await expect(app.locator('.cos-fleet-content')).toBeHidden();
  await expect(app.locator('nav.cos-fleet-tabs')).toBeHidden();
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  expect(state.errors).toEqual([]);
});

// Holds the app's own read of the camera feed until the test lets it go, so the moment before it arrives can be looked at.
const holdFeed = page => page.addInitScript(() => {
  const real = window.fetch.bind(window);
  let release; const gate = new Promise(resolve => { release = resolve; });
  window.cosTestReleaseFeed = release;
  window.fetch = async (input, init) => { if (String(typeof input === 'string' ? input : input?.url).includes('cos-unit-camera-status')) await gate; return real(input, init); };
});
const shownBefore = page => page.addInitScript(() => { try { localStorage.setItem('cos.fleetBoard.shown', '1'); } catch {} });

test('a device that has shown the board opens straight to it, and the older screen never shows first', async ({page}) => {
  await shownBefore(page);
  await holdFeed(page);
  const {app, state} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host'), board = app.locator('.cos-board-landing');
  // The feed has not arrived. The board is already the screen, saying it is loading, and nothing of the older screen shows.
  await expect(host).toBeVisible();
  await expect(board).toHaveAttribute('data-board', 'on');
  expect(await inBoard(host, root => root.getElementById('asofMain').textContent)).toBe('Loading the camera reading…');
  expect(await inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(0);
  await expect(app.locator('.cos-fleet-content')).toBeHidden();
  await expect(app.locator('nav.cos-fleet-tabs')).toBeHidden();
  await expect(app.locator('.cos-board-notice')).toHaveCount(0);
  // The feed arrives, and the same screen fills in.
  await app.locator('body').evaluate(() => window.cosTestReleaseFeed());
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  await expect(board).toHaveAttribute('data-board', 'on');
  await expect(app.locator('.cos-fleet-content')).toBeHidden();
  expect(await app.locator('body').evaluate(() => localStorage.getItem('cos.fleetBoard.shown'))).toBe('1');
  expect(state.errors).toEqual([]);
});

test('the first time on a device, the older screen gives way once the board is on screen, and the device is remembered', async ({page}) => {
  await holdFeed(page);
  const {app, state} = await mountFleet(page, false, {cameraStatus: report});
  // Nothing says this device shows the board yet, so Fleet is as it was until there is a board to show.
  await expect(app.locator('.cos-fleet-content')).toBeVisible();
  await expect(app.locator('nav.cos-fleet-tabs')).toBeVisible();
  await expect(app.locator('.cos-board-landing')).toHaveCount(0);
  expect(await app.locator('body').evaluate(() => localStorage.getItem('cos.fleetBoard.shown'))).toBeNull();
  await app.locator('body').evaluate(() => window.cosTestReleaseFeed());
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  await expect(app.locator('.cos-fleet-content')).toBeHidden();
  await expect(app.locator('nav.cos-fleet-tabs')).toBeHidden();
  await expect.poll(() => app.locator('body').evaluate(() => localStorage.getItem('cos.fleetBoard.shown'))).toBe('1');
  expect(state.errors).toEqual([]);
});

test('when the board cannot load on a device that has shown it, Fleet says so above the older screen and can try again', async ({page}) => {
  await shownBefore(page);
  // No camera feed is served: the read fails.
  const {app, state} = await mountFleet(page);
  const notice = app.locator('.cos-board-notice');
  await expect(notice).toContainText('The board could not be loaded, so this is the older Fleet screen.');
  await expect(app.locator('.cos-board-landing')).toHaveAttribute('data-board', 'off');
  await expect(app.locator('.cos-board-host')).toHaveCount(0);
  // Fleet still opens: the older screen stands in, whole.
  await expect(app.locator('.cos-fleet-content')).toBeVisible();
  await expect(app.locator('nav.cos-fleet-tabs')).toBeVisible();
  // The device is no longer taken to show the board, so the next visit does not wait for it.
  expect(await app.locator('body').evaluate(() => localStorage.getItem('cos.fleetBoard.shown'))).toBeNull();
  // The feed comes back. Try again brings the board.
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  await page.route('**/functions/v1/cos-unit-camera-status', route => route.request().method() === 'OPTIONS' ? route.fulfill({status: 204, headers: cors}) : route.fulfill({status: 200, headers: cors, json: report}));
  await notice.getByRole('button', {name: 'Try again', exact: true}).click();
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  await expect(app.locator('.cos-board-landing')).toHaveAttribute('data-board', 'on');
  await expect(app.locator('.cos-fleet-content')).toBeHidden();
  await expect(app.locator('.cos-board-notice')).toHaveCount(0);
  await expect.poll(() => app.locator('body').evaluate(() => localStorage.getItem('cos.fleetBoard.shown'))).toBe('1');
  expect(state.errors).toEqual([]);
});

test('a device with the board switched off keeps the older Fleet screen', async ({page}) => {
  await page.addInitScript(() => { try { localStorage.setItem('cos.fleetBoard.off', '1'); } catch {} });
  const {app, state} = await mountFleet(page, false, {cameraStatus: report});
  await expect(app.locator('.cos-fleet-dashboard')).toHaveAttribute('data-shared-problem-count', /^\d+$/);
  await expect(readout(app)).toHaveText(['1', '2', '1']);
  await expect(app.locator('.cos-board-landing')).toHaveCount(0);
  await expect(app.locator('.cos-board-host')).toHaveCount(0);
  await expect(app.locator('.cos-fleet-content')).toBeVisible();
  await expect(app.locator('nav.cos-fleet-tabs')).toBeVisible();
  expect(state.errors).toEqual([]);
});

// Units with a place on the map: two towns far apart, one spot with a mix of states, one spot where both units are down.
const at = (latitude, longitude) => ({location: {latitude, longitude, matchedAddress: null, source: 'hand'}});
const down = name => ({state: 'RED', online: 0, offline: 1, cameraList: [{name: name + ' / Cam 1', status: 'offline', atSite: true}]});
const placed = [
  unit('SPOTTER 101', {...at(29.76, -95.37)}),
  unit('SPOTTER 102', {...at(29.76, -95.37)}),
  unit('SPOTTER 103', {...at(29.76, -95.37), ...down('SPOTTER 103')}),
  unit('SPOTTER 201', {...at(30.27, -97.74), ...down('SPOTTER 201')}),
  unit('SPOTTER 202', {...at(30.27, -97.74), ...down('SPOTTER 202')}),
  unit('SPOTTER 301', {...at(32.78, -96.80)}),
  unit('SPOTTER 401', {...at(27.80, -97.40)}),
];
const mapView = host => inBoard(host, root => {
  const svg = root.getElementById('mapSvg'), box = root.getElementById('mapWrap').getBoundingClientRect();
  const [, tx, ty, z] = /translate\(([-\d.]+),([-\d.]+)\) scale\(([\d.]+)\)/.exec(root.getElementById('mapBase').getAttribute('transform') || '') || [];
  return {x: box.x, y: box.y, w: box.width, h: box.height, tx: +tx, ty: +ty, z: +z, touch: svg.style.touchAction};
});
const MAP_W = 649.5, MAP_H = 660;   // the drawn map, in its own units
// The drawing covers its box on every side. No part of the box is ever left empty.
const covers = view => {
  expect(view.tx).toBeLessThanOrEqual(0.5);
  expect(view.ty).toBeLessThanOrEqual(0.5);
  expect(view.tx + MAP_W * view.z).toBeGreaterThanOrEqual(view.w - 0.5);
  expect(view.ty + MAP_H * view.z).toBeGreaterThanOrEqual(view.h - 0.5);
};

test('the map always fills its box and cannot be dragged out of it, and on a phone a swipe on the whole map scrolls the page', async ({page}, info) => {
  const phone = info.project.name === 'mobile-390';
  const {app, state} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => tiles(host)).toEqual({Down: '1', 'Camera Issues': '1', Unknown: '1', Up: '1'});
  await inBoard(host, root => root.getElementById('tabMap').click());
  const read = () => mapView(host);
  await expect.poll(async () => (await read()).z).toBeGreaterThan(0);
  const drag = async (dx, dy) => {
    await host.scrollIntoViewIfNeeded();
    const now = await read(), cx = now.x + now.w / 2, cy = now.y + now.h / 2;
    await page.mouse.move(cx, cy); await page.mouse.down();
    for (let step = 1; step <= 10; step++) await page.mouse.move(cx + dx * step / 10, cy + dy * step / 10);
    await page.mouse.up();
    await page.waitForTimeout(80);
    return read();
  };
  const start = await read();
  covers(start);
  // Dragged hard every way, it stays in its box.
  for (const [dx, dy] of [[0, -900], [0, 900], [-900, 0], [900, 0]]) covers(await drag(dx, dy));
  // Zoomed in there is more drawing than box, so a finger moves the map; it still cannot leave.
  await inBoard(host, root => { for (let press = 0; press < 3; press++) root.getElementById('zin').click(); });
  await expect.poll(async () => (await read()).z).toBeGreaterThan(start.z * 4);
  const close = await read();
  expect(MAP_H * close.z).toBeGreaterThan(close.h);
  expect(close.touch).toBe('none');
  for (const [dx, dy] of [[0, -2000], [0, 2000], [-2000, 0], [2000, 0]]) covers(await drag(dx, dy));
  // Zoomed all the way out the drawing still covers the box: it stops at the size that just fills it.
  await inBoard(host, root => { for (let press = 0; press < 12; press++) root.getElementById('zout').click(); });
  // The drawing is redrawn on the next frame, so wait for it to settle at its smallest size.
  await expect.poll(async () => { const view = await read(); return Math.min(MAP_W * view.z - view.w, MAP_H * view.z - view.h); }).toBeLessThan(0.6);
  const far = await read();
  covers(far);
  if (phone) {
    // On a phone the box has the drawing's own shape, so the whole drawing is in view and an up-or-down swipe is the page's to scroll.
    expect(Math.abs(far.h / far.w - MAP_H / MAP_W)).toBeLessThan(0.01);
    expect(MAP_H * far.z).toBeLessThanOrEqual(far.h + 0.6);
    await expect.poll(async () => (await read()).touch).toBe('pan-y');
  }
  expect(state.errors).toEqual([]);
});

test('on a phone the map opens on the whole drawing when the units are spread across it', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'The whole drawing fits the phone box; a desktop box is wider than the drawing.');
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(placed)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await inBoard(host, root => root.getElementById('tabMap').click());
  await expect.poll(async () => (await mapView(host)).z).toBeGreaterThan(0);
  // Fitting these units alone would zoom in by a hair and leave a drawing that eats every swipe. It opens on all of it instead.
  await expect.poll(async () => { const view = await mapView(host); return Math.abs(view.z - view.w / MAP_W); }).toBeLessThan(0.002);
  const view = await mapView(host);
  covers(view);
  expect(MAP_H * view.z).toBeLessThanOrEqual(view.h + 0.6);
  expect(view.touch).toBe('pan-y');
  expect(state.errors).toEqual([]);
});

test('a spot with units in more than one state is a ring with its own count of down units, never one red circle', async ({page}) => {
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(placed)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await inBoard(host, root => root.getElementById('tabMap').click());
  const pins = () => inBoard(host, root => [...root.querySelectorAll('#mapPins .pin')].map(pin => ({
    label: pin.getAttribute('aria-label'), ring: pin.querySelectorAll('.arc').length, mixed: Boolean(pin.querySelector('.mixbase')),
    total: pin.querySelector('text.mix')?.textContent ?? pin.querySelector('text:not(.badn)')?.textContent ?? '',
    down: pin.querySelector('text.badn')?.textContent ?? '', fill: pin.querySelector('circle:not(.ring):not(.mixbase):not(.arc):not(.bad)')?.getAttribute('fill') ?? '',
  })).sort((a, b) => a.label.localeCompare(b.label)));
  await expect.poll(async () => (await pins()).length).toBe(4);
  expect(await pins()).toEqual([
    // Both units here are down, so the circle is red and says two.
    {label: '2 units here: 2 Down', ring: 0, mixed: false, total: '2', down: '', fill: 'var(--down)'},
    // One of three is down. The ring shows the mix, the middle says three, and the red number says one.
    {label: '3 units here: 1 Down, 2 Up', ring: 2, mixed: true, total: '3', down: '1', fill: ''},
    {label: 'Spotter 301, Up', ring: 0, mixed: false, total: '', down: '', fill: 'var(--up)'},
    {label: 'Spotter 401, Up', ring: 0, mixed: false, total: '', down: '', fill: 'var(--up)'},
  ]);
  // The counts above the map are its key, each with the colour of its pins.
  expect(await inBoard(host, root => [...root.querySelectorAll('#mapChips .chip')].map(chip => [chip.textContent, chip.querySelector('.dot')?.className ?? '']))).toEqual([
    ['All 7', ''], ['Down 3', 'dot s-down'], ['Camera issues 0', 'dot s-issues'], ['Unknown 0', 'dot s-unknown'], ['Up 4', 'dot s-up'],
  ]);
  expect(await inBoard(host, root => root.getElementById('mapNote').textContent)).toContain('A ring is a mix, and its red number is how many are down.');
  // Asking for the down units alone leaves only them: the mixed spot becomes one red pin.
  await inBoard(host, root => [...root.querySelectorAll('#mapChips .chip')].find(chip => chip.textContent.startsWith('Down')).click());
  await expect.poll(async () => (await pins()).map(pin => pin.label)).toEqual(['2 units here: 2 Down', 'Spotter 103, Down']);
  expect(state.errors).toEqual([]);
});

test('on a desk the board is one screen: a slim bar, grouped counts, the list and the live map side by side, and a count tile filters both', async ({page}, info) => {
  const {app, host, state} = await phoneBoard(page, placed);
  const layout = () => inBoard(host, root => {
    const box = id => { const r = root.getElementById(id).getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom}; };
    return {wide: root.getElementById('cosb').classList.contains('wide'), side: !root.getElementById('boardSide').hidden, mapIn: root.getElementById('mapBlock').parentNode.id,
      main: box('boardList'), map: box('mapWrap'), board: box('cosb'), tall: innerHeight, across: innerWidth,
      tabsInBar: Boolean(root.querySelector('.tabs').closest('.top')), page: document.documentElement.scrollHeight,
      countTops: [...new Set([...root.querySelectorAll('.field-total, .tile, .mini')].map(item => Math.round(item.getBoundingClientRect().top)))].length,
      listScrolls: getComputedStyle(root.getElementById('boardList')).overflowY, rowTall: Math.round(root.querySelector('#list .row').getBoundingClientRect().height),
      shown: ['mapChips', 'mapNote', 'mapList'].filter(id => root.getElementById(id).getClientRects().length > 0),
      pins: [...root.querySelectorAll('#mapPins .pin')].map(pin => pin.getAttribute('aria-label')).sort()};
  });
  const tile = label => inBoard(host, (root, wanted) => [...root.querySelectorAll('.tile')].find(item => item.querySelector('.lab').textContent === wanted).click(), label);
  if (!(await layout()).wide) {
    // James: "I wish this would show me the map and all units online and offline in the field right when I log
    // in and go to the home page." There is no room beside the list on a phone or a small window, so the map
    // goes under the counts and above the list instead of a tab away. It is the same map moved, with its pins,
    // and the map tab's own filters and list stay off it there.
    await expect.poll(async () => (await layout()).pins.length).toBeGreaterThan(0);
    // 3 Dec 2026 (James, phone board): the down list comes right after the counts and the map after the list.
    expect(await layout()).toMatchObject({wide: false, side: false, mapIn: 'boardList', shown: [], tabsInBar: false});
    // Moved, not copied: one map in the document, after the list and before the other screens' links.
    expect(await inBoard(host, root => [
      root.querySelectorAll('#mapWrap').length,
      [...root.getElementById('boardMain').children].map(child => child.id),
      root.getElementById('mapBlock').nextElementSibling?.id,
      root.getElementById('modeRow').parentElement?.id,
      root.getElementById('inventoryBar').parentElement?.id,
    ])).toEqual([1, ['inventoryLine', 'kpi', 'boardList'], 'screensRow', 'inventoryLine', 'inventoryLine']);
    return;
  }
  await expect.poll(async () => (await layout()).pins.length).toBeGreaterThan(0);
  const first = await layout();
  expect(first).toMatchObject({wide: true, side: true, mapIn: 'boardSide', shown: []});
  // No frame and no page title. 31 Dec 2026: the Owner's menu is the tray across the top, so the board starts at the window's
  // left edge, right under the tray, and reaches the right edge. The page banner is left off on a desk: every line over the
  // board comes out of the map.
  await expect(app.locator('.company-utility-bar')).toBeHidden();
  await expect(app.locator('aside.operations-sidebar')).toBeHidden();
  await expect(app.locator('.crg-fleet-top')).toBeHidden();
  const above = await app.locator('.cos-tray').evaluate(element => element.getBoundingClientRect().bottom);
  expect(above).toBeLessThanOrEqual(76);
  expect(first.board.x).toBeLessThanOrEqual(1);
  expect(Math.abs(first.board.y - above)).toBeLessThanOrEqual(1);
  expect(Math.abs(first.board.right - first.across)).toBeLessThanOrEqual(1);
  // One screen: the board takes exactly the rest of the window and the page itself has nothing to scroll.
  expect(Math.abs(first.board.bottom - first.tall)).toBeLessThanOrEqual(1);
  expect(first.page).toBeLessThanOrEqual(first.tall + 1);
  // The tabs sit in the top bar. Camera readings and secondary inventory use separate rows.
  expect(first).toMatchObject({tabsInBar: true, countTops: 2});
  // Side by side: the list on the left with room of its own, the map beside it, all of the map on screen in its own shape.
  expect(first.main.right).toBeLessThanOrEqual(first.map.x);
  expect(first.main.w).toBeGreaterThanOrEqual(info.project.name === 'desktop-1440' ? 480 : 420);
  // 31 Dec 2026: the tray takes 70px of the window, so the map is that much shorter than when the board had the whole window.
  expect(first.map.h).toBeGreaterThanOrEqual(info.project.name === 'desktop-1440' ? 390 : 280);
  expect(first.map.bottom).toBeLessThanOrEqual(first.tall + 1);
  expect(Math.abs(first.map.w / first.map.h - 649.5 / 660)).toBeLessThan(0.02);
  // The list scrolls inside its own pane, which ends at the bottom of the window.
  // A down unit adds its last-seen line, and the offline reading under it. Both stay inside the row.
  expect(first.listScrolls).toBe('auto');
  expect(first.main.bottom).toBeLessThanOrEqual(first.tall + 1);
  expect(first.rowTall).toBeGreaterThan(50);
  // A down row also carries one line saying what it likely needs and what to bring (12 Dec 2026), so it is one line taller.
  expect(first.rowTall).toBeLessThanOrEqual(info.project.name === 'desktop-1440' ? 100 : 112);
  expect(await inBoard(host, root => {
    const row = root.querySelector('#list .row');
    const seen = row.querySelector('.seen');
    const read = row.querySelector('.read');
    const fits = node => node.scrollWidth <= node.clientWidth + 2;
    return seen.textContent === 'Last seen: never recorded' && read.textContent.startsWith('Last reading (offline) ') && fits(seen) && fits(read) && fits(row);
  })).toBe(true);
  // The board opens on what is down, and so does the map beside it.
  expect(first.pins).toEqual(['2 units here: 2 Down', 'Spotter 103, Down']);
  await tile('Up');
  await expect.poll(async () => (await layout()).pins).toEqual(['2 units here: 2 Up', 'Spotter 301, Up', 'Spotter 401, Up']);
  // A unit that is up has no last-seen line, so its row stays one line.
  expect((await layout()).rowTall).toBeLessThanOrEqual(info.project.name === 'desktop-1440' ? 50 : 56);
  // A second press keeps the exact same list and map filter active.
  await tile('Up');
  await expect.poll(async () => (await layout()).pins).toEqual(['2 units here: 2 Up', 'Spotter 301, Up', 'Spotter 401, Up']);
  // The Map tab still has the one map to itself, showing everything, with its own key.
  await tile('Down');
  await inBoard(host, root => root.getElementById('tabMap').click());
  await expect.poll(async () => (await layout()).mapIn).toBe('viewMap');
  const alone = await layout();
  expect(alone).toMatchObject({side: false, shown: ['mapChips', 'mapNote', 'mapList']});
  expect(alone.pins).toHaveLength(4);
  expect(alone.map.w).toBeGreaterThan(first.map.w);
  expect(await inBoard(host, root => root.querySelector('#mapChips .chip[aria-pressed="true"]').textContent)).toBe('All 7');
  // Back on the Board tab the map is beside the list again.
  await inBoard(host, root => root.getElementById('tabBoard').click());
  await expect.poll(async () => (await layout()).mapIn).toBe('boardSide');
  await expect.poll(async () => (await layout()).pins).toEqual(['2 units here: 2 Down', 'Spotter 103, Down']);
  // A unit opens in a panel at the side, with the board still in view behind it.
  await openUnit(host, 'Spotter 103');
  const drawer = await inBoard(host, root => { const r = root.getElementById('panel').getBoundingClientRect(); return {x: r.x, right: r.right, w: r.width}; });
  expect(drawer.x).toBeGreaterThan(first.board.x + first.board.w * 0.45);
  expect(Math.abs(drawer.right - first.across)).toBeLessThanOrEqual(1);
  expect(state.errors).toEqual([]);
});

test('with no camera feed Fleet shows as before', async ({page}) => {
  const {app, state} = await mountFleet(page);
  await expect(app.locator('.cos-fleet-dashboard')).toHaveAttribute('data-shared-problem-count', /^\d+$/);
  await expect(app.locator('.cos-board-landing')).toHaveCount(0);
  await expect(app.locator('.cos-board-host')).toHaveCount(0);
  expect(state.errors).toEqual([]);
});

test('the other COS screens open from the board, by the names IT sees', async ({page}) => {
  const {app} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const screens = root => [...root.querySelectorAll('#screensLinks button')].map(button => button.textContent);
  await expect.poll(() => inBoard(host, screens)).toEqual(['Camera Health', 'InHand Routers', 'Victron Power', '2027 Unit Tracker']);
  expect(await inBoard(host, root => root.getElementById('screensRow').hidden)).toBe(false);
  // The board says why COS's three counts differ, so nobody has to ask.
  expect(await inBoard(host, root => root.querySelector('.foot').textContent)).toContain('the mHelp equipment total, including stands and poles');
  await inBoard(host, root => { [...root.querySelectorAll('#screensLinks button')].find(button => button.textContent === 'Camera Health').click(); });
  await expect.poll(() => host.evaluate(element => element.ownerDocument.defaultView.location.hash)).toBe('#camera-health');
});

test('Send to IT stays Open on the card until someone closes it with a note', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  // James, 26 Nov: close the loop on Send to IT, so he can see IT acted on it.
  const id = '11111111-1111-4111-8111-111111111111';
  const open = {id, unitKey: 'SPOTTER 002', unitName: 'Spotter 002', result: 'Router offline', next: null, managerHelp: false, note: 'Router dark since morning', by: 'Fixture IT', at: fresh, closed: false};
  const {host, state} = await phoneBoard(page, units, {troubleshootReports: [open]});
  const sent = [];
  await page.route('**/functions/v1/cos-unit-camera-status', async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fallback();
    const envelope = JSON.parse(request.postData() || '{}');
    if (envelope.path !== '/api/unit-camera-status/troubleshoot-close') return route.fallback();
    sent.push(envelope.body);
    return route.fulfill({status: 200, headers: {'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'},
      json: {contract: 'COS_TROUBLESHOOT_CLOSED_V1', id, closedAt: fresh, by: 'Fixture Owner', duplicate: false, troubleshootReports: [{...open, closed: true, outcome: 'fixed', closedNote: 'Power cycled the router', closedBy: 'Fixture Owner', closedAt: fresh}]}});
  });
  await openUnit(host, 'Spotter 002');
  await expect.poll(() => panel(host)).toContain('Sent to IT · 1 open');
  await inBoard(host,root=>root.querySelector('[aria-controls="sentBox"]').click());
  expect(await inBoard(host,root=>root.getElementById('sentBox').checkVisibility())).toBe(true);
  // A note is required before it can be closed.
  await inBoard(host, root => [...root.querySelectorAll('#sentBox button')].find(b => b.textContent === 'Fixed').click());
  await expect.poll(() => toastText(host)).toContain('Say what was done');
  expect(sent).toEqual([]);
  await inBoard(host, root => { const i = root.querySelector('#sentBox input'); i.value = 'Power cycled the router'; i.dispatchEvent(new Event('input', {bubbles: true})); });
  await inBoard(host, root => [...root.querySelectorAll('#sentBox button')].find(b => b.textContent === 'Fixed').click());
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toEqual({id, outcome: 'fixed', note: 'Power cycled the router'});
  await expect.poll(() => panel(host)).toContain('Sent to IT · 0 open');
  expect(await panel(host)).toContain('Power cycled the router');
  expect(state.errors).toEqual([]);
});

test('Router swapped lists a unit still linked to its old router, and one tap moves it to the new one', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  // James, 25 Nov: Spotter 265 still pointed at its old, offline router while the new one was online in InHand.
  const record = (id, unitNumber, category, placement, customer) => ({recordId: 'mhelp_product:' + id, productId: String(id), unitNumber, category, placement, uploadLifecycle: 'UNFLAGGED', customer});
  const value = structuredClone(field);
  value.uploadInventory = {
    contract: 'COS_MHELP_UPLOAD_INVENTORY_V1', source: 'mhelpdesk_api', countBasis: 'mhelp_product_records_not_unique_physical_units', sourceSha256: 'e'.repeat(64), receivedAt: fresh, lastApiReadAt: fresh,
    records: [record(1, 'Helios 001', 'Helios Solar Tower', 'FIELD', 'Fixture Homes'), record(2, 'Spotter 002', 'Spotter', 'FIELD', 'Fixture Homes: Lot 2')],
    summary: {totalRecords: 2, fieldRecords: 2, shopRecords: 0, unflaggedFieldRecords: 2, doNotUseRecords: 0, missingRecords: 0},
  };
  const swap = {key: 'swap:rf3152533023860', unit: 'SPOTTER 002', routerId: 89, oldSerial: 'RF3022434424854', oldStatus: 'offline', oldLastOnline: fresh, newSerial: 'RF3152533023860', newName: 'Spotter 002 (Solar)', why: 'InHand lists "Spotter 002 (Solar)" online, linked to nothing.'};
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(byProductId(units, commonIds), {routerSwaps: [swap]}), field: value, skipInitialFieldCount: true});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const sent = [];
  await page.route('**/functions/v1/cos-unit-camera-status', async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fallback();
    const envelope = JSON.parse(request.postData() || '{}');
    if (envelope.path !== '/api/unit-camera-status/router-swap') return route.fallback();
    sent.push(envelope.body);
    return route.fulfill({status: 200, headers: {'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'},
      json: {...reportOf(byProductId(units, commonIds), {routerSwaps: []}), routerSwapped: {key: swap.key, unit: 'SPOTTER 002', newSerial: swap.newSerial, oldSerial: swap.oldSerial, by: 'Fixture Owner'}}});
  });
  await inBoard(host, root => root.getElementById('tabPunch').click());
  const chips = () => inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].map(chip => chip.textContent));
  await expect.poll(chips).toContain('Router swapped \u00b7 1');
  await inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].find(chip => chip.textContent.startsWith('Router swapped')).click());
  const shown = await inBoard(host, root => root.getElementById('viewPunch').textContent);
  expect(shown).toContain('old router, offline');
  expect(shown).toContain('Spotter 002 (Solar)');
  await inBoard(host, root => root.querySelector('#punchList .pdone').click());
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toEqual({key: 'swap:rf3152533023860'});
  await expect.poll(() => toastText(host)).toContain('SPOTTER 002 now uses its new router');
  await expect.poll(chips).not.toContain('Router swapped \u00b7 1');
  expect(state.errors).toEqual([]);
});

test('the morning list shows new and still-down field units with a likely cause, and leaves the shop out', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const record = (id, unitNumber, category, placement, customer) => ({recordId: 'mhelp_product:' + id, productId: String(id), unitNumber, category, placement, uploadLifecycle: 'UNFLAGGED', customer});
  const value = structuredClone(field);
  value.uploadInventory = {
    contract: 'COS_MHELP_UPLOAD_INVENTORY_V1', source: 'mhelpdesk_api', countBasis: 'mhelp_product_records_not_unique_physical_units', sourceSha256: 'd'.repeat(64), receivedAt: fresh, lastApiReadAt: fresh,
    records: [record(1, 'Helios 001', 'Helios Solar Tower', 'FIELD', 'Fixture Homes'), record(2, 'Spotter 002', 'Spotter', 'FIELD', 'Fixture Homes: Lot 2')],
    summary: {totalRecords: 2, fieldRecords: 2, shopRecords: 0, unflaggedFieldRecords: 2, doNotUseRecords: 0, missingRecords: 0},
  };
  const item = (unitKey, isNew, cause) => ({unitKey, new: isNew, down: 1, total: 2, downSince: fresh, cameras: [{name: unitKey + ' Cam 1', downSince: fresh}], router: {status: 'offline', carrier: 'AT&T', bars: '3'}, cause, sheetLine: unitKey + ': 1 of 2 cameras offline. Router offline. Likely power or signal.'});
  const overnight = {since: fresh, items: [item('HELIOS 001', true, 'The router is offline too: no power or no cell signal at the unit.'), item('SPOTTER 002', false, 'Check power and battery first.')]};
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(byProductId(units, commonIds), {overnight}), field: value, skipInitialFieldCount: true});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await inBoard(host, root => root.getElementById('tabPunch').click());
  const chips = () => inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].map(chip => chip.textContent));
  await expect.poll(chips).toContain('Morning list \u00b7 2');
  await inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].find(chip => chip.textContent.startsWith('Morning list')).click());
  const shown = await inBoard(host, root => root.getElementById('viewPunch').textContent);
  expect(shown).toContain('New since yesterday · 1');
  expect(shown).toContain('Still down · 1');
  // James, 27 Nov: Helios 016 read "check battery first" at 100%. Helios 001 reads 80% in Victron here, so its line says
  // it is not power; Spotter 002 has no Victron reading and keeps Tech Check's own line.
  expect(shown).toContain('Victron shows the battery at 80%, so it is not power');
  expect(shown).not.toContain('no power or no cell signal');
  expect(shown).toContain('Check power and battery first.');
  expect(shown).toContain('offline · AT&T · 3 bars');
  expect(await inBoard(host, root => [...root.querySelectorAll('#punchList .fixbtn')].map(b => b.textContent))).toEqual(['Copy for the IT sheet']);
  expect(state.errors).toEqual([]);
});

test('Moved in VCC lists camera records VCC disagrees with, and one tap fixes one', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  // James, 25 Nov: a camera moved from 253 to 265 in VCC stayed under 253 in COS. VCC is right about its own cameras.
  const record = (id, unitNumber, category, placement, customer) => ({recordId: 'mhelp_product:' + id, productId: String(id), unitNumber, category, placement, uploadLifecycle: 'UNFLAGGED', customer});
  const value = structuredClone(field);
  value.uploadInventory = {
    contract: 'COS_MHELP_UPLOAD_INVENTORY_V1', source: 'mhelpdesk_api', countBasis: 'mhelp_product_records_not_unique_physical_units', sourceSha256: 'c'.repeat(64), receivedAt: fresh, lastApiReadAt: fresh,
    records: [record(1, 'Helios 001', 'Helios Solar Tower', 'FIELD', 'Fixture Homes'), record(2, 'Spotter 002', 'Spotter', 'FIELD', 'Fixture Homes: Lot 2')],
    summary: {totalRecords: 2, fieldRecords: 2, shopRecords: 0, unflaggedFieldRecords: 2, doNotUseRecords: 0, missingRecords: 0},
  };
  const moved = {key: 'moved:sn-moved-1', kind: 'moved', cameraId: 7, serial: 'SN-MOVED-1', vccName: 'Spotter 002 CAM 4', cosName: 'Helios 001 Cam 2', fromUnit: 'HELIOS 001', toUnit: 'SPOTTER 002', canApply: true, why: 'VCC names this camera for SPOTTER 002. COS has it under HELIOS 001.'};
  const renamed = {key: 'moved:sn-ren', kind: 'moved', rename: true, cameraId: 8, serial: 'SN-REN', vccName: 'Spotter 002 CAM 4', cosName: 'Spotter 002 CAM 1', fromUnit: 'SPOTTER 002', toUnit: 'SPOTTER 002', canApply: true, why: 'VCC calls this camera Spotter 002 CAM 4. COS calls it Spotter 002 CAM 1.'};
  const shop = {key: 'new:sn-shop', kind: 'new', serial: 'SN-SHOP', vccName: 'Shop', toUnit: null, canApply: false, why: 'Its VCC name gives no unit.'};
  const vccMoves = {fresh: true, syncedAt: fresh, items: [moved, renamed, shop]};
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(byProductId(units, commonIds), {vccMoves}), field: value, skipInitialFieldCount: true});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const sent = [];
  await page.route('**/functions/v1/cos-unit-camera-status', async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fallback();
    const envelope = JSON.parse(request.postData() || '{}');
    if (envelope.path !== '/api/unit-camera-status/vcc-move') return route.fallback();
    sent.push(envelope.body);
    return route.fulfill({status: 200, headers: {'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'},
      json: {...reportOf(byProductId(units, commonIds), {vccMoves: {fresh: true, syncedAt: fresh, items: [renamed, shop]}}), vccMoved: {key: moved.key, kind: 'moved', unit: 'SPOTTER 002', name: 'Spotter 002 CAM 4', state: 'active', by: 'Fixture Owner'}}});
  });
  await inBoard(host, root => root.getElementById('tabPunch').click());
  const chips = () => inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].map(chip => chip.textContent));
  await expect.poll(chips).toContain('Moved in VCC \u00b7 3');
  await inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].find(chip => chip.textContent.startsWith('Moved in VCC')).click());
  const shown = await inBoard(host, root => root.getElementById('viewPunch').textContent);
  expect(shown).toContain('VCC names this camera for SPOTTER 002');
  expect(shown).toContain('Its VCC name gives no unit');
  // Only the item with one safe answer gets a button.
  expect(await inBoard(host, root => [...root.querySelectorAll('#punchList .pdone')].map(b => b.textContent))).toEqual(['Move in COS', "Use VCC's name"]);
  expect(shown).toContain('Camera number differs from VCC');
  await inBoard(host, root => root.querySelector('#punchList .pdone').click());
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toEqual({key: 'moved:sn-moved-1'});
  await expect.poll(() => toastText(host)).toContain('Spotter 002 CAM 4 is now on SPOTTER 002');
  await expect.poll(chips).toContain('Moved in VCC \u00b7 2');
  expect(state.errors).toEqual([]);
});

test('a field unit COS cannot check at all is a job on the punch list', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const record = (id, unitNumber, category, placement, customer) => ({recordId: 'mhelp_product:' + id, productId: String(id), unitNumber, category, placement, uploadLifecycle: 'UNFLAGGED', customer});
  const value = structuredClone(field);
  value.uploadInventory = {
    contract: 'COS_MHELP_UPLOAD_INVENTORY_V1', source: 'mhelpdesk_api', countBasis: 'mhelp_product_records_not_unique_physical_units', sourceSha256: 'b'.repeat(64), receivedAt: fresh, lastApiReadAt: fresh,
    records: [record(1, 'Helios 001', 'Helios Solar Tower', 'FIELD', 'Fixture Homes'), record(2, 'Spotter 002', 'Spotter', 'FIELD', 'Fixture Homes: Lot 2'),
      record(9, 'Sniper 401', 'Sniper 2', 'FIELD', 'Fixture Homes: Lot 9')],
    summary: {totalRecords: 3, fieldRecords: 3, shopRecords: 0, unflaggedFieldRecords: 3, doNotUseRecords: 0, missingRecords: 0},
  };
  // COS checks a Sniper by pinging a saved address. This one has none, so it can only ever show Unknown.
  const rows = [units[0], units[1], unit('SNIPER 401', {state: 'UNKNOWN', online: 0, unknown: 1, source: 'ip_check', publicIp: null,
    site: 'Fixture yard', observedAt: '2026-10-01T00:00:00Z', cameraList: [{name: 'SNIPER 401 / Cam 1', status: 'unknown', atSite: true}]})];
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(byProductId(rows, {...commonIds, 'SNIPER 401':'9'})), field: value});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await inBoard(host, root => root.getElementById('tabPunch').click());
  const chips = () => inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].map(chip => chip.textContent));
  await expect.poll(chips).toContain('Field, no IP in COS \u00b7 1');
  await inBoard(host, root => [...root.querySelectorAll('#punchChips .chip')].find(chip => chip.textContent.startsWith('Field, no IP in COS')).click());
  const shown = await inBoard(host, root => root.getElementById('viewPunch').textContent);
  expect(shown).toContain('Sniper 401');
  expect(shown).toContain('no IP address saved, so this unit has never been checked');
  expect(shown).toContain('open the unit and add the IP under Fix the record');
  expect(shown).not.toContain('Helios 001');
  expect(state.errors).toEqual([]);
});

test('a Sniper with no IP saved says why it is Unknown and sends you to the fix', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  // COS pings a saved address to tell whether a Sniper is up. With no address there is nothing to ping.
  const rows = [...units, unit('SNIPER 400', {state: 'UNKNOWN', online: 0, unknown: 1, source: 'ip_check', publicIp: null,
    observedAt: '2026-10-01T00:00:00Z', cameraList: [{name: 'SNIPER 400 / Cam 1', status: 'unknown', atSite: true}]})];
  const {host, state} = await phoneBoard(page, rows);
  // The list opens on Down; this unit is one of the Unknown.
  await inBoard(host, root => [...root.querySelectorAll('.tile')].find(tile => tile.querySelector('.lab').textContent === 'Unknown').click());
  await openUnit(host, 'Sniper 400');
  const card = await panel(host);
  expect(card).toContain('COS has no IP address saved for this unit, so there is nothing to check.');
  // The fix itself is the Correct IP button below; on a phone the written steps sit folded on the card (3 Dec 2026 unit card).
  if (!test.info().project.name.startsWith('mobile')) expect(card).toContain('Add the IP under Fix the record');
  // Not the answer for a unit COS cannot reach at all.
  expect(card).not.toContain('Tap Refresh on the board. If it stays Unknown');
  expect(await fixButtons(host)).toContain('Correct IP');
  expect(state.errors).toEqual([]);
});

test('a corrected IP can be saved on any unit, and the save names the system that still decides Up or Down', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  // A Sniper's reading is COS's own check of the address, so the IP is the one fix that matters most on it.
  const rows = [...units, unit('SNIPER 200', {state: 'RED', online: 0, offline: 1, source: 'ip_check', publicIp: '203.0.113.9',
    cameraList: [{name: 'SNIPER 200 / Cam 1', status: 'offline', atSite: true}]})];
  const {host, server, state} = await phoneBoard(page, rows);
  await openUnit(host, 'Sniper 200');
  expect(await fixButtons(host)).toContain('Correct IP');
  await pressFix(host, 'Correct IP');
  await typeAndSave(host, 'fixInput', '203.0.113.77');
  await expect.poll(() => server.sent.length).toBe(1);
  expect(server.sent[0]).toMatchObject({unitKey: 'SNIPER 200', field: 'public_ip', value: '203.0.113.77'});
  await expect.poll(() => toastText(host)).toBe("Saved. Sniper 200 still shows Down: Up or Down comes from COS's own check of this unit, so it clears at the next check that finds its cameras online.");
  expect(state.errors).toEqual([]);
});


test('a unit with no A# can be given one from the card, and Check it now then uses it', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  // James, 25 Nov: "it says it doesnt have an a# but i cant add it manualy". Tech Check checks who and which A#.
  const rows = [...units, unit('SNIPER 200', {state: 'RED', online: 0, offline: 1, source: 'ip_check', publicIp: '203.0.113.9',
    cameraList: [{name: 'SNIPER 200 / Cam 1', status: 'offline', atSite: true}]})];
  const {host, server, state} = await phoneBoard(page, rows);
  await openUnit(host, 'Sniper 200');
  expect(await panel(host)).toContain('Add it under Fix the record with Add A#');
  expect(await fixButtons(host)).toContain('Add A#');
  await pressFix(host, 'Add A#');
  await typeAndSave(host, 'fixInput', 'A# 2226712');
  await expect.poll(() => (server.linked || []).length).toBe(1);
  expect(server.linked[0]).toEqual({unitKey: 'SNIPER 200', productId: '2226712'});
  await expect.poll(() => toastText(host)).toContain('A# 2226712 linked');
  // With an A# the card offers the check, and no longer offers Add A#.
  await expect.poll(() => fixButtons(host)).not.toContain('Add A#');
  expect(await inBoard(host, root => [...root.querySelectorAll('#panel .tools .tool b')].map(b => b.textContent))).toContain('Check this unit now');
  expect(state.errors).toEqual([]);
});

test('a camera issue names the affected camera and offers one real check without a quiz or Send to IT', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'the board is the phone Fleet screen');
  const record = (id, unitNumber, placement) => ({recordId: 'mhelp_product:' + id, productId: String(id), unitNumber, category: 'Spotter', placement, uploadLifecycle: 'UNFLAGGED', customer: 'Fixture Homes'});
  const value = structuredClone(field);
  value.uploadInventory = {contract: 'COS_MHELP_UPLOAD_INVENTORY_V1', source: 'mhelpdesk_api', countBasis: 'mhelp_product_records_not_unique_physical_units', sourceSha256: 'a'.repeat(64), receivedAt: fresh, lastApiReadAt: fresh,
    records: [record(3, 'Spotter 003', 'FIELD')], summary: {totalRecords: 1, fieldRecords: 1, shopRecords: 0, unflaggedFieldRecords: 1, doNotUseRecords: 0, missingRecords: 0}};
  // Each camera carries its forwarded web port; the card links Web and HTTPS for it.
  const withPorts = structuredClone(report);
  for (const unit of withPorts.units) if (unit.cameraList) unit.cameraList = unit.cameraList.map((camera, i) => ({...camera, port: [1400, 1500, 1600, 1700][i] ?? undefined}));
  for (const unit of withPorts.units) if (/SPOTTER 003/i.test(unit.unit)) Object.assign(unit, {publicIp:'203.0.113.130', productId:'3'});
  const {app, state} = await mountFleet(page, false, {cameraStatus: withPorts, field: value, skipInitialFieldCount: true});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => tiles(host)).toMatchObject({'Camera Issues': '1'});
  await inBoard(host, root => [...root.querySelectorAll('.tile')].find(tile => tile.querySelector('.lab').textContent === 'Camera Issues').click());
  await openUnit(host, 'Spotter 003');
  const card = await panel(host);
  const camLinks = await inBoard(host, root => [...root.querySelectorAll('#panel .camlinks a')].map(a => a.textContent + ' ' + new URL(a.href).port));
  expect(camLinks.slice(0, 4)).toEqual(['Web 1400', 'HTTPS 1443', 'Web 1500', 'HTTPS 1543']);
  // SIM and cell signal tools sit in the Open box (James, 25 Nov).
  expect(await inBoard(host, root => [...root.querySelectorAll('#panel .simtools a')].map(a => a.textContent + ' ' + new URL(a.href).host))).toEqual(['Coverage map map.coveragemap.com', 'Downdetector downdetector.com', 'Simetry simetry.onelogin.com']);
  if (process.env.SHOT) { await inBoard(host, root => root.querySelector('#panel .camlinks')?.closest('.box')?.scrollIntoView()); await page.screenshot({path: process.env.SHOT.replace('.png', '-cams.png')}); }
  // The diagnosis names the camera that is off, instead of saying "listed below".
  expect(card).toContain('Off: SPOTTER 003 / Cam 2');
  expect(card).not.toContain('listed below');
  const heads = await inBoard(host, root => [...root.querySelectorAll('#panel .box > h3, #panel details.fold > summary .ft')].map(head => head.textContent));
  expect(heads).toContain("What's going on");
  expect(heads).not.toContain('Troubleshoot');
  expect(card).not.toMatch(/Does it go off at night|Send to IT/);
  expect(await inBoard(host, root => [...root.querySelectorAll('#panel .tools .tool b')].map(b => b.textContent))).toEqual(['Check this unit now']);
  // Since 24 Dec the holiday schedule area (#cardHoliday, hidden unless the unit is in a holiday) sits between the two; nothing else may.
  expect(await inBoard(host, root => { let box = root.querySelector('#panel .tools')?.previousElementSibling; if (box?.id === 'cardHoliday' && box.hidden) box = box.previousElementSibling; return box?.querySelector('h3')?.textContent; })).toBe("What's going on");
  expect(state.errors).toEqual([]);

});

test('count boxes keep the selected group and bring its complete list into view', async ({page}, info) => {
  const {host, state} = await phoneBoard(page);
  if (process.env.FLEET_SHOT && info.project.name === 'mobile-390') await page.screenshot({path: process.env.FLEET_SHOT + '-overview.png'});
  const pick = label => inBoard(host, (root, wanted) => [...root.querySelectorAll('#kpi button')].find(item => (item.querySelector('.lab')?.textContent || item.textContent).includes(wanted)).click(), label);
  await inBoard(host, root => { const input = root.getElementById('q'); input.value = 'no matching site'; input.dispatchEvent(new Event('input', {bubbles: true})); });
  await pick('Down');
  const selection = () => inBoard(host, root => ({
    search: root.getElementById('q').value,
    selected: root.querySelector('.tile[aria-pressed="true"]')?.querySelector('.lab')?.textContent,
    rows: [...root.querySelectorAll('#list .row .name')].map(n => n.textContent),
    focused: root.activeElement?.id, inView: root.getElementById('count').getBoundingClientRect().top < innerHeight,
  }));
  await expect.poll(selection).toEqual({search:'', selected:'Down', rows:['Spotter 002'], focused:'count', inView:true});
  await pick('Down');
  expect(await selection()).toMatchObject({selected:'Down', rows:['Spotter 002']});
  await pick('Camera Issues');
  expect(await selection()).toMatchObject({selected:'Camera Issues', rows:['Spotter 003']});
  await pick('Unknown');
  expect(await selection()).toMatchObject({selected:'Unknown', rows:['Spotter 004']});
  await pick('Up');
  expect(await selection()).toMatchObject({selected:'Up', rows:['Helios 001']});
  await pick('in the shop');
  expect(await selection()).toMatchObject({rows:['Sniper 4-100']});
  expect(state.errors).toEqual([]);
});

test('the bold checker uses the exact A#, retains a blocked reason, and only colors confirmed results', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'mobile card workflow');
  const target = '1832148';
  const rows = units.map(row => row.unit === 'SPOTTER 002' ? {...row, productId: target} : row);
  const {host, state} = await phoneBoard(page, rows);
  const sent = [];
  const blocked = 'Current tracker and mHelp source disagree for this Product ID.';
  let next = {status:'unknown', reason:blocked, checkedAt:null};
  let finish, gate = new Promise(resolve => { finish=resolve; });
  await page.route('**/functions/v1/cos-operations-pages', async route => {
    const request=route.request();
    if (request.method() !== 'POST') return route.fallback();
    const envelope=request.postDataJSON();
    if(envelope.path !== '/api/product-connections/verify') return route.fallback();
    sent.push(envelope.body);
    await gate;
    return route.fulfill({headers:{'access-control-allow-origin': request.headers().origin || '*'},json:{
      contract:'COS_VERIFY_PRODUCTS_NOW_V1',items:[{productId:target,...next}]
    }});
  });
  await openUnit(host, 'Spotter 002');
  const run = () => inBoard(host, root => root.querySelector('#panel .tool.t-ck').click());
  const result = () => inBoard(host, root => {
    const box=root.getElementById('chkBox');
    return {tone:box?.className, title:box?.querySelector('strong')?.textContent, detail:box?.querySelector('p')?.textContent,
      control:root.querySelector('#panel .tool.t-ck')?.disabled,
      quiz:Boolean(root.querySelector('#panel .trb, #panel .trsend'))};
  });
  await run();
  await expect.poll(result).toMatchObject({tone:'box chkb check-checking', control:true, quiz:false});
  finish();
  await expect.poll(result).toMatchObject({tone:'box chkb check-unconfirmed', title:'No confirmed result', control:false});
  expect((await result()).detail).toContain(blocked);
  expect((await result()).detail).toContain('Still showing the last reading.');
  const grab = async suffix => {
    if (!process.env.FLEET_SHOT) return;
    await inBoard(host, root => root.querySelector('#panel .tools').scrollIntoView({block:'center'}));
    await page.screenshot({path:process.env.FLEET_SHOT + '-' + suffix + '.png'});
  };
  await grab('check-unconfirmed');
  next={status:'online', reason:'Fixture service port responds.', checkedAt:fresh};
  await run();
  await expect.poll(result).toMatchObject({tone:'box chkb check-reachable', title:'Connection check: Online', control:false});
  await grab('check-online');
  next={status:'offline', reason:'Fixture service port does not respond.', checkedAt:fresh};
  await run();
  await expect.poll(result).toMatchObject({tone:'box chkb check-down', title:'Connection check: Offline', control:false});
  expect(sent).toEqual([{productIds:[target]},{productIds:[target]},{productIds:[target]}]);
  expect(state.errors).toEqual([]);
});

test('shows only a unique saved InHand router beside the camera check without merging their statuses', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-390', 'mobile card workflow');
  const {host, state} = await phoneBoard(page);
  await page.route('**/functions/v1/cos-router-details', async route => {
    const headers = {'access-control-allow-origin': route.request().headers().origin || '*', 'access-control-allow-methods': 'POST,OPTIONS', 'access-control-allow-headers': 'authorization,content-type'};
    if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    return route.fulfill({headers,json:{routers:[
      {unit:'SPOTTER 002',serial:'TEST001',status:'online',at:fresh,carrier:'Fixture LTE',sig:{level:5}},
      {unit:'SPOTTER 003',serial:'TEST002',status:'online',at:'2026-10-01T00:00:00Z'},
      {unit:'SPOTTER 004',serial:'TEST003',status:'online',at:fresh},
      {unit:'SNIPER 4-100',serial:'TEST003',status:'online',at:fresh},
    ],units:[],unmatched:[]}});
  });
  await page.reload();
  await expect(host).toBeVisible();
  const pick = selector => inBoard(host, (root,s) => root.querySelector(s).click(), selector);
  // James, 3 Dec: the router shows once, as the Router fold's one line; the Router shortcut opens it.
  const quick = () => inBoard(host, root => root.querySelector('#panel #rtrBox summary .fl')?.textContent || '');
  await expect.poll(() => tiles(host)).toMatchObject({Down:'1'});
  await openUnit(host, 'Spotter 002');
  await expect.poll(quick).toContain('Connected');
  expect(await inBoard(host, root => root.querySelectorAll('#panel .router-quick').length)).toBe(0);
  expect(await panel(host)).toContain('Down');
  await pick('#panel .card-shortcuts [aria-controls="rtrBox"]');
  expect(await inBoard(host, root => root.getElementById('rtrBox').open)).toBe(true);
  await pick('#panel .close');
  await pick('.tile.t-issues');
  await openUnit(host, 'Spotter 003');
  await expect.poll(quick).toContain('No fresh reading');
  await pick('#panel .close');
  await pick('.tile.t-unknown');
  await openUnit(host, 'Spotter 004');
  await expect.poll(quick).toContain('Not confirmed');
  expect(state.errors).toEqual([]);
});

test('the official In Field total includes support and opens the existing Map tab without disturbing filters or TV', async ({page}) => {
  const value = structuredClone(field);
  const records = [
    ['2000010', 'Spotter 004', 'Spotter', 'FIELD'],
    ['2000011', 'Solar Stand 077', 'Solar Stand 72', 'FIELD'],
    ['2000012', 'Solar Stand 078', 'Solar Stand 72', 'SHOP'],
  ].map(([productId, unitNumber, category, placement]) => ({recordId:'mhelp_product:'+productId, productId, unitNumber, category, placement, uploadLifecycle:'UNFLAGGED', customer:'Fixture Homes'}));
  value.uploadInventory = {contract:'COS_MHELP_UPLOAD_INVENTORY_V1', source:'mhelpdesk_api', countBasis:'mhelp_product_records_not_unique_physical_units', sourceSha256:'a'.repeat(64), receivedAt:fresh, lastApiReadAt:fresh, records,
    summary:{totalRecords:3, fieldRecords:2, shopRecords:1, unflaggedFieldRecords:2, doNotUseRecords:0, missingRecords:0}};
  const {app, state} = await mountFleet(page, false, {cameraStatus:report, field:value, skipInitialFieldCount:true});
  const host = app.locator('.cos-board-host');
  const read = () => inBoard(host, root => root.querySelector('.field-total strong')?.textContent);
  const names = () => inBoard(host, root => [...root.querySelectorAll('#list .row .name')].map(n=>n.textContent));
  await expect.poll(read).toBe('2');
  expect(await inBoard(host, root=>{
    const boxes=[...root.querySelectorAll('#kpi button')].map(n=>n.getBoundingClientRect());
    // Each button matches the others in its own row (a phone's camera tiles are wider than its equipment counts).
    return boxes.length===8 && boxes.every(b=>boxes.filter(o=>Math.abs(o.top-b.top)<=1).every(o=>Math.abs(o.width-b.width)<=1 && Math.abs(o.height-b.height)<=1));
  })).toBe(true);
  await inBoard(host, root => [...root.querySelectorAll('#fam button')].find(b=>b.textContent==='Avigilon').click());
  await inBoard(host, root => root.querySelector('.field-total').click());
  await expect.poll(() => inBoard(host, root => ({
    tab:root.getElementById('tabMap').getAttribute('aria-selected'),
    focused:root.activeElement?.id,
    boardHidden:root.getElementById('viewBoard').hidden,
    mapVisible:!root.getElementById('viewMap').hidden && root.getElementById('mapSvg').getBoundingClientRect().width>0,
    count:root.querySelector('.field-total strong')?.textContent,
  }))).toEqual({tab:'true',focused:'tabMap',boardHidden:true,mapVisible:true,count:'2'});
  await inBoard(host, root => root.getElementById('tabBoard').click());
  expect(await inBoard(host, root => root.querySelector('#fam button[aria-pressed="true"]').textContent)).toBe('Avigilon');
  await inBoard(host, root => [...root.querySelectorAll('#fam button')].find(b=>b.textContent==='All').click());
  await inBoard(host, root => root.querySelector('.tile.t-unknown').click());
  await expect.poll(names).toEqual(['Spotter 004']);
  await inBoard(host, root => root.getElementById('tvGo').click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#tvMinis').textContent)).toContain('1in the field');
  expect(await inBoard(host, root => root.querySelector('#viewTv .logo h1').textContent)).toBe('COS Board');
  expect(state.errors).toEqual([]);
});

test('field stands are on the map and have a list of their own, and never touch a camera count or a camera pin colour', async ({page}) => {
  const value = structuredClone(field), source = 'a'.repeat(64), payload = 'b'.repeat(64);
  const rows = [
    ['2000010', 'Spotter 004', 'Spotter', 'FIELD', 30, -96],
    ['2000011', 'Solar Stand 077', 'Solar Stand 72', 'FIELD', 30, -96],   // shares the Spotter's site
    ['2000013', 'ST 051', 'Stand', 'FIELD', 29.76, -95.37],              // a stand alone at its site
    ['2000012', 'Solar Stand 078', 'Solar Stand 72', 'SHOP', null, null],
  ];
  const records = rows.map(([productId, unitNumber, category, placement]) => ({recordId:'mhelp_product:'+productId, productId, unitNumber, category, placement, uploadLifecycle:'UNFLAGGED', customer:'Fixture Homes'}));
  value.uploadInventory = {contract:'COS_MHELP_UPLOAD_INVENTORY_V1', source:'mhelpdesk_api', countBasis:'mhelp_product_records_not_unique_physical_units', sourceSha256:source, payloadSha256:payload, receivedAt:fresh, lastApiReadAt:fresh, records,
    summary:{totalRecords:4, fieldRecords:3, shopRecords:1, unflaggedFieldRecords:3, doNotUseRecords:0, missingRecords:0}};
  value.mhelpAddressMap = {contract:'COS_MHELP_CENSUS_ADDRESS_MAP_V1', sourceSha256:source, payloadSha256:payload, totalProducts:4, fieldProducts:3, shopProducts:1, verifiedGps:false, liveGps:false, confidence:'mhelpdesk_customer_address_reference_only',
    items: rows.filter(row => row[3]==='FIELD').map(([productId, unitNumber, category, , latitude, longitude]) => ({productId, sourceRowSha256:'c'.repeat(64), unitNumber, customer:'Fixture Homes', category, placement:'FIELD', lifecycle:'UNFLAGGED', placementHeld:false,
      sourceAddress:{street:'123 Example Rd', city:'Houston', state:'TX', zip:'77064'}, status:'matched', reason:null, matchedAddress:'123 EXAMPLE RD, HOUSTON, TX, 77064',
      latitude, longitude, geocodedAt:fresh, geocodeSource:'us_census_address_range', verified:false, liveGps:false, confidence:'mhelpdesk_address_census_range_unverified'}))};
  const {app, state} = await mountFleet(page, false, {cameraStatus:report, field:value, skipInitialFieldCount:true});
  const host = app.locator('.cos-board-host');
  await expect.poll(() => inBoard(host, root => root.querySelector('.field-total strong')?.textContent)).toBe('3');
  const before = await tiles(host);
  // The count row is unchanged: stands are not a camera count.
  expect(await inBoard(host, root => root.querySelectorAll('#kpi button').length)).toBe(8);
  // A Stands button sits after the camera families, with how many stands are in the field.
  const fams = () => inBoard(host, root => [...root.querySelectorAll('#fam .chip')].map(chip => [chip.textContent, chip.getAttribute('aria-pressed'), chip.querySelector('.dot')?.className ?? '']));
  expect(await fams()).toEqual([['All','true',''],['Alibi','false',''],['Avigilon','false',''],['Recon II','false',''],['Stands 2','false','dot s-stand']]);
  await inBoard(host, root => root.querySelector('#fam .chip[data-stands]').click());
  const rowsShown = () => inBoard(host, root => [...root.querySelectorAll('#list .row')].map(row => [row.querySelector('.name').textContent, row.querySelector('.pill').textContent, [...row.querySelectorAll('.tag')].map(tag => tag.textContent).join('|'), row.className]));
  // Each stand keeps its own mHelp category: a Stand (ST) is not a Solar Stand.
  await expect.poll(rowsShown).toEqual([['Solar Stand 077','Solar Stand','','row s-stand'],['ST 051','Stand','','row s-stand']]);
  expect(await inBoard(host, root => root.getElementById('count').textContent)).toBe('2 stands in the field');
  expect((await fams()).map(chip => chip[1])).toEqual(['false','false','false','false','true']);
  expect(await tiles(host)).toEqual(before);
  // Picking a camera family goes back to the units in the field.
  await inBoard(host, root => [...root.querySelectorAll('#fam .chip')].find(chip => chip.textContent === 'All').click());
  await expect.poll(async () => (await fams()).map(chip => chip[1])).toEqual(['true','false','false','false','false']);
  // On the map a stand is a round purple pin like the others. Sharing a site, it is a small purple dot on the camera pin, whose colour stays the camera's.
  await inBoard(host, root => root.getElementById('tabMap').click());
  const pins = () => inBoard(host, root => [...root.querySelectorAll('#mapPins .pin')].map(pin => ({label: pin.getAttribute('aria-label'),
    circle: pin.querySelector('circle:not(.ring):not(.standpin):not(.standbadge)')?.getAttribute('fill') ?? '', stand: pin.querySelector('circle.standpin')?.getAttribute('fill') ?? '', badge: pin.querySelectorAll('circle.standbadge').length, squares: pin.querySelectorAll('rect').length})).sort((a, b) => a.label.localeCompare(b.label)));
  await expect.poll(pins).toEqual([
    {label:'Spotter 004, Unknown, 1 stand', circle:'var(--unk)', stand:'', badge:1, squares:0},
    {label:'ST 051, Stand', circle:'', stand:'var(--stand)', badge:0, squares:0},
  ]);
  expect(await inBoard(host, root => [...root.querySelectorAll('#mapChips .chip')].map(chip => [chip.textContent, chip.querySelector('.dot')?.className ?? '']))).toEqual([
    ['All 1', ''], ['Stands 2', 'dot s-stand'], ['Down 0', 'dot s-down'], ['Camera issues 0', 'dot s-issues'], ['Unknown 1', 'dot s-unknown'], ['Up 0', 'dot s-up'],
  ]);
  // Under the map there is one short line. How to read the map is folded away until it is tapped, and stays as it was left.
  expect(await inBoard(host, root => root.querySelector('#mapNote summary').textContent)).toBe('1 of 1 camera units in the field on the map · 2 of 2 stands');
  const key = () => inBoard(host, root => { const details = root.querySelector('#mapNote details'); return {open: details.open, shown: root.querySelector('#mapNote .mapkeytext').checkVisibility()}; });
  expect(await key()).toEqual({open: false, shown: false});
  expect(await inBoard(host, root => root.getElementById('mapNote').textContent)).toContain('A stand is purple');
  await inBoard(host, root => root.querySelector('#mapNote summary').click());
  await expect.poll(key).toEqual({open: true, shown: true});
  // Stands alone: both are round purple pins.
  await inBoard(host, root => [...root.querySelectorAll('#mapChips .chip')].find(chip => chip.textContent.startsWith('Stands')).click());
  await expect.poll(pins).toEqual([
    {label:'Solar Stand 077, Solar Stand', circle:'', stand:'var(--stand)', badge:0, squares:0},
    {label:'ST 051, Stand', circle:'', stand:'var(--stand)', badge:0, squares:0},
  ]);
  // The key was opened before the Stands chip redrew the map, and it is still open.
  expect(await key()).toEqual({open: true, shown: true});
  // Tapping one opens it, and it says what it is.
  await inBoard(host, root => [...root.querySelectorAll('#mapPins .pin')].find(pin => pin.getAttribute('aria-label').startsWith('ST 051')).dispatchEvent(new MouseEvent('click', {bubbles:true})));
  await expect.poll(() => inBoard(host, root => root.getElementById('panel').textContent)).toContain('A stand. It has no cameras of its own, so there is nothing to check.');
  expect(await tiles(host)).toEqual(before);
  expect(state.errors).toEqual([]);
});

test('a short resized desktop window keeps Fleet counts, filters, map and unit list readable', async ({page},info) => {
  await page.setViewportSize({width:1120,height:620});
  const {host,state} = await phoneBoard(page, placed);
  const layout = () => inBoard(host, root=>{
    const id = name => root.getElementById(name), rect = node => node.getBoundingClientRect();
    const fits = (node,parent) => {
      const a=rect(node), b=rect(parent); return a.left>=b.left-1 && a.right<=b.right+1;
    };
    const field = root.querySelector('.field-total'), label=root.querySelector('.fleet-health-label');
    const countButtons=[...id('kpi').querySelectorAll('button')], first=rect(field);
    const tiles=[...id('tiles').children], extras=[...id('shoprow').children], city=[...id('mapGo').children];
    return {wide:id('cosb').classList.contains('wide'), mid:id('cosb').classList.contains('mid'),
      fieldBelow:rect(field).top > rect(tiles[0]).bottom && Math.abs(rect(field).left-rect(tiles[0]).left)<=1,
      // 3 Dec 2026 (phone board): count buttons match the others in their own row; a phone's camera tiles are wider than its equipment counts.
      sizesMatch:countButtons.every(node=>{const r=rect(node), row=countButtons.map(rect).filter(o=>Math.abs(o.top-r.top)<=1); return row.every(o=>Math.abs(o.width-r.width)<=1 && Math.abs(o.height-r.height)<=1);}),
      labelsFit:countButtons.every(node=>node.scrollHeight<=node.clientHeight+1),
      labelAbove:rect(label).bottom < rect(tiles[0]).top,
      allCountsInside:[field,...tiles,...extras].every(node=>fits(node,id('kpi'))),
      countFits:tiles.every(node=>node.querySelector('.lab').scrollWidth<=node.querySelector('.lab').clientWidth+1),
      filtersFit:[id('q'),...id('fam').children].every(node=>fits(node,id('boardList'))),
      cityFiltersFit:city.every(node=>fits(node,id('mapBlock'))),
      mapOnRight:rect(id('boardList')).right<=rect(id('boardSide')).left+1,
      mapTall:Math.round(rect(id('mapWrap')).height), listTall:Math.round(rect(id('boardList')).height),
      selected:root.querySelector('.tile[aria-pressed="true"] .lab')?.textContent,
      pins:root.querySelectorAll('#mapPins .pin').length,
    };
  });
  await expect.poll(async()=> (await layout()).wide).toBe(true);
  for (const viewport of [{width:1120,height:620},{width:1280,height:660},{width:1440,height:900},{width:1920,height:1050}]) {
    await page.setViewportSize(viewport);
    await expect.poll(layout).toMatchObject({wide:true,fieldBelow:true,labelAbove:true,allCountsInside:true,sizesMatch:true,labelsFit:true,countFits:true,filtersFit:true,cityFiltersFit:true,mapOnRight:true});
    const view=await layout();
    expect(view.listTall).toBeGreaterThanOrEqual(250);
    expect(view.mapTall).toBeGreaterThanOrEqual(190);
    await expect.poll(async()=> (await layout()).pins).toBeGreaterThanOrEqual(2);
    if (process.env.FLEET_DESKTOP_SHOT && viewport.width===1120) await page.screenshot({path:info.outputPath('fleet-desktop-1120.png')});
  }
  await inBoard(host, root=>root.querySelector('.tile.t-up').click());
  await expect.poll(async()=> (await layout()).selected).toBe('Up');
  await page.setViewportSize({width:390,height:820});
  await expect.poll(layout).toMatchObject({wide:false,mid:false,allCountsInside:true,sizesMatch:true,labelsFit:true,selected:'Up'});
  await page.setViewportSize({width:1120,height:620});
  await expect.poll(layout).toMatchObject({wide:true,fieldBelow:true,selected:'Up',filtersFit:true});
  expect(state.errors).toEqual([]);
});

test('the Cameras tab lists every field camera with its address and port, and the card shows the full unit IP', async ({page}) => {
  const cams = [unit('SPOTTER 210', {state: 'YELLOW', cameras: 2, offline: 1, site: 'Fixture yard', publicIp: '203.0.113.42',
    cameraList: [{name: 'SPOTTER 210 / Cam 1', status: 'online', atSite: true, port: 1400}, {name: 'SPOTTER 210 / Cam 2', status: 'offline', atSite: true, port: 1500}]})];
  const {host, state} = await phoneBoard(page, cams);
  await inBoard(host, root => root.getElementById('tabCams').click());
  await expect.poll(() => inBoard(host, root => root.getElementById('camCount').textContent)).toContain('1 camera offline');
  const first = () => inBoard(host, root => root.querySelector('#camList .camrow').textContent);
  await expect.poll(first).toContain('SPOTTER 210 / Cam 2');
  expect(await first()).toContain('203.0.113.42:1500');
  expect(await first()).toContain('inside 192.168.10.15');
  await inBoard(host, root => [...root.querySelectorAll('#camChips .chip')].find(chip => chip.textContent.startsWith('All')).click());
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#camList .camrow').length)).toBe(2);
  await inBoard(host, root => root.querySelector('#camList .unitlk').click());
  await expect.poll(() => panel(host)).toContain('Unit IP203.0.113.42');
  expect(await panel(host)).toContain('203.0.113.42:1400');
  expect(state.errors).toEqual([]);
});

test('the Sites tab groups units by location, down sites first, and opens a unit card', async ({page}) => {
  const cams = [
    unit('SPOTTER 210', {state: 'GREEN', cameras: 2, site: 'Quiet yard'}),
    unit('SPOTTER 211', {state: 'RED', online: 0, offline: 1, site: 'Atlas yard', cameraList: [{name: 'SPOTTER 211 / Cam 1', status: 'offline', atSite: true}]}),
    unit('SPOTTER 212', {state: 'GREEN', cameras: 2, site: 'Atlas yard'}),
  ];
  const {host, state} = await phoneBoard(page, cams);
  await inBoard(host, root => root.getElementById('tabSites').click());
  await expect.poll(() => inBoard(host, root => root.getElementById('siteList').textContent)).toContain('Atlas yard');
  const titles = () => inBoard(host, root => [...root.querySelectorAll('#siteList .sitettl b')].map(b => b.textContent));
  expect((await titles())[0]).toBe('Atlas yard');
  expect(await inBoard(host, root => root.querySelector('#siteList .sitecard').textContent)).toContain('Spotter 212');
  await inBoard(host, root => [...root.querySelectorAll('#siteChips .chip')].find(chip => chip.textContent.startsWith('All sites')).click());
  await expect.poll(titles).toContain('Quiet yard');
  if (process.env.SHOT_DIR) await page.screenshot({path: `${process.env.SHOT_DIR}/sites-${test.info().project.name}.png`, fullPage: false});
  await inBoard(host, root => root.getElementById('siteQ').value = 'quiet');
  await inBoard(host, root => root.getElementById('siteQ').dispatchEvent(new Event('input')));
  await expect.poll(titles).toEqual(['Quiet yard']);
  await inBoard(host, root => root.querySelector('#siteList .siteu').click());
  await expect.poll(() => panel(host)).toContain('Spotter 210');
  expect(state.errors).toEqual([]);
});

// Pictures on the Sites tab (James, 29 Dec 2026: "Yes sites tab"; "It needs to be prefect"): each unit shows its cameras'
// last pictures from the Wall, the camera number, the picture's age, and a down camera ringed red.
test('the Sites tab shows each unit\'s last camera pictures with camera number, age and state', async ({page}, info) => {
  const cams = [
    unit('SPOTTER 211', {state: 'RED', online: 0, offline: 1, site: 'Atlas yard', cameraList: [{name: 'SPOTTER 211 / Cam 1', status: 'offline', atSite: true}]}),
    unit('SPOTTER 212', {state: 'GREEN', cameras: 2, online: 2, site: 'Atlas yard', cameraList: [1, 2].map(n => ({name: 'SPOTTER 212 / Cam ' + n, status: 'online', atSite: true}))}),
    unit('SPOTTER 213', {state: 'GREEN', cameras: 6, online: 6, site: 'Quiet yard', cameraList: [1, 2, 3, 4, 5, 6].map(n => ({name: 'SPOTTER 213 / Cam ' + n, status: 'online', atSite: true}))}),
  ];
  const {host, state} = await phoneBoard(page, cams);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const base = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/';
  const row = (id, u, n, takenAt) => ({id, unit: u, camera: u + ' / Cam ' + n, placement: 'FIELD', customer: 'Fixture', takenAt, ok: true, url: base + id + '.mp4?token=t', thumb: base + 'thumbs/' + id + '.jpg?token=t'});
  const now = '2026-10-06T17:00:00Z', old = '2026-10-06T08:00:00Z';
  const wall = [row(11, 'SPOTTER 211', 1, old), row(21, 'SPOTTER 212', 1, now), row(22, 'SPOTTER 212', 2, now), ...[1, 2, 3, 4, 5, 6].map(n => row(30 + n, 'SPOTTER 213', n, now))];
  const jpeg = (await import('node:fs')).readFileSync(new URL('./fixtures/site-pic.jpg', import.meta.url));
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => route.request().method() === 'OPTIONS' ? route.fulfill({status: 204, headers: cors})
    : route.fulfill({status: 200, headers: cors, json: route.request().postDataJSON().action === 'read' || !route.request().postDataJSON().action ? {cameras: wall} : {}}));
  await page.route('**/storage/v1/object/sign/camera-wall/thumbs/**', route => route.fulfill({status: 200, body: jpeg, headers: {...cors, 'content-type': 'image/jpeg'}}));
  await page.route('**/storage/v1/object/sign/camera-wall/*.mp4*', route => route.fulfill({status: 404}));
  await inBoard(host, root => root.getElementById('tabWall').click());
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabWall').hidden), {timeout: 15000}).toBe(true);
  await inBoard(host, root => root.getElementById('tabSites').click());
  await inBoard(host, root => [...root.querySelectorAll('#siteChips .chip')].find(chip => chip.textContent.startsWith('All sites')).click());
  const unitPics = name => inBoard(host, (root, wanted) => { const u = [...root.querySelectorAll('#siteList .siteu')].find(b => b.querySelector('.sun b').textContent === wanted);
    return u ? [...u.querySelectorAll('.sitepics > *')].map(t => t.classList.contains('sitemore') ? t.textContent : [t.className.replace('wpic sitepic ', ''), t.querySelector('.sitecam')?.textContent, !!t.querySelector('.wage')].join('|')) : null; }, name);
  await expect.poll(() => unitPics('Spotter 211')).toEqual(['p-down|Cam 1|true']);
  expect(await unitPics('Spotter 212')).toEqual(['p-up|Cam 1|true', 'p-up|Cam 2|true']);
  // six cameras: four pictures, then how many more are on the unit card
  expect(await unitPics('Spotter 213')).toEqual(['p-up|Cam 1|true', 'p-up|Cam 2|true', 'p-up|Cam 3|true', 'p-up|Cam 4|true', '+2on the card']);
  // an old picture is marked old, so a down camera's last picture never passes for a live one
  expect(await inBoard(host, root => [...root.querySelectorAll('#siteList .sitepic.p-down .wage')].every(w => w.classList.contains('old')))).toBe(true);
  // the pictures arrive as images
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#siteList .sitepic img')].filter(i => i.complete && i.naturalWidth > 0).length), {timeout: 15000}).toBeGreaterThanOrEqual(7);
  expect(await inBoard(host, root => root.getElementById('siteNote').textContent)).toContain('how old it is');
  if (process.env.SHOT_DIR) await page.screenshot({path: `${process.env.SHOT_DIR}/sites-pictures-${info.project.name}.png`, fullPage: false});
  // a tap on the pictures opens that unit's card
  await inBoard(host, root => [...root.querySelectorAll('#siteList .siteu')].find(b => b.querySelector('.sun b').textContent === 'Spotter 212').querySelector('.sitepic').click());
  await expect.poll(() => panel(host)).toContain('Spotter 212');
  expect(state.errors).toEqual([]);
});

// Sites tab on a desk (James, 29 Dec 2026, photo of his monitor: "Layout on the desktop sucks"): cards of very
// different heights pack down their columns with no holes, worst first, and the search and chips sit on one line.
test('the Sites tab packs its cards on a desk with no holes beside short cards', async ({page}, info) => {
  test.skip(info.project.name === 'mobile-390', 'desk layout');
  const cams = [];
  const sites = [['Golf Cars Superstore', 1, 0], ['Golf Cars Kingwood', 1, 1], ['E Crockett St', 1, 0], ['Vantage Parkway', 1, 0], ['Richmond Ave', 1, 1],
    ['CLMC 1068 Rosa Rd', 1, 1], ['Enchanted Rock Atlas', 1, 6], ['Rock Creek Phase 1', 1, 1], ['Quiet yard', 0, 3], ['Park yard', 0, 1], ['Mill yard', 0, 2]];
  let n = 300;
  for (const [site, down, up] of sites) {
    for (let i = 0; i < down; i++) { const name = 'SPOTTER ' + (n++); cams.push(unit(name, {state: 'RED', online: 0, offline: 1, site, cameraList: [{name: name + ' / Cam 1', status: 'offline', atSite: true}]})); }
    for (let i = 0; i < up; i++) { const name = 'SPOTTER ' + (n++); cams.push(unit(name, {state: 'GREEN', cameras: 2, online: 2, site, cameraList: [1, 2].map(c => ({name: name + ' / Cam ' + c, status: 'online', atSite: true}))})); }
  }
  const {host, state} = await phoneBoard(page, cams);
  await inBoard(host, root => root.getElementById('tabSites').click());
  await inBoard(host, root => [...root.querySelectorAll('#siteChips .chip')].find(chip => chip.textContent.startsWith('All sites')).click());
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#siteList .sitecard').length)).toBe(sites.length);
  // no card has empty room under the one above it in its column (a hole is more than the gap between cards)
  const holes = await inBoard(host, root => {
    const cards = [...root.querySelectorAll('#siteList .sitecard')].map(c => c.getBoundingClientRect());
    let worst = 0;
    for (const c of cards) {
      const above = cards.filter(o => o !== c && o.bottom <= c.top + 1 && o.left < c.right - 4 && o.right > c.left + 4);
      if (above.length) worst = Math.max(worst, c.top - Math.max(...above.map(o => o.bottom)));
    }
    return worst;
  });
  expect(holes).toBeLessThanOrEqual(16);
  // more than one column on a desk
  expect(await inBoard(host, root => new Set([...root.querySelectorAll('#siteList .sitecard')].map(c => Math.round(c.getBoundingClientRect().left))).size)).toBeGreaterThan(1);
  // the search box and the chips share one line
  expect(await inBoard(host, root => { const q = root.getElementById('siteQ').getBoundingClientRect(), c = root.getElementById('siteChips').getBoundingClientRect(); return Math.abs(q.top - c.top) < q.height; })).toBe(true);
  if (process.env.SHOT_DIR) await page.screenshot({path: `${process.env.SHOT_DIR}/sites-desk-${info.project.name}.png`, fullPage: false});
  expect(state.errors).toEqual([]);
});

// Camera Desk (James, 11 Dec 2026): find recordings, pull a clip and read a camera's own info from the unit card.
test('the Camera Desk finds recordings, pulls a clip and reads camera info for an Owner', async ({page}, info) => {
  const {host, state} = await phoneBoard(page);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const asked = [];
  const day = Math.floor(Date.UTC(2026, 9, 5, 5) / 1000); // 5 Oct 2026, midnight Central (CDT); the fixture clock is 6 Oct
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    // 13 Dec 2026 (James: offload to the phone, keep nothing in COS): the clip comes back as the video itself
    if (body.action === 'clip' && body.to === 'phone') return route.fulfill({status: 200, body: Buffer.alloc(4096, 1), headers: {...cors, 'access-control-expose-headers': 'x-clip', 'content-type': 'video/mp4',
      'x-clip': encodeURIComponent(JSON.stringify({camera: 'SPOTTER 002 / Cam 1', begin: body.begin, seconds: 30, codec: 'H.264', size: '1920x1080', bytes: 4096}))}});
    const json = body.action === 'cameras' ? {cameras: [{id: 415, name: 'SPOTTER 002 / Cam 1', model: 'ALI-PB81-AI-D', port: 1400}]}
      : body.action === 'clips' ? {clips: []}
      : body.action === 'search' ? {segments: [{begin: body.begin, end: body.begin + 20000, motion: false}, {begin: body.begin + 25000, end: body.end, motion: false}, {begin: body.begin + 48000, end: body.begin + 48060, motion: true}]}
      : {camera: 'SPOTTER 002 / Cam 1', address: '203.0.113.42:1400', model: 'ALI-PB81-AI-D', firmware: 'GIPC-B6203', serial: '210235UCP', serialMatches: true};
    return route.fulfill({status: 200, headers: cors, json});
  });
  await openUnit(host, 'Spotter 002');
  expect(await inBoard(host, root => [...root.querySelectorAll('#panel .card-shortcuts button')].map(b => b.firstChild.textContent))).toContain('Camera Desk');
  await inBoard(host, root => root.querySelector('[aria-controls="cardDesk"]').click());
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#cardDesk .dk-cam').length)).toBe(1);
  await inBoard(host, root => { const d = root.querySelector('#cardDesk input[type=date]'); d.value = '2026-10-05'; d.dispatchEvent(new Event('change')); });
  await inBoard(host, root => [...root.querySelectorAll('#cardDesk .dk-go')].find(b => b.textContent === 'Find recordings').click());
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#cardDesk .dk-bar i').length)).toBe(3);
  expect(asked.find(a => a.action === 'search')).toMatchObject({camera_id: 415, begin: day});
  expect(await inBoard(host, root => root.getElementById('cardDesk').textContent)).toContain('1 motion event');
  // James, 12 Dec 2026: one tap on a motion event pulls its clip (from 5 s before, long enough to cover it, at most 55 s)
  expect(await inBoard(host, root => root.querySelector('#cardDesk .dk-ev button').textContent)).toBe('Pull this clip');
  await inBoard(host, root => root.querySelector('#cardDesk .dk-ev button').click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#cardDesk video')?.getAttribute('src') || '')).toMatch(/^blob:/);
  expect(asked.find(a => a.action === 'clip')).toMatchObject({camera_id: 415, begin: day + 48000 - 5, seconds: 55, to: 'phone'});
  // the clip is already on the phone: Save / Send needs no second download and COS never leaves the app; Keep in Drive is offered
  expect(await inBoard(host, root => root.querySelector('#cardDesk .dk-links a'))).toBe(null);
  expect(await inBoard(host, root => [...root.querySelectorAll('#cardDesk .dk-links button')].map(b => b.textContent))).toEqual(expect.arrayContaining(['Save / Send', 'Keep in Drive']));
  const before = page.url();
  const saved = page.waitForEvent('download');
  await inBoard(host, root => [...root.querySelectorAll('#cardDesk .dk-links button')].find(b => b.textContent === 'Save / Send').click());
  const file = await saved;
  expect(file.suggestedFilename()).toMatch(/^SPOTTER_002_Cam_1_2026-10-05_.*\.mp4$/);
  expect(page.url()).toBe(before);
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#cardDesk .dk-links button')].map(b => b.textContent).join('|'))).toContain('Downloaded');
  await inBoard(host, root => [...root.querySelectorAll('#cardDesk .dk-go')].find(b => /info$/.test(b.textContent)).click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#cardDesk .dk-info')?.textContent || '')).toContain('matches COS');
  // The info and history panes stay short. Return to Video without pulling another clip.
  await inBoard(host, root => [...root.querySelectorAll('#cardDesk .dk-nav button')].find(b=>b.textContent==='Video').click());
  expect(await inBoard(host, root=>!!root.querySelector('#cardDesk video')?.getClientRects().length)).toBe(true);
  expect(asked.filter(a=>a.action==='clip')).toHaveLength(1);
  if (process.env.SHOT_DIR) { await inBoard(host, root => root.querySelector('#cardDesk .dk-ev').scrollIntoView({block: 'center'})); await page.screenshot({path: process.env.SHOT_DIR + '/' + info.project.name + '-desk.png'}); }
  if (info.project.name === 'mobile-390') {
    await inBoard(host, root => root.getElementById('cardDesk').scrollIntoView({block: 'start'}));
    await page.screenshot({path: test.info().outputPath('camera-desk-1.png')});
    await inBoard(host, root => root.querySelector('#cardDesk video').scrollIntoView({block: 'start'}));
    await page.screenshot({path: test.info().outputPath('camera-desk-2.png')});
  }
  expect(state.errors).toEqual([]);
});

// Only CI builds lacking H.264 need the deterministic decoder. Use the real fixture on supported browsers.
async function settingsCodec(page) {
  if (!await page.evaluate(() => !!document.createElement('video').canPlayType('video/mp4; codecs="avc1.4D4016"')))
    await syntheticFootageDecoder(page);
}

// The Wall overwrites the same MP4 on each capture. Return the same signed URL every time to exercise fresh reads.
async function settingsPictures(page) {
  const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS'};
  const base = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/';
  const clip = (await import('node:fs')).readFileSync(new URL('./fixtures/wall-one-frame.mp4', import.meta.url));
  const pictures = {requests: [], urls: [], fail: false};
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const body = route.request().postDataJSON();
    if (body.action !== 'snap') return route.fulfill({headers, json: {cameras: [], drops: []}});
    const id = body.camera_id;
    pictures.requests.push(id);
    if (pictures.fail) return route.fulfill({status: 502, headers, json: {error: 'No picture came back.'}});
    // Timestamp the synthetic capture in the requesting document's installed clock, not its parent.
    const takenAt = await route.request().frame().evaluate(() => new Date().toISOString());
    return route.fulfill({headers, json: {id, takenAt, url: base + id + '.mp4?token=t'}});
  });
  await page.route('**/storage/v1/object/sign/camera-wall/**', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    pictures.urls.push(route.request().url());
    return route.fulfill({headers, contentType: 'video/mp4', body: clip});
  });
  return pictures;
}

// Camera settings (James, 13 Dec 2026: the camera's options in its card, "toggle things on and off", "draw motion",
// "lights on, motion on, sound on and the plan schedules"; "ALL"). Read live, edit a copy, Save twice, Undo.
test('Camera settings read every page, save a change twice-tapped, undo it, set a schedule, a light and an area', async ({page}, info) => {
  await settingsCodec(page);
  const {host, state} = await phoneBoard(page);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const day = id => ({ID: id, Num: 4, TimeSectionInfos: [{Begin: '00:00:00', End: '23:59:59'}, {Begin: '24:00:00', End: '24:00:00'}, {Begin: '24:00:00', End: '24:00:00'}, {Begin: '24:00:00', End: '24:00:00'}]});
  const cam = {
    motion: {Enabled: 0, Mode: 0},
    motionPlan: {Enabled: 1, Num: 7, Days: [1, 2, 3, 4, 5, 6, 7].map(day)},
    intrusion: {Enabled: 1},
    intrusionLink: {Num: 3, Actions: [{Enabled: 1, ActID: 16}, {Enabled: 0, ActID: 24, ActParam: {Enabled: 0, AudioFileID: 0, WarnCount: 3}}, {Enabled: 0, ActID: 25, ActParam: {Enabled: 0, Interval: 10, Luminance: 50}}]},
    intrusionAreas: {Num: 2, PolygonInfoList: [{ID: 0, Enabled: 1, Sensitivity: 50, PointNum: 4, PointList: [{X: 0, Y: 0}, {X: 9999, Y: 0}, {X: 9999, Y: 9999}, {X: 0, Y: 9999}]}, {ID: 1, Enabled: 0, Sensitivity: 50, PointNum: 0, PointList: []}]},
    clips: {Num: 2, FileInfoList: [{ID: 0, FileName: 'Please leave!.pcm'}, {ID: 9, FileName: 'Warning!.pcm'}]},
  };
  const meta = {motion: ['Motion', 'Motion detection', true, false], motionPlan: ['Motion', 'Motion schedule', true, false], intrusion: ['Intrusion (Watchful)', 'Intrusion detection', true, true],
    intrusionLink: ['Intrusion (Watchful)', 'What intrusion sets off', true, true], intrusionAreas: ['Intrusion (Watchful)', 'Intrusion areas', true, true], clips: ['Sound and light', 'Voice clips on the camera', false, false]};
  const sets = [];
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => route.request().method() === 'OPTIONS' ? route.fulfill({status: 204, headers: cors})
    : route.fulfill({status: 200, headers: cors, json: route.request().postDataJSON().action === 'cameras' ? {cameras: [{id: 415, name: 'SPOTTER 002 / Cam 1', model: 'ALI-PB81-AI-D', port: 1400}, {id: 1004201, name: 'SPOTTER 002 / Recorder · Cam 1', model: 'ALI-NR080F-1', port: 81}]} : {clips: []}}));
  await settingsPictures(page);
  await page.route(/\/functions\/v1\/cos-camera-settings(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON();
    if (body.action === 'read') return route.fulfill({status: 200, headers: cors, json: {camera: 'SPOTTER 002 / Cam 1', unit: 'SPOTTER 002', model: 'ALI-PB81-AI-D', firmware: 'GIPC-B6203',
      pages: Object.keys(cam).map(k => ({key: k, group: meta[k][0], label: meta[k][1], write: meta[k][2], watchful: meta[k][3], data: cam[k]})), supports: {grid: [22, 18], areas: 4, light: true, sound: true, talk: true}, recent: []}});
    sets.push(body); const before = cam[body.key]; cam[body.key] = body.data;
    return route.fulfill({status: 200, headers: cors, json: {ok: true, data: body.data, before, matches: true, recent: [{at: '2026-10-06T14:00:00Z', setting: body.key, ok: true, by: 'owner@example.com'}]}});
  });
  await openUnit(host, 'Spotter 002');
  await inBoard(host, root => root.querySelector('[aria-controls="cardCamSet"]').click());
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#cardCamSet .cs-grp').length)).toBe(3);
  // recorder channels are never offered
  expect(await inBoard(host, root => root.querySelectorAll('#cardCamSet .dk-cams[aria-label="Camera"] .dk-cam').length)).toBe(1);
  // motion on: one tap arms, the second saves
  await inBoard(host, root => root.querySelector('#cardCamSet .cs-sw[aria-label="On"]').click());
  const save = page => inBoard(host, (root, i) => [...root.querySelectorAll('#cardCamSet .cs-page')][i].querySelector(':scope > .cs-acts .dk-go:not(.alt)').click(), page);
  await save(0);
  expect(sets.length).toBe(0);
  await save(0);
  await expect.poll(() => sets.length).toBe(1);
  expect(sets[0]).toMatchObject({action: 'set', camera_id: 415, key: 'motion', data: {Enabled: 1, Mode: 0}});
  await expect.poll(() => inBoard(host, root => root.querySelector('#cardCamSet .cs-page .cs-msg')?.textContent || '')).toContain('Saved. The camera reads back the same.');
  // Undo puts the old value back
  await inBoard(host, root => [...root.querySelector('#cardCamSet .cs-page').querySelectorAll('.cs-acts button')].find(b => b.textContent === 'Undo').click());
  await expect.poll(() => sets.length).toBe(2);
  expect(sets[1]).toMatchObject({key: 'motion', data: {Enabled: 0, Mode: 0}});
  // the motion schedule: nights, every day
  await inBoard(host, root => [...root.querySelectorAll('#cardCamSet .cs-x')].find(b => b.textContent === 'Nights 6 PM – 6 AM').click());
  await save(1); await save(1);
  await expect.poll(() => sets.length).toBe(3);
  expect(sets[2].key).toBe('motionPlan');
  expect(sets[2].data.Days[6].TimeSectionInfos.slice(0, 3)).toEqual([{Begin: '00:00:00', End: '06:00:00'}, {Begin: '18:00:00', End: '23:59:59'}, {Begin: '24:00:00', End: '24:00:00'}]);
  // intrusion: the white light goes on with its own switch; the area is drawn on the picture
  await inBoard(host, root => { const summary = [...root.querySelectorAll('#cardCamSet .cs-grp > summary')].find(s => s.textContent.startsWith('Intrusion'));
    if (!summary.parentElement.open) summary.click(); });
  expect(await inBoard(host, root => root.querySelector('#cardCamSet .cs-tag').textContent)).toBe('Watchful / Becklar');
  await inBoard(host, root => root.querySelector('#cardCamSet .cs-sw[aria-label="Flash the white light"]').click());
  const pageOf = label => inBoard(host, (root, l) => [...root.querySelectorAll('#cardCamSet .cs-page')].findIndex(p => p.querySelector('h5').textContent.startsWith(l)), label);
  const li = await pageOf('What intrusion sets off');
  await save(li); await save(li);
  await expect.poll(() => sets.length).toBe(4);
  expect(sets[3].data.Actions[2]).toEqual({Enabled: 1, ActID: 25, ActParam: {Enabled: 1, Interval: 10, Luminance: 50}});
  await expect.poll(() => inBoard(host, root => root.querySelector('#cardCamSet .cs-pic img')?.naturalWidth || 0)).toBeGreaterThan(0);
  await inBoard(host, root => [...root.querySelectorAll('#cardCamSet .dk-cam')].find(b => b.textContent === 'Area 2').click());
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#cardCamSet button')].some(b => b.textContent === 'Draw area 2' && !b.matches(':disabled')))).toBe(true);
  await inBoard(host, root => [...root.querySelectorAll('#cardCamSet button')].find(b => b.textContent === 'Draw area 2').click());
  const tap = (x, y) => inBoard(host, (root, [px, py]) => { const p = root.querySelector('#cardCamSet .cs-pic.drawing'); const r = p.getBoundingClientRect();
    p.dispatchEvent(new MouseEvent('click', {bubbles: true, clientX: r.left + r.width * px, clientY: r.top + r.height * py})); }, [x, y]);
  await tap(0.1, 0.1); await tap(0.5, 0.1); await tap(0.5, 0.5);
  await inBoard(host, root => [...root.querySelectorAll('#cardCamSet .dk-go')].find(b => b.textContent === 'Finish').click());
  const ai = await pageOf('Intrusion areas');
  await save(ai); await save(ai);
  await expect.poll(() => sets.length).toBe(5);
  const area = sets[4].data.PolygonInfoList[1];
  expect(area.Enabled).toBe(1);
  expect(area.PointNum).toBe(3);
  expect(area.PointList[1].X).toBeGreaterThan(4800);
  expect(area.PointList[1].X).toBeLessThan(5200);
  if (info.project.name === 'mobile-390') {
    await inBoard(host, root => root.getElementById('cardCamSet').scrollIntoView({block: 'start'}));
    await page.screenshot({path: test.info().outputPath('camera-settings-1.png')});
  }
  expect(state.errors).toEqual([]);
});

test('Camera settings refresh the selected picture, keep mask drafts and age the last picture after failure', async ({page}, info) => {
  await settingsCodec(page);
  const {app, state} = await mountFleet(page, false, {cameraStatus: report, advancingClock: true});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const cameras = [415, 416].map((id, i) => ({id, name: 'SPOTTER 002 / Cam ' + (i + 1), model: 'ALI-PB81-AI-D', port: 1400 + i * 100}));
  const settings = [];
  let mismatch = false;
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => route.request().method() === 'OPTIONS' ? route.fulfill({status: 204, headers})
    : route.fulfill({headers, json: {cameras, clips: []}}));
  await page.route(/\/functions\/v1\/cos-camera-settings(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const body = route.request().postDataJSON();
    settings.push([body.action, body.camera_id]);
    if (mismatch) return route.fulfill({status: 409, headers, json: {status: 'identity_mismatch', error: 'Serial number mismatch.'}});
    return route.fulfill({headers, json: {camera: cameras.find(c => c.id === body.camera_id).name, unit: 'SPOTTER 002', pages: [
      {key: 'intrusionAreas', label: 'Intrusion areas', group: 'Intrusion (Watchful)', write: true,
        data: {Num: 1, PolygonInfoList: [{ID: 0, Enabled: 1, PointNum: 0, PointList: []}]}},
      {key: 'privacy', label: 'Privacy masks', group: 'Picture', write: true, data: {Num: 0}},
    ]}});
  });
  const pictures = await settingsPictures(page);
  const select = i => inBoard(host, (root, index) => root.querySelectorAll('#cardCamSet [aria-label="Camera"] .dk-cam')[index].click(), i);
  const toggle = () => inBoard(host, root => root.querySelector('[aria-controls="cardCamSet"]').click());
  const refresh = () => inBoard(host, root => root.querySelector('#cardCamSet .cs-refresh').click());
  const age = () => inBoard(host, root => root.querySelector('[data-setting="intrusionAreas"] .cs-age')?.textContent || '');
  const captureTime = () => inBoard(host, root => root.querySelector('[data-setting="intrusionAreas"] .cs-frame-head time')?.textContent || '');
  const frame = () => inBoard(host, root => {
    const img = root.querySelector('[data-setting="intrusionAreas"] .cs-pic img');
    return img?.naturalWidth ? img.src : '';
  });
  const waitForNewFrame = previous => expect.poll(async () => { const src = await frame(); return !!src && src !== previous; }).toBe(true);
  const canDraw = () => inBoard(host, root => [...root.querySelectorAll('#cardCamSet button')].some(b => b.textContent === 'Draw area 1' && !b.matches(':disabled')));
  const failed = () => inBoard(host, root => {
    const area = root.querySelector('[data-setting="intrusionAreas"]');
    const status = area?.querySelector('.cs-frame-status');
    return !!(status?.getClientRects().length && /Drawing paused/.test(status.textContent) && area.querySelector('.cs-refresh:enabled'));
  });
  await openUnit(host, 'Spotter 002');
  expect(pictures.requests).toEqual([]);
  // Freeze before the first capture so the timestamp, virtual interval and failed refresh
  // share one deterministic elapsed time. Resume for the remaining interaction checks.
  const pauseTime = await inBoard(host, () => Date.now());
  await page.clock.pauseAt(new Date(pauseTime + 10_000));
  await toggle();
  await expect.poll(canDraw).toBe(true);
  await expect.poll(frame).toMatch(/^blob:/);
  const first = await frame();
  await expect.poll(() => inBoard(host, root => root.querySelector('[data-setting="privacy"] .cs-pic img')?.src)).toBe(first);
  expect(pictures.requests).toEqual([415]);
  expect(pictures.urls).toHaveLength(1);
  const firstCaptureTime = await captureTime();
  expect(firstCaptureTime).toBeTruthy();
  await expect.poll(age).toBe('Picture age · 0 sec');
  await page.clock.runFor(12_000);
  await expect.poll(age).toBe('Picture age · 12 sec');
  if (info.project.name === 'mobile-390') {
    await inBoard(host, root => root.querySelector('#cardCamSet .cs-pic').scrollIntoView({block: 'center'}));
    await page.screenshot({path: test.info().outputPath('settings-picture.png')});
  }

  // A failed refresh must not reset the time of the old picture or allow drawing over it.
  pictures.fail = true;
  await refresh();
  await expect.poll(() => pictures.requests.length).toBe(2);
  await expect.poll(failed).toBe(true);
  await expect.poll(canDraw).toBe(false);
  expect(await frame()).toBe(first);
  expect(await captureTime()).toBe(firstCaptureTime);
  expect(await age()).toBe('Picture age · 12 sec');
  await page.clock.resume();
  pictures.fail = false;
  await refresh();
  await expect.poll(canDraw).toBe(true);
  await waitForNewFrame(first);
  expect(pictures.urls).toHaveLength(2);
  expect(pictures.urls[1]).not.toBe(pictures.urls[0]);
  expect(settings).toEqual([['read', 415]]);

  // Refresh only the background, even mid-polygon. A timer must never submit, clear or relocate a corner.
  await inBoard(host, root => {
    [...root.querySelectorAll('#cardCamSet button')].find(b => b.textContent === 'Draw area 1').click();
    const p = root.querySelector('#cardCamSet .cs-pic.drawing'), r = p.getBoundingClientRect();
    p.dispatchEvent(new MouseEvent('click', {bubbles: true, clientX: r.left + r.width / 3, clientY: r.top + r.height / 2}));
  });
  const corner = () => inBoard(host, root => root.querySelector('#cardCamSet .cs-pic.drawing circle')?.outerHTML);
  const point = await corner(), previous = await frame();
  expect(point).toBeTruthy();
  await page.clock.fastForward(31_000);
  await expect.poll(() => pictures.requests.length).toBe(4);
  await waitForNewFrame(previous);
  expect(await corner()).toBe(point);
  await inBoard(host, root => [...root.querySelectorAll('#cardCamSet button')].find(b => b.textContent === 'Cancel').click());

  // Camera 2 has never answered. It must not inherit camera 1's picture.
  pictures.fail = true;
  await select(1);
  await expect.poll(() => pictures.requests.at(-1)).toBe(416);
  await expect.poll(failed).toBe(true);
  expect(await frame()).toBe('');
  expect(await canDraw()).toBe(false);
  pictures.fail = false;
  await select(0);
  await expect.poll(() => pictures.requests).toEqual([415, 415, 415, 415, 416, 415]);
  await expect.poll(canDraw).toBe(true);
  await toggle();
  await page.clock.fastForward(65_000);
  expect(pictures.requests).toHaveLength(6);
  await toggle();
  await expect.poll(() => pictures.requests.length).toBe(7);
  await expect.poll(canDraw).toBe(true);
  expect(settings).toEqual([['read', 415], ['read', 416]]);
  const reread = () => inBoard(host, root => [...root.querySelectorAll('#cardCamSet button')].find(b => b.textContent === 'Read again').click());
  mismatch = true;
  await reread();
  await expect.poll(() => inBoard(host, root => root.querySelector('#cardCamSet .cs-msg.err')?.textContent)).toContain('Serial number mismatch');
  expect(await frame()).toBe('');
  await page.clock.fastForward(65_000);
  expect(pictures.requests).toHaveLength(7);
  mismatch = false;
  await reread();
  await expect.poll(canDraw).toBe(true);
  expect(pictures.requests).toHaveLength(8);
  await inBoard(host, root => root.querySelector('#panel .phead .close').click());
  await page.clock.fastForward(65_000);
  expect(pictures.requests).toHaveLength(8);
  expect(settings).toEqual([['read', 415], ['read', 416], ['read', 415], ['read', 415]]);
  expect(state.errors).toEqual([]);
});

// SD cards (James, 11 Dec 2026): the overnight SD card check, service calls first, one card per unit.
test('the SD cards tab shows service calls first and opens the unit', async ({page}, info) => {
  const {host, state} = await (async () => {
    const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(units), advancingClock: true});
    const host = app.locator('.cos-board-host');
    await expect(host).toBeVisible();
    return {host, state};
  })();
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const cam = (unit, camera, verdict, reason, recordedS, extra = {}) => ({id: 1, unit, camera, placement: 'FIELD', customer: 'Fixture customer', verdict, reason, recordedS, motion: 0, weekOld: true, totalMb: 243712, freeMb: 700, at: '2026-10-06T08:00:00Z', ...extra});
  await page.route(/\/functions\/v1\/cos-sd-check(\?|$)/, route => route.request().method() === 'OPTIONS' ? route.fulfill({status: 204, headers: cors}) : route.fulfill({status: 200, headers: cors, json: {
    day: '2026-10-05', checkedAt: '2026-10-06T09:00:00Z', mailed: true, counts: {red: 1, offline: 1, login: 0, amber: 1, green: 1, grey: 0, notChecked: 0, underWeek: 58},
    cameras: [cam('SPOTTER 002', 'SPOTTER 002 / Cam 1', 'red', 'No video recorded all day', 0, {daysHeld: 3.5}), cam('SPOTTER 004', 'SPOTTER 004 / Cam 1', 'offline', 'Offline since Dec 10, 3:00 PM. Star4Live shows it offline too.', null, {totalMb: null, freeMb: null, todo: 'Check power and the router at the site.'}),
      cam('SPOTTER 003', 'SPOTTER 003 / Cam 1', 'amber', 'Only 14 h of 24 h recorded', 50400),
      cam('SPOTTER 006', 'Spotter 006HDC-4', 'amber', 'Nothing on the recorder drive from a week ago (drive small or replaced)', 86400, {recorder: true, totalMb: 953869, freeMb: 0}), cam('HELIOS 001', 'HELIOS 001 / Cam 1', 'green', '24 h recorded · 238 GB card', 86400)],
    schedule: {checkedAt: '2026-10-06T09:00:00Z', watchfulAt: '2026-10-06T06:59:00Z', counts: {gap: 1, extra: 1, match: 5, unlinked: 2}, cameras: [
      {unit: 'HELIOS 001', camera: 'HELIOS 001 / Cam 1', site: 'Fixture site', watchful: 'Fixture site', verdict: 'gap', gapMin: 4350, extraMin: 0, gaps: ['Mon 5:00 AM to 7:30 PM'], extras: []},
      {unit: 'SPOTTER 003', camera: 'SPOTTER 003 / Cam 1', site: 'Fixture site', watchful: 'Fixture site', verdict: 'extra', gapMin: 0, extraMin: 600, gaps: [], extras: ['Mon 7:00 AM to 5:00 PM']}]},
    cards: {at: '2026-10-06T09:00:00Z', noCard: 13, unknown: 86, smallest: 128, drives: [{size: '1 TB', gb: 1024, n: 58}], drivesUnknown: 55,
      sizes: [{size: '128 GB', gb: 128, n: 18, field: 18, shop: 0}, {size: '256 GB', gb: 256, n: 158, field: 120, shop: 38}, {size: '1 TB', gb: 1024, n: 83, field: 70, shop: 13}],
      models: [{model: 'ALI-PB81-AI-D', n: 4, sizes: {'128 GB': 4}, noCard: 0, unknown: 0}, {model: 'ALI-PB40-UAIS-D', n: 40, sizes: {'256 GB': 14, '1 TB': 26}, noCard: 0, unknown: 0}],
      small: [{unit: 'SPOTTER 003', camera: 'SPOTTER 003 / Cam 1', customer: 'Fixture customer', model: 'ALI-PB81-AI-D', placement: 'FIELD', gb: 128},
        {unit: 'SPOTTER 003', camera: 'SPOTTER 003 / Cam 2', customer: 'Fixture customer', model: 'ALI-PB81-AI-D', placement: 'FIELD', gb: 128}]}}}));
  await page.clock.fastForward(15 * 60000 + 5000); // the tab re-reads every 15 minutes
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabSd').hidden), {timeout: 15000}).toBe(true);
  // James, 29 Dec 2026: the number is units with a card or recording problem; the offline unit is not one of them
  expect(await inBoard(host, root => root.getElementById('tabSd').textContent)).toBe('SD cards 3');
  await inBoard(host, root => root.getElementById('tabSd').click());
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#sdBody .sdunit').length)).toBe(3);
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit').textContent)).toContain('No video recorded all day');
  // James, 12 Dec 2026: holding under a week of video is one quiet line, not a "look at"
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdmeta').textContent)).toContain('58 with estimated retention under a week');
  // James, 12 Dec 2026: card sizes by count, folded; open shows each model and the smallest cards by site
  expect(await inBoard(host, root => root.querySelector('#sdCards summary').textContent)).toContain('18128 GB');
  // days of video kept (12 Dec 2026)
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit').textContent)).toContain('Estimated retention 3.5 days of video');
  expect(await inBoard(host, root => root.querySelector('#sdCards summary').textContent)).toContain('13no card');
  await inBoard(host, root => { root.getElementById('sdCards').open = true; });
  expect(await inBoard(host, root => root.querySelectorAll('#sdCards .cdmodel').length)).toBe(2);
  expect(await inBoard(host, root => root.querySelector('#sdCards .cdsmall h4').textContent)).toBe('Smallest cards (128 GB): 2 cameras');
  expect(await inBoard(host, root => root.querySelector('#sdCards .cdunit span').textContent)).toBe('Cam 1, Cam 2');
  expect(await inBoard(host, root => root.querySelector('#sdCards .sdsub').textContent)).toContain('Recorder hard drives: 58 × 1 TB, 55 not read yet.');
  // James, 11 Dec 2026: an unreached camera in the field is Offline; 29 Dec 2026: that is not a card problem
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdstat[data-k="power"]').textContent)).toContain('Not a card problem');
  // a section with nothing in it is left out (this fixture has no camera COS cannot read)
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdacts [data-k="access"]'))).toBe(null);
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdquiet.sd-green').textContent)).toContain('units passed');
  // James, 13 Dec 2026 ("I don't know what I'm looking at"), 29 Dec 2026: one answer on top, in units
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdhero h2').textContent)).toBe('3 units have a card or recording problem');
  expect(await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdacts .sdstat span')].map(x => x.textContent))).toEqual(['Card or recording problems', 'Not a card problem']);
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdribbon, #sdBody .sdlegend, #sdBody .sdseg'))).toBe(null);
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdlisthead h3').textContent)).toContain('Showing: Card or recording problems');
  await inBoard(host, root => root.querySelector('#sdBody .sdstat[data-k="power"]').click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#sdBody .sdunit b').textContent)).toBe('SPOTTER 004');
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdpill').textContent)).toBe('Offline');
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdkind').textContent)).toContain('Not a card problem: the unit lost power or is offline');
  // every camera with something to do says what to do, in plain words
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdtxt .sdtodo').textContent)).toContain('What to do: Check power and the router at the site.');
  // Watchful schedules have their own tab now, not a section of the SD tab
  expect(await inBoard(host, root => root.querySelector('#sdBody .schrow'))).toBe(null);
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabSched').hidden)).toBe(true);
  expect(await inBoard(host, root => root.getElementById('tabSched').textContent)).toBe('Schedules 1');
  await inBoard(host, root => root.getElementById('tabSched').click());
  expect(await inBoard(host, root => root.querySelector('#schedBody h2').textContent)).toBe('1 camera has a gap');
  expect(await inBoard(host, root => root.querySelector('#schedBody .sc-card.sc-gap .sc-time').textContent)).toBe('Mon · 5:00 AM – 7:30 PM');
  expect(await inBoard(host, root => root.querySelector('#schedBody .sc-card.sc-gap p').textContent)).toContain('Review the intrusion schedule');
  expect(await inBoard(host, root => root.querySelectorAll('#schedBody .sc-card').length)).toBe(1);
  await inBoard(host, root => root.querySelector('#schedBody [data-filter="all"]').click());
  expect(await inBoard(host, root => root.querySelectorAll('#schedBody .sc-card').length)).toBe(2);
  await inBoard(host, root => root.getElementById('tabSd').click());
  await inBoard(host, root => root.querySelector('#sdBody .sdstat[data-k="card"]').click());
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#sdBody .sdunit .sdname b')].map(b => b.textContent))).toEqual(['SPOTTER 002', 'SPOTTER 003', 'SPOTTER 006']);
  // a recorder (.19) shows its hard drive, not a card, and no free space (the drive runs full and overwrites)
  const rec = await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdunit')].find(u => u.textContent.includes('SPOTTER 006'))?.textContent || '');
  expect(rec).toContain('932 GB recorder drive');
  expect(rec).not.toContain('free');
  if (info.project.name === 'mobile-390') await page.screenshot({path: test.info().outputPath('sd-cards.png')});
  await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdunit')].find(u => u.textContent.includes('SPOTTER 003')).querySelector('.sdopen').click());
  await expect.poll(() => inBoard(host, root => root.getElementById('pname')?.textContent)).toBe('Spotter 003');
  // the unit card has a Schedule tile beside Star4Live, opening this unit's part of the Watchful check
  expect(await inBoard(host, root => [...root.querySelectorAll('.card-shortcuts > *')].map(b => b.firstChild.textContent).includes('Schedule'))).toBe(true);
  await inBoard(host, root => [...root.querySelectorAll('.card-shortcuts > *')].find(b => b.firstChild.textContent === 'Schedule').click());
  expect(await inBoard(host, root => root.getElementById('cardSched').open)).toBe(true);
  expect(await inBoard(host, root => root.querySelector('#cardSched .schrow').textContent)).toContain('Mon 7:00 AM to 5:00 PM');
  await page.route(/\/functions\/v1\/cos-sd-check(\?|$)/, route => route.request().method() === 'OPTIONS' ? route.fulfill({status: 204, headers: cors}) : route.fulfill({status: 200, headers: cors, json: {}}));
  await inBoard(host, root => root.getElementById('tabSd').click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#sdBody .sdwarning')?.textContent || '')).toContain('Refresh failed');
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdeyebrow').textContent)).toContain('Oct 5, 2026');
  expect(state.errors).toEqual([]);
});

// SD report groups (James, 17 Dec 2026): "a button that gets me the report I need just for those Helios, and then the full
// report minus the Helios", and a camera that lists recordings but gives no video is not Good (Helios 020).
test('the SD cards tab splits into Helios and all but Helios, gives each report as a file, and flags recorded-but-no-video', async ({page}, info) => {
  await page.addInitScript(() => { try { Object.defineProperty(navigator, 'share', {configurable: true, value: async () => { window.top.__sdShared = (window.top.__sdShared || 0) + 1; }}); Object.defineProperty(navigator, 'canShare', {configurable: true, value: () => true}); } catch {} });
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(units), advancingClock: true});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const cam = (id, unit, camera, verdict, reason, recordedS, extra = {}) => ({id, unit, camera, placement: 'FIELD', customer: 'Fixture customer', verdict, reason, recordedS, motion: 0, weekOld: true, totalMb: 243712, freeMb: 700, at: '2026-10-06T08:00:00Z', daysHeld: 12.5, ...extra});
  await page.route(/\/functions\/v1\/cos-sd-check(\?|$)/, route => route.request().method() === 'OPTIONS' ? route.fulfill({status: 204, headers: cors}) : route.fulfill({status: 200, headers: cors, json: {
    day: '2026-10-05', checkedAt: '2026-10-06T09:00:00Z', mailed: true, counts: {red: 1, offline: 0, login: 0, amber: 1, green: 5, grey: 1, notChecked: 0, underWeek: 0},
    cameras: [cam(11, 'SPOTTER 002', 'SPOTTER 002 / Cam 1', 'red', 'No video recorded all day', 0, {todo: 'Swap the card.'}),
      cam(12, 'HELIOS 001', 'Helios 001 / Cam 001', 'amber', 'Only 17 h of 24 h recorded', 61200, {todo: 'Check the battery and solar panel.', cause: 'battery', found: 'The whole unit went dark overnight (1:10 AM to 7:55 AM): its router was off too. The battery ran down.'}), cam(13, 'HELIOS 001', 'Helios 001 / Cam 002', 'green', '24 h recorded · 238 GB card', 86400),
      cam(14, 'HELIOS 020', 'Helios 020 Cam 001', 'green', '24 h recorded · 238 GB card', 86400), cam(15, 'HELIOS 020', 'Helios 020 Cam 002', 'green', '24 h recorded · 238 GB card', 86400),
      cam(16, 'HELIOS 003', 'Helios 003 / Cam 001', 'green', '24 h recorded · 238 GB card', 86400), cam(17, 'SPOTTER 003', 'SPOTTER 003 / Cam 1', 'green', '24 h recorded · 238 GB card', 86400),
      cam(18, 'HELIOS 013', 'Helios 013 Cam 001', 'grey', 'In the shop. Not checked.', null, {placement: 'SHOP', totalMb: null, freeMb: null, daysHeld: null})]}}));
  // the Video Wall: Helios 020 answers but sends no video; the others sent a picture a few minutes ago
  const at = ms => new Date(Date.parse(fresh) + ms).toISOString();
  const seen = (id, extra = {}) => ({id, unit: 'u', camera: 'c' + id, placement: 'FIELD', customer: 'Fixture', takenAt: at(10 * 60000), triedAt: at(10 * 60000), ok: true, error: null, url: null, ...extra});
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => route.request().method() === 'OPTIONS' ? route.fulfill({status: 204, headers: cors})
    : route.fulfill({status: 200, headers: cors, json: route.request().postDataJSON().action === 'read' ? {cameras: [seen(12), seen(13), seen(16), seen(17),
      seen(14, {ok: false, error: 'camera stopped sending video', takenAt: null}), seen(15, {ok: false, error: 'camera stopped sending video', takenAt: at(-3 * 864e5)})]} : {}}));
  await page.clock.fastForward(20 * 60000 + 5000);   // the SD report re-reads every 15 minutes, the Wall every 20
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabSd').hidden), {timeout: 15000}).toBe(true);
  // the tab counts units with a card or recording problem: Spotter 002 and Helios 020 (Helios 001 lost its battery)
  await expect.poll(() => inBoard(host, root => root.getElementById('tabSd').textContent), {timeout: 15000}).toBe('SD cards 2');
  await inBoard(host, root => root.getElementById('tabSd').click());
  const groups = () => inBoard(host, root => [...root.querySelectorAll('#sdBody .sdgroup')].map(b => [b.querySelector('b').textContent, b.querySelector('span').textContent, b.getAttribute('aria-pressed')].join('|')));
  await expect.poll(groups).toEqual(['Helios|1 card problem|false', 'All but Helios|1 card problem|false', 'Everything|2 card problems|true']);
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdhero h2').textContent)).toBe('2 units have a card or recording problem');
  expect(await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdacts .sdstat span')].map(x => x.textContent))).toEqual(['Card or recording problems', 'Not a card problem']);
  // Helios: its own answer and its own card problems
  await inBoard(host, root => root.querySelector('#sdBody [data-g="helios"]').click());
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdhero h2').textContent)).toBe('1 unit has a card or recording problem');
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdlisthead h3').textContent)).toBe('Showing: Card or recording problems · 1 Helios unit');
  expect(await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdunit .sdname b')].map(x => x.textContent))).toEqual(['HELIOS 020']);
  const h20 = await inBoard(host, root => root.querySelector('#sdBody .sdunit').textContent);
  expect(h20).toContain('No picture'); expect(h20).toContain('Live picture failed (camera stopped sending video). Last picture: unknown.');
  expect(await inBoard(host, root => root.querySelectorAll('#sdBody .sdunit .sdtxt .sdtodo').length)).toBe(1);   // said once for the unit
  // the battery is not a card problem; COS says why, and its fix is the What to do (James, 17 Dec 2026)
  await inBoard(host, root => root.querySelector('#sdBody .sdstat[data-k="power"]').click());
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit .sdname b').textContent)).toBe('HELIOS 001');
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit .sdfound.sdc-battery').textContent)).toBe('COS found: The whole unit went dark overnight (1:10 AM to 7:55 AM): its router was off too. The battery ran down.');
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit .sdtxt .sdtodo').textContent)).toBe('What to do: Check the battery and solar panel.');
  // every Helios unit, quiet units folded to one line
  await inBoard(host, root => root.querySelector('#sdBody .sdquiet.sd-green').click());
  expect(await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdunit .sdname b')].map(x => x.textContent))).toEqual(['HELIOS 020', 'HELIOS 001', 'HELIOS 003', 'HELIOS 013']);
  expect(await inBoard(host, root => [...root.querySelectorAll('#sdBody details.sdfold .sdsum b')].map(x => x.textContent))).toEqual(['1 of 1 passed', 'In the shop · excluded']);
  expect(await inBoard(host, root => root.querySelector('#sdBody details.sdfold').open)).toBe(false);
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit .sdmorecams .sdline b').textContent)).toBe('Cam 001');   // a problem unit's cameras sit under Details
  // nothing in the tab runs off the side at this width
  expect(await inBoard(host, root => { const b = root.getElementById('sdBody'); return [...b.querySelectorAll('.sdgroup,.sdpdf,.sdstat,.sdunit')].every(e => e.getBoundingClientRect().right <= b.getBoundingClientRect().right + 1); })).toBe(true);
  // the report file: made in the browser, named for the group and the day
  const get = async () => { const [d] = await Promise.all([page.waitForEvent('download'), inBoard(host, root => root.getElementById('sdGet').click())]); return d; };
  expect(await inBoard(host, root => root.getElementById('sdGet').textContent)).toBe('Save the Helios report');
  const file = await get();
  expect(file.suggestedFilename()).toBe('COS SD report - Helios - 2026-10-05.pdf');
  const bytes = await (await import('node:fs/promises')).readFile(await file.path());
  expect(bytes.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4'); expect(bytes.length).toBeGreaterThan(3000);
  expect(bytes.toString('latin1')).toContain('HELIOS 020'); expect(bytes.toString('latin1')).not.toContain('SPOTTER 002');
  // James, 17 Dec 2026: "i would like to be able to save it to my computer so i can send it". A computer saves the file
  // even when the browser offers a share menu, and the tab keeps Save again / Open for it.
  expect(await page.evaluate(() => window.__sdShared || 0)).toBe(0);
  await expect.poll(() => inBoard(host, root => root.getElementById('sdMade')?.textContent || '')).toContain('Saved to Downloads: COS SD report - Helios - 2026-10-05.pdf');
  expect(await inBoard(host, root => root.getElementById('sdSaveAgain').getAttribute('download'))).toBe('COS SD report - Helios - 2026-10-05.pdf');
  expect(await inBoard(host, root => root.getElementById('sdOpen').getAttribute('href').startsWith('blob:'))).toBe(true);
  // all but Helios, and the choice is remembered on this device
  await inBoard(host, root => root.querySelector('#sdBody [data-g="rest"]').click());
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdhero h2').textContent)).toBe('1 unit has a card or recording problem');
  expect(await inBoard(host, root => root.getElementById('sdGet').textContent)).toBe('Save the report without Helios');
  expect((await get()).suggestedFilename()).toBe('COS SD report - All but Helios - 2026-10-05.pdf');
  expect(await page.evaluate(() => { for (const f of [window, ...Array.from(window.frames)]) { try { const v = f.localStorage.getItem('cos-sd-group'); if (v) return v; } catch {} } return null; })).toBe('rest');
  if (process.env.SHOT_DIR) { await inBoard(host, root => root.querySelector('#sdBody [data-g="helios"]').click()); await page.screenshot({path: process.env.SHOT_DIR + '/' + info.project.name + '-sd-helios.png'}); }
  expect(state.errors).toEqual([]);
});

// Video wall (James, 11 Dec 2026): each camera's last picture with that camera's own up/down.
test('the Wall tab shows every camera with its state, down first, and opens big', async ({page}, info) => {
  const {host, state} = await phoneBoard(page);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const pic = id => 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/' + id + '.mp4?token=t';
  const clipUrl = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/incident-review/drops/SPOTTER_002/a.mp4?token=t';
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => route.request().method() === 'OPTIONS' ? route.fulfill({status: 204, headers: cors}) : route.request().postDataJSON().action === 'drops'
    ? route.fulfill({status: 200, headers: cors, json: {drops: [
      {id: 1, cameraId: 2, unit: 'SPOTTER 002', camera: 'SPOTTER 002 / Cam 1', droppedAt: '2026-10-06T09:00:00Z', backAt: '2026-10-06T11:00:00Z', state: 'pulled', error: null, seconds: 30, url: clipUrl},
      {id: 2, cameraId: 3, unit: 'SPOTTER 002', camera: 'SPOTTER 002 / Cam 2', droppedAt: '2026-10-06T09:00:00Z', backAt: null, state: 'waiting', error: null, seconds: null, url: null}]}})
    : route.fulfill({status: 200, headers: cors, json: {cameras: [
    {id: 1, unit: 'HELIOS 001', camera: 'HELIOS 001 / Cam 1', placement: 'FIELD', customer: 'Fixture', takenAt: '2026-10-06T17:00:00Z', ok: true, url: pic(1)},
    {id: 2, unit: 'SPOTTER 002', camera: 'SPOTTER 002 / Cam 1', placement: 'FIELD', customer: 'Fixture', takenAt: '2026-10-06T09:00:00Z', ok: false, error: 'camera did not answer', url: pic(2)}]}}));
  await page.route('**/storage/v1/object/sign/camera-wall/**', route => route.fulfill({status: 404}));
  // The tab shows once a read answers; tapping it reads again (here the first read had no answer yet).
  await inBoard(host, root => root.getElementById('tabWall').click());
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabWall').hidden), {timeout: 15000}).toBe(true);
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#wallBody .wtile:not(.wunit)').length)).toBe(2);
  expect(await inBoard(host, root => [...root.querySelectorAll('#wallBody .wtile:not(.wunit)')].map(t => t.querySelector('.wst').textContent))).toEqual(['Down', 'Up']);
  // James, 12 Dec 2026 ("I need all numbers to match everywhere all the time"): the wall's numbers are the board's unit counts
  const boardNums = await inBoard(host, root => ['t-down','t-unknown','t-up','t-issues'].map(k => root.querySelector('#tiles .'+k+' .num').textContent));
  expect(await inBoard(host, root => ['w-down','w-unknown','w-up','w-issues'].map(k => root.querySelector('#wallBody .wstat.'+k+' b').textContent))).toEqual(boardNums);
  // every down unit is on the wall: with its cameras, or as a unit tile saying why it has no picture
  await inBoard(host, root => [...root.querySelectorAll('#wallBody .chip')].find(b => b.textContent.startsWith('Down')).click());
  expect(await inBoard(host, root => new Set([...root.querySelectorAll('#wallBody .wtile')].map(t => t.querySelector('.wcap small').textContent.split(' · ')[0] || t.querySelector('.wcap b').textContent)).size)).toBe(Number(boardNums[0]));
  await inBoard(host, root => [...root.querySelectorAll('#wallBody .chip')].find(b => b.textContent.startsWith('Field')).click());
  expect(await inBoard(host, root => root.querySelector('#wallBody .wtile .wage').classList.contains('old'))).toBe(true);
  // James, 12 Dec 2026: a camera whose latest try failed keeps its last good picture, marked as such
  expect(await inBoard(host, root => [...root.querySelectorAll('#wallBody .wtile:not(.wunit)')].map(t => t.querySelector('.wfail')?.textContent || ''))).toEqual(['Last try failed', '']);
  if (info.project.name === 'mobile-390') await page.screenshot({path: test.info().outputPath('wall.png')});
  if (process.env.SHOT_DIR) { await inBoard(host, root => root.querySelector('#wallBody .wgrid').scrollIntoView({block: 'center'})); await page.screenshot({path: process.env.SHOT_DIR + '/' + info.project.name + '-wall.png'}); }
  // James, 11 Dec 2026 ("slow when I click it"): opening a picture keeps the grid; it is not rebuilt.
  await inBoard(host, root => { root.__firstTile = root.querySelector('#wallBody .wtile:not(.wunit)'); });
  await inBoard(host, root => root.querySelector('#wallBody .wtile:not(.wunit)').click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#wallBody .wbig')?.textContent || '')).toContain('the camera is down, so this is how it last looked');
  expect(await inBoard(host, root => root.querySelector('#wallBody .wbig').textContent)).toContain('Latest try: camera did not answer, so this is the last good picture.');
  expect(await inBoard(host, root => root.querySelector('#wallBody .wtile:not(.wunit)') === root.__firstTile)).toBe(true);
  await inBoard(host, root => root.querySelector('#wallBody .wbig .close').click());
  // Before it went offline (James, 11 Dec 2026, "a"): the unit card shows the 30 s from the SD card, and what is still waiting
  await inBoard(host, root => root.querySelector('#wallBody .wtile:not(.wunit)').click());
  await inBoard(host, root => [...root.querySelectorAll('#wallBody .wbig .dk-go')].find(b => b.textContent === 'Open unit').click());
  await expect.poll(() => inBoard(host, root => !!root.getElementById('cardDrops'))).toBe(true);
  await inBoard(host, root => root.querySelector('[aria-controls="cardDrops"]').click());
  expect(await inBoard(host, root => ({open: root.getElementById('cardDrops').open, video: root.querySelector('#cardDrops video')?.getAttribute('src'),
    rows: [...root.querySelectorAll('#cardDrops .droprow')].map(r => r.textContent)}))).toEqual({open: true, video: clipUrl,
    rows: [expect.stringContaining('SPOTTER 002 / Cam 1'), expect.stringContaining('Waiting for it to come back online')]});
  if (process.env.SHOT_DIR) { await inBoard(host, root => root.getElementById('cardDrops').scrollIntoView({block: 'start'})); await page.screenshot({path: process.env.SHOT_DIR + '/' + info.project.name + '-drops.png'}); }
  await inBoard(host, root => root.querySelector('.panel .close, #panel .close')?.click());
  // James, 11 Dec 2026: the video wall is one of the TV board's screens
  await inBoard(host, root => root.getElementById('tvGo').click());
  // Screens: only the Video wall ticked
  await inBoard(host, root => root.getElementById('tvScreens').click());
  expect(await inBoard(host, root => !!root.querySelector('#tvSet [data-tv-screen="wall"]'))).toBe(true);
  for (const id of ['power', 'recon', 'down', 'field', 'sched'])   // the panel redraws after each tick, so find each box afresh
    await inBoard(host, (root, id) => { const box = root.querySelector('#tvSet [data-tv-screen="' + id + '"] input'); if (box.checked) box.click(); }, id);
  await inBoard(host, root => root.getElementById('tvSetDone').click());
  expect(await inBoard(host, root => root.getElementById('tvScr').textContent)).toContain('Video wall');
  expect(await inBoard(host, root => ({grid: getComputedStyle(root.getElementById('tvGrid')).display, wall: root.querySelectorAll('#tvWall .tvwtile').length,
    first: root.querySelector('#tvWall .tvwtile .wst').textContent}))).toEqual({grid: 'none', wall: 2, first: 'Down'});
  if (info.project.name === 'desktop-1440' && process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/tv-wall.png'});
  await page.keyboard.press('Escape');
  expect(state.errors).toEqual([]);
});

// James, 13 Dec 2026 ("blank blue screen when I scroll ... the last pic taken shows slowly ... super fast"): a picture another
// phone already turned into a JPEG is shown from that JPEG, fetched once; going back to the Wall does not fetch it again,
// and a tile still loading shows a shimmer, not a blank.
test('the Wall shows kept JPEGs at once and keeps them when you come back', async ({page}) => {
  const {host, state} = await phoneBoard(page);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const base = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/';
  let thumbGets = 0;
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => route.request().method() === 'OPTIONS' ? route.fulfill({status: 204, headers: cors})
    : route.request().postDataJSON().action === 'drops' ? route.fulfill({status: 200, headers: cors, json: {drops: []}})
    : route.fulfill({status: 200, headers: cors, json: {cameras: [
      {id: 1, unit: 'HELIOS 001', camera: 'HELIOS 001 / Cam 1', placement: 'FIELD', customer: 'Fixture', takenAt: '2026-10-06T17:00:00Z', ok: true, url: base + '1.mp4?token=t', thumb: base + 'thumbs/1-1791306000.jpg?token=t'}]}}));
  await page.route('**/storage/v1/object/sign/camera-wall/thumbs/**', route => { thumbGets++; return route.fulfill({status: 200, headers: {...cors, 'content-type': 'image/jpeg'}, body: Buffer.from([0xff, 0xd8, 0xff, 0xd9])}); });
  await page.route('**/storage/v1/object/sign/camera-wall/1.mp4**', route => route.fulfill({status: 404}));
  await inBoard(host, root => root.getElementById('tabWall').click());
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabWall').hidden), {timeout: 15000}).toBe(true);
  await expect.poll(() => inBoard(host, root => root.querySelector('#wallBody .wtile:not(.wunit) .wpic img')?.getAttribute('src') || '')).toMatch(/^blob:/);
  expect(await inBoard(host, root => root.querySelector('#wallBody .wtile:not(.wunit) .wpic img').classList.contains('wwait'))).toBe(false);
  expect(thumbGets).toBe(1);
  // leave and come back: drawn from memory, no second download
  await inBoard(host, root => root.getElementById('tabBoard')?.click() || root.querySelector('[id^="tab"]').click());
  await inBoard(host, root => root.getElementById('tabWall').click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#wallBody .wtile:not(.wunit) .wpic img')?.getAttribute('src') || '')).toMatch(/^blob:/);
  expect(thumbGets).toBe(1);
  expect(state.errors).toEqual([]);
});

// James, 14 Dec 2026 (9:32 PM, "I Need this video wall to work all the time"): most tiles went black after the wall got
// newer pictures, because each tile dropped the picture it had while the phone made the new one. A tile now shows the
// newest JPEG any device made for that camera at once, with that picture's own (older) time and an updating mark, then the
// current picture takes its place with the current time.
test('the Wall never goes black: an older picture shows with its own time until the new one is ready', async ({page}) => {
  const {host, state} = await phoneBoard(page);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const base = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/';
  // the current picture's JPEG comes late, as on a phone working down a long list; no video decoder is needed here
  let release; const newReady = new Promise(r => { release = r; });
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON();
    if (body.action === 'drops') return route.fulfill({status: 200, headers: cors, json: {drops: []}});
    return route.fulfill({status: 200, headers: cors, json: {cameras: [
      {id: 1, unit: 'HELIOS 001', camera: 'HELIOS 001 / Cam 1', placement: 'FIELD', customer: 'Fixture', takenAt: new Date(Date.now() - 6 * 60000).toISOString(), ok: true,
        url: base + '1.mp4?token=t', thumb: base + 'thumbs/1-1791306000.jpg?token=t', lastThumb: base + 'thumbs/1-1791304200.jpg?token=t', lastThumbAt: new Date(Date.now() - 36 * 60000).toISOString()}]}});
  });
  await page.route('**/storage/v1/object/sign/camera-wall/thumbs/1-1791304200.jpg**', route => route.fulfill({status: 200, headers: {...cors, 'content-type': 'image/jpeg'}, body: Buffer.from([0xff, 0xd8, 0xff, 0xd9])}));
  await page.route('**/storage/v1/object/sign/camera-wall/thumbs/1-1791306000.jpg**', async route => { await newReady; return route.fulfill({status: 200, headers: {...cors, 'content-type': 'image/jpeg'}, body: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9])}); });
  await page.route('**/storage/v1/object/sign/camera-wall/1.mp4**', route => route.fulfill({status: 404}));
  await inBoard(host, root => root.getElementById('tabWall').click());
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabWall').hidden), {timeout: 15000}).toBe(true);
  // the older picture at once, not a dark tile, marked as updating
  await expect.poll(() => inBoard(host, root => root.querySelector('#wallBody .wtile:not(.wunit) .wpic img')?.getAttribute('src') || '')).toMatch(/^blob:/);
  expect(await inBoard(host, root => root.querySelector('#wallBody .wtile:not(.wunit) .wage').classList.contains('wupd'))).toBe(true);
  const olderSrc = await inBoard(host, root => root.querySelector('#wallBody .wtile:not(.wunit) .wpic img').getAttribute('src'));
  // the new picture replaces it with the current time
  release();
  await expect.poll(() => inBoard(host, root => root.querySelector('#wallBody .wtile:not(.wunit) .wage').classList.contains('wupd')), {timeout: 15000}).toBe(false);
  expect(await inBoard(host, root => root.querySelector('#wallBody .wtile:not(.wunit) .wpic img').getAttribute('src'))).not.toBe(olderSrc);
  // and the tile is never dark on the way
  expect(await inBoard(host, root => root.querySelector('#wallBody .wtile:not(.wunit) .wpic img').classList.contains('wnopic'))).toBe(false);
  expect(state.errors).toEqual([]);
});

// James, 13 Dec 2026 ("Still slow. Still not loading them all"): a picture with no kept JPEG is turned into one by the
// phone's own decoder from the clip (no hidden player), and the JPEG is handed back so the next phone gets it at once.
// This case must decode real H.264 bytes. Playwright 1.51's pinned Linux
// headless shell does not provide H.264 (VideoDecoder.isConfigSupported is false
// and HTMLVideoElement.canPlayType returns empty). Use real Chrome for this
// case at every viewport; retain the real clip, decoding and JPEG assertions.
const mediaTest=test.extend({channel:'chrome'});
mediaTest('the Wall turns a clip into a picture with the fast decoder and hands the JPEG back', async ({page}) => {
  const {host, state} = await phoneBoard(page);
  // Fail rather than silently skip a media regression if the installed browser
  // cannot decode the fixture's H.264 Main profile.
  expect(await page.evaluate(async()=>typeof VideoDecoder==='function'&&
    (await VideoDecoder.isConfigSupported({codec:'avc1.4d4016'})).supported)).toBe(true);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const base = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/';
  const clip = (await import('node:fs')).readFileSync(new URL('./fixtures/wall-one-frame.mp4', import.meta.url));
  const thumbs = [];
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON();
    if (body.action === 'drops') return route.fulfill({status: 200, headers: cors, json: {drops: []}});
    if (body.action === 'thumb') { thumbs.push(body); return route.fulfill({status: 200, headers: cors, json: {ok: true, thumb: base + 'thumbs/1-1791306000.jpg?token=t'}}); }
    return route.fulfill({status: 200, headers: cors, json: {cameras: [
      {id: 1, unit: 'HELIOS 001', camera: 'HELIOS 001 / Cam 1', placement: 'FIELD', customer: 'Fixture', takenAt: '2026-10-06T17:00:00Z', ok: true, url: base + '1.mp4?token=t', thumb: null}]}});
  });
  await page.route('**/storage/v1/object/sign/camera-wall/1.mp4**', route => route.fulfill({status: 200, headers: {...cors, 'content-type': 'video/mp4'}, body: clip}));
  await inBoard(host, root => root.getElementById('tabWall').click());
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabWall').hidden), {timeout: 15000}).toBe(true);
  await expect.poll(() => inBoard(host, root => root.querySelector('#wallBody .wtile:not(.wunit) .wpic img')?.getAttribute('src') || '')).toMatch(/^blob:/);
  await expect.poll(() => thumbs.length).toBe(1);
  expect(thumbs[0]).toMatchObject({camera_id: 1, taken_at: '2026-10-06T17:00:00Z'});
  expect(thumbs[0].jpeg.startsWith('/9j/')).toBe(true);
  expect(state.errors).toEqual([]);
});


// James, 13 Dec 2026 ("For the recons ... can't you just use that pic ... for my wall?"): a Recon unit's blank tile
// becomes one tile per detector with its newest photo from the Reconeyez events COS keeps.
test('the Wall shows each Recon detector\'s last photo', async ({page}) => {
  const recon = unit('RII010 - Arcosa', {source: 'reconeyez', state: 'GREEN', cameras: 2, online: 2,
    cameraList: [{name: 'Camera 1: 0695', status: 'online', atSite: true}, {name: 'Camera 2: 136F', status: 'online', atSite: true}]});
  const {host, state} = await phoneBoard(page, [...units, recon]);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const pics = [];
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON();
    if (body.action === 'drops') return route.fulfill({status: 200, headers: cors, json: {drops: []}});
    if (body.action === 'recons') return route.fulfill({status: 200, headers: cors, json: {recons: [
      {id: 69359, device: 'A1', name: 'Camera 1: 0695', unit: 'RII010 - ArcosaAggregate_ConroeNorth', at: '2026-10-06T16:30:36Z', kind: 'alarm', battery: 81, signal: -60},
      {id: 69360, device: 'A2', name: 'Camera 2: 136F', unit: 'RII010 - ArcosaAggregate_ConroeNorth', at: '2026-10-06T16:31:41Z', kind: 'routine', battery: 77, signal: -58},
      {id: 70149, device: 'B1', name: 'Camera 1: F1DC', unit: 'RII005 - Newmark/Gembler', at: '2026-10-06T16:23:23Z', kind: 'alarm', battery: 87, signal: -13}]}});
    if (body.action === 'recon_pic') { pics.push(body.event_id); return route.fulfill({status: 200, headers: {...cors, 'content-type': 'image/jpeg'}, body: Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(200), Buffer.from([0xff, 0xd9])])}); }
    return route.fulfill({status: 200, headers: cors, json: {cameras: []}});
  });
  await inBoard(host, root => root.getElementById('tabWall').click());
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabWall').hidden), {timeout: 15000}).toBe(true);
  // the Recon unit shows its two detectors, not the "Alibi cameras only" tile; RII005 is not on the board, so not shown
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#wallBody .wtile.wrecon .wcap b')].map(b => b.textContent))).toEqual(['Camera 1: 0695', 'Camera 2: 136F']);
  expect(await inBoard(host, root => [...root.querySelectorAll('#wallBody .wtile.wrecon .wkind')].map(b => b.textContent))).toEqual(['Alarm photo', 'Routine photo']);
  expect(await inBoard(host, root => root.querySelector('#wallBody .wtile.wrecon .wcap small').textContent)).toContain('battery 81%');
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#wallBody .wtile.wrecon .wpic img')].map(i => (i.getAttribute('src') || '').slice(0, 5)))).toEqual(['blob:', 'blob:']);
  expect(pics.sort()).toEqual([69359, 69360]);
  // search finds a detector by its name
  await inBoard(host, root => { const i = root.querySelector('#wallBody input.search'); i.value = '136f'; i.dispatchEvent(new Event('input')); });
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#wallBody .wtile')].map(t => t.querySelector('.wcap b').textContent))).toEqual(['Camera 2: 136F']);
  expect(state.errors).toEqual([]);
});

// Look pictures only (SHOT_DIR set): the unit card's menus, the Camera Desk with results and the SD cards tab.
test('look pictures: unit card, Camera Desk, SD cards', async ({page}, info) => {
  test.skip(!process.env.SHOT_DIR, 'pictures only');
  const dir = process.env.SHOT_DIR + '/' + info.project.name;
  const {host, state} = await (async () => {
    const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(units), advancingClock: true});
    const host = app.locator('.cos-board-host'); await expect(host).toBeVisible(); return {host, state};
  })();
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const cam = (unit, camera, verdict, reason, recordedS, extra = {}) => ({id: 1, unit, camera, placement: 'FIELD', customer: 'Fixture customer', verdict, reason, recordedS, motion: 3, weekOld: true, totalMb: 243712, freeMb: 700, at: '2026-10-06T08:00:00Z', ...extra});
  await page.route(/\/functions\/v1\/cos-sd-check(\?|$)/, route => route.request().method() === 'OPTIONS' ? route.fulfill({status: 204, headers: cors}) : route.fulfill({status: 200, headers: cors, json: {
    day: '2026-10-05', checkedAt: '2026-10-06T09:00:00Z', mailed: true, counts: {red: 1, offline: 1, login: 1, amber: 2, green: 2, grey: 1, notChecked: 0},
    schedule: {checkedAt: '2026-10-06T09:00:00Z', watchfulAt: '2026-10-06T06:59:00Z', counts: {gap: 2, extra: 1, match: 118, unlinked: 37}, cameras: [
      {unit: 'HELIOS 001', camera: 'HELIOS 001 / Cam 1', site: 'Mesa Village MHP', watchful: 'Mesa Village MHP', verdict: 'gap', gapMin: 4350, extraMin: 0, gaps: ['Mon 5:00 AM to 7:30 PM', 'Tue 5:00 AM to 7:30 PM', 'Wed 5:00 AM to 7:30 PM', 'Thu 5:00 AM to 7:30 PM'], extras: []},
      {unit: 'SPOTTER 003', camera: 'SPOTTER 003 / Cam 2', site: 'Domain Builders - Metropark Square', watchful: 'Metropark Square', verdict: 'gap', gapMin: 659, extraMin: 0, gaps: ['Sat 6:01 AM to 5:00 PM'], extras: []},
      {unit: 'SPOTTER 002', camera: 'SPOTTER 002 / Cam 2', site: 'Fixture site', watchful: 'Fixture site', verdict: 'extra', gapMin: 0, extraMin: 600, gaps: [], extras: ['Mon 7:00 AM to 5:00 PM']}]},
    cameras: [cam('SPOTTER 002', 'SPOTTER 002 / Cam 1', 'red', 'No video recorded all day', 0, {todo: 'Go to the unit: check the SD card is in and seated. Swap it for a new card if it still shows nothing.'}), cam('SPOTTER 002', 'SPOTTER 002 / Cam 2', 'green', '24 h recorded · 238 GB card', 86400),
      cam('SPOTTER 003', 'SPOTTER 003 / Cam 1', 'amber', 'Only 14 h of 24 h recorded', 50400), cam('SPOTTER 003', 'SPOTTER 003 / Cam 2', 'amber', 'Only 19 h of 24 h recorded', 68400),
      cam('HELIOS 001', 'HELIOS 001 / Cam 1', 'green', '24 h recorded · 238 GB card', 86400), cam('SPOTTER 004', 'SPOTTER 004 / Cam 1', 'grey', 'In the shop · could not reach the camera', null, {placement: 'SHOP', totalMb: null, freeMb: null}),
      cam('SPOTTER 005', 'SPOTTER 005 / Cam 1', 'offline', 'Offline since Dec 10, 3:00 PM. Star4Live shows it offline too.', null, {totalMb: null, freeMb: null, motion: 0, todo: 'Check power and the router at the site. Once it is back online it is checked again that night.'}),
      cam('RANGER 001', 'Ranger 001', 'login', "Online, but the camera did not take any of COS's saved passwords.", null, {totalMb: null, freeMb: null, motion: 0, todo: "IT: the camera's password is not one COS has. Set it back to the company camera password, or give James the new one."})]}}));
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON();
    const json = body.action === 'cameras' ? {cameras: [{id: 415, name: 'SPOTTER 002 / Cam 1', model: 'ALI-PB81-AI-D', port: 1400}, {id: 416, name: 'SPOTTER 002 / Cam 2', model: 'ALI-PB81-AI-D', port: 1500}]}
      : body.action === 'clips' ? {clips: [{camera: 'SPOTTER 002 / Cam 1', begin: Math.floor(Date.UTC(2026, 9, 5, 18) / 1000), seconds: 30, url: 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/incident-review/desk/a.mp4?token=t', by: 'jmartin@camerasonsite.com', at: '2026-10-06T01:00:00Z'}]}
      : body.action === 'search' ? {segments: [{begin: body.begin, end: body.begin + 20000, motion: false}, {begin: body.begin + 25000, end: body.end, motion: false}, {begin: body.begin + 48000, end: body.begin + 48060, motion: true}, {begin: body.begin + 60000, end: body.begin + 60090, motion: true}]}
      : {};
    return route.fulfill({status: 200, headers: cors, json});
  });
  await page.clock.fastForward(15 * 60000 + 5000);
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabSd').hidden), {timeout: 15000}).toBe(true);
  await inBoard(host, root => root.getElementById('tabSd').click());
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#sdBody .sdunit').length)).toBeGreaterThan(0);
  await page.screenshot({path: dir + '-sd.png'});
  await inBoard(host, root => root.querySelector('#sdBody .sdlist').scrollIntoView({block: 'start'}));
  await page.screenshot({path: dir + '-sd-2.png'});
  await inBoard(host, root => root.getElementById('tabSched').click());
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#schedBody .sc-card').length)).toBeGreaterThan(0);
  await page.screenshot({path: dir + '-sched.png'});
  await inBoard(host, root => root.getElementById('tabSd').click());
  await inBoard(host, root => root.querySelector('#sdBody').scrollIntoView({block: 'start'}));
  await inBoard(host, root => root.querySelector('#sdBody .sdopen').click());
  await expect.poll(() => inBoard(host, root => root.getElementById('pname')?.textContent)).toBe('Spotter 002');
  await page.screenshot({path: dir + '-card-1.png'});
  await inBoard(host, root => { const p = root.getElementById('sheet'); p.scrollTop = p.clientHeight * 0.8; });
  await page.screenshot({path: dir + '-card-2.png'});
  await inBoard(host, root => root.querySelector('[aria-controls="cardDesk"]').click());
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#cardDesk .dk-cam').length)).toBe(2);
  await inBoard(host, root => { const d = root.querySelector('#cardDesk input[type=date]'); d.value = '2026-10-05'; d.dispatchEvent(new Event('change')); });
  await inBoard(host, root => [...root.querySelectorAll('#cardDesk .dk-go')].find(b => b.textContent === 'Find recordings').click());
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#cardDesk .dk-bar i').length)).toBe(4);
  await inBoard(host, root => root.getElementById('cardDesk').scrollIntoView({block: 'start'}));
  await page.screenshot({path: dir + '-desk.png'});
  expect(state.errors).toEqual([]);
});

// Look pictures only (SHOT_DIR set): every tab, at each width, for before/after comparison.
test('look pictures: every tab', async ({page}, info) => {
  test.skip(!process.env.SHOT_DIR, 'pictures only');
  const dir = process.env.SHOT_DIR + '/tabs-' + info.project.name;
  const {host} = await (async () => {
    const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(units), advancingClock: true});
    const host = app.locator('.cos-board-host'); await expect(host).toBeVisible(); return {host, state};
  })();
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const ok = json => route => route.request().method() === 'OPTIONS' ? route.fulfill({status: 204, headers: cors}) : route.fulfill({status: 200, headers: cors, json});
  const iso = m => new Date(Date.parse('2026-10-06T17:00:00Z') - m * 60000).toISOString();
  await page.route('**/functions/v1/cos-down-alerts', ok({contract: 'COS_DOWN_ALERTS_V1', at: iso(0), mode: 'dry_run', today: {down: 3, back: 4, emails: 6},
    down: [{unit: 'SPOTTER 002', key: 'SPOTTER:2', site: 'Fixture depot', customer: 'Fixture customer', since: iso(840), confirmed: iso(835), route: 'CUSTOMER', group: 'customer', cls: '110_presumed', customerState: 'held_hours', to: ['office@example.com'], cc: []}],
    checking: [{unit: 'SPOTTER 003', key: 'SPOTTER:3', since: iso(4), lastResult: 'no_answer'}], standing: [], repeat: [{unit: 'SPOTTER 003', key: 'SPOTTER:3', times: 6, last: iso(35), site: 'Fixture yard'}],
    recent: [{unit: 'HELIOS 001', key: 'HELIOS:1', site: 'Fixture yard', started: iso(70), closed: iso(29), route: 'CUSTOMER'}], emails: []}));
  const pic = id => 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/' + id + '.mp4?token=t';
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, ok({cameras: [
    {id: 1, unit: 'HELIOS 001', camera: 'HELIOS 001 / Cam 1', placement: 'FIELD', customer: 'Fixture', takenAt: iso(30), ok: true, url: pic(1)},
    {id: 2, unit: 'SPOTTER 002', camera: 'SPOTTER 002 / Cam 1', placement: 'FIELD', customer: 'Fixture', takenAt: iso(400), ok: false, error: 'camera did not answer', url: pic(2)},
    {id: 3, unit: 'SPOTTER 003', camera: 'SPOTTER 003 / Cam 1', placement: 'FIELD', customer: 'Fixture', takenAt: iso(50), ok: true, url: pic(3)},
    {id: 4, unit: 'SPOTTER 003', camera: 'SPOTTER 003 / Cam 2', placement: 'FIELD', customer: 'Fixture', takenAt: iso(50), ok: true, url: pic(4)}]}));
  await page.route('**/storage/v1/object/sign/camera-wall/**', route => route.fulfill({status: 404}));
  await page.route(/\/functions\/v1\/cos-sd-check(\?|$)/, ok({day: '2026-10-05', checkedAt: iso(500), mailed: true, counts: {red: 1, amber: 1, green: 1, grey: 0, notChecked: 0},
    cameras: [{id: 1, unit: 'SPOTTER 002', camera: 'SPOTTER 002 / Cam 1', placement: 'FIELD', customer: 'Fixture customer', verdict: 'red', reason: 'No video recorded all day', recordedS: 0, motion: 0, weekOld: true, totalMb: 243712, freeMb: 700, at: iso(500)}]}));
  await page.clock.fastForward(15 * 60000 + 5000);
  for (const id of ['tabWall', 'tabDown', 'tabSd']) await inBoard(host, (root, t) => root.getElementById(t).click(), id);
  await page.waitForTimeout(800);
  for (const id of ['tabBoard', 'tabSites', 'tabMap', 'tabCams', 'tabDown', 'tabWall', 'tabSd', 'tabTech', 'tabManager', 'tabPunch', 'tabActivity']) {
    const shown = await inBoard(host, (root, t) => { const b = root.getElementById(t); if (!b || b.hidden) return false; b.click(); return true; }, id);
    if (!shown) continue;
    await page.waitForTimeout(500);
    await page.screenshot({path: dir + '-' + id.slice(3).toLowerCase() + '.png'});
  }
});

test('Punch list prioritizes outages, filters work and opens the right camera and IT panels', async ({page},info) => {
  const value=structuredClone(field);
  const records=[2,3].map(id=>({recordId:'mhelp_product:'+id,productId:String(id),unitNumber:'Spotter 00'+id,category:'Spotter',placement:'FIELD',uploadLifecycle:'UNFLAGGED',customer:'Fixture Homes: Lot '+id}));
  value.uploadInventory={contract:'COS_MHELP_UPLOAD_INVENTORY_V1',source:'mhelpdesk_api',countBasis:'mhelp_product_records_not_unique_physical_units',sourceSha256:'a'.repeat(64),receivedAt:fresh,lastApiReadAt:fresh,
    records,summary:{totalRecords:2,fieldRecords:2,shopRecords:0,unflaggedFieldRecords:2,doNotUseRecords:0,missingRecords:0}};
  const open={id:'11111111-1111-4111-8111-111111111111',unitKey:'SPOTTER 002',unitName:'Spotter 002',result:'Router offline',next:null,managerHelp:false,note:'Check power',by:'Fixture IT',at:fresh,closed:false};
  const {app,state}=await mountFleet(page,info.project.name==='desktop-1024',{field:value,cameraStatus:reportOf(byProductId(units.slice(1,3),commonIds),{troubleshootReports:[open]}),skipInitialFieldCount:true});
  const host=app.locator('.cos-board-host');
  await expect.poll(()=>tiles(host)).toMatchObject({Down:'1','Camera Issues':'1'});
  await inBoard(host,root=>root.getElementById('tabPunch').click());
  const names=()=>inBoard(host,root=>[...root.querySelectorAll('.pl-task .pl-unit')].map(x=>x.textContent));
  await expect.poll(names).toEqual(['Spotter 002','Spotter 003']);
  expect(await inBoard(host,root=>root.querySelector('#punchList .pl-status').textContent)).toBe('Down');
  expect(await inBoard(host,root=>root.getElementById('punchList').textContent)).toContain('SPOTTER 003 / Cam 2');
  expect(await inBoard(host,root=>root.getElementById('punchList').textContent)).not.toMatch(/Troubleshoot|Continue/);
  expect(await inBoard(host,root=>root.getElementById('punchExtra').hidden)).toBe(true);
  await inBoard(host,root=>root.querySelector('.pl-more').click());
  expect(await inBoard(host,root=>root.querySelector('#punchExtra .chip').checkVisibility())).toBe(true);
  await inBoard(host,root=>root.querySelector('.pl-more').click());
  const geometry=await inBoard(host,root=>{
    const p=root.getElementById('viewPunch'), first=p.querySelector('.pl-task');
    return {overflow:p.scrollWidth-p.clientWidth,buttons:[...p.querySelectorAll('button,.fopen')].filter(b=>b.checkVisibility()).map(b=>b.getBoundingClientRect().height),width:first.getBoundingClientRect().width};
  });
  expect(geometry.overflow).toBeLessThanOrEqual(1);
  expect(geometry.width).toBeGreaterThan(270);
  expect(Math.min(...geometry.buttons)).toBeGreaterThanOrEqual(44);
  const search=q=>inBoard(host,(root,q)=>{const i=root.querySelector('#punchTools input');i.focus();i.value=q;i.dispatchEvent(new Event('input'));return root.activeElement===i;},q);
  expect(await search('003')).toBe(true);
  expect(await names()).toEqual(['Spotter 003']);
  await search('does not exist');
  expect(await names()).toEqual([]);
  await search('');
  await inBoard(host,root=>{const i=root.querySelector('#punchTools select');i.value='down';i.dispatchEvent(new Event('change'));});
  expect(await names()).toEqual(['Spotter 002']);
  // The fixture starts with no fix service. Retry using a synthetic tracker response, then
  // verify that reloading the list never sends a link or other write.
  const requests=[];
  await page.route('**/functions/v1/cos-fix-list',async route=>{
    const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'authorization,content-type'};
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    const action=route.request().postDataJSON().action;
    if(action!=='unit_swaps')requests.push(action); // the Unit swaps box reads its own list (#1166); this test counts the Fix list's reads
    const json=action==='trackers'?{contract:'COS_FIX_TRACKER_UNITS_V1',items:[
      {productId:'9001',unitNumber:'Test 9001',customer:'Fixture site',verdict:'needs',need:'no_cos_unit'},
      {productId:'9002',unitNumber:'Test 9002',trackerName:'Test 9002',unitId:'11111111-2222-4333-8444-555555555555',deviceId:'100',verdict:'link'}]}
      : {contract:'COS_FIX_LIST_V1',mhelpHolds:[],recent:[]};
    return route.fulfill({headers,json});
  });
  await expect.poll(()=>inBoard(host,root=>!!root.querySelector('.pl-notice.down button'))).toBe(true);
  await inBoard(host,root=>root.querySelector('.pl-notice.down button').click());
  await expect.poll(()=>requests.length).toBe(2);
  await inBoard(host,root=>{const i=root.querySelector('#punchTools select');i.value='tracker';i.dispatchEvent(new Event('change'));});
  await expect.poll(names).toEqual(['Test 9001','Test 9002']);
  expect(await inBoard(host,root=>root.querySelector('.pl-links strong').textContent)).toContain('Owner only');
  await search('A#9001');
  expect(await names()).toEqual(['Test 9001']);
  expect(await inBoard(host,root=>root.querySelector('.pl-links')===null)).toBe(true);
  await inBoard(host,root=>[...root.querySelectorAll('.pl-task button')].find(b=>b.textContent==='Reload tracker').click());
  await expect.poll(()=>requests).toEqual(['read','trackers','read','trackers']);
  await search('');
  await inBoard(host,root=>{const i=root.querySelector('#punchTools select');i.value='down';i.dispatchEvent(new Event('change'));});
  await inBoard(host,root=>root.querySelector('.pl-task .fgo').click());
  expect(await inBoard(host,root=>root.getElementById('cameraRows').checkVisibility())).toBe(true);
  await inBoard(host,root=>root.querySelector('#panel .close').click());
  await inBoard(host,root=>root.querySelector('[data-list="sent"]').click());
  await inBoard(host,root=>root.querySelector('#punchList .pmain').click());
  expect(await inBoard(host,root=>root.getElementById('sentBox').checkVisibility())).toBe(true);
  expect(state.errors).toEqual([]);
});

test('Fleet holds ambiguous A# claims and uses only a unique mHelp A# for site, map and checks', async ({page}) => {
  const value = structuredClone(field), source = 'a'.repeat(64), payload = 'b'.repeat(64);
  const data = [
    ['123', 'Spotter 023', 'Wrong Customer', 29.2, -95.2],
    ['456', 'Spotter 023', 'Verified Customer', 29.6, -95.6],
    ['789', 'Spotter 024', 'Held Customer', 30.2, -96.2],
  ];
  const address = id => ({street:id+' Synthetic Yard St', city:'Houston', state:'TX', zip:'77064'});
  const records = data.map(([productId, unitNumber, customer]) => ({recordId:'mhelp_product:'+productId, productId, unitNumber, category:'Spotter', placement:'FIELD', uploadLifecycle:'UNFLAGGED', customer, sourceAddress:address(productId)}));
  value.uploadInventory = {contract:'COS_MHELP_UPLOAD_INVENTORY_V1', source:'mhelpdesk_api', countBasis:'mhelp_product_records_not_unique_physical_units', sourceSha256:source, payloadSha256:payload, receivedAt:fresh, lastApiReadAt:fresh, records,
    summary:{totalRecords:3,fieldRecords:3,shopRecords:0,unflaggedFieldRecords:3,doNotUseRecords:0,missingRecords:0}};
  value.mhelpAddressMap = {contract:'COS_MHELP_CENSUS_ADDRESS_MAP_V1', sourceSha256:source, payloadSha256:payload, totalProducts:3, fieldProducts:3, shopProducts:0, verifiedGps:false, liveGps:false, confidence:'mhelpdesk_customer_address_reference_only',
    items:data.map(([productId, unitNumber, customer, latitude, longitude]) => ({productId, sourceRowSha256:'c'.repeat(64), unitNumber, customer, category:'Spotter', placement:'FIELD', lifecycle:'UNFLAGGED', placementHeld:false,
      sourceAddress:address(productId), status:'matched', reason:null, matchedAddress:productId+' SYNTHETIC YARD ST, HOUSTON, TX, 77064',
      latitude, longitude, geocodedAt:fresh, geocodeSource:'us_census_address_range', verified:false, liveGps:false, confidence:'mhelpdesk_address_census_range_unverified'}))};
  const rows = [
    unit('SPOTTER 023', {placement:'SHOP', site:null}),
    unit('SPOTTER 025', {productId:'456', site:'Stale Provider Customer'}),
    unit('SPOTTER 024', {productId:'789'}),
    unit('SPOTTER 026', {productId:'789'}),
    unit('SOLARSPOTTER 023', {productId:'999'}),
  ];
  const {app, state} = await mountFleet(page,false,{cameraStatus:reportOf(rows), field:value, skipInitialFieldCount:true});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const checks = [];
  await page.route('**/functions/v1/cos-operations-pages', async route => {
    const request = route.request();
    if (request.method() !== 'POST' || request.postDataJSON().path !== '/api/product-connections/verify') return route.fallback();
    const {body} = request.postDataJSON();
    checks.push(body);
    return route.fulfill({headers:{'access-control-allow-origin':request.headers().origin || '*'},json:{
      contract:'COS_VERIFY_PRODUCTS_NOW_V1',items:[{productId:'456', status:'online', checkedAt:fresh, reason:'Synthetic exact check'}]
    }});
  });
  await expect.poll(()=>tiles(host)).toEqual({Down:'0','Camera Issues':'0',Unknown:'2',Up:'1'});
  expect(await minis(host)).toContain('4identity held');
  await inBoard(host, root=>root.querySelector('#shoprow .mini:last-child').click());
  const blocked = () => inBoard(host, root=>root.querySelector('#panel .tool.t-ck').disabled);
  const check = () => inBoard(host, root=>root.querySelector('#panel .tool.t-ck').click());
  for (const [name, reason] of [
    ['Spotter 023', 'No A# linked in COS'],
    ['Spotter 024', 'A# 789 is claimed by more than one record'],
    ['Solar Spotter 023', 'A# 999 is not in the current mHelp equipment list'],
  ]) {
    await openUnit(host, name);
    expect(await blocked()).toBe(true);
    expect(await panel(host)).toContain(reason);
    await check();
    await inBoard(host, root=>root.querySelector('#panel .close').click());
  }
  expect(checks).toEqual([]);
  await inBoard(host, root=>root.querySelector('.tile.t-up').click());
  await openUnit(host, 'Spotter 025');
  expect(await panel(host)).toContain('Verified Customer');
  expect(await panel(host)).not.toContain('Stale Provider Customer');
  expect(await panel(host)).toContain('456 Synthetic Yard St');
  expect(await blocked()).toBe(false);
  await check();
  await expect.poll(()=>checks).toEqual([{productIds:['456']}]);
  await expect.poll(()=>panel(host)).toContain('Connection check: Online');
  await inBoard(host, root=>{root.querySelector('#panel .close').click(); root.getElementById('tabMap').click();});
  await expect.poll(()=>inBoard(host, root=>[...root.querySelectorAll('#mapPins .pin')].map(x=>x.getAttribute('aria-label')).sort()))
    .toEqual(['Spotter 023, Unknown', 'Spotter 024, Unknown', 'Spotter 025, Up']);
  await inBoard(host, root=>root.getElementById('tabPunch').click());
  await expect.poll(()=>inBoard(host, root=>root.getElementById('viewPunch').textContent))
    .toContain("Ask the Owner to verify the unit's exact A# in mHelp");
  expect(state.errors).toEqual([]);
});

for(const it of [false,true]) test('dated SD report link opens the exact recording day for '+(it?'IT':'Owner'), async ({page})=>{
  const {app,state}=await mountFleet(page,it,{hash:(it?'&':'?')+'sdReport=2026-10-03#fleet-dashboard',cameraStatus:report,advancingClock:true});
  const host=app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
  const asked=[];
  await page.route(/\/functions\/v1\/cos-sd-check(\?|$)/,route=>{
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
    const {day}=route.request().postDataJSON();asked.push(day||'latest');
    const historical=day==='2026-10-03';
    return route.fulfill({status:200,headers:cors,json:{day:day||'2026-10-05',checkedAt:'2026-10-06T09:00:00Z',mailed:true,
      counts:{red:historical?1:0,green:historical?0:1,offline:0,amber:0,login:0,grey:0,notChecked:0},
      cameras:[{id:1,unit:'HELIOS 001',camera:'Cam 1',placement:'FIELD',verdict:historical?'red':'green',
        reason:historical?'No recordings listed on historical day':'Full recording day',recordedS:historical?0:86400}]}});});
  await page.clock.fastForward(15*60000+5000);
  await expect.poll(()=>inBoard(host,r=>!r.getElementById('viewSd').hidden)).toBe(true);
  await expect.poll(()=>inBoard(host,r=>r.querySelector('#sdBody .sdeyebrow')?.textContent||'')).toContain('Oct 3, 2026');
  expect(asked).toContain('2026-10-03');
  expect(await inBoard(host,r=>r.getElementById('tabSd').textContent)).toBe('SD cards');
  expect(await inBoard(host,r=>r.getElementById('sdBody').textContent)).toContain('No recordings listed on historical day');
  expect(await inBoard(host,r=>r.getElementById('sdBody').textContent)).toContain('Historical recording results');
  await inBoard(host,r=>[...r.querySelectorAll('#sdBody button')].find(b=>b.textContent==='Latest report').click());
  await expect.poll(()=>inBoard(host,r=>r.querySelector('#sdBody .sdeyebrow')?.textContent||'')).toContain('Oct 5, 2026');
  expect(state.errors).toEqual([]);
});
