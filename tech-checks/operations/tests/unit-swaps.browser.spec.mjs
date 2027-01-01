// Unit swaps on the Fix list (James, 1 Jan 2027: "My way every time", then "A"). COS keeps its own record of each swap
// and follows it on the holiday lists; the mHelp API cannot move a unit, so each swap says what to change in mHelp.
import {test, expect} from '@playwright/test';
import {mountFleet, field, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

const unit = (name, extra = {}) => ({
  unit: name, placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN',
  cameras: 1, online: 1, offline: 0, unknown: 0, down: [], onlineInShop: false, publicIp: null, observedAt: fresh,
  cameraList: [{name: name + ' / Cam 1', status: 'online', atSite: true}], source: 'star4live', ...extra,
});
const rows = [unit('SPOTTER 002', {productId: '2'}), unit('SPOTTER 003', {productId: '3'})];
const value = structuredClone(field);
const records = [2, 3].map(id => ({recordId: 'mhelp_product:' + id, productId: String(id), unitNumber: 'Spotter 00' + id, category: 'Spotter', placement: 'FIELD', uploadLifecycle: 'UNFLAGGED', customer: 'Fixture Homes: Lot ' + id}));
value.uploadInventory = {contract: 'COS_MHELP_UPLOAD_INVENTORY_V1', source: 'mhelpdesk_api', countBasis: 'mhelp_product_records_not_unique_physical_units', sourceSha256: 'a'.repeat(64), receivedAt: fresh, lastApiReadAt: fresh,
  records, summary: {totalRecords: 2, fieldRecords: 2, shopRecords: 0, unflaggedFieldRecords: 2, doNotUseRecords: 0, missingRecords: 0}};
const report = {contract: 'COS_STAR_UNIT_STATUS_V1', units: rows, counts: countUnits(rows),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live'};
const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) => (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);

const swap = (id, extra) => ({id, old: 'SPOTTER 292', new: 'SPOTTER 245', site: 'Fixture Builders: Lot 9', source: 'cos', note: null,
  by: 'Fixture Owner (Owner, Fix list)', at: fresh, cancelledAt: null, cancelledBy: null, newAt: null, oldAt: 'Fixture Builders: Lot 9',
  mhelp: 'to_fix', newIn: true, oldOut: true, ...extra});

async function swapServer(page) {
  const server = {asks: [], list: [swap(1, {old: 'SOLARSPOTTER 059', new: 'SOLARSPOTTER 052', source: 'techcheck', by: 'Fixture Tech (Tech Check swap)',
    mhelp: 'done', newIn: false, oldOut: false, newAt: 'Fixture Builders: Lot 9', oldAt: null})]};
  await page.route('**/functions/v1/cos-fix-list', async route => {
    const headers = {'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST,OPTIONS', 'access-control-allow-headers': 'authorization,content-type'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const body = route.request().postDataJSON();
    server.asks.push(body);
    if (body.action === 'unit_swaps') return route.fulfill({headers, json: {contract: 'COS_UNIT_SWAPS_V1', swaps: server.list}});
    if (body.action === 'unit_swap_log') {
      if (/999/.test(body.new)) return route.fulfill({headers, status: 400, json: {error: 'COS does not know the unit that went in (Spotter 999).'}});
      const row = {id: 2, old_unit: body.old.toUpperCase(), new_unit: body.new.toUpperCase()};
      server.list = [swap(2, {old: row.old_unit, new: row.new_unit, note: body.note || null}), ...server.list];
      return route.fulfill({headers, json: {contract: 'COS_UNIT_SWAP_LOGGED_V1', swap: row}});
    }
    if (body.action === 'unit_swap_cancel') {
      server.list = server.list.map(s => s.id === body.id ? {...s, cancelledAt: fresh, cancelledBy: 'Fixture Owner (Owner, Fix list)'} : s);
      return route.fulfill({headers, json: {contract: 'COS_UNIT_SWAP_CANCELLED_V1', swap: {id: body.id}}});
    }
    if (body.action === 'trackers') return route.fulfill({headers, json: {contract: 'COS_FIX_TRACKER_UNITS_V1', items: []}});
    return route.fulfill({headers, json: {contract: 'COS_FIX_LIST_V1', mhelpHolds: [], recent: []}});
  });
  return server;
}

test('the Fix list logs a unit swap, says what to change in mHelp, and can take it back', async ({page}, info) => {
  let server;
  const {app, state} = await mountFleet(page, false, {field: value, cameraStatus: report, skipInitialFieldCount: true, installRoutes: async p => { server = await swapServer(p); }});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await inBoard(host, root => root.getElementById('tabPunch').click());
  const box = () => inBoard(host, root => root.querySelector('.uswap')?.textContent || '');
  await expect.poll(box).toContain('SOLARSPOTTER 059 → SOLARSPOTTER 052');
  expect(await box()).toContain('mHelp is up to date');
  expect(await box()).toContain('Tech Check swap by Fixture Tech');

  // A unit COS does not know: the server's reason is shown, nothing is added.
  const type = (label, text) => inBoard(host, (root, [l, t]) => { const i = root.querySelector('.uswap input[aria-label="' + l + '"]'); i.value = t; i.dispatchEvent(new Event('input')); }, [label, text]);
  await type('Came out', 'Spotter 292'); await type('Went in', 'Spotter 999');
  await inBoard(host, root => root.querySelector('.uswap form').requestSubmit());
  await expect.poll(box).toContain('does not know the unit that went in');

  await type('Went in', 'Spotter 245'); await type('Swap note', 'Hartwood at Windstone');
  await inBoard(host, root => root.querySelector('.uswap form').requestSubmit());
  await expect.poll(box).toContain('Logged SPOTTER 292 → SPOTTER 245');
  expect(server.asks.find(a => a.action === 'unit_swap_log' && a.new === 'Spotter 245')).toEqual({action: 'unit_swap_log', old: 'Spotter 292', new: 'Spotter 245', note: 'Hartwood at Windstone'});
  const card = () => inBoard(host, root => [...root.querySelectorAll('.uswap .usc')].map(c => c.textContent));
  const first = (await card())[0];
  expect(first).toContain('Fix in mHelp');
  expect(first).toContain('Put SPOTTER 245 on Fixture Builders: Lot 9 (mHelp has it in the shop).');
  expect(first).toContain('Take SPOTTER 292 off Fixture Builders: Lot 9');
  expect(await box()).toContain('1 to fix in mHelp');
  expect(await box()).not.toMatch(/\d+\.\d+\.\d+\.\d+/); // never an IP
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/unit-swaps-' + info.project.name + '.png'});

  // Take it back: two taps.
  const takeBack = () => inBoard(host, root => [...root.querySelectorAll('.uswap .usc')][0].querySelector('button').click());
  await takeBack();
  expect((await card())[0]).toContain('Tap again to take it back');
  expect(server.asks.some(a => a.action === 'unit_swap_cancel')).toBe(false);
  await takeBack();
  await expect.poll(box).toContain('Taken back');
  expect(server.asks.filter(a => a.action === 'unit_swap_cancel')).toEqual([{action: 'unit_swap_cancel', id: 2}]);

  const geometry = await inBoard(host, root => {
    const p = root.getElementById('viewPunch'), b = root.querySelector('.uswap');
    return {overflow: p.scrollWidth - p.clientWidth, width: b.getBoundingClientRect().width,
      buttons: [...b.querySelectorAll('button')].filter(x => x.checkVisibility()).map(x => x.getBoundingClientRect().height)};
  });
  expect(geometry.overflow).toBeLessThanOrEqual(1);
  expect(geometry.width).toBeGreaterThan(300);
  expect(Math.min(...geometry.buttons)).toBeGreaterThanOrEqual(40);
  expect(state.errors).toEqual([]);
});

// James, 1 Jan 2027 ("There can't be a mistake when swapping equipment"): the Board follows a swap only when the server marks
// it follow; a swap COS does not trust moves nothing.
const moveRows = [unit('SPOTTER 292', {productId: '292', site: 'Fixture Builders: Lot 9'}),
  unit('SPOTTER 245', {productId: '245', placement: 'SHOP', site: ''}), unit('SPOTTER 111', {productId: '111', placement: 'SHOP', site: ''})];
const moveValue = structuredClone(field);
const moveRecords = [
  {recordId: 'mhelp_product:292', productId: '292', unitNumber: 'Spotter 292', category: 'Spotter', placement: 'FIELD', uploadLifecycle: 'UNFLAGGED', customer: 'Fixture Builders: Lot 9'},
  {recordId: 'mhelp_product:245', productId: '245', unitNumber: 'Spotter 245', category: 'Spotter', placement: 'SHOP', uploadLifecycle: 'UNFLAGGED', customer: ''},
  {recordId: 'mhelp_product:111', productId: '111', unitNumber: 'Spotter 111', category: 'Spotter', placement: 'SHOP', uploadLifecycle: 'UNFLAGGED', customer: ''}];
moveValue.uploadInventory = {...value.uploadInventory, records: moveRecords,
  summary: {totalRecords: 3, fieldRecords: 1, shopRecords: 2, unflaggedFieldRecords: 1, doNotUseRecords: 0, missingRecords: 0}};
const moveReport = {...report, units: moveRows, counts: countUnits(moveRows)};

for (const followed of [true, false]) test('the Board ' + (followed ? 'follows a swap the server trusts' : 'does not move anything for a swap the server does not trust'), async ({page}) => {
  const list = [swap(5, {newIn: true, oldOut: true, newAt: null, follow: followed, ok: followed, proof: 'none', conflict: followed ? null : 'new_twice'})];
  const routes = p => p.route('**/functions/v1/cos-fix-list', async route => {
    const headers = {'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST,OPTIONS', 'access-control-allow-headers': 'authorization,content-type'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const body = route.request().postDataJSON();
    if (body.action === 'unit_swaps') return route.fulfill({headers, json: {contract: 'COS_UNIT_SWAPS_V1', swaps: list}});
    if (body.action === 'trackers') return route.fulfill({headers, json: {contract: 'COS_FIX_TRACKER_UNITS_V1', items: []}});
    return route.fulfill({headers, json: {contract: 'COS_FIX_LIST_V1', mhelpHolds: [], recent: []}});
  });
  const {app, state} = await mountFleet(page, false, {field: moveValue, cameraStatus: moveReport, skipInitialFieldCount: true, installRoutes: routes});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const find = async q => {
    await inBoard(host, (root, t) => { const i = root.getElementById('q'); i.value = t; i.dispatchEvent(new Event('input')); }, q);
    return inBoard(host, root => root.getElementById('list').textContent || '');
  };
  if (followed) {
    await expect.poll(() => find('Spotter 292')).toContain('Swapped out');
    expect(await find('Spotter 292')).not.toContain('Fixture Builders: Lot 9');
    await expect.poll(() => find('Spotter 245')).toContain('Swapped in');
    expect(await find('Spotter 245')).toContain('Fixture Builders: Lot 9');
  } else {
    await expect.poll(() => find('Spotter 292')).toContain('Fixture Builders: Lot 9');
    await page.waitForTimeout(500);
    expect(await find('Spotter 292')).not.toContain('Swapped');
    expect(await find('Spotter 245')).not.toContain('Swapped');
    await inBoard(host, root => root.getElementById('tabPunch').click());
    await expect.poll(() => inBoard(host, root => root.querySelector('.uswap')?.textContent || '')).toContain('COS is not following this swap');
  }
  expect(await find('Spotter 111')).not.toContain('Swapped');
  expect(state.errors).toEqual([]);
});
