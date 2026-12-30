import {test, expect} from '@playwright/test';
import {mountFleet, fresh, now} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

/* James (24 Dec 2026): "i want the nvr units to show all 4 cameras like the other do on cos in the camera card when opend
   up." A recorder is one device in COS; its card shows the four cameras behind it. Phone and desktop (the config's
   projects). Synthetic units, addresses and drawn pictures only; mountFleet blocks every other request. */
const storage = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/';
const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,GET,OPTIONS'};
const inBoard = (host, fn, input) => host.evaluate((el, [src, arg]) => (0, eval)('(' + src + ')')(el.cosBoardRoot, arg), [fn.toString(), input]);
const secs = iso => Math.floor(Date.parse(iso) / 1000);
const old = new Date(Date.parse(fresh) - 5 * 3600000).toISOString();
const base = {placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN', unknown: 0, down: [], offline: 0,
  onlineInShop: false, publicIp: '203.0.113.12', observedAt: fresh, source: 'star4live'};
const nvrUnit = {...base, unit: 'SPOTTER 900', cameras: 1, online: 1, cameraList: [{name: 'SPOTTER 900 / NVR', status: 'online', atSite: true, port: 1900, model: 'ALI-NR040F-1'}]};
const solarUnit = {...base, unit: 'SOLARSPOTTER 901', cameras: 4, online: 4,
  cameraList: [1, 2, 3, 4].map(n => ({name: 'SOLARSPOTTER 901 / Cam ' + n, status: 'online', atSite: true, port: 1300 + n * 100}))};
const wallRow = (id, unit, camera, at = fresh) => ({id, unit, camera, placement: 'FIELD', customer: 'Fixture yard', takenAt: at, triedAt: at, ok: true, error: null,
  url: storage + id + '.mp4?token=fixture', thumb: storage + 'thumbs/' + id + '-' + secs(at) + '.jpg?token=fixture'});
const nvrRow = (channel, extra = {}) => { const id = 1_000_000 + 125 * 100 + channel; return {...wallRow(id, 'SPOTTER 900', 'Camera ' + channel), recorder: 125, channel,
  url: storage + 'nvr/' + id + '.mp4?token=fixture', ...extra}; };

async function open(page, unit, {nvrs, status = 200} = {}) {
  await page.addInitScript(() => { try { localStorage.setItem('cos.fleetBoard.shown', '1'); } catch {} });
  const images = {}, asked = [], reads = [];
  const server = {nvrs, asked, reads};
  const installRoutes = async () => {
    await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
      const {action} = route.request().postDataJSON();
      return route.fulfill({headers: cors, json: action === 'read' ? {cameras: [wallRow(125, 'SPOTTER 900', 'SPOTTER 900 / NVR'),
        ...[1, 2, 3, 4].map(n => wallRow(200 + n, 'SOLARSPOTTER 901', 'SOLARSPOTTER 901 / Cam ' + n))]}
        : action === 'avigs' ? {avigs: []} : action === 'recons' ? {recons: []} : action === 'drops' ? {drops: []} : {ok: true, thumb: null}});
    });
    await page.route(/\/functions\/v1\/cos-nvr-pictures(\?|$)/, route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
      const body = route.request().postDataJSON();
      if (body.action === 'read') { reads.push(body); return route.fulfill({headers: cors, status, json: status === 200 ? {cameras: server.nvrs} : {error: 'Unavailable'}}); }
      asked.push(body);
      return route.fulfill({headers: cors, status: 502, json: {error: 'No picture: the recorder has no video from this camera.'}});
    });
    await page.route('**/storage/v1/object/sign/camera-wall/**', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
      const id = Number((/(\d+)(?:-\d+)?\.(?:jpg|mp4)$/.exec(new URL(route.request().url()).pathname) || [])[1]);
      const n = id === 125 ? 1 : id > 1_000_000 ? id % 100 : id - 200;
      return route.fulfill({headers: cors, contentType: 'image/jpeg', body: Buffer.from(images[n], 'base64')});
    });
  };
  // Drawn yards of different widths: the width proves which camera's picture is on screen.
  await page.goto('about:blank');
  Object.assign(images, await page.evaluate(() => Object.fromEntries([1, 2, 3, 4].map(n => {
    const c = document.createElement('canvas'), w = 600 + n * 40; c.width = w; c.height = w * 9 / 16; const x = c.getContext('2d'), H = c.height;
    x.fillStyle = ['#8fb7dd', '#c9b38f', '#7f93b8', '#a9c3a2'][n - 1]; x.fillRect(0, 0, w, H * .5);
    x.fillStyle = ['#7a7466', '#8b7f68', '#5f6a63', '#837a6c'][n - 1]; x.fillRect(0, H * .5, w, H);
    x.fillStyle = '#4b5563'; for (let i = 0; i < 9; i++) x.fillRect(i * w / 8, H * .4, 4, H * .16); x.fillRect(0, H * .43, w, 3);
    x.fillStyle = ['#c2410c', '#ca8a04', '#1d4ed8', '#15803d'][n - 1]; x.fillRect(w * (.12 + n * .12), H * .5, w * .26, H * .2);
    x.fillStyle = 'white'; x.font = 'bold 30px sans-serif'; x.fillText('SAMPLE  Camera ' + n, 18, 42);
    return [n, c.toDataURL('image/jpeg').split(',')[1]];
  }))));
  const report = {contract: 'COS_STAR_UNIT_STATUS_V1', units: [nvrUnit, solarUnit], counts: countUnits([nvrUnit, solarUnit]),
    feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
    handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live'};
  const {app, state} = await mountFleet(page, false, {hash: '#fleet-dashboard?unitLabel=' + encodeURIComponent(unit), cameraStatus: report, advancingClock: true, skipInitialFieldCount: true, installRoutes});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => !!root.querySelector('#unitPicture .pic-frame'))).toBe(true);
  return {host, state, server};
}
const tiles = host => inBoard(host, root => [...root.querySelectorAll('#unitPicture .pic-choice')].map(b => [b.title, b.querySelector('.pic-health').textContent, b.querySelector('img')?.naturalWidth || 0]));
const rows = host => inBoard(host, root => [...root.querySelectorAll('#cameraRows .cam')].map(r => [r.getAttribute('aria-label'), r.querySelector('.cst').textContent]));
const shot = async (page, host, info, name) => {
  await inBoard(host, root => root.querySelector('#unitPicture').scrollIntoView({block: 'start'}));
  await page.screenshot({path: info.outputPath(name + '.png')});
};

