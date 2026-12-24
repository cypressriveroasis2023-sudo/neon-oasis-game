import {test,expect} from '@playwright/test';
import {mountFleet,fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

/* James, 20 Dec 2026: the Inteplast speed test stopped twice on "No single COS site matches". The form now
   offers the COS register's own sites: typing a name, street or unit lists them, a tap picks one, the unit
   becomes a list of that site's units, and the request carries the exact names so COS finds the site itself. */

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
const fill=(host,id,value)=>run(host,(r,[id,value])=>{
  const el=r.getElementById(id);
  const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);
  el.dispatchEvent(new Event('input',{bubbles:true,composed:true}));
},[id,value]);
const shown=(host,id)=>run(host,(r,id)=>{const el=r.getElementById(id);return !!el&&el.offsetWidth>0&&!el.closest('[hidden]');},id);
const siteName='Rosenberger Construction: Inteplast Warehouse · 7255 Neuhaus St, Houston, Tx, 77061';
const sites=[{site:siteName,units:['SOLARSPOTTER 007','SPOTTER 101']},{site:'Acme · 1 Main St',units:['RANGER 004']}];

async function mount(page,{sitesOk=true}={}){
  const calls=[];
  const {app}=await mountFleet(page,false,{cameraStatus});
  const host=app.locator('.cos-board-host');
  await page.route(path,route=>{
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    const body=route.request().postDataJSON(); calls.push(body);
    if(body.action==='list') return route.fulfill({headers,json:{cases:[]}});
    if(body.action==='sites') return sitesOk ? route.fulfill({headers,json:{sites}}) : route.fulfill({status:503,headers,json:{error:'x'}});
    if(body.action==='start') return route.fulfill({status:201,headers,json:{item:{id:'dddddddd-4444-4444-8444-000000000001',title:'New',revision:1,status:'queued',stage:'Checking request',progress:0,created_at:fresh,updated_at:fresh}}});
    return route.fulfill({status:400,headers,json:{error:'unexpected'}});
  });
  await expect(host).toBeVisible();
  await run(host,r=>r.ownerDocument.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(()=>shown(host,'tabInvestigations')).toBeTruthy();
  await run(host,r=>r.getElementById('tabInvestigations').click());
  await openForm(host);
  await expect.poll(()=>shown(host,'ivSite')).toBeTruthy();
  return {host,calls};
}
const shot=async(page,name)=>{ if(process.env.SHOT_DIR) await page.screenshot({path:process.env.SHOT_DIR+'/'+name+'.png'}); };

// On a phone the cases come first and the form opens from + New investigation.
const openForm=async host=>{await expect.poll(()=>run(host,r=>!!r.querySelector('#viewInvestigations .iv-intake'))).toBe(true);await run(host,r=>{const b=r.querySelector('#viewInvestigations .iv-new');if(b&&b.offsetWidth)b.click();});};

test('typing a unit lists its COS site; a tap picks it and the request carries the exact names',async({page},info)=>{
  const {host,calls}=await mount(page);
  await expect.poll(()=>calls.some(c=>c.action==='sites')).toBe(true);
  await fill(host,'ivSite','solar spotter 007');
  await expect.poll(()=>text(host,'#viewInvestigations .iv-picks')).toContain('Inteplast Warehouse');
  expect(await run(host,r=>r.querySelectorAll('#viewInvestigations .iv-pick').length)).toBe(1);
  await shot(page,'picker-list-'+info.project.name);
  await run(host,r=>r.querySelector('#viewInvestigations .iv-pick').click());
  await expect.poll(()=>text(host,'#viewInvestigations .iv-picked')).toContain('Found in COS · 2 units');
  expect(await run(host,r=>r.getElementById('ivSite').value)).toBe(siteName);
  expect(await run(host,r=>r.getElementById('ivUnit').tagName+':'+r.getElementById('ivUnit').value)).toBe('SELECT:SOLARSPOTTER 007');
  await fill(host,'ivDay','2026-12-14');
  await fill(host,'ivFrom','05:05');
  await fill(host,'ivTo','09:40');
  await shot(page,'picker-picked-'+info.project.name);
  expect(await run(host,r=>{const el=r.getElementById('viewInvestigations');return el.scrollWidth-el.clientWidth;})).toBeLessThanOrEqual(1);
  await press(host,'#viewInvestigations .iv-intake','Start investigation');
  await expect.poll(()=>calls.filter(c=>c.action==='start').length).toBe(1);
  const email=calls.find(c=>c.action==='start').email;
  expect(email).toContain('\nCOS site: '+siteName);
  expect(email).toContain('\nCOS unit: SOLARSPOTTER 007');
  const ask=calls.filter(c=>c.action==='sites').at(-1);
  expect(ask.end).toBeGreaterThan(ask.begin);
});

test('Change drops the pick; typing again sends free text with no COS lines',async({page})=>{
  const {host,calls}=await mount(page);
  await fill(host,'ivSite','inteplast');
  await expect.poll(()=>run(host,r=>r.querySelectorAll('#viewInvestigations .iv-pick').length)).toBe(1);
  await run(host,r=>r.querySelector('#viewInvestigations .iv-pick').click());
  await press(host,'#viewInvestigations .iv-picked','Change');
  await expect.poll(()=>run(host,r=>r.getElementById('ivUnit').tagName)).toBe('INPUT');
  await fill(host,'ivSite','Somewhere new');
  await expect.poll(()=>text(host,'#viewInvestigations .iv-intake')).toContain('No COS site matches');
  await fill(host,'ivDay','2026-12-14'); await fill(host,'ivFrom','05:05'); await fill(host,'ivTo','09:40');
  await press(host,'#viewInvestigations .iv-intake','Start investigation');
  await expect.poll(()=>calls.filter(c=>c.action==='start').length).toBe(1);
  expect(calls.find(c=>c.action==='start').email).not.toContain('COS site');
});

test('when COS sites cannot load the form still works by typing',async({page})=>{
  const {host}=await mount(page,{sitesOk:false});
  await expect.poll(()=>text(host,'#viewInvestigations .iv-intake')).toContain('COS sites could not be loaded');
  await fill(host,'ivSite','Inteplast');
  expect(await run(host,r=>r.querySelectorAll('#viewInvestigations .iv-pick').length)).toBe(0);
});
