import {test,expect} from '@playwright/test';
import {mountFleet,fresh,field} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
import {readFileSync} from 'node:fs';
import {syntheticFootageDecoder} from './helpers/footage-decoder-fixture.mjs';
const CLIP=readFileSync(new URL('./fixtures/wall-one-frame.mp4',import.meta.url));
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
const row=(unit,extra={})=>({unit,placement:'FIELD',site:'Example Builder - Project Alpha',state:'GREEN',cameras:1,online:1,offline:0,unknown:0,down:[],onlineInShop:false,publicIp:null,observedAt:fresh,cameraList:[{name:unit+' / Cam 1',status:'online',atSite:true}],source:'star4live',...extra});
const inBoard=(host,fn,value)=>host.evaluate((el,[source,input])=>(0,eval)('('+source+')')(el.cosBoardRoot,input),[fn.toString(),value]);
async function mount(page,{rows=[row('SPOTTER 002')],handler,detect,inventory}={}){
  if(detect==='failure') await page.addInitScript(()=>{window.__COS_TEST_DETECT__=async()=>{throw Error('Synthetic detector unavailable');};});
  if(detect==='empty') await page.addInitScript(()=>{window.__COS_TEST_DETECT__=async()=>[];});
  const report={contract:'COS_STAR_UNIT_STATUS_V1',units:rows,counts:countUnits(rows),feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:fresh};
  const {app,state}=await mountFleet(page,false,{cameraStatus:report,...inventory?{field:inventory,skipInitialFieldCount:true}:{}});
  const host=app.locator('.cos-board-host'); await expect(host).toBeVisible();
  const asked=[];
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/,async route=>{
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
    const body=route.request().postDataJSON();asked.push(body);
    const custom=handler?await handler(body,route):null;
    if(custom===true)return;
    if(custom)return route.fulfill({status:200,headers:cors,...custom});
    if(body.action==='clip')return route.fulfill({status:200,headers:{...cors,'access-control-expose-headers':'x-clip','content-type':'video/mp4','x-clip':encodeURIComponent(JSON.stringify({camera:'SPOTTER 002 / Cam 1',begin:body.begin,seconds:5}))},body:CLIP});
    const json=body.action==='requests'?{clips:[]}
      :body.action==='alarms'?{site:{id:'11111111-1111-4111-8111-111111111111',name:'Example Builder - Project Alpha'},alarms:[],range:{begin:body.begin,end:body.end},complete:true}
      :body.action==='cameras'?{cameras:[{id:501,name:'SPOTTER 002 / Cam 1',model:'ALI-PB81-AI-D',port:1400}]}
      :body.action==='search'?{segments:[{begin:body.begin,end:body.end,motion:false}]}:{};
    return route.fulfill({status:200,headers:cors,json});
  });
  await expect.poll(()=>inBoard(host,root=>!!root.getElementById('tabFoot'))).toBe(true);
  await inBoard(host,root=>{root.getElementById('tabFoot').hidden=false;root.getElementById('tabFoot').click();});
  await expect.poll(()=>inBoard(host,root=>!!root.querySelector('#footBody input[aria-label="Unit"]'))).toBe(true);
  return {host,asked,state};
}
const setFields=(host,fields)=>inBoard(host,(root,entries)=>{for(const [name,value] of entries){const el=root.querySelector('#footBody input[aria-label="'+name+'"]');el.value=value;el.dispatchEvent(new Event('change'));}},Object.entries(fields));
const search=host=>inBoard(host,root=>[...root.querySelectorAll('#footBody button')].find(b=>/^Find (it|footage) on every camera$/.test(b.textContent)).click());

