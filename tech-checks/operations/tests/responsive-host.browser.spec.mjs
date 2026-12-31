import { openWorkspace } from './navigation-helper.mjs';
import { primaryNav, expectApprovedAreas, openApprovedMore, dismissApprovedMore, openCheckManagement } from './approved-shell-acceptance.mjs';
import { test, expect } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, extname } from 'node:path';

const origin = 'http://127.0.0.1:4173';
const appPath = '/tech-checks/';
const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const edge = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-operations-pages';
// Use actual legacy render functions, not handwritten replacement cards. Only
// account/data side effects are stubbed; no real account or workflow is changed.
const legacySource = readFileSync(resolve(repo, 'tech-checks/app.js'), 'utf8');
const renderNames = new Set(['esc','ownerAppHeader','ownerAppEmpty','ownerGlobalSearchBarHtml','ownerDefaultTestTicket','ownerAppTestCenter','ownerAppAccounts']);
const legacyRenderers = [...renderNames].map(name => {
  const match=legacySource.match(new RegExp('^function '+name+'\\([^]*?^}', 'm'));
  if(!match)throw new Error('Missing legacy renderer: '+name);
  return match[0];
}).join('\n');
// Exercise the real parent DOM, all its CSS and the unchanged auth bridge.
// Only the legacy application scripts/session are replaced with synthetic data.
const parentHtml = readFileSync(resolve(repo, 'tech-checks/index.html'), 'utf8')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  .replace('</body>', `<script>
    document.getElementById('sessionLoading').remove();
    document.getElementById('appView').classList.remove('hidden');
    document.getElementById('view-owner').classList.remove('hidden');
    document.getElementById('view-owner').dataset.ownerRoute='today';
    window.TechCheckContext={getRole:()=> 'owner',getEffectiveRole:()=> 'owner',
      getSession:()=>({user:{id:'fixture-owner'}}),db:{auth:{onAuthStateChange:()=>({}),
      getSession:async()=>({data:{session:{user:{id:'fixture-owner'},access_token:'synthetic-only'}}})}}};
    window.show=()=>{};
    const state={preps:[]};
    function ensureStartFreshCard(){} function renderPasswordResetRequests(){} function renderUsers(){}
    ${legacyRenderers}
    window.ownerAppNavigate=(route)=>{
      document.getElementById('view-owner').dataset.ownerRoute=route;
      document.getElementById('ownerRouteView').innerHTML=ownerGlobalSearchBarHtml()+(route==='accounts'?ownerAppAccounts():route==='testcenter'?ownerAppTestCenter():ownerAppHeader('TECH CHECKS',route,'Existing check workspace'));
    };
  </script><script type="module" src="./operations-host.js"></script></body>`);
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.jpeg':'image/jpeg', '.jpg':'image/jpeg', '.png':'image/png', '.webp':'image/webp' };

async function mount(page, query='') {
  const requests = [];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      if (url.pathname === appPath) return route.fulfill({ contentType:'text/html', body:parentHtml });
      const path = resolve(repo, '.' + decodeURIComponent(url.pathname));
      if (path.startsWith(repo + '/') && existsSync(path)) return route.fulfill({ path, contentType:types[extname(path)] || 'application/octet-stream' });
      return route.abort('blockedbyclient');
    }
    if (url.href !== edge) return route.abort('blockedbyclient');
    const headers = { 'access-control-allow-origin':origin, 'access-control-allow-methods':'POST, OPTIONS', 'access-control-allow-headers':'authorization, content-type' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status:204, headers });
    const request = route.request().postDataJSON();
    requests.push(request);
    expect(request.method).toBe('GET');
    const data = request.path === '/api/routers' ? { items: [], source: 'camera_health', gpsAvailable: false, generatedAt: new Date().toISOString() } : request.path === '/api/session' ? { authorized:true, name:'Fixture owner', role:'Owner' } : { items:[] };
    return route.fulfill({ headers, contentType:'application/json', body:JSON.stringify(data) });
  });
  await page.goto(appPath + query);
  await expect(page.locator('#cosOperationsFrame')).toBeVisible();
  return { frame:page.frameLocator('#cosOperationsFrame'), requests };
}

