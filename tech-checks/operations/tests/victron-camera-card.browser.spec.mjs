import {test,expect} from '@playwright/test';
import {mountFleet,field,fresh,vrm} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
const row=(productId='1')=>({unit:'HELIOS 001',productId,placement:'FIELD',site:'Fixture yard',siteNamePending:false,state:'GREEN',cameras:1,online:1,offline:0,unknown:0,down:[],onlineInShop:false,publicIp:null,observedAt:fresh,cameraList:[{name:'HELIOS 001 / Cam 1',status:'online',atSite:true}],source:'star4live'});
const report=(rows)=>({contract:'COS_STAR_UNIT_STATUS_V1',units:rows,counts:countUnits(rows),feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:fresh,source:'Star4Live'});
const record={productId:'1',recordId:'mhelp_product:1',unitNumber:'HELIOS 001',category:'Helios',placement:'FIELD',customer:'Fixture yard',uploadLifecycle:'UNFLAGGED',binding:{state:'linked',reason:null}};
const uploadInventory={contract:'COS_MHELP_UPLOAD_INVENTORY_V1',source:'mhelpdesk_api',countBasis:'mhelp_product_records_not_unique_physical_units',receivedAt:fresh,lastApiReadAt:fresh,sourceSha256:'a'.repeat(64),records:[record],summary:{totalRecords:1,fieldRecords:1,shopRecords:0,unflaggedFieldRecords:1,doNotUseRecords:0,missingRecords:0}};
const config=structuredClone(vrm);
config.power[0].measurements[0].value=10;config.power[0].measurements[1].value=100;config.power[0].measurements[2].value=10;
config.power[0].measurements.push({metric:'battery_power',value:234,unit:'W',source:'system',instance:0,observedAt:fresh});
const inside=(host,id)=>host.evaluate((host,id)=>host.cosBoardRoot?.getElementById(id)?.textContent,id);
const fieldMap={...field,uploadInventory};

test('Power tile opens the verified Fleet camera card, preserves camera overview and exposes charge sources', async({page})=>{
 const {app,state}=await mountFleet(page,false,{cameraStatus:report([row()]),field:fieldMap,vrm:config,skipInitialFieldCount:true});
 await app.locator('body').evaluate(()=>location.hash='#victron-vrm');
 await expect(app.getByRole('heading',{name:'Helios power monitoring'})).toBeVisible();
 // The candidate only becomes available once the saved inventory read has completed.
 await expect(app.getByRole('button',{name:'Open camera card',exact:true})).toBeVisible();
 await app.getByRole('navigation',{name:'Helios installations'}).getByRole('button',{name:/HELIOS 001/}).click();
 await expect.poll(()=>app.locator('body').evaluate(()=>location.hash)).toBe('#fleet-dashboard?installationId=1001');
 const host=app.locator('.cos-board-host');await expect(host).toBeVisible();
 await expect.poll(()=>inside(host,'pname')).toMatch(/Helios 001/i);
 // The synthetic camera does not have an IP and therefore no Video Wall; it still opens the normal camera card.
 await expect.poll(()=>inside(host,'panel')).toContain('Cameras on this unit');
 await expect.poll(()=>inside(host,'panel')).toContain('A# 1');
 await expect(app.locator('.cos-fleet-drawer')).toHaveCount(0);
 await host.evaluate(host=>host.cosBoardRoot.querySelector('[aria-controls="cardPower"]').click());
 const power=await inside(host,'cardPower');
 expect(power).toContain('Battery charge sources');expect(power).toContain('100%');expect(power).toContain('10%');expect(power).toContain('90 percentage points');
 expect(power).toContain('To 50%');expect(power).toContain('To 100%');expect(power).toContain('234 W');
 expect(power).toContain('not reported');expect(state.errors).toEqual([]);
 await host.evaluate(host=>host.cosBoardRoot.querySelector('#sheet .close').click());
 await expect.poll(()=>host.evaluate(host=>host.cosBoardRoot.getElementById('sheet').classList.contains('open'))).toBe(false);
});

test('an exact Victron ID cannot open a camera card when equipment is unverified',async({page})=>{
 const {app,state}=await mountFleet(page,false,{hash:'#fleet-dashboard?installationId=1001',cameraStatus:report([row('2')]),field:fieldMap,vrm:config,skipInitialFieldCount:true});
 const host=app.locator('.cos-board-host');await expect(host).toBeVisible();
 await expect(app.locator('.cos-board-notice')).toContainText('No unique, verified equipment link');
 expect(await host.evaluate(host=>host.cosBoardRoot.getElementById('sheet').classList.contains('open'))).toBe(false);
 expect(state.errors).toEqual([]);
});


test('authorized IT can open the same verified Fleet camera card directly',async({page})=>{
 const {app,state}=await mountFleet(page,true,{hash:'#fleet-dashboard?installationId=1001',cameraStatus:report([row()]),field:fieldMap,vrm:config,skipInitialFieldCount:true});
 const host=app.locator('.cos-board-host');await expect(host).toBeVisible();
 await expect.poll(()=>inside(host,'pname')).toMatch(/Helios 001/i);
 await host.evaluate(host=>host.cosBoardRoot.querySelector('[aria-controls="cardPower"]').click());
 expect(await inside(host,'cardPower')).toContain('90 percentage points');
 expect(state.errors).toEqual([]);
});
