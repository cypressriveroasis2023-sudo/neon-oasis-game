import {test, expect} from '@playwright/test';
import {mountTransfers, SERVICE, OWNER, IT} from './helpers/transfer-fixture.mjs';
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

// James, 29 Dec 2026, photo of SS059: "I can't add this unit to solar spotter shelf. I don't want this to be a problem". A unit a tech
// sent back and IT has not checked in is not free in the shop; the Add list says so and sends IT to the check-in.
test('a unit sent back but not checked in is listed as Check it in first, and the button opens the check-in', async ({page}) => {
  const ret = (tag, state, name) => ({id: crypto.randomUUID(), service_tech_id: SERVICE, service_tech_name: name, returned_key: 'solar_spotter:' + tag, family: 'Solar Spotter', unit_tag: tag, state});
  f = await mountTransfers(page, {role: 'it', shelfStock: true, returnsContext: {version: 1, actor_id: IT, role: 'it', truck: [], equipment: [], pending_count: 1,
    returns: [ret('59', 'waiting_it', 'Alonzo Parker'), ret('12', 'received', 'Alonzo Parker'), {...ret('7', 'waiting_it', 'Josh'), family: 'Sniper'}]}}); await start(page);
  await page.evaluate(() => { const b = document.createElement('button'); b.dataset.cosTicketfreeReturns = ''; b.textContent = 'Check in returns (1)'; b.onclick = () => { window.checkedIn = (window.checkedIn || 0) + 1; }; document.body.append(b); });
  await page.locator('[data-sh-tile="shelf"]').click(); await box(page).getByRole('button', {name: 'Add a Solar Spotter'}).click();
  await expect(box(page)).toContainText('Sent back, not checked in yet. Check it in first, then it can go on the shelf:');
  await expect(box(page).locator('[data-sh-checkin]')).toHaveText(['Solar Spotter 59 \u00b7 from Alonzo Parker \u00b7 Check it in first']);
  await box(page).getByLabel('Find a unit to test').fill('059'); await expect(box(page).locator('[data-sh-checkin]')).toHaveCount(1);
  await box(page).getByLabel('Find a unit to test').fill('12'); await expect(box(page).locator('[data-sh-checkin]')).toHaveCount(0);
  await box(page).getByLabel('Find a unit to test').fill('');
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/shelf-checkin-' + page.viewportSize().width + '.png'});
  await box(page).locator('[data-sh-checkin]').click();
  await expect.poll(() => page.evaluate(() => window.checkedIn)).toBe(1); await expect(box(page)).toHaveCount(0);
});