async function fillsViewport(page) {
  const dimensions = await page.locator('#cosOperationsFrame').evaluate(frame => {
    const bounds = frame.getBoundingClientRect();
    const owner = document.getElementById('view-owner');
    return { x:bounds.x, y:bounds.y, width:bounds.width, height:bounds.height, outerWidth:innerWidth, outerHeight:innerHeight,
      innerWidth:frame.contentWindow.innerWidth, content:document.documentElement.scrollWidth,
      ownerDisplay:getComputedStyle(owner).display, columns:getComputedStyle(owner).gridTemplateColumns };
  });
  console.log('Actual parent and iframe dimensions:', JSON.stringify(dimensions));
  expect(dimensions.x).toBe(0);
  expect(dimensions.y).toBe(0);
  expect(dimensions.width).toBe(dimensions.outerWidth);
  expect(dimensions.innerWidth).toBe(dimensions.outerWidth);
  expect(Math.abs(dimensions.height - dimensions.outerHeight)).toBeLessThanOrEqual(1);
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.outerWidth);
  await expect(page.locator('#appView>.mobileTop')).toBeHidden();
}

test('router bookmark opens the authenticated Owner workspace on phones and desktops', async ({page}) => {
  const {frame,requests}=await mount(page,'?routerView=1');
  await expect(frame.getByRole('region',{name:'InHand Routers workspace'})).toBeVisible();
  expect(await frame.locator('body').evaluate(()=>location.hash)).toBe('#inhand-routers');
  await expect.poll(()=>requests.some(request=>request.path==='/api/routers')).toBe(true);
});

test('shared Operations menu opens tools, loads a workspace and closes with Escape', async ({ page }, testInfo) => {
  const { frame, requests } = await mount(page);
  await responsiveLayout(page,frame);
  const opened=await openApprovedMore(frame);
  await opened.tools.screenshot({path:testInfo.outputPath('unified-menu.png')});
  await dismissApprovedMore(frame,opened);
  await openWorkspace(frame,'Tech Check');
  await expect(frame.getByRole('dialog',{name:'Operations navigation'})).toHaveCount(0);
  await expect(frame.getByRole('region',{name:'Tech Check workspaces'})).toBeVisible();
  expect(await frame.locator('body').evaluate(()=>location.hash)).toBe('#tech-check');
  const sizes=await frame.locator('body').evaluate(()=>({viewport:innerWidth,content:document.documentElement.scrollWidth}));
  expect(sizes.content).toBeLessThanOrEqual(sizes.viewport);
  await frame.locator('.operations-shell').screenshot({path:testInfo.outputPath('unified-operations.png')});
  await expect(frame.getByRole('button',{name:/Switch to (light|dark) mode/})).toHaveCount(0);
  const dark=await frame.locator('.command-page-header').evaluate(element=>({background:getComputedStyle(element).backgroundColor,text:getComputedStyle(element.querySelector('h1')).color}));
  expect(dark.text).toBe('rgb(255, 255, 255)'); // 11 Dec 2026 (4b4f22f): white page headings
  expect(await frame.locator('html').getAttribute('data-theme')).toBe('dark');
  expect(requests.every(request=>request.method==='GET')).toBe(true);
});

async function responsiveLayout(page, frame) {
  await expect(frame.getByText('OPERATIONS CONNECTED', { exact:true })).toBeAttached();
  await fillsViewport(page);
  await expectApprovedAreas(frame);
  // 31 Dec 2026: the Owner's menu is the tray across the top at every width. The page under it has the whole width, the
  // tray spans it, and the tray's last button (Ask Vision) is inside the screen.
  const size = await frame.locator('.cos-tray').evaluate(header => {
    const main=document.querySelector('.owner-it-main'), style=getComputedStyle(main);
    return {width:innerWidth,content:document.documentElement.scrollWidth,
      main:main.getBoundingClientRect().toJSON(),header:header.getBoundingClientRect().toJSON(),
      padding:parseFloat(style.paddingLeft)+parseFloat(style.paddingRight),
      menu:header.querySelector('.cos-tray-vision').getBoundingClientRect().toJSON()};
  });
  expect(size.content).toBeLessThanOrEqual(size.width);
  expect(size.main.width).toBeCloseTo(size.width,0);
  expect(size.header.width).toBeCloseTo(size.main.width,0);
  expect(size.menu.left).toBeGreaterThanOrEqual(0);
  expect(size.menu.right).toBeLessThanOrEqual(size.width);
  await expect(frame.getByRole('button',{name:'All tools',exact:true})).toBeVisible();
  await expect(frame.getByRole('button',{name:/Use (classic|Vision) layout/i})).toHaveCount(0);
}

