import {test,expect} from '@playwright/test';
import {mountFleet,field,fresh,now} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
import {inventoryProof} from '../../supabase/functions/cos-fix-list/inventoryProof.ts';
const rows=[{unit:'SPOTTER 001',productId:'1',placement:'FIELD',site:'Example',siteNamePending:false,state:'GREEN',cameras:1,online:1,offline:0,unknown:0,
  down:[],onlineInShop:false,publicIp:null,observedAt:fresh,cameraList:[{name:'Spotter 001 / Cam 1',status:'online',atSite:true}],source:'star4live'}];
const cameraStatus={contract:'COS_STAR_UNIT_STATUS_V1',units:rows,counts:countUnits(rows),feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},
  handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:fresh,source:'Star4Live'};
const records=['FIELD','SHOP'].map((placement,i)=>({productId:String(i+1),recordId:'mhelp_product:'+(i+1),unitNumber:i?'Stand 002':'Spotter 001',
  category:i?'Stand':'Spotter',placement,customer:'Fixture',uploadLifecycle:'UNFLAGGED',binding:{state:i?'held':'linked',reason:i?'identity_conflict':null}}));
const uploadInventory={contract:'COS_MHELP_UPLOAD_INVENTORY_V1',source:'mhelpdesk_api',countBasis:'mhelp_product_records_not_unique_physical_units',
  receivedAt:fresh,lastApiReadAt:fresh,sourceSha256:'a'.repeat(64),records,summary:{totalRecords:2,fieldRecords:1,shopRecords:1,unflaggedFieldRecords:1,doNotUseRecords:0,missingRecords:0}};
const inside=(host,id,click=false)=>host.evaluate((host,[id,click])=>{
  const el=host.cosBoardRoot?.getElementById(id);if(click)el?.click();
  return el&&!el.hidden&&!el.closest('[hidden]')?el.textContent:null;
},[id,click]);
test('Force inventory checks the board after mHelp returns, includes Shop support and reports blocked reads',async({page},info)=>{
  const {app,state}=await mountFleet(page,false,{cameraStatus,field:{...field,uploadInventory},skipInitialFieldCount:true});
  const host=app.locator('.cos-board-host');
  await expect.poll(()=>inside(host,'forceInventory')).toBe('Force inventory');
  await expect.poll(()=>inside(host,'inventoryNote')).toContain('2 total');
  expect(await inside(host,'shoprow')).toContain('1in the shop');
  expect(await inside(host,'inventoryReview',true)).toContain('1 to review');
  expect(await inside(host,'list')).toContain('A# 2');
  expect(await inside(host,'list')).toContain('Conflicting unit records');
  expect(await host.evaluate(el=>{ const b=el.cosBoardRoot.getElementById('inventoryBar');return b.scrollWidth<=b.clientWidth+1;})).toBeTruthy();
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
  let asks=0;
  await page.route('**/functions/v1/cos-fix-list',async route=>{
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(route.request().postDataJSON().action!=='inventory')return route.fallback();
    if(++asks>1)return route.fulfill({status:409,headers,json:{error:'Inventory is paused.'}});
    const checkedAt=new Date(now).toISOString();
    state.field.uploadInventory={...uploadInventory,lastApiReadAt:checkedAt};
    return route.fulfill({headers,json:{contract:'COS_INVENTORY_CHECK_V1',checkedAt,sourceSha256:uploadInventory.sourceSha256,...await inventoryProof(records,'board')}});
  });
  await host.evaluate(el=>{const b=el.cosBoardRoot.getElementById('forceInventory');b.click();b.click();});
  await expect.poll(()=>inside(host,'inventoryNote')).toContain('2 A#s checked');
  expect(asks).toBe(1);
  await inside(host,'forceInventory',true);
  await expect.poll(()=>inside(host,'inventoryNote')).toContain('Inventory is paused.');
  expect(await inside(host,'inventoryNote')).toContain('2 total');
  expect(state.errors).toEqual([]);
});
test('Force inventory remains unavailable for a read-only account',async({page})=>{
  const {app}=await mountFleet(page,false,{cameraStatus:{...cameraStatus,canEdit:false},field:{...field,uploadInventory},skipInitialFieldCount:true});
  const host=app.locator('.cos-board-host');
  await expect.poll(()=>inside(host,'shoprow')).toContain('1in the shop');
  expect(await inside(host,'forceInventory')).toBeNull();
});

test('Force inventory waits for a new durable snapshot even when mHelp returns the same list',async({page})=>{
  const {fieldProductFixture}=await import('./fixtures/mhelp-field-health-fixtures.mjs');
  const {completedBoard}=await import('../durable-board/project.ts');
  const f=fieldProductFixture(),features={durableFleetBoard:false};
  const {app}=await mountFleet(page,false,{cameraStatus,features,field:f.field,health:f.health,productConnections:f.connections,skipInitialFieldCount:true});
  const first=completedBoard(f.health,f.field,f.connections,null,f.now);
  Object.assign(first.fleet.fieldMap.uploadInventory,{source:'mhelpdesk_api',lastApiReadAt:fresh});
  const second=structuredClone(first),checkedAt=new Date(now).toISOString();
  second.fleet.fieldMap.uploadInventory.lastApiReadAt=checkedAt;
  let posts=0,polls=0;
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
  await page.route('**/functions/v1/cos-operations-pages',async route=>{
    if(route.request().method()!=='POST') return route.fallback();
    const req=route.request().postDataJSON();
    if(!req.path.startsWith('/api/fleet-saved-board'))return route.fallback();
    if(req.method==='POST')posts++;else if(posts)polls++;
    return route.fulfill({headers,json:{contract:'COS_DURABLE_FLEET_RESPONSE_V1',
      latest:polls?{id:'complete-2',payload:second}:{id:'complete-1',payload:first},
      refresh:{state:posts&&!polls?'running':'completed'},history:[]}});
  });
  const src=second.fleet.fieldMap.uploadInventory;
  await page.route('**/functions/v1/cos-fix-list',async route=>{
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(route.request().postDataJSON().action!=='inventory')return route.fallback();
    return route.fulfill({headers,json:{contract:'COS_INVENTORY_CHECK_V1',sourceSha256:src.sourceSha256,checkedAt,...await inventoryProof(src.records,'board')}});
  });
  features.durableFleetBoard=true;
  await page.reload();
  const host=app.locator('.cos-board-host');
  await expect.poll(()=>inside(host,'inventoryNote')).toContain('8 total');
  await inside(host,'forceInventory',true);
  await expect.poll(()=>posts).toBe(1);
  expect(await inside(host,'inventoryNote')).toContain('Checking the saved board');
  await expect.poll(()=>inside(host,'inventoryNote'),{timeout:26000}).toContain('8 A#s checked');
  expect(posts).toBe(1);expect(polls).toBeGreaterThan(0);
});