test('native time typing survives a Watchful reply and From-to-To clicks without stale evidence',async({page})=>{
  let holdAlarm=false,releaseAlarm;
  const gate=new Promise(resolve=>releaseAlarm=resolve);
  const {host,asked,state}=await mount(page,{handler:async body=>{
    if(body.action==='alarms' && holdAlarm){ await gate; holdAlarm=false; }
    return null;
  }});
  await setFields(host,{Unit:'SPOTTER 002',Day:'2026-10-05',From:'00:00',To:'23:59'});await search(host);
  await expect.poll(()=>inBoard(host,root=>root.querySelectorAll('.ft-cam .dk-bar').length)).toBe(1);
  await expect.poll(()=>inBoard(host,root=>!!root.querySelector('.ft-al-head'))).toBe(true);
  const alarmCount=asked.filter(a=>a.action==='alarms').length;holdAlarm=true;
  const check=(await host.evaluateHandle(el=>[...el.cosBoardRoot.querySelectorAll('.ft-alarms button')].find(b=>b.textContent==='Check again'))).asElement();
  await check.click();await expect.poll(()=>asked.filter(a=>a.action==='alarms').length).toBe(alarmCount+1);
  const input=async label=>(await host.evaluateHandle((el,label)=>el.cosBoardRoot.querySelector('#footBody input[aria-label="'+label+'"]'),label)).asElement();
  const from=await input('From'),to=await input('To');
  const focused=el=>el.evaluate(node=>node.isConnected && node.getRootNode().activeElement===node);
  const hour=async el=>{const box=await el.boundingBox();await el.click({position:{x:16,y:box.height/2}});};
  await hour(from);expect(await focused(from)).toBe(true);
  // Accept a current background response while a native time segment has focus.
  // The original nodes must survive; a refocused replacement is insufficient.
  releaseAlarm();await expect.poll(()=>inBoard(host,root=>!!root.querySelector('.ft-al-head'))).toBe(true);
  expect(await focused(from)).toBe(true);expect(await to.evaluate(node=>node.isConnected)).toBe(true);
  const noEvidence=()=>inBoard(host,root=>root.querySelectorAll('.ft-result,.ft-alarms,.ft-lookbox').length);
  for(const key of ['0','5','2','5','p']){
    await page.keyboard.press(key);expect(await focused(from)).toBe(true);
  }
  expect(await from.inputValue()).toBe('17:25');
  expect(await noEvidence()).toBe(0);
  expect(await inBoard(host,root=>root.querySelector('.ft-search-msg').textContent)).toContain('Time window changed');
  await hour(to);
  expect(await from.evaluate(node=>node.isConnected)).toBe(true);
  for(const key of ['0','5','5','9','p']){
    await page.keyboard.press(key);expect(await focused(to)).toBe(true);
  }
  expect(await to.inputValue()).toBe('17:59');expect(await from.inputValue()).toBe('17:25');
  expect(await noEvidence()).toBe(0);
  expect(asked.filter(a=>a.action==='alarms').length).toBe(alarmCount+1);
  expect(await inBoard(host,root=>root.querySelector('.ft-sel').textContent)).toContain('Spotter 002');
  const find=(await host.evaluateHandle(el=>el.cosBoardRoot.querySelector('.ft-find'))).asElement();
  await find.click();
  const begin=Date.UTC(2026,9,5,22,25)/1000,end=Date.UTC(2026,9,5,22,59,59)/1000;
  await expect.poll(()=>asked.some(a=>a.action==='search' && a.begin===begin && a.end===end)).toBe(true);
  await expect.poll(()=>asked.some(a=>a.action==='alarms' && a.begin===begin && a.end===end)).toBe(true);
  await expect.poll(()=>inBoard(host,root=>root.querySelectorAll('.ft-cam .dk-bar').length)).toBe(1);
  expect(await inBoard(host,root=>[root.querySelector('[aria-label="From"]').value,root.querySelector('[aria-label="To"]').value])).toEqual(['17:25','17:59']);
  expect(state.errors).toEqual([]);
});

