import {test,expect} from '@playwright/test';
import {mountFleet,fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

/* James, 31 Dec 2026: "cancel an investigation also or clear it out but it can archive for a certain time".
   Cancel on any case not yet approved; Clear out moves it to Archived, kept 90 days, restorable. */

const cameraStatus={contract:'COS_STAR_UNIT_STATUS_V1',units:[],counts:countUnits([]),feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:fresh,source:'Star4Live'};
const path=/\/functions\/v1\/cos-investigations(\?|$)/;
const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
const run=(host,fn,arg)=>host.evaluate((el,[code,arg])=>(0,eval)('('+code+')')(el.cosBoardRoot,arg),[fn.toString(),arg]);
const text=(host,sel)=>run(host,(r,sel)=>r.querySelector(sel)?.textContent||'',sel);
const press=(host,scope,label)=>run(host,(r,[scope,label])=>{
  const b=Array.from(r.querySelectorAll(scope+' button')).find(x=>x.textContent.trim().startsWith(label));
  if(!b||b.disabled) throw Error('Unavailable button '+label);
  b.click();
},[scope,label]);
const shown=(host,id)=>run(host,(r,id)=>{const el=r.getElementById(id);return !!el&&el.offsetWidth>0&&!el.closest('[hidden]');},id);
const mk=(id,status,title)=>({id,title,revision:2,status,stage:'Stage',progress:status==='ready'?100:40,created_at:fresh,updated_at:fresh,site:title});

const A='aaaaaaaa-1111-4111-8111-111111111111', B='bbbbbbbb-2222-4222-8222-222222222222';

async function mount(page){
  const calls=[];
  const cases=[mk(A,'needs_input','Inteplast · Missing pallets'),mk(B,'approved','Heritage · Fence')];
  const archive=new Map();
  const {app}=await mountFleet(page,false,{cameraStatus});
  const host=app.locator('.cos-board-host');
  await page.route(path,route=>{
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    const b=route.request().postDataJSON(); calls.push(b);
    const find=id=>cases.find(c=>c.id===id);
    if(b.action==='list') return route.fulfill({headers,json:{cases:cases.filter(c=>!archive.has(c.id))}});
    if(b.action==='archived') return route.fulfill({headers,json:{cases:cases.filter(c=>archive.has(c.id)).map(c=>({...c,archived:archive.get(c.id)}))}});
    if(b.action==='detail') return route.fulfill({headers,json:{item:{...find(b.id),...(archive.has(b.id)?{archived:archive.get(b.id)}:{})}}});
    if(b.action==='cancel'){ const c=find(b.id); Object.assign(c,{status:'cancelled',revision:c.revision+1,stage:'Cancelled'}); return route.fulfill({headers,json:{item:c}}); }
    if(b.action==='archive'){ const a={at:'2026-12-31T16:00:00Z',purgeAfter:'2027-03-31T16:00:00Z'}; archive.set(b.id,a); return route.fulfill({headers,json:{id:b.id,archived:a}}); }
    if(b.action==='restore'){ archive.delete(b.id); return route.fulfill({headers,json:{id:b.id,archived:null}}); }
    return route.fulfill({status:400,headers,json:{error:'unexpected'}});
  });
  await expect(host).toBeVisible();
  await run(host,r=>r.ownerDocument.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(()=>shown(host,'tabInvestigations')).toBeTruthy();
  await run(host,r=>r.getElementById('tabInvestigations').click());
  await expect.poll(()=>text(host,'#viewInvestigations .iv-cases')).toContain('Missing pallets');
  return {host,calls};
}

test('a stopped case can be cancelled, then cleared out, then restored',async({page})=>{
  const {host,calls}=await mount(page);
  await press(host,'#viewInvestigations .iv-cases','Case aaaaaaaa');
  await expect.poll(()=>text(host,'#viewInvestigations .iv-review')).toContain('Cancel investigation');
  await press(host,'#viewInvestigations .iv-review','Cancel investigation');
  expect(await text(host,'#viewInvestigations .iv-review')).toContain('cannot be resumed');
  await press(host,'#viewInvestigations .iv-review','Confirm cancellation');
  await expect.poll(()=>calls.some(c=>c.action==='cancel'&&c.id===A)).toBe(true);
  await expect.poll(()=>text(host,'#viewInvestigations .iv-clear')).toContain('Done with this case?');
  await press(host,'#viewInvestigations .iv-clear','Clear out');
  expect(await text(host,'#viewInvestigations .iv-clear')).toContain('90 days');
  await press(host,'#viewInvestigations .iv-clear','Clear it out');
  await expect.poll(()=>text(host,'#viewInvestigations .iv-notice')).toContain('Archived until Mar 31, 2027');
  expect(await text(host,'#viewInvestigations .iv-cases > .iv-case')).not.toContain('Missing pallets');
  await run(host,r=>{const d=r.querySelector('#viewInvestigations .iv-archive');d.open=true;d.dispatchEvent(new Event('toggle'));});
  await expect.poll(()=>text(host,'#viewInvestigations .iv-archive')).toContain('deleted Mar 31, 2027');
  await press(host,'#viewInvestigations .iv-archive','Restore');
  await expect.poll(()=>calls.some(c=>c.action==='restore'&&c.id===A)).toBe(true);
  await expect.poll(()=>text(host,'#viewInvestigations .iv-notice')).toContain('back in your cases');
});

test('an approved case offers Clear out but not Cancel',async({page})=>{
  const {host}=await mount(page);
  await press(host,'#viewInvestigations .iv-cases','Case bbbbbbbb');
  await expect.poll(()=>text(host,'#viewInvestigations .iv-clear')).toContain('Clear out');
  expect(await text(host,'#viewInvestigations')).not.toContain('Cancel investigation');
});
