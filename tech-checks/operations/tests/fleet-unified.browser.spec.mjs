import {openWorkspace} from './navigation-helper.mjs';
import {test,expect} from '@playwright/test';
import {clickAfterTrial} from './helpers/click-after-trial.mjs';
import {mountFleet,units,field,fresh} from './fleet-dashboard-fixtures.mjs';
import {traverseIframeHistory} from './helpers/iframeHistory.mjs';
import {nextScheduledFleetRead} from './helpers/scheduled-fleet-read.mjs';

/* COS opens on the Fleet board: a page loaded at exactly #camera-health is moved to #fleet-dashboard (main.tsx).
   Camera Health is still one tap away, so these tests load the app and then go to Camera Health in it. */
async function mountCameraHealth(page,it){
 const mounted=await mountFleet(page,it,{hash:'#camera-health'});
 await mounted.app.locator('body').evaluate(()=>{location.hash='#camera-health';});
 return mounted;
}

for(const it of [false,true])test(`${it?'Verified IT':'Owner'} has a visible direct Fleet Dashboard entry and one operational map`,async({page})=>{
 const {app,state}=await mountFleet(page,it,{hash:it?'#fleet-dashboard':'#today'});
 if(it)await expect(app.getByRole('region',{name:'COS Fleet Dashboard',exact:true})).toBeVisible();
 else await app.getByRole('region',{name:'Fleet Dashboard shortcut'}).getByRole('button',{name:'Fleet Dashboard',exact:true}).click();
 await expect(app.getByRole('heading',{name:'Fleet Dashboard',exact:true})).toBeVisible();
 const phone=page.viewportSize().width<=700;
 // 31 Dec 2026: the Owner's tabs are the tray across the top at every width.
 const navigation=app.getByRole('navigation',{name:it?(phone?'Mobile Operations navigation':'COS Operations'):'COS tray',exact:true});
 // Since 23 Dec 2026 a tech's phone bar is the owner's own bar (James: COS on Victor's phone "like mine
 // minus the owner app controls"), so there the button reads "Fleet" for both. The desktop side menu
 // still calls it "Fleet Dashboard" for a tech.
 await expect(navigation.getByRole('button',{name:it&&!phone?'Fleet Dashboard':'Fleet',exact:true})).toHaveAttribute('aria-current','page');
 await expect(navigation.getByRole('button',{name:'Field View',exact:true})).toHaveCount(0);
 await expect(app.locator('.cos-fleet-map-canvas')).toHaveCount(1);
 await expect(app.locator('.field-map-canvas')).toHaveCount(0);
 expect(state.errors).toEqual([]);
});

for(const alias of ['field-map','field-view'])for(const it of [false,true])test(`${alias} redirects for ${it?'IT':'Owner'} and preserves a selected unit`,async({page})=>{
 const {app,state}=await mountFleet(page,it,{hash:'#'+alias+'?unit='+units[0].id,advancingClock:it});
 await expect(app.getByRole('dialog',{name:'Helios 1 unit intelligence'})).toBeVisible();
 expect(await app.locator('body').evaluate(()=>location.hash)).toBe('#fleet-dashboard?unit='+units[0].id);
 await app.getByRole('button',{name:'Close unit details',exact:true}).click();
 if(it)await nextScheduledFleetRead(page,app,state);else await clickAfterTrial(app.getByRole('button',{name:'↻ Refresh data',exact:true})); // Headless mouseReleased stalls on this Refresh click. Trial still checks the hit target.
 await expect(app.getByRole('dialog')).toHaveCount(0);
 expect(state.errors).toEqual([]);
});

test('legacy unit labels resolve uniquely, including Shop / ROOT without adding a field pin',async({page})=>{
 const {app}=await mountFleet(page,false,{hash:'#field-map?unitLabel=Sniper%2044'});
 await expect(app.getByRole('dialog',{name:'Sniper 44 unit intelligence'})).toBeVisible();
 await expect(app.getByRole('dialog')).toContainText('SHOP / ROOT');
 await expect(app.locator('.cos-dashboard-marker')).toHaveCount(0);
});