test('customer plus street words find mapped units; ambiguous results require choosing the site',async({page})=>{
  const inventory=structuredClone(field);
  const records=[2,3].map(id=>({recordId:'mhelp_product:'+id,productId:String(id),unitNumber:'Spotter 00'+id,category:'Spotter',placement:'FIELD',uploadLifecycle:'UNFLAGGED',customer:'Example Builder Southwest',sourceAddress:{street:'1234 Elm Road',city:'Houston',state:'TX',zip:'77001'}}));
  inventory.uploadInventory={contract:'COS_MHELP_UPLOAD_INVENTORY_V1',source:'mhelpdesk_api',countBasis:'mhelp_product_records_not_unique_physical_units',sourceSha256:'a'.repeat(64),receivedAt:fresh,lastApiReadAt:fresh,records,summary:{totalRecords:2,fieldRecords:2,shopRecords:0,unflaggedFieldRecords:2,doNotUseRecords:0,missingRecords:0}};
  const {host,asked}=await mount(page,{rows:[row('SPOTTER 002',{productId:'2'}),row('SPOTTER 003',{productId:'3'})],inventory});
  await inBoard(host,root=>{const el=root.querySelector('[aria-label="Unit"]');el.value='Builder Elm';el.dispatchEvent(new Event('input'));});
  await expect.poll(()=>inBoard(host,root=>[...root.querySelectorAll('.ft-sugi b')].map(b=>b.textContent))).toEqual(['Spotter 002','Spotter 003']);
  await search(host);
  expect(asked.some(a=>a.action==='cameras')).toBe(false);
  expect(await inBoard(host,root=>root.querySelector('.ft-search-msg').textContent)).toContain('More than one unit matches');
  await inBoard(host,root=>root.querySelector('.ft-sugi').click());
  await setFields(host,{Day:'2026-10-05',From:'05:00',To:'05:01'});await search(host);
  await expect.poll(()=>asked.filter(a=>a.action==='search').length).toBe(1);
  expect(asked.find(a=>a.action==='cameras').unit).toBe('SPOTTER 002');
});

test('a customer name in the description is explained without pretending to search for an event',async({page})=>{
  const {host,asked}=await mount(page);
  await setFields(host,{Unit:'SPOTTER 002',Day:'2026-10-05',From:'05:00',To:'05:01','Looking for':'Example Builder Southwest'});await search(host);
  await expect.poll(()=>inBoard(host,root=>root.querySelector('.ft-lookbox')?.textContent||'')).toContain('Put the customer, site, address or unit in the first field');
  expect(asked.some(a=>a.action==='clip')).toBe(false);
  expect(await inBoard(host,root=>root.querySelectorAll('.ft-cam .dk-bar').length)).toBe(1);
});

test('an absent exact unit cannot select the sole other-family unit; customer discovery requires a real selection',async({page})=>{
  const {host,asked}=await mount(page,{rows:[row('SOLARSPOTTER023')]});
  await setFields(host,{Unit:'Spotter 023',Day:'2026-10-05',From:'05:00',To:'05:01'});await search(host);
  expect(asked.some(a=>a.action==='cameras'||a.action==='search'||a.action==='clip')).toBe(false);
  expect(await inBoard(host,root=>root.querySelector('.ft-search-msg').textContent)).toContain('Check the unit family and number');
  expect(await inBoard(host,root=>root.querySelectorAll('.ft-sugi').length)).toBe(0);
  await inBoard(host,root=>{const el=root.querySelector('[aria-label="Unit"]');el.value='Builder Alpha';el.dispatchEvent(new Event('input'));});
  await search(host);
  expect(asked.some(a=>a.action==='cameras'||a.action==='search')).toBe(false);
  expect(await inBoard(host,root=>root.querySelector('.ft-search-msg').textContent)).toContain('Choose the matching unit');
  await inBoard(host,root=>[...root.querySelectorAll('.ft-sugi')].find(el=>!el.classList.contains('cust')).click());
  await search(host);
  await expect.poll(()=>asked.filter(a=>a.action==='search').length).toBe(1);
  expect(asked.find(a=>a.action==='cameras').unit).toBe('SOLARSPOTTER023');
});