// James, 28 Dec 2026 ("A"): ask if it charges from solar, and do not ask IT the same checks again for a new install or a swap.
async function shelfIt(page, type, name) {
  await box(page).getByRole('button', {name: 'Add a ' + type}).click(); await box(page).getByRole('button', {name, exact: true}).click();
  const tests = box(page).locator('[data-field]'), n = await tests.count(); for (let i = 0; i < n; i++) await tests.nth(i).click();
  await box(page).getByLabel('Photo of ' + name).setInputFiles(png); await box(page).getByRole('button', {name: 'Put it on the shelf'}).click();
  await expect(box(page)).toContainText(name + ' is on the shelf, ready to hand out.'); return n;
}
test('Solar Spotters and hybrids have to charge from solar; a plain Spotter is not asked', async ({page}) => {
  f = await mountTransfers(page, {role: 'it', shelfStock: true}); await start(page);
  await f.db.exec("insert into equipment_master values('mhelp:253','253','Spotter HD','Spotter','Spotter','Spotter 253 - SOLAR COMPATIBLE','shop',now()),('spotter:096','096','Spotter','Spotter','Spotter','Spotter 096','shop',now())");
  await page.locator('[data-sh-tile="shelf"]').click();
  for (const [type, name, asked] of [['Solar Spotter', 'Solar Spotter 039', 1], ['Solar Spotter', 'Spotter 253', 1], ['Spotter', 'Spotter 253', 1], ['Spotter', 'Spotter 096', 0]]) {
    await box(page).getByRole('button', {name: 'Add a ' + type}).click(); await box(page).getByRole('button', {name, exact: true}).click();
    await expect(box(page).getByRole('button', {name: 'Does ' + name + ' charge from solar?'})).toHaveCount(asked);
    if (process.env.SHOT_DIR && name === 'Spotter 253') await page.screenshot({path: process.env.SHOT_DIR + '/solar-question.png'});
    await box(page).getByRole('button', {name: 'Back'}).click();
  }
  expect(await shelfIt(page, 'Solar Spotter', 'Spotter 253')).toBe(11);
  // The database asks too, whatever screen is used.
  const row = (await f.db.query("select checks, photo from app_private.shelf_stock")).rows[0]; expect(row.checks.solar_charging_ok).toBe(true);
  const {solar_charging_ok, ...rest} = row.checks;
  const put = async (key, checks) => { await f.db.exec('reset role'); await f.db.query("select set_config('test.actor',$1,false)", [OWNER]); await f.db.exec('set role authenticated'); try { await f.db.query("select public.shelf_put_v1(gen_random_uuid(),$1,$2,'x')", [key, checks]); } finally { await f.db.exec('reset role'); } };
  await expect(put('mhelp:253', rest)).rejects.toThrow(/charges from solar first/);
  await expect(put('spotter:096', rest)).rejects.toThrow(/Take a photo/);
  expect(f.errors).toEqual([]); expect(f.unexpected).toEqual([]);
});
for (const [where, size] of [['phone', {width: 390, height: 844}], ['desk', {width: 1440, height: 900}]]) for (const job of ['New install', 'Swap at a site'])
test(job + ' from the shelf on a ' + where + ': the shelf test and photo go with it, only the job questions are asked', async ({page}) => {
  await page.setViewportSize(size); f = await mountTransfers(page, {role: 'it', desktopForm: where === 'desk', shelfStock: true, checkoutSimPolicy: true}); await start(page);
  if (where === 'phone') await page.locator('[data-sh-tile="shelf"]').click();
  else await page.evaluate(async () => { const [{shelfStock}, {sheet}] = await Promise.all([import('/tech-checks/start-here/shelf.js'), import('/tech-checks/start-here/sheet.js')]); void shelfStock({context: window.TechCheckContext, sheet, job: (unit, intent) => dispatchEvent(new CustomEvent('techcheck:start-job', {detail: {kind: 'checkout', unit, intent}}))}); });
  expect(await shelfIt(page, 'Solar Spotter', 'Solar Spotter 039')).toBe(8);
  await box(page).getByRole('button', {name: 'Transfer', exact: true}).click(); await box(page).getByRole('button', {name: job}).click();
  const form = page.getByRole('form', {name: 'Equipment transfer form'}); await expect(form).toBeVisible();
  await expect(form.locator('[data-check]')).toHaveCount(3); await expect(form.locator('[data-transfer-photo]')).toHaveCount(0);
  await expect(form.locator('[data-shelf-done]')).toContainText('Tested on the shelf');
  const swap = job !== 'New install', seen = []; let shot = false;
  for (let i = 0; i < 25; i++) {
    const title = (await form.locator('.tc-guide-name').textContent()).trim(); if (seen.at(-1) !== title) seen.push(title);
    if (i === 0) expect(title).not.toBe('What is this unit for?'); // already said on the shelf page
    const on = s => form.locator(s).filter({visible: true});
    if (process.env.SHOT_DIR && !shot && await on('[data-shelf-done]').count()) { shot = true; await page.screenshot({path: process.env.SHOT_DIR + '/shelf-job-' + where + '-' + (swap ? 'swap' : 'install') + '.png'}); }
    if (await on('.tc-check-tiles').count()) { await on('.tc-check-tiles button:text-is("Pass")').click(); await expect(form.locator('.tc-guide-name')).not.toHaveText(title); continue; }
    if (await on('[data-check] input').count()) for (const c of await on('[data-check] input').all()) await c.check();
    const who = form.getByLabel('Receiving Service technician'); if (await form.locator('.g-on:has(select[aria-label="Receiving Service technician"])').count()) await who.selectOption(SERVICE, {force: true});
    const sim = form.locator('.g-on [data-transfer-field="simIncluded"],.g-on[data-transfer-field="simIncluded"]'); if (await sim.count() && await sim.inputValue() === '') { await sim.selectOption('yes', {force: true}); continue; }
    if (await on('[data-transfer-field="simText"]').count()) await on('[data-transfer-field="simText"]').fill('8901000000000000001');
    if (await on('[data-transfer-field="batteryConfiguration"]').count()) await on('[data-transfer-field="batteryConfiguration"]').selectOption({index: 1});
    const pack = form.locator('.tc-phone-options.g-on button').first(); if (await pack.count() && !await form.locator('.tc-phone-options.g-on button[aria-pressed="true"]').count()) { await pack.click(); await page.waitForTimeout(350); continue; }
    const battery = on('[data-transfer-field="batteryText"]'); if (await battery.count() && await battery.inputValue() === '') await battery.fill('4');
    const typed = page.getByRole('radio', {name: 'Type signature', exact: true});
    if (await typed.isVisible()) { await typed.check(); await page.getByRole('textbox', {name: 'Type your full name', exact: true}).fill(await page.evaluate(() => window.TechCheckContext.getProfile().full_name)); }
    if (await on('button[type=submit]').count()) break;
    await on('.tc-guide-moves .tc-guide-next').click(); await page.waitForTimeout(60);
  }
  if (where === 'phone' && process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/shelf-job-review-' + (swap ? 'swap' : 'install') + '.png'});
  expect(seen.filter(t => /charge from solar|power on|photograph/.test(t))).toEqual([]);
  await page.getByRole('checkbox', {name: 'I confirm this report is accurate', exact: true}).check(); await form.locator('button[type=submit]').click();
  await expect.poll(async () => (await f.db.query("select count(*)::int n from app_private.techcheck_transfers where state='awaiting_service'")).rows[0].n).toBe(1);
  const sent = (await f.db.query("select snapshot->'checks'->'solar_spotter:039' c, photos p, snapshot->>'purpose' u from app_private.techcheck_transfer_events where kind='checkout'")).rows[0];
  for (const field of ['power_ok', 'solar_charging_ok', 'delivery_sim_ok', 'delivery_recording_ok', 'safe_ok', 'delivery_monitoring_ok', 'delivery_ticket_count_ok', 'delivery_customer_email_app_ok']) expect(sent.c[field], field).toBe(true);
  expect(sent.p.filter(x => x.kind === 'unit')).toHaveLength(1); expect(sent.u).toBe('installation');
  if (where === 'phone') console.log(job, JSON.stringify(seen));
  expect(f.errors).toEqual([]); expect(f.unexpected).toEqual([]);
});
test('a job left half done asks everything again once the unit is taken off the shelf', async ({page}) => {
  f = await mountTransfers(page, {role: 'it', shelfStock: true, checkoutSimPolicy: true}); await start(page);
  await page.locator('[data-sh-tile="shelf"]').click(); await shelfIt(page, 'Solar Spotter', 'Solar Spotter 039');
  await box(page).getByRole('button', {name: 'Transfer', exact: true}).click(); await box(page).getByRole('button', {name: 'New install'}).click();
  const form = page.getByRole('form', {name: 'Equipment transfer form'}); await expect(form.locator('[data-check]')).toHaveCount(3);
  await page.getByRole('button', {name: 'Save and exit'}).click(); await expect(form).toHaveCount(0);
  await f.db.exec("update app_private.shelf_stock set removed_at=now()");
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('techcheck:start-job', {detail: {kind: 'checkout'}})));
  await expect(form.locator('[data-check]')).toHaveCount(11); await expect(form.locator('[data-transfer-photo]')).toHaveCount(1); await expect(form.locator('[data-shelf-done]')).toHaveCount(0);
});

