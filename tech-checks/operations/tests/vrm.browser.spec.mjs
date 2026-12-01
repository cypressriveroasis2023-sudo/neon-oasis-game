import {expectOperationsReloadRequired} from './helpers/operationsAccess.mjs';
import { openWorkspace } from './navigation-helper.mjs';
import {test,expect} from '@playwright/test';
import {vrmPortalConfig} from '../../supabase/functions/cos-operations-pages/vrm.ts';
const origin=process.env.COS_VRM_TEST_ORIGIN||'http://127.0.0.1:4173';
const edge='https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-operations-pages';
// Auth tokens and records are synthetic. Every non-local network request is blocked or intercepted.
async function mount(page,{role='owner',failJobs=false,config={items:[]},failVrm=false,onVrmRequest,initialHash='#victron-vrm',mode='',features={}}={}){
 const requests=[];
 await page.route('**/*',async route=>{
  const url=route.request().url();
  if(url===origin+'/vision-test')return route.fulfill({contentType:'text/html',body:`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{border:0;width:100%;height:100vh}</style></head><body><iframe title="Native Vision" src="/?theme=vision${mode?'&mode='+mode:''}${initialHash}"></iframe><script>addEventListener('message',e=>{if(e.origin===location.origin&&e.data.type==='COS_OPERATIONS_TOKEN_REQUEST')e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId:e.data.requestId,accessToken:'synthetic-only',role:'${role}'},location.origin)});</script></body></html>`});
  if(url.startsWith(origin+'/'))return route.continue();
  if(url.startsWith('https://vrm.victronenergy.com/installation/')&&url.includes('/embed/'))return route.fulfill({contentType:'text/html',body:'<main style="text-align:center;font-family:Arial,sans-serif;background:#303030;color:#fff;padding:48px 16px;min-height:100vh;box-sizing:border-box"><h1>Test dashboard - no live readings</h1><p>The live COS screen loads battery, solar, and load readings from Victron here.</p></main><style>body{margin:0}</style>'});
  if(url!==edge)return route.abort('blockedbyclient');
  const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
  const request=route.request().postDataJSON();requests.push(request);
  if(request.method!=='GET')throw Error('Unexpected write in read-only shell test');
  if(onVrmRequest&&request.path.startsWith('/api/vrm-')){const result=await onVrmRequest(request);return route.fulfill({status:result.status||200,headers,contentType:'application/json',body:JSON.stringify(result.data)});}
  if(failVrm&&request.path==='/api/vrm-fleet')return route.fulfill({status:503,headers,contentType:'application/json',body:JSON.stringify({error:'VRM configuration unavailable'})});
  if(failJobs&&request.path==='/api/jobs')return route.fulfill({status:503,headers,contentType:'application/json',body:JSON.stringify({error:'Fixture unavailable'})});
  const data=request.path==='/api/routers'?{ items: [], source: 'camera_health', gpsAvailable: false, generatedAt: new Date().toISOString() }:request.path.startsWith('/api/vrm-')?config:request.path==='/api/session'?{authorized:true,name:'Fixture user',role:role==='it'?'IT':'Owner',...(role==='it'?{legacyOwner:false}:{}),features:role==='it'?{fleetAccess:true,...features}:features}:request.path==='/api/jobs'?{items:[{id:'11111111-1111-4111-8111-111111111111',jobNumber:'FIX-101',customer:'Fixture customer',site:'Fixture site',status:'unscheduled'}]}:request.path==='/api/quotes'?{items:[{id:'quote-fixture',status:'pending approval'}]}:{items:[]};
  return route.fulfill({headers,contentType:'application/json',body:JSON.stringify(data)});
 });
 await page.goto(origin+'/vision-test');return {frame:page.frameLocator('iframe'),requests};
}

