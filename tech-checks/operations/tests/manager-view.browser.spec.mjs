import {test, expect} from '@playwright/test';
import {openWorkspace} from './navigation-helper.mjs';
import {now} from './fleet-dashboard-fixtures.mjs';
import {AVERY, RILEY, manager, mount, inBoard, seen, textOf, press, fill, rpcCalls, openManager, phoneManager, record} from './manager-view-fixtures.mjs';

test('the owner gets a Manager tab instead of a tech check, and Tech Check opens it', async ({page}) => {
  const {frame, host, errors} = await mount(page);
  // The manager view is offered by the Tech Check app around the board, to the owner sign-in.
  await expect.poll(() => seen(host, 'tabManager')).toBe(true);
  expect(await seen(host, 'tabTech')).toBe(false);
  expect(await inBoard(host, root => [...root.querySelectorAll('.tab')].filter(tab => !tab.hidden).map(tab => tab.textContent))).toEqual(['Board', 'Sites', 'Map', 'Cameras', 'Manager', 'Punch list', 'Changes']);

  // 3 Dec 2026: Tech Check stays on its page (it used to jump on to the board and land on Fleet). The manager view is a button there.
  await openWorkspace(frame, 'Tech Check');
  if (await phoneManager(frame)) {
    const phone = frame.getByRole('region', {name:'Manager Tech Check'});
    await expect(phone.locator('.manager-phone-tile b')).toHaveText(['Text a tech','Operations board','Needs attention','Trucks & stock','Assign a check','Completed']);
    await expect(phone).toContainText('1 of 2 ready');
    await phone.getByRole('button', {name:/Trucks & stock/}).click();
    await phone.getByRole('button', {name:/Avery Fixture/}).click();
    await expect.poll(() => textOf(host, 'mgTrucks')).toContain('Spotter 002 is on this truck, but the board has it in the field');
    expect(await textOf(host, 'mgTrucks')).not.toContain('Riley Fixture');
    expect(await seen(host, 'mgSim')).toBe(false);
    await inBoard(host, root => root.getElementById('mgBack').click());
    await expect(phone.locator('.manager-phone-tile b')).toHaveCount(6);
    // The Operations board: today's work in four columns, one at a time on the phone.
    await phone.getByRole('button', {name:/Operations board/}).click();
    const ops = frame.getByRole('region', {name:'Operations board'});
    await expect(ops.getByRole('button', {name:/^Ready/})).toHaveAttribute('aria-pressed','true');
    await ops.getByRole('button', {name:/^Complete/}).click();
    await expect(ops.locator('[data-ops^="truck:"]').filter({hasText:'Avery Fixture'})).toContainText('Ready to leave the shop');
    if (process.env.SHOT_DIR) { await ops.getByRole('button', {name:/^Ready/}).click(); await page.screenshot({path: process.env.SHOT_DIR + '/ops-phone.png'}); }
    expect(await rpcCalls(page, 'owner_save_service_truck_inventory_batch_v1')).toEqual([]);
    return;
  }
  await expect(frame.getByRole('button', {name: /^IT check in \/ out/})).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await frame.locator('body').evaluate(() => location.hash)).toBe('#tech-check');
  await frame.getByRole('button', {name: /^Open the manager view/}).click();
  await expect.poll(() => frame.locator('body').evaluate(() => location.hash)).toBe('#fleet-dashboard');
  await expect.poll(() => seen(host, 'viewManager')).toBe(true);
  expect(await inBoard(host, root => root.getElementById('tabManager').getAttribute('aria-selected'))).toBe('true');
  await expect(frame.getByRole('button', {name: /^IT check in \/ out/})).toHaveCount(0);
  // The Operations board sits under the tiles: four columns, each card with one owner, one next step and one time.
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#mgToday .mt-opscol>h4')].map(x => x.firstChild.textContent))).toEqual(['Ready', 'In progress', 'Waiting on something', 'Complete']);
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#mgToday .mt-opscol[data-col="done"] [data-ops^="truck:"] .o-who')].map(x => x.textContent))).toContain('Avery Fixture');
  if (process.env.SHOT_DIR) { await inBoard(host, root => root.querySelector('#mgToday .mt-ops').scrollIntoView()); await page.screenshot({path: process.env.SHOT_DIR + '/ops-desk-' + page.viewportSize().width + '.png'}); }

  // Cameras: the Board tab's own numbers, and the down unit by name.
  await record(host, 'cameras');
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#mgNow .mgnum')].map(item => item.innerText.replace(/\s+/g, ' ').trim()))).toEqual(['1 Down', '1 Camera issues', '1 Unknown', '1 Up']);
  expect(await inBoard(host, root => [...root.querySelectorAll('#mgNow .mgdown .chip')].map(chip => chip.textContent))).toEqual(['Spotter 002']);

  // Today's truck inspections, test accounts left out of the count.
  await expect.poll(() => textOf(host, 'mgChecks')).toContain('1 of 2 trucks ready. No inspection today from Riley Fixture.');
  const checks = await inBoard(host, root => [...root.querySelectorAll('#mgChecks .mgtech')].map(tech => ({
    who: tech.querySelector('.who').textContent, ready: tech.querySelector('.pill').textContent,
    lines: [...tech.querySelectorAll('.chk')].map(line => line.querySelector('.dot').className.replace('dot ', '') + ' ' + line.querySelector('b').textContent + ': ' + line.querySelector('b + span').textContent),
  })));
  expect(checks).toEqual([
    {who: 'Avery Fixture', ready: 'Truck ready', lines: ['ok Truck inspection: Done 9:37 AM', 'info Trailer inspection: Not taking a trailer', 'ok Truck stock check: Done 9:45 AM']},
    {who: 'Riley Fixture', ready: 'Not ready', lines: ['bad Truck inspection: Not done today', 'bad Trailer inspection: Not done today', 'bad Truck stock check: Stock is short']},
  ]);
  expect(await textOf(host, 'mgChecks')).toContain('Truck inspections · Tue, Oct 6');

  // What is on each truck. A unit the board has in the field is called out.
  const trucks = await inBoard(host, root => [...root.querySelectorAll('#mgTrucks .mgtruck')].map(card => ({
    who: card.querySelector('.who').textContent, sum: card.querySelector('.mgsum').textContent,
    items: [...card.querySelectorAll('.mgitem')].map(item => item.textContent + (item.classList.contains('none') ? ' !' : '')),
    flags: [...card.querySelectorAll('.mgflag')].map(flag => flag.textContent), note: card.querySelector('p.note')?.textContent ?? null,
  })));
  expect(trucks).toEqual([
    {who: 'Avery Fixture', sum: 'Fully stocked', note: null,
      items: ['Sniper 101', 'Ranger 007', 'Spotter 002', 'Solar Spotter 013', '10001', '10002', '10003', 'Recon batteries 25 of 25', 'AGM 12V 110Ah 4 of 4', 'LiTime 12V 100Ah 2 of 2', '12V 35Ah 4 of 4'],
      flags: ['Spotter 002 is on this truck, but the board has it in the field (Down).']},
    {who: 'Riley Fixture', sum: '1 unit missing · 1 SIM missing · batteries short · 1 used, waiting on a replacement', note: 'Waiting on IT: Spotter (requested).',
      items: ['Sniper 102', 'No Ranger !', 'Spotter 055 · used on #7001', 'Solar Spotter 014', '20001', '20002', 'No SIM 3 !', 'Recon batteries 25 of 25', 'AGM 12V 110Ah 3 of 4 !', 'LiTime 12V 100Ah 2 of 2', '12V 35Ah 4 of 4'],
      flags: []},
  ]);
  await press(host, '#mgTrucks', 'Show 1 test account');
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#mgTrucks .mgtruck .who')].map(who => who.textContent))).toEqual(['Avery Fixture', 'Riley Fixture', 'Test ServiceTest']);

  // The read used the owner's own signed-in client, for today in Central time.
  const reads = await rpcCalls(page, 'owner_tech_command_board_v2');
  expect(reads.length).toBeGreaterThan(0);
  expect(reads[0].args).toEqual({p_date: '2026-10-06'});
  expect(await rpcCalls(page, 'owner_save_service_truck_inventory_batch_v1')).toEqual([]);
  expect(errors).toEqual([]);
});

