import {test, expect} from '@playwright/test';
import {openWorkspace} from './navigation-helper.mjs';
import {manager, mount, unit, reportOf, inBoard} from './manager-view-fixtures.mjs';

// The TV board is the COS Board drawn large, on the real Tech Check host around the real built app.
const at = (latitude, longitude) => ({location: {latitude, longitude, matchedAddress: null, source: 'hand'}});
const down = name => ({state: 'RED', online: 0, offline: 1, cameraList: [{name: name + ' / Cam 1', status: 'offline', atSite: true}]});
const placed = [
  unit('SPOTTER 101', {...at(29.76, -95.37)}), unit('SPOTTER 102', {...at(29.78, -95.40)}),
  unit('SPOTTER 103', {...at(29.74, -95.33), ...down('SPOTTER 103'), site: 'Fixture depot'}),
  unit('SPOTTER 201', {...at(30.27, -97.74), ...down('SPOTTER 201'), site: 'Fixture lot'}), unit('SPOTTER 202', {...at(30.30, -97.70)}),
  unit('SPOTTER 301', {...at(32.78, -96.80)}),
  unit('SPOTTER 302', {...at(32.75, -97.33), state: 'YELLOW', cameras: 2, offline: 1, site: 'Fixture plaza',
    cameraList: [{name: 'SPOTTER 302 / Cam 1', status: 'online', atSite: true}, {name: 'SPOTTER 302 / Cam 2', status: 'offline', atSite: true}]}),
  unit('SPOTTER 401', {...at(29.42, -98.49)}),
  unit('SNIPER 101', {placement: 'SHOP', site: null, source: 'ip_check'}),
];
const tv = host => inBoard(host, root => {
  const shown = id => root.getElementById(id).getClientRects().length > 0, text = id => root.getElementById(id).textContent;
  return {
    on: root.getElementById('cosb').classList.contains('tv'), screen: shown('viewTv'), board: root.querySelector('main.wrap').getClientRects().length > 0,
    tiles: [...root.querySelectorAll('#tvTiles .tile')].map(tile => tile.querySelector('.num').textContent + ' ' + tile.querySelector('.lab').textContent),
    minis: [...root.querySelectorAll('#tvMinis span')].map(mini => mini.textContent), head: text('tvHead'),
    rows: [...root.querySelectorAll('#tvList .tvrow')].map(row => [...row.children].map(child => child.textContent).join(' | ')),
    title: text('tvMapTitle'), mapIn: root.getElementById('mapWrap').parentNode.id, pins: root.querySelectorAll('#mapPins .pin').length,
    read: text('tvRead'), clock: text('tvClock'), note: text('tvNote'), scr: text('tvScr'),
  };
});
const boardTiles = host => inBoard(host, root => [...root.querySelectorAll('#tiles .tile')].map(tile => tile.querySelector('.num').textContent + ' ' + tile.querySelector('.lab').textContent));
const frameStyle = page => page.locator('#cosOperationsFrame').evaluate(frame => ({position: frame.style.position, inset: frame.style.inset}));

