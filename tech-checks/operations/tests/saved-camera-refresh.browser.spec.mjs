import {test,expect} from '@playwright/test';
import {resource,snapshot} from './fixtures/camera-evidence-fixtures.mjs';
import {openWorkspace} from './navigation-helper.mjs';

// Exercise the real hook/API against saved synthetic DB snapshots. No vendors,
// database writes, production credentials or source timestamp rewrites are used.
const start=Date.parse('2026-10-13T22:30:00Z');
// At the ten-minute read, the newer saved observation is already twelve minutes
// old, so its twenty-minute evidence window expires before the next read.
const oldObservation='2026-10-13T22:18:00Z',newObservation='2026-10-13T22:28:00Z';
const unitId='90000000-0000-4000-8000-000000000001';
const summaryPath='/api/camera-health/summary-v3',mapPath='/api/field-map';
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
async function mount(page){
 const unit={id:unitId,unitNumber:'Solar Spotter 22HDC1',modelName:'Solar Spotter',status:'field',currentLocationType:'field',address:'100 Synthetic Road',site:'Synthetic refresh test',customer:'Synthetic customer',latitude:null,longitude:null,locationVerification:'address_only'};
 const state={calls:[],errors:[],failed:false,mapCustomer:'Synthetic customer',gate:deferred()};
 page.on('pageerror',error=>state.errors.push(error.message));
 await page.addInitScript(()=>{window.savedRefreshInvalidations=[];window.addEventListener('cos-private-data-invalidated',()=>window.savedRefreshInvalidations.push(Date.now()));});
 // Install before the fixed target so transport latency cannot make pauseAt travel backwards.
 await page.clock.install({time:new Date(start-60000)});await page.clock.pauseAt(new Date(start));
 await page.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.pathname==='/saved-camera-refresh-fixture')return route.fulfill({contentType:'text/html',body:`<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{width:100%;height:100vh;border:0}</style><iframe src="/#fleet-dashboard"></iframe><script>
   addEventListener('message',e=>{
    if(e.origin!==location.origin||e.source!==document.querySelector('iframe').contentWindow)return;
    const {type,kind,requestId}=e.data;
    if(type==='COS_OPERATIONS_TOKEN_REQUEST')e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId,role:'owner',accessToken:'synthetic-saved-refresh-only'},e.origin);
    if(type==='COS_MANAGER_REQUEST'){
     const reply=kind==='hello'?{}:kind==='read'?{snapshot:{day:'2026-10-13',techs:[],exchanges:[]}}:{error:'forbidden'};
     e.source.postMessage({type:'COS_MANAGER_RESPONSE',requestId,...reply},e.origin);
    }
   });
  </script>`});
  if(url.hostname==='127.0.0.1')return route.continue();
  if(/(?:^|\.)(?:tile\.openstreetmap\.org|basemaps\.cartocdn\.com)$/.test(url.hostname))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>'});
  if(!url.pathname.endsWith('/functions/v1/cos-operations-pages'))return route.abort('blockedbyclient');
  const headers={'access-control-allow-origin':request.headers().origin||'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
  const body=request.postDataJSON(),at=await page.evaluate(()=>Date.now());state.calls.push({...body,at});
  if(body.method!=='GET')return route.fulfill({status:400,headers,json:{error:'Synthetic writes disabled'}});
  if(body.path===mapPath&&state.gate)await state.gate.promise;
  if(body.path===summaryPath&&state.failed)return route.fulfill({status:503,headers,json:{error:'Synthetic saved camera read unavailable'}});
  const observedAt=at>=start+600000?newObservation:oldObservation;
  const row=resource('92001','SOLARSPOTTER022',{evidence:{kind:'provider',source:'Star4Live',resource:'camera',active:true,status:'online',observedAt,lastOnlineAt:observedAt}});
  const data=body.path==='/api/session'?{authorized:true,name:'Synthetic Owner',role:'Owner',features:{vrmRead:true}}
   :body.path===summaryPath?{...snapshot([row]),refreshedAt:new Date(at).toISOString(),identityVersion:1,unitIdentities:[{unitId,unitNumber:unit.unitNumber,kind:'native_provider',deviceIds:['92001'],unitKeys:['SOLARSPOTTER022'],proof:'a'.repeat(64)}],identityWarnings:[]}
   :body.path===mapPath?{items:[{...unit,customer:state.mapCustomer,site:state.mapCustomer}],inventoryItems:[{...unit,customer:state.mapCustomer,site:state.mapCustomer}],summary:{fieldUnits:1,mappedUnits:0,unitGps:0,missingGps:1},generatedAt:new Date(at).toISOString()}
   :body.path==='/api/routers'?{items:[],source:'camera_health',gpsAvailable:false,generatedAt:new Date(at).toISOString()}
   :body.path==='/api/vrm-fleet'?{items:[],power:[]}
   :{items:[]};
  await route.fulfill({headers,json:data});
 });
 await page.goto('/saved-camera-refresh-fixture');const app=page.frameLocator('iframe');
 await expect.poll(()=>counts(state)).toEqual({health:1,map:1,routers:1,power:1});
 // A delayed paired response must not push cache expiry beyond the next tick.
 await page.clock.runFor(3000);state.gate.resolve();state.gate=null;
 await expect(app.locator('.cos-fleet-stat-online strong')).toHaveText('1');
 await expect(app.getByRole('button',{name:'↻ Refresh data',exact:true})).toBeEnabled();
 return {app,state};
}
async function expectSavedReadWarning(app){
 const warning=app.locator('.cos-fleet-status-strip').filter({hasText:'Synthetic saved camera read unavailable'});
 await expect(warning).toBeVisible();
 if(await warning.getAttribute('open')===null)await warning.locator(':scope > summary').click();
 await expect(warning.getByText('Synthetic saved camera read unavailable',{exact:true})).toBeVisible();
}
function counts(state){const count=path=>state.calls.filter(call=>call.path===path).length;return {health:count(summaryPath),map:count(mapPath),routers:count('/api/routers'),power:count('/api/vrm-fleet')};}
async function advanceSourceRead(page,ms){
 const completed=Promise.all(['/api/routers','/api/vrm-fleet'].map(path=>page.waitForResponse(response=>response.request().method()==='POST'&&response.request().postDataJSON()?.path===path).then(async response=>{expect(await response.finished()).toBeNull();})));
 await page.clock.runFor(ms);await completed;
}
async function visible(app,value){await app.locator('body').evaluate((_,isVisible)=>{Object.defineProperty(document,'hidden',{configurable:true,value:!isVisible});document.dispatchEvent(new Event('visibilitychange'));},value);}
function assertReadOnly(state){expect(state.calls.every(call=>call.method==='GET')).toBe(true);expect([...new Set(state.calls.map(call=>call.path).filter(path=>path!=='/api/product-connections'))].sort()).toEqual(['/api/camera-health/summary-v3','/api/field-map','/api/routers','/api/session','/api/vrm-fleet']);expect(state.errors).toEqual([]);}

