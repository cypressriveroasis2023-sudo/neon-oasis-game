import {test, expect} from '@playwright/test';
import {mountServiceBasics} from './helpers/service-basics-fixture.mjs';
// James, 28 Dec 2026: every day the tech only says the truck is the same; no typing and no photos for what stayed.
async function mount(page, missing) {
  await mountServiceBasics(page);
  await page.evaluate(missing => {
    fixture.readiness.inspection_ready = true; window.sent = [];
    window.same = {units: [['Sniper', '322'], ['Ranger', missing ? null : '014'], ['Spotter', '250'], ['Solar Spotter', '52']].map(([type, tag]) => ({type, tag})),
      sims: ['89000000000000001', '89000000000000002', '89000000000000003'], stock: {recon_battery_qty: 25, agm_12v_110ah_qty: 4, litime_12v_100ah_qty: 2, battery_12v_35ah_qty: 4}, done: false};
    const db = TechCheckContext.db, original = db.rpc;
    db.rpc = async (name, args) => {
      if (name === 'truck_same_state_v1') return {data: structuredClone(same)};
      if (name === 'truck_same_today_v1') { sent.push(structuredClone(args)); if (window.weak) { window.weak = false; return {error: {message: 'No signal. Tap Yes again.'}}; } return {data: {id: args.p_report, inventory_ready: true}}; }
      if (name === 'truck_count_state_v1') return {data: {needed: false, me: 'Synthetic Service'}};
      return original(name, args);
    };
  }, missing);
  await page.addScriptTag({type: 'module', url: '/tech-checks/start-here/host.js'});
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector('#wlSvcHome [data-wl-service-truck-inventory]').click());
}
const box = page => page.locator('#wlSvcTruckInventory [data-sh-same]');
test('one tap finishes the truck check: no question, no photo, and a lost reply is just tapped again', async ({page}, info) => {
  await mount(page, false);
  await expect(box(page).getByRole('heading')).toHaveText('Is this still on your truck?');
  for (const t of ['322', '014', '250', '52']) await expect(box(page).getByText(t, {exact: true})).toBeVisible();
  await expect(page.locator('#wlSvcTruckInventory :is([data-wl-truck-unit-entry],[data-daily-photo],.sh-daily-nav,[data-wl-save-truck-inventory]):visible')).toHaveCount(0);
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/same-' + info.project.name + '.png', fullPage: true});
  await page.evaluate(() => { window.weak = true; });
  const yes = box(page).getByRole('button', {name: 'Yes, same truck'});
  await yes.click(); await expect(box(page)).toContainText('No signal. Tap Yes again.');
  await yes.click(); await expect(page.locator('#wlSvcHome')).toBeVisible(); await expect(box(page)).toBeHidden();
  const sent = await page.evaluate(() => window.sent); expect(sent.length).toBe(2); expect(sent[1].p_report).toBe(sent[0].p_report); expect(sent[1].p_units.map(u => u.tag)).toEqual(['322', '014', '250', '52']);
});
test('a missing unit and a short battery count are said in words, and No offers what happened', async ({page}, info) => {
  await mount(page, true);
  const yes = box(page).getByRole('button', {name: 'Yes, same truck'});
  await expect(yes).toBeDisabled(); await expect(box(page)).toContainText('No Ranger on your truck. Ask IT to send you one');
  await box(page).getByText(/^Batteries:/).click(); await box(page).getByLabel(/^Recon batteries/).fill('20');
  await expect(box(page)).toContainText('Recon batteries: you need 25.');
  await box(page).getByRole('button', {name: 'No, a unit changed'}).click();
  for (const name of ['IT gave me a new unit', 'Another tech gave me a unit', 'I am giving a unit back to IT']) await expect(box(page).getByRole('button', {name})).toBeVisible();
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/same-missing-' + info.project.name + '.png', fullPage: true});
});