async function openVrm(frame){
 await expect(frame.getByText('OPERATIONS CONNECTED',{exact:true})).toBeVisible();
 await openWorkspace(frame,'Victron VRM');
 await expect(frame.getByRole('heading',{name:'Helios power monitoring'})).toBeVisible();
}
test('All nine verified VRM portals work with sharing disabled',async({page})=>{
 const {frame,requests}=await mount(page,{config:vrmPortalConfig()});await openVrm(frame);
 await expect(frame.getByText('0 embedded dashboards · 9 COS read-only power views.',{exact:false})).toBeVisible();
 const nav=frame.getByRole('navigation',{name:'Helios installations'});
 await expect(nav.getByRole('button')).toHaveCount(9);
 const layout=await nav.evaluate(el=>({display:getComputedStyle(el).display,columns:getComputedStyle(el).gridTemplateColumns.split(' ').length,width:innerWidth}));expect(layout.display).toBe('grid');expect(layout.columns).toBe(layout.width>=1200?9:3);
 for(const unit of vrmPortalConfig().items){
  await nav.getByRole('button',{name:unit.name+' Read-only power',exact:true}).click();
  await expect(frame.getByRole('link',{name:'Open '+unit.name+' in VRM ↗',exact:true})).toHaveAttribute('href',unit.portalUrl);
  await expect(nav.getByRole('button',{name:unit.name+' Read-only power',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(frame.getByRole('definition').filter({hasText:String(unit.installationId)})).toHaveText(String(unit.installationId));
 }
 await expect(frame.locator('iframe.vrm-dashboard')).toHaveCount(0);
 const size=await frame.locator('body').evaluate(()=>({width:innerWidth,content:document.documentElement.scrollWidth}));expect(size.content).toBeLessThanOrEqual(size.width);
 expect(requests.every(r=>r.method==='GET')).toBeTruthy();
});
test('Authorized embedded dashboards follow the selected installation',async({page})=>{
 const config=vrmPortalConfig(JSON.stringify({1022969:'https://vrm.victronenergy.com/installation/1022969/embed/synthetic-only',1022961:'https://vrm.victronenergy.com/installation/1022961/embed/synthetic-only'}));
 const {frame,requests}=await mount(page,{config});await openVrm(frame);
 const iframe=frame.locator('iframe.vrm-dashboard');await expect(iframe).toHaveAttribute('title','HELIOS 001 Victron dashboard');
 await expect(iframe).toHaveAttribute('src',config.items[0].embedUrl);await expect(iframe).toHaveAttribute('referrerpolicy','no-referrer');
 await frame.getByRole('navigation',{name:'Helios installations'}).getByRole('button',{name:'HELIOS 002 Dashboard enabled',exact:true}).click();await expect(iframe).toHaveAttribute('src',config.items[1].embedUrl);
 await frame.getByRole('navigation',{name:'Helios installations'}).getByRole('button',{name:'HELIOS 003 Read-only power',exact:true}).click();await expect(iframe).toHaveCount(0);
 expect(requests.every(r=>r.method==='GET')).toBeTruthy();
});
test('An initial read failure never fabricates fleet installations or dashboards',async({page})=>{
 const {frame}=await mount(page,{failVrm:true});await openVrm(frame);await expect(frame.getByRole('alert')).toContainText('VRM configuration unavailable');await expect(frame.locator('iframe.vrm-dashboard')).toHaveCount(0);await expect(frame.getByRole('navigation',{name:'Helios installations'})).toHaveCount(0);await expect(frame.getByRole('link',{name:'Open in VRM',exact:true})).toBeVisible();
});
test('Dashboard controls resize without losing the selected installation or issuing writes',async({page},testInfo)=>{
 const embeds=Object.fromEntries(vrmPortalConfig().items.map(unit=>[unit.installationId,`https://vrm.victronenergy.com/installation/${unit.installationId}/embed/synthetic-only`]));
 const {frame,requests}=await mount(page,{config:vrmPortalConfig(JSON.stringify(embeds))});await openVrm(frame);
 const dashboard=frame.locator('iframe.vrm-dashboard');
 const compactHeight=await dashboard.evaluate(el=>el.getBoundingClientRect().height);
 const position=await dashboard.evaluate(el=>{const outer=el.parentElement.getBoundingClientRect(),inner=el.getBoundingClientRect();return Math.abs((outer.left+outer.right)/2-(inner.left+inner.right)/2)});expect(position).toBeLessThanOrEqual(2);
 await expect(frame.getByText('9 / 9 configured',{exact:true})).toBeVisible();
 await expect(frame.getByRole('button',{name:'Previous Helios unit',exact:true})).toBeDisabled();
 await frame.getByRole('button',{name:'Expand dashboard',exact:true}).click();
 await expect(frame.getByRole('button',{name:'Compact view',exact:true})).toHaveAttribute('aria-expanded','true');
 expect(await dashboard.evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThan(compactHeight);
 await frame.getByRole('button',{name:'Next Helios unit',exact:true}).click();
 await expect(dashboard).toHaveAttribute('title','HELIOS 002 Victron dashboard');
 await frame.getByRole('button',{name:'Reload view',exact:true}).click();
 await expect(dashboard).toHaveAttribute('title','HELIOS 002 Victron dashboard');
 await frame.getByRole('button',{name:'Compact view',exact:true}).click();
 expect(await dashboard.evaluate(el=>el.getBoundingClientRect().height)).toBe(compactHeight);
 await frame.getByRole('navigation',{name:'Helios installations'}).getByRole('button',{name:'HELIOS 009 Dashboard enabled',exact:true}).click();
 await expect(frame.getByRole('button',{name:'Next Helios unit',exact:true})).toBeDisabled();
 await frame.getByRole('button',{name:'Previous Helios unit',exact:true}).click();
 await expect(dashboard).toHaveAttribute('title','HELIOS 008 Victron dashboard');
 await frame.getByText('Dashboard help & reporting',{exact:true}).click();
 await expect(frame.getByText('For history, alarms, trends, and installation settings,',{exact:false})).toBeVisible();
 const size=await frame.locator('body').evaluate(()=>({width:innerWidth,content:document.documentElement.scrollWidth}));expect(size.content).toBeLessThanOrEqual(size.width);
 expect(requests.every(r=>r.method==='GET')).toBeTruthy();
 if(process.env.COS_LAYOUT_PROOF){await frame.locator('.vrm-workspace').evaluate(el=>el.scrollIntoView({block:'start'}));await page.screenshot({path:`${process.env.COS_LAYOUT_PROOF}/vrm-${testInfo.project.name}.png`,fullPage:true});}
});

const syntheticUnit=(installationId,name,extra={})=>({installationId,name,portalUrl:`https://vrm.victronenergy.com/installation/${installationId}/dashboard`,embedUrl:null,...extra});
const currentSync={state:'current',lastAttemptAt:'2026-10-09T12:00:00Z',lastSuccessAt:'2026-10-09T12:00:00Z',nextSyncAt:'2026-10-09T12:15:00Z',error:null,scheduleActive:true};
const fleet=(items,sync=currentSync)=>({items,sync});
const selectedId=frame=>frame.getByRole('definition').filter({hasText:/^\d+$/});
const fleetButton=frame=>frame.getByRole('button',{name:'Refresh fleet',exact:true});

test('An empty fleet loads safely and explicit discovery can populate eleven arbitrary installations',async({page})=>{
 const items=Array.from({length:11},(_,index)=>syntheticUnit(2100000+index,'Synthetic array '+(index+1)));
 const {frame,requests}=await mount(page,{onVrmRequest:async request=>({data:fleet(request.path.endsWith('/refresh')?items:[])})});
 await openVrm(frame);
 await expect(frame.getByText('No installations in the saved fleet',{exact:true})).toBeVisible();
 await expect(frame.getByRole('button',{name:'Next Helios unit',exact:true})).toHaveCount(0);
 await expect(frame.getByText('Victron Remote Management · 0 installations',{exact:true})).toBeVisible();
 await fleetButton(frame).click();
 const nav=frame.getByRole('navigation',{name:'Helios installations'});
 await expect(nav.getByRole('button')).toHaveCount(11);
 await expect(frame.getByText('Victron Remote Management · 11 installations',{exact:true})).toBeVisible();
 for(let index=0;index<11;index++){
  await expect(selectedId(frame)).toHaveText(String(items[index].installationId));
  if(index<10)await frame.getByRole('button',{name:'Next Helios unit',exact:true}).click();
 }
 await expect(frame.getByRole('button',{name:'Next Helios unit',exact:true})).toBeDisabled();
 await frame.getByRole('button',{name:'Previous Helios unit',exact:true}).click();
 await expect(selectedId(frame)).toHaveText(String(items[9].installationId));
 expect(requests.filter(request=>request.path.startsWith('/api/vrm-')).map(request=>request.path)).toEqual(['/api/vrm-fleet','/api/vrm-fleet/refresh']);
 expect(requests.every(request=>request.method==='GET')).toBeTruthy();
 const size=await nav.evaluate(()=>({width:innerWidth,content:document.documentElement.scrollWidth}));expect(size.content).toBeLessThanOrEqual(size.width);
});

test('Selection follows immutable installation IDs across duplicate names, gaps, renames and reordered refreshes',async({page})=>{
 const a=syntheticUnit(2200001,'HELIOS 002',{number:2});
 const b=syntheticUnit(2200002,'HELIOS 007',{number:7,embedUrl:'https://vrm.victronenergy.com/installation/2200002/embed/synthetic-only'});
 const c=syntheticUnit(2200003,'HELIOS 007',{number:7});
 let items=[a,b,c];
 const {frame}=await mount(page,{onVrmRequest:async()=>({data:fleet(items)})});await openVrm(frame);
 const nav=frame.getByRole('navigation',{name:'Helios installations'});
 await nav.getByRole('button',{name:'HELIOS 007 Installation 2200002 Dashboard enabled',exact:true}).click();
 await expect(selectedId(frame)).toHaveText('2200002');
 items=[{...c,name:'HELIOS 002'},{...b,name:'Renamed solar installation'},a];
 await fleetButton(frame).click();
 await expect(selectedId(frame)).toHaveText('2200002');
 await expect(frame.getByRole('heading',{name:'Renamed solar installation',exact:true})).toBeVisible();
 await expect(frame.locator('iframe.vrm-dashboard')).toHaveAttribute('src',b.embedUrl);
 await expect(nav.getByRole('button',{name:'Renamed solar installation Dashboard enabled',exact:true})).toHaveAttribute('aria-pressed','true');
 await frame.getByRole('button',{name:'Next Helios unit',exact:true}).click();
 await expect(selectedId(frame)).toHaveText('2200001');
 await expect(frame.getByRole('button',{name:'Next Helios unit',exact:true})).toBeDisabled();
 await frame.getByRole('button',{name:'Previous Helios unit',exact:true}).click();
 await expect(selectedId(frame)).toHaveText('2200002');
});

test('Installation bookmarks select by ID and ignore misleading legacy unit numbers',async({page})=>{
 const items=[syntheticUnit(2300001,'Unrelated installation',{number:1}),syntheticUnit(2300002,'Named site',{number:99})];
 const {frame}=await mount(page,{config:fleet(items),initialHash:'#victron-vrm?installationId=2300002'});
 await expect(frame.getByRole('heading',{name:'Helios power monitoring'})).toBeVisible();
 await expect(selectedId(frame)).toHaveText('2300002');
 await frame.getByRole('button',{name:'Previous Helios unit',exact:true}).click();
 await expect(selectedId(frame)).toHaveText('2300001');
 await expect.poll(()=>frame.locator('body').evaluate(()=>location.hash)).toBe('#victron-vrm?installationId=2300001');
 await frame.locator('body').evaluate(()=>{location.hash='#victron-vrm?installationId=2300002';});
 await expect(selectedId(frame)).toHaveText('2300002');
});

test('Refresh errors retain the selected saved fleet and embeds with an explicit stale warning',async({page})=>{
 const item=syntheticUnit(2400001,'Saved installation',{embedUrl:'https://vrm.victronenergy.com/installation/2400001/embed/synthetic-only'});
 let fail=false;
 const {frame}=await mount(page,{onVrmRequest:async()=>fail?{status:503,data:{error:'Synthetic discovery unavailable'}}:{data:fleet([item])}});await openVrm(frame);
 await expect(selectedId(frame)).toHaveText('2400001');
 fail=true;await fleetButton(frame).click();
 await expect(frame.getByRole('alert')).toContainText('Showing the last successfully loaded fleet');
 await expect(selectedId(frame)).toHaveText('2400001');
 await expect(frame.locator('iframe.vrm-dashboard')).toHaveAttribute('src',item.embedUrl);
 await expect(frame.getByRole('link',{name:'Open Saved installation in VRM ↗',exact:true})).toHaveAttribute('href',item.portalUrl);
 fail=false;await fleetButton(frame).click();await expect(frame.getByRole('alert')).toHaveCount(0);
});

test('Backend stale and unavailable records retain IDs without manufacturing current data',async({page})=>{
 const item=syntheticUnit(2500001,'Unavailable installation',{available:false,lastSeenAt:'2026-10-08T12:00:00Z'});
 const {frame}=await mount(page,{config:fleet([item],{...currentSync,state:'stale',error:'Victron could not be reached.'})});await openVrm(frame);
 await expect(frame.getByText('Fleet sync is delayed. Showing the last saved installations.',{exact:false})).toBeVisible();
 await expect(frame.getByText('Unavailable in the latest fleet sync',{exact:true})).toBeVisible();
 await expect(frame.locator('iframe.vrm-dashboard')).toHaveCount(0);
 await expect(selectedId(frame)).toHaveText('2500001');
 await expect(frame.getByRole('link',{name:'Open Unavailable installation in VRM ↗',exact:true})).toHaveAttribute('href',item.portalUrl);
});

test('Authorization failure clears previously loaded installation details and approved sharing links',async({page})=>{
 const item=syntheticUnit(2600001,'Private installation',{embedUrl:'https://vrm.victronenergy.com/installation/2600001/embed/synthetic-only'});
 let authorized=true;
 const {frame}=await mount(page,{onVrmRequest:async()=>authorized?{data:fleet([item])}:{status:403,data:{error:'Owner access required'}}});await openVrm(frame);
 await expect(frame.locator('iframe.vrm-dashboard')).toHaveCount(1);
 authorized=false;await fleetButton(frame).click();
 await expect(frame.getByRole('alert')).toContainText('Your session changed');
 await expect(frame.getByRole('navigation',{name:'Helios installations'})).toHaveCount(0);
 await expect(frame.locator('iframe.vrm-dashboard')).toHaveCount(0);
 await expect(frame.getByRole('heading',{name:'Private installation',exact:true})).toHaveCount(0);
});

test('A selected installation removed from the cache falls back safely, including an empty next response',async({page})=>{
 let items=[syntheticUnit(2700001,'First installation'),syntheticUnit(2700002,'Second installation')];
 const {frame}=await mount(page,{onVrmRequest:async()=>({data:fleet(items)})});await openVrm(frame);
 await frame.getByRole('button',{name:'Next Helios unit',exact:true}).click();
 items=[items[0]];await fleetButton(frame).click();
 await expect(selectedId(frame)).toHaveText('2700001');
 await expect(frame.getByRole('button',{name:'Next Helios unit',exact:true})).toBeDisabled();
 items=[];await fleetButton(frame).click();
 await expect(frame.getByText('No installations in the saved fleet',{exact:true})).toBeVisible();
 await expect(frame.getByRole('navigation',{name:'Helios installations'})).toHaveCount(0);
});

test('Repeated refresh clicks share one in-flight request and preserve a newer user selection',async({page})=>{
 const start=Date.parse('2026-10-20T12:00:00Z');
 await page.clock.install({time:new Date(start-60000)});await page.clock.pauseAt(new Date(start));
 const items=[syntheticUnit(2800001,'First installation'),syntheticUnit(2800002,'Second installation')];
 let release;
 let refreshes=0;
 const {frame,requests}=await mount(page,{onVrmRequest:async request=>{
  if(request.path.endsWith('/refresh')){refreshes++;await new Promise(resolve=>{release=resolve;});}
  return {data:fleet(items)};
 }});await openVrm(frame);
 await expect(fleetButton(frame)).toBeEnabled();
 await page.clock.fastForward(59_000);
 await fleetButton(frame).evaluate(button=>{button.click();button.click();button.click();});
 await expect.poll(()=>refreshes).toBe(1);
 await page.clock.fastForward(1_000);
 expect(requests.filter(request=>request.path==='/api/vrm-fleet')).toHaveLength(1);
 await expect(frame.getByRole('button',{name:'Checking fleet…',exact:true})).toBeDisabled();
 await frame.getByRole('button',{name:'Next Helios unit',exact:true}).click();
 release();
 await expect(fleetButton(frame)).toBeEnabled();
 await expect(selectedId(frame)).toHaveText('2800002');
 expect(refreshes).toBe(1);
});

test('Late requests cannot repopulate an unmounted or newly reopened workspace',async({page})=>{
 let release;
 let reads=0;
 const {frame}=await mount(page,{onVrmRequest:async request=>{
  if(request.path.endsWith('/refresh')){await new Promise(resolve=>{release=resolve;});return {data:fleet([syntheticUnit(2900001,'Old delayed installation')])};}
  reads++;return {data:fleet([syntheticUnit(2900000+reads,'Current installation '+reads)])};
 }});await openVrm(frame);
 await expect(selectedId(frame)).toHaveText('2900001');
 await fleetButton(frame).click();await expect.poll(()=>typeof release).toBe('function');
 await openWorkspace(frame,'InHand Routers');
 await expect(frame.getByRole('heading',{name:'Helios power monitoring'})).toHaveCount(0);
 await openWorkspace(frame,'Victron VRM');
 await expect(frame.getByRole('heading',{name:'Current installation 2',exact:true})).toBeVisible();
 release();
 await expect(fleetButton(frame)).toBeEnabled();
 await expect(selectedId(frame)).toHaveText('2900002');
 await expect(frame.getByRole('heading',{name:'Old delayed installation',exact:true})).toHaveCount(0);
});

test('The mounted visible workspace polls saved data every minute without discovery or background reads',async({page})=>{
 await page.clock.install();
 const {frame,requests}=await mount(page,{config:fleet([syntheticUnit(3000001,'Polling installation')])});await openVrm(frame);
 const reads=()=>requests.filter(request=>request.path==='/api/vrm-fleet').length;
 await expect.poll(reads).toBe(1);
 await page.clock.fastForward(60_000);await expect.poll(reads).toBe(2);await expect(fleetButton(frame)).toBeEnabled();
 await frame.locator('body').evaluate(()=>Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'}));
 await page.clock.fastForward(120_000);expect(reads()).toBe(2);
 await frame.locator('body').evaluate(()=>Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'}));
 await page.clock.fastForward(60_000);await expect.poll(reads).toBe(3);await expect(fleetButton(frame)).toBeEnabled();
 await page.locator('iframe').evaluate(frame=>{frame.style.display='none';});
 await page.clock.fastForward(120_000);expect(reads()).toBe(3);
 await page.locator('iframe').evaluate(frame=>{frame.style.display='';});
 await openWorkspace(frame,'InHand Routers');
 await page.clock.fastForward(120_000);expect(reads()).toBe(3);
 expect(requests.some(request=>request.path==='/api/vrm-fleet/refresh')).toBeFalsy();
});

for(const capability of ['omitted','denied'])test('IT with '+capability+' Victron capability never requests or exposes Victron data',async({page})=>{
 const {frame,requests}=await mount(page,{role:'it',mode:'fleet',features:capability==='denied'?{vrmRead:false}:{},initialHash:'#victron-vrm',onVrmRequest:async()=>{throw Error('IT without explicit Victron capability must never request Victron data');}});
 await expect(frame.getByRole('heading',{name:'Helios power monitoring'})).toHaveCount(0);
 await expect.poll(()=>frame.locator('body').evaluate(()=>location.hash)).toBe('#fleet-dashboard');
 await expect(frame.getByRole('region',{name:'COS Fleet Dashboard',exact:true})).toBeVisible();
 await expect(frame.getByRole('navigation',{name:'COS Operations',exact:true}).getByRole('button',{name:'Victron Power',exact:true})).toHaveCount(0);
 expect(requests.some(request=>request.path.startsWith('/api/vrm-'))).toBeFalsy();
 expect(requests.every(request=>request.method==='GET')).toBe(true);
});

test('IT with explicit Victron read capability reads power without administering it',async({page})=>{
 const {frame,requests}=await mount(page,{role:'it',mode:'fleet',features:{vrmRead:true},initialHash:'#victron-vrm',config:fleet([syntheticUnit(3000101,'Synthetic authorized IT installation')])});
 // Power belongs with the stand it is on, so IT reads it where the owner does.
 await expect.poll(()=>frame.locator('body').evaluate(()=>location.hash)).toBe('#victron-vrm');
 await expect(frame.getByRole('heading',{name:'Helios power monitoring'})).toHaveCount(1);
 if(page.viewportSize().width<=700)await frame.getByRole('button',{name:'More',exact:true}).first().click();
 await expect(frame.getByRole('navigation',{name:'COS Operations',exact:true}).getByRole('button',{name:'Victron Power',exact:true})).toHaveCount(1);
 // Administering the provider is not reading it: no forced provider refresh.
 expect(requests.every(request=>request.method==='GET')).toBe(true);
 expect(requests.some(request=>request.path==='/api/vrm-fleet/refresh')).toBe(false);
});

test('Legacy numeric shortcuts resolve only a unique full Helios name and then retain its ID',async({page})=>{
 let items=[syntheticUnit(3100001,'Unrelated label',{number:1}),syntheticUnit(3100002,'HELIOS 001',{number:12})];
 const {frame}=await mount(page,{onVrmRequest:async()=>({data:fleet(items)})});await openVrm(frame);
 await expect(selectedId(frame)).toHaveText('3100002');
 items=[items[0],{...items[1],name:'Renamed legacy installation'}];
 await fleetButton(frame).click();
 await expect(selectedId(frame)).toHaveText('3100002');
 await expect(frame.getByRole('heading',{name:'Renamed legacy installation',exact:true})).toBeVisible();
});

test('An initial failed read recovers through one explicit fleet refresh',async({page})=>{
 const {frame,requests}=await mount(page,{onVrmRequest:async request=>request.path.endsWith('/refresh')?{data:fleet([syntheticUnit(3200001,'Recovered installation')])}:{status:503,data:{error:'Synthetic initial read failed'}}});await openVrm(frame);
 await expect(frame.getByRole('alert')).toContainText('Synthetic initial read failed');
 await expect(frame.getByRole('navigation',{name:'Helios installations'})).toHaveCount(0);
 await fleetButton(frame).click();
 await expect(selectedId(frame)).toHaveText('3200001');await expect(frame.getByRole('alert')).toHaveCount(0);
 expect(requests.filter(request=>request.path.startsWith('/api/vrm-')).map(request=>request.path)).toEqual(['/api/vrm-fleet','/api/vrm-fleet/refresh']);
});

test('Overview Battery & solar opens the saved fleet and new installations arrive without discovery',async({page})=>{
 await page.clock.install({time:new Date('2026-10-09T12:00:00Z')});await page.clock.pauseAt(new Date('2026-10-09T12:00:00Z'));
 let items=[syntheticUnit(3300001,'Initial installation')];
 const {frame,requests}=await mount(page,{initialHash:'#today',onVrmRequest:async()=>({data:fleet(items)})});
 await frame.getByRole('navigation',{name:'Equipment systems'}).getByRole('button',{name:'Battery & solar',exact:true}).click();
 const installations=frame.getByRole('navigation',{name:'Helios installations'}).getByRole('button');
 await expect(installations).toHaveCount(1);
 items=Array.from({length:11},(_,index)=>syntheticUnit(3300001+index,'Synthetic power array '+index));
 await page.clock.runFor(60000);
 await expect(installations).toHaveCount(11);
 expect(requests.filter(request=>request.path.startsWith('/api/vrm-')).map(request=>request.path)).toEqual(['/api/vrm-fleet','/api/vrm-fleet']);
 expect(requests.every(request=>request.method==='GET')).toBe(true);
});

test('An old backend supports the new workspace through 404-only legacy fallback',async({page})=>{
 const legacy=vrmPortalConfig(JSON.stringify({1022969:'https://vrm.victronenergy.com/installation/1022969/embed/synthetic-only'}));
 const {frame,requests}=await mount(page,{onVrmRequest:async request=>request.path==='/api/vrm-portal'?{data:{items:legacy.items}}:{status:404,data:{error:'Route unavailable on synthetic old backend'}}});await openVrm(frame);
 await expect(frame.getByRole('navigation',{name:'Helios installations'}).getByRole('button')).toHaveCount(9);
 await expect(frame.locator('iframe.vrm-dashboard')).toHaveAttribute('src',legacy.items[0].embedUrl);
 await expect(frame.getByText('Automatic fleet sync is not configured.',{exact:false})).toBeVisible();
 await fleetButton(frame).click();await expect(fleetButton(frame)).toBeEnabled();
 expect(requests.filter(request=>request.path.startsWith('/api/vrm-')).map(request=>request.path)).toEqual(['/api/vrm-fleet','/api/vrm-portal','/api/vrm-fleet/refresh','/api/vrm-portal']);
});

test('A forbidden dynamic fleet never falls back to a legacy installation list',async({page})=>{
 const {frame,requests}=await mount(page,{onVrmRequest:async request=>request.path==='/api/vrm-portal'?{data:vrmPortalConfig()}:{status:403,data:{error:'Synthetic Owner fleet access denied'}}});
 // The initial VRM read can quarantine the shell before its connected heading renders.
 await expectOperationsReloadRequired(frame);
 await expect(frame.getByRole('navigation',{name:'Helios installations'})).toHaveCount(0);
 await expect(frame.getByRole('heading',{name:'Helios power monitoring'})).toHaveCount(0);await expect(fleetButton(frame)).toHaveCount(0);
 await page.reload();await expectOperationsReloadRequired(frame);await expect(fleetButton(frame)).toHaveCount(0);
 expect(requests.filter(request=>request.path.startsWith('/api/vrm-')).map(request=>request.path)).toEqual(['/api/vrm-fleet','/api/vrm-fleet']);
});

test('Overview Battery & solar uses 404-only saved-fleet fallback and hard-stops on a later denial',async({page})=>{
 await page.clock.install({time:new Date('2026-10-09T12:00:00Z')});await page.clock.pauseAt(new Date('2026-10-09T12:00:00Z'));
 let forbidden=false;
 const {frame,requests}=await mount(page,{initialHash:'#today',onVrmRequest:async request=>request.path==='/api/vrm-portal'?{data:{items:vrmPortalConfig().items}}:{status:forbidden?403:404,data:{error:forbidden?'Synthetic access denied':'Route unavailable'}}});
 await frame.getByRole('navigation',{name:'Equipment systems'}).getByRole('button',{name:'Battery & solar',exact:true}).click();
 await expect(frame.getByRole('navigation',{name:'Helios installations'}).getByRole('button')).toHaveCount(9);
 expect(requests.filter(request=>request.path.startsWith('/api/vrm-')).map(request=>request.path)).toEqual(['/api/vrm-fleet','/api/vrm-portal']);
 forbidden=true;await page.clock.runFor(60000);
 await expectOperationsReloadRequired(frame);await expect(frame.locator('.vrm-workspace')).toHaveCount(0);await expect(fleetButton(frame)).toHaveCount(0);await expect(frame.getByRole('navigation',{name:'Helios installations'})).toHaveCount(0);
 // Retained static navigation stays generation-fenced after genuine denial.
 const sidebarPower=frame.getByRole('navigation',{name:'COS Operations',exact:true}).getByRole('button',{name:'Victron Power',exact:true});
 if(await sidebarPower.isVisible())await sidebarPower.click();
 await expectOperationsReloadRequired(frame);await expect(frame.locator('.vrm-workspace')).toHaveCount(0);await expect(frame.getByRole('navigation',{name:'Helios installations'})).toHaveCount(0);
 expect(requests.filter(request=>request.path.startsWith('/api/vrm-')).map(request=>request.path)).toEqual(['/api/vrm-fleet','/api/vrm-portal','/api/vrm-fleet']);
 expect(requests.every(request=>request.method==='GET')).toBe(true);
});

test('Overview power shortcut follows the saved fleet when new installations arrive',async({page})=>{
 let items=[syntheticUnit(3300001,'Initial installation')];
 const {frame}=await mount(page,{initialHash:'#today',onVrmRequest:async()=>({data:fleet(items)})});
 await frame.getByRole('button',{name:'Battery & solar',exact:true}).click();
 const dashboard=frame.getByRole('region',{name:'Victron VRM Helios fleet',exact:true});
 await expect(dashboard.getByRole('navigation',{name:'Helios installations'}).getByRole('button')).toHaveCount(1);
 await expect(dashboard).toContainText('1 installation');
 items=Array.from({length:11},(_,index)=>syntheticUnit(3300001+index,'Synthetic power array '+index));
 await dashboard.getByRole('button',{name:'Refresh fleet',exact:true}).click();
 await expect(dashboard).toContainText('11 installations');
 await expect(frame.getByRole('navigation',{name:'Helios installations'}).getByRole('button')).toHaveCount(11);
});

test('The dashboard uses old-backend fallback only for an absent dynamic fleet route',async({page})=>{
 let forbidden=false;
 const {frame,requests}=await mount(page,{initialHash:'#today',onVrmRequest:async request=>request.path==='/api/vrm-portal'?{data:{items:vrmPortalConfig().items}}:{status:forbidden?403:404,data:{error:forbidden?'Synthetic access denied':'Route unavailable'}}});
 await frame.getByRole('button',{name:'Battery & solar',exact:true}).click();
 const dashboard=frame.getByRole('region',{name:'Victron VRM Helios fleet',exact:true});
 await expect(dashboard).toContainText('9 installations');
 await expect(frame.getByRole('navigation',{name:'Helios installations'}).getByRole('button')).toHaveCount(9);
 expect(requests.filter(request=>request.path.startsWith('/api/vrm-')).map(request=>request.path)).toEqual(['/api/vrm-fleet','/api/vrm-portal']);
 forbidden=true;await dashboard.getByRole('button',{name:'Refresh fleet',exact:true}).click();
 await expectOperationsReloadRequired(frame);await expect(dashboard).toHaveCount(0);await expect(dashboard.getByRole('button',{name:'Refresh fleet',exact:true})).toHaveCount(0);await expect(frame.getByRole('navigation',{name:'Helios installations'})).toHaveCount(0);
 // Static navigation is not private fleet content. Even its retained desktop
 // button must remain generation-fenced and cannot reopen or reread the fleet.
 const sidebarPower=frame.getByRole('navigation',{name:'COS Operations',exact:true}).getByRole('button',{name:'Victron Power',exact:true});
 if(await sidebarPower.isVisible())await sidebarPower.click();
 await expectOperationsReloadRequired(frame);await expect(dashboard).toHaveCount(0);await expect(frame.getByRole('navigation',{name:'Helios installations'})).toHaveCount(0);
 expect(requests.filter(request=>request.path.startsWith('/api/vrm-')).map(request=>request.path)).toEqual(['/api/vrm-fleet','/api/vrm-portal','/api/vrm-fleet/refresh']);
});

function powerFixture(item,{stale=false}={}){
 const observedAt=new Date(Date.now()-(stale?46*60*1000:60*1000)).toISOString();
 return {installationId:item.installationId,name:item.name,lastAttemptAt:new Date().toISOString(),errorCode:null,measurements:[
  {metric:'battery_soc',value:98.5,unit:'%',source:'system',instance:0,observedAt},
  {metric:'battery_voltage',value:24.9,unit:'V',source:'system',instance:0,observedAt},
  {metric:'solar_power',value:0,unit:'W',source:'system',instance:0,observedAt},
  {metric:'load_power',value:33.3,unit:'W',source:'system',instance:0,observedAt},
 ]};
}
test('Owner refresh distinguishes a newer Helios power measurement from just a newer fleet sync',async({page})=>{
 const unit=syntheticUnit(3700007,'HELIOS 007');
 let power=powerFixture(unit,{stale:true}), attempt=0;
 power.measurements[0].value=31.5;
 const {frame,requests}=await mount(page,{onVrmRequest:async request=>{
   if(request.path.endsWith('/refresh')&&++attempt===2)power=powerFixture(unit);
   return {data:{...fleet([unit],{...currentSync,lastSuccessAt:new Date(Date.now()+attempt*1000).toISOString()}),power:[power]}};
 }});
 await openVrm(frame);
 const charge=frame.getByRole('article',{name:'Battery charge'}).locator('.vrm-native-value');
 await expect(charge).toHaveText('31.5 %');
 await fleetButton(frame).click();
 await expect(frame.getByText('No newer power readings. Showing the latest saved readings.',{exact:true})).toBeVisible();
 await expect(charge).toHaveText('31.5 %');
 await fleetButton(frame).click();
 await expect(frame.getByText('Newer power readings received for 1 installation.',{exact:true})).toBeVisible();
 await expect(charge).toHaveText('98.5 %');
 expect(requests.filter(request=>request.path==='/api/vrm-fleet/refresh')).toHaveLength(2);
 const size=await frame.locator('body').evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
 expect(size[0]).toBeLessThanOrEqual(size[1]);
});
// Full-page screenshots of the outer host do not scroll the native iframe. Capture
// each real card and caption at the project's unchanged width, with viewport context.
async function captureNativePower(page,panel,testInfo,prefix){
 const viewport=testInfo.project.use.viewport;
 expect(page.viewportSize()).toEqual(viewport);
 expect(await panel.evaluate(()=>innerWidth)).toBe(viewport.width);
 const capture=async(target,label)=>{
  await target.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
  await expect(target).toBeInViewport({ratio:1});
  const path=prefix+'-'+testInfo.project.name+'-'+label;
  await page.screenshot({path:testInfo.outputPath(path+'-viewport.png'),fullPage:false});
  await target.screenshot({path:testInfo.outputPath(path+'-detail.png')});
  expect(page.viewportSize()).toEqual(viewport);
 };
 await capture(panel.locator('.vrm-native-heading'),'power-overview');
 for(const [label,key] of [
  ['Solar generation','solar-generation'],['Battery charge','battery-charge'],
  ['DC system power','dc-system-power'],['Battery voltage','battery-voltage'],
  ['Battery current','battery-current-missing'],['Battery power','battery-power-missing'],
 ]){
  const card=panel.getByRole('article',{name:label,exact:true});
  const readings=card.locator('.vrm-native-reading');
  if(await readings.count()){
   for(const reading of await readings.all()){
    await expect(reading.locator('.vrm-native-value')).not.toBeEmpty();
    await expect(reading.locator('p')).toContainText('Saved reading · ');
    await expect(reading.locator('.vrm-native-source')).toHaveText(/^(system|battery) · instance \d+$/);
   }
  }else{
   await expect(card.locator('.vrm-native-value')).toHaveText('—');
   await expect(card).toContainText('Not reported');
  }
  await capture(card,key);
 }
 const captions=panel.locator('.vrm-native-caption');
 await expect(captions).toHaveCount(3);
 await expect(captions.nth(0)).toContainText('not a live Remote Console');
 await expect(captions.nth(1)).toContainText('Missing measurements stay blank');
 await expect(captions.nth(2)).toContainText('DC system power is not total site consumption');
 for(const [index,key] of ['saved-data-context','freshness-and-missing-data','source-provenance'].entries()){
  await capture(captions.nth(index),key);
 }
}
for(const role of ['owner'])test(`${role} sees read-only power for 010, 011 and a newly discovered installation without sharing`,async({page},testInfo)=>{
 let items=[syntheticUnit(3000010,'HELIOS 010'),syntheticUnit(3000011,'HELIOS 011')];
 const {frame,requests}=await mount(page,{role,mode:role==='it'?'fleet':'owner',features:role==='it'?{vrmRead:true}:undefined,onVrmRequest:async()=>({data:{...fleet(items),power:items.map(item=>powerFixture(item))}})});await openVrm(frame);
 for(const item of items){
  await frame.getByRole('navigation',{name:'Helios installations'}).getByRole('button',{name:item.name+' Read-only power',exact:true}).click();
  const panel=frame.getByRole('region',{name:item.name+' read-only power dashboard'});
  await expect(panel).toBeVisible();await expect(panel.getByRole('article',{name:'Battery charge'})).toContainText('98.5');
  await expect(panel.getByRole('article',{name:'Solar generation'})).toContainText('0 W');
  await expect(panel.getByRole('article',{name:'Battery current'})).toContainText('Not reported');
  await expect(panel.getByText('Recent saved readings',{exact:true})).toBeVisible();
 }
 items=[...items,syntheticUnit(3000123,'HELIOS 012')];
 await frame.getByRole('button',{name:role==='it'?'Reload saved fleet':'Refresh fleet',exact:true}).click();
 await frame.getByRole('navigation',{name:'Helios installations'}).getByRole('button',{name:'HELIOS 012 Read-only power',exact:true}).click();
 await expect(frame.getByRole('region',{name:'HELIOS 012 read-only power dashboard'})).toBeVisible();
 await expect(frame.locator('iframe.vrm-dashboard')).toHaveCount(0);
 const size=await frame.locator('body').evaluate(()=>({width:innerWidth,content:document.documentElement.scrollWidth}));expect(size.content).toBeLessThanOrEqual(size.width);
 expect(requests.every(r=>r.method==='GET')).toBeTruthy();
 if(role==='it')expect(requests.every(r=>r.path!=='/api/vrm-fleet/refresh')).toBeTruthy();
 await page.screenshot({path:testInfo.outputPath('vrm-native-readonly-dashboard.png'),fullPage:true});
 await captureNativePower(page,frame.getByRole('region',{name:'HELIOS 012 read-only power dashboard'}),testInfo,'vrm-native-'+role+'-helios-012');
 expect(requests.every(r=>r.method==='GET')).toBeTruthy();
 if(role==='it')expect(requests.every(r=>r.path!=='/api/vrm-fleet/refresh')).toBeTruthy();
});
test('Native power is marked stale, survives a temporary read failure, clears on authorization loss',async({page})=>{
 const item=syntheticUnit(3000010,'HELIOS 010');let status=200;
 const {frame}=await mount(page,{onVrmRequest:async()=>status===200?{data:{...fleet([item]),power:[powerFixture(item,{stale:true})]}}:{status,data:{error:'Synthetic read failed'}}});await openVrm(frame);
 const panel=frame.getByRole('region',{name:'HELIOS 010 read-only power dashboard'});
 await expect(panel.getByText('Saved readings · some are stale',{exact:true})).toBeVisible();
 status=503;await fleetButton(frame).click();await expect(panel.getByText('Readings could not be refreshed',{exact:true})).toBeVisible();
 await expect(panel.getByRole('article',{name:'Battery charge'})).toContainText('98.5');
 status=403;await fleetButton(frame).click();await expect(panel).toHaveCount(0);
});

for(const trigger of ['private-event','verified-parent-message'])test(`Native telemetry clears immediately and rejects delayed reads after ${trigger}`,async({page})=>{
 const item=syntheticUnit(3000999,'HELIOS 099');let release,hold=false;
 const {frame,requests}=await mount(page,{onVrmRequest:async()=>{if(hold)await new Promise(resolve=>{release=resolve});return {data:{...fleet([item]),power:[powerFixture(item)]}};}});await openVrm(frame);
 const panel=frame.getByRole('region',{name:'HELIOS 099 read-only power dashboard'});await expect(panel).toBeVisible();
 // The session fence may cancel an obsolete body before it finishes. Observe
 // either transport outcome, then prove neither can refill private telemetry.
 let settled=0;
 const completed=request=>{if(request.url()===edge&&request.method()==='POST'&&request.postDataJSON()?.path==='/api/vrm-fleet/refresh')settled++;};
 page.on('requestfinished',completed);page.on('requestfailed',completed);
 hold=true;await fleetButton(frame).click();await expect.poll(()=>Boolean(release)).toBe(true);
 if(trigger==='private-event')await frame.locator('body').evaluate(()=>window.dispatchEvent(new Event('cos-private-data-invalidated')));
 else await page.evaluate(()=>document.querySelector('iframe').contentWindow.postMessage({type:'COS_OPERATIONS_HIDE_PRIVATE_EVIDENCE'},location.origin));
 await expect(panel).toHaveCount(0);
 if(trigger==='private-event')await expectOperationsReloadRequired(frame);
 else await expect(frame.getByRole('alert')).toContainText('Your session changed');
 release();await expect.poll(()=>settled).toBe(1);page.off('requestfinished',completed);page.off('requestfailed',completed);await frame.locator('body').evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await expect(frame.getByRole('navigation',{name:'Helios installations'})).toHaveCount(0);
 // A healthy parent hide clears this workspace locally; untyped auth loss
 // quarantines the entire private subtree and removes its refresh control.
 if(trigger==='private-event')await expect(fleetButton(frame)).toHaveCount(0);
 else await expect(fleetButton(frame)).toBeDisabled();
 await expect(frame.getByText('98.5',{exact:false})).toHaveCount(0);expect(requests.every(r=>r.method==='GET')).toBeTruthy();
});

test('Native charge keeps distinct battery and system sources visible without an aggregate',async({page},testInfo)=>{
 const item=syntheticUnit(3000998,'HELIOS 098');const power=powerFixture(item);
 power.measurements.push({metric:'battery_soc',value:42,unit:'%',source:'battery',instance:278,observedAt:power.measurements[0].observedAt});
 const {frame,requests}=await mount(page,{onVrmRequest:async()=>({data:{...fleet([item]),power:[power]}})});await openVrm(frame);
 const card=frame.getByRole('article',{name:'Battery charge',exact:true});
 await expect(card).toContainText('Separate source readings · no combined charge');
 await expect(card.locator('.vrm-native-reading')).toHaveCount(2);
 await expect(card.locator('.vrm-native-reading').filter({hasText:'battery · instance 278'})).toContainText('42');
 await expect(card.locator('.vrm-native-reading').filter({hasText:'system · instance 0'})).toContainText('98.5');
 expect(requests.every(r=>r.method==='GET')).toBeTruthy();
 await page.screenshot({path:testInfo.outputPath('vrm-native-distinct-charge-sources.png'),fullPage:true});
 await captureNativePower(page,frame.getByRole('region',{name:'HELIOS 098 read-only power dashboard'}),testInfo,'vrm-native-distinct-charge-sources');
 expect(requests.every(r=>r.method==='GET')).toBeTruthy();
});
