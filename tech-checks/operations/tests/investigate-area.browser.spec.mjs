import {test,expect} from '@playwright/test';
import {mountFleet,fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

/* James, 19 Dec 2026: one Investigate area. Cases, Footage and Motion share one tab with a switch;
   the case form takes a site, days and times; the list can be searched and filtered; a long list of gaps folds
   into one row per camera. */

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

const mk=(id,status,title,extra={})=>({id,title,revision:2,status,stage:status==='running'?'Collecting video':'Ready',progress:status==='running'?40:100,created_at:fresh,updated_at:fresh,...extra});
const detail=mk('aaaaaaaa-1111-4111-8111-111111111111','ready','Inteplast Warehouse · Equipment leaves',{
  site:'Inteplast Warehouse',
  report:{summary:'Equipment left at 5:12 AM.',customer:'x',monitoring:'m',coverage:'Two cameras covered the window.',response:'No dispatch.'},
  gaps:[
    ...Array.from({length:6},(_,i)=>'SOLARSPOTTER 053 · SS053_1 at 2026-12-14T1'+i+':05:12.000Z — Only part of the hour was recorded ('+(10+i)+' of 60 minutes).'),
    ...Array.from({length:3},(_,i)=>'SOLARSPOTTER 053 · SS053_1 at 2026-12-14T1'+i+':35:00.000Z — The camera clock disagrees with the recording.'),
    'HELIOS 002 · Helios 002 Cam 001 at 2026-12-14T11:00:00.000Z — No usable video came back.',
  ],
  evidence:[
    {id:'e1',camera:'Spotter 001 · Cam 2',at:'2026-12-14T11:12:00Z',seconds:0,caption:'A truck backs up.',key:true,event:'ev1'},
    {id:'e2',camera:'Spotter 001 · Cam 3',at:'2026-12-14T11:12:20Z',seconds:0,caption:'Equipment is loaded.',key:true,event:'ev1'},
  ]});
const list=[
  detail,
  mk('bbbbbbbb-2222-4222-8222-222222222222','running','Blazer Clay Road · People walking',{site:'Blazer Clay Road'}),
  mk('cccccccc-3333-4333-8333-333333333333','approved','Heritage · Fence',{site:'Heritage'}),
];

async function mount(page,{footage=false}={}){
  const calls=[];
  const {app}=await mountFleet(page,false,{cameraStatus});
  const host=app.locator('.cos-board-host');
  await page.route(path,route=>{
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    const body=route.request().postDataJSON(); calls.push(body);
    if(body.action==='list') return route.fulfill({headers,json:{cases:list}});
    if(body.action==='detail') return route.fulfill({headers,json:{item:list.find(c=>c.id===body.id)}});
    if(body.action==='start'){
      const item=mk(crypto.randomUUID?.()||'dddddddd-4444-4444-8444-'+String(calls.length).padStart(12,'0'),'queued','New investigation',{revision:1,stage:'Checking request',progress:0});
      return route.fulfill({status:201,headers,json:{item}});
    }
    return route.fulfill({status:400,headers,json:{error:'unexpected'}});
  });
  await expect(host).toBeVisible();
  await run(host,r=>r.ownerDocument.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(()=>shown(host,'tabInvestigations')).toBeTruthy();
  if(footage) await run(host,r=>{r.getElementById('tabFoot').hidden=false;r.getElementById('tabMotion').hidden=false;});
  return {host,calls};
}
const shot=async(page,name)=>{ if(process.env.SHOT_DIR) await page.screenshot({path:process.env.SHOT_DIR+'/'+name+'.png'}); };

// On a phone the cases come first and the form opens from + New investigation.
const openForm=async host=>{await expect.poll(()=>run(host,r=>!!r.querySelector('#viewInvestigations .iv-intake'))).toBe(true);await run(host,r=>{const b=r.querySelector('#viewInvestigations .iv-new');if(b&&b.offsetWidth)b.click();});};

test('Cases, Footage and Motion are one tab with a switch',async({page},info)=>{
  const {host}=await mount(page,{footage:true});
  expect(await text(host,'#tabInvestigations')).toContain('Investigate');
  expect(await shown(host,'tabFoot')).toBe(false);
  expect(await shown(host,'tabMotion')).toBe(false);
  await run(host,r=>r.getElementById('tabInvestigations').click());
  await expect.poll(()=>text(host,'#viewInvestigations .inv-sub')).toContain('Cases');
  expect(await text(host,'#viewInvestigations .inv-sub')).toContain('Footage');
  expect(await text(host,'#viewInvestigations .inv-sub')).toContain('Motion');
  await shot(page,'cases-'+info.project.name);
  await press(host,'#viewInvestigations .inv-sub','Footage');
  await expect.poll(()=>run(host,r=>!r.getElementById('viewFoot').hidden)).toBe(true);
  expect(await run(host,r=>r.getElementById('tabInvestigations').getAttribute('aria-selected'))).toBe('true');
  expect(await text(host,'#viewFoot .inv-sub')).toContain('Cases');
  await shot(page,'footage-'+info.project.name);
  await press(host,'#viewFoot .inv-sub','Motion');
  await expect.poll(()=>run(host,r=>!r.getElementById('viewMotion').hidden)).toBe(true);
  await press(host,'#viewMotion .inv-sub','Cases');
  await expect.poll(()=>run(host,r=>!r.getElementById('viewInvestigations').hidden)).toBe(true);
  expect(await run(host,r=>{const el=r.getElementById('viewInvestigations');return el.scrollWidth-el.clientWidth;})).toBeLessThanOrEqual(1);
});

test('with no footage tools the Owner sees no switch',async({page})=>{
  const {host}=await mount(page);
  await run(host,r=>r.getElementById('tabInvestigations').click());
  await expect.poll(()=>text(host,'#viewInvestigations')).toContain('New investigation');
  expect(await run(host,r=>r.querySelector('#viewInvestigations .inv-sub').hidden)).toBe(true);
});

test('the form sends plain request text; several days send one case per day',async({page},info)=>{
  const {host,calls}=await mount(page);
  await run(host,r=>r.getElementById('tabInvestigations').click());
  await openForm(host);
  await expect.poll(()=>shown(host,'ivSite')).toBeTruthy();
  expect(await run(host,r=>r.querySelector('#viewInvestigations .iv-intake button.primary').disabled)).toBe(true);
  await fill(host,'ivSite','Inteplast Warehouse');
  await fill(host,'ivDay','2026-12-13');
  await fill(host,'ivFrom','22:00');
  await fill(host,'ivTo','06:00');
  await fill(host,'ivFocus','equipment leaving');
  await shot(page,'form-'+info.project.name);
  await press(host,'#viewInvestigations .iv-intake','Start investigation');
  await expect.poll(()=>calls.filter(c=>c.action==='start').length).toBe(1);
  expect(calls.find(c=>c.action==='start').email).toBe(
    'Site: Inteplast Warehouse\nDate: Sun, Dec 13, 2026 (Central time)\nTime: 10:00 PM to 6:00 AM the next morning\nLook for: equipment leaving');
  // second request: three days
  await run(host,r=>r.querySelector('#viewInvestigations .iv-nav button').click()); // back to all cases
  await openForm(host);
  await expect.poll(()=>shown(host,'ivSite')).toBeTruthy();
  await press(host,'#viewInvestigations .iv-intake','Several days');
  await fill(host,'ivSite','Heritage');
  await fill(host,'ivDay','2026-12-11');
  await fill(host,'ivLast','2026-12-13');
  await fill(host,'ivFrom','00:00');
  await fill(host,'ivTo','23:59');
  await press(host,'#viewInvestigations .iv-intake','Start investigations');
  await expect.poll(()=>calls.filter(c=>c.action==='start').length).toBe(4);
  const starts=calls.filter(c=>c.action==='start').slice(1);
  expect(starts.map(c=>c.email.split('\n')[1])).toEqual([
    'Date: Fri, Dec 11, 2026 (Central time)','Date: Sat, Dec 12, 2026 (Central time)','Date: Sun, Dec 13, 2026 (Central time)']);
  expect(new Set(starts.map(c=>c.requestId)).size).toBe(3);
  await expect.poll(()=>text(host,'#viewInvestigations')).toContain('Started 3 cases');
});

test('the list is searchable and filters by who needs to act',async({page})=>{
  const {host}=await mount(page);
  await run(host,r=>r.getElementById('tabInvestigations').click());
  await expect.poll(()=>run(host,r=>r.querySelectorAll('#viewInvestigations .iv-case').length)).toBe(3);
  await press(host,'#viewInvestigations .iv-chips','Needs you');
  await expect.poll(()=>run(host,r=>r.querySelectorAll('#viewInvestigations .iv-case').length)).toBe(1);
  expect(await text(host,'#viewInvestigations .iv-case')).toContain('Inteplast');
  await press(host,'#viewInvestigations .iv-chips','All');
  await run(host,r=>{const el=r.querySelector('#viewInvestigations input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'blazer');el.dispatchEvent(new Event('input',{bubbles:true,composed:true}));});
  await expect.poll(()=>run(host,r=>r.querySelectorAll('#viewInvestigations .iv-case').length)).toBe(1);
  expect(await text(host,'#viewInvestigations .iv-case')).toContain('Blazer');
  expect(await text(host,'#viewInvestigations .iv-case')).toContain('Working for');
  await run(host,r=>{const el=r.querySelector('#viewInvestigations input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'zzzz');el.dispatchEvent(new Event('input',{bubbles:true,composed:true}));});
  await expect.poll(()=>text(host,'#viewInvestigations .iv-list')).toContain('No case matches');
});

test('a case opens with an at-a-glance strip and gaps folded by camera',async({page},info)=>{
  const {host}=await mount(page);
  await run(host,r=>r.getElementById('tabInvestigations').click());
  await expect.poll(()=>run(host,r=>r.querySelectorAll('#viewInvestigations .iv-case').length)).toBe(3);
  await run(host,r=>Array.from(r.querySelectorAll('#viewInvestigations .iv-case')).find(b=>b.textContent.includes('Inteplast')).click());
  await expect.poll(()=>text(host,'#viewInvestigations .iv-glance')).toContain('key moment');
  const glance=await text(host,'#viewInvestigations .iv-glance');
  expect(glance).toMatch(/1\s*key moment/);
  expect(glance).toMatch(/2\s*cameras/);
  await run(host,r=>{for(const d of r.querySelectorAll('#viewInvestigations .iv-sources details.iv-fold')) if(d.textContent.includes('Coverage')) d.open=true;});
  const gaps=await text(host,'#viewInvestigations .iv-gaps');
  expect(gaps).toContain('SOLARSPOTTER 053 · SS053_1 · 9 gaps');
  expect(gaps).toContain('HELIOS 002 · Helios 002 Cam 001 · 1 gap');
  expect(await run(host,r=>r.querySelectorAll('#viewInvestigations .iv-gaps > details').length)).toBe(2);
  await shot(page,'case-'+info.project.name);
  expect(await run(host,r=>{const el=r.getElementById('viewInvestigations');return el.scrollWidth-el.clientWidth;})).toBeLessThanOrEqual(1);
});
