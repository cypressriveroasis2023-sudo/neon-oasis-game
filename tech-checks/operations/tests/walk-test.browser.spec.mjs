// The camera walk test (1 Jan 2027): the tech's real page and script, and the Owner's Home and result screen, over the
// function's own rules (cos-walk-test/walk.ts) and a made-up world. No real unit, camera, site or person; nothing leaves the test.
import {test, expect} from '@playwright/test';
import {readFileSync, mkdirSync} from 'node:fs';
import {mountHome} from './manager-home-fixtures.mjs';
import {world, TECH, OWNER, NIGHT, NOON} from '../../supabase/functions/cos-walk-test/fake_world.mjs';
const origin = 'http://127.0.0.1:4173', SHOTS = process.env.SHOT_DIR || '', PIC = readFileSync(new URL('./fixtures/site-pic.jpg', import.meta.url)), CLIP = readFileSync(new URL('./fixtures/wall-one-frame.mp4', import.meta.url));
const asset = name => readFileSync(new URL('../../' + name, import.meta.url));
const shot = async (page, name, info) => { if (!SHOTS) return; mkdirSync(SHOTS, {recursive: true}); await page.screenshot({path: `${SHOTS}/${name}-${info.project.name}.png`}); };

async function mount(page, {at = NIGHT, w = world()} = {}) {
  const s = {w, now: at, errors: [], held: null};
  page.on('pageerror', e => s.errors.push(e.message));
  await page.route('**/*', async route => {
    const q = route.request(), url = new URL(q.url()), headers = {'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST,GET,OPTIONS', 'access-control-allow-headers': 'authorization,content-type'};
    if (url.origin === origin && /^\/tc\/walk-test\.(html|js)$/.test(url.pathname)) return route.fulfill({contentType: url.pathname.endsWith('js') ? 'application/javascript' : 'text/html', body: asset(url.pathname.slice(4))});
    if (url.pathname.endsWith('/cos-wordmark.webp')) return route.fulfill({contentType: 'image/webp', body: asset('operations/public/resources/cos-wordmark.webp')});
    if (url.hostname === 'cdn.jsdelivr.net') return route.fulfill({contentType: 'application/javascript', body: "window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}})};"});
    if (url.hostname === 'pics.test') return route.fulfill({headers, contentType: url.pathname.endsWith('mp4') ? 'video/mp4' : 'image/jpeg', body: url.pathname.endsWith('mp4') ? CLIP : PIC});
    if (q.method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    if (url.pathname.endsWith('/functions/v1/cos-field-view')) return route.fulfill({headers, json: {ok: true, units: [{unit: 'SPOTTER 900', customer: 'Fixture Builders', placement: 'FIELD', cameras: 2}, {unit: 'HELIOS 901', customer: 'Other Yard', placement: 'SHOP', cameras: 3}]}});
    if (!url.pathname.endsWith('/functions/v1/cos-walk-test')) return route.abort('blockedbyclient');
    const b = q.postDataJSON(); if (b.action === 'here' && s.held) await s.held;
    const r = await w.call(TECH, b, s.now += 30000);
    return route.fulfill({status: r.status, headers, json: r.body});
  });
  await page.goto(origin + '/tc/walk-test.html');
  await expect(page.getByRole('heading', {name: 'Camera test'})).toBeVisible();
  return s;
}
const begin = async page => { await page.getByLabel('Find a unit').fill('900'); await page.locator('[data-unit="SPOTTER 900"]').click(); await expect(page.getByText('CAMERA 1 OF 2')).toBeVisible(); };
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

test('a tech tests each camera: stand there, live picture, yes or no, and it cannot be sent until every one is done', async ({page}, info) => {
  const s = await mount(page); await shot(page, 'walk-1-start', info); await begin(page);
  await expect(page.getByText('Do not leave the site. 2 cameras are not tested.')).toBeVisible();
  await expect(page.getByText('This site is armed now.')).toBeVisible();
  expect(await fits(page)).toBe(true); await shot(page, 'walk-2-here', info);
  let free; s.held = new Promise(r => { free = r; });
  await page.getByRole('button', {name: 'I\u2019m here'}).click();
  await expect(page.getByText('Stay where you are.')).toBeVisible();
  free(); s.held = null;
  await expect(page.getByRole('img', {name: 'Live picture from Spotter 900_1'})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Do you see yourself?'})).toBeVisible();
  expect(await fits(page)).toBe(true); await shot(page, 'walk-3-picture', info);
  s.w.alarms.push({ref: 'A-1', at: new Date(s.now).toISOString(), camera: '900 - Camera 1'});
  await page.getByRole('button', {name: 'Yes', exact: true}).click();
  await expect(page.getByText('CAMERA 2 OF 2')).toBeVisible();
  // The second one is a one-frame clip, as the Spotters send; he is not in it, so it is not good.
  s.w.pic = () => ({ok: true, url: 'https://pics.test/one.mp4', video: true});
  await page.getByRole('button', {name: 'I\u2019m here'}).click();
  await expect(page.getByRole('img', {name: 'Live picture from Spotter 900_2'})).toBeVisible();
  await page.getByRole('button', {name: 'No', exact: true}).click();
  await expect(page.getByText('You were not in the picture.')).toBeVisible();
  await page.getByRole('button', {name: 'See all cameras'}).click();
  await expect(page.locator('[data-cam="c1"]')).toContainText('You were in the picture');
  await expect(page.locator('[data-cam="c2"]')).toHaveClass(/bad/);
  expect(await fits(page)).toBe(true); await shot(page, 'walk-4-all', info);
  await page.getByLabel('Anything James should know?').fill('Camera 2 needs a tilt');
  await page.getByRole('button', {name: 'Send to James'}).click();
  await expect(page.getByRole('heading', {name: 'Sent to James'})).toBeVisible();
  await expect(page.getByText('1 of 2')).toBeVisible();
  await expect(page.locator('[data-cam="c1"]')).toContainText('Alarm came in at');
  const saved = [...s.w.photos.values()]; expect(saved.length).toBe(2); expect(saved.every(p => p.jpeg[0] === 0xff && p.jpeg.length > 1000)).toBe(true);
  expect(s.errors).toEqual([]);
});

test('a camera that does not answer stays red, and skipping it takes a reason', async ({page}) => {
  const s = await mount(page, {at: NOON}); await begin(page);
  await expect(page.getByText('This site is not armed now')).toBeVisible();
  s.w.pic = () => ({ok: false, why: 'The camera did not answer. Check its power and the router.'});
  await page.getByRole('button', {name: 'I\u2019m here'}).click();
  await expect(page.getByText('The camera did not answer.')).toBeVisible();
  await expect(page.getByRole('button', {name: 'I\u2019m here. Take it again'})).toBeVisible();
  await page.getByRole('button', {name: '\u2039 All cameras'}).click();
  await expect(page.getByRole('button', {name: 'Send to James'})).toBeDisabled();
  await page.locator('[data-cam="c1"]').click();
  await page.getByRole('button', {name: 'I can\u2019t test this one'}).click();
  const sheet = page.getByRole('dialog'); await sheet.getByRole('button', {name: 'Save and go on'}).click();
  await expect(page.locator('#msg')).toHaveText('Pick a reason.');
  await sheet.getByRole('button', {name: 'Camera is broken'}).click(); await sheet.getByLabel('What do you see?').fill('No lights on it'); await sheet.getByRole('button', {name: 'Save and go on'}).click();
  await expect(page.getByText('CAMERA 2 OF 2')).toBeVisible();
  // Closed and opened again: the test is still there.
  await page.reload(); await expect(page.locator('[data-test]')).toContainText('1 of 2 cameras left');
  expect(s.errors).toEqual([]);
});

test('the result comes to the Owner\u2019s Home with the pictures, and goes away once he looked', async ({page}, info) => {
  const w = world(), id = (await w.call(TECH, {action: 'start', unit: 'SPOTTER 900'})).body.test.id, jpeg = PIC.toString('base64');
  for (const [cam, yes] of [['c1', true], ['c2', false]]) { await w.call(TECH, {action: 'here', id, cam}, w.now + 60000); await w.call(TECH, {action: 'seen', id, cam, yes, jpeg}, w.now + 60000); }
  await w.call(TECH, {action: 'finish', id, note: 'Camera 2 needs a tilt'}, w.now + 20 * 60000);
  const {frame} = await mountHome(page, {walkTests: b => w.call(OWNER, b, w.now + 1000)});
  const card = frame.locator('[data-card="walk:' + id + '"]');
  await expect(card).toBeVisible({timeout: 20000});
  await expect(card.locator('h3')).toHaveText('Camera test: SPOTTER 900');
  await expect(card).toContainText('1 of 2 cameras good, 1 did not show the tech, no alarm from 2.');
  await card.scrollIntoViewIfNeeded(); await shot(page, 'walk-5-home', info);
  await card.getByRole('button', {name: 'See the pictures'}).click();
  const box = frame.getByRole('dialog', {name: 'Camera test result'});
  await expect(box.locator('.fjr-pic img')).toHaveCount(2); await expect(box).toContainText('Camera 2 needs a tilt'); await shot(page, 'walk-6-result', info);
  await box.getByRole('button', {name: 'I looked at it'}).click();
  await expect(box).toHaveCount(0); await expect(card).toHaveCount(0);
  expect(w.rows.get(id).status).toBe('looked');
});
