import {test, expect} from '@playwright/test';
import {mountServiceBasics} from './helpers/service-basics-fixture.mjs';

// 28 Dec 2026: a new Service tech did the inspection and all 36 screens of the daily truck check, and only then was told, one
// unit at a time, that IT had not handed him his own truck's units. His one-time truck count was due and nothing said so.

const png = {name: 'inventory.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGOUM/JmwAaYsIoOWgkAfr0Aq1lxSPMAAAAASUVORK5CYII=', 'base64')};

// The page's own fake database, with the truck count following public.truck_count_*_v1: a count puts units on the truck, and
// the daily check is refused for a unit nobody handed over, as the live rule does.
async function mount(page, {width = 390, due = true, slots = {}, inspected = true, fromIt = [], coming = [], steps = false} = {}) {
  await page.setViewportSize({width, height: width < 700 ? 844 : 900});
  await page.addInitScript(on => { if (on) window.__COS_DAY_STEPS__ = true; }, steps);
  await mountServiceBasics(page);
  await page.evaluate(({due, slots, inspected, fromIt, coming}) => {
    const f = fixture; f.readiness.inspection_ready = inspected;
    for (const u of f.readiness.units) if (slots[u.equipment_type]) { u.unit_tag = slots[u.equipment_type]; u.status = 'assigned'; }
    const t = window.truck = {needed: due, counted: null, calls: [], toSign: [], coming, fromIt};
    const state = () => ({needed: t.needed, me: 'Synthetic Service', counted_at: t.counted ? '2026-12-28T16:20:00Z' : null, counted: t.counted});
    const db = TechCheckContext.db, original = db.rpc;
    db.storage.from = () => ({upload: async path => { fixture.uploaded.push({path}); return {}; }, createSignedUrl: async () => ({data: {signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw='}})});
    db.rpc = async (name, args) => {
      if (name === 'truck_count_state_v1') return {data: state()};
      if (name === 'truck_count_check_v1') return {data: {type: args.p_type, tag: String(args.p_tag).trim().padStart(3, '0'), known: true, mine: false, blocked: null}};
      if (name === 'truck_count_submit_v1') {
        t.calls.push({name, args: structuredClone(args)});
        for (const u of args.p_units) { const row = f.readiness.units.find(r => r.equipment_type === u.type); row.unit_tag = u.tag; row.status = 'assigned'; }
        args.p_sims.forEach((n, i) => { f.readiness.sims[i].sim_number = n; f.readiness.sims[i].status = 'assigned'; });
        Object.assign(f.readiness.stock, args.p_stock); t.needed = false;
        t.counted = {units: args.p_units.map(u => ({type: u.type, tag: u.tag})), sims: args.p_sims.length, stock: args.p_stock};
        return {data: state()};
      }
      if (name === 'truck_my_v1') { const r = await original(name, args); r.data.coming = t.coming; r.data.from_it = t.fromIt; return r; }
      if (name === 'complete_service_daily_report_v4') {
        t.calls.push({name, args: structuredClone(args)});
        for (const u of f.readiness.units) if (u.unit_tag !== args.p_units[u.equipment_type]) return {error: {message: u.equipment_type + ' ' + args.p_units[u.equipment_type] + ' was not added to your truck. IT has not handed it to you in the app.'}};
      }
      return original(name, args);
    };
  }, {due, slots, inspected, fromIt, coming});
  await page.addScriptTag({type: 'module', url: '/tech-checks/start-here/host.js'});
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('techcheck:data-refreshed')));
}
const card = page => page.locator('#wlSvcTruckInventory');
const gate = page => card(page).locator('[data-sh-count-first]');
const openDaily = page => page.evaluate(() => document.querySelector('#wlSvcHome [data-wl-service-truck-inventory]').click());
async function countTruck(page, units, sims = ['89012600000000001', '89012600000000002', '89012600000000003'], stock = ['25', '4', '2', '4']) {
  const box = page.locator('.tm-dialog');
  await expect(box.getByRole('heading', {name: 'Camera units on your truck'})).toBeVisible();
  for (const [type, tag] of units) {
    await box.getByRole('button', {name: /^Add (a|another) unit$/}).click();
    await box.getByRole('button', {name: type, exact: true}).click();
    await box.getByLabel(type + ' number').fill(tag);
    await box.getByRole('button', {name: 'Next', exact: true}).click();
    await box.getByLabel(/^Photo of /).setInputFiles(png);
    await expect(box.locator('.tm-count-row').last()).toContainText(type);
  }
  await box.getByRole('button', {name: 'That is every unit. Next'}).click();
  for (const [i, n] of sims.entries()) await box.getByLabel('SIM card ' + (i + 1)).fill(n);
  await box.getByRole('button', {name: 'Next', exact: true}).click();
  for (const [i, name] of ['Recon batteries', 'AGM 12V 110Ah', 'LiTime 12V 100Ah', '12V 35Ah'].entries()) await box.getByLabel(name, {exact: true}).fill(stock[i]);
  await box.getByRole('button', {name: 'Next', exact: true}).click();
  await box.getByRole('button', {name: 'Next', exact: true}).click();
  await box.getByLabel('Type signature').check();
  await box.locator('.cos-daily-signoff input[type=text]').fill('Synthetic Service');
  await box.locator('.cos-daily-signoff input[type=checkbox]').check();
  await box.getByRole('button', {name: 'Sign and send my count'}).click();
  await expect(box.getByRole('heading', {name: 'Your truck count is in'})).toBeVisible();
}

test('the home keeps asking for the truck count when the app draws it again after sign-in', async ({page}) => {
  await mount(page, {inspected: false, steps: true});
  const tile = page.locator('[data-sh-tile="count"]'), step = page.locator('[data-sh-day]');
  await expect(tile).toHaveCount(1);
  await expect(step).toHaveAttribute('data-sh-day', 'count');
  // The app draws the whole home again (it does this at sign-in and on every refresh): nothing about the count is lost.
  for (let i = 0; i < 2; i++) await page.evaluate(() => window.renderServiceHome());
  await page.waitForTimeout(400);
  await expect(tile).toHaveCount(1);
  await expect(step).toHaveAttribute('data-sh-day', 'count');
  await expect(page.locator('.sh-today-title').first()).toHaveText('Count your truck');
});

test('no first step is offered until the truck count answer is in, and a failed read does not hold the day up', async ({page}) => {
  await page.addInitScript(() => { window.__COS_DAY_STEPS__ = true; });
  await page.setViewportSize({width: 390, height: 844});
  await mountServiceBasics(page);
  // Hold the count's answer, on a home whose button has not heard one yet (a new sign-in).
  await page.evaluate(() => {
    const db = TechCheckContext.db, original = db.rpc;
    db.rpc = (name, args) => name === 'truck_count_state_v1' ? new Promise(done => { window.answerCount = () => done({error: {message: 'no signal'}}); }) : original(name, args);
    setIdentity(null);
  });
  await page.waitForTimeout(200);
  await page.evaluate(() => { setIdentity('service'); show('svc'); });
  await page.evaluate(() => window.renderServiceHome());
  await page.addScriptTag({type: 'module', url: '/tech-checks/start-here/host.js'});
  await expect(page.locator('[data-sh-today]')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator('[data-sh-day]')).toHaveCount(0);
  await expect(page.locator('[data-sh-today-go]')).toHaveCount(0);
  await page.evaluate(() => window.answerCount());
  await expect(page.locator('[data-sh-day]')).toHaveAttribute('data-sh-day', 'inspect');
});

for (const width of [390, 1024]) test('the daily truck check asks for the one-time count first, then goes on with those numbers (' + width + ')', async ({page}) => {
  test.setTimeout(90000);
  await mount(page, {width});
  await openDaily(page);
  await expect(gate(page)).toBeVisible();
  await expect(gate(page).getByRole('heading')).toHaveText('Count your truck first');
  await expect(gate(page)).toContainText('IT does not have to send them to you.');
  // Nothing of the check itself is on screen: no question, no photo, no Complete. The way home is.
  await expect(card(page).locator('[data-wl-truck-unit-entry]:visible, [data-daily-photo]:visible, .sh-daily-nav:visible, [data-wl-save-truck-inventory]:visible')).toHaveCount(0);
  await expect(card(page).locator('[data-wl-home]').first()).toBeVisible();
  expect((await gate(page).getByRole('button', {name: 'Start count'}).boundingBox()).height).toBeGreaterThanOrEqual(56);
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/gate-' + width + '.png'});
  // Closing the count without finishing it comes back to the same screen.
  await gate(page).getByRole('button', {name: 'Start count'}).click();
  await page.locator('.tm-dialog').getByRole('button', {name: 'Close', exact: true}).click();
  await expect(gate(page)).toBeVisible();
  await gate(page).getByRole('button', {name: 'Start count'}).click();
  await countTruck(page, [['Sniper', '322'], ['Ranger', '14'], ['Spotter', '261'], ['Solar Spotter', '10']]);
  await page.locator('.tm-dialog').getByRole('button', {name: 'Go on with today’s check'}).click();
  await expect(gate(page)).toHaveCount(0);
  await expect(card(page).locator('[data-wl-truck-unit-entry="Sniper"]')).toBeVisible();
  const numbers = await card(page).locator('[data-wl-truck-unit-entry], [data-wl-truck-sim-entry]').evaluateAll(all => all.map(i => i.value));
  expect(numbers).toEqual(['322', '014', '261', '010', '89012600000000001', '89012600000000002', '89012600000000003']);
  await expect(page.locator('#wlTruckReconQty')).toHaveValue('25');
  await expect(card(page).locator('.sh-unit-note')).toHaveCount(0);
  // The home stops asking too.
  await card(page).locator('[data-wl-home]').first().click();
  await expect(page.locator('[data-sh-tile="count"]')).toHaveCount(0);
});

test('what the tech already typed stays, and the count fills in only the empty boxes', async ({page}) => {
  test.setTimeout(90000);
  await mount(page, {due: false});
  await openDaily(page);
  await card(page).locator('[data-wl-truck-unit-entry="Sniper"]').fill('322');
  await page.evaluate(() => { truck.needed = true; window.dispatchEvent(new CustomEvent('techcheck:data-refreshed')); });
  await expect(gate(page)).toBeVisible();
  await expect(gate(page)).toContainText('What you typed here is saved.');
  await gate(page).getByRole('button', {name: 'Start count'}).click();
  await countTruck(page, [['Sniper', '332'], ['Ranger', '014']]);
  await page.locator('.tm-dialog').getByRole('button', {name: 'Go on with today’s check'}).click();
  await expect(card(page).locator('[data-wl-truck-unit-entry="Sniper"]')).toHaveValue('322');      // theirs
  await expect(card(page).locator('[data-wl-truck-unit-entry="Ranger"]')).toHaveValue('014');      // from the count
  await expect(page.locator('#wlTruckReconQty')).toHaveValue('25');
  await expect(card(page).locator('.sh-unit-note').first()).toContainText('Sniper 322 is not on your truck list.');
  await expect(card(page).locator('.sh-unit-note').first()).toContainText('Your list says Sniper 332.');
});

test('phone: a unit that is not on the truck is said on its own screen and listed again before sending', async ({page}) => {
  test.setTimeout(90000);
  await mount(page, {due: false, slots: {Sniper: '322', Ranger: '014', Spotter: '261', 'Solar Spotter': '010'}, coming: [{id: 'm1', from: 'Josh Mireles', from_id: 'josh', type: 'Spotter', tag: '268', state: 'waiting', photos: []}]});
  await openDaily(page);
  const next = card(page).getByRole('button', {name: 'Next', exact: true}), box = type => card(page).locator('[data-wl-truck-unit-entry="' + type + '"]');
  await expect(box('Sniper')).toHaveValue('322');
  await expect(card(page).locator('.sh-unit-note')).toHaveCount(0);
  // Typed without its zero: written the way the list has it.
  await box('Sniper').fill('0322'); await box('Sniper').blur();
  await expect(box('Sniper')).toHaveValue('322');
  await box('Sniper').fill('331'); await box('Sniper').blur();
  const note = card(page).locator('.sh-unit-note:visible');
  await expect(note).toHaveCount(1);
  await expect(note).toContainText('Sniper 331 is not on your truck list.');
  await expect(note).toContainText('Ask IT to send it to you');
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/note-390.png'});
  const minimums = {wlTruckReconQty: '25', wlTruckAgmQty: '4', wlTruckLiTimeQty: '2', wlTruck35AhQty: '4'};
  for (let i = 0; i < 40 && !(await card(page).locator('.cos-daily-signoff').isVisible()); i++) {
    const unit = card(page).locator('[data-wl-truck-unit-entry]:visible'), sim = card(page).locator('[data-wl-truck-sim-entry]:visible'), battery = card(page).locator('.wl-truck-stock-grid input:visible'), image = card(page).locator('[data-daily-photo]:visible');
    if (await unit.count() && await unit.getAttribute('data-wl-truck-unit-entry') === 'Spotter') { await unit.fill('268'); await unit.blur(); await expect(note).toContainText('Josh is giving you Spotter 268.'); }
    else if (await sim.count()) await sim.fill('0012345678901234567' + await sim.getAttribute('data-wl-truck-sim-entry'));
    else if (await battery.count()) await battery.fill(minimums[await battery.getAttribute('id')]);
    else if (await image.count() && !(await image.getAttribute('data-daily-photo')).endsWith(':2')) { await image.setInputFiles(png); await expect(image.locator('..').locator('img')).toBeVisible(); }
    await next.click();
  }
  await card(page).getByRole('radio', {name: 'Type signature', exact: true}).check();
  await card(page).getByRole('textbox', {name: 'Type your full name', exact: true}).fill('Synthetic Service');
  await next.click();
  const list = card(page).locator('[data-sh-unit-fixes]');
  await expect(list.getByRole('heading')).toHaveText('Fix these 2 units before you send');
  await expect(list).toContainText('Sniper 331 is not on your truck list.');
  await expect(list.getByRole('button', {name: 'Check it and sign'})).toBeVisible();
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/list-390.png', fullPage: true});
  // One tap opens the screen that fixes it.
  await list.getByRole('button', {name: 'Check it and sign'}).click();
  await expect(page.locator('.tm-dialog').getByRole('heading', {name: 'Which unit are you receiving?'})).toBeVisible();
});
