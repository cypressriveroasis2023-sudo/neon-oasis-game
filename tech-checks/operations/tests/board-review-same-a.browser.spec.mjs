import {test,expect} from '@playwright/test';
import {mountFleet,field,fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
// James, 19 Dec 2026: a unit whose mHelp record waits in "to review" keeps its camera reading when the reading has the same A#.
const row=(unit,productId)=>({unit,productId,placement:'FIELD',site:'Example',siteNamePending:false,state:'GREEN',cameras:1,online:1,offline:0,unknown:0,
  down:[],onlineInShop:false,publicIp:null,observedAt:fresh,cameraList:[{name:unit+' / Cam 1',status:'online',atSite:true}],source:'star4live'});
const rows=[row('SPOTTER 001','1'),row('SPOTTER 002','2')];
const cameraStatus={contract:'COS_STAR_UNIT_STATUS_V1',units:rows,counts:countUnits(rows),feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},
  handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:fresh,source:'Star4Live'};
const rec=(id,name,binding,life='UNFLAGGED')=>({productId:id,recordId:'mhelp_product:'+id,unitNumber:name,category:'Spotter',placement:'FIELD',customer:'Fixture',uploadLifecycle:life,binding});
const records=[rec('1','Spotter 001',{state:'held',reason:'identity_conflict'}),rec('2','Spotter 002',{state:'linked',reason:null},'DO_NOT_USE')];
const uploadInventory={contract:'COS_MHELP_UPLOAD_INVENTORY_V1',source:'mhelpdesk_api',countBasis:'mhelp_product_records_not_unique_physical_units',
  receivedAt:fresh,lastApiReadAt:fresh,sourceSha256:'a'.repeat(64),records,summary:{totalRecords:2,fieldRecords:2,shopRecords:0,unflaggedFieldRecords:1,doNotUseRecords:1,missingRecords:0}};
const inside=(host,id,click=false)=>host.evaluate((host,[id,click])=>{
  const el=host.cosBoardRoot?.getElementById(id);if(click)el?.click();
  return el&&!el.hidden&&!el.closest('[hidden]')?el.textContent:null;
},[id,click]);
test('a record in review with the same A# keeps its camera reading; do not use still reads Unknown',async({page})=>{
  const {app}=await mountFleet(page,false,{cameraStatus,field:{...field,uploadInventory},skipInitialFieldCount:true});
  const host=app.locator('.cos-board-host');
  await expect.poll(()=>inside(host,'tiles')).toMatch(/1\s*up/i);
  expect(await inside(host,'tiles')).toMatch(/1\s*unknown/i);
  expect(await inside(host,'inventoryReview',true)).toContain('1 to review');
  expect(await inside(host,'list')).toContain('Conflicting unit records');
});