test('the TV board is the board drawn large: the same count, the down units by name, and the map walked area by area', async ({page}, info) => {
  const {frame, host, errors} = await mount(page, {manager: manager()}, reportOf(placed));
  await expect.poll(async () => (await boardTiles(host)).length).toBe(4);
  const counted = await boardTiles(host);
  // The board's own tiles and the TV both say Up / Down (James, 3 Dec: one pair of words everywhere). Same numbers.
  expect(counted).toEqual(['5 Up', '2 Down', '0 Unknown', '1 Camera Issues']);
  const wide = info.project.name !== 'mobile-390';
  // On a desk the board has a TV button. Everywhere, Boards opens the TV board.
  expect(await inBoard(host, root => root.getElementById('tvGo').getClientRects().length > 0)).toBe(wide);
  if (wide) await inBoard(host, root => root.getElementById('tvGo').click());
  else await openWorkspace(frame, 'Daily Board');
  await expect.poll(async () => (await tv(host)).on).toBe(true);
  await expect.poll(async () => (await tv(host)).pins).toBeGreaterThan(0);
  const first = await tv(host);
  expect(first).toMatchObject({on: true, screen: true, board: false, mapIn: 'tvMap'});
  // One count, drawn two ways.
  expect(first.tiles).toEqual(['2 Down', '1 Camera issues', '0 Unknown', '5 Up']);
  expect(first.minis).toEqual(['8in the field', '1in the shop', '0online in shop']);
  // What needs someone, by name: down first, then camera issues.
  // With no Helios and no Recon in this reading those two screens are skipped, so Down units comes first.
  expect(first.head).toBe('Down units · 2 down · 1 with camera issues');
  expect(first.scr).toBe('Screen 1 of 2 · Down units · 10 s each');
  expect(first.rows).toEqual([
    'Spotter 103 | Down | Fixture depot · 0 of 1 online', 'Spotter 201 | Down | Fixture lot · 0 of 1 online', 'Spotter 302 | Camera issues | Fixture plaza · 1 of 2 online',
  ]);
  expect(first.read).toBe('Star4Live read Tue 12:55 PM · 5 min ago');
  expect(first.clock).toBe('1:00 PM');
  expect(first.note).toContain('A unit in the shop never counts as down.');
  // Its map shows the down units only.
  expect(first.title).toBe('Down units · 3 on the map');
  expect(first.pins).toBe(3);
  // The Tech Check app around the frame gives the TV the whole window.
  await expect.poll(() => frameStyle(page)).toEqual({position: 'fixed', inset: '0px'});
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');

  // It turns by itself. An arrow key steps it by hand: the next screen, Field totals, walks each area in turn, then round again.
  const titles = [first.title];
  // A key goes to the frame once someone has clicked in it, as the person who opened the TV board has.
  await host.click({position: {x: 20, y: 20}});
  const seen = [];
  for (let step = 0; step < 6; step += 1) { await page.keyboard.press('ArrowRight'); seen.push(await tv(host)); titles.push(seen[step].title); }
  expect(titles.slice(1)).toEqual([
    'All field units · 8 units · 2 down · 1 with camera issues1 / 5',
    'Houston · 3 units · 1 down2 / 5', 'Austin · 2 units · 1 down3 / 5', 'San Antonio · 1 unit4 / 5', 'Dallas–Fort Worth · 2 units · 1 with camera issues5 / 5',
    'Down units · 3 on the map',
  ]);
  const totals = seen[0];
  // A shorter screen pages the list, and then the heading ends with the page count.
  expect(totals.head.startsWith('Field totals · 8 in the field · 5 up')).toBe(true);
  expect(totals.rows[0]).toBe('All field units | 8 units | 5 up · 2 down · 1 with camera issues');
  expect(totals.scr).toBe('Screen 2 of 2 · Field totals · 10 s each');

  // Escape closes it: the board is back as it was, with its one map where it belongs, and the window is handed back.
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await tv(host)).on).toBe(false);
  const after = await tv(host);
  expect(after).toMatchObject({screen: false, board: true});
  expect(['mapBlock']).toContain(after.mapIn);
  expect(await boardTiles(host)).toEqual(counted);
  await expect.poll(() => frameStyle(page)).toEqual({position: '', inset: ''});
  await expect.poll(() => frame.locator('body').evaluate(() => location.hash)).toBe('#fleet-dashboard');
  expect(errors).toEqual([]);
});

/* James, 12 Dec 2026: one TV screen read "192 in the field", "191 units" and a row that added to 188, because the
   area rows counted map pins. "I need all numbers to match everywhere all the time." */
test('Field totals counts what the tiles count: a field unit with no map pin is still in All field units', async ({page}) => {
  const {host} = await mount(page, {manager: manager()}, reportOf([...placed, unit('SPOTTER 501', {site: 'Fixture no pin'})]));
  await expect.poll(async () => (await boardTiles(host)).length).toBe(4);
  expect(await boardTiles(host)).toEqual(['6 Up', '2 Down', '0 Unknown', '1 Camera Issues']);
  await inBoard(host, root => root.getElementById('tvGo').click());
  await expect.poll(async () => (await tv(host)).on).toBe(true);
  await expect.poll(async () => (await tv(host)).pins).toBeGreaterThan(0);
  await host.click({position: {x: 20, y: 20}});
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await tv(host)).head.startsWith('Field totals')).toBe(true);
  const totals = await tv(host);
  expect(totals.tiles).toEqual(['2 Down', '1 Camera issues', '0 Unknown', '6 Up']);
  expect(totals.minis[0]).toBe('9in the field');
  expect(totals.head.startsWith('Field totals · 9 in the field · 6 up')).toBe(true);
  // The first row is the tiles' own count, and its map title says how many have no pin.
  expect(totals.rows[0]).toBe('All field units | 9 units | 6 up · 2 down · 1 with camera issues');
  expect(totals.title).toBe('All field units · 9 units · 2 down · 1 with camera issues · 1 with no pin1 / 5');
});

