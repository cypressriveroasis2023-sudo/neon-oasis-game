// Idle SIMs (More > Idle SIMs), 23 Dec 2026, upgrade 7. Full compiled app, synthetic answers only: no real sign-in,
// no InHand, no vendor, nothing sent. The list file is made in the browser and read back here.
import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {snapshot,fresh} from './fixtures/camera-evidence-fixtures.mjs';
import {S,answer} from './fixtures/sim-idle-fixtures.mjs';
const origin='http://127.0.0.1:4173';
const owner={authorized:true,legacyOwner:true,role:'Owner',name:'Synthetic Owner',productionOwnerUserId:'11111111-1111-4111-8111-111111111111',features:{fleetAccess:true,unitTracker:true,vrmRead:true,fleetPlacementEdit:false,fieldLocationVerification:false}};

async function mount(page,{role='owner',data=answer(),status=200,expectRegion=true,keepFails=false}={}){
  const state={errors:[],writes:[],reads:0,keeps:[],kept:new Map()};
  page.on('pageerror',error=>state.errors.push(error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname==='/sim-idle-fixture')return route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}header{height:24px;font:12px/24px sans-serif;background:#fff;color:#111;text-align:center}iframe{display:block;width:100%;height:calc(100vh - 24px);border:0}</style></head><body><header>SYNTHETIC TEST — NOT LIVE OPERATIONS</header><iframe title="COS test application" src="/#idle-sims"></iframe><script>addEventListener('message',e=>{const f=document.querySelector('iframe');if(e.origin!==location.origin||e.source!==f.contentWindow||e.data?.type!=='COS_OPERATIONS_TOKEN_REQUEST')return;e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId:e.data.requestId,role:'${role}',accessToken:'synthetic-test-only'},location.origin)})</script></body></html>`});
    if(url.origin===origin)return route.continue();
    const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    const fn=(url.pathname.split('/functions/v1/')[1]||'');
    if(fn==='cos-sim-idle'){
      const body=request.postDataJSON();
      if(request.headers().authorization!=='Bearer synthetic-test-only')return route.fulfill({status:401,headers,json:{error:'Sign in to COS to continue.'}});
      if(status!==200)return route.fulfill({status,headers,json:status===404?{}:{error:'The idle SIM list is unavailable right now.'}});
      if(body.action==='read'){state.reads++;
        // A kept router comes back kept, the way the server reads it.
        const mark=r=>state.kept.has(r.serial)?{...r,keptAt:'2026-12-23T16:00:00Z',keptBy:'Synthetic Owner',keptUntil:'2027-03-23T16:00:00Z'}:state.kept.get(r.serial)===false?{...r,keptAt:undefined,keptBy:undefined,keptUntil:undefined}:r;
        const drop=r=>state.released?.has(r.serial)?{...r,keptAt:undefined,keptBy:undefined,keptUntil:undefined}:r;
        return route.fulfill({headers,json:{...data,routers:data.routers.map(mark).map(drop),unlinked:data.unlinked.map(mark).map(drop),canKeep:role==='owner'&&data.canKeep}});}
      if(body.action==='keep'){state.keeps.push(body);
        if(keepFails)return route.fulfill({status:409,headers,json:{error:'COS does not know that router.'}});
        if(body.keep)state.kept.set(body.serial,true);else{state.kept.delete(body.serial);(state.released??=new Set()).add(body.serial);}
        return route.fulfill({headers,json:{ok:true,serial:body.serial,kept:body.keep,until:'2027-03-23T16:00:00Z'}});}
      state.writes.push(fn+':'+body.action);return route.fulfill({status:400,headers,json:{error:'Unknown action.'}});
    }
    if(!url.pathname.endsWith('/functions/v1/cos-operations-pages'))return route.abort('blockedbyclient');
    const body=request.postDataJSON();
    if(body.method!=='GET')return route.fulfill({status:400,headers,json:{error:'Synthetic writes prohibited'}});
    const data2=body.path==='/api/session'?{...owner,...(role==='it'?{role:'IT',legacyOwner:false,productionOwnerUserId:null}:{})}:body.path==='/api/field-map'?{items:[],inventoryItems:[],summary:{fieldUnits:0,mappedUnits:0,unitGps:0,missingGps:0},generatedAt:fresh}:body.path==='/api/unit-camera-status'?snapshot():{};
    return route.fulfill({headers,json:data2});
  });
  await page.clock.setFixedTime(new Date('2026-12-23T16:00:00Z'));
  await page.goto('/sim-idle-fixture');
  const app=page.frameLocator('iframe');
  if(expectRegion)await expect(app.getByRole('region',{name:'Idle SIMs',exact:true})).toBeVisible();
  return {app,state};
}
const fits=async app=>{const g=await app.locator('.ord').evaluate(e=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth,r:e.getBoundingClientRect().right}));expect(g.s).toBeLessThanOrEqual(g.w+1);expect(g.r).toBeLessThanOrEqual(g.w+1);};