test('a truck is changed from the manager view, saved in the same shape as the truck editor, and the tech is sent to check it again', async ({page}) => {
  const {frame, host} = await mount(page);
  if (await phoneManager(frame)) {
    await expect.poll(() => seen(host, 'tabManager')).toBe(true);
    await inBoard(host, root => root.getElementById('tabManager').click());
    await frame.getByRole('button', {name:/Trucks & stock/}).click();
    await frame.getByRole('button', {name:/Riley Fixture/}).click();
    await expect.poll(() => textOf(host, 'mgTrucks')).toContain('Riley Fixture');
    await press(host, '#mgTrucks', 'Add or remove');
    await press(host, '#mgEdit', 'Unit on this truck');
    await press(host, '#mgEdit', 'Sniper · 102');
    await press(host, '#mgEdit', 'Remove from this truck');
    await press(host, '#mgEdit', 'Change another item');
    await press(host, '#mgEdit', 'Unit on this truck');
    await press(host, '#mgEdit', 'Ranger · Empty');
    await fill(host, 'Ranger', '031');
    await press(host, '#mgEdit', 'Review change');
    expect(await textOf(host, 'mgDiff')).toContain('Sniper 102 comes off the truck');
    expect(await textOf(host, 'mgDiff')).toContain('Ranger 031 goes on the truck');
    await page.evaluate(() => { window.fixture.saveError = 'Already on another truck'; });
    await press(host, '#mgEdit', 'Save truck');
    await expect.poll(() => textOf(host, 'mgDiff')).toContain('Already on another truck');
    await page.evaluate(() => { window.fixture.saveError = null; });
    await press(host, '#mgEdit', 'Save truck');
    await expect.poll(() => seen(host, 'mgEdit')).toBe(false);
    expect(await textOf(host, 'mgTrucks')).toContain('Ranger 031');
    expect((await rpcCalls(page, 'owner_save_service_truck_inventory_batch_v1')).map(call => call.args.p_service_tech_id)).toEqual([RILEY,RILEY]);
    return;
  }
  await openManager(frame, host);
  await record(host, 'trucks');
  await press(host, '#mgTrucks .mgtruck:nth-child(2)', 'Add or remove');
  await expect.poll(() => seen(host, 'mgEdit')).toBe(true);
  expect(await inBoard(host, root => root.getElementById('mgEdit').querySelector('.who').textContent)).toBe('Change Riley Fixture’s truck');
  // Nothing is saved until something really changes.
  expect(await inBoard(host, root => ({off: root.getElementById('mgSave').disabled, says: root.getElementById('mgDiff').innerText.trim()}))).toEqual({off: true, says: 'Nothing is changed yet.'});

  await fill(host, 'Ranger', ' 031 ');
  await fill(host, 'Sniper', '');
  await fill(host, 'SIM 3', '20003');
  await fill(host, 'SIM 1', '');
  await fill(host, 'AGM 12V 110Ah (carries 4)', '4');
  expect(await inBoard(host, root => [...root.querySelectorAll('#mgDiff .mgdiff li')].map(item => item.textContent))).toEqual([
    'Sniper 102 comes off the truck', 'Ranger 031 goes on the truck', 'Spotter 055 is marked used. Saving marks it ready on the truck again.', 'SIM 3: 20003 goes on the truck', 'AGM 12V 110Ah: 3 becomes 4',
  ]);
  expect(await textOf(host, 'mgDiff')).toContain('It is saved with your name. Riley then has to check the truck again in Tech Check before leaving.');
  await fill(host, 'Recon batteries (carries 25)', 'lots');
  expect(await inBoard(host, root => ({off: root.getElementById('mgSave').disabled, says: root.querySelector('#mgDiff .mgerr').textContent}))).toEqual({off: true, says: 'Enter a whole number for Recon batteries.'});
  await fill(host, 'Recon batteries (carries 25)', '25');

  // The database turns one down: its own words are shown and the typing is kept.
  await page.evaluate(() => { window.fixture.saveError = 'Unit 031 is already assigned to another Service Tech truck.'; });
  await press(host, '#mgEdit', 'Save truck');
  await expect.poll(() => inBoard(host, root => root.querySelector('#mgDiff .mgerr')?.textContent ?? null)).toBe('Unit 031 is already assigned to another Service Tech truck.');
  expect(await inBoard(host, root => [...root.querySelectorAll('#mgEdit .mgfield input')].slice(0, 2).map(input => input.value))).toEqual(['', ' 031 ']);

  await page.evaluate(() => { window.fixture.saveError = null; });
  await press(host, '#mgEdit', 'Save truck');
  await expect.poll(() => seen(host, 'mgEdit')).toBe(false);
  const saves = await rpcCalls(page, 'owner_save_service_truck_inventory_batch_v1');
  expect(saves).toHaveLength(2);
  // Every unit slot is sent, a blank one comes off. A SIM that is not being replaced is sent blank and so is left alone.
  expect(saves[1].args).toEqual({p_service_tech_id: RILEY, p_payload: {
    units: {Sniper: '', Ranger: '031', Spotter: '055', 'Solar Spotter': '014'},
    sims: {1: '', 2: '', 3: '20003'},
    stock: {'Recon Battery': 25, 'AGM 12V 110Ah': 4, 'LiTime 12V 100Ah': 2, '12V 35Ah': 4},
  }});
  await expect.poll(() => inBoard(host, root => root.getElementById('toast').textContent)).toBe('Riley Fixture’s truck is saved. Riley has to check the truck again before leaving.');
  // The screen shows what was kept, read again after the save.
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#mgTrucks .mgtruck:nth-child(2) .mgitem')].slice(0, 7).map(item => item.textContent)))
    .toEqual(['No Sniper', 'Ranger 031', 'Spotter 055', 'Solar Spotter 014', '20001', '20002', '20003']);
  // The older truck screen is told to read the change as well. The save that was turned down changed nothing, so it was not.
  await expect.poll(() => page.evaluate(() => window.fixture.refreshed)).toBe(1);

  // Cancel throws the typing away and saves nothing.
  await press(host, '#mgTrucks .mgtruck:nth-child(1)', 'Add or remove');
  await fill(host, 'Sniper', '999');
  await press(host, '#mgEdit', 'Cancel');
  await expect.poll(() => seen(host, 'mgEdit')).toBe(false);
  expect(await rpcCalls(page, 'owner_save_service_truck_inventory_batch_v1')).toHaveLength(2);
  expect(await inBoard(host, root => root.querySelector('#mgTrucks .mgtruck .mgitem').textContent)).toBe('Sniper 101');
});

test('every handoff between IT and Service is listed with who signed, and its photos and signatures open in place', async ({page}) => {
  const {frame, host} = await mount(page);
  await openManager(frame, host, 'Handoff history');
  await expect.poll(() => textOf(host, 'mgX')).toContain('2 handoffs on record, 1 still open.');
  const rows = () => inBoard(host, root => [...root.querySelectorAll('#mgX .mgx')].map(row => ({
    name: row.querySelector('.name').textContent, sub: [...row.querySelectorAll('.sub')].map(sub => sub.textContent), state: row.querySelector('.pill').textContent,
  })));
  expect(await rows()).toEqual([
    {name: 'Ranger 031', state: 'Waiting on Service', sub: ['Installation · Jordan Fixture to Riley Fixture', 'Tue 10:00 AM · 1 photo · 1 signature · Tap to see them']},
    {name: 'Sniper 101', state: 'Received', sub: ['Truck replenishment · Jordan Fixture to Avery Fixture', 'Mon 1:00 PM · 1 photo · 2 signatures · Tap to see them']},
  ]);
  // No photo is fetched until a handoff is opened.
  expect(await page.evaluate(() => window.fixture.photos)).toEqual([]);
  await inBoard(host, root => root.querySelectorAll('#mgX .mgx .pmain')[1].click());
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#mgX .mgev p')].map(line => line.textContent))).toEqual([
    'Handed over by Jordan Fixture · Mon 11:00 AM · signed', 'Received by Avery Fixture · Mon 1:00 PM · signed · 1 difference recorded',
  ]);
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#mgX .mgshot img')].map(image => image.alt + ' ' + image.src))).toEqual([
    'Photo https://photos.fixture.test/fixture-it/handoff-1/unit-photo-0001.jpg', 'Signature https://photos.fixture.test/fixture-it/handoff-1/signature-0001.jpg',
    'Signature https://photos.fixture.test/fixture-service/handoff-1/signature-0002.jpg',
  ]);
  // Each link is short-lived, from the handoff evidence store, and only for a file this log listed. The path that climbs out of the store was never listed.
  expect((await page.evaluate(() => window.fixture.photos)).sort((a, b) => a.path.localeCompare(b.path))).toEqual([
    {bucket: 'techcheck-transfer-evidence', path: 'fixture-it/handoff-1/signature-0001.jpg', seconds: 300},
    {bucket: 'techcheck-transfer-evidence', path: 'fixture-it/handoff-1/unit-photo-0001.jpg', seconds: 300},
    {bucket: 'techcheck-transfer-evidence', path: 'fixture-service/handoff-1/signature-0002.jpg', seconds: 300},
  ]);
  expect(await inBoard(host, root => [...root.querySelectorAll('#mgX .mgev a.lk')].map(link => link.textContent + ' ' + link.href))).toEqual(['Open the signed report https://drive.google.com/file/d/fixtureReport0001/view']);
  // The frame itself cannot ask for any other file.
  const refused = await frame.locator('body').evaluate(() => new Promise(resolve => {
    const requestId = crypto.randomUUID();
    addEventListener('message', event => { if (event.data?.type === 'COS_MANAGER_RESPONSE' && event.data.requestId === requestId) resolve(event.data.error); });
    parent.postMessage({type: 'COS_MANAGER_REQUEST', requestId, kind: 'photo', path: 'someone-else/private/file-0001.jpg'}, location.origin);
  }));
  expect(refused).toBe('invalid');
  expect(await page.evaluate(() => window.fixture.photos.length)).toBe(3);

  // The older screens stay one tap away, off the page until asked for.
  expect(await inBoard(host, root => [...root.querySelectorAll('#mgTools .mgmore button')].length)).toBe(0);
  if (await phoneManager(frame)) await press(host, '#mgX', 'Open the handoffs desk');
  else {
    await press(host, '#mgTools', 'Other Tech Check screens');
    await press(host, '#mgTools', 'Handoffs desk');
  }
  await expect.poll(() => page.evaluate(() => window.fixture.routes)).toEqual(['handoffs']);
  await expect(page.getByRole('heading', {name: 'handoffs check tool'})).toBeVisible();
  // Coming back from one of those screens lands on the Tech Check page, with the manager view one tap away.
  await page.locator('#cosOperationsReturn').click();
  await expect(frame.getByRole('button', {name: await phoneManager(frame) ? /^Needs attention/ : /^Open the manager view/})).toBeVisible();
});

test('when the handoff log cannot be read the trucks and inspections still show', async ({page}) => {
  const fixture = {manager: manager()}; fixture.manager.context = null;
  const {frame, host} = await mount(page, fixture);
  await openManager(frame, host, 'Handoff history');
  await expect.poll(() => textOf(host, 'mgX')).toContain('The handoff log could not be read just now.');
  if (await phoneManager(frame)) expect(await seen(host, 'mgChecks')).toBe(false);
  else expect(await textOf(host, 'mgChecks')).toContain('1 of 2 trucks ready.');
});