test('Boards opens the TV board on a device that shows the board, and its Exit button leads back to the board', async ({page}) => {
  const {frame, host} = await mount(page, {manager: manager()}, reportOf(placed));
  await expect.poll(async () => (await boardTiles(host)).length).toBe(4);
  await openWorkspace(frame, 'Daily Board');
  await expect.poll(() => frame.locator('body').evaluate(() => location.hash)).toBe('#fleet-dashboard');
  await expect.poll(async () => (await tv(host)).on).toBe(true);
  // Nothing of the older Daily Board is on screen.
  await expect(frame.locator('.cos-daily-board')).toHaveCount(0);
  await expect.poll(() => frameStyle(page)).toEqual({position: 'fixed', inset: '0px'});
  const exits = await inBoard(host, root => ['tvExit', 'tvExitTop'].filter(id => root.getElementById(id).getClientRects().length > 0));
  expect(exits.length).toBeGreaterThan(0);
  await inBoard(host, (root, id) => root.getElementById(id).click(), exits[0]);
  await expect.poll(async () => (await tv(host)).on).toBe(false);
  expect(await tv(host)).toMatchObject({screen: false, board: true});
  await expect.poll(() => frameStyle(page)).toEqual({position: '', inset: ''});
});

test('the TV board takes turns between Helios power, Recons, Down units and Field totals, and Screens sets which, in what order and for how long', async ({page}, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'One wide run covers the screens and their settings.');
  const mixed = [...placed, unit('HELIOS 001', {...at(29.90, -95.60), site: 'Fixture ranch'}),
    unit('RII005 - Fixture gate', {...at(30.20, -97.80), source: 'reconeyez', site: 'Fixture gate'})];
  const {host, errors} = await mount(page, {manager: manager()}, reportOf(mixed));
  await expect.poll(async () => (await boardTiles(host)).length).toBe(4);
  await inBoard(host, root => root.getElementById('tvGo').click());
  await expect.poll(async () => (await tv(host)).pins).toBeGreaterThan(0);
  const power = await tv(host);
  expect(power.head).toBe('Helios power · 1 in the field · 0 in the shop');
  expect(power.rows).toHaveLength(1);
  expect(power.rows[0].startsWith('Helios 001 | ')).toBe(true);
  expect(power.rows[0]).toContain('Fixture ranch');
  expect(power.title).toBe('Helios power · 1 on the map');
  expect(power.pins).toBe(1);
  expect(power.scr).toBe('Screen 1 of 4 · Helios power · 10 s each');
  await host.click({position: {x: 20, y: 20}});
  await page.keyboard.press('ArrowRight');
  const recon = await tv(host);
  expect(recon.head).toBe('Recons · 1 in the field');
  expect(recon.title).toBe('Recons · 1 on the map');
  expect(recon.pins).toBe(1);
  await page.keyboard.press('ArrowRight');
  expect((await tv(host)).head).toBe('Down units · 2 down · 1 with camera issues');
  await page.keyboard.press('ArrowRight');
  expect((await tv(host)).scr).toBe('Screen 4 of 4 · Field totals · 10 s each');

  // Screens: untick Helios power, move Field totals to the top, and give each screen 20 seconds.
  const panel = () => inBoard(host, root => ({open: !root.getElementById('tvSet').hidden,
    rows: [...root.querySelectorAll('#tvSet .tvsetrow')].map(row => row.dataset.tvScreen + (row.querySelector('input').checked ? '' : ' off'))}));
  await inBoard(host, root => root.getElementById('tvScreens').click());
  expect(await panel()).toEqual({open: true, rows: ['power', 'recon', 'down', 'field', 'sched', 'wall']});
  await inBoard(host, root => root.querySelector('#tvSet [data-tv-screen="power"] input').click());
  await inBoard(host, root => { for (let n = 0; n < 3; n += 1) root.querySelector('#tvSet [data-tv-screen="field"] [data-tv-move="up"]').click(); });
  await inBoard(host, root => { const box = root.getElementById('tvEvery'); box.value = '20'; box.dispatchEvent(new Event('change')); });
  expect((await panel()).rows).toEqual(['field', 'power off', 'recon', 'down', 'sched', 'wall']);
  await inBoard(host, root => root.getElementById('tvSetDone').click());
  const set = await tv(host);
  expect((await panel()).open).toBe(false);
  expect(set.scr).toBe('Screen 1 of 3 · Field totals · 20 s each');
  expect(set.head).toBe('Field totals · 10 in the field · 7 up');
  // The choice is kept on this screen.
  expect(await page.evaluate(() => { for (const frame of document.querySelectorAll('iframe')) { try { const v = frame.contentWindow.localStorage.getItem('cos-tv-screens'); if (v) return JSON.parse(v); } catch (_) { /* another origin */ } } return JSON.parse(localStorage.getItem('cos-tv-screens') || 'null'); }))
    .toEqual({order: ['field', 'power', 'recon', 'down', 'sched', 'wall'], off: ['power'], every: 20});
  expect(errors).toEqual([]);
});