test('the same app link gives the embedded Operations app the full device viewport', async ({ page }, testInfo) => {
  const { frame, requests } = await mount(page);
  const standardLayout = async () => {
    await expect(frame.getByRole('button', { name:/Use (classic|Vision) layout/i })).toHaveCount(0);
    await expect(frame.getByRole('navigation', { name:'Vision main sections' })).toHaveCount(0);
    await fillsViewport(page);
    const desktop = page.viewportSize().width > 700;
    // 31 Dec 2026: the Owner's menu is the tray across the top at every width; the side menu and phone bar stand down.
    const tray = frame.getByRole('navigation', { name:'COS tray', exact:true });
    await expect(tray).toBeVisible();
    await expect(frame.locator('.operations-sidebar')).toBeHidden();
    await expect(frame.getByRole('navigation', { name:'Mobile Operations navigation' })).toBeHidden();
    const box = await frame.locator('.cos-tray').boundingBox();
    expect(box.width).toBeCloseTo(page.viewportSize().width, 0); void desktop;
  };
  await standardLayout();
  await page.screenshot({ path:testInfo.outputPath('actual-parent.png'), fullPage:true });
  await testInfo.attach('Default responsive Operations', { path:testInfo.outputPath('actual-parent.png'), contentType:'image/png' });
  await page.reload();
  await standardLayout();
  expect(new URL(page.url()).pathname).toBe(appPath);
  expect(new URL(page.url()).search).toBe('');
  expect(requests.every(request => request.method === 'GET')).toBe(true);
});

test('rotation and desktop resizing preserve the same frame, route and in-progress input', async ({ page }) => {
  const { frame } = await mount(page);
  await openWorkspace(frame,'Team');
  const search = frame.getByRole('textbox', { name:'Search production team' });
  await search.fill('keep this filter');
  await frame.locator('body').evaluate(() => { window.responsiveFrameMarker = 'same-frame'; });
  for (const [width, height] of [[1440,900], [390,844], [844,390], [320,568], [900,650], [901,650], [1024,768], [1920,1080], [2560,1440]]) {
    await page.setViewportSize({ width, height });
    await responsiveLayout(page, frame);
    await expect(search).toHaveValue('keep this filter');
    expect(await frame.locator('body').evaluate(() => location.hash)).toBe('#team');
    expect(await frame.locator('body').evaluate(() => window.responsiveFrameMarker)).toBe('same-frame');
  }
});

test('old VISION bookmarks preserve route and query parameters under the approved dark presentation', async ({ page }) => {
  const { frame, requests } = await mount(page);
  await expect(frame.getByRole('button',{name:/Switch to (light|dark) mode/})).toHaveCount(0);
  await frame.locator('body').evaluate(()=>{location.href=location.pathname+'?theme=vision&source=saved-link#jobs';});
  await expect(frame.getByRole('heading',{name:'Company overview',exact:true})).toBeVisible();
  expect(await frame.locator('html').getAttribute('data-theme')).toBe('dark');
  await responsiveLayout(page,frame);
  expect(await frame.locator('body').evaluate(()=>location.search+location.hash)).toBe('?source=saved-link#today');
  await frame.locator('body').evaluate(()=>location.reload());
  await expect(frame.getByRole('heading',{name:'Company overview',exact:true})).toBeVisible();
  await responsiveLayout(page,frame);
  expect(await frame.locator('body').evaluate(()=>location.search+location.hash)).toBe('?source=saved-link#today');
  expect(requests.every(request=>request.method==='GET')).toBe(true);
});

test('existing Owner Tools restore their legacy layout and return to full-width Operations', async ({ page }) => {
  const { frame } = await mount(page);
  await openWorkspace(frame,'Tech Check');
  await openCheckManagement(frame);
  await frame.getByRole('button',{name:/Technician accounts/}).click();
  await expect(page.locator('body')).toHaveClass(/cos-operations-legacy/);
  await expect(page.locator('#cosOperationsMount')).toBeHidden();
  await expect(page.locator('#cosOperationsLegacy')).toBeVisible();
  await page.locator('#cosOperationsReturn').click();
  await expect(frame.getByRole('dialog',{name:'Operations navigation'})).toHaveCount(0);
  await expect(page.locator('#cosOperationsLegacy')).toBeHidden();
  await responsiveLayout(page, frame);
});