test('colored Fleet pins stay compact and clusters expand to accessible selectable units',async({page},info)=>{
 const catalog=structuredClone(units);
 for(const unit of catalog.slice(0,3))Object.assign(unit,{latitude:29.7,longitude:-95.4,coordinateSource:'site',locationVerification:'owner_verified',locationVerifiedAt:fresh,gpsRecordedAt:fresh});
 catalog.push({...catalog[0],id:'00000000-0000-4000-8000-000000000007',unitNumber:'ST 007',modelName:'Solar Stand'});
 const custom={...field,items:catalog.filter(u=>u.currentLocationType==='field'),inventoryItems:catalog,summary:{fieldUnits:4,mappedUnits:4,unitGps:0,missingGps:0}};
 const {app,state}=await mountFleet(page,false,{field:custom});
 await app.getByLabel('Fleet status',{exact:true}).selectOption('all');
 await expect(app.locator('.cos-dashboard-cluster')).toHaveCount(0);await expect(app.locator('.cos-dashboard-marker')).toHaveCount(4);
 const solar=app.locator('.cos-dashboard-marker .cos-field-pin-support .cos-reticle-artwork');
 await expect(solar).toHaveCSS('color','rgb(21, 168, 255)');
 const shape=await solar.evaluate(el=>({w:el.getBoundingClientRect().width,h:el.getBoundingClientRect().height}));
 expect(shape.w).toBe(28);expect(shape.h).toBe(28);
 await expect(app.locator('.cos-fleet-map-canvas [data-cos-eye],.cos-fleet-map-canvas .company-eye,.cos-fleet-map-canvas .cos-reticle-solar-panel')).toHaveCount(0);
 await expect(app.locator('#cos-fleet-eye-artwork')).toHaveCount(0);
 await expect(app.locator('.cos-dashboard-marker .cos-map-status-dot')).toHaveCount(4);
 for(const [id,label,status,color] of [[catalog[0].id,'Helios 1','online','rgb(43, 255, 53)'],[catalog[1].id,'Spotter 1','offline','rgb(255, 39, 52)'],[catalog[2].id,'Spotter 2','unknown','rgb(148, 163, 184)'],[catalog[4].id,'ST 007','support','rgb(21, 168, 255)']]){
  const marker=app.locator('.cos-dashboard-marker[data-unit-id="'+id+'"]');
  await expect(marker).toHaveAttribute('aria-label',new RegExp(label));
  await expect(marker.locator('.cos-field-pin')).toHaveAttribute('data-health',status);
  await expect(marker.locator('circle')).toHaveCSS('fill',color);
  await expect(marker.locator('.cos-pin-unit-number')).toHaveCSS('color','rgb(244, 247, 251)');
  const centered=await marker.evaluate(el=>{const circle=el.querySelector('.cos-status-pin-art').getBoundingClientRect(),label=el.querySelector('.cos-pin-unit-number').getBoundingClientRect();return Math.abs(circle.x+circle.width/2-label.x-label.width/2)<1&&label.top>=circle.bottom;});
  expect(centered).toBe(true);
 }
 await page.screenshot({path:info.outputPath('compact-expanded-fleet-markers.png'),fullPage:true});
 await app.locator('.cos-dashboard-marker[data-unit-id="'+units[1].id+'"]').click();
 await expect(app.getByRole('dialog',{name:'Spotter 1 unit intelligence'})).toBeVisible();
 await expect(app.locator('.camera-unit-state')).toHaveClass(/camera-status-offline/);
 await expect(app.locator('.camera-unit-state')).toHaveCSS('color','rgb(255, 101, 112)');
 expect(state.errors).toEqual([]);
});

