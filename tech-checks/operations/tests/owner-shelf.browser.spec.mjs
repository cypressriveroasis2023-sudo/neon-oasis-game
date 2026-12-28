import {test, expect} from '@playwright/test';
import {mountTransfers, SERVICE, OWNER} from './helpers/transfer-fixture.mjs';
// James, 28 Dec 2026: "Will I be able to add the shelf units myself? For my owner board?" The Shelf stock box in his manager view
// (here a small stand-in frame) asks the page around it, which opens IT's own shelf on the real SQL, as him.
let f; test.afterEach(async () => { await f?.close(); f = null; });
const png = {name: 'u.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGOUM/JmwAaYsIoOWgkAfr0Aq1lxSPMAAAAASUVORK5CYII=', 'base64')};
const box = page => page.getByRole('dialog');
async function asOwner(page, role = 'owner') {
  f = await mountTransfers(page, {role: 'it', shelfStock: true, newSnipers: true});
  await page.evaluate(([id, r]) => {
    fixture.actor = id; fixture.role = r;
    const child = document.createElement('iframe'); child.id = 'cos'; child.title = 'COS';
    child.srcdoc = '<script>window.got=[];addEventListener("message",e=>{if(e.source===parent)got.push(e.data)});<\/script>'; document.body.append(child);
  }, [OWNER, role]);
  await page.addScriptTag({type: 'module', url: '/tech-checks/start-here/owner-shelf.js'});
  const cos = await (await page.locator('#cos').elementHandle()).contentFrame(); await cos.waitForFunction(() => window.got);
  return {ask: body => cos.evaluate(b => parent.postMessage({...b, type: 'COS_SHELF_OPEN'}, '*'), body), got: () => cos.evaluate(() => window.got.map(m => m.type + (m.ok === undefined ? '' : ':' + m.ok)))};
}
test('the Owner adds a unit himself: straight to the kind he pressed, tested by his name, and his box is told', async ({page}) => {
  const {ask, got} = await asOwner(page); await ask({add: 'Sniper'});
  await expect(box(page)).toContainText('Which Sniper are you adding?');
  await box(page).getByRole('button', {name: 'Sniper 4-101', exact: true}).click();
  const tests = box(page).locator('[data-field]'); for (let i = 0; i < await tests.count(); i++) await tests.nth(i).click();
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/owner-test-' + page.viewportSize().width + '.png'});
  await box(page).getByLabel('Photo of Sniper 4-101').setInputFiles(png); await box(page).getByRole('button', {name: 'Put it on the shelf'}).click();
  await expect(box(page).locator('[data-sh-shelf]')).toContainText('Tested by Synthetic Owner');
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/owner-shelf-' + page.viewportSize().width + '.png'});
  await box(page).getByRole('button', {name: 'Close'}).click();
  await expect.poll(got).toEqual(['COS_SHELF_OPENED:true', 'COS_SHELF_CHANGED', 'COS_SHELF_CLOSED']);
  // Transfer on that unit's own line opens at who gets it.
  await ask({unit: 'mhelp:2303201', act: 'transfer'}); await box(page).getByRole('button', {name: 'Synthetic Service', exact: true}).click();
  await expect(box(page)).toContainText('Sniper 4-101 is on its way to Synthetic Service.');
  expect((await f.db.query('select it_name n, service_actor s from app_private.techcheck_transfers')).rows).toEqual([{n: 'Synthetic Owner', s: SERVICE}]);
  expect(f.errors).toEqual([]);
});
test('Take off opens at that unit, and one that is gone says so', async ({page}) => {
  const {ask} = await asOwner(page);
  await f.db.exec(`insert into app_private.shelf_stock(id,equipment_key,family,unit_tag,checks,photo,tested_by,tested_by_name) values (gen_random_uuid(),'ranger:002','Ranger','002','{}','p','${OWNER}','Victor')`);
  await ask({unit: 'ranger:002', act: 'off'}); await box(page).getByRole('button', {name: 'Yes, take it off'}).click(); await expect(box(page)).toContainText('Ranger 002 is off the shelf.');
  await box(page).getByRole('button', {name: 'Close'}).click(); await ask({unit: 'ranger:002', act: 'transfer'}); await expect(box(page)).toContainText('That unit is not on the shelf any more.');
});
test('nobody but a signed-in Owner gets it, and a second press does not open two', async ({page}) => {
  const {ask, got} = await asOwner(page, 'service'); await ask({add: 'Sniper'});
  await expect.poll(got).toEqual(['COS_SHELF_OPENED:false']); await expect(box(page)).toHaveCount(0);
  await page.evaluate(() => { fixture.role = 'owner'; }); await ask({}); await expect(box(page)).toBeVisible(); await ask({});
  await expect.poll(got).toEqual(['COS_SHELF_OPENED:false', 'COS_SHELF_OPENED:true', 'COS_SHELF_OPENED:false']); await expect(box(page)).toHaveCount(1);
});
test('New install goes to the Owner\'s own handoff page with the unit in it', async ({page}) => {
  const {ask} = await asOwner(page);
  await f.db.exec(`insert into app_private.shelf_stock(id,equipment_key,family,unit_tag,checks,photo,tested_by,tested_by_name) values (gen_random_uuid(),'ranger:002','Ranger','002','{}','p','${OWNER}','Victor')`);
  await page.evaluate(() => { window.jobs = []; addEventListener('techcheck:start-job', e => jobs.push(e.detail)); });
  await ask({unit: 'ranger:002', act: 'transfer'}); await box(page).getByRole('button', {name: 'New install'}).click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#tech-checks/handoffs');
  await page.evaluate(() => { const s = document.createElement('section'); s.id = 'ownerEquipmentTransfers'; s.innerHTML = '<div class="tc-transfer"></div>'; document.body.append(s); });
  await expect.poll(() => page.evaluate(() => window.jobs)).toEqual([{kind: 'checkout', unit: 'ranger:002', intent: 'installation'}]);
});