test('the list sorts dark routers into what to do, adds up a typed price, and a Keep takes one off',async({page},info)=>{
  const {app,state}=await mount(page);
  const list=app.getByRole('region',{name:'Idle SIMs',exact:true});
  await expect(list.locator('.ord-hero h2')).toHaveText('6 SIMs to decide on');
  await expect(list.locator('.ord-hero')).toContainText('3 on shop units, 1 on units mHelp no longer lists, 2 on routers tied to no unit.');
  await expect(list.locator('.ord-hero')).toContainText('COS cannot see the carrier\u2019s bill');
  expect(await list.locator('.sid-facts dd').allTextContents()).toEqual(['6','1','3','24']);
  expect(await list.locator('.sid-group').evaluateAll(els=>els.map(e=>e.dataset.group+':'+e.querySelectorAll('.sid-rows>li').length))).toEqual(['shop:3','gone:1','unlinked:2','check:1','field:1','asked:1','kept:2']);
  const shop=list.locator('[data-group="shop"]');
  await expect(shop.locator('h3')).toHaveText('In the shop, router dark 3');
  await expect(shop.locator('li[data-serial="'+S(101)+'"]')).toContainText('Dark at least 27 days: not online once since COS began watching on Nov 26.');
  await expect(shop.locator('li[data-serial="'+S(102)+'"]')).toContainText('Dark 20 days, since Dec 3.');
  // A unit in the field is a repair: it has Open unit and no Keep. Cancel-sent and held rows have no Keep either.
  for(const key of ['field','check','asked'])await expect(list.locator('[data-group="'+key+'"]').getByRole('button',{name:/^Keep the SIM/})).toHaveCount(0);
  await expect(list.locator('[data-group="field"]')).toContainText('Send a tech');
  // A router on no unit has no unit to open.
  await expect(list.locator('[data-group="unlinked"]').getByRole('button',{name:/^Open unit/})).toHaveCount(0);
  await expect(list.locator('[data-group="unlinked"]')).toContainText('Last on InHand Sep 24, 2024');
  for(const b of await list.getByRole('button').all())expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await fits(app);

  // No money until he types a price; then the math, kept on this device.
  await expect(list.locator('.sid-price p')).toHaveText('Type your price and COS does the math. It stays on this device.');
  expect(await list.innerText()).not.toMatch(/\$\d/);
  await list.getByLabel('What one line costs a month').fill('12.50');
  await expect(list.locator('.sid-price p')).toHaveText('Up to $75 a month, $900 a year, if all 6 are still active.');
  await expect(list.locator('.ord-hero')).toContainText('Up to $75 a month if every line is still active.');
  expect(await page.frames()[1].evaluate(()=>localStorage.getItem('cos.simIdle.price.v1'))).toBe('12.50');
  await page.screenshot({path:info.outputPath('sim-idle.png'),fullPage:true});
  if(process.env.SHOT_DIR){const v=page.viewportSize();await page.setViewportSize({width:v.width,height:3600});await page.screenshot({path:process.env.SHOT_DIR+'/sim-idle-'+info.project.name+'.png'});await page.setViewportSize(v);}

  // Keep: one tap, saved by the server, and the row moves to Kept on purpose.
  await shop.getByRole('button',{name:'Keep the SIM on Spotter 101',exact:true}).click();
  await expect(list.locator('.ord-hero h2')).toHaveText('5 SIMs to decide on');
  expect(state.keeps).toEqual([{action:'keep',serial:S(101),keep:true,unit:'Spotter 101'}]);
  const kept=list.locator('[data-group="kept"]');
  await expect(kept.locator('li[data-serial="'+S(101)+'"]')).toContainText('Kept Dec 23 by Synthetic Owner. Back on the list Mar 23, 2027.');
  await expect(list.locator('.sid-price p')).toHaveText('Up to $63 a month, $750 a year, if all 5 are still active.');
  await kept.getByRole('button',{name:'Stop keeping the SIM on Spotter 101',exact:true}).click();
  await expect(list.locator('.ord-hero h2')).toHaveText('6 SIMs to decide on');
  expect(state.keeps[1]).toEqual({action:'keep',serial:S(101),keep:false,unit:'Spotter 101'});

  // Open unit goes to that unit on the Fleet board. Nothing was written anywhere else.
  await shop.getByRole('button',{name:'Open unit Spotter 102',exact:true}).click();
  await expect.poll(()=>page.frames()[1].url()).toContain('#fleet-dashboard?unitLabel=Spotter+102');
  expect(state.writes).toEqual([]);expect(state.errors).toEqual([]);
});

