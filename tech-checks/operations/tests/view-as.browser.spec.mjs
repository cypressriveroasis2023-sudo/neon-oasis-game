import {test, expect} from '@playwright/test';
import {existsSync} from 'node:fs';
import {resolve, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));

// View as IT / Service (James, 23 Dec 2026). The manager's own page lays the real Tech Check page over itself in a
// frame per role; each frame keeps its own sign-in. Here the framed page is a small stand-in that loads the real
// view-as/session.js, and the page around it loads the real view-as/host.js.
const origin = 'http://127.0.0.1:4173';
const framed = `<!doctype html><html><body><p id="who"></p>
<script>window.supabase = Object.defineProperty({other: 1}, 'createClient', {enumerable: true, get: () => (url, key, options) => ({url, key, options})});</script>
<script src="/tech-checks/view-as/session.js"></script>
<script>
  window.client = supabase.createClient('u', 'k', {auth: {persistSession: true}});
  window.fx = {profile: null, refreshed: 0};
  window.TechCheckContext = {getProfile: () => fx.profile, getSession: () => fx.profile ? {user: {id: fx.profile.user_id}} : null, refresh: () => { fx.refreshed++; }};
</script></body></html>`;
const child = `<!doctype html><html><body><script>
  window.got = [];
  addEventListener('message', event => { if (event.source === parent) got.push(event.data); });
  window.ask = role => parent.postMessage({type: 'COS_VIEW_AS_OPEN', role}, location.origin);
</script></body></html>`;
const host = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>
<div id="appView"><button id="here">Tech Check</button><iframe id="cos" src="/view-as-child.html" style="width:200px;height:80px"></iframe></div>
<script>
  window.fx = {role: 'owner', refreshed: 0};
  window.TechCheckContext = {getRole: () => fx.role, getEffectiveRole: () => fx.role, getSession: () => ({user: {id: 'me'}}),
    getProfile: () => ({user_id: 'me', role: fx.role, active: true, archived_at: null}), refresh: () => { fx.refreshed++; }};
