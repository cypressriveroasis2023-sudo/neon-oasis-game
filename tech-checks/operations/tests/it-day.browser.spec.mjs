// My day for IT (1 Jan 2027): the real built app on an IT sign-in, with made-up answers from the three servers it reads.
// Every name, unit and number is made up. With SHOT_DIR set it also saves pictures of the screen.
import {readFileSync} from 'node:fs';
import {test, expect} from '@playwright/test';
import {mountFleet, now} from './fleet-dashboard-fixtures.mjs';
import {sdReport} from './manager-home-fixtures.mjs';

const origin = 'http://127.0.0.1:4173';
const headers = {'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST,OPTIONS', 'access-control-allow-headers': 'authorization,content-type'};
const ago = h => new Date(now - h * 3600e3).toISOString();
const shop = () => ({
  takeIn: [
    {id: 'r1', what: 'Solar Spotter 059', from: 'Alonzo Parker', when: 'Mon 4:16 PM', days: 1, swap: 'Swapped in Solar Spotter 052', note: 'Cameras did not upgrade in the field', review: false},
    {id: 'r2', what: 'Sniper 322', from: 'Josh Mireles', when: 'Fri 2:51 PM', days: 4, swap: '', note: '', review: true},
  ],
  unsigned: [{what: 'Spotter 250', to: 'Alonzo Parker', when: '9:05 AM', days: 0, why: 'for the truck'}],
  differences: [{what: 'Sniper 329', to: 'Josh Mireles', when: 'Mon 10:12 AM'}],
  trucks: [{tech: 'Josh Mireles', type: 'Solar Spotter', why: 'the last one was used on a job', ready: 0}],
  shelf: [{family: 'Sniper', ready: 2}, {family: 'Spotter', ready: 1}, {family: 'Solar Spotter', ready: 0}, {family: 'Ranger', ready: 3}],
  shelfLow: [{family: 'Spotter', ready: 1, want: 2}],
  notReady: [],
  repairs: [],
  asks: [{id: 'a1', job: 'j1', text: 'Need a 72 inch pole and two clamps', tech: 'Alonzo Parker', site: 'Duke Rock Creek', ticket: '23102', when: '11:20 AM'}],
});
const job = (id, over = {}) => ({id, tech_id: 't1', tech: 'Fixture IT', title: 'Sniper 227: camera 2 is down', problem: 'Camera 2 has been down since Monday.', do_today: 'Check the PoE port. Swap the cable if it is loose.', unit: 'SNIPER 227',
  status: 'open', created_at: ago(30), closed_at: null, last: null, today: null, missed: false, carried: true, helpOpen: null, ...over});
const jobs = () => [job('j1'), job('j2', {title: 'Label the SIM drawer', problem: '', do_today: 'Label every card with its unit.', unit: '', missed: true, carried: true})];

function servers(state = {}) {
  Object.assign(state, {calls: [], shopStatus: 200, shop: shop(), jobs: jobs(), sd: sdReport(), ...state});
  return async page => {
    await page.route(/\/functions\/v1\/(cos-field-jobs|cos-work-desk|cos-sd-check)(\?.*)?$/, async route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
      const fn = new URL(route.request().url()).pathname.split('/').pop(), body = route.request().postDataJSON();
      state.calls.push(fn + ':' + body.action);
      if (fn === 'cos-field-jobs' && body.action === 'it_day') return route.fulfill(state.shopStatus === 200 ? {headers, json: {ok: true, day: '2026-10-06', name: 'Fixture IT', role: 'it', it: state.shop}} : {status: state.shopStatus, headers, json: {ok: false, error: 'no'}});
      if (fn === 'cos-work-desk' && body.action === 'jobs') return route.fulfill({headers, json: {ok: true, today: '2026-10-06', role: 'it', name: 'Fixture IT', jobs: state.jobs, techs: []}});
      // The daily schedule: undefined = the older server, which does not know the action.
      if (fn === 'cos-work-desk' && body.action === 'day') return route.fulfill(state.plan ? {headers, json: {ok: true, ...state.plan}} : {status: 400, headers, json: {ok: false, error: 'Unknown action.'}});
      if (fn === 'cos-work-desk' && body.action === 'day_tick') {
        state.ticks = [...(state.ticks ?? []), [body.id, body.done]];
        if (state.tickFails) return route.fulfill({status: 503, headers, json: {ok: false, error: 'That did not save. Try again.'}});
        state.plan.lines = state.plan.lines.map(l => l.id === body.id ? {...l, done: body.done, doneAt: body.done ? '9:02 AM' : ''} : l);
        return route.fulfill({headers, json: {ok: true}});
      }
      if (fn === 'cos-sd-check' && body.action === 'read') return route.fulfill({headers, json: state.sd});
      return route.fulfill({status: 403, headers, json: {ok: false, error: 'This sign-in cannot do that.'}});
    });
  };
}
const open = async (page, state = {}, hash = '#home') => {
  const mounted = await mountFleet(page, true, {hash, installRoutes: servers(state), skipInitialFieldCount: true});
  return {...mounted, day: mounted.app.getByRole('region', {name: 'My day', exact: true}), calls: state};
};
const phone = info => info.project.name.startsWith('mobile');