// James, 29 Dec 2026, from the tape on his rack: HD253 "Cams 1, 3 need SD cards". A unit that still needs something is listed, never counted.
test('a unit that is not ready says what it needs, and leaves the list once it is fixed and tested', async ({page}) => {
  f = await mountTransfers(page, {role: 'it', shelfStock: true}); await start(page);
  await f.db.exec("insert into equipment_master values('mhelp:253','253','Spotter HD','Spotter','Spotter','Spotter 253 - SOLAR COMPATIBLE','shop',now())");
  await page.locator('[data-sh-tile="shelf"]').click(); await box(page).getByRole('button', {name: 'Add a Spotter'}).click();
  await box(page).getByRole('button', {name: 'Spotter 253', exact: true}).click(); await box(page).getByRole('button', {name: 'Not ready yet? Say what it needs'}).click();
  const save = box(page).getByRole('button', {name: 'Save', exact: true}), more = box(page).getByLabel('Say more about what Spotter 253 needs');
  await expect(save).toBeDisabled(); await box(page).getByRole('button', {name: 'Something else'}).click(); await expect(save).toBeDisabled(); await box(page).getByRole('button', {name: 'Something else'}).click();
  await box(page).getByRole('button', {name: 'SD card', exact: true}).click(); await more.fill('cameras 1 and 3');
  expect(await box(page).evaluate(d => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/wait-needs.png'});
  await save.click(); await expect(box(page)).toContainText('Spotter 253 is on the Not ready yet list.');
  const row = box(page).locator('[data-sh-kind="Spotter"]'), wait = box(page).locator('[data-sh-wait="mhelp:253"]');
  await expect(row).toContainText('0 of 20'); await expect(row).toContainText('Add 2 more'); await expect(wait).toContainText('Needs SD card: cameras 1 and 3'); await expect(wait).toContainText('Synthetic IT');
  if (process.env.SHOT_DIR) { await wait.scrollIntoViewIfNeeded(); await page.screenshot({path: process.env.SHOT_DIR + '/wait-list.png'}); }
  await wait.getByRole('button', {name: 'Change what Spotter 253 needs'}).click(); await expect(more).toHaveValue('cameras 1 and 3'); await expect(box(page).getByRole('button', {name: 'SD card', exact: true})).toHaveAttribute('aria-pressed', 'true');
  await more.fill('camera 3'); await save.click(); await expect(wait).toContainText('Needs SD card: camera 3'); await expect(box(page).locator('[data-sh-wait]')).toHaveCount(1);
  await wait.getByRole('button', {name: 'Fixed. Test Spotter 253'}).click(); await expect(box(page)).toContainText('It needed SD card: camera 3');
  const tests = box(page).locator('[data-field]'), n = await tests.count(); for (let i = 0; i < n; i++) await tests.nth(i).click();
  await box(page).getByLabel('Photo of Spotter 253').setInputFiles(png); await box(page).getByRole('button', {name: 'Put it on the shelf'}).click();
  await expect(row).toContainText('1 of 20'); await expect(box(page).locator('[data-sh-wait]')).toHaveCount(0);
  // Something breaks on a ready one: it stops being ready. Then off the list altogether.
  await row.getByRole('button', {name: 'Take off'}).click(); await row.getByRole('button', {name: 'It needs something fixed'}).click();
  await box(page).getByRole('button', {name: 'Battery', exact: true}).click(); await save.click(); await expect(row).toContainText('0 of 20'); await expect(wait).toContainText('Needs Battery');
  await wait.getByRole('button', {name: 'Change what Spotter 253 needs'}).click(); await box(page).getByRole('button', {name: 'Take it off this list'}).click(); await expect(box(page)).toContainText('is off the Not ready yet list'); await expect(wait).toHaveCount(0);
  expect(f.errors).toEqual([]); expect(f.unexpected).toEqual([]);
});
test('the not-ready list keeps Service out, wants a reason, and forgets a unit that went out', async ({page}) => {
  f = await mountTransfers(page, {role: 'it', shelfStock: true});
  const as = async (who, sql) => { await f.db.exec('reset role'); await f.db.query("select set_config('test.actor',$1,false)", [who]); await f.db.exec('set role authenticated'); try { return (await f.db.query(sql)).rows; } finally { await f.db.exec('reset role'); } };
  await expect(as(SERVICE, `select public.shelf_wait_v1('sniper:001','["Battery"]','')`)).rejects.toThrow(/Only IT/);
  await expect(as(OWNER, `select public.shelf_wait_v1('sniper:001','[]',' ')`)).rejects.toThrow(/Tap what it needs/);
  await expect(as(OWNER, 'select * from app_private.shelf_waiting')).rejects.toThrow(/permission denied/);
  const r = (await as(OWNER, `select public.shelf_wait_v1('sniper:001','["Modem or router"]','2-port') s`))[0].s; expect(r.waiting.map(w => [w.tag, w.needs, w.note])).toEqual([['001', ['Modem or router'], '2-port']]);
  await f.db.exec(`insert into app_private.techcheck_transfers(id,it_actor,service_actor,it_name,service_name,manifest,state,purpose,purpose_revision,created_at) values (gen_random_uuid(),'${OWNER}','${SERVICE}','O','S','[{"equipment_key":"sniper:001"}]','returned_review','truck_replenishment',1,now()+interval '1 minute')`);
  expect((await as(OWNER, 'select public.shelf_v1() s'))[0].s.waiting).toEqual([]);
});
test('before the database keeps that list, the shelf is as it was', async ({page}) => {
  f = await mountTransfers(page, {role: 'it', shelfStock: 'nolist'}); await start(page);
  await page.locator('[data-sh-tile="shelf"]').click(); await box(page).getByRole('button', {name: 'Add a Sniper'}).click(); await box(page).getByRole('button', {name: 'Sniper 001', exact: true}).click();
  await expect(box(page)).toContainText('Test Sniper 001'); await expect(box(page).getByRole('button', {name: /Not ready yet/})).toHaveCount(0);
});

// James, 29 Dec 2026: Solar Spotter 59 came back with "Cameras did not upgrade in a field, even after swapping SIM card", was
// checked in and tested onto the shelf a minute later, and the note was never shown. Now the test says it first, and the unit
// goes on the shelf only once IT taps that it is fixed; whoever hands it out sees the note on its card.
test('a unit sent back with a problem note shows it, and needs "I fixed this" before it goes on the shelf', async ({page}) => {
  const at = new Date(Date.now() - 864e5).toISOString(), ret = (key, notes) => ({id: crypto.randomUUID(), service_tech_id: SERVICE, service_tech_name: 'Alonzo Parker', returned_key: key, family: 'Sniper', unit_tag: key.split(':')[1], state: 'checked_in', received_at: at, notes});
  f = await mountTransfers(page, {role: 'it', shelfStock: true, returnsContext: {version: 1, actor_id: IT, role: 'it', truck: [], equipment: [], pending_count: 0,
    returns: [ret('sniper:001', 'Cameras did not upgrade in a field, even after swapping SIM card'), ret('sniper:101', 'Good')]}}); await start(page);
  await shelve(page);
  await expect(box(page).locator('.sh-shelf-came-top')).toContainText('Sent back by Alonzo Parker');
  await expect(box(page).locator('.sh-shelf-came-top')).toContainText('\u201cCameras did not upgrade in a field, even after swapping SIM card\u201d');
  const put = box(page).getByRole('button', {name: 'Put it on the shelf'}), tests = box(page).locator('[data-field]');
  for (let i = 0; i < await tests.count(); i++) await tests.nth(i).click();
  await box(page).getByLabel('Photo of Sniper 001').setInputFiles(png); await expect(put).toBeDisabled();
  if (process.env.SHOT_DIR) { await box(page).locator('.sh-shelf-came-top').scrollIntoViewIfNeeded(); await page.screenshot({path: process.env.SHOT_DIR + '/shelf-came-top-' + page.viewportSize().width + '.png'}); await put.scrollIntoViewIfNeeded(); }
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/shelf-came-' + page.viewportSize().width + '.png'});
  await box(page).getByRole('button', {name: 'I fixed this and tested it again'}).click(); await expect(put).toBeEnabled();
  await put.click(); await expect(box(page)).toContainText('Sniper 001 is on the shelf, ready to hand out.');
  await expect(box(page).locator('[data-sh-shelf="sniper:001"] .sh-shelf-came')).toContainText('Cameras did not upgrade');
  // A plain "Good" asks nothing more, and a return over 30 days old is not brought up again.
  const rule = await page.evaluate(async ([a, b]) => { const m = await import('/tech-checks/start-here/shelf.js'); return [m.shelfReturnNote([a], 'sniper:101'), m.shelfReturnNote([b], 'sniper:001')]; },
    [ret('sniper:101', 'Good.'), {...ret('sniper:001', 'Dead battery'), received_at: new Date(Date.now() - 40 * 864e5).toISOString()}]);
  expect(rule).toEqual([null, null]);
  expect(f.errors).toEqual([]); expect(f.unexpected).toEqual([]);
});