test('ten-minute saved reads evaluate expiry only at completed updates without vendor polling',async({page})=>{
 const {app,state}=await mount(page);
 await page.clock.runFor(537000);
 expect(counts(state)).toEqual({health:1,map:1,routers:1,power:1});
 await expect(app.locator('.cos-fleet-stat-online strong')).toHaveText('1');
 await expect(app.locator('.cos-fleet-stat-unknown strong')).toHaveText('0');
 await page.clock.runFor(60000);
 await expect.poll(()=>counts(state)).toEqual({health:2,map:2,routers:1,power:1});
 expect(state.calls.filter(call=>call.path===summaryPath).map(call=>call.at)).toEqual([start,start+600000]);
 await expect(app.locator('.cos-fleet-stat-online strong')).toHaveText('1');
 await advanceSourceRead(page,5*60000);
 await expect.poll(()=>counts(state)).toEqual({health:2,map:2,routers:2,power:2});
 await expect(app.getByRole('button',{name:'↻ Refresh data',exact:true})).toBeEnabled();
 await page.clock.runFor(4*60000);
 await expect(app.locator('.cos-fleet-stat-online strong')).toHaveText('1');
 await expect(app.locator('.cos-fleet-stat-unknown strong')).toHaveText('0');
 assertReadOnly(state);
});

test('hidden tabs pause saved reads and visibility resumes one coalesced pair',async({page})=>{
 const {app,state}=await mount(page);await visible(app,false);await page.clock.runFor(20*60000);
 expect(counts(state)).toEqual({health:1,map:1,routers:1,power:1});
 await visible(app,true);await expect.poll(()=>counts(state)).toEqual({health:2,map:2,routers:2,power:2});
 await expect(app.getByRole('button',{name:'↻ Refresh data',exact:true})).toBeEnabled();
 await visible(app,true);await visible(app,true);await page.clock.runFor(60000);
 expect(counts(state)).toEqual({health:2,map:2,routers:2,power:2});assertReadOnly(state);
});

