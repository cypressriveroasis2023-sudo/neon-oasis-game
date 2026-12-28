import {test, expect} from '@playwright/test';
import {mountTransfers} from './helpers/transfer-fixture.mjs';

// James, 27 Dec 2026: "I want it to be for both IT and service so they know exactly what to do". IT gets the same full step
// screen: check in returns, check your handoffs, open today's jobs.
let f;
test.afterEach(async () => { await f?.close(); f = null; });
const open = async (page, steps = true) => {
  if (steps) await page.addInitScript(() => { window.__COS_DAY_STEPS__ = true; });
  f = await mountTransfers(page, {role: 'it', seedHandoff: true});
  await page.addScriptTag({type: 'module', url: '/tech-checks/start-here/host.js'});
  await page.addScriptTag({type: 'module', url: '/tech-checks/ticketfree-returns/host.js'});
  // On a computer an IT sign-in opens on COS; its Tech Check button brings this home (as the board's tab does).
  const frame = page.locator('#cosITDailyFrame');
  if (await frame.count()) await page.evaluate(() => { const fr = document.getElementById('cosITDailyFrame'); dispatchEvent(new MessageEvent('message', {origin: location.origin, source: fr.contentWindow, data: {type: 'COS_OPERATIONS_NAVIGATE', route: 'it'}})); });
  await expect(page.locator('[data-cos-start-here] [data-sh-today]')).toBeAttached();
};
const screen = page => page.locator('[data-sh-day]');

test('IT: the step screen opens on what is waiting, one step at a time', async ({page}) => {
  await open(page);
  const s = screen(page);
  // Nothing came back from Service, so returns is done; the handoff sent this morning is not signed yet.
  await expect(s).toHaveAttribute('data-sh-day', 'handoffs');
  await expect(s.locator('.sh-day-kicker')).toContainText('Step 2 of 3');
  await expect(s.getByRole('heading', {name: 'Check your handoffs'})).toBeVisible();
  await expect(s.locator('.sh-day-lines li').first()).toHaveText('1 not signed by Service yet.');
  await expect(s.locator('.sh-day-dot.sh-done')).toHaveCount(1);
  await s.getByRole('button', {name: 'Open my handoffs'}).click();
  await expect(s).toHaveCount(0);
  // Looking at the handoffs: no step screen on top of them.
  await page.waitForTimeout(400);
  await expect(s).toHaveCount(0);
  // Back on the home, the last step is waiting.
  // (a phone shows the handoff list in place; a computer shows them in a sheet)
  if (await page.locator('.sh-records-back').isVisible()) await page.locator('.sh-records-back').click();
  else await page.locator('.sh-sheet .sh-close').click();
  await expect(s).toHaveAttribute('data-sh-day', 'jobs');
  await expect(s.locator('.sh-day-kicker')).toHaveText('Step 3 of 3');
  await expect(s.getByRole('heading', {name: 'Open today\u2019s jobs'})).toBeVisible();
  await s.getByRole('button', {name: 'Not now'}).click();
  await expect(s).toHaveCount(0);
  const card = page.locator('[data-cos-start-here] [data-sh-today]');
  await expect(card).toContainText('Start of your day');
  await expect(card).toContainText('2 of 3 done');
  await card.getByRole('button', {name: /Next: Open today/}).click();
  await expect(s).toHaveAttribute('data-sh-day', 'jobs');
  expect(f.errors).toEqual([]);
});

test('IT: How Tech Check works is in More tools and explains IT\u2019s day', async ({page}) => {
  await open(page, false);
  await expect(screen(page)).toHaveCount(0);
  const board = page.locator('[data-cos-start-here]');
  const more = board.getByRole('button', {name: /More tools/});
  if (await more.count()) {
    await more.click();
    await page.locator('.sh-sheet').getByRole('button', {name: /How Tech Check works/}).click();
  } else {
    await board.locator('[data-sh-today] .sh-today-how').click();
  }
  const walk = page.locator('.sh-walk');
  await expect(walk.getByRole('heading', {name: 'Your day in Tech Check'})).toBeVisible();
  await expect(walk).toContainText('Check in what Service brought back.');
  for (let i = 0; i < 3; i++) await walk.getByRole('button', {name: 'Next'}).click();
  await expect(page.locator('.sh-walk').getByRole('heading', {name: 'Your handoffs'})).toBeVisible();
  await expect(page.locator('.sh-walk').getByRole('button', {name: 'Start my steps'})).toBeVisible();
});