test('an NVR unit shows its four cameras, the same way a solar unit does', async ({page}, info) => {
  const {host, state, server} = await open(page, 'SPOTTER 900', {nvrs: [nvrRow(2), nvrRow(3), nvrRow(4)]});
  await expect.poll(() => tiles(host)).toEqual([['Camera 1', 'Current', 640], ['Camera 2', 'Current', 680], ['Camera 3', 'Current', 720], ['Camera 4', 'Current', 760]]);
  await expect.poll(() => rows(host)).toEqual([['SPOTTER 900 / NVR', 'Online'], ...[1, 2, 3, 4].map(n => ['Camera ' + n, 'Picture OK'])]);
  // every tile is big enough to tap and inside the card
  expect(await inBoard(host, root => [...root.querySelectorAll('#unitPicture .pic-choice')].every(b => { const r = b.getBoundingClientRect(), p = root.querySelector('#unitPicture').getBoundingClientRect(); return r.height >= 44 && r.left >= p.left - 1 && r.right <= p.right + 1; }))).toBe(true);
  await inBoard(host, root => root.querySelectorAll('#unitPicture .pic-choice')[2].click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#unitPicture .pic-frame img')?.naturalWidth)).toBe(720);
  await shot(page, host, info, 'nvr-card');
  await inBoard(host, root => root.querySelector('#cameraRows').scrollIntoView({block: 'start'}));
  await page.screenshot({path: info.outputPath('nvr-camera-list.png')});
  // the update button asks for the camera on screen, by recorder and channel
  await inBoard(host, root => root.querySelector('#unitPicture .pic-refresh').click());
  await expect.poll(() => server.asked).toEqual([{action: 'snap', recorder: 125, channel: 3}]);
  await expect.poll(() => tiles(host).then(t => t[2])).toEqual(['Camera 3', 'Failed', 720]);
  expect(state.errors).toEqual([]);
});

test('a camera that sends nothing, one with only an old picture and one never tried are each said plainly', async ({page}, info) => {
  const why = 'the recorder has no video from this camera';
  const {host, state} = await open(page, 'SPOTTER 900', {nvrs: [nvrRow(2, {ok: false, error: why, takenAt: old, triedAt: fresh, thumb: storage + 'thumbs/1012502-' + secs(old) + '.jpg?token=fixture'}),
    nvrRow(3, {ok: false, error: why, takenAt: null, triedAt: fresh, url: null, thumb: null}), nvrRow(4, {ok: false, takenAt: null, triedAt: null, url: null, thumb: null})]});
  await expect.poll(() => tiles(host)).toEqual([['Camera 1', 'Current', 640], ['Camera 2', 'Failed', 680], ['Camera 3', 'Failed', 0], ['Camera 4', 'Missing', 0]]);
  await expect.poll(() => rows(host)).toEqual([['SPOTTER 900 / NVR', 'Online'], ['Camera 1', 'Picture OK'], ['Camera 2', 'No new picture'], ['Camera 3', 'No new picture'], ['Camera 4', 'No picture yet']]);
  await inBoard(host, root => root.querySelectorAll('#unitPicture .pic-choice')[1].click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#unitPicture .pic-message').textContent)).toBe('Camera 2 has no new picture: ' + why + '. This is its last one.');
  expect(await inBoard(host, root => root.querySelector('#unitPicture .pic-time').textContent)).toContain('5 hr ago');
  await shot(page, host, info, 'nvr-card-camera-problem');
  expect(state.errors).toEqual([]);
});

test('a solar unit keeps the card it had', async ({page}, info) => {
  const {host, state} = await open(page, 'SOLARSPOTTER 901', {nvrs: [nvrRow(2), nvrRow(3), nvrRow(4)]});
  await expect.poll(() => tiles(host).then(t => t.map(x => x[2]))).toEqual([640, 680, 720, 760]);
  expect((await rows(host)).length).toBe(4);
  await inBoard(host, root => root.querySelectorAll('#unitPicture .pic-choice')[2].click());
  await expect.poll(() => inBoard(host, root => root.querySelector('#unitPicture .pic-frame img')?.naturalWidth)).toBe(720);
  await shot(page, host, info, 'solar-card');
  expect(state.errors).toEqual([]);
});
test('with the new function missing, the NVR card is the one it was', async ({page}) => {
  const {host, server, state} = await open(page, 'SPOTTER 900', {status: 404});
  await expect.poll(() => server.reads.length).toBeGreaterThan(0);
  await expect.poll(() => inBoard(host, root => root.querySelector('#unitPicture .pic-frame img')?.naturalWidth)).toBe(640);
  expect(await tiles(host)).toEqual([]);
  expect(await rows(host)).toEqual([['SPOTTER 900 / NVR', 'Online']]);
  expect(state.errors).toEqual([]);
});

// Sites tab (James, 29 Dec 2026: "Also shows in these NVR cameras, 1 of 1 when there is 4 cameras"): a recorder unit's line
// says it is a recorder with four cameras, and its pictures read Cam 1 to Cam 4 in order (camera 1 is the recorder's own).
test('the Sites tab calls a recorder a recorder with its four cameras, numbered 1 to 4', async ({page}) => {
  const {host, state} = await open(page, 'SPOTTER 900', {nvrs: [nvrRow(3), nvrRow(2), nvrRow(4)]});
  await expect.poll(() => tiles(host)).toHaveLength(4);
  await inBoard(host, root => root.querySelector('#panel .close, #panel [aria-label="Close"]')?.click());
  await inBoard(host, root => root.getElementById('tabSites').click());
  await inBoard(host, root => [...root.querySelectorAll('#siteChips .chip')].find(chip => chip.textContent.startsWith('All sites')).click());
  const unitRow = () => inBoard(host, root => { const u = [...root.querySelectorAll('#siteList .siteu')].find(b => b.querySelector('.sun b').textContent === 'Spotter 900');
    return u ? {line: u.querySelector('.sun small').textContent, cams: [...u.querySelectorAll('.sitepic .sitecam')].map(b => b.textContent)} : null; });
  await expect.poll(unitRow).toEqual({line: expect.stringContaining('recorder answering · 4 cameras on it'), cams: ['Cam 1', 'Cam 2', 'Cam 3', 'Cam 4']});
  expect((await unitRow()).line).not.toContain('1 of 1');
  // a unit with four cameras of its own keeps its count
  expect(await inBoard(host, root => [...root.querySelectorAll('#siteList .siteu')].find(b => b.querySelector('.sun b').textContent === 'Solar Spotter 901')?.querySelector('.sun small').textContent)).toContain('4 of 4 cameras answering');
  expect(state.errors).toEqual([]);
});

// James, 29 Dec 2026 ("A and b"): a recorder that answers while every camera behind it sends no video is Camera issues,
// not Up, and its card says to press Reset recorder; one camera still sending keeps it Up.
const deadRow = channel => nvrRow(channel, {ok: false, error: 'this camera stopped sending video', takenAt: old, triedAt: fresh});
const siteRow = host => inBoard(host, root => { const u = [...root.querySelectorAll('#siteList .siteu')].find(b => b.querySelector('.sun b').textContent === 'Spotter 900');
  return u ? {cls: u.className, line: u.querySelector('.sun small').textContent} : null; });
async function toSites(host) {
  await inBoard(host, root => root.querySelector('#panel .close, #panel [aria-label="Close"]')?.click());
  await inBoard(host, root => root.getElementById('tabSites').click());
  await inBoard(host, root => [...root.querySelectorAll('#siteChips .chip')].find(chip => chip.textContent.startsWith('All sites')).click());
}
test('a recorder whose cameras all send no video reads Camera issues and says to reset it', async ({page}) => {
  const {host, state} = await open(page, 'SPOTTER 900', {nvrs: [deadRow(2), deadRow(3), deadRow(4)]});
  await expect.poll(() => inBoard(host, root => root.getElementById('panel').textContent)).toContain('Press Reset recorder');
  await toSites(host);
  await expect.poll(() => siteRow(host)).toEqual({cls: expect.stringContaining('s-issues'), line: expect.stringContaining('recorder answering · its cameras send no video')});
  expect(state.errors).toEqual([]);
});
test('one camera still sending video keeps the recorder unit Up', async ({page}) => {
  const {host, state} = await open(page, 'SPOTTER 900', {nvrs: [deadRow(2), nvrRow(3), deadRow(4)]});
  await expect.poll(() => tiles(host)).toHaveLength(4);
  expect(await inBoard(host, root => root.getElementById('panel').textContent)).not.toContain('Press Reset recorder');
  await toSites(host);
  await expect.poll(() => siteRow(host)).toEqual({cls: expect.stringContaining('s-up'), line: expect.stringContaining('4 cameras on it')});
  expect(state.errors).toEqual([]);
});