test('where the manager records cannot be read, Tech Check is the page it was and there is no Manager tab', async ({page}) => {
  // The Tech Check app is there, but has no database client to read with.
  const {frame, host} = await mount(page, {client: false});
  await expect.poll(() => seen(host, 'tabTech')).toBe(true);
  await openWorkspace(frame, 'Tech Check');
  await expect(frame.getByRole('heading', {name: 'Tech Check', exact: true})).toBeVisible();
  await expect(frame.getByRole('button', {name: /^IT check in \/ out/})).toBeVisible();
  await expect(frame.locator('.cos-manager-door')).toHaveCount(0);
  await openWorkspace(frame, 'Fleet Dashboard');
  await expect(frame.locator('.cos-board-host')).toBeVisible();
  expect(await seen(frame.locator('.cos-board-host'), 'tabManager')).toBe(false);
  expect(await page.evaluate(() => window.fixture.rpc)).toEqual([]);
});

test('an owner the database turns away is told so on the Manager tab and offered the older screen', async ({page}) => {
  const {frame, host} = await mount(page, {manager: null});
  await openWorkspace(frame, 'Tech Check');
  if (await phoneManager(frame)) {
    await frame.getByRole('button', {name:/Trucks & stock/}).click();
    await expect(frame.getByRole('alert')).toContainText('Trucks and inspections could not be read');
    await expect(frame.getByRole('button', {name:'Try again'})).toBeVisible();
    await frame.getByRole('button', {name:'‹ Back'}).click();
    await frame.getByRole('button', {name:'More manager tools'}).click();
    await frame.getByRole('button', {name:/Team & accounts/}).click();
    await frame.getByRole('button', {name:/Truck & team readiness/}).click();
    await expect.poll(() => page.evaluate(() => window.fixture.routes)).toEqual(['team']);
    return;
  }
  await frame.getByRole('button', {name: /^Open the manager view/}).click();
  await expect.poll(() => seen(host, 'viewManager')).toBe(true);
  await expect.poll(() => textOf(host, 'mgToday')).toContain('Trucks and inspections could not be read just now.');
  expect(await inBoard(host, root => [...root.querySelectorAll('#mgToday button')].map(button => button.textContent))).toEqual(['Try again', 'Open the older truck screen']);
  await press(host, '#mgToday', 'Open the older truck screen');
  await expect.poll(() => page.evaluate(() => window.fixture.routes)).toEqual(['team']);
});

test('the Manager tab shows the handoff check: trucks with no handoff, loads without one, and unsigned handoffs', async ({page}) => {
  const fixture = {manager: manager()};
  fixture.manager.gaps = {mode: 'enforce',
    on_truck_without_handoff: [{service_tech: 'Riley Fixture', equipment_type: 'Sniper', unit_tag: '102', loaded_by: 'Riley Fixture', loaded_at: '2026-11-25T14:00:00Z', in_equipment_list: false}],
    loaded_without_handoff: [{service_tech: 'Riley Fixture', equipment_type: 'Ranger', unit_tag: '008', by: 'Owner Fixture', reason: 'Swapped on site', kind: 'owner_override', at: '2026-11-25T15:00:00Z'}],
    handoffs_not_finished: [{state: 'awaiting_service', from: 'Jordan Fixture', to: 'Riley Fixture', hours_waiting: 5.4, units: ['Spotter 268']}],
    returns_not_checked_in: [{unit: 'Ranger 011', from: 'Abel Fixture', state: 'waiting_it', hours_waiting: 30.2}]};
  const {frame, host} = await mount(page, fixture);
  await openManager(frame, host);
  await expect.poll(() => textOf(host, 'mgGap')).toContain('4 things to look at.');
  const text = await textOf(host, 'mgGap');
  for (const part of ['On a truck with no handoff', 'Riley Fixture · Sniper 102', 'Not in the COS equipment list',
    'Loaded without a handoff (last 7 days)', 'Riley Fixture · Ranger 008', 'You loaded it without a handoff', 'Swapped on site',
    'Handoffs not finished after 4 hours', 'Spotter 268', 'Jordan Fixture to Riley Fixture', 'Waiting on Service', 'waiting 5 h',
    'Returns not checked in by IT after 4 hours', 'Ranger 011', 'Sent back by Abel Fixture', 'Waiting for IT', 'waiting 30 h']) expect(text).toContain(part);
});

test('the handoff check says all clear when nothing is missing, and says so when it cannot be read', async ({page}) => {
  const clear = {manager: manager()};
  clear.manager.gaps = {mode: 'enforce', on_truck_without_handoff: [], loaded_without_handoff: [], handoffs_not_finished: []};
  let {frame, host} = await mount(page, clear);
  await openManager(frame, host);
  await expect.poll(() => textOf(host, 'mgGap')).toContain('All clear. Every unit on a truck came through a signed handoff.');
  ({frame, host} = await mount(page, {manager: manager()}));
  await openManager(frame, host);
  await expect.poll(() => textOf(host, 'mgGap')).toContain('The handoff check could not be read just now.');
  if (await phoneManager(frame)) expect(await seen(host, 'mgChecks')).toBe(false);
  else expect(await textOf(host, 'mgChecks')).toContain('1 of 2 trucks ready.');
});

// Small helpers for the SIM drawer box, which lives outside the truck editor.
const typeIn = (host, selector, value) => inBoard(host, (root, [sel, text]) => {
  const field = root.querySelector(sel); field.value = text; field.dispatchEvent(new Event('input', {bubbles: true})); return true;
}, [selector, value]);
const pressInRow = async (host, sim, label) => expect(await inBoard(host, (root, [wanted, name]) => {
  const row = [...root.querySelectorAll('#mgSim .prow')].find(item => item.textContent.includes(wanted));
  const button = row && [...row.querySelectorAll('button')].find(item => item.textContent.trim() === name && !item.disabled);
  button?.click(); return Boolean(button);
}, [sim, label])).toBe(true);
const typeInRow = (host, sim, value) => inBoard(host, (root, [wanted, text]) => {
  const row = [...root.querySelectorAll('#mgSim .prow')].find(item => item.textContent.includes(wanted));
  const field = row.querySelector('input'); field.value = text; field.dispatchEvent(new Event('input', {bubbles: true})); return true;
}, [sim, value]);

async function tapStock(host,label) {
  await expect.poll(()=>inBoard(host,(root,label)=>{
    const control=[...root.querySelectorAll('.mg-phone-flow button,#mgBack')].find(b=>(b.querySelector('b')||b).textContent.trim()===label && !b.disabled);
    if(!control)return false;control.click();return true;
  },label)).toBe(true);
}
const fieldsOnPhone=host=>inBoard(host,root=>root.querySelectorAll('.mg-phone-flow input,.mg-phone-flow textarea').length);
test('the SIM drawer shows what is in the drawer and what is out, and the owner adds and marks cards', async ({page}) => {
  const fixture = {manager: manager()};
  fixture.manager.sims = {require_listed: false,
    cards: [{sim: '89012600000000000001', carrier: 'Simetry', status: 'in_drawer', location: null, note: null, updated_by: 'Owner Fixture', updated_at: '2026-11-25T15:00:00Z'},
      {sim: '89012600000000000002', carrier: 'Vendera', status: 'in_unit', location: 'Sniper 332 → Riley Fixture', note: null, updated_by: 'Jordan Fixture', updated_at: '2026-11-25T16:00:00Z'}],
    not_in_drawer: [{sim: '89012600000000000077', detail: 'Handed over in Sniper 332 to Riley Fixture', by: 'Jordan Fixture', at: '2026-11-25T16:00:00Z'}]};
  const {frame, host} = await mount(page, fixture);
  await openManager(frame, host, 'SIM drawer');
  if(await phoneManager(frame)){
    await expect.poll(()=>textOf(host,'mgSim')).toContain('What do you need to do with SIMs?');
    expect(await textOf(host,'mgSim')).not.toContain('890126');
    await tapStock(host,'Unlisted handoffs');expect(await textOf(host,'mgSim')).toContain('89012600000000000077');
    await tapStock(host,'‹ Back');await tapStock(host,'Find a SIM');await tapStock(host,'Out');
    await tapStock(host,'89012600000000000002');expect(await textOf(host,'mgSim')).toContain('Sniper 332 → Riley Fixture');
    for(let i=0;i<3;i++)await tapStock(host,'‹ Back');
    await tapStock(host,'Add SIM cards');expect(await fieldsOnPhone(host)).toBe(1);
    await typeIn(host,'#mgSim textarea','8901 2600 0000 0000 003\n89012600000000000001\n12');
    await tapStock(host,'Next');expect(await fieldsOnPhone(host)).toBe(1);await typeIn(host,'#mgSim input','Vendera');
    await tapStock(host,'Next');expect(await fieldsOnPhone(host)).toBe(1);await tapStock(host,'Next');
    expect(await fieldsOnPhone(host)).toBe(0);expect((await rpcCalls(page,'sim_drawer_add_v1')).length).toBe(0);
    await tapStock(host,'Add to drawer');await expect.poll(()=>textOf(host,'mgSim')).toContain('1 added. 1 already listed. Invalid entries: 12.');
    await tapStock(host,'SIM drawer');await tapStock(host,'Find a SIM');await tapStock(host,'In the drawer');
    await tapStock(host,'89012600000000000001');await tapStock(host,'Mark bad');await tapStock(host,'Save SIM status');
    expect(await textOf(host,'mgSim')).toContain('Write why first.');
    await typeIn(host,'#mgSim input','Will not register');await tapStock(host,'Save SIM status');
    await expect.poll(()=>textOf(host,'mgSim')).toContain('89012600000000000001 · Bad');
    await tapStock(host,'SIM drawer');await tapStock(host,'Find a SIM');await tapStock(host,'Bad or deactivated');
    await tapStock(host,'89012600000000000001');expect(await textOf(host,'mgSim')).toContain('Will not register');
    expect((await page.evaluate(()=>window.fixture.rpc)).map(c=>c.name).filter(n=>n.startsWith('sim_drawer_')&&n!=='sim_drawer_v1')).toEqual(['sim_drawer_add_v1','sim_drawer_mark_v1']);
    return;
  }
  await expect.poll(() => textOf(host, 'mgSim')).toContain('1 SIM in the drawer.');
  let text = await textOf(host, 'mgSim');
  for (const part of ['1 out in units or on trucks · 0 bad or deactivated.', '1 SIM handed out that were not on the drawer list', '89012600000000000077', '89012600000000000001 · Simetry']) expect(text).toContain(part);
  // what is out, and where
  await press(host, '#mgSim', 'Out (1)');
  expect(await textOf(host, 'mgSim')).toContain('Sniper 332 → Riley Fixture');
  // add cards: spaces and dashes are dropped, repeats and junk are reported
  await press(host, '#mgSim', 'In the drawer (1)');
  await press(host, '#mgSim', 'Add SIM cards');
  await typeIn(host, '#mgSim textarea', '8901 2600 0000 0000 003\n89012600000000000001\n12');
  await typeIn(host, '#mgSim input[list="simCarriers"]', 'Vendera');
  await press(host, '#mgSim', 'Add to drawer');
  await expect.poll(() => textOf(host, 'mgSim')).toContain('2 SIMs in the drawer.');
  text = await textOf(host, 'mgSim');
  for (const part of ['1 SIM added. 1 already on the list. Not SIM numbers: 12.', '8901260000000000003 · Vendera']) expect(text).toContain(part);
  // marking a card bad needs a reason
  await press(host, '#mgSim', 'Close');
  await pressInRow(host, '89012600000000000001', 'Mark bad');
  await pressInRow(host, '89012600000000000001', 'Save');
  await expect.poll(() => textOf(host, 'mgSim')).toContain('Write why first.');
  await typeInRow(host, '89012600000000000001', 'Will not register');
  await pressInRow(host, '89012600000000000001', 'Save');
  await expect.poll(() => textOf(host, 'mgSim')).toContain('1 SIM in the drawer.');
  await press(host, '#mgSim', 'Bad (1)');
  expect(await textOf(host, 'mgSim')).toContain('Will not register');
  const calls = (await page.evaluate(() => window.fixture.rpc)).map(c => c.name).filter(n => n.startsWith('sim_drawer_') && n !== 'sim_drawer_v1');
  expect(calls).toEqual(['sim_drawer_add_v1', 'sim_drawer_mark_v1']);
});