test('approved Today workspace uses the available screen width at normal browser zoom', async ({ page }, testInfo) => {
  const { frame } = await mount(page);
  await openWorkspace(frame,'Today');
  await responsiveLayout(page, frame);
  await expect(frame.locator('.owner-command-home')).toHaveAttribute('aria-busy','false');
  const layout=await frame.locator('.workspace-overview').evaluate(today=>({
    zoom:visualViewport.scale, today:today.getBoundingClientRect().toJSON(),
    header:document.querySelector('.cos-tray').getBoundingClientRect().toJSON(), // 31 Dec 2026: the tray spans the page as the old top bar did
    gutters:parseFloat(getComputedStyle(today.closest('main')).paddingLeft)+parseFloat(getComputedStyle(today.closest('main')).paddingRight),
    work:today.querySelector('.workspace-work').getBoundingClientRect().toJSON(),
    inventory:document.querySelector('.cos-inventory-overview').getBoundingClientRect().toJSON()
  }));
  expect(layout.zoom).toBe(1);
  expect(layout.today.width).toBeCloseTo(layout.header.width-layout.gutters,0);
  for(const section of [layout.work,layout.inventory]){
    expect(section.left).toBeGreaterThanOrEqual(layout.today.left);
    expect(section.right).toBeLessThanOrEqual(layout.today.right+1);
  }
  await page.screenshot({path:testInfo.outputPath('approved-fluid-screen.png'),fullPage:true});
});

for (const colorScheme of ['light','dark']) {
  test(`Tech Checks real account and test forms stay readable with ${colorScheme} device settings`, async ({page}, testInfo) => {
    await page.emulateMedia({colorScheme});
    const {frame}=await mount(page);
    for (const [label,heading] of [['Technician accounts','Technician Accounts'],['Owner test center','Test Center']]) {
      await openWorkspace(frame,'Tech Check');
      await openCheckManagement(frame);
      await frame.getByRole('button',{name:new RegExp(label)}).click();
      await expect(page.locator('#ownerAppPage h1')).toHaveText(heading);
      const contentWidth=await page.locator('#ownerAppPage').evaluate(e=>e.getBoundingClientRect().width);
      expect(contentWidth).toBeGreaterThan(page.viewportSize().width-80);
      const paints=await page.locator('#ownerAppPage').evaluate(root=>{
        const selectors=['h1','.ownerAppPageHeader p','.ownerGlobalSearchBar','.ownerGlobalSearchTop b','#ownerGlobalSearchInput','.ownerGlobalSearchInputWrap button','label','input:not([type=search])'];
        return selectors.map(selector=>{const e=root.querySelector(selector),s=getComputedStyle(e),b=e.getBoundingClientRect();return{selector,color:s.color,background:s.backgroundColor,x:b.x,right:b.right,width:b.width,viewport:innerWidth}});
      });
      for(const p of paints){expect(p.x,p.selector).toBeGreaterThanOrEqual(0);expect(p.right,p.selector).toBeLessThanOrEqual(p.viewport);}
      expect(paints[0].color).toBe('rgb(230, 237, 247)');
      expect(paints[1].color).toBe('rgb(163, 179, 202)');
      expect(paints[2].background).toBe('rgb(17, 27, 42)');
      expect(paints[3].color).toBe('rgb(230, 237, 247)');
      expect(paints[4].background).toBe('rgb(17, 27, 42)');
      expect(paints[4].color).toBe('rgb(230, 237, 247)');
      expect(paints[5].background).toBe('rgb(200, 16, 46)');
      expect(paints[5].color).toBe('rgb(255, 255, 255)');
      expect(paints[6].color).toBe('rgb(230, 237, 247)');
      expect(paints[7].background).toBe('rgb(17, 27, 42)');
      await page.locator('#ownerGlobalSearchInput').focus();
      await expect(page.locator('#ownerGlobalSearchInput')).toHaveCSS('outline-color','rgb(255, 138, 147)');
      await page.screenshot({path:testInfo.outputPath(`${label.replaceAll(' ','-')}-${colorScheme}.png`),fullPage:true});
      await page.locator('#cosOperationsReturn').click();
      await expect(page.locator('#cosOperationsLegacy')).toBeHidden();
      await fillsViewport(page);
    }
  });
}
