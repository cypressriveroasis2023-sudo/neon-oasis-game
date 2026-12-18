import {expect, test} from '@playwright/test';
import {countUnits} from '../shared/starUnitStatus.ts';
import {field, fresh, mountFleet, now} from './fleet-dashboard-fixtures.mjs';

// The regular Playwright phone and desktop projects run these same synthetic checks.
const unit = 'HELIOS 011';
const productId = '9100011';
const cameraList = [
  {name: unit + ' / Cam 001', port: 1400, atSite: true, status: 'offline'},
  {name: unit + ' / Cam 002', port: 1500, atSite: true, status: 'online'},
];
const ids = [41001, 41002];
const site = 'Synthetic yard';
const units = [{
  unit, productId, placement: 'FIELD', site, siteNamePending: false, source: 'star4live',
  deviceIds: ids.map(String), cameraList, publicIp: '203.0.113.11', observedAt: fresh,
  state: 'YELLOW', cameras: 2, online: 1, offline: 1, unknown: 0, onlineInShop: false,
  down: [{name: cameraList[0].name, status: 'offline'}],
}];
const cameraStatus = {
  contract: 'COS_STAR_UNIT_STATUS_V1', units, counts: countUnits(units), refreshedAt: fresh, source: 'Star4Live',
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: now - Date.parse(fresh)},
  handEditsRead: true, otherSourcesRead: true, canEdit: true,
};
const uploadInventory = {
  contract: 'COS_MHELP_UPLOAD_INVENTORY_V1', source: 'mhelpdesk_api',
  countBasis: 'mhelp_product_records_not_unique_physical_units', sourceSha256: 'a'.repeat(64),
  receivedAt: fresh, lastApiReadAt: fresh,
  records: [{productId, recordId: 'mhelp_product:' + productId, placement: 'FIELD', customer: site,
    category: 'Helios', unitNumber: unit, uploadLifecycle: 'UNFLAGGED', binding: {state: 'linked', reason: null}}],
  summary: {totalRecords: 1, fieldRecords: 1, shopRecords: 0, unflaggedFieldRecords: 1, doNotUseRecords: 0, missingRecords: 0},
};
const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
const iso = minutesAgo => new Date(now - minutesAgo * 60_000).toISOString();
const inside = (host, fn) => host.evaluate((el, src) => (0, eval)('(' + src + ')')(el.cosBoardRoot), fn.toString());
const evidence = host => inside(host, root => {
  const box = root.querySelector('#panel #cameraEvidence');
  return box && !box.closest('[hidden]') ? box.textContent : '';
});
const firstCamera = host => inside(host, root => root.querySelector('#cameraRows .cam .cst')?.textContent.trim());
const counts = host => inside(host, root => ['up', 'issues', 'down'].map(key => Number(root.querySelector('#tiles .t-' + key + ' .num')?.textContent)));

async function openCard(page, {id = ids[0], age = 1, starLive = true, legacy = false, advance = false} = {}) {
  const {app, state} = await mountFleet(page, false, {
    field: {...field, uploadInventory}, advancingClock: advance,
    cameraStatus: legacy ? {...cameraStatus,units:[{...units[0],deviceIds:undefined}]} : cameraStatus, skipInitialFieldCount: true,
  });
  const calls = [];
  const image = {id, unit, camera: cameraList[0].name, customer: site, placement: 'FIELD',
    ok: true, takenAt: iso(age), triedAt: iso(age), url: null, thumb: null, error: null};
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const {action} = route.request().postDataJSON();
    calls.push(action);
    const json = action === 'read' ? {cameras: [image]} : {[action]: []};
    return route.fulfill({headers, json});
  });
  await page.route(/\/functions\/v1\/cos-camera-recheck(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const req = route.request().postDataJSON();
    // No saved port evidence. The picture is the only independent proof of a response.
    if (req.action === 'read') {
      calls.push('ports');
      return route.fulfill({headers, json: {cameras:legacy ? cameraList.map(({name,port,status},i)=>({
        id:ids[i],name,unit,port,open:null,at:null,star:status,starAt:fresh,
      })) : []}});
    }
    calls.push(req);
    const cameras = cameraList.map(({name, port}, i) => ({
      name, id: ids[i], port, open: starLive, web: starLive ? 200 : null,
      star: 'online', starLive, verdict: 'online', starOnlineAt: starLive ? iso(0) : iso(65),
    }));
    return route.fulfill({headers, json: {ok: true, unit, checkedAt: iso(0), starRead: starLive, cameras}});
  });
  // The fixture blocks outside requests. Reload once so the first reads use our added routes.
  await page.reload();
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => calls.includes('avigs')).toBe(true);
  await expect.poll(() => counts(host)).toEqual([0, 1, 0]);
  await inside(host, root => root.querySelector('#tiles .t-issues').click());
  await expect.poll(() => inside(host, root => root.querySelector('#list .row .name')?.textContent)).toBe('Helios 011');
  await inside(host, root => root.querySelector('#list .row').click());
  await expect.poll(() => inside(host, root => root.getElementById('pname')?.textContent)).toBe('Helios 011');
  return {host, state, calls};
}