test('unsupported sources remain discoverable and are never reported as searched',async({page})=>{
  const {host,asked}=await mount(page,{rows:[row('SNIPER 014',{source:'ip_check'})]});
  await setFields(host,{Unit:'SNIPER 014',Day:'2026-10-05',From:'05:00',To:'05:01'});await search(host);
  await expect.poll(()=>inBoard(host,root=>root.querySelector('.ft-search-msg')?.textContent||'')).toContain('uses Avigilon');
  expect(asked.some(a=>a.action==='cameras'||a.action==='search')).toBe(false);
});

test('failed recording lookups do not become no recordings or a false negative search',async({page})=>{
  const {host,state}=await mount(page,{handler:body=>body.action==='search'?{status:502,json:{error:'The camera refused the stored COS login.'}}:null});
  await setFields(host,{Unit:'SPOTTER 002',Day:'2026-10-05',From:'05:00',To:'05:01','Looking for':'person'});await search(host);
  await expect.poll(()=>inBoard(host,root=>root.querySelector('.ft-lookbox')?.textContent||'')).toContain('Recording search is incomplete');
  expect(await inBoard(host,root=>root.querySelector('.ft-cam').textContent)).toContain('Recording search failed: The camera refused the stored COS login.');
  expect(await inBoard(host,root=>root.querySelector('#footBody').textContent)).not.toContain('Nothing was recorded');
  expect(state.errors).toEqual([]);
});

test('detector failures are reported separately from video transfer and no subject detections',async({page})=>{
  await syntheticFootageDecoder(page);
  const {host}=await mount(page,{detect:'failure'});
  await setFields(host,{Unit:'SPOTTER 002',Day:'2026-10-05',From:'05:00',To:'05:01','Looking for':'person'});await search(host);
  await expect.poll(()=>inBoard(host,root=>root.querySelector('.ft-lookbox')?.textContent||''),{timeout:20000}).toContain('No pictures could be checked');
  const result=await inBoard(host,root=>root.querySelector('.ft-lookbox').textContent);
  expect(result).toContain('Picture finder: Synthetic detector unavailable');
  expect(result).not.toContain('Not it');expect(result).not.toContain('No requested subject detected');
});

test('video that arrives but cannot decode is identified as a playback problem',async({page})=>{
  const {host}=await mount(page,{detect:'empty',handler:body=>body.action==='clip'?{headers:{...cors,'content-type':'video/mp4'},body:Buffer.from('unreadable video')}:null});
  await setFields(host,{Unit:'SPOTTER 002',Day:'2026-10-05',From:'05:00',To:'05:01','Looking for':'person'});await search(host);
  await expect.poll(()=>inBoard(host,root=>root.querySelector('.ft-lookbox')?.textContent||''),{timeout:20000}).toContain('Picture decoding: Video arrived');
  expect(await inBoard(host,root=>root.querySelector('.ft-lookbox').textContent)).not.toContain('No requested subject detected');
});

test('changing the unit discards a late sample from the previous request',async({page})=>{
  let release;const gate=new Promise(resolve=>release=resolve);
  const {host,asked}=await mount(page,{detect:'empty',rows:[row('SPOTTER 002'),row('SPOTTER 003')],handler:async body=>{if(body.action==='clip')await gate;return null;}});
  await setFields(host,{Unit:'SPOTTER 002',Day:'2026-10-05',From:'05:00',To:'05:01','Looking for':'person'});await search(host);
  await expect.poll(()=>asked.some(a=>a.action==='clip')).toBe(true);
  await inBoard(host,root=>{const el=root.querySelector('[aria-label="Unit"]');el.value='SPOTTER 003';el.dispatchEvent(new Event('input'));});
  release();
  await expect.poll(()=>inBoard(host,root=>root.querySelectorAll('.ft-lookbox,.ft-result').length)).toBe(0);
  await page.waitForTimeout(250);
  expect(await inBoard(host,root=>root.querySelector('[aria-label="Unit"]').value)).toBe('SPOTTER 003');
  expect(await inBoard(host,root=>root.querySelectorAll('.ft-lookbox,.ft-result').length)).toBe(0);
});

