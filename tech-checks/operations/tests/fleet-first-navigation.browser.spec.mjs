import {test,expect} from '@playwright/test';
import {mountFleet} from './fleet-dashboard-fixtures.mjs';
import {openWorkspace} from './navigation-helper.mjs';

for(const it of [false,true])test(`${it?'Verified IT':'Owner'} opens Fleet first inside the existing COS shell`,async({page},info)=>{
 const {app,state}=await mountFleet(page,it,{hash:''});
 await expect(app.locator('.cos-fleet-dashboard')).toHaveCount(1);
 await expect(app.locator('.cos-fleet-map-canvas')).toHaveCount(1);
 await expect(app.locator('.cos-fleet-brand')).toHaveCount(0);
 await expect(app.locator('.cos-fleet-clock time')).toHaveText(/\d{1,2}:\d{2}\s*[AP]M/);
 const mobile=page.viewportSize().width<=700;
 if(mobile&&it)await app.getByRole('button',{name:'More',exact:true}).click();
 // 31 Dec 2026: the Owner's tabs are the tray across the top at every width; IT keeps the side menu.
 const nav=app.getByRole('navigation',{name:it?'COS Operations':'COS tray',exact:true});
 // 1 Jan 2027: My day is the first button in a tech's menu. With no route asked for, the app itself still opens Fleet
 // (the Tech Check page is what opens a tech on My day).
 if(it){await expect(nav.getByRole('button').first()).toHaveText('My day');await expect(nav.getByRole('button').nth(1)).toHaveText('Fleet Dashboard');}
 else{
  // The approved Owner Vision shortcut precedes Fleet; Fleet remains the default workspace.
  // Home (the manager view) is the first tab; with no route asked for, the app itself still opens Fleet.
  await expect(nav.getByRole('button').first()).toHaveText(/^Home/);
  await expect(nav.getByRole('button').nth(1)).toHaveText('Fleet');
 }
 await expect(nav.getByRole('button',{name:it?'Fleet Dashboard':'Fleet',exact:true})).toHaveAttribute('aria-current','page');
 if(it){
  // 7 since 23 Dec 2026: the COS Board joined a tech's menu as "COS Board" (James: COS on Victor's
  // phone "like mine minus the owner app controls"). Fleet still opens first.
  // 8 since 1 Jan 2027: My day.
  await expect(nav.getByRole('button')).toHaveCount(8);
  // The old IT dashboard is gone: there is one shell, and Fleet opens first.
  await expect(nav.getByRole('button',{name:'IT Dashboard',exact:true})).toHaveCount(0);
  for(const name of ['COS Board','Camera Health','InHand Routers','Victron Power','2027 Unit Tracker','Tech Check'])await expect(nav.getByRole('button',{name,exact:true})).toHaveCount(1);
 }
 if(mobile&&it)await app.getByRole('button',{name:/Close menu/}).click();
 const design=await app.locator('.cos-fleet-dashboard').evaluate(el=>({font:getComputedStyle(el).fontFamily,border:getComputedStyle(el).borderTopWidth,panel:getComputedStyle(el.querySelector('.cos-fleet-stats button')).backgroundImage,scroll:document.documentElement.scrollWidth,viewport:innerWidth}));
 expect(design.font).toContain('Open Sans');expect(design.border).toBe('1px');expect(design.panel).toBe('none');expect(design.scroll).toBeLessThanOrEqual(design.viewport+1);
 await page.screenshot({path:info.outputPath((it?'it':'owner')+'-fleet-first-native.png'),fullPage:true});
 expect(state.errors).toEqual([]);expect(state.calls.every(call=>call.method==='GET')).toBe(true);
});

test('an explicit Owner overview bookmark stays available and Fleet remains one navigation action',async({page})=>{
 const {app,state}=await mountFleet(page,false,{hash:'#today'});
 await expect(app.getByRole('region',{name:'Fleet Dashboard shortcut',exact:true})).toBeVisible();
 const mobile=page.viewportSize().width<=700;
 const nav=app.getByRole('navigation',{name:'COS tray',exact:true});void mobile;
 await nav.getByRole('button',{name:'Fleet',exact:true}).click();
 await expect(app.locator('.cos-fleet-dashboard')).toHaveCount(1);
 await openWorkspace(app,'Today');
 await expect(app.getByRole('region',{name:'Fleet Dashboard shortcut',exact:true})).toBeVisible();
 expect(state.errors).toEqual([]);
});


test('Owner can reach Watchful and router diagnostics through normal Fleet-first navigation',async({page})=>{
 const {app,state}=await mountFleet(page,false,{hash:''});
 await expect(app.getByRole('region',{name:'COS Fleet Dashboard',exact:true})).toBeVisible();
 await openWorkspace(app,'Today');
 await expect(app.getByRole('region',{name:'Watchful',exact:true})).toBeVisible();
 await expect(app.getByRole('link',{name:'Open Watchful',exact:true})).toHaveAttribute('href','https://v2.watchful.co.nz/sites');
 await openWorkspace(app,'Field Map');
 await expect(app.getByRole('region',{name:'COS Fleet Dashboard',exact:true})).toBeVisible();
 await openWorkspace(app,'InHand Routers');
 await expect(app.getByRole('heading',{name:'InHand router status',exact:true})).toBeVisible();
 expect(state.calls.every(call=>call.method==='GET')).toBe(true);expect(state.errors).toEqual([]);
});
