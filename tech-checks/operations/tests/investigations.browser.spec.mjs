import {test,expect} from '@playwright/test';
import {mountFleet,fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

const cameraStatus={contract:'COS_STAR_UNIT_STATUS_V1',units:[],counts:countUnits([]),feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:fresh,source:'Star4Live'};
const path=/\/functions\/v1\/cos-investigations(\?|$)/;
const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
const run=(host,fn,arg)=>host.evaluate((el,[code,arg])=>(0,eval)('('+code+')')(el.cosBoardRoot,arg),[fn.toString(),arg]);
const read=host=>run(host,r=>r.getElementById('viewInvestigations').textContent);
const click=(host,label)=>run(host,(r,label)=>{
  const button=Array.from(r.querySelectorAll('#viewInvestigations button')).find(b=>b.textContent===label);
  if(!button||button.disabled) throw Error('Unavailable button '+label);
  button.click();
},label);
const type=(host,id,text)=>run(host,(r,[id,text])=>{
  const input=r.getElementById(id);
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,text);
  input.dispatchEvent(new Event('input',{bubbles:true,composed:true}));
},[id,text]);
const visible=host=>run(host,r=>!!r?.getElementById('tabInvestigations')?.offsetWidth);
const refresh=host=>run(host,r=>r.ownerDocument.dispatchEvent(new Event('visibilitychange')));
const tab=(host,id)=>run(host,(r,id)=>r.getElementById(id).click(),id);

test('owner can leave an investigation, follow up, inspect the draft and approve privately',async({page})=>{
  let item=null;
  const calls=[];
  const {app,state}=await mountFleet(page,false,{cameraStatus});
  const host=app.locator('.cos-board-host');
  await page.route(path,route=>{
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    const body=route.request().postDataJSON(); calls.push(body);
    if(body.action==='list') return route.fulfill({headers,json:{cases:item?[item]:[]}});
    if(body.action==='start') item={id:'sample-case',title:'Test yard',revision:1,status:'queued',stage:'Checking request',progress:0,created_at:fresh,updated_at:fresh,email:body.email};
    if(body.action==='revise') item={...item,revision:3,status:'running',stage:'Collecting video',progress:48,question:null};
    if(body.action==='approve') item={...item,revision:5,status:'approved',stage:'Approved'};
    return route.fulfill({status:body.action==='start'?201:200,headers,json:{item}});
  });
  await expect(host).toBeVisible();
  await refresh(host);
  await expect.poll(()=>visible(host)).toBeTruthy();
  await tab(host,'tabInvestigations');
  await expect.poll(()=>read(host)).toContain('Start investigation');
  expect(await run(host,r=>{const el=r.querySelector('#viewInvestigations');return el.scrollWidth-el.clientWidth;})).toBeLessThanOrEqual(1);
  const message='Report of activity at test yard on Monday. <img src=x onerror=alert(1)>';
  await click(host,'Paste an email instead');
  await type(host,'ivRequest',message);
  await click(host,'Start investigation');
  await expect.poll(()=>read(host)).toContain('Checking request');
  expect(calls.find(c=>c.action==='start')).toMatchObject({requestId:expect.any(String),email:message});
  await tab(host,'tabBoard');
  item={...item,revision:2,status:'needs_input',stage:'Confirm date',question:'Which Monday?'};
  await refresh(host);
  await expect.poll(()=>run(host,r=>r.getElementById('tabInvestigations').dataset.count)).toBe('1');
  await tab(host,'tabInvestigations');
  await expect.poll(()=>read(host)).toContain('Which Monday?');
  await type(host,'ivNote','Monday the 12th');
  await click(host,'Resume investigation');
  await expect.poll(()=>read(host)).toContain('Collecting video');
  expect(calls.find(c=>c.action==='revise')).toMatchObject({revision:2,note:'Monday the 12th'});
  await click(host,'‹ All investigations');
  await page.route(/sample-case\/a\.jpg/,r=>r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')}));
  item={...item,revision:4,status:'ready',stage:'Review the draft',progress:100,gaps:['No south view'],
    site:'Test yard',report:{summary:'Owner findings',customer:'A truck entered.',coverage:'Selected stills only.',monitoring:'Private response notes'},
    evidence:[{id:'a',camera:'Cam 1',at:fresh,seconds:14,caption:'Truck in sight',stillAt:'2026-10-06T17:55:05Z',still:'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/cos-investigations/sample-case/a.jpg?token=fixture',url:'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/cos-investigations/sample-case/a.mp4?token=fixture'}],
    timeline:[{at:fresh,source:'Watchful',text:'Response log'}]};
  await refresh(host);
  await expect.poll(()=>read(host)).toContain('Review the draft');
  await run(host,r=>r.querySelector('.iv-case').click());
  await expect.poll(()=>read(host)).toContain('Approve report');
  expect(await run(host,r=>r.querySelector('.iv-paper').textContent)).not.toMatch(/Private|Watchful|Owner findings|alert\(1\)/);
  expect(await run(host,r=>r.querySelector('.iv-paper').textContent)).toContain('Draft');
  expect(await run(host,r=>r.querySelector('.iv-media video')?.src)).toContain('/sample-case/a.mp4');
  expect(await run(host,r=>r.querySelector('img[src="x"]'))).toBeNull();
  expect(await run(host,r=>{const el=r.querySelector('#viewInvestigations');return el.scrollWidth-el.clientWidth;})).toBeLessThanOrEqual(1);
  await expect.poll(()=>run(host,r=>[...r.querySelectorAll('.iv-paper img')].filter(i=>i.naturalWidth).length)).toBe(2);
  const popup=page.waitForEvent('popup',{timeout:5000});
  await click(host,'Print or save PDF');
  const report=await popup;
  await expect(report.locator('article')).toContainText('Truck in sight');
  await expect(report.locator('article')).toContainText('12:55:05 PM CDT');
  expect(await report.locator('article').textContent()).not.toMatch(/Watchful|Owner findings|Private|alert\(1\)/);
  await report.close();
  await click(host,'Approve report');
  expect(calls.filter(x=>x.action==='approve')).toHaveLength(0);
  await click(host,'Confirm approval');
  await expect.poll(()=>read(host)).toContain('Approved privately');
  expect(calls.filter(x=>x.action==='approve')).toEqual([{action:'approve',id:'sample-case',revision:4}]);
  expect(await run(host,r=>r.querySelector('.iv-paper').textContent)).not.toContain('Draft');
  expect(state.errors).toEqual([]);
});

test('denied account sees no investigation tab',async({page})=>{
  const {app}=await mountFleet(page,true,{cameraStatus});
  const host=app.locator('.cos-board-host');
  await page.route(path,r=>r.fulfill({status:r.request().method()==='OPTIONS'?204:403,headers}));
  await expect(host).toBeVisible();
  await refresh(host);
  await expect.poll(()=>visible(host)).toBe(false);
  await tab(host,'tabInvestigations');
  expect(await run(host,r=>r.querySelector('#viewInvestigations').hidden)).toBe(true);
});