test('returning to Fleet keeps the cached pair original refresh deadline',async({page})=>{
 const {app,state}=await mount(page);
 const savedHealth=app.locator('.cos-fleet-heading > div > small'),originalRead=await savedHealth.innerText();
 // Tech Check unmounts Fleet. Its owner landing reads a single saved snapshot on phones.
 // Phone More would leave Fleet mounted beneath its dialog.
 await openWorkspace(app,'Tech Check');
 if(page.viewportSize().width<=767){
  const manager=app.getByRole('region',{name:'Manager Tech Check',exact:true});
  await expect(manager.getByRole('button',{name:/^Trucks & stock.*0 of 0 ready/})).toBeVisible();
 }else{
  await expect(app.getByRole('region',{name:'Tech Check workspaces',exact:true})).toBeVisible();
 }
 await expect(app.locator('.cos-fleet-dashboard')).toHaveCount(0);
 await page.clock.runFor(537000); // Nine minutes from the original saved pair.
 expect(await app.locator('body').evaluate(()=>Date.now())).toBe(start+540000);
 await openWorkspace(app,'Field Map');
 await expect(app.locator('.cos-fleet-stat-online strong')).toHaveText('1');
 await expect(app.getByRole('button',{name:'↻ Refresh data',exact:true})).toBeEnabled();
 expect(counts(state).health).toBe(1);expect(counts(state).map).toBe(1);
 expect(await app.locator('body').evaluate(()=>window.savedRefreshInvalidations)).toEqual([]);
 state.gate=deferred();
 const healthResponse=page.waitForResponse(response=>response.request().method()==='POST'&&response.request().postDataJSON()?.path===summaryPath);
 await page.clock.runFor(60000);
 await expect.poll(()=>counts(state).health).toBe(2);await expect.poll(()=>counts(state).map).toBe(2);
 await (await healthResponse).finished();
 expect(state.calls.filter(call=>call.path===summaryPath).map(call=>call.at)).toEqual([start,start+600000]);
 // A fresh health response cannot replace the complete shared pair on its own.
 await expect(app.getByRole('button',{name:'↻ Reading data…',exact:true})).toBeDisabled();
 await expect(savedHealth).toHaveText(originalRead);
 await page.clock.runFor(45000);state.gate.resolve();state.gate=null;
 await expect(app.getByRole('button',{name:'↻ Refresh data',exact:true})).toBeEnabled();
 await expect(savedHealth).not.toHaveText(originalRead);
 await page.clock.runFor(555000);
 await expect.poll(()=>counts(state).health).toBe(3);await expect.poll(()=>counts(state).map).toBe(3);
 expect(state.calls.filter(call=>call.path===summaryPath).map(call=>call.at)).toEqual([start,start+600000,start+1200000]);
 await expect(app.locator('.cos-fleet-stat-unknown strong')).toHaveText('1');assertReadOnly(state);
 expect(await app.locator('body').evaluate(()=>Date.now())).toBe(start+1200000);
 expect(await app.locator('body').evaluate(()=>window.savedRefreshInvalidations)).toEqual([]);
});

test('a failed saved read waits ten minutes to retry and manual reload remains immediate',async({page})=>{
 const {app,state}=await mount(page);state.failed=true;
 await page.clock.runFor(597000);await expect.poll(()=>counts(state).health).toBe(2);
 await expectSavedReadWarning(app);
 await expect(app.locator('.cos-fleet-stat-online strong')).toHaveText('1');
 // Settle the fifteen-minute source reads before advancing their timeout clock.
 await advanceSourceRead(page,300000);await expect.poll(()=>counts(state)).toEqual({health:2,map:2,routers:2,power:2});
 await expect(app.getByRole('button',{name:'↻ Refresh data',exact:true})).toBeEnabled();
 await page.clock.runFor(240000);await visible(app,true);expect(counts(state).health).toBe(2);
 await page.clock.runFor(60000);await expect.poll(()=>counts(state).health).toBe(3);
 await expect(app.getByRole('button',{name:'↻ Refresh data',exact:true})).toBeEnabled();
 state.failed=false;await app.getByRole('button',{name:'↻ Refresh data',exact:true}).click();
 await expect.poll(()=>counts(state)).toEqual({health:4,map:4,routers:3,power:3});
 await expect(app.locator('.cos-fleet-stat-unknown strong')).toHaveText('1');assertReadOnly(state);
});

