import {test,expect} from '@playwright/test';
import {mountFleet} from './fleet-dashboard-fixtures.mjs';
import {fieldProductFixture} from './fixtures/mhelp-field-health-fixtures.mjs';
import {completedBoard} from '../durable-board/project.ts';
test('reopening restores server counts, retains failures, replaces one completed batch and exposes unit history',async({page})=>{
 const f=fieldProductFixture(),features={durableFleetBoard:false};
 const {app,state}=await mountFleet(page,false,{field:f.field,health:f.health,productConnections:f.connections,features,skipInitialFieldCount:true,advancingClock:true});
 const first=completedBoard(f.health,f.field,f.connections,null,f.now);
 let value={contract:'COS_DURABLE_FLEET_RESPONSE_V1',latest:{id:'completed-1',payload:first},refresh:{state:'completed'},history:[{id:'00000000-0000-4000-8000-000000000001',state:'completed',finished_at:first.fleet.readAt,counts:first.counts}]};
 const calls=[];
 await page.route('**/functions/v1/cos-operations-pages',async route=>{
  if(route.request().method()!=='POST')return route.fallback();const req=route.request().postDataJSON();
  if(!req.path.startsWith('/api/fleet-saved-board'))return route.fallback();calls.push(req);
  const data=req.path.includes('/history/')?{completedAt:first.fleet.readAt,units:first.units}:value;
  return route.fulfill({headers:{'access-control-allow-origin':'http://127.0.0.1:4173'},json:data});
 });
 await expect(app.locator('.cos-equipment-total-helios .cos-total-status-online b')).toHaveText('1');
 // Reproduce the real large-fleet phone case: compact counts survive locally
 // while the full presentation is absent. The server board must restore the
 // complete Fleet instead of blanking the cards to dashes.
 await app.locator('body').evaluate(()=>{for(const key of Object.keys(localStorage))if(key.startsWith('cos-saved-fleet-presentation-v1:'))localStorage.removeItem(key);});
 features.durableFleetBoard=true;
 const before=state.calls.length;await page.reload();
 const board=app.getByRole('region',{name:'COS Fleet Dashboard',exact:true});
 const online=board.locator('.cos-equipment-total-helios .cos-total-status-online b');
 const offline=board.locator('.cos-equipment-total-helios .cos-total-status-offline b');
 await expect(online).toHaveText('1');await expect(board.getByRole('region',{name:'Saved fleet updates'})).toContainText('Closing the app keeps this record');
 expect(calls.some(c=>c.path==='/api/fleet-saved-board'&&c.method==='GET')).toBe(true);
 expect(calls.some(c=>c.method==='POST')).toBe(false);
 await page.clock.fastForward(9*60000);await expect(online).toHaveText('1');expect(calls.some(c=>c.method==='POST')).toBe(false);
 await page.clock.fastForward(2*60000);await expect(online).toHaveText('1');await expect.poll(()=>calls.some(c=>c.path==='/api/fleet-saved-board/refresh'&&c.method==='POST')).toBe(true);
 expect(state.calls.slice(before).filter(c=>['/api/field-map','/api/camera-health/summary-v3','/api/product-connections'].includes(c.path))).toHaveLength(0);
 value={...value,refresh:{state:'failed',error:'source_read_failed'}};
 await board.getByRole('button',{name:/Refresh data/}).click();await expect(board.getByRole('region',{name:'Saved fleet updates'})).toContainText('Update incomplete');await expect(online).toHaveText('1');
 // The replacement is a later real observation, not a future-dated board.
 await page.clock.fastForward(14*60000);
 const completedAt=await app.locator('body').evaluate(()=>Date.now());
 const stamp=new Date(completedAt).toISOString();const map=structuredClone(f.field),receipt=structuredClone(f.connections);map.uploadInventory.receivedAt=stamp;map.generatedAt=stamp;receipt.trackerVerifiedAt=stamp;
 for(const p of receipt.items)if(p.checkedAt)p.checkedAt=stamp;
 receipt.items.find(p=>p.productId==='1001').status='offline';
 const next=completedBoard(f.health,map,receipt,first,completedAt);value={...value,latest:{id:'completed-2',payload:next},refresh:{state:'completed'}};
 await expect(board.getByRole('button',{name:/Refresh data/})).toBeEnabled();await board.getByRole('button',{name:/Refresh data/}).click();await expect(offline).toHaveText('1');await expect(online).toHaveText('0');
 await page.reload();await expect(offline).toHaveText('1');await expect(online).toHaveText('0');
 await board.getByRole('region',{name:'Saved fleet updates'}).locator(':scope > summary').click();
 await board.getByText('Update history',{exact:true}).click();await board.getByRole('button',{name:'View units',exact:true}).click();await expect(board.getByRole('region',{name:'Saved unit statuses'})).toContainText('Helios 1');
 await app.locator('body').evaluate(()=>window.dispatchEvent(new Event('cos-private-data-invalidated')));await expect(board.getByRole('region',{name:'Saved fleet updates'})).toHaveCount(0);
 expect(calls.some(c=>c.method==='POST')).toBe(true);expect(state.errors).toEqual([]);
});
test('a completed board that can no longer be refreshed stays readable and is labelled with its own time',async({page})=>{
 const f=fieldProductFixture(),features={durableFleetBoard:false};
 const {app}=await mountFleet(page,false,{field:f.field,health:f.health,productConnections:f.connections,features,skipInitialFieldCount:true,advancingClock:true});
 const first=completedBoard(f.health,f.field,f.connections,null,f.now);
 let value={contract:'COS_DURABLE_FLEET_RESPONSE_V1',latest:{id:'completed-1',payload:first},refresh:{state:'completed'},history:[{id:'00000000-0000-4000-8000-000000000001',state:'completed',finished_at:first.fleet.readAt,counts:first.counts}]};
 await page.route('**/functions/v1/cos-operations-pages',async route=>{
  if(route.request().method()!=='POST')return route.fallback();const req=route.request().postDataJSON();
  if(!req.path.startsWith('/api/fleet-saved-board'))return route.fallback();
  return route.fulfill({headers:{'access-control-allow-origin':'http://127.0.0.1:4173'},json:req.path.includes('/history/')?{completedAt:first.fleet.readAt,units:first.units}:value});
 });
 await expect(app.locator('.cos-equipment-total-helios .cos-total-status-online b')).toHaveText('1');
 features.durableFleetBoard=true;await page.reload();
 const board=app.getByRole('region',{name:'COS Fleet Dashboard',exact:true});
 const stat=name=>board.locator('.cos-fleet-stat-'+name+' strong').first();
 await expect(stat('online')).toHaveText('1');
 const shown={};for(const name of ['field','shop','total','online','offline','unknown'])shown[name]=await stat(name).textContent();
 // Every later update fails. Forty-five minutes pass with the app open, then it is reopened.
 value={...value,refresh:{state:'failed',error:'source_read_failed'}};
 await page.clock.fastForward(45*60000);
 for(const pass of ['open','reopened']){
  if(pass==='reopened')await page.reload();
  for(const name of Object.keys(shown))await expect(stat(name),pass+' '+name).toHaveText(shown[name]);
  await expect(board.locator('.cos-equipment-total-helios .cos-total-status-online b'),pass).toHaveText('1');
  const notice=board.getByRole('status',{name:'Last completed reading'});
  await expect(notice,pass).toContainText('not current');await expect(notice,pass).toContainText(/\d{1,2}:\d{2}/);
  await expect(board.locator('.cos-fleet-stat-online small'),pass).toContainText('not current');
 }
});
test('when no board can be read at all, the reading this browser saved is shown under its own time',async({page})=>{
 const f=fieldProductFixture(),features={durableFleetBoard:true};
 const {app}=await mountFleet(page,false,{field:f.field,health:f.health,productConnections:f.connections,features,skipInitialFieldCount:true,advancingClock:true,productionOwnerUserId:'00000000-0000-4000-8000-000000000009'});
 const first=completedBoard(f.health,f.field,f.connections,null,f.now);
 const value={contract:'COS_DURABLE_FLEET_RESPONSE_V1',latest:{id:'completed-1',payload:first},refresh:{state:'completed'},history:[]};
 let down=false;
 await page.route('**/functions/v1/cos-operations-pages',async route=>{
  if(route.request().method()!=='POST')return route.fallback();const req=route.request().postDataJSON();
  if(!req.path.startsWith('/api/fleet-saved-board'))return route.fallback();
  const headers={'access-control-allow-origin':'http://127.0.0.1:4173'};
  return down?route.fulfill({status:503,headers,json:{error:'Saved fleet board unavailable'}}):route.fulfill({headers,json:req.path.includes('/history/')?{completedAt:first.fleet.readAt,units:first.units}:value});
 });
 await page.reload();
 const board=app.getByRole('region',{name:'COS Fleet Dashboard',exact:true});
 const stat=name=>board.locator('.cos-fleet-stat-'+name+' strong').first();
 await expect(stat('online')).toHaveText('1');
 const shown={};for(const name of ['online','offline','unknown'])shown[name]=await stat(name).textContent();
 await expect.poll(()=>app.locator('body').evaluate(()=>Object.keys(localStorage).some(key=>key.startsWith('cos-saved-fleet-reading-v1:')))).toBe(true);
 // The large saved presentation is absent (as on a phone) and the server board cannot be read.
 down=true;await page.clock.fastForward(45*60000);
 await app.locator('body').evaluate(()=>{for(const key of Object.keys(localStorage))if(key.startsWith('cos-saved-fleet-presentation-v1:'))localStorage.removeItem(key);});
 await page.reload();
 await expect(board.locator('.cos-fleet-stat-online small')).toContainText(/Saved reading .*\d{1,2}:\d{2}.* · not current/);
 for(const name of Object.keys(shown))await expect(stat(name),name).toHaveText('—');
 for(const name of ['field','shop','total'])await expect(stat(name),name).toHaveText(/^\d+$/);
});
for(const outcome of ['succeeds','fails'])test('reopening with only the compact saved reading shows it at once while the saved-board request is unresolved, then the request '+outcome,async({page})=>{
 const f=fieldProductFixture(),features={durableFleetBoard:true};
 const {app}=await mountFleet(page,false,{field:f.field,health:f.health,productConnections:f.connections,features,skipInitialFieldCount:true,advancingClock:true,productionOwnerUserId:'00000000-0000-4000-8000-00000000000a'});
 const first=completedBoard(f.health,f.field,f.connections,null,f.now);
 const value={contract:'COS_DURABLE_FLEET_RESPONSE_V1',latest:{id:'completed-1',payload:first},refresh:{state:'completed'},history:[]};
 let hold=null,release,pending=0;
 await page.route('**/functions/v1/cos-operations-pages',async route=>{
  if(route.request().method()!=='POST')return route.fallback();const req=route.request().postDataJSON();
  if(!req.path.startsWith('/api/fleet-saved-board'))return route.fallback();
  const headers={'access-control-allow-origin':'http://127.0.0.1:4173'};
  if(hold){pending++;const result=await hold;if(result==='fails')return route.fulfill({status:503,headers,json:{error:'Saved fleet board unavailable'}});}
  return route.fulfill({headers,json:req.path.includes('/history/')?{completedAt:first.fleet.readAt,units:first.units}:value});
 });
 await page.reload();
 const board=app.getByRole('region',{name:'COS Fleet Dashboard',exact:true});
 const stat=name=>board.locator('.cos-fleet-stat-'+name+' strong').first();
 await expect(stat('online')).toHaveText('1');
 const shown={};for(const name of ['online','offline','unknown'])shown[name]=await stat(name).textContent();
 await expect.poll(()=>app.locator('body').evaluate(()=>Object.keys(localStorage).some(key=>key.startsWith('cos-saved-fleet-reading-v1:')))).toBe(true);
 // Reopen later with only the compact reading; the saved-board request does not answer yet.
 hold=new Promise(resolve=>{release=resolve;});
 await page.clock.fastForward(45*60000);
 await app.locator('body').evaluate(()=>{for(const key of Object.keys(localStorage))if(key.startsWith('cos-saved-fleet-presentation-v1:'))localStorage.removeItem(key);});
 await page.reload();
 await expect.poll(()=>pending).toBeGreaterThan(0);
 const saved=async()=>{
  for(const name of Object.keys(shown))await expect(stat(name),name).toHaveText('—');
  for(const name of ['field','shop','total'])await expect(stat(name),name).toHaveText(/^\d+$/);
  for(const name of ['field','shop','total','online','offline','unknown'])await expect(board.locator('.cos-fleet-stat-'+name+' small'),name).toContainText(/Saved reading .*\d{1,2}:\d{2}.* at that time · not current/);
  await expect(board.locator('.cos-fleet-stat-field small')).not.toContainText('Current reconciled placement');
  await expect(board.locator('.cos-fleet-heading')).toContainText(/Saved reading .*\d{1,2}:\d{2}.* · not current/);
  await expect(board.locator('.cos-fleet-heading')).not.toContainText('No successful saved health read');
 };
 await saved();await expect(board.locator('.cos-fleet-heading')).toContainText('loading saved health');
 release(outcome);
 if(outcome==='fails'){await expect(board.locator('.cos-fleet-heading')).not.toContainText('loading saved health');await saved();}
 else{
  // The server's completed board replaces the compact reading and is labelled with its own time.
  await expect(board.locator('.cos-fleet-stat-online small')).toContainText(/Last completed reading .*\d{1,2}:\d{2}.* · not current/);
  await expect(stat('online')).toHaveText(shown.online);await expect(board.locator('.cos-fleet-heading')).not.toContainText('No successful saved health read');
 }
});

