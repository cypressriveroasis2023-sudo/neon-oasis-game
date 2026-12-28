import {test, expect} from '@playwright/test';
import {mountServiceBasics} from './helpers/service-basics-fixture.mjs';
// 28 Dec 2026, Josh: two units from IT not signed for, a truck count due. He sent the whole check three times and was refused
// each time. Signing comes first now, on the step screen, over the check, and on the one-tap check.
async function mount(page, {due = true, steps = true, one = false} = {}) {
  await page.addInitScript(on => { if (on) window.__COS_DAY_STEPS__ = true; }, steps);
  await mountServiceBasics(page);
  await page.evaluate(({due, one}) => {
    fixture.readiness.inspection_ready = true;
    window.toSign = [['Sniper', '332'], ['Spotter', '284']].slice(0, one ? 1 : 2);
    const db = TechCheckContext.db, original = db.rpc;
    db.rpc = async (name, args) => {
      if (name === 'truck_count_state_v1') return {data: {needed: due, me: 'Synthetic Service'}};
      if (name === 'truck_same_state_v1') return {data: {units: [['Sniper', null], ['Ranger', '014'], ['Spotter', '250'], ['Solar Spotter', '52']].map(([type, tag]) => ({type, tag})), sims: ['89000000000000001', '89000000000000002', '89000000000000003'], stock: {recon_battery_qty: 25, agm_12v_110ah_qty: 4, litime_12v_100ah_qty: 2, battery_12v_35ah_qty: 4}, done: false}};
      if (name === 'techcheck_transfer_readiness_v1') return {data: {version: 1, actor_id: fixture.actor, role: 'service', ready: true, enabled: true, dependencies: {read: true, submit: true, privateEvidence: true}, release: {reports: true, receiptLink: true, custody: true}}};
      if (name === 'techcheck_transfer_context_v1') return {data: {version: 1, role: 'service', equipment: [], technicians: [], transfers: window.toSign.map(([family, unit_tag], i) => ({id: '00000000-0000-4000-8000-00000000000' + i, state: 'awaiting_service', receipt_required: true, revision: 1, purpose: 'truck_replenishment', it_name: 'Victor Garcia', service_name: 'Synthetic Service', service_actor: fixture.actor, created_at: '2026-12-28T16:06:00Z', updated_at: '2026-12-28T16:06:00Z', events: [], manifest: [{equipment_key: family.toLowerCase() + ':' + unit_tag, family, unit_tag, sims: [], parts: [], battery_count: null}]}))}};
      return original(name, args);
    };
  }, {due, one});
  await page.addScriptTag({type: 'module', url: '/tech-checks/start-here/host.js'});
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('techcheck:data-refreshed')));
}
const step = page => page.locator('[data-sh-day]');
const shot = (page, name, info) => process.env.SHOT_DIR ? page.screenshot({path: process.env.SHOT_DIR + '/' + name + '-' + info.project.name + '.png'}) : null;
test('signing is step 1, then the count; Not now comes back after 15 minutes', async ({page}, info) => {
  await mount(page);
  await expect(step(page)).toHaveAttribute('data-sh-day', 'sign');
  await expect(step(page).getByRole('heading')).toHaveText('Sign for what IT sent');
  await expect(step(page)).toContainText('Do not leave the shop until every step is done.');
  await shot(page, 'sign-step', info);
  await step(page).getByRole('button', {name: 'Not now'}).click();
  await expect(page.locator('[data-sh-today] .sh-today-step')).toHaveCount(4);
  await expect(page.locator('[data-sh-today]')).toContainText('Do not leave the shop until every step is done.');
  await shot(page, 'sign-card', info);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('techcheck:data-refreshed'))); await page.waitForTimeout(400);
  await expect(step(page)).toHaveCount(0);
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('cos.daySteps.later.')) localStorage.setItem(k, String(Date.now() - 16 * 60000)); window.dispatchEvent(new CustomEvent('techcheck:data-refreshed')); });
  await expect(step(page)).toHaveAttribute('data-sh-day', 'sign');
  // Signed: the next step is the count.
  await page.evaluate(() => { window.toSign = []; window.dispatchEvent(new CustomEvent('techcheck:data-refreshed')); });
  await expect(step(page)).toHaveAttribute('data-sh-day', 'count');
});
test('the daily check opened by itself says sign first, and its button opens the signing screen', async ({page}, info) => {
  await mount(page, {steps: false});
  await expect(page.locator('[data-sh-today] .sh-today-step')).toHaveCount(4);
  await page.evaluate(() => document.querySelector('#wlSvcHome [data-wl-service-truck-inventory]').click());
  const gate = page.locator('#wlSvcTruckInventory [data-sh-count-first]');
  await expect(gate.getByRole('heading')).toHaveText('Sign for what IT sent first'); await expect(gate).toContainText('2 units are waiting for your signature.');
  await shot(page, 'sign-gate', info);
  await page.evaluate(() => { window.toSign = []; window.dispatchEvent(new CustomEvent('techcheck:data-refreshed')); });
  await expect(gate.getByRole('heading')).toHaveText('Count your truck first');
  await page.evaluate(() => { window.toSign = [['Sniper', '332']]; window.dispatchEvent(new CustomEvent('techcheck:data-refreshed')); });
  await gate.getByRole('button', {name: 'Receive a unit'}).click();
  if (page.viewportSize().width <= 900) { await expect(gate).toBeHidden(); await expect(page.locator('#wlSvcTruckInventory')).toHaveAttribute('data-sh-receiving', ''); }
});
test('the one-tap check names what IT already sent instead of asking for another one', async ({page}, info) => {
  await mount(page, {due: false, steps: false, one: true});
  await expect(page.locator('[data-sh-today] .sh-today-step')).toHaveCount(3);
  await page.evaluate(() => document.querySelector('#wlSvcHome [data-wl-service-truck-inventory]').click());
  const box = page.locator('#wlSvcTruckInventory [data-sh-same]');
  await expect(box).toContainText('IT sent you Sniper 332. Sign for it first.'); await expect(box).not.toContainText('No Sniper on your truck');
  await expect(box.getByRole('button', {name: 'Yes, same truck'})).toBeDisabled(); await expect(box.getByRole('button', {name: 'Sign for it now'})).toBeVisible();
  await shot(page, 'sign-same', info);
});
