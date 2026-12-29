// Up and down on the unit card (James, 28 Dec 2026: "a better grasp on the cameras and locations and when they are up and
// down"). Synthetic answers only: mountFleet blocks every other outside request.
import {test, expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
const unit = {unit: 'SPOTTER 002', placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'RED',
  cameras: 2, online: 1, offline: 1, unknown: 0, down: [], onlineInShop: false, publicIp: '203.0.113.42', observedAt: fresh,
  cameraList: [{name: 'SPOTTER 002 / Cam 1', status: 'offline', atSite: true}, {name: 'SPOTTER 002 / Cam 2', status: 'online', atSite: true}], source: 'star4live'};
const report = {contract: 'COS_STAR_UNIT_STATUS_V1', units: [unit], counts: countUnits([unit]),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live'};
const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) => (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);
const ago = h => new Date(Date.parse(fresh) - h * 3600e3).toISOString();

async function open(page, answer) {
  const {app, state} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const calls = [];
  await page.route(/\/functions\/v1\/cos-down-alerts(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); calls.push(body);
    if (body.action !== 'updown') return route.fulfill({status: 403, headers: cors, json: {error: 'fixture'}});
    return typeof answer === 'number' ? route.fulfill({status: answer, headers: cors, json: {error: 'The history could not be read.'}})
      : route.fulfill({status: 200, headers: cors, json: {updown: answer}});
  });
  const opened = await inBoard(host, root => {
    for (const kind of ['down', 'issues', 'unknown', 'up']) {
      root.querySelector('#tiles .t-' + kind)?.click();
      const row = [...root.querySelectorAll('#list .row')].find(item => item.querySelector('.name')?.textContent === 'Spotter 002');
      if (row) { row.click(); return true; }
    }
    return false;
  });
  expect(opened).toBe(true);
  await expect.poll(() => inBoard(host, root => !!root.querySelector('[aria-controls="cardUpdown"]'))).toBe(true);
  await inBoard(host, root => root.querySelector('[aria-controls="cardUpdown"]').click());
  return {host, state, calls};
}
const text = host => inBoard(host, root => root.querySelector('#cardUpdown')?.textContent || '');

test('each camera says up or down now, every time it went down and for how long', async ({page}) => {
  const answer = {since: ago(24 * 30), cameras: [
    {id: 1, name: 'SPOTTER 002 / Cam 1', first: ago(24 * 40), before: 'up', changes: [
      {state: 'down', at: ago(50)}, {state: 'up', at: ago(47)}, {state: 'down', at: ago(5)}]},
    {id: 2, name: 'SPOTTER 002 / Cam 2', first: ago(24 * 2), before: null, changes: [{state: 'up', at: ago(24 * 2)}]}]};
  const {host, state, calls} = await open(page, answer);
  await expect.poll(() => text(host)).toContain('SPOTTER 002 / Cam 1');
  const t = await text(host);
  for (const words of ['Up and down', '1 of 2 down now', 'Down since', 'Down 2 times', '3 h', 'still down', 'Up since', 'Not down once since', 'Grey stripes'])
    expect(t, words).toContain(words);
  const strip = await inBoard(host, root => ({bars: root.querySelectorAll('#cardUpdown .ud-strip i').length, grey: root.querySelectorAll('#cardUpdown .ud-strip b').length,
    fits: [...root.querySelectorAll('#cardUpdown .ud-cam')].every(c => c.getBoundingClientRect().right <= innerWidth + 1)}));
  expect(strip).toEqual({bars: 2, grey: 1, fits: true});
  expect(calls.filter(c => c.action === 'updown').map(c => c.unit)).toContain('SPOTTER 002');
  if (process.env.SHOT_DIR) {
    const clip = await inBoard(host, root => { const el = root.querySelector('#cardUpdown'); el.scrollIntoView({block: 'start'});
      const r = el.getBoundingClientRect(), y = Math.max(0, r.y); return {x: Math.max(0, r.x), y, width: r.width, height: Math.min(r.height, innerHeight - y)}; });
    await page.screenshot({path: `${process.env.SHOT_DIR}/updown-${page.viewportSize().width}.png`, clip});
  }
  expect(state.errors).toEqual([]);
});

test('a history that cannot be read says so and offers Try again; it never shows up or down', async ({page}) => {
  const {host} = await open(page, 503);
  await expect.poll(() => text(host)).toContain('Could not be read');
  expect(await text(host)).not.toMatch(/Down since|Up since/);
  expect(await inBoard(host, root => [...root.querySelectorAll('#cardUpdown button')].map(b => b.textContent))).toContain('Try again');
});