test('with the saved board on, the COS Board Refresh asks the server to rebuild it, so mHelp never stays on an old copy',async({page},info)=>{
 test.skip(info.project.name!=='mobile-390','the COS Board is the phone Fleet screen');
 const f=fieldProductFixture();
 const first=completedBoard(f.health,f.field,f.connections,null,f.now);
 const value={contract:'COS_DURABLE_FLEET_RESPONSE_V1',latest:{id:'completed-1',payload:first},refresh:{state:'completed'},history:[]};
 const calls=[];
 await page.route('**/functions/v1/cos-operations-pages',async route=>{
  if(route.request().method()!=='POST')return route.fallback();const req=route.request().postDataJSON();
  if(!req.path.startsWith('/api/fleet-saved-board'))return route.fallback();calls.push(req);
  return route.fulfill({headers:{'access-control-allow-origin':'http://127.0.0.1:4173'},json:value});
 });
 const unit={unit:'HELIOS 1',placement:'FIELD',site:'Fixture yard',siteNamePending:false,state:'GREEN',cameras:1,online:1,offline:0,unknown:0,down:[],onlineInShop:false,publicIp:null,observedAt:f.health.refreshedAt||new Date().toISOString(),cameraList:[{name:'HELIOS 1 / Cam 1',status:'online',atSite:true}],source:'star4live'};
 const {app,state}=await mountFleet(page,false,{field:f.field,health:f.health,productConnections:f.connections,features:{durableFleetBoard:true},skipInitialFieldCount:true,
  cameraStatus:{contract:'COS_STAR_UNIT_STATUS_V1',units:[unit],counts:{units:1},feed:{provider:'star4live',syncedAt:unit.observedAt,status:'ok',enabled:true,fresh:true,ageMs:1000},handEditsRead:true,otherSourcesRead:true,canEdit:false,refreshedAt:unit.observedAt,source:'Star4Live'}});
 const host=app.locator('.cos-board-host');await expect(host).toBeVisible();
 const posts=()=>[...calls,...state.calls].filter(c=>c.path==='/api/fleet-saved-board/refresh'&&c.method==='POST').length,before=posts();
 await host.evaluate(element=>element.cosBoardRoot.getElementById('refresh').click());
 await expect.poll(posts).toBeGreaterThan(before);
});