test('the Manager tab shows every truck against the standard; the owner changes the standard and takes an extra off with a reason', async ({page}) => {
  const fixture = {manager: manager()};
  const extra = '00000000-0000-4000-8000-00000000e001';
  fixture.manager.truckStd = {standard: ['Sniper', 'Ranger', 'Spotter', 'Solar Spotter'].map(type => ({type, required: 1})),
    trucks: [
      {id: AVERY, name: 'Avery Fixture', kinds: [{type: 'Sniper', required: 1, have: 1, slot: {tag: '101'}, extras: []}, {type: 'Ranger', required: 1, have: 2, slot: {tag: '007'}, extras: [{id: extra, tag: '011'}]},
        {type: 'Spotter', required: 1, have: 1, slot: {tag: '002'}, extras: []}, {type: 'Solar Spotter', required: 1, have: 1, slot: {tag: '013'}, extras: []}], waiting: []},
      {id: RILEY, name: 'Riley Fixture', kinds: [{type: 'Sniper', required: 1, have: 1, slot: {tag: '102'}, extras: []}, {type: 'Ranger', required: 1, have: 0, slot: null, extras: []},
        {type: 'Spotter', required: 1, have: 1, slot: {tag: '055'}, extras: []}, {type: 'Solar Spotter', required: 1, have: 1, slot: {tag: '014'}, extras: []}],
        waiting: [{type: 'Sniper', tag: '102', from: 'Riley Fixture', to: 'Avery Fixture', state: 'waiting'}]}],
    moves: [{type: 'Ranger', tag: '011', from: 'Riley Fixture', to: 'Avery Fixture', state: 'accepted', decided_at: '2026-10-06T15:00:00Z'}]};
  const {frame, host} = await mount(page, fixture);
  await openManager(frame, host, 'Truck standards');
  if(await phoneManager(frame)){
    await tapStock(host,'Set a truck standard');await tapStock(host,'Ranger');expect(await fieldsOnPhone(host)).toBe(1);
    await typeIn(host,'#mgStd input','2');await tapStock(host,'Next');expect(await fieldsOnPhone(host)).toBe(0);
    expect(await rpcCalls(page,'owner_truck_standard_set_v1')).toHaveLength(0);
    await tapStock(host,'Save standard');await expect.poll(()=>textOf(host,'mgStd')).toContain('Each truck now carries 2 Ranger.');
    await tapStock(host,'Truck standards');await tapStock(host,'Recent transfers');
    expect(await textOf(host,'mgStd')).toContain('Riley Fixture → Avery Fixture · Signed');
    await tapStock(host,'‹ Back');await tapStock(host,'Review a truck');await tapStock(host,'Riley Fixture');
    expect(await textOf(host,'mgStd')).toContain('Waiting for signature');await tapStock(host,'‹ Back');
    await tapStock(host,'Avery Fixture');await tapStock(host,'Ranger');await tapStock(host,'Take 011 off');
    await tapStock(host,'Take it off');expect(await textOf(host,'mgStd')).toContain('Write why (at least 10 characters).');
    await typeIn(host,'#mgStd input','Counted twice by mistake');await tapStock(host,'Take it off');
    await expect.poll(()=>textOf(host,'mgStd')).toContain('Ranger 011 removed from Avery Fixture');
    expect((await page.evaluate(()=>window.fixture.rpc)).map(c=>c.name).filter(n=>n.startsWith('owner_truck_')&&!['owner_truck_board_v1','owner_truck_restart_v1'].includes(n))).toEqual(['owner_truck_standard_set_v1','owner_truck_extra_remove_v1']);
    return;
  }
  await expect.poll(() => textOf(host, 'mgStd')).toContain('1 type short on a truck.');
  let text = await textOf(host, 'mgStd');
  for (const part of ['Riley Fixture: Ranger 0 of 1', 'Ranger: has 2 of 1', '007 · 011 (extra)', 'On its way: Sniper 102 from Riley Fixture to Avery Fixture',
    'Last moves between techs', 'Ranger 011: Riley Fixture → Avery Fixture · signed']) expect(text).toContain(part);
  expect(await inBoard(host, root => { const b = root.querySelector('#mgStdBox button[aria-label="One more Ranger"]'); b?.click(); return Boolean(b); })).toBe(true);
  await expect.poll(() => textOf(host, 'mgStd')).toContain('Riley Fixture: Ranger 0 of 2');
  expect(await textOf(host, 'mgStd')).toContain('Ranger: has 2 of 2');
  await press(host, '#mgStdBox', 'Take 011 off');
  await press(host, '#mgStdBox', 'Take it off');
  await expect.poll(() => textOf(host, 'mgStd')).toContain('Write why (at least 10 characters).');
  await typeIn(host, '#mgStdBox input.tin', 'Counted twice by mistake');
  await press(host, '#mgStdBox', 'Take it off');
  await expect.poll(() => textOf(host, 'mgStd')).not.toContain('011 (extra)');
  const calls = (await page.evaluate(() => window.fixture.rpc)).map(c => c.name).filter(n => n.startsWith('owner_truck_') && !['owner_truck_board_v1', 'owner_truck_restart_v1'].includes(n));   // the two reads are left out
  expect(calls).toEqual(['owner_truck_standard_set_v1', 'owner_truck_extra_remove_v1']);
});

test('the owner turns "SIMs must come from the drawer" on after a warning, and off again', async ({page}) => {
  const fixture = {manager: manager()};
  fixture.manager.sims = {require_listed: false,
    cards: [{sim: '89012600000000000001', carrier: 'Simetry', status: 'in_drawer', location: null, note: null, updated_by: 'Owner Fixture', updated_at: '2026-11-25T15:00:00Z'}],
    not_in_drawer: [{sim: '89012600000000000077', detail: 'Handed over in Sniper 332 to Riley Fixture', by: 'Jordan Fixture', at: '2026-11-25T16:00:00Z'}]};
  const {frame, host} = await mount(page, fixture);
  await openManager(frame, host, 'SIM drawer');
  if(await phoneManager(frame)){
    await tapStock(host,'Drawer policy');await tapStock(host,'Turn on');
    expect(await textOf(host,'mgSim')).toContain('IT cannot hand over');await tapStock(host,'‹ Back');
    expect(await rpcCalls(page,'sim_drawer_require_v1')).toHaveLength(0);
    await tapStock(host,'Turn on');await tapStock(host,'Yes, turn it on');
    await expect.poll(()=>textOf(host,'mgSim')).toContain('Drawer policy is on.');
    await tapStock(host,'SIM drawer');await tapStock(host,'Drawer policy');await tapStock(host,'Turn off');await tapStock(host,'Yes, turn it off');
    await expect.poll(()=>textOf(host,'mgSim')).toContain('Drawer policy is off.');
    expect((await rpcCalls(page,'sim_drawer_require_v1')).map(c=>c.args)).toEqual([{p_on:true},{p_on:false}]);
    return;
  }
  await expect.poll(() => textOf(host, 'mgSim')).toContain('SIMs must come from the drawer: Off');
  expect(await textOf(host, 'mgSim')).toContain('Any SIM can be handed over.');
  await press(host, '#mgSim', 'Turn on');
  const warn = await textOf(host, 'mgSim');
  for (const part of ['IT cannot hand over a unit with a SIM that is not on the drawer list', '1 SIM handed out lately was not on the list, so add every card on hand first.']) expect(warn).toContain(part);
  // Cancel changes nothing.
  await press(host, '#mgSim', 'Cancel');
  expect((await page.evaluate(() => window.fixture.rpc)).some(c => c.name === 'sim_drawer_require_v1')).toBe(false);
  await press(host, '#mgSim', 'Turn on');
  await press(host, '#mgSim', 'Yes, turn it on');
  await expect.poll(() => textOf(host, 'mgSim')).toContain('SIMs must come from the drawer: On');
  expect(await textOf(host, 'mgSim')).toContain('A handoff with a SIM that is not free in the drawer is refused.');
  await press(host, '#mgSim', 'Turn off');
  await expect.poll(() => textOf(host, 'mgSim')).toContain('SIMs must come from the drawer: Off');
  expect((await page.evaluate(() => window.fixture.rpc)).filter(c => c.name === 'sim_drawer_require_v1').map(c => c.args)).toEqual([{p_on: true}, {p_on: false}]);
});