test('Watchful uses the selected historical time and exposes incomplete records without claiming no dispatch',async({page})=>{
  const {host,asked}=await mount(page,{handler:body=>body.action==='alarms'?{json:{site:{id:'11111111-1111-4111-8111-111111111111',name:'Example Builder - Project Alpha'},alarms:[],range:{begin:body.begin,end:body.end},complete:false,truncated:true,note:'Result page limit reached.'}}:null});
  await setFields(host,{Unit:'SPOTTER 002',Day:'2026-10-05',From:'05:00',To:'05:30'});await search(host);
  await expect.poll(()=>asked.filter(a=>a.action==='alarms').some(a=>a.begin===Date.UTC(2026,9,5,10)/1000 && a.end===Date.UTC(2026,9,5,10,30,59)/1000)).toBe(true);
  await expect.poll(()=>inBoard(host,root=>root.querySelector('.ft-al-head b')?.textContent||'')).toContain('Dispatch status not established');
  const text=await inBoard(host,root=>root.querySelector('.ft-alarms').textContent);
  expect(text).toContain('Result page limit reached');expect(text).toContain('does not retrieve Watchful video clips');expect(text).not.toContain('No dispatch in');
});

test('a manual clip finishing after a unit change retains its identity without replacing the new search status',async({page})=>{
  let releaseClip,releaseSearch,searchCount=0;
  const clipGate=new Promise(resolve=>releaseClip=resolve),searchGate=new Promise(resolve=>releaseSearch=resolve);
  const {host,asked}=await mount(page,{rows:[row('SPOTTER 002'),row('SPOTTER 003')],handler:async body=>{
    if(body.action==='clip')await clipGate;
    if(body.action==='search' && ++searchCount===2)await searchGate;
    if(body.action==='cameras')return{json:{cameras:[{id:body.unit==='SPOTTER 003'?502:501,name:body.unit+' / Cam 1'}]}};
    return null;
  }});
  await setFields(host,{Unit:'SPOTTER 002',Day:'2026-10-05',From:'05:00',To:'05:01','Request name':'First request'});await search(host);
  await expect.poll(()=>inBoard(host,root=>root.querySelectorAll('.ft-cam .dk-bar').length)).toBe(1);
  await inBoard(host,root=>[...root.querySelectorAll('.ft-cam button')].find(b=>b.textContent==='Pull this clip').click());
  await expect.poll(()=>asked.some(a=>a.action==='clip')).toBe(true);
  await inBoard(host,root=>{const el=root.querySelector('[aria-label="Unit"]');el.value='SPOTTER 003';el.dispatchEvent(new Event('input'));});
  await setFields(host,{'Request name':'Second request'});await search(host);
  await expect.poll(()=>searchCount).toBe(2);
  releaseClip();
  await expect.poll(()=>inBoard(host,root=>root.querySelector('.ft-mine .ft-clip b')?.textContent||'')).toBe('SPOTTER 002 / Cam 1');
  expect(await inBoard(host,root=>root.querySelector('.dk-msg.run .ft-prog')?.textContent||'')).toContain('Asking SPOTTER 003');
  expect(await inBoard(host,root=>root.querySelector('.ft-search-msg')?.textContent||'')).toBe('');
  expect(asked.find(a=>a.action==='clip').case).toBe('First request');
  releaseSearch();
  await expect.poll(()=>inBoard(host,root=>root.querySelector('.ft-cam b')?.textContent||'')).toBe('SPOTTER 003 / Cam 1');
});
