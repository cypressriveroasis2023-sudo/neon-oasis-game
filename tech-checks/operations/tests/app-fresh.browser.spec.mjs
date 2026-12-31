import {test, expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
// James, 28 Dec 2026: Victor's phone, open since the morning, never showed the shelf that went live at 1 PM.
const origin = 'http://127.0.0.1:4173', file = new URL('../../app-fresh.js', import.meta.url);
const html = v => '<!doctype html><html><body><p>COS</p><script type="module" src="./start-here/host.js?v=' + v + '"></script></body></html>';
async function mount(page, published) {
  await page.route('**/*', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/tech-checks/') return route.fulfill({contentType: 'text/html', body: html('morning')});
    if (path === '/tech-checks/index.html') return published() ? route.fulfill({contentType: 'text/html', body: html(published())}) : route.abort();
    if (path === '/tech-checks/app-fresh.js') return route.fulfill({contentType: 'text/javascript', body: await readFile(file, 'utf8')});
    return route.fulfill({contentType: 'text/javascript', body: ''});
  });
  await page.goto(origin + '/tech-checks/');
  return () => page.evaluate(async () => { let n = 0; const m = await import('/tech-checks/app-fresh.js'); await m.check(() => { n++; }); return n; });
}
test('an old page loads the new version once; the newest page, no signal, and half-done work are left alone', async ({page}) => {
  let now = 'morning'; const check = await mount(page, () => now);
  expect(await check()).toBe(0);
  now = ''; expect(await check()).toBe(0);
  now = 'shelf';
  await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<dialog id="d">Shelf</dialog>'); d.showModal(); }); expect(await check()).toBe(0);
  await page.evaluate(() => { d.remove(); document.body.insertAdjacentHTML('beforeend', '<input id="i"><input id="h" hidden value="1">'); h.value = '2'; i.value = '322'; }); expect(await check()).toBe(0);
  await page.evaluate(() => { i.value = ''; }); expect(await check()).toBe(1);
  expect(await check()).toBe(0); // the same version is never loaded twice in a row
  now = 'evening'; expect(await check()).toBe(1);
});
// James, 30 Dec 2026: "it refreshes the entire site sometimes and kicks me out of where i was".
test('back after a short break it offers the new version and never loads it by itself', async ({page}) => {
  await page.clock.install(); let loads = 0, now = 'morning'; await mount(page, () => now); now = 'shelf';
  await page.addScriptTag({type: 'module', url: '/tech-checks/app-fresh.js'}); page.on('load', () => { loads++; });
  const see = state => page.evaluate(s => { Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => s}); document.dispatchEvent(new Event('visibilitychange')); }, state);
  await see('hidden'); await page.clock.runFor(20000); await see('visible'); await page.waitForTimeout(300); expect(loads).toBe(0);
  await expect(page.locator('#cosFreshBar')).toHaveCount(0);
  await see('hidden'); await page.clock.runFor(70000); await see('visible');
  await expect(page.locator('#cosFreshBar')).toContainText('A new version of COS is ready');
  await page.waitForTimeout(300); expect(loads).toBe(0);
  await page.getByRole('button', {name: 'Update later'}).click(); await expect(page.locator('#cosFreshBar')).toHaveCount(0);
  await see('hidden'); await page.clock.runFor(70000); await see('visible'); await page.waitForTimeout(300);
  await expect(page.locator('#cosFreshBar')).toHaveCount(0); // Later is not asked again for the same version
  now = 'evening'; await see('hidden'); await page.clock.runFor(70000); await see('visible');
  await page.getByRole('button', {name: 'Update now'}).click(); await expect.poll(() => loads).toBe(1);
});
test('a page left alone for hours loads the new version by itself', async ({page}) => {
  await page.clock.install(); let loads = 0, now = 'morning'; await mount(page, () => now); now = 'shelf';
  await page.addScriptTag({type: 'module', url: '/tech-checks/app-fresh.js'}); page.on('load', () => { loads++; });
  const see = state => page.evaluate(s => { Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => s}); document.dispatchEvent(new Event('visibilitychange')); }, state);
  await see('hidden'); await page.clock.runFor(3 * 3600000 + 1000); await see('visible'); await expect.poll(() => loads).toBe(1);
});
test('the real page names its files the way this reads them', async () => {
  globalThis.document ??= undefined; const {older} = await import(file.href), page = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
  const all = [...page.matchAll(/src="(\.\/[^"]+)"/g)].map(m => m[1]);
  expect(older(page, all)).toBe(false); expect(older(page, all.filter(s => !s.includes('start-here/host.js')))).toBe(true);
});
