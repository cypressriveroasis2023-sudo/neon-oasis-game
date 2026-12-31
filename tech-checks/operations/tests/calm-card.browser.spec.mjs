// James, 30 Dec 2026: "glitches so bad i cant work ... kicks me out of where i was". A background redraw of the board must leave
// the reader where they were on an open card: same scroll, and what they typed and have not saved yet.
import {test, expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

const unit = {unit: 'SNIPER 193', placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN',
  cameras: 1, online: 1, offline: 0, unknown: 0, down: [], onlineInShop: false, publicIp: '203.0.113.65', observedAt: fresh, source: 'ip_check'};
const report = {contract: 'COS_STAR_UNIT_STATUS_V1', units: [unit], counts: countUnits([unit]),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live'};
const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) => (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);

test('a board redraw keeps the reader’s place on the open card', async ({page}) => {
  const {app} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const opened = await inBoard(host, root => {
    for (const kind of ['up', 'issues', 'unknown', 'down']) {
      root.querySelector('#tiles .t-' + kind)?.click();
      const row = [...root.querySelectorAll('#list .row')].find(item => /Sniper 193/i.test(item.querySelector('.name')?.textContent || ''));
      if (row) { row.click(); return true; }
    }
    return false;
  });
  expect(opened).toBe(true);
  await expect.poll(() => inBoard(host, root => !!root.querySelector('#panel .pbody'))).toBe(true);
  const before = await inBoard(host, root => {
    const sheet = root.getElementById('sheet'); sheet.scrollTop = 0;
    const room = sheet.scrollHeight - sheet.clientHeight; sheet.scrollTop = Math.min(180, room);
    root.querySelector('#panel .pbody').dataset.mark = 'old';
    return sheet.scrollTop;
  });
  await inBoard(host, root => root.getElementById('q').dispatchEvent(new Event('input')));
  const after = await inBoard(host, root => ({redrawn: root.querySelector('#panel .pbody')?.dataset.mark !== 'old', top: root.getElementById('sheet').scrollTop}));
  expect(after.redrawn).toBe(true);
  expect(after.top).toBe(before);
});

// James, 30 Dec 2026 (screen recording): the card jumped while he scrolled. A background redraw waits until the scroll stops.
test('a redraw waits while the reader is scrolling the card', async ({page}) => {
  const {app} = await mountFleet(page, false, {cameraStatus: report});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const opened = await inBoard(host, root => {
    for (const kind of ['up', 'issues', 'unknown', 'down']) {
      root.querySelector('#tiles .t-' + kind)?.click();
      const row = [...root.querySelectorAll('#list .row')].find(item => /Sniper 193/i.test(item.querySelector('.name')?.textContent || ''));
      if (row) { row.click(); return true; }
    }
    return false;
  });
  expect(opened).toBe(true);
  await expect.poll(() => inBoard(host, root => !!root.querySelector('#panel .pbody'))).toBe(true);
  const held = await inBoard(host, root => {
    const sheet = root.getElementById('sheet');
    root.querySelector('#panel .pbody').dataset.mark = 'old';
    sheet.dispatchEvent(new WheelEvent('wheel', {deltaY: 40, bubbles: true, composed: true}));
    root.getElementById('q').dispatchEvent(new Event('input'));
    return root.querySelector('#panel .pbody')?.dataset.mark === 'old';
  });
  expect(held).toBe(true);
  await expect.poll(() => inBoard(host, root => root.querySelector('#panel .pbody')?.dataset.mark !== 'old'), {timeout: 5000}).toBe(true);
});
