import {test, expect} from '@playwright/test';
import {mountTransfers, SERVICE, OWNER} from './helpers/transfer-fixture.mjs';
// James, 28 Dec 2026: tested first, then on the shelf, then "Transfer to tech" is all IT does. The screens run on the real SQL.
let f; test.afterEach(async () => { await f?.close(); f = null; });
test.beforeEach(async ({page}) => { await page.setViewportSize({width: 390, height: 844}); });
const png = {name: 'u.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGOUM/JmwAaYsIoOWgkAfr0Aq1lxSPMAAAAASUVORK5CYII=', 'base64')};
const start = page => page.addScriptTag({type: 'module', url: '/tech-checks/start-here/host.js'});
const box = page => page.getByRole('dialog');
async function shelve(page, tag = '001', type = 'Sniper') {
  await page.locator('[data-sh-tile="shelf"]').click();
  await box(page).getByRole('button', {name: 'Test a unit and shelve it'}).click();
  await box(page).getByLabel('Find a unit to test').fill(tag);
  await box(page).getByRole('button', {name: type + ' ' + tag, exact: true}).click();
}
test('IT tests a unit once, shelves it, and one tap plus a name sends it to the tech', async ({page}) => {
  f = await mountTransfers(page, {role: 'it', shelfStock: true}); await start(page);
  await expect(page.locator('[data-sh-tile="shelf"]')).toContainText('0 ready · short on Sniper, Ranger, Spotter, Solar Spotter');
  await shelve(page);
  const put = box(page).getByRole('button', {name: 'Put it on the shelf'}), tests = box(page).locator('[data-field]');
  await expect(put).toBeDisabled(); expect(await tests.count()).toBe(7);
  await tests.nth(0).click(); await tests.nth(1).click();
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/shelf-test.png'});
  // Closed half way: it goes on where it was.
  await page.waitForTimeout(200); await box(page).getByRole('button', {name: 'Close'}).click();
  await page.locator('[data-sh-tile="shelf"]').click(); await box(page).getByRole('button', {name: 'Test a unit and shelve it'}).click();
  await box(page).getByRole('button', {name: 'Go on with Sniper 001'}).click();
  await expect(box(page).locator('[data-field][aria-pressed="true"]')).toHaveCount(2);
  for (let i = 2; i < 7; i++) await tests.nth(i).click();
  await expect(put).toBeDisabled(); await box(page).getByLabel('Photo of Sniper 001').setInputFiles(png); await expect(put).toBeEnabled();
  await put.click(); await expect(box(page)).toContainText('Sniper 001 is on the shelf, ready to hand out.');
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/shelf-list.png'});
  await box(page).getByRole('button', {name: 'Transfer to tech'}).click();
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/shelf-who.png'});
  await box(page).getByRole('button', {name: 'Synthetic Service', exact: true}).click();
  await expect(box(page)).toContainText('Sniper 001 is on its way to Synthetic Service.');
  await expect(box(page).locator('[data-sh-shelf]')).toHaveCount(0);
  const t = (await f.db.query('select state, purpose, service_actor, manifest from app_private.techcheck_transfers')).rows;
  expect(t.length).toBe(1); expect([t[0].state, t[0].purpose, t[0].service_actor, t[0].manifest[0].unit_tag]).toEqual(['awaiting_service', 'truck_replenishment', SERVICE, '001']);
  // Cancelled: it is back on the shelf, and can be sent again without testing it again.
  await f.db.exec("update app_private.techcheck_transfers set state='cancelled'; delete from app_private.techcheck_transfer_reservations");
  await box(page).getByRole('button', {name: 'Close'}).click(); await page.locator('[data-sh-tile="shelf"]').click();
  await box(page).getByRole('button', {name: 'Transfer to tech'}).click(); await box(page).getByRole('button', {name: 'Other Service', exact: true}).click();
  await expect(box(page)).toContainText('on its way to Other Service');
  expect((await f.db.query("select count(*)::int n from app_private.techcheck_transfers where state='awaiting_service'")).rows[0].n).toBe(1);
  expect(f.errors).toEqual([]); expect(f.unexpected).toEqual([]);
});
test('no shelf tile before the database has it', async ({page}) => {
  f = await mountTransfers(page, {role: 'it'}); await start(page);
  await expect(page.locator('[data-sh-tile="out"]')).toBeVisible(); await page.waitForTimeout(400); await expect(page.locator('[data-sh-tile="shelf"]')).toHaveCount(0);
});
test('the database keeps Service out, untested units off, and a unit that went out has to be tested again', async ({page}) => {
  f = await mountTransfers(page, {role: 'it', shelfStock: true}); await start(page);
  const as = async (who, sql, args = []) => { await f.db.exec('reset role'); await f.db.query("select set_config('test.actor',$1,false)", [who]); await f.db.exec('set role authenticated'); try { return (await f.db.query(sql, args)).rows; } finally { await f.db.exec('reset role'); } };
  await expect(as(SERVICE, 'select public.shelf_v1()')).rejects.toThrow(/Only IT/);
  await expect(as(OWNER, "select public.shelf_put_v1(gen_random_uuid(),'sniper:001','{\"power_ok\":true}','x')")).rejects.toThrow(/Every test has to pass/);
  await f.db.exec(`insert into app_private.shelf_stock(id,equipment_key,family,unit_tag,checks,photo,tested_by,tested_by_name,tested_at) values (gen_random_uuid(),'sniper:001','Sniper','001','{}','p','${OWNER}','O',now()-interval '1 day')`);
  const n = async () => (await as(OWNER, 'select public.shelf_v1() s'))[0].s.ready.length;
  expect(await n()).toBe(1);
  await f.db.exec(`insert into app_private.techcheck_transfers(id,it_actor,service_actor,it_name,service_name,manifest,state,purpose,purpose_revision) values (gen_random_uuid(),'${OWNER}','${SERVICE}','O','S','[{"equipment_key":"sniper:001"}]','returned_review','truck_replenishment',1)`);
  expect(await n()).toBe(0);
});