// Today's mHelpDesk schedule (James: the tech, the job and what they are doing). Sample names only.
const job = (id, tech, start, end, jobName, site, place, what, stage = 'scheduled') => ({id: String(id), start, end, allDay: false, tech, site, customer: null, job: jobName, stage, what, place, ticket: String(23000 + id)});
export const sampleSchedule = {contract: 'cos-mhelp-schedule-v1', day: '2026-10-06', readAt: '2026-10-06T17:53:00Z', saved: true, lastAttemptAt: '2026-10-06T17:53:00Z', lastOkAt: '2026-10-06T17:53:00Z', lastReason: null, jobs: [
  job(1, 'Avery Lane', '2026-10-06T12:30:00Z', '2026-10-06T22:00:00Z', 'Pick-up', 'Oak Middle School', 'Fort Worth', 'Pick up both units. Stop billing at month end.'),
  job(2, 'Jordan Reyes', '2026-10-06T13:00:00Z', '2026-10-06T14:00:00Z', 'Service call', 'Sample Plaza', 'Houston', 'No connection on CAM 3. Replace the batteries.', 'done'),
  job(3, 'Sam Ortiz', '2026-10-06T15:00:00Z', '2026-10-06T16:00:00Z', 'Delivery', 'North Yard', 'Austin', 'Deliver a Solar Spotter to the north gate.'),
  job(4, 'Jordan Reyes', '2026-10-06T17:30:00Z', '2026-10-06T19:00:00Z', 'Service call', 'Riverside Lofts', 'Houston', 'Solar Spotter 023 is offline. Swap batteries and move it into the sun.'),
  job(5, 'Sam Ortiz', '2026-10-06T18:30:00Z', '2026-10-06T20:00:00Z', 'Installation', 'Cedar Park Site', 'Cedar Park', 'Install a Sniper 2 on the north fence.'),
  job(6, 'Jordan Reyes', '2026-10-06T20:00:00Z', '2026-10-06T21:00:00Z', 'Unit swap', 'Gateway Center', 'Houston', 'Swap Spotter 201 for a charged unit.'),
  job(7, 'Sam Ortiz', '2026-10-06T21:00:00Z', '2026-10-06T22:00:00Z', 'Modem swap', 'Lakeline Mall', 'Austin', null),
]};
test('Today\'s schedule shows each tech, what they are on now and next, with the day laid out and a line for now', async ({page}, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'One wide run covers the schedule screen.');
  const {host, errors} = await mount(page, {manager: manager(), schedule: sampleSchedule}, reportOf(placed));
  await expect.poll(async () => (await boardTiles(host)).length).toBe(4);
  await inBoard(host, root => root.getElementById('tvGo').click());
  await expect.poll(async () => (await tv(host)).pins).toBeGreaterThan(0);
  await host.click({position: {x: 20, y: 20}});
  for (let n = 0; n < 12 && !(await tv(host)).scr.includes("Today's schedule"); n += 1) await page.keyboard.press('ArrowRight');
  const shown = await tv(host);
  expect(shown.scr).toContain("Today's schedule");
  const day = await inBoard(host, root => ({
    techs: [...root.querySelectorAll('#tvList .tvtech')].map(card => ({on: card.classList.contains('on'), name: card.querySelector('.tvtname').textContent,
      count: card.querySelector('.tvtcount').textContent, now: card.querySelector('.tvtnow').textContent, next: card.querySelector('.tvtnext')?.textContent ?? null})),
    map: !root.getElementById('tvMap').hidden, day: !root.getElementById('tvDay').hidden,
    lanes: [...root.querySelectorAll('#tvDay .tvdname')].map(n => n.textContent.replace('\n', ' ')), blocks: root.querySelectorAll('#tvDay .tvdjob').length,
    now: root.querySelector('#tvDay .tvdnowlab span')?.textContent ?? null, title: root.getElementById('tvMapTitle').textContent,
  }));
  expect(day.map).toBe(false);
  expect(day.day).toBe(true);
  expect(day.lanes).toEqual(['Avery Lane', 'Jordan Reyes', 'Sam Ortiz']);
  expect(day.blocks).toBe(7);
  expect(day.now).toBe('Now · 1 PM');
  expect(day.title).toBe('Tuesday, October 6 · mHelp read 12:53 PM');
  // One card per tech, whoever is on a job first: what they are on now, what is next, how many are done.
  expect(day.techs.map(t => [t.name, t.on, t.count])).toEqual([['Avery Lane', true, '0 of 1 done'], ['Jordan Reyes', true, '1 of 3 done'], ['Sam Ortiz', false, '0 of 3 done']]);
  expect(day.techs[0].now).toBe('Now7:30 AM–5 PMPick-up · Oak Middle School · Fort WorthPick up both units. Stop billing at month end.');
  expect(day.techs[1].next).toBe('Next3 PMUnit swap · Gateway Center · Houston');
  expect(day.techs[2].now).toBe('Between jobs');
  expect(day.techs[2].next).toBe('Next1:30 PMInstallation · Cedar Park Site');
  expect(shown.head.startsWith("Today's schedule · 7 jobs · 2 on the job · 1 done")).toBe(true);
  if (process.env.SH_SHOTS) await page.screenshot({path: process.env.SH_SHOTS + '/6-todays-schedule.png'});
  // Leaving the TV board brings the map back for the next time.
  await page.keyboard.press('Escape');
  expect(await inBoard(host, root => !root.getElementById('tvMap').hidden && root.getElementById('tvDay').hidden)).toBe(true);
  expect(errors).toEqual([]);
});

