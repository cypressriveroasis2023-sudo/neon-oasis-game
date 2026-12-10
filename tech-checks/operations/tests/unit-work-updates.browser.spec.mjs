import {test,expect} from '@playwright/test';
import {mountFleet,field,fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

const productId='2223456', name='SPOTTER 002';
const rows=[{unit:name,productId,placement:'FIELD',site:'Fixture yard',siteNamePending:false,state:'RED',
 cameras:1,online:0,offline:1,unknown:0,down:[],onlineInShop:false,publicIp:null,observedAt:fresh,
 cameraList:[{name:name+' / Cam 1',status:'offline',atSite:true}],source:'star4live'}];
const report={contract:'COS_STAR_UNIT_STATUS_V1',units:rows,counts:countUnits(rows),
 feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},
 handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:fresh,source:'Star4Live'};
const fieldSource={...field,uploadInventory:{
 contract:'COS_MHELP_UPLOAD_INVENTORY_V1',source:'mhelpdesk_api',countBasis:'mhelp_product_records_not_unique_physical_units',sourceSha256:'a'.repeat(64),
 receivedAt:fresh,lastApiReadAt:fresh,records:[{recordId:'mhelp_product:'+productId,productId,unitNumber:'Spotter 002',category:'Spotter',placement:'FIELD',uploadLifecycle:'UNFLAGGED',customer:'Fixture yard'}],
 summary:{totalRecords:1,fieldRecords:1,shopRecords:0,unflaggedFieldRecords:1,doNotUseRecords:0,missingRecords:0}}};
const inBoard=(host,fn,arg)=>host.evaluate((el,[src,input])=>(0,eval)('('+src+')')(el.cosBoardRoot,input),[fn.toString(),arg]);
async function open(page,store,options={}){
 await page.addInitScript(()=>{localStorage.setItem('cos.fleetBoard.shown','1');});
 const {app,state}=await mountFleet(page,false,{hash:'#fleet-dashboard?unitLabel=SPOTTER%20002',field:fieldSource,workStore:store,cameraStatus:report,...options});
 const host=app.locator('.cos-board-host');
 await expect(host).toBeVisible();
 await expect.poll(()=>inBoard(host,r=>r.getElementById('pname')?.textContent)).toBe('Spotter 002');
 return {host,state};
}
test('logs a pickup and shows it in a fresh browser without changing unit health',async({page,browser},testInfo)=>{
 const store={rows:[],writes:[]};
 const {host,state}=await open(page,store);
 await expect.poll(()=>inBoard(host,r=>r.querySelector('.work-box')?.textContent)).toContain('No work updates recorded.');
 await inBoard(host,r=>r.querySelector('.work-box button').click());
 await inBoard(host,r=>{
  const date=r.getElementById('workDate');date.value='2026-12-14';date.dispatchEvent(new Event('change'));
  const note=r.getElementById('workNote');note.value='mHelp job #23033';note.dispatchEvent(new Event('input'));
  r.querySelector('.work-form').requestSubmit();
 });
 await expect.poll(()=>inBoard(host,r=>r.querySelector('.work-box')?.textContent)).toContain('Pickup planned Dec 14, 2026');
 expect(store.writes).toHaveLength(1);
 expect(store.writes[0]).toMatchObject({productId,kind:'pickup',status:'planned',workDate:'2026-12-14',note:'mHelp job #23033'});
 expect(state.calls.filter(c=>c.method==='POST').map(c=>c.path)).toEqual(['/api/unit-work-updates']);
 const context=await browser.newContext({viewport:testInfo.project.use.viewport});
 try {
   const other=await open(await context.newPage(),store);
   await expect.poll(()=>inBoard(other.host,r=>r.querySelector('.work-box')?.textContent)).toContain('mHelp job #23033');
   const shown=await inBoard(other.host,r=>({
     summary:[...r.querySelectorAll('#boardList #list > .row .work-summary')].map(e=>e.textContent),
     health:r.querySelector('.phead .pill')?.textContent,
     overflow:r.querySelector('.work-box').scrollWidth>r.querySelector('.work-box').clientWidth,
   }));
   expect(shown).toEqual({summary:['Pickup planned · Dec 14, 2026'],health:'Down',overflow:false});
   expect(other.state.calls.every(c=>c.method==='GET')).toBe(true);
 } finally {await context.close();}
});