test('a COS Board left up on the shop TV asks for a rebuild by itself when its mHelp copy is old, with nobody tapping',async({page},info)=>{
 test.setTimeout(90000);
 test.skip(info.project.name!=='mobile-390','the COS Board is the phone Fleet screen');
 const f=fieldProductFixture();
 // As live: the list comes from mHelp's own API and says when it was last read, here long ago.
 Object.assign(f.field.uploadInventory,{source:'mhelpdesk_api',lastApiReadAt:'2026-10-06T17:00:00Z'});
 const unit={unit:'HELIOS 1',placement:'FIELD',site:'Fixture yard',siteNamePending:false,state:'GREEN',cameras:1,online:1,offline:0,unknown:0,down:[],onlineInShop:false,publicIp:null,observedAt:f.health.refreshedAt||new Date().toISOString(),cameraList:[{name:'HELIOS 1 / Cam 1',status:'online',atSite:true}],source:'star4live'};
 const {app,state}=await mountFleet(page,false,{field:f.field,health:f.health,productConnections:f.connections,features:{durableFleetBoard:true},skipInitialFieldCount:true,
  cameraStatus:{contract:'COS_STAR_UNIT_STATUS_V1',units:[unit],counts:{units:1},feed:{provider:'star4live',syncedAt:unit.observedAt,status:'ok',enabled:true,fresh:true,ageMs:1000},handEditsRead:true,otherSourcesRead:true,canEdit:false,refreshedAt:unit.observedAt,source:'Star4Live'}});
 const board=completedBoard(f.health,f.field,f.connections,null,f.now);
 const saved={contract:'COS_DURABLE_FLEET_RESPONSE_V1',latest:{id:'completed-1',payload:board},refresh:{state:'completed'},history:[]};
 await page.route('**/functions/v1/cos-operations-pages',async route=>{
  if(route.request().method()!=='POST')return route.fallback();const req=route.request().postDataJSON();
  if(!req.path.startsWith('/api/fleet-saved-board'))return route.fallback();state.calls.push(req);
  return route.fulfill({headers:{'access-control-allow-origin':'http://127.0.0.1:4173'},json:saved});
 });
 await page.reload();
 const host=app.locator('.cos-board-host');await expect(host).toBeVisible();
 // Just opened with last night's mHelp read: a quiet note that the list is being fetched, not the red box.
 await expect.poll(()=>host.evaluate(element=>!!element.cosBoardRoot.querySelector('.mhcatch'))).toBe(true);
 expect(await host.evaluate(element=>!!element.cosBoardRoot.querySelector('.mgerr'))).toBe(false);
 // The fixture's mHelp read is long past, as on a TV left up overnight.
 await host.evaluate(element=>element.cosBoardRoot.getElementById('tvGo').click());
 await expect.poll(()=>host.evaluate(element=>element.cosBoardRoot.getElementById('cosb').classList.contains('tv'))).toBe(true);
 const asks=()=>state.calls.filter(c=>c.path==='/api/fleet-saved-board/refresh'&&c.method==='POST').length;
 // Opening the board never waits on a rebuild: the saved board shows first and nothing is asked in the first seconds.
 await expect(app.locator('.cos-board-host')).toBeVisible();
 await page.waitForTimeout(5000);
 expect(asks()).toBe(0);
 // Then, about 20 s after opening, the board asks for the rebuild by itself.
 await expect.poll(asks,{timeout:30000}).toBeGreaterThan(0);
});
