import {test, expect} from '@playwright/test';
import {mountServiceBasics} from './helpers/service-basics-fixture.mjs';

// James, 27 Dec 2026: "a walk through so when a tech logs in you explain exactly what they need to do. Daily inventory
// checks and truck and trailer inspections". The guide reads the Service home's own status and presses its screens.
const open = async page => {
  await mountServiceBasics(page);
  await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
  const card = page.locator('[data-sh-today]');
  await expect(card).toBeVisible();
  return card;
};

test('a Service tech signs in to their day: two checks, what to do, and one Start button', async ({page}) => {
  const card = await open(page);
  await expect(card.getByRole('heading',{name:'Before you leave the shop'})).toBeVisible();
  await expect(card.locator('.sh-today-step')).toHaveCount(2);
  await expect(card.locator('[data-step="inspect"] .sh-today-state')).toHaveText('To do');
  await expect(card.locator('[data-step="inventory"] .sh-today-state')).toHaveText('To do');
  // The next check says plainly what to do; the one after it waits its turn.
  await expect(card.locator('[data-step="inspect"] .sh-today-help')).toContainText('Any No means stop');
  await expect(card.locator('[data-step="inventory"] .sh-today-help')).toHaveCount(0);
  // The big tiles stay as they were.
  if ((page.viewportSize()?.width||0) <= 900) await expect(page.locator('[data-sh-phone] .sh-tiles button:visible')).toHaveCount(4);
  await card.getByRole('button',{name:'Start: Inspect your truck and trailer'}).click();
  await expect(page.locator('#wlInspection [data-wl-vehicle="own"]')).toBeVisible();
});

test('How it works walks through the day a page at a time and ends on the next check', async ({page}) => {
  const card = await open(page);
  await expect(card.locator('[data-step="inspect"] .sh-today-state')).toHaveText('To do');
  await card.getByRole('button',{name:'How it works'}).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.locator('.sh-walk-count')).toHaveText('1 of 4');
  await expect(sheet.getByRole('heading',{name:'Your day in Tech Check'})).toBeVisible();
  await expect(sheet.getByRole('button',{name:'Back'})).toHaveCount(0);
  await sheet.getByRole('button',{name:'Next'}).click();
  await expect(sheet.getByRole('heading',{name:'Check 1: Inspect your truck and trailer'})).toBeVisible();
  await sheet.getByRole('button',{name:'Next'}).click();
  await expect(sheet.getByRole('heading',{name:'Check 2: Count your truck stock'})).toBeVisible();
  await sheet.getByRole('button',{name:'Back'}).click();
  await expect(sheet.locator('.sh-walk-count')).toHaveText('2 of 4');
  await sheet.getByRole('button',{name:'Next'}).click();
  await sheet.getByRole('button',{name:'Next'}).click();
  await expect(sheet.getByRole('heading',{name:'During the day'})).toBeVisible();
  await sheet.getByRole('button',{name:'Start my checks'}).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('#wlInspection [data-wl-vehicle="own"]')).toBeVisible();
});

test('after the inspection the guide moves to the stock count, and says done when both are done', async ({page}) => {
  test.setTimeout(60000);
  const card = await open(page);
  await card.getByRole('button',{name:'Start: Inspect your truck and trailer'}).click();
  await page.locator('#wlInspection [data-wl-vehicle="own"]').click();
  for(let i=0;i<8;i++) await page.locator('#wlInspection [data-wl-answer="pass"]').click();
  await page.locator('[data-wl-trailer="no"]').click();
  await page.locator('[data-wl-submit-inspection]').click();
  await expect(page.locator('#wlSvcTruckInventory')).toBeVisible();
  await page.locator('#wlSvcTruckInventory [data-wl-home]:visible').first().click();
  await expect(card.locator('[data-step="inspect"] .sh-today-state')).toHaveText('Done');
  await expect(card.getByRole('button',{name:'Start: Count your truck stock'})).toBeVisible();
  await card.getByRole('button',{name:'Start: Count your truck stock'}).click();
  await expect(page.locator('#wlSvcTruckInventory')).toBeVisible();
  // Both done (as the home marks them): one quiet line, no Start.
  await page.locator('#wlSvcTruckInventory [data-wl-home]:visible').first().click();
  await expect(card.locator('[data-step="inspect"] .sh-today-state')).toHaveText('Done');
  await page.evaluate(() => { for (const b of document.querySelectorAll('#wlSvcHome [data-wl-svc="inspect"], #wlSvcHome [data-wl-service-truck-inventory]')) b.classList.add('complete'); });
  await expect(card).toContainText('Daily checks done today. You are ready for jobs.');
  await expect(card.locator('.sh-today-go')).toHaveCount(0);
  // a computer keeps the one line; a phone hides it so the four tiles fit (How it works is in More tools)
  if ((page.viewportSize()?.width||0) > 900) await expect(card.getByRole('button',{name:'How it works'})).toBeVisible();
  else await expect(card).toBeHidden();
});

test('the guide is also in More tools', async ({page}) => {
  test.skip((page.viewportSize()?.width||0) > 900, 'More tools is the phone home');
  await open(page);
  await page.getByRole('button',{name:/More tools/}).click();
  await page.getByRole('dialog').getByRole('button',{name:/How Tech Check works/}).click();
  await expect(page.getByRole('dialog').getByRole('heading',{name:'Your day in Tech Check'})).toBeVisible();
});