test('Team opens Dispatch with today’s mHelp jobs even after a saved TV preference', async ({page}) => {
  const {frame, host, errors} = await mount(page, {manager: manager(), schedule: sampleSchedule}, reportOf(placed));
  await expect.poll(async () => (await boardTiles(host)).length).toBe(4);
  const body = frame.locator('body');
  const hash = () => body.evaluate(() => location.hash);
  await openWorkspace(frame, 'Team');
  // The main Boards control on Team deliberately starts TV.
  await openWorkspace(frame, 'Daily Board');
  await expect.poll(async () => (await tv(host)).on).toBe(true);
  await inBoard(host, root => root.getElementById('tvExit').click());
  await openWorkspace(frame, 'Team');
  // A second COS tab can save TV as the default while this tab is on Team.
  await body.evaluate(() => localStorage.setItem('cos-tv-board', '1'));
  await frame.getByRole('button', {name: 'Open daily board'}).click();
  await expect.poll(hash, {timeout: 3000}).toBe('#dispatch-board');
  const dispatch = frame.locator('.dispatch-schedule');
  const checkDispatch = async () => {
    await expect(frame.getByRole('heading', {name: 'Dispatch', exact: true})).toBeVisible();
    await expect.poll(() => inBoard(dispatch, root => ({
      day: root.querySelector('h2').textContent,
      count: root.querySelectorAll('.tvdjob').length,
      visible: [...root.querySelectorAll('.tvtech')].some(row => row.getClientRects().length && row.textContent.includes('Oak Middle School')),
    }))).toEqual({day: 'Tuesday, October 6 · CT', count: 7, visible: true});
    await expect(host).toHaveCount(0);
    expect(await body.evaluate(() => localStorage.getItem('cos-tv-board'))).toBe('1');
  };
  await checkDispatch();
  if (process.env.SH_SHOTS) await page.screenshot({path: process.env.SH_SHOTS + '/dispatch-' + page.viewportSize().width + '.png'});
  await page.goBack();
  await expect(frame.getByRole('button', {name: 'Open daily board'})).toBeVisible();
  await page.goForward();
  await checkDispatch();
  await expect.poll(() => new URL(page.url()).hash).toBe('#dispatch-board');
  await page.reload();
  await checkDispatch();
  await page.goto('/tech-checks/');
  await expect.poll(async () => (await tv(host)).on).toBe(true);
  expect(errors).toEqual([]);
});

test('Team Dispatch uses the Central date with TV off and keeps Boards available', async ({page}) => {
  const {frame, host, errors} = await mount(page, {manager: manager(), schedule: sampleSchedule}, reportOf(placed));
  await openWorkspace(frame, 'Team');
  // UTC has rolled over but it is still October 6 in Chicago.
  await page.clock.setFixedTime(new Date('2026-10-07T01:00:00Z'));
  await frame.getByRole('button', {name: 'Open daily board'}).click();
  const dispatch = frame.locator('.dispatch-schedule');
  await expect.poll(() => inBoard(dispatch, root => root.querySelectorAll('.tvdjob').length)).toBe(7);
  expect(await inBoard(dispatch, root => root.querySelector('h2').textContent)).toBe('Tuesday, October 6 · CT');
  expect(await page.evaluate(() => localStorage.getItem('cos-tv-board'))).toBeNull();
  await frame.getByRole('button', {name: 'Boards', exact: true}).filter({visible:true}).click();
  await expect.poll(async () => (await tv(host)).on).toBe(true);
  expect(errors).toEqual([]);
});
