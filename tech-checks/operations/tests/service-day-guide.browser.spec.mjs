import {test, expect} from '@playwright/test';
import {mountServiceBasics} from './helpers/service-basics-fixture.mjs';

// James, 27 Dec 2026: "a walk through so when a tech logs in you explain exactly what they need to do", then "way better ...
// more obvious step by step ... simple day to day". One full step screen at a time, opening by itself from the home.
const open = async (page, steps = true) => {
  if (steps) await page.addInitScript(() => { window.__COS_DAY_STEPS__ = true; });
  await mountServiceBasics(page);
  await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
  await expect(page.locator('[data-sh-today]')).toBeAttached();
};
const screen = page => page.locator('[data-sh-day]');
const inspect = async page => {
  await page.locator('#wlInspection [data-wl-vehicle="own"]').click();
  for(let i=0;i<8;i++) await page.locator('#wlInspection [data-wl-answer="pass"]').click();
  await page.locator('[data-wl-trailer="no"]').click();
  await page.locator('[data-wl-submit-inspection]').click();
  await expect(page.locator('#wlSvcTruckInventory')).toBeVisible();
};

test('signing in opens step 1 by itself: one thing to do, one big button', async ({page}) => {
  await open(page);
  const s = screen(page);
  await expect(s).toBeVisible();
  await expect(s.locator('.sh-day-kicker')).toContainText('Step 1 of 2');
  await expect(s.getByRole('heading',{name:'Inspect your truck'})).toBeVisible();
  await expect(s.locator('.sh-day-lines li')).toHaveCount(3);
  await expect(s.locator('.sh-day-dot.sh-now')).toHaveCount(1);
  // The button fills the width of the step and is the one thing to press.
  const go = s.getByRole('button',{name:'Start inspection'});
  await expect(go).toBeFocused();
  await go.click();
  await expect(s).toHaveCount(0);
  await expect(page.locator('#wlInspection [data-wl-vehicle="own"]')).toBeVisible();
});

test('finishing a check brings the next step, then the day is done', async ({page}) => {
  test.setTimeout(60000);
  await open(page);
  await screen(page).getByRole('button',{name:'Start inspection'}).click();
  await inspect(page);
  // The stock count opened by itself; back home, step 2 is waiting.
  await page.locator('#wlSvcTruckInventory [data-wl-home]:visible').first().click();
  await expect(screen(page).locator('.sh-day-kicker')).toHaveText('Step 2 of 2');
  await expect(screen(page).getByRole('heading',{name:'Count your truck stock'})).toBeVisible();
  await expect(screen(page).locator('.sh-day-dot.sh-done')).toHaveCount(1);
  await screen(page).getByRole('button',{name:'Start count'}).click();
  await expect(page.locator('#wlSvcTruckInventory')).toBeVisible();
  await page.locator('#wlSvcTruckInventory [data-wl-home]:visible').first().click();
  // Both done (as the home marks them): one last screen says so, once.
  await page.evaluate(() => { for (const b of document.querySelectorAll('#wlSvcHome [data-wl-svc="inspect"], #wlSvcHome [data-wl-service-truck-inventory]')) b.classList.add('complete'); });
  await expect(screen(page)).toHaveAttribute('data-sh-day','done');
  await expect(screen(page).getByRole('heading',{name:'You are ready for jobs'})).toBeVisible();
  await screen(page).getByRole('button',{name:'Go to my home'}).click();
  await expect(screen(page)).toHaveCount(0);
  await expect(page.locator('[data-sh-today]')).toContainText('Daily checks done today');
});

test('Not now puts it away; the card shows where you are and brings it back', async ({page}) => {
  await open(page);
  await screen(page).getByRole('button',{name:'Not now'}).click();
  await expect(screen(page)).toHaveCount(0);
  const card = page.locator('[data-sh-today]');
  await expect(card).toContainText('0 of 2 done');
  await expect(card.locator('.sh-today-step.sh-now')).toHaveAttribute('data-step','inspect');
  // Redraws of the home do not bring it back by themselves after Not now.
  await page.evaluate(() => document.querySelector('#wlSvcHome').append(document.createElement('span')));
  await page.waitForTimeout(400);
  await expect(screen(page)).toHaveCount(0);
  await card.getByRole('button',{name:'Next: Inspect your truck'}).click();
  await expect(screen(page).getByRole('heading',{name:'Inspect your truck'})).toBeVisible();
});

test('How it works walks through the day a page at a time', async ({page}) => {
  await open(page);
  await screen(page).getByRole('button',{name:'Not now'}).click();
  await page.locator('[data-sh-today]').getByRole('button',{name:'How it works'}).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.locator('.sh-walk-count')).toHaveText('1 of 4');
  for (const t of ['Check 1: Inspect your truck and trailer','Check 2: Count your truck stock','During the day']) {
    await sheet.getByRole('button',{name:'Next'}).click();
    await expect(sheet.getByRole('heading',{name:t})).toBeVisible();
  }
  await sheet.getByRole('button',{name:'Start my checks'}).click();
  await expect(page.locator('#wlInspection [data-wl-vehicle="own"]')).toBeVisible();
});

test('the step screen stays out of the way of other tests unless asked for', async ({page}) => {
  await open(page, false);
  await page.waitForTimeout(500);
  await expect(screen(page)).toHaveCount(0);
});
