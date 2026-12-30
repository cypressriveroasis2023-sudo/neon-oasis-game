// SD cards tab, option A (James, 29 Dec 2026: "It's showing issues all the time"): only card or recording problems count,
// by unit; power / offline and units COS could not read are quiet lines; each problem says how many nights in a row;
// "Tech scheduled" puts a unit aside until a date. Data shaped like the live report of Dec 28.
import {test, expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {now} from './fixtures/camera-evidence-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

const row = name => ({unit: name, placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN', cameras: 1, online: 1, offline: 0, unknown: 0, down: [],
  onlineInShop: false, publicIp: null, observedAt: fresh, cameraList: [{name: name + ' / Cam 1', status: 'online', atSite: true}], source: 'star4live'});
const boardUnits = [row('HELIOS 001'), row('SPOTTER 002')];
const cameraStatus = {contract: 'COS_STAR_UNIT_STATUS_V1', units: boardUnits, counts: countUnits(boardUnits),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live'};
const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) => (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);
const central = ms => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Chicago'}).format(new Date(ms));
const T = now, DAY = central(T - 864e5), SOON = central(T + 2 * 864e5);
const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};

let id = 0;
const cam = (unit, n, verdict, reason, recordedS, extra = {}) => ({id: ++id, unit, camera: unit + ' / Cam ' + n, placement: 'FIELD', customer: 'Fixture customer', verdict, reason, recordedS,
  motion: 0, weekOld: true, totalMb: 243712, freeMb: 700, at: new Date(now - 3 * 3600e3).toISOString(), daysHeld: 9.5, ...extra});
const cameras = () => {
  id = 0;
  const out = [
    ...[1, 2, 3].map(n => cam('SOLARSPOTTER 009', n, 'red', 'Card is in but nothing was recorded', 0, {nights: 1, todo: 'Check recording is on, then format the card.'})),
    cam('SOLARSPOTTER 009', 4, 'green', '24 h recorded · 238 GB card', 86400),
    ...[1, 2, 3, 4].map(n => cam('SPOTTER 292', n, 'red', 'No recordings on the recorder drive', 0, {recorder: true, nights: 3, todo: 'Check the recorder drive.'})),
    cam('SPOTTER 260', 2, 'amber', 'Only 15 h of 24 h recorded', 54000, {cause: 'somecams', nights: 19, found: 'Cam 2 and Cam 3 stopped while the others kept recording.', todo: 'Check the cables to Cam 2 and Cam 3.'}),
    cam('HELIOS 020', 1, 'amber', 'Only 18 h of 24 h recorded', 64800, {cause: 'camera', nights: 5, todo: 'Swap the card.'}),
    ...['SPOTTER 263', 'SPOTTER 265', 'SS HYBRID 298', 'SOLARSPOTTER 028'].map(u => cam(u, 1, 'login', 'Signed in, but the card page would not answer', null, {nights: 9, totalMb: null, freeMb: null})),
    cam('RANGER 008', 1, 'login', 'Connection interrupted', null, {nights: 19, totalMb: null, freeMb: null}),
    ...['RANGER 007', 'SPOTTER 222'].map(u => cam(u, 1, 'offline', 'Offline since Dec 25. Star4Live shows it offline too.', null, {nights: u === 'RANGER 007' ? 19 : 4, totalMb: null, freeMb: null, todo: 'Check power and the router at the site.'})),
    ...['HELIOS 012', 'HELIOS 017', 'SOLARSPOTTER 018', 'SOLARSPOTTER 049', 'SOLARSPOTTER 052', 'SPOTTER 202'].flatMap(u => [1, 2, 3].map(n =>
      cam(u, n, 'amber', 'Only 16 h of 24 h recorded', 57600, {cause: 'power', nights: 2, found: 'The router was off too: the unit lost power overnight.', todo: 'Check the battery and solar panel.'}))),
    cam('SOLARSPOTTER 040', 1, 'amber', 'Only 23 h of 24 h recorded', 83000, {cause: 'cos', found: 'COS restarted the camera at 2:10 AM.'}),
  ];
  for (let u = 100; u < 240; u++) for (const n of [1, 2]) out.push(cam('SPOTTER ' + u, n, 'green', '24 h recorded · 238 GB card', 86400));
  for (let u = 1; u < 12; u++) out.push(cam('HELIOS 0' + String(u + 30), 1, 'grey', 'In the shop. Not checked.', null, {placement: 'SHOP', totalMb: null, freeMb: null}));
  return out;
};

