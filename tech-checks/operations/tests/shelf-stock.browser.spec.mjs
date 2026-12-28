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
  await box(page).getByRole('button', {name: 'Add a ' + type}).click();
  await box(page).getByLabel('Find a unit to test').fill(tag);
  await box(page).getByRole('button', {name: type + ' ' + tag, exact: true}).click();
}
test('IT tests a unit once, shelves it, and one tap plus a name sends it to the tech', async ({page}) => {
  f = await mountTransfers(page, {role: 'it', shelfStock: true}); await start(page);
  await expect(page.locator('[data-sh-tile="shelf"]')).toContainText('0 ready · short on Sniper, Ranger, Spotter, Solar Spotter');
  await page.locator('[data-sh-tile="shelf"]').click(); await expect(box(page).locator('[data-sh-kind]')).toHaveCount(4); await expect(box(page).locator('[data-sh-kind="Sniper"]')).toContainText('0 of 20');
  // James, 28 Dec 2026: at least 2 of each, and 20 open spots for each. An open spot is a way in.
  await expect(box(page).locator('[data-sh-kind="Ranger"]')).toContainText('Add 2 more to have at least 2.'); await expect(box(page).locator('.sh-shelf-spot')).toHaveCount(80);
  await box(page).getByRole('button', {name: 'Open Ranger spot 20, add a unit'}).click(); await expect(box(page)).toContainText('Which Ranger are you adding?'); await box(page).getByRole('button', {name: 'Back'}).click();
  expect(await box(page).evaluate(d => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/shelf-empty.png'});
  await box(page).getByRole('button', {name: 'Close'}).click();
  await shelve(page);
  const put = box(page).getByRole('button', {name: 'Put it on the shelf'}), tests = box(page).locator('[data-field]');
  await expect(put).toBeDisabled(); expect(await tests.count()).toBe(7);
  await tests.nth(0).click(); await tests.nth(1).click();
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/shelf-test.png'});
  // Closed half way: it goes on where it was.
  await page.waitForTimeout(200); await box(page).getByRole('button', {name: 'Close'}).click();
  await page.locator('[data-sh-tile="shelf"]').click(); await box(page).getByRole('button', {name: 'Add a Sniper'}).click();
  await box(page).getByRole('button', {name: 'Go on with Sniper 001'}).click();
  await expect(box(page).locator('[data-field][aria-pressed="true"]')).toHaveCount(2);
  for (let i = 2; i < 7; i++) await tests.nth(i).click();
  await expect(put).toBeDisabled(); await box(page).getByLabel('Photo of Sniper 001').setInputFiles(png); await expect(put).toBeEnabled();
  await put.click(); await expect(box(page)).toContainText('Sniper 001 is on the shelf, ready to hand out.');
  const sniper = box(page).locator('[data-sh-kind="Sniper"]'); await expect(sniper).toContainText('1 of 20'); await expect(sniper).toContainText('Sniper 001'); await expect(sniper.locator('.sh-shelf-spot')).toHaveCount(19); await expect(box(page).getByRole('button', {name: 'Add another Sniper'})).toBeVisible();
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/shelf-list.png'});
  await box(page).getByRole('button', {name: 'Transfer', exact: true}).click();
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/shelf-who.png'});
  await box(page).getByRole('button', {name: 'Synthetic Service', exact: true}).click();
  await expect(box(page)).toContainText('Sniper 001 is on its way to Synthetic Service.');
  await expect(box(page).locator('[data-sh-shelf]')).toHaveCount(0);
  const t = (await f.db.query('select state, purpose, service_actor, manifest from app_private.techcheck_transfers')).rows;
  expect(t.length).toBe(1); expect([t[0].state, t[0].purpose, t[0].service_actor, t[0].manifest[0].unit_tag]).toEqual(['awaiting_service', 'truck_replenishment', SERVICE, '001']);
  // Cancelled: it is back on the shelf, and can be sent again without testing it again.
  await f.db.exec("update app_private.techcheck_transfers set state='cancelled'; delete from app_private.techcheck_transfer_reservations");
  await box(page).getByRole('button', {name: 'Close'}).click(); await page.locator('[data-sh-tile="shelf"]').click();
  await box(page).getByRole('button', {name: 'Transfer', exact: true}).click(); await box(page).getByRole('button', {name: 'Other Service', exact: true}).click();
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

test('IT takes a unit off its shelf in two taps, and No keeps it', async ({page}) => {
  f = await mountTransfers(page, {role: 'it', shelfStock: true}); await f.db.exec(`insert into app_private.shelf_stock(id,equipment_key,family,unit_tag,checks,photo,tested_by,tested_by_name) values (gen_random_uuid(),'sniper:001','Sniper','001','{}','p','${OWNER}','O')`);
  await start(page); await page.locator('[data-sh-tile="shelf"]').click();
  const unit = box(page).locator('[data-sh-shelf="sniper:001"]');
  await unit.getByRole('button', {name: 'Take off'}).click(); await unit.getByRole('button', {name: 'No, keep it'}).click(); await expect(unit).toContainText('Sniper 001');
  await unit.getByRole('button', {name: 'Take off'}).click(); await unit.getByRole('button', {name: 'Yes, take it off'}).click();
  await expect(box(page)).toContainText('Sniper 001 is off the shelf.'); await expect(box(page).locator('[data-sh-shelf]')).toHaveCount(0);
  expect((await f.db.query('select count(*)::int n from app_private.shelf_stock where removed_at is not null')).rows[0].n).toBe(1);
  await box(page).getByRole('button', {name: 'Add a Sniper'}).click(); await expect(box(page).getByRole('button', {name: 'Sniper 001', exact: true})).toBeVisible();
});

test('a shelf unit can go to a job: the install handoff opens with it already in, and it stays Ready until sent', async ({page}) => {
  f = await mountTransfers(page, {role: 'it', shelfStock: true}); await f.db.exec(`insert into app_private.shelf_stock(id,equipment_key,family,unit_tag,checks,photo,tested_by,tested_by_name) values (gen_random_uuid(),'sniper:001','Sniper','001','{}','p','${OWNER}','O')`);
  await start(page); await page.locator('[data-sh-tile="shelf"]').click();
  await expect(box(page).locator('[data-sh-shelf="sniper:001"]')).toContainText('Ready');
  await box(page).getByRole('button', {name: 'Transfer', exact: true}).click(); await box(page).getByRole('button', {name: 'New install'}).click();
  const form = page.getByRole('form', {name: 'Equipment transfer form'}); await expect(form).toBeVisible();
  await expect(form.getByLabel('What is this equipment for?')).toHaveValue('installation'); await expect(form).toContainText('Sniper 001');
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/shelf-job.png'});
  expect((await f.db.query('select count(*)::int n from app_private.shelf_stock where removed_at is null and transfer_id is null')).rows[0].n).toBe(1);
  expect(f.errors).toEqual([]);
});

test('Sniper 2- and Sniper 4- units go on the shelf as Snipers, and never pass for the regular one with the same number', async ({page}) => {
  f = await mountTransfers(page, {role: 'it', shelfStock: true, newSnipers: true}); await start(page);
  await page.locator('[data-sh-tile="shelf"]').click(); await box(page).getByRole('button', {name: 'Add a Sniper'}).click();
  await expect(box(page).locator('.sh-shelf-hits button')).toHaveText(['Sniper 001', 'Sniper 2-344', 'Sniper 4-101', 'Sniper 101']);
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/sniper-pick.png'});
  await box(page).getByLabel('Find a unit to test').fill('2-344'); await box(page).getByRole('button', {name: 'Sniper 2-344', exact: true}).click();
  await expect(box(page)).toContainText('Is video / recording from every camera working on Sniper 2-344?'); await expect(box(page)).not.toContainText('both bullet');
  const tests = box(page).locator('[data-field]'); for (let i = 0; i < await tests.count(); i++) await tests.nth(i).click();
  await box(page).getByLabel('Photo of Sniper 2-344').setInputFiles(png); await box(page).getByRole('button', {name: 'Put it on the shelf'}).click();
  await expect(box(page).locator('[data-sh-kind="Sniper"]')).toContainText('1 of 20'); await expect(box(page).locator('[data-sh-shelf="sniper_2:344"]')).toContainText('Sniper 2-344');
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/sniper-on-shelf.png'});
  await box(page).getByRole('button', {name: 'Transfer', exact: true}).click(); await box(page).getByRole('button', {name: 'Synthetic Service', exact: true}).click();
  await expect(box(page)).toContainText('Sniper 2-344 is on its way to Synthetic Service.');
  const m = (await f.db.query('select manifest m from app_private.techcheck_transfers')).rows[0].m[0]; expect([m.equipment_key, m.family, m.unit_tag]).toEqual(['sniper_2:344', 'Sniper', '2-344']);
  // The equipment list itself is as it was: the camera checks read it.
  expect((await f.db.query("select canonical_family c, unit_tag t from equipment_master where equipment_key='sniper_2:344'")).rows[0]).toEqual({c: 'Sniper 2', t: '344'});
  expect(f.errors).toEqual([]); expect(f.unexpected).toEqual([]);
});

test('a full shelf keeps growing: twenty units still leave five open spots', async ({page}) => {
  f = await mountTransfers(page, {role: 'it', shelfStock: true}); await start(page);
  const rule = await page.evaluate(async () => { const m = await import('/tech-checks/start-here/shelf.js'); return [[0, 1, 19, 20, 23, 25].map(m.shelfRoom), [0, 1, 2, 3].map(n => m.shelfWant(Array(n)))]; });
  expect(rule).toEqual([[20, 20, 20, 25, 25, 30], [2, 2, 2, 3]]);
});
// James, 28 Dec 2026, photo of a unit labelled HD253: "it's a solar/110 unit. How do I add this here?" It was only on the Spotter list.
test('a hybrid is on the Solar Spotter list too, and HD253 finds it from any list', async ({page}) => {
  f = await mountTransfers(page, {role: 'it', shelfStock: true}); await start(page);
  await f.db.exec("insert into equipment_master values('mhelp:253','253','Spotter HD','Spotter','Spotter','Spotter 253 - SOLAR COMPATIBLE','shop',now()),('spotter:096','096','Spotter','Spotter','Spotter','Spotter 096','shop',now())");
  await page.locator('[data-sh-tile="shelf"]').click(); await box(page).getByRole('button', {name: 'Add a Solar Spotter'}).click();
  await expect(box(page)).toContainText('Hybrids, solar or 110. They go on the Spotter shelf:');
  await expect(box(page).getByRole('button', {name: 'Spotter 253', exact: true})).toBeVisible(); await expect(box(page).getByRole('button', {name: 'Spotter 096', exact: true})).toHaveCount(0);
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/shelf-hybrid-' + page.viewportSize().width + '.png'});
  await box(page).getByRole('button', {name: 'Back'}).click(); await box(page).getByRole('button', {name: 'Add a Ranger'}).click();
  await box(page).getByLabel('Find a unit to test').fill('HD253'); await expect(box(page)).toContainText('Same number, another kind:');
  await box(page).getByRole('button', {name: 'Spotter 253', exact: true}).click(); await expect(box(page)).toContainText('Test Spotter 253');
});