test('Waiting on vendor lists every open email, flags old and failed ones, and a new account is marked done with its number', async ({page}) => {
  const day = 864e5, ago = n => new Date(new Date(now).getTime() - n * day).toISOString();
  let open = [
    {id: '00000000-0000-4000-8000-00000000a001', kind: 'monitor_add', unit: 'Helios 002', state: 'sent', by: 'Teddy Hopper', at: ago(4), to: 'techops@eyeforce.com', subject: 'Mesa Village MHP | New account | Helios 002', error: null},
    {id: '00000000-0000-4000-8000-00000000a002', kind: 'sim_cancel_simetry', unit: 'Spotter 268', state: 'sent', by: 'James Martin', at: ago(0.1), to: 'support@simetry.com', subject: 'SIM cancellation request', error: null},
    {id: '00000000-0000-4000-8000-00000000a003', kind: 'monitor_remove', unit: 'Ranger 007', state: 'failed', by: 'James Martin', at: ago(0.2), to: 'techops@eyeforce.com', subject: 'x', error: 'Gmail did not accept the email (403).'}];
  const done = [], seen = [];
  // The fixture's own routes are set at mount, so this one goes on after it.
  const {frame, host} = await mount(page, {manager: manager()});
  await page.route('**/functions/v1/cos-vendor-request', async route => {
    const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const req = route.request().postDataJSON(); seen.push(req);
    if (req.action === 'close') { const r = open.find(x => x.id === req.id); open = open.filter(x => x !== r); done.unshift({...r, by: 'James Martin', at: ago(0), note: req.note}); }
    if (req.action === 'open' || req.action === 'close') return route.fulfill({headers, json: {ok: true, open, done}});
    return route.fulfill({status: 403, headers, json: {error: 'no'}});
  });
  await openManager(frame, host, 'Vendor follow-up');
  await expect.poll(() => textOf(host, 'mgVen')).toContain('2 emails waiting on a vendor.');
  let text = await textOf(host, 'mgVen');
  for (const part of ['1 email sent 3 or more days ago with no answer marked. Follow up with the vendor.', '1 email did not go out cleanly.', 'Add account · Helios 002', 'Sent to techops@eyeforce.com by Teddy Hopper',
    'no answer marked in 4 days', 'Cancel SIM (Simetry) · Spotter 268', 'Remove account · Ranger 007', 'Not sent: Gmail did not accept the email (403).']) expect(text).toContain(part);
  const inRow = (id, label) => inBoard(host, (root, [wanted, name]) => { const b = [...root.querySelectorAll('#mgVen [data-vq="' + wanted + '"] button')].find(x => x.textContent.trim() === name && !x.disabled); b?.click(); return Boolean(b); }, [id, label]);
  // A new account: the number from Eyeforce's reply is checked, then saved with the note.
  expect(await inRow('00000000-0000-4000-8000-00000000a001', 'Mark done')).toBe(true);
  expect(await textOf(host, 'mgVen')).toContain('COS saves it on Helios 002');
  await typeIn(host, '#mgVen input[aria-label="Eyeforce account number"]', '174');
  expect(await inRow('00000000-0000-4000-8000-00000000a001', 'Mark done')).toBe(true);
  await expect.poll(() => textOf(host, 'mgVen')).toContain('Enter EYE followed by 3 to 8 digits.');
  expect(seen.some(r => r.action === 'close')).toBe(false);
  await typeIn(host, '#mgVen input[aria-label="Eyeforce account number"]', 'eye17400');
  await typeIn(host, '#mgVen input[aria-label="Note"]', 'Felipe confirmed');
  expect(await inRow('00000000-0000-4000-8000-00000000a001', 'Mark done')).toBe(true);
  await expect.poll(() => textOf(host, 'mgVen')).toContain('1 email waiting on a vendor.');
  expect(seen.filter(r => r.action === 'close')).toEqual([{action: 'close', id: '00000000-0000-4000-8000-00000000a001', note: 'Felipe confirmed', eye: 'EYE17400'}]);
  // A failed one is cleared; a SIM cancellation asks for no account number.
  expect(await inRow('00000000-0000-4000-8000-00000000a003', 'Clear')).toBe(true);
  expect(await textOf(host, 'mgVen')).not.toContain('Eyeforce account number from their reply');
  expect(await inRow('00000000-0000-4000-8000-00000000a003', 'Clear it')).toBe(true);
  await expect.poll(() => textOf(host, 'mgVen')).not.toContain('did not go out cleanly');
  await press(host, '#mgVen', 'Show the last done (2)');
  text = await textOf(host, 'mgVen');
  for (const part of ['Add account · Helios 002 · done by James Martin', 'Felipe confirmed']) expect(text).toContain(part);
});

test('when the vendor list cannot be read the rest of the Manager tab still shows', async ({page}) => {
  const {frame, host} = await mount(page, {manager: manager()});
  await page.route('**/functions/v1/cos-vendor-request', route => route.fulfill({status: 500, headers: {'access-control-allow-origin': '*'}, json: {}}));
  await openManager(frame, host, 'Vendor follow-up');
  await expect.poll(() => textOf(host, 'mgVen')).toContain('The vendor list could not be read just now.');
  if (await phoneManager(frame)) expect(await seen(host, 'mgChecks')).toBe(false);
  else expect(await textOf(host, 'mgChecks')).not.toBe('');
});

test('the Handoff check shows last night\'s handoff self-test, red with the failed step', async ({page}) => {
  const fixture = {manager: manager()};
  fixture.manager.gaps = {mode: 'enforce', on_truck_without_handoff: [], loaded_without_handoff: [], handoffs_not_finished: []};
  fixture.manager.selftest = {ran_at: '2026-12-03T08:29:00Z', passed: 40, failed: 1, unit: 'Spotter 006', fails: [{step: 'IT checks it in as Ready', got: 'Take at least one photo of the equipment.'}]};
  const {frame, host} = await mount(page, fixture);
  await openManager(frame, host);
  await expect.poll(() => textOf(host, 'mgSelftest')).toContain('Handoff self-test: 1 of 41 steps failed');
  expect(await textOf(host, 'mgSelftest')).toContain('IT checks it in as Ready: Take at least one photo of the equipment.');
  expect(await inBoard(host, root => root.getElementById('mgSelftest').className)).toContain('s-down');
});

test('with no self-test run yet the Handoff check says when it runs', async ({page}) => {
  const fixture = {manager: manager()};
  fixture.manager.gaps = {mode: 'enforce', on_truck_without_handoff: [], loaded_without_handoff: [], handoffs_not_finished: []};
  const {frame, host} = await mount(page, fixture);
  await openManager(frame, host);
  await expect.poll(() => textOf(host, 'mgSelftest')).toContain('no run yet');
});

test.describe('Manager phone stock navigation', () => {
  test.use({hasTouch: true});
  test('stock screens stay legible across themes and Back discards an unsubmitted change', async ({page}, info) => {
    const viewport = info.project.name === 'desktop-1024' ? {width:844,height:390} :
      info.project.name === 'desktop-1440' ? {width:320,height:660} : {width:390,height:844};
    await page.setViewportSize(viewport);
    const fixture = {manager:manager()};
    fixture.manager.sims = {require_listed:false,cards:[],not_in_drawer:[]};
    const {frame,host,errors} = await mount(page, fixture);
    await openManager(frame, host, 'SIM drawer');
    await expect.poll(() => textOf(host,'mgSim')).toContain('What do you need to do with SIMs?');
    for (const [theme,background,foreground] of [
      ['dark','rgb(29, 42, 59)','rgb(244, 247, 251)'],
      ['light','rgb(248, 250, 252)','rgb(20, 40, 63)'],
    ]) {
      await frame.locator('html').evaluate((root,theme) => { root.dataset.theme=theme; },theme);
      const visual = await inBoard(host, root => {
        const button=root.querySelector('.mg-phone-option'), text=button.querySelector('b'), box=button.getBoundingClientRect();
        return {background:getComputedStyle(button).backgroundColor,foreground:getComputedStyle(text).color,
          height:box.height, fits:box.left>=0 && box.right<=innerWidth,chrome:root.querySelector('.top').getClientRects().length};
      });
      expect(visual).toMatchObject({background,foreground,fits:true,chrome:0});
      expect(visual.height).toBeGreaterThanOrEqual(60);
    }
    await tapStock(host,'Add SIM cards');
    await typeIn(host,'#mgSim textarea','89012600000000000044');
    await tapStock(host,'Next');
    await typeIn(host,'#mgSim input','Carrier fixture');
    await tapStock(host,'Next');
    await tapStock(host,'‹ Back');
    expect(await inBoard(host,root=>root.querySelector('#mgSim input').value)).toBe('Carrier fixture');
    await tapStock(host,'‹ Back');
    expect(await inBoard(host,root=>root.querySelector('#mgSim textarea').value)).toBe('89012600000000000044');
    await tapStock(host,'‹ Back');
    await tapStock(host,'‹ Tech Check');
    await expect(frame.locator('.manager-phone-tile b')).toHaveText(['Text a tech','Operations board','Needs attention','Trucks & stock','Assign a check','Completed']);
    expect(await rpcCalls(page,'sim_drawer_add_v1')).toEqual([]);
    await frame.getByRole('button',{name:'More manager tools'}).click();
    await frame.getByRole('button',{name:/^Stock settings & records/}).click();
    await frame.getByRole('button',{name:'SIM drawer'}).click();
    await tapStock(host,'Add SIM cards');
    expect(await inBoard(host,root=>root.querySelector('#mgSim textarea').value)).toBe('');
    expect(await inBoard(host,root=>[...root.querySelectorAll('dialog[open], [aria-modal="true"]')].filter(el=>el.getClientRects().length))).toEqual([]);
    expect(errors).toEqual([]);
  });
});