async function recheck({host, calls}) {
  await inside(host, root => {
    if (!root.getElementById('cameraRows').getClientRects().length)
      root.querySelector('[aria-controls="cameraRows"]').click();
  });
  await expect.poll(() => inside(host, root => {
    const row = root.getElementById('cameraRows');
    const box = row.querySelector('.recheck button')?.getBoundingClientRect();
    return !!box && box.height >= 43 && box.right <= innerWidth + 1 && row.scrollWidth <= row.clientWidth + 1;
  })).toBe(true);
  await inside(host, root => root.querySelector('#cameraRows .recheck button').click());
  await expect.poll(() => calls.filter(call => call.action === 'check')).toEqual([{action: 'check', unit}]);
  await expect.poll(() => inside(host, root => root.querySelector('#cameraRows .recheck button')?.disabled)).toBe(false);
}

test('a recent COS picture explains the Star4Live outage until that camera reports online', async ({page}) => {
  const card = await openCard(page);
  const {host, state} = card;
  await expect.poll(() => evidence(host)).toMatch(/COS picture/i);
  expect(await evidence(host)).toMatch(/Star4Live offline/i);
  await expect.poll(() => firstCamera(host)).toBe('Reachable');
  expect(await counts(host)).toEqual([0, 1, 0]);
  await expect.poll(() => inside(host, root => {
    const box = root.getElementById('cameraEvidence');
    const pos = box.getBoundingClientRect();
    return pos.width > 0 && pos.left >= -1 && pos.right <= innerWidth + 1 && box.scrollWidth <= box.clientWidth + 1;
  })).toBe(true);
  await recheck(card);
  await expect.poll(() => firstCamera(host)).toBe('Online');
  await expect.poll(() => counts(host)).toEqual([1, 0, 0]);
  expect(await evidence(host)).toBe('');
  expect(await inside(host, root => root.querySelectorAll('#list .row').length)).toBe(0);
  expect(state.errors).toEqual([]);
});

for (const [reason, params] of [['a different device ID', {id: 41999}], ['an old capture time', {age: 40}]]) {
  test('a picture with ' + reason + ' and a cached online answer cannot clear a camera issue', async ({page}) => {
    const card = await openCard(page, {...params, starLive: false});
    const {host, state} = card;
    await expect.poll(() => firstCamera(host)).toBe('Offline');
    expect(await evidence(host)).not.toMatch(/COS picture/i);
    await recheck(card);
    expect(await firstCamera(host)).toBe('Offline');
    expect(await counts(host)).toEqual([0, 1, 0]);
    expect(await evidence(host)).not.toMatch(/COS picture/i);
    expect(state.errors).toEqual([]);
  });
}


test('the live feed without device IDs verifies a picture through the exact camera check and picks up recovery',async({page})=>{
  const card=await openCard(page,{legacy:true});
  await expect.poll(()=>evidence(card.host)).toMatch(/COS picture/);
  await recheck(card);
  await expect.poll(()=>counts(card.host)).toEqual([1,0,0]);
  expect(await evidence(card.host)).toBe('');
  expect(card.state.errors).toEqual([]);
});

test('a visible problem card reads saved status within a minute without starting a camera check',async({page})=>{
  const card=await openCard(page,{legacy:true,advance:true});
  const {host,calls}=card;
  await expect.poll(()=>evidence(host)).toMatch(/Star4Live offline/);
  const before=calls.filter(c=>c==='ports').length;
  await page.clock.fastForward(61000);
  await expect.poll(()=>calls.filter(c=>c==='ports').length).toBeGreaterThan(before);
  expect(calls.filter(c=>c?.action==='check')).toEqual([]);
  expect(card.state.errors).toEqual([]);
});