test('an IT sign-in opens My day: what to take in, send out and close out, each with one thing to do', async ({page}, info) => {
  const state = {};
  const {app, day} = await open(page, state);
  await expect(day).toBeVisible();
  await expect(day.getByRole('heading', {level: 1})).toHaveText(/^Good (morning|afternoon|evening), Fixture\.$/);
  await expect(day.getByRole('status').first()).toHaveText('10 things need you today. 3 are left over.');
  // The numbers are buttons; each is the count of its own group.
  const tiles = day.getByRole('group', {name: 'Show only'}).getByRole('button');
  await expect(tiles).toHaveText(['10All', '2Not closed', '2Take in', '3Send out', '2Cameras', '1From James'].map(t => new RegExp('^' + t.replace(/^(\d+)/, '$1\\s*') + '$')));
  // The groups, in the order he works them, each card with its one thing to do.
  await expect(day.locator('h2')).toHaveText(['Not closed out', 'Take in', 'Send out', 'Cameras COS could not fix', 'From James', 'Need something?', 'Shelf now', 'Good to know']);
  const card = id => day.locator('[data-card="' + id + '"]');
  await expect(card('in:r1')).toContainText('Solar Spotter 059 from Alonzo');
  await expect(card('in:r1')).toContainText('Alonzo wrote: "Cameras did not upgrade in the field"');
  await expect(card('in:r1')).toContainText('Do: Check it in: the six checks and a photo.');
  await expect(card('in:r2')).toContainText('Waiting 4 days');
  await expect(card('ask:a1')).toContainText('Alonzo needs equipment from the shop');
  await expect(card('truck:0')).toContainText('No Solar Spotter is ready on the shelf.');
  await expect(card('cam:SPOTTER 021')).toContainText('Send a tech to the recorder.');
  await expect(card('job:j2')).toContainText('No report sent');
  // The Fleet board is loaded behind it and not on the screen; the older page header is not drawn over My day.
  await expect(app.locator('.cos-fleet-dashboard')).toBeAttached();
  await expect(app.locator('.cos-fleet-dashboard')).toBeHidden();
  await expect(app.locator('.command-page-header')).toBeHidden();
  // It only read: one call to each server, and no other action.
  expect([...new Set(state.calls)].sort()).toEqual(['cos-field-jobs:it_day', 'cos-sd-check:read', 'cos-work-desk:day', 'cos-work-desk:jobs']);
  // Nothing runs past the side of the screen.
  expect(await page.locator('iframe').evaluate(el => el.contentDocument.documentElement.scrollWidth <= el.contentDocument.documentElement.clientWidth + 1)).toBe(true);
  if (process.env.SHOT_DIR) {
    await page.screenshot({path: `${process.env.SHOT_DIR}/it-day-${info.project.name}.png`});
    await page.locator('iframe').evaluate(el => el.contentWindow.scrollTo(0, 560));
    await page.screenshot({path: `${process.env.SHOT_DIR}/it-day-${info.project.name}-2.png`});
  }
});