test('map-only fullscreen isolates navigation, preserves unit cards and restores focus with Escape',async({page})=>{
 const {app,state}=await mountFleet(page);const enter=app.getByRole('button',{name:'Fullscreen fleet map',exact:true});
 await enter.click();await expect(app.getByRole('navigation',{name:'Fleet dashboard views'})).not.toBeVisible();
 await app.locator('.cos-dashboard-marker').first().click();await expect(app.getByRole('dialog',{name:'Helios 1 unit intelligence'})).toBeVisible();
 await app.getByRole('button',{name:'Close unit details'}).click();
 await app.getByRole('button',{name:'Exit fullscreen fleet map'}).press('Escape');
 await expect(app.locator('.cos-fleet-map-expanded')).toHaveCount(0);await expect(enter).toBeFocused();
 expect(state.errors).toEqual([]);
});

test('installation workflows share the same canvas and retain unsaved pin coordinates until confirmation',async({page})=>{
 const {app,state}=await mountFleet(page,false,{features:{fieldLocationVerification:true}});
 await clickAfterTrial(app.locator('.cos-fleet-unit-row').filter({hasText:'Helios 1'})); // Headless mouseReleased stalls on this unit-row click. Trial still checks the hit target.
 await app.getByRole('button',{name:'Edit / verify installation →',exact:true}).click();
 await expect(app.getByRole('heading',{name:'GPS history'})).toBeVisible();
 await expect(app.getByRole('button',{name:'Refresh mHelpDesk location'})).toBeVisible();
 await app.getByRole('button',{name:'Choose pin on map',exact:true}).click();
 await expect(app.getByRole('dialog')).not.toBeVisible();await expect(app.locator('.cos-fleet-map-canvas')).toHaveCount(1);await expect(app.locator('.field-map-canvas')).toHaveCount(0);
 await app.locator('.cos-fleet-map-canvas').click({position:{x:80,y:100}});
 await expect(app.getByRole('dialog')).toBeVisible();
 await expect(app.getByLabel('Latitude',{exact:true})).not.toHaveValue('');
 expect(state.calls.filter(c=>c.method!=='GET')).toHaveLength(0);
 await expect(app.getByRole('button',{name:'Save verified location'})).toBeDisabled();
 await app.getByLabel(/I checked that these coordinates match/).check();
 await app.getByRole('button',{name:'Save verified location'}).click();
 await expect.poll(()=>state.calls.filter(c=>c.method==='POST'&&c.path.endsWith('/gps')).length).toBe(1);
 await expect(app.getByRole('status').filter({hasText:'location saved and read back successfully'}).first()).toBeVisible();
 expect(state.errors).toEqual([]);
});

for(const it of [false,true])test(`${it?'IT':'Owner'} Camera Health and Field View reuse one workspace and selected-unit detail`,async({page})=>{
 const {app,state}=await mountCameraHealth(page,it);
 await expect(app.locator('.cos-fleet-dashboard')).toHaveCount(1);
 await expect(app.locator('.camera-overview')).toHaveCount(0);
 await app.locator('.cos-equipment-comparison > summary').click();
 const first=app.locator('.cos-fleet-table-wrap tbody tr').filter({hasText:'Helios 1'});
 await first.getByRole('button',{name:'Details →',exact:true}).click();
 await expect(app.getByRole('dialog',{name:'Helios 1 unit intelligence'})).toBeVisible();
 await expect.poll(()=>app.locator('body').evaluate(()=>location.hash)).toBe('#camera-health?unit='+units[0].id);
 await app.getByRole('button',{name:'Close unit details',exact:true}).click();
 await openWorkspace(app,'Fleet Dashboard');
 await expect(app.locator('.cos-fleet-map-canvas')).toHaveCount(1);
 await expect(app.locator('.cos-fleet-table-wrap')).toHaveCount(0);
 await clickAfterTrial(app.locator('.cos-fleet-unit-row').filter({hasText:'Helios 1'})); // Headless mouseReleased stalls on this unit-row click. Trial still checks the hit target.
 await expect(app.getByRole('dialog',{name:'Helios 1 unit intelligence'})).toBeVisible();
 await expect(app.locator('.cos-fleet-dashboard')).toHaveCount(1);
 await expect(app.locator('.camera-overview')).toHaveCount(0);
 await traverseIframeHistory(app,'back','#camera-health');
 await expect(app.locator('.cos-equipment-grid')).toBeVisible();
 await expect(app.getByRole('dialog',{name:'Helios 1 unit intelligence'})).toHaveCount(0);
 await traverseIframeHistory(app,'forward','#fleet-dashboard?unit='+units[0].id);
 await expect(app.locator('.cos-fleet-map-canvas')).toBeVisible();
 await expect(app.locator('.cos-fleet-table-wrap')).toHaveCount(0);
 await expect(app.getByRole('dialog',{name:'Helios 1 unit intelligence'})).toBeVisible();
 expect(state.errors).toEqual([]);
 expect(state.calls.every(call=>call.method==='GET')).toBe(true);
});

