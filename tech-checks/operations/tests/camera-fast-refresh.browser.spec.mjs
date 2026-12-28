import {expect, test} from '@playwright/test';
import {countUnits} from '../shared/starUnitStatus.ts';
import {field, mountFleet, now} from './fleet-dashboard-fixtures.mjs';

// All browser projects use the synthetic Fleet frame. Its default route blocks external calls.
const unit = 'HELIOS 011', productId = '9100011', site = 'Synthetic test yard';
const iso = offset => new Date(now + offset).toISOString();
const observed = iso(-60_000);
const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
const ids = [41001, 41002];
const ip = '203.0.113.11';
const cameras = ids.map((id, i) => ({id, name: unit + ' / Cam 00' + (i + 1), port: 1400 + i * 100}));
const uploadInventory = {
  contract: 'COS_MHELP_UPLOAD_INVENTORY_V1', source: 'mhelpdesk_api',
  countBasis: 'mhelp_product_records_not_unique_physical_units', sourceSha256: 'b'.repeat(64),
  receivedAt: observed, lastApiReadAt: observed,
  records: [{productId, recordId: 'mhelp_product:' + productId, unitNumber: unit, placement: 'FIELD',
    category: 'Helios', customer: site, uploadLifecycle: 'UNFLAGGED', binding: {state: 'linked', reason: null}}],
  summary: {totalRecords: 1, fieldRecords: 1, shopRecords: 0, unflaggedFieldRecords: 1, doNotUseRecords: 0, missingRecords: 0},
};

function report() {
  const cameraList = cameras.map(({name, port}) => ({name, port, atSite: true, status: 'offline'}));
  const units = [{
    unit, productId, site, placement: 'FIELD', siteNamePending: false, source: 'star4live',
    publicIp: ip, observedAt: observed, deviceIds: ids.map(String), cameraList,
    state: 'RED', cameras: 2, online: 0, offline: 2, unknown: 0,
    onlineInShop: false, down: cameraList.map(({name, status}) => ({name, status})),
  }];
  return {
    contract: 'COS_STAR_UNIT_STATUS_V1', units, counts: countUnits(units), refreshedAt: observed, source: 'Star4Live',
    feed: {provider: 'star4live', syncedAt: observed, status: 'ok', enabled: true, fresh: true, ageMs: 60_000},
    handEditsRead: true, otherSourcesRead: true, canEdit: true,
  };
}

const inside = (host, fn) => host.evaluate((el, src) => (0, eval)('(' + src + ')')(el.cosBoardRoot), fn.toString());
const counts = host => inside(host, root => Object.fromEntries(['up', 'issues', 'down', 'unknown'].map(key => [
  key, Number(root.querySelector('#tiles .t-' + key + ' .num')?.textContent),
])));
const down = {up: 0, issues: 0, down: 1, unknown: 0};
const up = {up: 1, issues: 0, down: 0, unknown: 0};
const statuses = host => inside(host, root => Array.from(root.querySelectorAll('#cameraRows .cam .cst')).slice(0, 2).map(e => e.textContent.trim()));
const warning = host => inside(host, root => root.querySelector('#panel #cameraEvidence')?.textContent || '');
const fits = host => inside(host, root => {
  const button = root.getElementById('unitRefresh'), box = root.getElementById('cameraEvidence');
  return button?.getBoundingClientRect().height >= 43 && [button, box].every(el => {
    const rect = el?.getBoundingClientRect();
    return rect?.width > 0 && rect.left >= -1 && rect.right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1;
  });
});

function rows(offset = 0, answered = true) {
  return cameras.map(({id, port}) => ({
    unit, pid: productId, id, port, ip, at: iso(offset), star: 'offline',
    direct: answered, frameAt: answered ? iso(offset) : null, misses: answered ? 0 : 2,
  }));
}

async function openCard(page, it = false) {
  const {app, state} = await mountFleet(page, it, {
    field: {...field, uploadInventory}, cameraStatus: report(), advancingClock: true, skipInitialFieldCount: true,
  });
  const server = {reads: 0, checks: [], saved: [], pending: null, rejectIdentity: false};
  await page.route(/\/functions\/v1\/cos-camera-pulse(\?|$)/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const req = route.request().postDataJSON();
    if (req.action === 'read') {
      server.reads++;
      return route.fulfill({headers, json: {ok: true, rows: server.saved}});
    }
    server.checks.push({method: route.request().method(), body: req});
    if (server.pending) await server.pending;
    if (server.rejectIdentity) return route.fulfill({headers,status:409,json:{error:"No verified direct camera link for this A#."}});
    return route.fulfill({headers, json: {ok: true, rows: rows()}});
  });
  // No picture or port read can accidentally supply the two direct signals in this test.
  await page.route(/\/functions\/v1\/cos-camera-(wall|recheck)(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const {action} = route.request().postDataJSON();
    return route.fulfill({headers, json: action === 'read' ? {cameras: []} : {[action]: []}});
  });
  await page.reload();
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => counts(host)).toEqual(down);
  await inside(host, root => root.querySelector('#tiles .t-down').click());
  await expect.poll(() => inside(host, root => root.querySelector('#list .row .name')?.textContent)).toBe('Helios 011');
  await inside(host, root => root.querySelector('#list .row').click());
  await expect.poll(() => inside(host, root => root.querySelector('#panel #unitRefresh')?.textContent)).toMatch(/refresh unit/i);
  await expect.poll(() => server.reads).toBeGreaterThan(0);
  return {host, server, state};
}

