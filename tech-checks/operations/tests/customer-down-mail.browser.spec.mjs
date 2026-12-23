import {test,expect} from '@playwright/test';
import {mountFleet,field,fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
// James, 19 Dec 2026: from a down unit's card, send the standard offline email to the customer on file.
const row={unit:'SNIPER 321',productId:'2252403',placement:'FIELD',site:'Acme',siteNamePending:false,state:'RED',cameras:1,online:0,offline:1,unknown:0,
  down:[{name:'Sniper 321 / Cam 1',status:'offline'}],onlineInShop:false,publicIp:null,observedAt:fresh,cameraList:[{name:'Sniper 321 / Cam 1',status:'offline',atSite:true}],source:'star4live'};
const cameraStatus={contract:'COS_STAR_UNIT_STATUS_V1',units:[row],counts:countUnits([row]),feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},
  handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:fresh,source:'Star4Live'};
const records=[{productId:'2252403',recordId:'mhelp_product:2252403',unitNumber:'Sniper 321',category:'Sniper 2',placement:'FIELD',customer:'Acme',uploadLifecycle:'UNFLAGGED',binding:{state:'linked',reason:null}}];
const uploadInventory={contract:'COS_MHELP_UPLOAD_INVENTORY_V1',source:'mhelpdesk_api',countBasis:'mhelp_product_records_not_unique_physical_units',
  receivedAt:fresh,lastApiReadAt:fresh,sourceSha256:'a'.repeat(64),records,summary:{totalRecords:1,fieldRecords:1,shopRecords:0,unflaggedFieldRecords:1,doNotUseRecords:0,missingRecords:0}};
const inBoard=(host,fn,arg)=>host.evaluate((el,[src,a])=>new Function('root','a','return ('+src+')(root,a)')(el.cosBoardRoot,a),[fn.toString(),arg]);
test('a down unit card prepares the standard email, shows it, and sends it on Send',async({page})=>{
  const calls=[];
  const mail={from:'IT@camerasonsite.com',to:['pat@acme.com'],cc:[],subject:'Camera offline | Sniper 321 | 100 Main St',body:'Hello,\n\nOur monitoring team found Sniper 321 offline.'};
  const {app}=await mountFleet(page,false,{cameraStatus,field:{...field,uploadInventory},skipInitialFieldCount:true});
  await page.route('**/functions/v1/cos-customer-down-mail',async route=>{
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    const b=route.request().postDataJSON(); calls.push(b);
    if(b.action==='recent')return route.fulfill({headers,json:{ok:true,recent:[]}});
    if(b.action==='preview')return route.fulfill({headers,json:{ok:true,unit:'Sniper 321',customer:'Acme',site:'100 Main St',mail,warnings:['Open mHelp ticket: #22800.'],blocked:null,fingerprint:'f'.repeat(64)}});
    return route.fulfill({headers,json:{ok:true,state:'sent',to:mail.to,cc:[]}});
  });
  const host=app.locator('.cos-board-host');
  await expect.poll(()=>inBoard(host,root=>root.querySelectorAll('#list .row').length)).toBeGreaterThan(0);
  await inBoard(host,root=>root.querySelector('#list .row').click());
  await expect.poll(()=>inBoard(host,root=>!!root.querySelector('.diag .cmgo'))).toBe(true);
  await inBoard(host,root=>root.querySelector('.diag .cmgo').click());
  await expect.poll(()=>inBoard(host,root=>{const b=root.querySelector('#custBox');return b&&!b.hidden?b.textContent:null;})).toContain('Prepare the email');
  await inBoard(host,root=>[...root.querySelectorAll('#custBox button')].find(b=>/Prepare/.test(b.textContent)).click());
  await expect.poll(()=>inBoard(host,root=>root.querySelector('#custBox').textContent)).toContain('pat@acme.com');
  const text=await inBoard(host,root=>root.querySelector('#custBox').textContent);
  expect(text).toContain('Our monitoring team found Sniper 321 offline');
  expect(text).toContain('#22800');
  expect(calls.filter(c=>c.action==='send').length).toBe(0);
  await inBoard(host,root=>[...root.querySelectorAll('#custBox button')].find(b=>/^Send to/.test(b.textContent)).click());
  await expect.poll(()=>inBoard(host,root=>root.querySelector('#custBox').textContent)).toContain('Sent to pat@acme.com');
  const send=calls.find(c=>c.action==='send');
  expect(send.product).toBe('2252403'); expect(send.fingerprint).toBe('f'.repeat(64)); expect(send.request_id).toMatch(/^[0-9a-f-]{36}$/);
  expect(await inBoard(host,root=>{const b=root.querySelector('#custBox');return b.scrollWidth<=b.clientWidth+1;})).toBe(true);
});
