// Home, the manager view, and the tray across the top (31 Dec 2026).
// James: "i would definitly need it to be my manager view first when i turn on the program, i would like to know everything
// that needs my attention thast cos could not fix" and "tabs to be in a tray at the top so i dont hsve to go to more".
// The whole Tech Check page with the compiled COS app in its frame, the way the Owner opens it. Every name, unit and
// number is made up; every other server is answered by the test; a call that is not a plain read fails the test.
import {test, expect} from '@playwright/test';
import {mountHome} from './manager-home-fixtures.mjs';
import {press, textOf} from './manager-view-fixtures.mjs';

const hash = frame => frame.locator('body').evaluate(() => location.hash);
const home = frame => frame.getByRole('region', {name: 'Home', exact: true});
const tray = frame => frame.getByRole('navigation', {name: 'COS tray', exact: true});
const tile = (frame, name) => home(frame).getByRole('group', {name: 'Show only', exact: true}).getByRole('button', {name});
const groups = frame => home(frame).locator('section.crg-group').evaluateAll(list => list.map(x => x.getAttribute('data-group') || x.getAttribute('aria-label')));
async function settled(frame) {
  // The down cards come from the Fleet board, which loads behind Home.
  await expect(home(frame).locator('.crg-card.crg-down').first()).toBeVisible({timeout: 20000});
}

test('Home is the first screen: what needs a person, sorted, with numbers you can tap', async ({page}, info) => {
  const {frame, state} = await mountHome(page);
  await expect.poll(() => hash(frame)).toBe('#home');
  await expect(tray(frame).getByRole('button', {name: /^Home/})).toHaveAttribute('aria-current', 'page');
  await settled(frame);

  // Three kinds of thing, in this order: his answer, what COS tried and could not fix, what is down now.
  expect((await groups(frame)).slice(0, 3)).toEqual(['you', 'stuck', 'down']);
  await expect(tile(frame, /Your answer/)).toContainText('1');
  await expect(tile(frame, /Could not fix/)).toContainText('2');
  await expect(tile(frame, /Down now/)).toContainText('3');
  await expect(tile(frame, /Team and trucks/)).toContainText('2');
  // All is the sum of those four, and the Home tab carries the same number.
  await expect(tile(frame, /^8\s*All$/)).toHaveAttribute('aria-pressed', 'true');
  await expect(tray(frame).getByRole('button', {name: /^Home/})).toContainText('8');

  // What COS could not fix says what it tried and what a person does next; the unit COS did fix is not a card.
  const stuck = home(frame).locator('.crg-card.crg-stuck');
  await expect(stuck).toHaveCount(2);
  await expect(stuck.filter({hasText: 'SPOTTER 021'})).toContainText('COS restarted the recorder');
  await expect(stuck.filter({hasText: 'SPOTTER 021'}).getByRole('list', {name: 'Where this stands'}).locator('[aria-current=step]')).toHaveText(/Send a tech/);
  await expect(home(frame).locator('.crg-card').filter({hasText: 'SPOTTER 023'})).toHaveCount(0);
  // Down units: longest down first.
  const down = home(frame).locator('.crg-card.crg-down');
  await expect(down).toHaveCount(3);
  await expect(down.first()).toContainText(/spotter 002/i);
  await expect(down.first().locator('.crg-step.crg-stop')).toHaveText(/Down/);

  // A number is a filter. Tap it again, or All, for everything.
  await tile(frame, /Could not fix/).click();
  await expect(tile(frame, /Could not fix/)).toHaveAttribute('aria-pressed', 'true');
  expect(await groups(frame)).toEqual(['stuck']);
  await tile(frame, /Fixed by COS/).click();
  expect(await groups(frame)).toEqual(['Fixed by COS']);
  await expect(home(frame).getByRole('region', {name: 'Fixed by COS', exact: true})).toContainText('SPOTTER 023');
  await tile(frame, /All$/).click();
  expect(await groups(frame)).toEqual(['you', 'stuck', 'down', 'team']);

  // It fits the screen, and reading it changed nothing anywhere.
  const fit = await frame.locator('body').evaluate(() => ({wide: document.documentElement.scrollWidth, view: innerWidth}));
  expect(fit.wide).toBeLessThanOrEqual(fit.view + 1);
  expect(state.writes).toEqual([]);
  await page.screenshot({path: info.outputPath('home.png')});
});