test('the SD tab counts only card problems, by unit, says nights in a row, and puts a unit aside with Tech scheduled', async ({page}, info) => {
  const {app, state} = await mountFleet(page, false, {cameraStatus, advancingClock: true});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const scheduled = [], posts = [];
  await page.route(/\/functions\/v1\/cos-sd-check(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON();
    posts.push(body);
    if (body.action === 'schedule') {
      if (body.until) scheduled.push({unit: body.unit, until: body.until, note: body.note || null, by: 'James Martin', at: new Date(T).toISOString()});
      else scheduled.splice(scheduled.findIndex(s => s.unit === body.unit), 1);
      return route.fulfill({status: 200, headers: cors, json: {ok: true}});
    }
    return route.fulfill({status: 200, headers: cors, json: {day: DAY, checkedAt: new Date(T - 2 * 3600e3).toISOString(), mailed: true,
      counts: {red: 7, offline: 2, login: 5, amber: 21, green: 281, grey: 11, notChecked: 0, underWeek: 0}, cameras: cameras(), followups: true, scheduled: [...scheduled],
      schedule: null, cards: null}});
  });
  await page.clock.fastForward(15 * 60000 + 5000);
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabSd').hidden), {timeout: 15000}).toBe(true);
  // 4 units with a card or recording problem, not 35 cameras
  expect(await inBoard(host, root => root.getElementById('tabSd').textContent)).toBe('SD cards 4');
  await inBoard(host, root => root.getElementById('tabSd').click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#sdBody .sdhero h2')?.textContent)).toBe('4 units have a card or recording problem');
  expect(await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdacts .sdstat')].map(b => b.querySelector('span').textContent + ' ' + b.querySelector('b').textContent)))
    .toEqual(['Card or recording problems 4', 'COS could not read 5', 'Not a card problem 8']);
  // newest first, each with its nights
  expect(await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdunit')].map(u => u.querySelector('.sdname b').textContent + ' · ' + u.querySelector('.sdnights').textContent)))
    .toEqual(['SOLARSPOTTER 009 · New last night', 'SPOTTER 292 · 3 nights in a row', 'HELIOS 020 · 5 nights in a row', 'SPOTTER 260 · 19 nights in a row']);
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit .sdnights').classList.contains('new'))).toBe(true);
  // nothing runs off the side
  expect(await inBoard(host, root => { const b = root.getElementById('sdBody'); return [...b.querySelectorAll('.sdgroup,.sdpdf,.sdstat,.sdunit,.sdsched')].every(e => e.getBoundingClientRect().right <= b.getBoundingClientRect().right + 1); })).toBe(true);
  const shot = name => process.env.SHOT_DIR ? page.screenshot({path: process.env.SHOT_DIR + '/' + info.project.name + '-' + name + '.png', fullPage: false}) : null;
  await shot('sd-1-top');
  // Tech scheduled: Spotter 292 waits until Thursday, then the count is 3
  await inBoard(host, root => root.querySelector('#sdBody [data-sched="SPOTTER 292"]').click());
  await inBoard(host, (root, date) => { const row = root.querySelector('#sdBody .sdsched.open'); row.querySelector('input[type=text]').value = 'Victor Thursday'; row.querySelector('input[type=date]').value = date; }, SOON);
  await inBoard(host, root => root.querySelector('#sdBody .sdsched.open').scrollIntoView({block: 'center'}));
  await shot('sd-2-scheduling');
  await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdsched.open button')].find(b => b.textContent === 'Save').click());
  await expect.poll(() => inBoard(host, root => root.getElementById('tabSd').textContent)).toBe('SD cards 3');
  expect(posts.find(p => p.action === 'schedule')).toMatchObject({unit: 'SPOTTER 292', until: SOON, note: 'Victor Thursday'});
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdhero h2').textContent)).toBe('3 units have a card or recording problem');
  await inBoard(host, root => root.querySelector('#sdBody .sdstat[data-k="later"]').click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#sdBody .sdunit .sdsched.on')?.textContent || '')).toContain('Tech scheduled until');
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit .sdsched.on').textContent)).toContain('Victor Thursday');
  await shot('sd-3-scheduled');
  // power / offline: one line each, the first camera only
  await inBoard(host, root => root.querySelector('#sdBody .sdstat[data-k="power"]').click());
  expect(await inBoard(host, root => root.querySelectorAll('#sdBody .sdunit').length)).toBe(8);
  await shot('sd-4-not-card');
  await inBoard(host, root => root.querySelector('#sdBody .sdstat[data-k="access"]').click());
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit .sdcos b').textContent)).toBe('COS will work on it this morning.');
  // back in the count
  await inBoard(host, root => root.querySelector('#sdBody .sdstat[data-k="later"]').click());
  await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdsched.on button')].find(b => b.textContent === 'Put it back in the count').click());
  await expect.poll(() => inBoard(host, root => root.getElementById('tabSd').textContent)).toBe('SD cards 4');
  expect(state.errors).toEqual([]);
});

// 30 Dec 2026 (James: "you trigger it to fix all that stuff ... Somebody needs to physically look at this unit. And A"):
// COS works on each problem by itself; the card says what it did, a visit is the loud one, and fixed units leave the count.
test('COS fixes what it can by itself; what it cannot says somebody needs to physically look', async ({page}, info) => {
  const {app, state} = await mountFleet(page, false, {cameraStatus, advancingClock: true});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const fx = (st, note, why) => ({state: st, note: note || null, why: why || null, restartedAt: null, at: new Date(T).toISOString()});
  const fixes = {
    'SOLARSPOTTER 009': fx('fixed', 'COS restarted the camera at 7:06 AM and it is recording again.'),
    'SPOTTER 292': fx('physical', null, 'COS restarted the recorder at 7:04 AM, but it is still not recording (0 of 4 cameras recording).'),
    'SPOTTER 260': fx('physical', null, 'It keeps losing recording, 19 nights in a row. A restart does not fix that: it is likely a cable, power to the camera or the card.'),
    'HELIOS 020': fx('restarting', 'COS restarted the camera at 7:21 AM and is checking it again.'),
    'SPOTTER 263': fx('fixed', 'COS got in this morning and it is recording (checked 7:12 AM). COS checks the whole day again tonight.'),
  };
  await page.route(/\/functions\/v1\/cos-sd-check(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    return route.fulfill({status: 200, headers: cors, json: {day: DAY, checkedAt: new Date(T - 2 * 3600e3).toISOString(), mailed: true,
      counts: {red: 7, offline: 2, login: 5, amber: 21, green: 281, grey: 11, notChecked: 0, underWeek: 0},
      cameras: cameras().map(x => ({...x, fix: fixes[x.unit] && x.verdict !== 'green' ? fixes[x.unit] : null})), followups: true, scheduled: [], schedule: null, cards: null}});
  });
  await page.clock.fastForward(15 * 60000 + 5000);
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabSd').hidden), {timeout: 15000}).toBe(true);
  expect(await inBoard(host, root => root.getElementById('tabSd').textContent)).toBe('SD cards 3');          // 009 fixed by COS
  await inBoard(host, root => root.getElementById('tabSd').click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#sdBody .sdhero h2')?.textContent)).toBe('3 units have a card or recording problem');
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdheadsub').textContent)).toBe('2 need someone on site · 2 fixed by COS');
  // the visits first, loud; then the one COS is still working on
  expect(await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdunit')].map(u => u.querySelector('.sdname b').textContent + ' · ' + (u.querySelector('.sdcos b')?.textContent || ''))))
    .toEqual(['SPOTTER 292 · Somebody needs to physically look at this unit.', 'SPOTTER 260 · Somebody needs to physically look at this unit.', 'HELIOS 020 · COS is working on it.']);
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit .sdplain').textContent)).toBe('The recorder saved no video yesterday.');
  expect(await inBoard(host, root => root.querySelectorAll('#sdBody .sdunit.sdvisit [data-sched]').length)).toBe(2);     // Tech scheduled on visits only
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit:nth-child(3) [data-sched]'))).toBe(null);
  // Copy for mHelp only on the visits; it copies plain text for a ticket, never an IP address
  expect(await inBoard(host, root => root.querySelectorAll('#sdBody .sdunit.sdvisit .sdcopy').length)).toBe(2);
  expect(await inBoard(host, root => root.querySelectorAll('#sdBody .sdunit:not(.sdvisit) .sdcopy').length)).toBe(0);
  const copied = await host.evaluate(el => { const w = el.ownerDocument.defaultView; w.__copied = null;
    Object.defineProperty(w.navigator, 'clipboard', {configurable: true, value: {writeText: t => { w.__copied = t; return Promise.resolve(); }}});
    return true; });
  expect(copied).toBe(true);
  await inBoard(host, root => root.querySelector('#sdBody .sdunit.sdvisit .sdcopy').click());
  await expect.poll(() => host.evaluate(el => el.ownerDocument.defaultView.__copied)).toContain('SD card visit: SPOTTER 292');
  const text = await host.evaluate(el => el.ownerDocument.defaultView.__copied);
  expect(text).toContain('Problem: The recorder saved no video yesterday.');
  expect(text).toContain('COS tried: COS restarted the recorder at 7:04 AM');
  expect(text).toMatch(/\nAddress: /);
  expect(text).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b/);
  // the details are folded, and say Recorder, not "HD"
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit .sdmorecams').open)).toBe(false);
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit .sdmorecams .sdline b').textContent)).toBe('Recorder');
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit .sdmorecams .sdpill').textContent)).toBe('Not recording');
  expect(await inBoard(host, root => root.querySelector('#sdBody details.sdkey').open)).toBe(false);
  expect(await inBoard(host, root => { const b = root.getElementById('sdBody'); return [...b.querySelectorAll('.sdunit,.sdcos,.sdstat')].every(e => e.getBoundingClientRect().right <= b.getBoundingClientRect().right + 1); })).toBe(true);
  const shot = name => process.env.SHOT_DIR ? page.screenshot({path: process.env.SHOT_DIR + '/' + info.project.name + '-' + name + '.png'}) : null;
  await shot('fix-1-top');
  await inBoard(host, root => root.querySelector('#sdBody .sdunit').scrollIntoView({block: 'start'}));
  await shot('fix-2-cards');
  await inBoard(host, root => root.querySelector('#sdBody .sdstat[data-k="fixed"]').click());
  expect(await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdunit .sdname b')].map(b => b.textContent))).toEqual(['SOLARSPOTTER 009', 'SPOTTER 263']);
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdunit .sdcos.fixed span').textContent)).toBe('COS restarted the camera at 7:06 AM and it is recording again.');
  await inBoard(host, root => root.querySelector('#sdBody .sdlisthead').scrollIntoView({block: 'start'}));
  await shot('fix-3-fixed');
  expect(state.errors).toEqual([]);
});

// 30 Dec 2026 (James: "I definitely need at least 2 weeks of footage for all these cameras and NVR units ... send a tech
// to fix it. Unless you can do it"): one box says how many keep 14 days, what COS lowered, and who needs a bigger card.
test('Two weeks of video: counts, the units behind each, and Copy for mHelp for a bigger card', async ({page}, info) => {
  const {app, state} = await mountFleet(page, false, {cameraStatus, advancingClock: true});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  const GB = 1024, lowered = new Date(T - 30 * 60000).toISOString();
  const keepCams = () => {
    const out = cameras().map(x => ({...x, daysHeld: x.placement === 'FIELD' ? 20 : null}));
    let n = 5000;
    const add = (unit, c, extra) => out.push({...cam(unit, c, 'green', '24 h recorded', 86400), id: ++n, daysHeld: 20, ...extra});
    add('HELIOS 005', 1, {daysHeld: 4.2, totalMb: 118 * GB, freeMb: 17 * GB});
    for (const c of [1, 2, 3, 4]) add('SOLARSPOTTER 053', c, {daysHeld: 6, totalMb: 118 * GB, freeMb: 16 * GB});
    for (const c of [1, 2, 3, 4]) add('SPOTTER 274', c, {recorder: true, daysHeld: 6.1, totalMb: 1900 * GB, freeMb: null, loweredAt: lowered});
    for (const c of [1, 2]) add('SOLARSPOTTER 044', c, {daysHeld: 8, loweredAt: lowered});
    add('SPOTTER 261', 1, {recorder: true, daysHeld: 5, totalMb: 1900 * GB, freeMb: null});
    for (const x of out) if (x.unit === 'SPOTTER 202') Object.assign(x, {daysHeld: 3, freeMb: 150 * GB});
    return out;
  };
  await page.route(/\/functions\/v1\/cos-sd-check(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    return route.fulfill({status: 200, headers: cors, json: {day: DAY, checkedAt: new Date(T - 2 * 3600e3).toISOString(), mailed: true,
      counts: {red: 7, offline: 2, login: 5, amber: 21, green: 281, grey: 11, notChecked: 0, underWeek: 0}, cameras: keepCams(), followups: true, scheduled: [], schedule: null, cards: null}});
  });
  await page.clock.fastForward(15 * 60000 + 5000);
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabSd').hidden), {timeout: 15000}).toBe(true);
  await inBoard(host, root => root.getElementById('tabSd').click());
  await expect.poll(() => inBoard(host, root => !!root.querySelector('#sdBody .sdkeep'))).toBe(true);
  expect(await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdkeeptile')].map(b => b.querySelector('span').textContent + ' ' + b.querySelector('b').textContent)))
    .toEqual(['Needs a bigger card 5', 'COS can still lower 1', 'Lowered, climbing to 14 days 6', 'Still filling the card 5', '14 days or more 311']);
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdkeepsub').textContent)).toMatch(/^311 of 328 measured field devices keep 14 days or more\. The ones COS lowered should show 14 days by about /);
  // opens on the units that need a tech, each camera with its days and card
  expect(await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdkeepunit')].map(u => u.querySelector('.sdkhead b').textContent))).toEqual(['HELIOS 005', 'SOLARSPOTTER 053']);
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdkeepunit li').textContent)).toBe('Cam 1 keeps 4.2 days on a 118 GB card');
  await host.evaluate(el => { const w = el.ownerDocument.defaultView; w.__copied = null;
    Object.defineProperty(w.navigator, 'clipboard', {configurable: true, value: {writeText: t => { w.__copied = t; return Promise.resolve(); }}}); });
  await inBoard(host, root => root.querySelectorAll('#sdBody .sdkeepunit .sdcopy')[1].click());
  await expect.poll(() => host.evaluate(el => el.ownerDocument.defaultView.__copied)).toContain('Bigger SD card visit: SOLARSPOTTER 053');
  const text = await host.evaluate(el => el.ownerDocument.defaultView.__copied);
  expect(text).toContain('Bring: 4 x 512 GB microSD cards.');
  expect(text).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b/);
  expect(await inBoard(host, root => { const b = root.getElementById('sdBody'); return [...b.querySelectorAll('.sdkeep,.sdkeeptile,.sdkeepunit,.sdcopy')].every(e => e.getBoundingClientRect().right <= b.getBoundingClientRect().right + 1); })).toBe(true);
  const shot = name => process.env.SHOT_DIR ? page.screenshot({path: process.env.SHOT_DIR + '/' + info.project.name + '-' + name + '.png'}) : null;
  await inBoard(host, root => root.querySelector('#sdBody .sdkeep').scrollIntoView({block: 'start'}));
  await shot('keep-1-card');
  // the lowered ones say when COS lowered them and when they should get there
  await inBoard(host, root => root.querySelector('#sdBody .sdkeeptile.k-climbing').click());
  expect(await inBoard(host, root => [...root.querySelectorAll('#sdBody .sdkeepunit .sdkhead b')].map(b => b.textContent))).toEqual(['SOLARSPOTTER 044', 'SPOTTER 274']);
  expect(await inBoard(host, root => root.querySelector('#sdBody .sdkeepunit .sdknext').textContent)).toMatch(/^COS lowered its data on .+\. It should show 14 days by about .+\.$/);
  expect(await inBoard(host, root => root.querySelectorAll('#sdBody .sdkeepunit .sdcopy').length)).toBe(0);
  await inBoard(host, root => root.querySelector('#sdBody .sdkeep').scrollIntoView({block: 'start'}));
  await shot('keep-2-climbing');
  expect(state.errors).toEqual([]);
});