</script><script type="module" src="/tech-checks/view-as/host.js"></script></body></html>`;

async function mount(page) {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/view-as-host.html') return route.fulfill({contentType: 'text/html', body: host});
    if (url.pathname === '/view-as-child.html') return route.fulfill({contentType: 'text/html', body: child});
    if (url.pathname === '/tech-checks/index.html') return route.fulfill({contentType: 'text/html', body: framed});
    const path = resolve(repo, '.' + decodeURIComponent(url.pathname));
    if (path.startsWith(repo + '/tech-checks/view-as/') && existsSync(path)) return route.fulfill({path, contentType: {'.js': 'text/javascript', '.css': 'text/css'}[extname(path)]});
    return route.abort();
  });
  await page.goto('/view-as-host.html');
  const cos = page.frame({url: /view-as-child/});
  return {errors, cos, ask: role => cos.evaluate(r => window.ask(r), role), got: () => cos.evaluate(() => window.got)};
}
const inside = (page, role) => page.frame({url: new RegExp('index\\.html\\?viewas=' + role + '$')});
const panel = page => page.locator('.cos-view-as');
const line = page => page.locator('.cos-view-as-line');

test('the framed Tech Check keeps its own sign-in, and only when it is a view-as frame', async ({page}) => {
  const {ask, errors} = await mount(page);
  await ask('it');
  await expect(panel(page)).toBeVisible();
  await expect.poll(() => inside(page, 'it')?.evaluate(() => [window.client.options.auth, window.COS_VIEW_AS, typeof Notification, window.supabase.other])).toEqual([{persistSession: true, storageKey: 'cos-view-as-it'}, 'it', 'undefined', 1]);
  // The same page opened on its own (not in a frame), or with any other word, is the ordinary page.
  for (const address of ['/tech-checks/index.html?viewas=it', '/tech-checks/index.html?viewas=owner']) {
    const alone = await page.context().newPage();
    await alone.route('**/tech-checks/index.html*', route => route.fulfill({contentType: 'text/html', body: framed}));
    await alone.route('**/tech-checks/view-as/session.js', route => route.fulfill({path: resolve(repo, 'tech-checks/view-as/session.js'), contentType: 'text/javascript'}));
    await alone.goto(address);
    expect(await alone.evaluate(() => [window.client.options, window.COS_VIEW_AS ?? null, typeof Notification])).toEqual([{auth: {persistSession: true}}, null, 'function']);
    await alone.close();
  }
  expect(errors).toEqual([]);
});

test('the manager opens Tech Check as IT, goes across to Service and back, and returns to himself', async ({page}) => {
  const {ask, got, errors} = await mount(page);
  await page.locator('#here').focus();
  await ask('it');
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toHaveAttribute('aria-label', 'Tech Check as IT');
  await expect.poll(got).toEqual([{type: 'COS_VIEW_AS_OPENED', role: 'it', ok: true}]);
  await expect(page.getByRole('button', {name: 'IT', exact: true})).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', {name: 'IT', exact: true})).toBeFocused();
  // Nobody is signed in to that frame yet: the bar says what to do, and the frame shows the page's own sign-in.
  await expect(line(page)).toHaveText('Sign in below with the Test IT login. You do this once on this device.');
  await inside(page, 'it').evaluate(() => { fx.profile = {user_id: 't1', role: 'it', full_name: 'Test IT'}; });
  await expect(line(page)).toHaveText('Signed in as Test IT. This is the real IT Tech Check: what you do is saved, on real shop units.');
  await expect(line(page)).toHaveAttribute('data-tone', 'ok');

  // Across to Service: a second frame, and the IT one is kept as it was.
  await page.getByRole('button', {name: 'Service', exact: true}).click();
  await expect(panel(page).locator('iframe')).toHaveCount(2);
  await expect(panel(page).locator('iframe[title="Tech Check as IT"]')).toBeHidden();
  await expect(panel(page).locator('iframe[title="Tech Check as Service"]')).toBeVisible();
  expect(await inside(page, 'service').evaluate(() => window.client.options.auth.storageKey)).toBe('cos-view-as-service');
  // A real tech's login in the frame is called out; so is a login of the wrong kind.
  await inside(page, 'service').evaluate(() => { fx.profile = {user_id: 's9', role: 'service', full_name: 'Josh Fixture'}; });
  await expect(line(page)).toHaveText('This is Josh Fixture’s own login. Anything you do here is saved as their work.');
  await expect(line(page)).toHaveAttribute('data-tone', 'bad');
  await inside(page, 'service').evaluate(() => { fx.profile = {user_id: 't1', role: 'it', full_name: 'Test IT'}; });
  await expect(line(page)).toHaveText('Test IT is not a Service login. Sign out below, then sign in with the Test Service login.');
  // Back to IT: the same frame, read again so what Service just did is on its screen.
  await page.getByRole('button', {name: 'IT', exact: true}).click();
  await expect(panel(page).locator('iframe')).toHaveCount(2);
  expect(await inside(page, 'it').evaluate(() => fx.refreshed)).toBe(1);

  // Back to me: the manager's page underneath reads again, the asking page is told, the cursor goes back.
  await page.getByRole('button', {name: 'Back to me'}).click();
  await expect(panel(page)).toBeHidden();
  await expect(page.locator('#here')).toBeFocused();
  expect(await page.evaluate(() => fx.refreshed)).toBe(1);
  await expect.poll(async () => (await got()).at(-1)).toEqual({type: 'COS_VIEW_AS_CLOSED'});
  // Opening again is instant: the frames are still there. Escape closes too.
  await ask('service');
  await expect(panel(page).locator('iframe')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  expect(errors).toEqual([]);
});

test('only the signed-in Owner gets the view, and it leaves when the Owner does', async ({page}) => {
  const {ask, got} = await mount(page);
  await page.evaluate(() => { fx.role = 'it'; });
  await ask('service');
  await expect.poll(got).toEqual([{type: 'COS_VIEW_AS_OPENED', role: 'service', ok: false}]);
  await expect(panel(page)).toHaveCount(0);
  await page.evaluate(() => { fx.role = 'owner'; });
  await ask('manager');
  await expect.poll(async () => (await got()).at(-1)).toEqual({type: 'COS_VIEW_AS_OPENED', role: 'manager', ok: false});
  await ask('it');
  await expect(panel(page)).toBeVisible();
  // A message that does not come from a page this page is showing is ignored.
  await page.evaluate(() => window.postMessage({type: 'COS_VIEW_AS_OPEN', role: 'service'}, location.origin));
  await page.waitForTimeout(200);
  await expect(panel(page).locator('iframe')).toHaveCount(1);
  await page.evaluate(() => { fx.role = 'service'; dispatchEvent(new Event('techcheck:view-changed')); });
  await expect(panel(page)).toBeHidden();
});

test('the bar fits a phone and its buttons are big enough to tap', async ({page}, info) => {
  const {ask} = await mount(page);
  await ask('it');
  await expect(panel(page)).toBeVisible();
  const boxes = await panel(page).locator('button').evaluateAll(buttons => buttons.map(b => { const r = b.getBoundingClientRect(); return {h: r.height, left: r.left, right: r.right}; }));
  const width = page.viewportSize().width;
  for (const box of boxes) { expect(box.h).toBeGreaterThanOrEqual(48); expect(box.left).toBeGreaterThanOrEqual(0); expect(box.right).toBeLessThanOrEqual(width); }
  const stage = await panel(page).locator('.cos-view-as-stage').boundingBox();
  expect(stage.width).toBe(width);
  expect(stage.height).toBeGreaterThan(page.viewportSize().height * 0.7);
  if (process.env.SH_SHOTS) await page.screenshot({path: process.env.SH_SHOTS + '/view-as-bar-' + info.project.name + '.png'});
});

// End to end with the real compiled COS app inside the real Tech Check page (the manager-view fixture):
// the switch on the manager's Tech Check asks, and the real view-as/host.js lays the tech page over it.
test('the switch on the manager\'s Tech Check opens the IT screens and comes back', async ({page}, info) => {
  const {mount: mountManager} = await import('./manager-view-fixtures.mjs');
  const {openWorkspace} = await import('./navigation-helper.mjs');
  const {frame} = await mountManager(page);
  await openWorkspace(frame, 'Tech Check');
  const group = frame.getByRole('group', {name: 'View Tech Check as'});
  await expect(group).toBeVisible();
  await expect(group.getByRole('button')).toHaveText(['Me', 'IT', 'Service']);
  await expect(group.getByRole('button', {name: 'Me'})).toHaveAttribute('aria-pressed', 'true');
  for (const box of await group.getByRole('button').evaluateAll(bs => bs.map(b => b.getBoundingClientRect().height))) expect(box).toBeGreaterThanOrEqual(48);
  if (process.env.SH_SHOTS) await page.screenshot({path: process.env.SH_SHOTS + '/manager-home-' + info.project.name + '.png', fullPage: true});

  // The Tech Check page around the app has not loaded the view yet (an older copy): the switch says so.
  await group.getByRole('button', {name: 'IT'}).click();
  await expect(group.getByRole('alert')).toHaveText('The IT view did not open. Close Tech Check, open it again, and try once more.');

  // With the view loaded, for the signed-in Owner, it opens over the page.
  await page.evaluate(() => { window.TechCheckContext = {...window.TechCheckContext, getProfile: () => ({user_id: fixture.subject, role: 'owner', active: true, archived_at: null})}; });
  await page.addScriptTag({type: 'module', url: '/tech-checks/view-as/host.js'});
  await group.getByRole('button', {name: 'Service'}).click();
  await expect(page.locator('.cos-view-as')).toBeVisible();
  await expect(page.locator('.cos-view-as')).toHaveAttribute('aria-label', 'Tech Check as Service');
  expect(await page.locator('.cos-view-as iframe').getAttribute('src')).toMatch(/\/tech-checks\/index\.html\?viewas=service$/);
  await expect(group.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', {name: 'Back to me'}).click();
  await expect(page.locator('.cos-view-as')).toBeHidden();
  await expect(group).toBeVisible();
});
