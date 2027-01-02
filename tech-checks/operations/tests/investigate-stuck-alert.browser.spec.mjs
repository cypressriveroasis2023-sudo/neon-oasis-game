import {test,expect} from '@playwright/test';
import {mountFleet,fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

/* James, 20 Dec 2026: a case that stops on a question sat 11 hours unseen. The Investigate count turns red
   while a case needs his answer (or failed); a report that is only ready keeps the quiet count.
   1 Jan 2027: the quiet count is the one COS gold with dark digits (it was teal; James's gold theme, #1173). */

const cameraStatus={contract:'COS_STAR_UNIT_STATUS_V1',units:[],counts:countUnits([]),feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:fresh,source:'Star4Live'};
const path=/\/functions\/v1\/cos-investigations(\?|$)/;
const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
const run=(host,fn,arg)=>host.evaluate((el,[code,arg])=>(0,eval)('('+code+')')(el.cosBoardRoot,arg),[fn.toString(),arg]);
const mk=(id,status,extra={})=>({id,title:'Inteplast Warehouse · speed test',revision:4,status,stage:'Confirm the incident location',progress:10,created_at:fresh,updated_at:fresh,...extra});

async function mount(page,cases){
  const {app}=await mountFleet(page,false,{cameraStatus});
  const host=app.locator('.cos-board-host');
  await page.route(path,route=>{
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    const body=route.request().postDataJSON();
    if(body.action==='list') return route.fulfill({headers,json:{cases}});
    return route.fulfill({headers,json:{item:cases[0]}});
  });
  await expect(host).toBeVisible();
  await run(host,r=>r.ownerDocument.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(()=>run(host,r=>!r.getElementById('tabInvestigations').hidden)).toBe(true);
  return host;
}
const badge=host=>run(host,r=>{const t=r.getElementById('tabInvestigations');
  return {count:t.dataset.count||'',urgent:'urgent' in t.dataset,bg:getComputedStyle(t,'::after').backgroundColor};});

test('a case waiting on the Owner makes the Investigate count red',async({page})=>{
  const host=await mount(page,[mk('aede5e5f-b6af-4228-b7be-df260d953811','needs_input',{question:'Confirm the property.'})]);
  await expect.poll(()=>badge(host).then(b=>b.count)).toBe('1');
  const b=await badge(host);
  expect(b.urgent).toBe(true);
  expect(b.bg).toBe('rgb(229, 36, 59)');
});

test('a ready report keeps the quiet gold count',async({page})=>{
  const host=await mount(page,[mk('aaaaaaaa-1111-4111-8111-111111111111','ready',{stage:'Ready'})]);
  await expect.poll(()=>badge(host).then(b=>b.count)).toBe('1');
  const b=await badge(host);
  expect(b.urgent).toBe(false);
  expect(b.bg).toBe('rgb(226, 181, 68)');
});