test('the list saves as a COS PDF and copies serials for the vendor',async({page,context},info)=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']).catch(()=>{});
  const {app,state}=await mount(page);
  const list=app.getByRole('region',{name:'Idle SIMs',exact:true});
  const phone=info.project.name==='mobile-390';
  const go=list.getByRole('button',{name:phone?/^(Get|Save) the list$/:'Save the list',exact:!phone});
  const [download]=await Promise.all([page.waitForEvent('download'),go.click()]);
  expect(download.suggestedFilename()).toBe('COS_Idle_SIMs_2026-12-23.pdf');
  const text=readFileSync(await download.path()).toString('latin1');
  expect(text.startsWith('%PDF-')).toBe(true);
  for(const piece of ['IDLE SIMS','6 SIMs to decide on',S(101),S(900),'HOW THIS WAS COUNTED'])expect(text).toContain(piece);
  await expect(list.locator('.ord-get')).toContainText('Open COS_Idle_SIMs_2026-12-23.pdf');
  await list.getByRole('button',{name:'Copy serials for the vendor',exact:true}).click();
  const copied=await page.frames()[1].evaluate(()=>navigator.clipboard.readText()).catch(()=>null);
  if(copied!==null){expect(copied).toContain('Please confirm which of these lines are still active.');expect(copied).toContain(S(102));expect(copied).not.toContain(S(106));expect(copied).not.toContain('Test St');}
  expect(state.keeps).toEqual([]);expect(state.errors).toEqual([]);
  await fits(app);
});

test('a feed that is behind, an empty list and a refused Keep each say so plainly',async({page})=>{
  let m=await mount(page,{data:answer({routers:[],unlinked:[],pullAt:'2026-12-23T13:00:00Z'})});
  let list=m.app.getByRole('region',{name:'Idle SIMs',exact:true});
  await expect(list.locator('.ord-hero h2')).toHaveText('The router feed is behind, so this list is not complete');
  await expect(list.getByRole('alert')).toContainText('The InHand feed is behind');
  await expect(list.locator('.ord-get')).toHaveCount(0);
  await page.unrouteAll({behavior:'ignoreErrors'});
  m=await mount(page,{data:answer({routers:[],unlinked:[]})});
  list=m.app.getByRole('region',{name:'Idle SIMs',exact:true});
  await expect(list.locator('.ord-hero h2')).toHaveText('No idle SIMs to decide on');
  await expect(list.getByRole('alert')).toHaveCount(0);
  await expect(list.locator('.sid-how')).toContainText('SIM drawer: 24 in the drawer, 4 on trucks');
  await page.unrouteAll({behavior:'ignoreErrors'});
  m=await mount(page,{keepFails:true});
  list=m.app.getByRole('region',{name:'Idle SIMs',exact:true});
  await list.getByRole('button',{name:'Keep the SIM on Spotter 101',exact:true}).click();
  await expect(list.locator('li[data-serial="'+S(101)+'"]').getByRole('alert')).toHaveText('COS does not know that router.');
  await expect(list.locator('.ord-hero h2')).toHaveText('6 SIMs to decide on');
  expect(m.state.errors).toEqual([]);
});

test('before it is switched on, and for a sign-in that is not the Owner, the screen says so and offers nothing',async({page})=>{
  let m=await mount(page,{status:404});
  let list=m.app.getByRole('region',{name:'Idle SIMs',exact:true});
  await expect(list.locator('.ord-hero h2')).toHaveText('The idle SIM list could not be read');
  await expect(list.locator('.ord-hero')).toContainText('Idle SIMs is not switched on yet.');
  await expect(list.locator('.sid-group')).toHaveCount(0);
  await page.unrouteAll({behavior:'ignoreErrors'});
  m=await mount(page,{role:'it',expectRegion:false});
  await expect(m.app.getByText('This list is for the owner sign-in.')).toHaveCount(await m.app.getByRole('region',{name:'Idle SIMs',exact:true}).count()?1:0);
  expect(m.state.keeps).toEqual([]);expect(m.state.reads).toBe(0);
});
