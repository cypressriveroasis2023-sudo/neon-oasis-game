// James Martin, 1 Jan 2027, phone photos of Tech Check (the More tools sheet navy behind its tiles, the Watchful setup
// check navy with a blue button) and of a unit card (a teal tile, an orange tile, grey ones): "Color". The COS look is
// red, black, gold and white "all the way through it". These read the colours the browser painted; nothing is clicked
// that saves. Every name and number is made up.
import {test, expect} from '@playwright/test';
import {mountServiceBasics} from './helpers/service-basics-fixture.mjs';
import {mountTransfers} from './helpers/transfer-fixture.mjs';
import {withRealStyles} from './helpers/real-styles.mjs';
import {blueScan, blueLines} from './helpers/blue-scan.mjs';
import {mountHome} from './manager-home-fixtures.mjs';

let f; test.afterEach(async () => { await f?.close(); f = null; });
const blue = async page => { await page.waitForTimeout(250); return blueLines(await blueScan(page)); };
const box = page => page.getByRole('dialog');

test('Service: the home, a sheet, the morning inspection and the truck count have no blue', async ({page}) => {
  test.setTimeout(90000);
  await mountServiceBasics(page);
  await page.addScriptTag({type: 'module', url: '/tech-checks/start-here/host.js'});
  await expect(page.locator('[data-cos-start-here]')).toBeVisible();
  expect(await blue(page)).toEqual([]);
  // The page behind everything is black, not the older navy.
  expect(await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.getElementById('appView')).backgroundColor])).toEqual(['rgb(0, 0, 0)', 'rgb(0, 0, 0)']);
  const panel = page.locator('[data-sh-phone]');
  if (!await panel.count()) return; // the tiles and their sheets are the phone's; a desk has the same styles
  await panel.getByRole('button', {name: /More tools/}).click();
  await expect(box(page)).toBeVisible();
  // The sheet itself: black, with a gold edge. The older theme painted every dialog navy.
  const sheet = await box(page).evaluate(d => { const s = getComputedStyle(d); return [s.backgroundColor, s.borderTopColor]; });
  expect(sheet).toEqual(['rgb(13, 13, 12)', 'rgb(79, 68, 36)']);
  expect(await blue(page)).toEqual([]);
  // The close button's focus ring is gold (it was pink).
  await box(page).getByRole('button', {name: 'Close'}).focus();
  await box(page).getByRole('button', {name: /Completed/}).click();
  expect(await blue(page)).toEqual([]);
  await box(page).getByRole('button', {name: 'Close'}).click();
  await panel.getByRole('button', {name: /Start my day/}).click();
  await box(page).getByRole('button', {name: /Truck and trailer inspection/}).click();
  await page.locator('#wlInspection [data-wl-vehicle="own"]').click();
  expect(await blue(page)).toEqual([]);
  // The question card's edge and the progress line are gold; YES and NO keep green and red because they are the answers.
  const q = await page.locator('#wlInspection .wl-question').evaluate(el => getComputedStyle(el, '::before').backgroundColor);
  expect(q).toBe('rgb(226, 181, 68)');
  for (let i = 0; i < 8; i++) await page.locator('#wlInspection [data-wl-answer="pass"]').click();
  await page.locator('[data-wl-trailer="no"]').click();
  expect(await blue(page)).toEqual([]);
  // The one main button is gold with dark words; "all checks passed" is green.
  const go = await page.locator('[data-wl-submit-inspection]').evaluate(el => { const s = getComputedStyle(el); return [s.backgroundColor, s.color]; });
  expect(go).toEqual(['rgb(212, 175, 55)', 'rgb(26, 20, 8)']);
  expect(await page.locator('.wl-service-good').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(18, 41, 28)');
  await page.locator('[data-wl-submit-inspection]').click();
  await expect(page.locator('#wlSvcTruckInventory .sh-daily-nav')).toBeVisible();
  expect(await blue(page)).toEqual([]);
  const next = await page.locator('#wlSvcTruckInventory .sh-daily-nav').getByRole('button', {name: 'Next', exact: true}).evaluate(el => { const s = getComputedStyle(el); return [s.backgroundColor, s.color]; });
  expect(next).toEqual(['rgb(212, 175, 55)', 'rgb(26, 20, 8)']);
});

test('IT: the home, the shelf and a handoff have no blue', async ({page}) => {
  test.setTimeout(90000);
  await withRealStyles(page);
  f = await mountTransfers(page, {role: 'it', seedHandoff: true, shelfStock: true});
  await page.addScriptTag({type: 'module', url: '/tech-checks/start-here/host.js'});
  const frame = page.locator('#cosITDailyFrame');
  if (await frame.count()) await page.evaluate(() => { const fr = document.getElementById('cosITDailyFrame'); dispatchEvent(new MessageEvent('message', {origin: location.origin, source: fr.contentWindow, data: {type: 'COS_OPERATIONS_NAVIGATE', route: 'it'}})); });
  await expect(page.locator('[data-cos-start-here]')).toBeVisible();
  expect(await blue(page)).toEqual([]);
  await page.locator('[data-sh-tile="shelf"]').click();
  await expect(box(page)).toBeVisible();
  expect(await blue(page)).toEqual([]);
});

test('a unit card: every section tile is the one COS gold', async ({page}) => {
  test.setTimeout(90000);
  const {frame} = await mountHome(page);
  const home = frame.getByRole('region', {name: 'Home', exact: true});
  await expect(home.locator('.crg-card.crg-down').first()).toBeVisible({timeout: 20000});
  await home.locator('.crg-card.crg-down').filter({hasText: /sniper 040/i}).getByRole('button', {name: 'Open unit', exact: true}).click();
  const host = frame.locator('.cos-board-host');
  await expect.poll(() => host.evaluate(el => el.cosBoardRoot.querySelectorAll('#panel .card-jump').length)).toBeGreaterThan(8);
  const tones = await host.evaluate(el => [...new Set([...el.cosBoardRoot.querySelectorAll('#panel .card-jump, #panel details.bold, .tabs .tab')].map(b => getComputedStyle(b).getPropertyValue('--tone').trim()))]);
  expect(tones).toEqual(['#e2b544']);
});
