// Look pictures of Home and the tray (only with SHOT_DIR). Synthetic data; nothing real is read or sent.
import {test, expect} from '@playwright/test';
import {mountHome} from './manager-home-fixtures.mjs';
const dir = process.env.SHOT_DIR;
test.skip(!dir, 'look pictures only');
test('look pictures: Home and the tray', async ({page}, info) => {
  const {frame} = await mountHome(page);
  const home = frame.getByRole('region', {name: 'Home', exact: true});
  await expect(home.locator('.crg-card.crg-down').first()).toBeVisible({timeout: 20000});
  await page.screenshot({path: `${dir}/home-01-${info.project.name}.png`, fullPage: false});
  await frame.locator('body').evaluate(() => window.scrollTo(0, 700));
  await page.screenshot({path: `${dir}/home-02-${info.project.name}.png`, fullPage: false});
  await frame.locator('body').evaluate(() => window.scrollTo(0, 0));
  await frame.getByRole('button', {name: 'All tools', exact: true}).click();
  await expect(frame.getByRole('dialog', {name: 'All tools', exact: true})).toBeVisible();
  await page.screenshot({path: `${dir}/home-03-tools-${info.project.name}.png`});
  await frame.getByRole('dialog', {name: 'All tools', exact: true}).getByRole('button', {name: 'COS Health', exact: true}).click();
  await page.waitForTimeout(800);
  await page.screenshot({path: `${dir}/home-04-page-${info.project.name}.png`});
  await frame.getByRole('navigation', {name: 'COS tray', exact: true}).getByRole('button', {name: 'Fleet', exact: true}).click();
  await page.waitForTimeout(1500);
  await page.screenshot({path: `${dir}/home-05-fleet-${info.project.name}.png`});
});