test('Owner advanced diagnostics remains a secondary authorized tool',async({page})=>{
 const {app,state}=await mountCameraHealth(page,false);
 await app.locator('summary').filter({hasText:'Authorized tools'}).click();
 await app.getByRole('button',{name:'Advanced camera diagnostics',exact:true}).click();
 await expect.poll(()=>app.locator('body').evaluate(()=>location.hash)).toBe('#camera-health?diagnostics=1');
 await expect(app.locator('.camera-overview')).toBeVisible();
 await expect(app.locator('.cos-fleet-dashboard')).toHaveCount(0);
 expect(state.errors).toEqual([]);
});

test('daily IT has no Owner advanced-diagnostics launch or paused action',async({page})=>{
 const {app}=await mountCameraHealth(page,true);
 await expect(app.getByRole('button',{name:'Advanced camera diagnostics',exact:true})).toHaveCount(0);
 await app.locator('.cos-equipment-comparison > summary').click();
 await app.locator('.cos-fleet-table-wrap tbody tr').filter({hasText:'Helios 1'}).getByRole('button',{name:'Details →',exact:true}).click();
 await expect(app.getByRole('button',{name:'Create ticket',exact:true})).toHaveCount(0);
 await expect(app.getByRole('button',{name:'Review equipment identity',exact:true})).toHaveCount(0);
 await expect(app.getByRole('button',{name:'Register in COS inventory →',exact:true})).toHaveCount(0);
});

for(const it of [false,true])test(`${it?'IT':'Owner'} repeated Camera Health and Field View entries select their advertised modes`,async({page})=>{
 const {app,state}=await mountCameraHealth(page,it);
 const entries=app.getByRole('navigation',{name:'Fleet dashboard views'});
 const enter=async(label)=>{
  const mobile=app.getByRole('navigation',{name:'Mobile Operations navigation',exact:true});
  const sidebar=app.getByRole('navigation',{name:'COS Operations',exact:true});
  if(it){
   const button=sidebar.getByRole('button',{name:label,exact:true});
   if(!await button.isVisible())await mobile.getByRole('button',{name:'More',exact:true}).click();
   await button.click();
  }else if(label==='Fleet Dashboard'){
   // 31 Dec 2026: the Owner's Fleet tab is in the tray across the top.
   await app.getByRole('navigation',{name:'COS tray',exact:true}).getByRole('button',{name:'Fleet',exact:true}).click();
  }else{
   // Owner health is an advertised Fleet tab; IT retains its Camera Health entry.
   await openWorkspace(app,'Fleet Dashboard');
   await entries.getByRole('button',{name:/Fleet health/}).click();
  }
 };
 for(let repeat=0;repeat<2;repeat++){
  await entries.getByRole('button',{name:'Map',exact:true}).click();
  await expect(app.locator('.cos-fleet-map-canvas')).toBeVisible();
  await enter('Camera Health');
  await expect(app.locator('.cos-equipment-grid')).toBeVisible();
  await expect(app.locator('.cos-fleet-map-canvas')).toHaveCount(0);
  await enter('Fleet Dashboard');
  await entries.getByRole('button',{name:/Fleet health/}).click();
  await expect(app.locator('.cos-equipment-grid')).toBeVisible();
  await enter('Fleet Dashboard');
  await expect(app.locator('.cos-fleet-map-canvas')).toBeVisible();
  await expect(app.locator('.cos-fleet-table-wrap')).toHaveCount(0);
  await enter('Camera Health');
 }
 expect(state.errors).toEqual([]);
 expect(state.calls.every(call=>call.method==='GET')).toBe(true);
});