test('a card opens its unit on the Fleet board, and Home comes straight back', async ({page}) => {
  const {frame, state} = await mountHome(page);
  await settled(frame);
  await home(frame).locator('.crg-card.crg-down').filter({hasText: /sniper 040/i}).getByRole('button', {name: 'Open unit', exact: true}).click();
  await expect.poll(() => hash(frame)).toContain('#fleet-dashboard');
  await expect(tray(frame).getByRole('button', {name: 'Fleet', exact: true})).toHaveAttribute('aria-current', 'page');
  await expect(frame.getByRole('region', {name: 'COS Fleet Dashboard', exact: true})).toBeVisible();
  // The board opens that unit's own card.
  await expect.poll(() => textOf(frame.locator('.cos-board-host'), 'panel')).toMatch(/sniper 040/i);
  // The card is over everything until it is closed, as it always was. Then back to Home: the board was never unloaded,
  // so its count is on the screen at once.
  await press(frame.locator('.cos-board-host'), '#panel', 'Close');
  await tray(frame).getByRole('button', {name: /^Home/}).click();
  await expect.poll(() => hash(frame)).toBe('#home');
  await expect(home(frame).locator('.crg-card.crg-down')).toHaveCount(3);
  expect(state.writes).toEqual([]);
});

test('a list Home could not read is named, never counted as nothing', async ({page}) => {
  const {frame, state} = await mountHome(page, {sdStatus: 500});
  await settled(frame);
  await expect(home(frame).getByRole('alert')).toContainText('Could not read');
  await expect(home(frame).getByRole('alert')).toContainText('SD card check');
  await expect(home(frame).locator('.crg-card.crg-stuck')).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

test('a link that asks for the Fleet board still opens the Fleet board, with the same top', async ({page}) => {
  const {frame, state} = await mountHome(page, {fleetFirst: true});
  await expect.poll(() => hash(frame)).toBe('#fleet-dashboard');
  await expect(tray(frame).getByRole('button', {name: 'Fleet', exact: true})).toHaveAttribute('aria-current', 'page');
  await expect(home(frame)).toHaveCount(0);
  // The moving logo is in the tray at every width. On a desk the board takes the whole window under the tray (one screen,
  // nothing to scroll), so the page banner is left off there; a phone scrolls anyway and keeps it.
  await expect(frame.locator('.cos-tray-brand')).toBeVisible();
  const phone = page.viewportSize().width <= 700;
  if (phone) await expect(frame.locator('.crg-top')).toBeVisible(); else await expect(frame.locator('.crg-top')).toBeHidden();
  await expect(frame.getByRole('region', {name: 'COS Fleet Dashboard', exact: true})).toBeVisible();
  expect(state.writes).toEqual([]);
});

test('Home shows how far each tech is on today\u2019s schedule (the source reaches the screen)', async ({page}) => {
  const line = (id, title, done) => ({id, title, detail: '', at: '', once: false, late: false, done, doneAt: done ? '8:10 AM' : ''});
  const {frame} = await mountHome(page, {state: {writes: [], people: [{id: 'p1', name: 'Alex IT', test: false, kind: 'it', tasks: [], lines: [line('1', 'Check in returns', true), line('2', 'Fill the shelf', false)]}]}});
  await expect(home(frame)).toContainText('Alex: 1 of 2 crossed off today');
  await expect(home(frame)).toContainText('Next: Fill the shelf');
});