// ---------------------------------------------------------------- Truck inventory (the 23 Dec 2026 restart)
const LEFT = '00000000-0000-4000-8000-00000000a00f', LINE = '00000000-0000-4000-8000-00000000e0a1';
const countPhoto = AVERY + '/' + LINE + '/' + 'ab'.repeat(32) + '.jpg', countSign = AVERY + '/' + LINE + '/' + 'cd'.repeat(32) + '.jpg';
const stockOf = (a, b, c, d) => ({recon_battery_qty: a, agm_12v_110ah_qty: b, litime_12v_100ah_qty: c, battery_12v_35ah_qty: d});
const restartOf = () => ({restart: {id: 'r1', opened_at: '2026-10-06T09:16:00Z', opened_by: 'Fixture Owner'}, checked_at: '2026-10-06T16:00:00Z', trucks: [
  {id: AVERY, name: 'Avery Fixture', active: true, cleared_at: '2026-10-06T09:16:00Z', counted_at: '2026-10-06T15:00:00Z',
    was: {units: [{type: 'Sniper', tag: '101', mhelp: 'SHOP', place: 'slot'}, {type: 'Spotter', tag: '002', mhelp: 'FIELD', place: 'slot'}], sims: [{slot: 1, sim_number: '10001'}], stock: stockOf(25, 4, 2, 4), last_truck_check: '2026-10-05'},
    count: {units: [{type: 'Sniper', tag: '101', place: 'slot', known: true, mhelp: 'SHOP', photo: countPhoto}, {type: 'Ranger', tag: '044', place: 'slot', known: true, mhelp: 'SHOP', photo: ''},
      {type: 'Solar Spotter', tag: '777', place: 'slot', known: false, mhelp: null, photo: ''}], sims: ['8901260000001234567'], stock: stockOf(12, 4, 2, 4), note: 'Two ladders'},
    signature: {method: 'drawn', name: 'Avery Fixture', at: '2026-10-06T15:00:00Z', path: countSign},
    now: {units: [{type: 'Sniper', tag: '101', place: 'slot'}, {type: 'Ranger', tag: '044', place: 'slot'}, {type: 'Solar Spotter', tag: '777', place: 'slot'}], sims: ['8901260000001234567'], stock: stockOf(12, 4, 2, 4)}},
  {id: RILEY, name: 'Riley Fixture', active: true, cleared_at: null, counted_at: null, was: null, count: null, signature: null, now: {units: [], sims: [], stock: stockOf(0, 0, 0, 0)}},
  {id: LEFT, name: 'Morgan Fixture', active: false, cleared_at: '2026-10-06T09:16:00Z', counted_at: null,
    was: {units: [{type: 'Ranger', tag: '044', mhelp: 'SHOP', place: 'slot'}, {type: 'Solar Spotter', tag: '010', mhelp: null, place: 'slot'}], sims: [], stock: stockOf(25, 4, 2, 4), last_truck_check: null},
    count: null, signature: null, now: {units: [], sims: [], stock: stockOf(0, 0, 0, 0)}}]});

test('Truck inventory: each truck before the restart, what its tech counted and signed, and what changed', async ({page}) => {
  const fixture = {manager: manager()};
  fixture.manager.restart = restartOf();
  const {frame, host, errors} = await mount(page, fixture);
  await expect.poll(() => seen(host, 'tabManager')).toBe(true);
  await inBoard(host, root => root.getElementById('tabManager').click());
  if (await phoneManager(frame)) {
    await frame.getByRole('button', {name: 'More manager tools'}).click();
    await frame.getByRole('button', {name: /^Stock settings & records/}).click();
    const tile = frame.getByRole('button', {name: /^Truck inventory/});
    await expect(tile).toContainText('1 of 2 counted since the fresh start');
    await tile.click();
  }
  await expect.poll(() => textOf(host, 'mgRestart')).toContain('1 of 2 trucks counted since the fresh start.');
  const trucks = await inBoard(host, root => [...root.querySelectorAll('#mgRestartBox .rstruck')].map(truck => ({
    name: truck.querySelector('h4').textContent, head: truck.querySelector('.prow .name').textContent, tone: truck.querySelector('.prow').className,
    columns: [...truck.querySelectorAll('.rscol h5')].map(item => item.textContent),
    flagged: [...truck.querySelectorAll('.rscol li.rsflag')].map(item => item.textContent),
    changed: [...truck.querySelectorAll('.rsdiff li')].map(item => item.textContent)})));
  expect(trucks.map(t => t.name)).toEqual(['Avery Fixture', 'Riley Fixture', 'Morgan Fixture']);
  // Counted: before, counted and what changed. "On the truck now" is left out while it is the same as the count.
  expect(trucks[0].head).toMatch(/^Counted .* · signed by Avery Fixture$/);
  expect(trucks[0].tone).toContain('s-up');
  expect(trucks[0].columns).toEqual(['Before the restart', 'Counted by Avery Fixture']);
  expect(trucks[0].flagged).toEqual(['Spotter 002mHelp says it is in the field', 'Solar Spotter 777Not in the COS equipment list']);
  expect(trucks[0].changed).toEqual(['Spotter 002 was on the truck and was not counted. It is not on any truck in the app.',
    'Ranger 044 was counted and was not on the truck before.', 'Solar Spotter 777 was counted and was not on the truck before.',
    'Recon batteries: 25 before, 12 counted.']);
  // A new truck has nothing before; it waits for its count.
  expect(trucks[1]).toMatchObject({head: 'Not counted yet', columns: ['Before the restart', 'Counted by Riley Fixture'], changed: []});
  expect(trucks[1].tone).toContain('s-issues');
  // A tech who left is not asked to count; a unit another tech counted is traced to that truck.
  expect(trucks[2].head).toBe('No longer with the company. This truck will not be counted.');
  expect(trucks[2].columns).toEqual(['Before the restart']);
  expect(trucks[2].changed).toEqual(['Ranger 044 was on the truck. It is on Avery Fixture’s truck now.', 'Solar Spotter 010 was on the truck. It is not on any truck in the app.']);

  // Photos are fetched only when asked for, from the truck store, and only the ones the read listed.
  expect((await page.evaluate(() => window.fixture.photos)).filter(p => p.bucket === 'techcheck-truck-moves')).toEqual([]);
  await press(host, '#mgRestartBox', 'Show the 1 photo');
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#mgRestartBox .mgshot span')].map(item => item.textContent))).toEqual(['Sniper 101', 'Signature']);
  expect((await page.evaluate(() => window.fixture.photos)).filter(p => p.bucket === 'techcheck-truck-moves').map(p => p.path).sort()).toEqual([countPhoto, countSign].sort());
  // Nothing on this page writes.
  expect((await page.evaluate(() => window.fixture.rpc.map(call => call.name))).filter(name => /set|save|remove|add|mark|submit/.test(name))).toEqual([]);
  expect(errors).toEqual([]);
});

test('with no truck restart on record the Manager tab has no Truck inventory', async ({page}) => {
  const {frame, host} = await mount(page);
  await expect.poll(() => seen(host, 'tabManager')).toBe(true);
  await inBoard(host, root => root.getElementById('tabManager').click());
  // The phone's home lists its tiles; the desk draws the boxes. Neither has the inventory.
  if (await phoneManager(frame)) { await expect(frame.getByRole('button', {name: /^Trucks & stock/})).toBeVisible(); await expect(frame.getByRole('button', {name: /^Truck inventory/})).toHaveCount(0); return; }
  await expect.poll(() => textOf(host, 'mgTrucks')).toContain('Avery Fixture');
  expect(await textOf(host, 'mgRestart')).toBe('');
});