for(const it of [false,true])test(`${it?'IT':'Owner'} direct Camera Health unit link restores focus to its visible equipment action`,async({page})=>{
 const {app,state}=await mountFleet(page,it,{hash:'#camera-health?unit='+units[0].id});
 await expect(app.getByRole('dialog',{name:'Helios 1 unit intelligence'})).toBeVisible();
 await app.getByRole('button',{name:'Close unit details',exact:true}).click();
 await expect(app.getByRole('dialog',{name:'Helios 1 unit intelligence'})).toHaveCount(0);
 await expect(app.locator('.cos-equipment-grid button[data-unit-id="'+units[0].id+'"]')).toBeFocused();
 expect(state.calls.every(call=>call.method==='GET')).toBe(true);expect(state.errors).toEqual([]);
});

test('expanded cluster survives pending location revalidation but settled membership changes reset it',async({page})=>{
 const catalog=structuredClone(units);
 for(const unit of catalog.slice(0,3))Object.assign(unit,{latitude:29.7,longitude:-95.4,coordinateSource:'site',locationVerification:'owner_verified',locationVerifiedAt:fresh,gpsRecordedAt:fresh});
 const custom={...field,items:catalog.filter(unit=>unit.currentLocationType==='field'),inventoryItems:catalog,summary:{fieldUnits:3,mappedUnits:3,unitGps:0,missingGps:0}};
 const {app,state}=await mountFleet(page,false,{field:custom,advancingClock:true});
 await expect(app.locator('.cos-dashboard-cluster')).toHaveCount(0);
 const ids=()=>app.locator('.cos-dashboard-marker').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-unit-id')).sort());
 const expected=catalog.slice(0,3).map(unit=>unit.id).sort();await expect.poll(ids).toEqual(expected);
 const viewport=()=>app.locator('body').evaluate(()=>({center:history.state.cosFieldMapView.center,zoom:history.state.cosFieldMapView.zoom}));const before=await viewport();
 await page.clock.runFor(60_000);await expect.poll(ids).toEqual(expected);await expect.poll(viewport).toEqual(before);
 await clickAfterTrial(app.getByRole('button',{name:'↻ Refresh data',exact:true})); // Headless mouseReleased stalls on this Refresh click. Trial still checks the hit target.
 await expect(app.getByRole('button',{name:'↻ Refresh data',exact:true})).toBeEnabled();await expect.poll(ids).toEqual(expected);await expect.poll(viewport).toEqual(before);
 const removed=catalog[1].id;for(const unit of state.field.inventoryItems)if(unit.id===removed)Object.assign(unit,{placement:'SHOP',currentLocationType:'shop',status:'available'});
 state.field.items=state.field.items.filter(unit=>unit.id!==removed);state.field.summary={fieldUnits:2,mappedUnits:2,unitGps:0,missingGps:0};
 await clickAfterTrial(app.getByRole('button',{name:'↻ Refresh data',exact:true})); // Headless mouseReleased stalls on this Refresh click. Trial still checks the hit target.
 await expect(app.getByRole('button',{name:'↻ Refresh data',exact:true})).toBeEnabled();
 await expect(app.locator('.cos-dashboard-cluster')).toHaveCount(0);await expect.poll(ids).toEqual([catalog[0].id,catalog[2].id].sort());
 expect(state.calls.every(call=>call.method==='GET')).toBeTruthy();expect(state.errors).toEqual([]);
});