test('failed health keeps its slow map shared through manual refresh and Fleet reentry',async({page})=>{
 const {app,state}=await mount(page);state.failed=true;state.gate=deferred();
 await app.getByRole('button',{name:'↻ Refresh data',exact:true}).click();
 await expect.poll(()=>counts(state)).toEqual({health:2,map:2,routers:2,power:2});
 await expectSavedReadWarning(app);
 await expect(app.getByRole('button',{name:'↻ Refresh data',exact:true})).toBeEnabled();
 // The failed pair is already visible while its original map response is held.
 // A forced consumer and a newly mounted normal consumer must share that peer.
 await app.getByRole('button',{name:'↻ Refresh data',exact:true}).click();
 await expect.poll(()=>counts(state).routers).toBe(3);
 await expect(app.getByRole('button',{name:'↻ Refresh data',exact:true})).toBeEnabled();
 expect(counts(state).health).toBe(2);expect(counts(state).map).toBe(2);
 await openWorkspace(app,'Tech Check');
 await expect(app.locator('.cos-fleet-dashboard')).toHaveCount(0);
 await openWorkspace(app,'Field Map');
 await expect.poll(()=>counts(state).routers).toBe(4);
 await expectSavedReadWarning(app);
 await expect(app.getByRole('button',{name:'↻ Refresh data',exact:true})).toBeEnabled();
 expect(counts(state).health).toBe(2);expect(counts(state).map).toBe(2);
 state.gate.resolve();state.gate=null;
 await expect(app.locator('.cos-fleet-stat-field strong')).toHaveText('1');
 await expect(app.locator('.cos-fleet-stat-online strong')).toHaveText('—');
 await expect(app.locator('.cos-fleet-stat-unknown strong')).toHaveText('1');
 await expectSavedReadWarning(app);
 // Settled partial data was not promoted into a complete current snapshot.
 state.failed=false;await app.getByRole('button',{name:'↻ Refresh data',exact:true}).click();
 await expect.poll(()=>counts(state).health).toBe(3);await expect.poll(()=>counts(state).map).toBe(3);
 await expect(app.locator('.cos-fleet-stat-online strong')).toHaveText('1');
 expect(await app.locator('body').evaluate(()=>window.savedRefreshInvalidations)).toEqual([]);assertReadOnly(state);
});


test('automatic partial failure adopts newer placement without asserting successful health',async({page})=>{
 const {app,state}=await mount(page);state.failed=true;state.mapCustomer='Updated authoritative customer';
 await page.clock.runFor(597000);
 await expectSavedReadWarning(app);
 await expect(app.locator('.cos-fleet-unit-list')).toContainText('Updated authoritative customer');
 await expect(app.locator('.cos-fleet-stat-field strong')).toHaveText('1');
 await expect(app.locator('.cos-fleet-stat-online strong')).toHaveText('1');
 await expect(app.locator('.cos-fleet-stat-offline strong')).toHaveText('0');
 expect(counts(state)).toEqual({health:2,map:2,routers:1,power:1});assertReadOnly(state);
});

test('expired-cache remount renders dated inventory while the fresh pair waits',async({page})=>{
 const {app,state}=await mount(page);await openWorkspace(app,'Tech Check');
 await expect(app.locator('.cos-fleet-dashboard')).toHaveCount(0);
 await page.clock.runFor(957000);state.gate=deferred();
 await openWorkspace(app,'Field Map');
 await expect.poll(()=>counts(state).health).toBe(2);
 await expect(app.locator('.cos-fleet-stat-field strong')).toHaveText('1');
 await expect(app.locator('.cos-fleet-stat-online strong')).toHaveText('1');
 await expect(app.locator('.cos-fleet-stat-unknown strong')).toHaveText('0');
 await expect(app.getByRole('button',{name:'↻ Reading data…',exact:true})).toBeDisabled();
 state.gate.resolve();state.gate=null;
 await expect(app.getByRole('button',{name:'↻ Refresh data',exact:true})).toBeEnabled();
 await expect(app.locator('.cos-fleet-stat-online strong')).toHaveText('1');
 assertReadOnly(state);
});
