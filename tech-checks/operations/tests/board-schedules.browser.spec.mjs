import {test, expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

const camera = (id, verdict, fields = {}) => ({
  id, unit: 'SPOTTER 002', camera: 'SPOTTER 002 / Cam ' + id, site: 'Fixture yard', watchful: 'Fixture monitoring',
  cameraAt: '2026-10-06T07:26:00Z', watchfulAt: '2026-10-06T05:59:00Z',
  verdict, gapMin: 0, extraMin: 0, gaps: [], extras: [], ...fields,
});
const unlinked = camera(5, 'unlinked', {watchful: null, watchfulAt: null});
const extras = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => d + ' 5:00 AM to 6:00 PM');
const rows = [
  camera(1, 'gap', {gapMin: 135, gaps: ['Mon 4:00 PM to 6:15 PM'], extraMin: 60, extras: ['Sun 4:00 AM to 5:00 AM']}),
  camera(2, 'extra', {extraMin: 5460, extras}),
  camera(3, 'extra', {extraMin: 5460, extras, cameraAt: '2026-10-06T08:12:00Z'}),
  camera(4, 'match', {gapMin: 12, gaps: ['Tue 1:00 PM to 1:12 PM']}), unlinked,
];
const filters = ['gap', 'extra', 'unlinked', 'match', 'all'];
const unit = {unit: 'SPOTTER 002', placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN',
  cameras: rows.length, online: rows.length, offline: 0, unknown: 0, down: [], onlineInShop: false, publicIp: null, observedAt: fresh,
  cameraList: rows.map(r => ({name: r.camera, status: 'online', atSite: true})), source: 'star4live'};
const cameraStatus = {contract: 'COS_STAR_UNIT_STATUS_V1', units: [unit], counts: countUnits([unit]),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live'};

async function schedules(page, cameras) {
  const {app, state} = await mountFleet(page, false, {cameraStatus, advancingClock: true});
  const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  await page.route(/\/functions\/v1\/cos-sd-check(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    expect(route.request().postDataJSON()).toEqual({action: 'read'});
    const counts = {gap: 0, extra: 0, unlinked: 0, match: 0};
    for (const row of cameras) counts[row.verdict]++;
    return route.fulfill({headers, json: {day: '2026-10-06', cameras: [], counts: {},
      schedule: {counts, cameras, checkedAt: fresh, watchfulAt: fresh}}});
  });
  const host = app.locator('.cos-board-host');
  const click = sel => host.evaluate((el, s) => el.cosBoardRoot.querySelector(s).click(), sel);
  const text = sel => host.evaluate((el, s) => el.cosBoardRoot.querySelector(s)?.innerText, sel);
  const active = () => host.evaluate(el => el.cosBoardRoot.querySelector('#schedBody [data-filter][aria-pressed=true]')?.dataset.filter);
  const cards = () => host.evaluate(el => el.cosBoardRoot.querySelectorAll('#schedBody .sc-card').length);
  await expect(host).toBeVisible();
  await page.clock.fastForward(15 * 60000 + 10);
  await expect.poll(() => host.evaluate(el => !el.cosBoardRoot.getElementById('tabSched').hidden)).toBe(true);
  await click('#tabSched');
  await expect.poll(() => text('#schedBody h2')).toBeTruthy();
  return {host, state, click, text, active, cards};
}

test('Schedules fits every filter, distinguishes extra time from gaps and opens the selected unit', async ({page}) => {
  const cameras = [...rows];
  const {host, state, click, text, active, cards} = await schedules(page, cameras);
  expect(await text('#schedBody h2')).toMatch(/\b1\b/);
  expect(await active()).toBe('gap');
  expect(await text('#schedBody .sc-card')).toContain('2 hr 15 min');
  expect(await text('#schedBody .sc-card')).toContain('Sun · 4:00 AM – 5:00 AM');
  const visible = await host.evaluate(el => {
    const body = el.cosBoardRoot.getElementById('schedBody');
    const box = body.getBoundingClientRect();
    if (body.scrollWidth > body.clientWidth + 1 || box.right > innerWidth + 1) return [];
    return [...body.querySelectorAll('button[data-filter]')].filter(b => {
      const rect = b.getBoundingClientRect();
      return rect.width && rect.left >= box.left - 1 && rect.right <= box.right + 1 && b.scrollWidth <= b.clientWidth + 1;
    }).map(b => b.dataset.filter);
  });
  expect(visible.sort()).toEqual([...filters].sort());
  for (const filter of ['all', 'match', 'unlinked', 'extra']) {
    await click('#schedBody [data-filter="' + filter + '"]');
    expect(await active()).toBe(filter);
    expect(await cards()).toBe(filter === 'all' ? 4 : 1);
  }
  const card = '#schedBody .sc-card';
  expect(await text(card)).toContain('91 hr');
  expect(await text(card)).toContain('Every day · 5:00 AM – 6:00 PM');
  await click(card + ' summary');
  const details = (await text(card + ' details[open]')).replace(/\s+/g, ' ');
  for (const label of [rows[1].camera, rows[2].camera, '2:26 AM', '3:12 AM', '12:59 AM']) expect(details).toContain(label);

  cameras.push(camera(6, 'extra', {extraMin: 30, extras: ['Mon 5:00 AM to 5:30 AM']}));
  await page.clock.fastForward(15 * 60000 + 10);
  await expect.poll(cards).toBe(2);
  expect(await active()).toBe('extra');
  expect(await text(card + ' details[open]')).toContain(rows[2].camera);
  await host.evaluate(el => {
    const input = el.cosBoardRoot.querySelector('#schedBody input[type=search]');
    input.value = 'Cam 4';
    input.dispatchEvent(new Event('input', {bubbles: true}));
  });
  await expect.poll(active).toBe('all');
  expect(await cards()).toBe(1);
  expect(await text(card + ' .sc-names')).toBe('Cam 4');
  expect(await text(card)).not.toContain('Detection gap');
  await click(card + ' summary');
  expect(await text(card)).toContain('12 min/week');
  await click(card + ' .sc-open');
  await expect.poll(() => text('#pname')).toBe('Spotter 002');
  await click('#panel .phead .close');
  expect(await host.evaluate(el => !el.cosBoardRoot.getElementById('viewSched').hidden)).toBe(true);
  expect(await text(card + ' .sc-names')).toBe('Cam 4');
  expect(await cards()).toBe(1);
  expect(state.errors).toEqual([]);
});

test('Schedules never reports a successful comparison for unlinked or empty reports', async ({page}) => {
  const cameras = [unlinked];
  const {text, cards, state} = await schedules(page, cameras);
  expect(await text('#schedBody h2')).toBe('No schedules compared');
  expect(await cards()).toBe(1);
  cameras.length = 0;
  await page.clock.fastForward(15 * 60000 + 10);
  await expect.poll(cards).toBe(0);
  expect(await text('#schedBody h2')).toBe('No schedules compared');
  expect(state.errors).toEqual([]);
});