test('a number shows only its group, and each button opens the tool that does the work', async ({page}) => {
  const {app, day} = await open(page);
  await page.evaluate(() => { window.got = []; addEventListener('message', e => { if (e.data?.type === 'COS_OPERATIONS_NAVIGATE') window.got.push(e.data.route); }); });
  await day.getByRole('button', {name: /Take in$/}).click();
  await expect(day.getByRole('button', {name: /Take in$/})).toHaveAttribute('aria-pressed', 'true');
  await expect(day.locator('.crg-main h2')).toHaveText(['Take in']);
  await expect(day.locator('.crg-main [data-card]')).toHaveCount(2);
  await day.getByRole('button', {name: /Cameras$/}).click();
  await expect(day.locator('.crg-main [data-card]')).toHaveCount(2);
  // Open unit goes to that unit on the Fleet board.
  await day.locator('[data-card="cam:SPOTTER 021"]').getByRole('button', {name: 'Open unit'}).click();
  await expect.poll(() => page.locator('iframe').evaluate(el => { const [route, query] = el.contentWindow.location.hash.split('?'); return route + ' ' + new URLSearchParams(query).get('unitLabel'); })).toBe('#fleet-dashboard SPOTTER 021');
  await expect(day).toHaveCount(0);
  // Back on My day, a check-in goes to Tech Check, where the check-in is done.
  await page.locator('iframe').evaluate(el => { el.contentWindow.location.hash = '#home'; });
  await expect(day).toBeVisible();
  await day.locator('[data-card="in:r1"]').getByRole('button', {name: 'Check it in'}).click();
  await expect.poll(() => page.evaluate(() => window.got)).toEqual(['it']);
});

test('Ask for a PO opens My work on its PO tab', async ({page}) => {
  const {day} = await open(page);
  await Promise.all([page.waitForURL(/\/my-work\.html\?tab=pos$/), day.getByRole('button', {name: 'Ask for a PO'}).click()]);
});

test('a list that cannot be read is named, and an older server simply shows the rest', async ({page}) => {
  const down = await open(page, {shopStatus: 503});
  await expect(down.day.getByRole('alert')).toHaveText('Could not read: What the shop has waiting (returns, handoffs, the shelf). Anything waiting there is not on this screen.');
  await expect(down.day.locator('[data-card="cam:SPOTTER 021"]')).toBeVisible();
  await expect(down.day.locator('[data-card^="in:"]')).toHaveCount(0);
  // A server that does not know the question yet (or a sign-in it is not for): no warning, and the jobs and cameras still show.
  const older = await open(page, {shopStatus: 403});
  await expect(older.day.locator('[data-card="job:j1"]')).toBeVisible();
  await expect(older.day.getByRole('alert')).toHaveCount(0);
  await expect(older.day.getByRole('heading', {name: 'Shelf now'})).toHaveCount(0);
});

test('My day is first in the IT menu and phone bar, and the Owner\u2019s Home is still the manager view', async ({page}, info) => {
  const {app, day} = await open(page, {}, '#fleet-dashboard');
  await expect(day).toHaveCount(0);
  if (phone(info)) {
    const bar = app.getByRole('navigation', {name: 'Mobile Operations navigation'}).getByRole('button');
    await expect(bar).toHaveText(['My day', 'Vision', 'Fleet', 'Boards', 'Tech Check', 'Power', 'More']);
    await bar.first().click();
    await expect(day).toBeVisible();
    await expect(bar.first()).toHaveAttribute('aria-current', 'page');
    // Seven buttons on one row, none cut off.
    const boxes = await bar.evaluateAll(list => list.map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top)]; }));
    expect(new Set(boxes.map(b => b[2])).size).toBe(1);
    expect(Math.min(...boxes.map(b => b[0]))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...boxes.map(b => b[1]))).toBeLessThanOrEqual(page.viewportSize().width);
  } else {
    const menu = app.getByRole('navigation', {name: 'COS Operations'}).getByRole('button');
    await expect(menu.first()).toHaveText('My day');
    await menu.first().click();
    await expect(day).toBeVisible();
    await expect(menu.first()).toHaveAttribute('aria-current', 'page');
    await expect(app.locator('.company-breadcrumb')).toHaveText('My day');
  }
  await expect.poll(() => page.locator('iframe').evaluate(el => el.contentWindow.location.hash)).toBe('#home');
  // The Owner's Home is the manager view, and has no My day.
  const owner = await mountFleet(page, false, {hash: '#home', installRoutes: servers({}), skipInitialFieldCount: true});
  await expect(owner.app.getByRole('region', {name: 'Home', exact: true})).toBeVisible();
  await expect(owner.app.getByRole('region', {name: 'My day', exact: true})).toHaveCount(0);
  await expect(owner.app.getByRole('button', {name: 'My day'})).toHaveCount(0);
});