async function refresh({host, server}) {
  let release;
  server.pending = new Promise(resolve => { release = resolve; });
  try {
    await inside(host, root => {
      root.getElementById('unitRefresh').click();
      // Use the current node in case the first click repainted the panel.
      root.getElementById('unitRefresh')?.click();
    });
    await expect.poll(() => server.checks.length).toBe(1);
    expect(await inside(host, root => root.getElementById('unitRefresh')?.disabled)).toBe(true);
    expect(await counts(host)).toEqual(down);
  } finally { release(); }
  await expect.poll(() => counts(host)).toEqual(up);
  expect(server.checks).toEqual([{method: 'POST', body: {action: 'check', unit, pid: productId}}]);
  expect(await statuses(host)).toEqual(['Online', 'Online']);
  expect(await warning(host)).toMatch(/Star4Live offline/i);
  expect(await warning(host)).toMatch(/2 of 3/i);
  await expect.poll(() => fits(host)).toBe(true);
}

async function pollSaved(page) {
  const response = page.waitForResponse(r => /\/functions\/v1\/cos-camera-pulse(\?|$)/.test(r.url())
    && r.request().method() === 'POST' && r.request().postDataJSON()?.action === 'read');
  await page.clock.fastForward(61_000);
  await (await response).finished();
}

test('Owner refreshes once, sees the monitoring warning and keeps the result across an empty poll until expiry', async ({page}) => {
  const card = await openCard(page);
  const {host, server, state} = card;
  await refresh(card);
  await pollSaved(page);
  expect(await counts(host)).toEqual(up);
  expect(await warning(host)).toMatch(/Star4Live offline/i);
  // After 150 seconds the direct evidence expires. The original cloud reading is still fresh.
  await page.clock.fastForward(120_000);
  await expect.poll(() => counts(host)).toEqual(down);
  expect(await statuses(host)).toEqual(['Offline', 'Offline']);
  expect(await warning(host)).not.toMatch(/2 of 3/i);
  expect(server.checks).toHaveLength(1);
  expect(state.errors).toEqual([]);
});

test('IT keeps newer camera responses when a background read returns an older outage', async ({page}) => {
  const card = await openCard(page, true);
  const {host, server, state} = card;
  await refresh(card);
  // The read is still within the freshness window. Its earlier time is the only reason to reject it.
  server.saved = rows(-10_000, false);
  await pollSaved(page);
  // Observe a subsequent paint so assertions cannot pass on the pre-poll display.
  await pollSaved(page);
  expect(await counts(host)).toEqual(up);
  expect(await statuses(host)).toEqual(['Online', 'Online']);
  expect(await warning(host)).toMatch(/Star4Live offline/i);
  expect(server.checks).toHaveLength(1);
  expect(state.errors).toEqual([]);
});

test('missing verified direct target is actionable, with no unverified fallback', async ({page}) => {
  const {host,server,state}=await openCard(page);
  server.rejectIdentity=true;
  await inside(host, root => root.getElementById('unitRefresh').click());
  await expect.poll(() => inside(host, root => root.querySelector('#panel')?.textContent)).toMatch(/No verified direct camera link.*Check the swap.*camera serials/i);
  expect(await counts(host)).toEqual(down);
  expect(server.checks).toHaveLength(1);
  expect(state.errors).toEqual([]);
});

test('swap conflict holds field status and fresh picture controls even when replacement is in shop', async ({page}) => {
  const feed=report(), replacement='HELIOS 052', pid='9100052';
  const original=feed.units[0];
  feed.units.push({...original,unit:replacement,productId:pid,placement:'SHOP',onlineInShop:true,
    state:'GREEN',online:2,offline:0,deviceIds:['42001','42002'],
    cameraList:cameras.map(({name,port})=>({name:name.replace(unit,replacement),port,atSite:false,status:'online'})),down:[]});
  feed.counts=countUnits(feed.units);
  const inventory={...uploadInventory,records:[...uploadInventory.records,
    {...uploadInventory.records[0],productId:pid,recordId:'mhelp_product:'+pid,unitNumber:replacement,placement:'SHOP'}],
    summary:{...uploadInventory.summary,totalRecords:2,shopRecords:1}};
  const {app,state}=await mountFleet(page,false,{field:{...field,uploadInventory:inventory},cameraStatus:feed,advancingClock:true,skipInitialFieldCount:true});
  const host=app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(()=>counts(host)).toEqual({up:0,issues:0,down:0,unknown:1});
  await inside(host,root=>root.querySelector('#tiles .t-unknown').click());
  await expect.poll(()=>inside(host,r=>r.querySelector('#list .row .pill')?.textContent)).toMatch(/Swap \/ identity pending/i);
  await inside(host,r=>r.querySelector('#list .row').click());
  await expect.poll(()=>inside(host,r=>r.getElementById('panel')?.textContent)).toMatch(/another unit claims the same camera IP and port/i);
  expect(await inside(host,r=>r.querySelector('#panel .tools .tool')?.disabled)).toBe(true);
  expect(state.errors).toEqual([]);
});