test('Shelf stock: the owner sees what is ready and what is short, and each button asks for that one thing', async ({page}) => {
  const fixture = {manager: manager()}, photo = AVERY + '/' + LINE + '/' + 'ef'.repeat(32) + '.jpg';
  const unit = (type, tag, p = '') => ({id: LINE, key: type + tag, type, tag, tested_by: 'Victor Fixture', tested_at: '2026-10-06T15:00:00Z', photo: p, direct: false});
  fixture.manager.shelf = {techs: [{id: AVERY, name: 'Avery Fixture'}, {id: RILEY, name: 'Riley Fixture'}], ready: [unit('Sniper', '101', photo), unit('Sniper', '102'), unit('Solar Spotter', '013'), unit('Helios', '001')]};
  const {frame, host, errors} = await mount(page, fixture);
  await expect.poll(() => seen(host, 'tabManager')).toBe(true);
  await inBoard(host, root => root.getElementById('tabManager').click());
  if (await phoneManager(frame)) {
    const tile = frame.getByRole('button', {name: /^Shelf stock/});
    await expect(frame.locator('.manager-phone-tile b').first()).toHaveText('Shelf stock');
    await expect(tile).toContainText('3 ready · short on Ranger, Spotter, Solar Spotter');
    if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/mgr-home-' + page.viewportSize().width + '.png'});
    await tile.click();
  } else { await press(host, '#mgToday', 'Open the shelf'); await expect.poll(() => seen(host, 'viewShelf')).toBe(true); }
  await expect.poll(() => textOf(host, 'mgShelfBox')).toContain('3 units ready on the shelf.');
  expect(await textOf(host, 'mgShelfBox')).toContain('IT needs to get ready: 2 Ranger, 2 Spotter, 1 Solar Spotter.');
  expect(await inBoard(host, root => [...root.querySelectorAll('#mgShelfBox .shcol')].map(c => [c.querySelector('h4').textContent.replace('+ Add', ''), c.querySelectorAll('.shunit').length, c.querySelectorAll('.shspot').length]))).toEqual([
    ['Spotter 0 of 20', 0, 20], ['Solar Spotter 1 of 20', 1, 19], ['Sniper 2 of 20', 2, 18], ['Ranger 0 of 20', 0, 20]]);
  await expect.poll(() => page.evaluate(() => window.fixture.photos.map(p => p.path))).toContain(photo);
  expect(await inBoard(host, root => [...root.querySelectorAll('#mgShelfBox button:not(.shspot)')].map(b => b.getAttribute('aria-label')))).toEqual(['Add a Spotter', 'Add a Solar Spotter', 'Transfer Solar Spotter 013', 'Take Solar Spotter 013 off the shelf',
    'Add a Sniper', 'Transfer Sniper 101', 'Take Sniper 101 off the shelf', 'Transfer Sniper 102', 'Take Sniper 102 off the shelf', 'Add a Ranger']);
  expect(await inBoard(host, root => root.querySelector('#mgShelfBox [data-shelf="Ranger"] .shspot').getAttribute('aria-label'))).toBe('Open Ranger spot 1, add a unit');
  if (process.env.SHOT_DIR) { await inBoard(host, root => root.getElementById('mgShelfBox').scrollIntoView({block: 'center'})); await page.waitForTimeout(400); await page.screenshot({path: process.env.SHOT_DIR + '/mgr-shelf-' + page.viewportSize().width + '.png'}); }
  // The page around the board opens the shelf (owner-shelf.browser.spec.mjs); here it only has to be asked for the right thing, and heard.
  await page.evaluate(() => { window.asked = []; window.shelfAnswer = true; addEventListener('message', e => { if (e.data?.type !== 'COS_SHELF_OPEN') return; asked.push(e.data); if (window.shelfAnswer) { e.source.postMessage({type: 'COS_SHELF_OPENED', ok: true}, '*'); window.cosSource = e.source; } }); });
  const ask = label => inBoard(host, (root, l) => root.querySelector('#mgShelfBox button[aria-label="' + l + '"]').click(), label);
  await ask('Transfer Sniper 102'); await ask('Add a Ranger');
  await expect.poll(() => page.evaluate(() => window.asked)).toEqual([{unit: 'Sniper102', act: 'transfer', type: 'COS_SHELF_OPEN'}, {add: 'Ranger', type: 'COS_SHELF_OPEN'}]);
  const reads = () => page.evaluate(() => window.fixture.rpc.filter(c => c.name === 'shelf_v1').length), before = await reads();
  await page.evaluate(() => window.cosSource.postMessage({type: 'COS_SHELF_CHANGED'}, '*')); await expect.poll(reads).toBeGreaterThan(before);
  await page.evaluate(() => { window.shelfAnswer = false; }); await expect.poll(() => inBoard(host, root => Boolean(root.querySelector('#mgShelfBox button')))).toBe(true); await ask('Add a Spotter'); await expect.poll(() => textOf(host, 'mgShelfBox')).toContain('The shelf did not open.');
  expect((await page.evaluate(() => window.fixture.rpc.map(call => call.name))).filter(name => /shelf_(put|send|remove)/.test(name))).toEqual([]);
  expect(errors).toEqual([]);
});

// James, 29 Dec 2026: "i would like to make a shelf area on cos".
test('the shelf has its own tab: how many of each, the shelf itself, and what went to the techs today', async ({page}) => {
  const fixture = {manager: manager()}, unit = (type, tag) => ({id: LINE, key: type + tag, type, tag, tested_by: 'Victor Fixture', tested_at: '2026-10-06T15:00:00Z', photo: '', direct: false});
  fixture.manager.shelf = {techs: [{id: AVERY, name: 'Avery Fixture'}, {id: RILEY, name: 'Riley Fixture'}], ready: [unit('Ranger', '016'), unit('Sniper', '101'), unit('Sniper', '102')]};
  const sent = fixture.manager.context.transfers[0], at = new Date(now - 3600000).toISOString(), old = new Date(now - 3 * 864e5).toISOString();
  const gone = (id, family, unit_tag, state, when) => ({...sent, id, state, service_name: 'Riley Fixture', manifest: [{family, unit_tag}], events: [{kind: 'checkout', actor_name: 'Victor Fixture', signed_at: when, photos: [], snapshot: {}}]});
  fixture.manager.context.transfers = [gone('11111111-1111-4111-8111-111111111111', 'Ranger', '025', 'accepted', at), gone('22222222-2222-4222-8222-222222222222', 'Spotter', '252', 'awaiting_service', at), gone('33333333-3333-4333-8333-333333333333', 'Sniper', '900', 'accepted', old)];
  const {host, errors} = await mount(page, fixture);
  await expect.poll(() => seen(host, 'tabShelf')).toBe(true);
  // James, 29 Dec 2026 3:35 PM: "why can't I see my shelf on my phone app". It sat off the right edge of the phone's tab row; now it
  // comes right after Board and is fully on a 390-wide screen.
  expect(await inBoard(host, root => [...root.querySelectorAll('.tab')].filter(t => !t.hidden).slice(0, 2).map(t => t.textContent))).toEqual(['Board', 'Shelf']);
  expect(await inBoard(host, root => root.getElementById('tabShelf').getBoundingClientRect().right)).toBeLessThanOrEqual(page.viewportSize().width);
  await inBoard(host, root => root.getElementById('tabShelf').click());
  await expect.poll(() => seen(host, 'mgShelfBox')).toBe(true);
  expect(await inBoard(host, root => root.getElementById('tabShelf').getAttribute('aria-selected'))).toBe('true');
  expect(await inBoard(host, root => [...root.querySelectorAll('.shkind')].map(b => [...b.children].map(c => c.textContent)))).toEqual([['0', 'Spotter', 'Need 2 more'], ['0', 'Solar Spotter', 'Need 2 more'], ['2', 'Sniper', 'Stocked'], ['1', 'Ranger', 'Need 1 more']]);
  expect(await inBoard(host, root => [...root.querySelectorAll('.shrow')].map(r => [r.querySelector('b').textContent, r.querySelector('span:last-child').textContent]))).toEqual([['Ranger 025', 'Signed for'], ['Spotter 252', 'Not signed yet']]);
  expect(await inBoard(host, root => root.querySelectorAll('[id="mgShelfBox"]').length)).toBe(1);
  expect(await inBoard(host, root => { const v = root.getElementById('viewShelf'); return v.scrollWidth - v.clientWidth; })).toBeLessThanOrEqual(1);
  if (process.env.SHOT_DIR) { await page.waitForTimeout(400); await page.screenshot({path: process.env.SHOT_DIR + '/shelf-tab-' + page.viewportSize().width + '.png'}); }
  const reads = () => page.evaluate(() => window.fixture.rpc.filter(c => c.name === 'shelf_v1').length), before = await reads();
  await press(host, '#shelfBody', 'Read again'); await expect.poll(reads).toBeGreaterThan(before);
  await inBoard(host, root => root.getElementById('tabBoard').click()); expect(await seen(host, 'viewShelf')).toBe(false);
  expect(errors).toEqual([]);
});