const line = (id, title, over = {}) => ({id, title, detail: '', at: '', once: false, late: false, done: false, doneAt: '', ...over});
const plan = (kind, lines) => ({day: '2026-10-06', kind, lines});
const fits = page => page.locator('iframe').evaluate(el => el.contentDocument.documentElement.scrollWidth <= el.contentDocument.documentElement.clientWidth + 1);

test('his schedule is first on My day: one tap crosses a line off, one tap puts it back', async ({page}, info) => {
  const lines = process.env.SHOT_LINES ? JSON.parse(readFileSync(process.env.SHOT_LINES, 'utf8')).it : [line('p1', 'Check in returns', {at: '8:00 AM', done: true, doneAt: '8:11 AM'}), line('p2', 'Check both monitoring sites', {at: '9:00 AM', detail: 'Write down any site that is off.'}), line('p3', 'Close out the day', {at: '4:30 PM'})];
  const state = {plan: plan('it', lines)};
  const {day} = await open(page, state);
  const mine = day.getByRole('region', {name: 'My schedule today'}), n = lines.length, second = mine.getByRole('checkbox').nth(1);
  await expect(mine.getByRole('checkbox')).toHaveCount(n);
  await expect(mine).toContainText('1 of ' + n);
  await expect(day.locator('h2').first()).toHaveText('My schedule today');
  await expect(day.locator('h2').nth(1)).toHaveText('Not closed out');
  expect(await fits(page)).toBe(true);
  if (process.env.SHOT_DIR) {
    await mine.scrollIntoViewIfNeeded(); await page.screenshot({path: `${process.env.SHOT_DIR}/plan-victor-${info.project.name}.png`});
  }
  await second.click();
  await expect(second).toBeChecked();
  await expect(mine).toContainText('2 of ' + n);
  await expect.poll(() => state.ticks).toEqual([[lines[1].id, true]]);
  await expect(second).toBeEnabled();
  await second.click();
  await expect(second).not.toBeChecked();
  await expect.poll(() => state.ticks.length).toBe(2);
  // A cross that did not save goes back and says so.
  state.tickFails = true;
  await expect(second).toBeEnabled();
  await second.click();
  await expect(day.getByRole('alert')).toContainText('did not save');
  await expect(second).not.toBeChecked();
});

test('a shop tech sees his own list and what James gave him, not the returns, shelf and cameras', async ({page}, info) => {
  const lines = process.env.SHOT_LINES ? JSON.parse(readFileSync(process.env.SHOT_LINES, 'utf8')).shop : [line('s1', 'Wire two stands', {late: true, once: true, detail: 'The two by the door.'}), line('s2', 'Sweep the shop', {at: '4:00 PM'})];
  const state = {plan: plan('shop', lines), jobs: []};
  const {day} = await open(page, state);
  const mine = day.getByRole('region', {name: 'My schedule today'});
  await expect(mine.getByRole('checkbox')).toHaveCount(lines.length);
  await expect(mine).toContainText('Left over');
  for (const gone of ['Take in', 'Send out', 'Cameras COS could not fix', 'Shelf now']) await expect(day.locator('h2').filter({hasText: gone})).toHaveCount(0);
  await expect(day.locator('h2').filter({hasText: 'Need something?'})).toBeVisible();
  expect(await fits(page)).toBe(true);
  if (process.env.SHOT_DIR) await page.screenshot({path: `${process.env.SHOT_DIR}/plan-teddy-${info.project.name}.png`});
});