// James, 29 Dec 2026: "Is it set up on victors log in also? That way he has the same thing I do for the shelf?" An IT sign-in has no
// manager read; the page around COS (start-here/owner-shelf.js, tested in owner-shelf.browser.spec) reads the shelf alone. Here the page
// refuses the manager read and answers the shelf read, the way it does for Victor.
test('an IT sign-in gets the same Shelf tab from a shelf read of its own, with no Manager tab', async ({page}) => {
  const unit = (type, tag) => ({key: type + tag, type, tag, by: 'Victor Fixture', at: '2026-10-06T15:00:00Z', photo: ''});
  await page.addInitScript(([units, day]) => {
    window.shelfReads = 0; window.asked = [];
    addEventListener('message', e => {
      const d = e.data;
      if (d?.type === 'COS_MANAGER_REQUEST') { e.stopImmediatePropagation(); return; }
      if (d?.type === 'COS_SHELF_REQUEST' && d.kind === 'read') { shelfReads++; e.source.postMessage({type: 'COS_SHELF_RESPONSE', requestId: d.requestId, snapshot: {day, at: new Date().toISOString(), techs: [], it: [], exchanges: [],
        shelf: {want: 2, units, waiting: [{key: 'mhelp:253', type: 'Spotter', tag: '253', needs: 'SD card: cameras 1 and 3', by: 'Victor Fixture', at: null}]}}}, '*'); }
      if (d?.type === 'COS_SHELF_OPEN') { asked.push(d); e.source.postMessage({type: 'COS_SHELF_OPENED', ok: true}, '*'); }
    }, true);
  }, [[unit('Ranger', '016'), unit('Spotter', '245')], new Date(now).toLocaleDateString('en-CA', {timeZone: 'America/Chicago'})]);
  const {host, errors} = await mount(page);
  await expect.poll(() => seen(host, 'tabShelf'), {timeout: 15000}).toBe(true);
  expect(await seen(host, 'tabManager')).toBe(false);
  await inBoard(host, root => root.getElementById('tabShelf').click());
  await expect.poll(() => seen(host, 'mgShelfBox')).toBe(true);
  expect(await inBoard(host, root => [...root.querySelectorAll('.shkind')].map(b => [...b.children].map(c => c.textContent)))).toEqual([['1', 'Spotter', 'Need 1 more · 1 not ready'], ['0', 'Solar Spotter', 'Need 2 more'], ['0', 'Sniper', 'Need 2 more'], ['1', 'Ranger', 'Need 1 more']]);
  expect(await textOf(host, 'mgShelfBox')).toContain('You can add, transfer and take off here or in Tech Check.');
  expect(await textOf(host, 'shSentBox')).toContain('Nothing has gone to a tech today.');
  expect(await inBoard(host, root => { const v = root.getElementById('viewShelf'); return v.scrollWidth - v.clientWidth; })).toBeLessThanOrEqual(1);
  if (process.env.SHOT_DIR) { await page.waitForTimeout(400); await page.screenshot({path: process.env.SHOT_DIR + '/it-shelf-tab-' + page.viewportSize().width + '.png'}); }
  await inBoard(host, root => root.querySelector('button[aria-label="Add a Sniper"]').click());
  await inBoard(host, root => root.querySelector('button[aria-label="Transfer Ranger 016"]').click());
  await expect.poll(() => page.evaluate(() => window.asked)).toEqual([{add: 'Sniper', type: 'COS_SHELF_OPEN'}, {unit: 'Ranger016', act: 'transfer', type: 'COS_SHELF_OPEN'}]);
  const before = await page.evaluate(() => window.shelfReads);
  await press(host, '#shelfBody', 'Read again'); await expect.poll(() => page.evaluate(() => window.shelfReads)).toBeGreaterThan(before);
  expect(errors).toEqual([]);
});

test('the Shelf tab lists what is not ready yet and what it needs, without counting it', async ({page}) => {
  const fixture = {manager: manager()};
  fixture.manager.shelf = {techs: [{id: AVERY, name: 'Avery Fixture'}, {id: RILEY, name: 'Riley Fixture'}], ready: [], waiting: [
    {id: LINE, key: 'mhelp:253', type: 'Spotter', tag: '253', needs: ['SD card'], note: 'cameras 1 and 3', by: 'Victor Fixture', at: '2026-10-06T15:00:00Z'},
    {id: LINE, key: 'h1', type: 'Helios', tag: '001', needs: ['Battery'], note: '', by: 'Victor Fixture', at: '2026-10-06T15:00:00Z'}]};
  const {host, errors} = await mount(page, fixture);
  await expect.poll(() => seen(host, 'tabShelf')).toBe(true); await inBoard(host, root => root.getElementById('tabShelf').click());
  await expect.poll(() => textOf(host, 'mgShelfBox')).toContain('Nothing is on the shelf.');
  expect(await inBoard(host, root => [...root.querySelectorAll('.shwait')].map(c => [c.closest('.shcol').dataset.shelf, c.querySelector('b').textContent, c.querySelector('.shneeds').textContent]))).toEqual([['Spotter', 'Spotter 253', 'Needs SD card: cameras 1 and 3']]);
  expect(await inBoard(host, root => root.querySelector('.shkind small').textContent)).toBe('Need 2 more · 1 not ready');
  expect(await inBoard(host, root => { const v = root.getElementById('viewShelf'); return v.scrollWidth - v.clientWidth; })).toBeLessThanOrEqual(1);
  await page.evaluate(() => { window.asked = []; addEventListener('message', e => { if (e.data?.type === 'COS_SHELF_OPEN') { asked.push(e.data); e.source.postMessage({type: 'COS_SHELF_OPENED', ok: true}, '*'); } }); });
  await inBoard(host, root => root.querySelector('button[aria-label="Fixed. Test Spotter 253"]').click());
  await expect.poll(() => page.evaluate(() => window.asked)).toEqual([{unit: 'mhelp:253', act: 'test', type: 'COS_SHELF_OPEN'}]);
  expect(errors).toEqual([]);
});

test('the manager opens on what needs him: one list, the same on the phone and the desk, and the rest one press away', async ({page}) => {
  const fixture = {manager: manager()};
  fixture.manager.shelf = {techs: [{id: AVERY, name: 'Avery Fixture'}, {id: RILEY, name: 'Riley Fixture'}], ready: []};
  const {frame, host, errors} = await mount(page, fixture);
  await expect.poll(() => seen(host, 'tabManager')).toBe(true);
  await inBoard(host, root => root.getElementById('tabManager').click());
  const phone = await phoneManager(frame);
  const titles = () => phone ? frame.locator('.manager-need h3').allTextContents() : inBoard(host, root => [...root.querySelectorAll('#mgToday .mt-row h4')].map(e => e.textContent));
  await expect.poll(titles).toEqual(['1 unit is down', '1 truck is not ready', 'Riley Fixture has not signed for 1 unit', 'The shelf is empty']);
  if (phone) {
    await expect(frame.getByRole('heading', {name: '4 things need you'})).toBeVisible();
    // A list that could not be read is named; nothing is called clear.
    await expect(frame.locator('.manager-today')).toContainText('Could not read:');
    expect(await frame.locator('body').evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await frame.getByRole('button', {name: 'Open the shelf'}).click();
    await expect.poll(() => seen(host, 'mgShelf')).toBe(true);
    expect(await seen(host, 'mgToday')).toBe(false);
  } else {
    expect(await inBoard(host, root => root.querySelector('#mgToday h2').textContent)).toBe('4 things need you');
    await expect.poll(() => textOf(host, 'mgToday')).toContain('Could not read:');
    expect(await inBoard(host, root => [...root.querySelectorAll('#mgToday .mt-truck h4')].map(e => e.textContent))).toEqual(['Riley Fixture', 'Avery Fixture']);
    const boxes = ['mgTrucks', 'mgChecks', 'mgShelf', 'mgX', 'mgGap', 'mgSim', 'mgStd', 'mgVen', 'mgRestart', 'mgNow', 'mgTools'];
    const open = async () => { const out = []; for (const id of boxes) if (await seen(host, id)) out.push(id); return out; };
    expect(await open()).toEqual([]);
    await record(host, 'handoffs'); expect(await open()).toEqual(['mgX']);
    await press(host, '#mgToday', 'Open the shelf'); expect(await seen(host, 'viewShelf')).toBe(true); expect(await open()).toEqual([]);
    await inBoard(host, root => root.getElementById('tabManager').click()); expect(await open()).toEqual(['mgX']);
    expect(await inBoard(host, root => { const v = root.getElementById('viewManager'); return v.scrollWidth - v.clientWidth; })).toBeLessThanOrEqual(1);
    // A down unit opens its own card.
    await inBoard(host, root => root.querySelector('#mgToday .mt-unit').click());
    await expect.poll(() => inBoard(host, root => root.textContent.includes('Check this unit now'))).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('Manager uses exact MHelp work order statuses on phone and desktop without a second jobs database', async ({page})=>{
  const start = new Date(now-3600000).toISOString(), end = new Date(now+3600000).toISOString();
  const job = {id:'9001', start, end, allDay:false, tech:'Avery Fixture', site:'Fixture customer',customer:null,job:'Service call',stage:'scheduled',what:null,place:null,ticket:'7101',ticketStatus:'ready_ops'};
  const schedule={contract:'cos-mhelp-schedule-v1',day:'2026-10-06',readAt:new Date(now).toISOString(),lastAttemptAt:new Date(now).toISOString(),lastReason:null,jobs:[job,{...job,id:'9002'},{...job,id:'9003',ticket:'7102',stage:'done',ticketStatus:'ready_billing'},{...job,id:'9004',ticket:'7103',stage:'done',ticketStatus:undefined}]};
  const {frame,host}=await mount(page,{manager:manager(),schedule});
  await expect.poll(()=>seen(host,'tabManager')).toBe(true);
  await inBoard(host,root=>root.getElementById('tabManager').click());
  if(await phoneManager(frame)){
    const region=frame.getByRole('region',{name:"Today's MHelp work orders"});
    await expect(region.locator('[data-wo="7101"]')).toHaveCount(1);
    await expect(region.locator('[data-wo="7101"]')).toContainText('Ready for Ops review');
    await expect(region.locator('[data-wo="7102"]')).toContainText('Ready for Billing');
    await expect(region.locator('[data-wo="7103"]')).toContainText('Status unverified');
  }else{
    await expect.poll(()=>inBoard(host,root=>[...root.querySelectorAll('#mgToday [data-wo]')].map(w=>w.textContent))).toHaveLength(3);
    for(const [wo,status] of [['7101','Ready for Ops review'],['7102','Ready for Billing'],['7103','Status unverified']]) {
      await expect.poll(()=>inBoard(host,(root,id)=>root.querySelector('[data-wo="'+id+'"]')?.textContent,wo)).toContain(status);
    }
  }
  expect((await page.evaluate(()=>window.fixture.rpc.map(call=>call.name))).filter(name=>/set|save|remove|add|mark|submit/.test(name))).toEqual([]);
});
