import {test,expect} from '@playwright/test';
import {mountFleet,fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

const cameraStatus={contract:'COS_STAR_UNIT_STATUS_V1',units:[],counts:countUnits([]),feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:fresh,source:'Star4Live'};
const path=/\/functions\/v1\/cos-investigations(\?|$)/;
const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
const sitesRead={action:'sites',begin:1791050400,end:1791309600};
const checkedSites=(route,body)=>{
  expect(body).toEqual(sitesRead);
  return route.fulfill({headers,json:{sites:[]}});
};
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
const linkCase=(page,id)=>page.addInitScript(id=>{
  if (window===parent && location.pathname==='/fleet-dashboard-fixture') {
    history.replaceState({},'',location.pathname+'?visionCase='+id);
  }
},id);

for (const access of ['owner','denied']) test('direct case link with no camera status feed · '+access,async({page})=>{
  const id='614a6584-1edf-44b9-b01a-9bdd7c6db511';
  const item={id,title:'Earlier review',revision:6,status:'approved',stage:'Approved',progress:100,created_at:fresh,updated_at:fresh};
  await linkCase(page,id);
  const calls=[];
  const {app,state}=await mountFleet(page,false,{cameraStatus:null,advancingClock:true,installRoutes:async page=>page.route(path,route=>{
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    const body=route.request().postDataJSON();
    calls.push(body);
    if(access==='denied') return route.fulfill({status:403,headers,json:{error:'Owner access required.'}});
    if(body.action==='list') return route.fulfill({headers,json:{cases:[]}});
    if(body.action==='sites') return checkedSites(route,body);
    if(body.action==='detail' && body.id===id) return route.fulfill({headers,json:{item}});
    return route.abort();
  })});
  const host=app.locator('.cos-board-host');
  await refresh(host);
  await expect.poll(()=>calls.length).toBeGreaterThan(0);
  if(access==='owner'){
    await expect.poll(()=>read(host)).toContain(item.title);
    await page.clock.runFor(9000);
    expect(await read(host)).toContain('Approved privately');
    expect(await read(host)).not.toContain('Approve report');
    expect(calls).toContainEqual({action:'detail',id});
    // Followed once, then gone from the address, so the next board mount
    // (Tech Check's manager view, back to Fleet) stays where it was sent.
    await expect.poll(()=>page.url()).not.toContain('visionCase');
  }else{
    await expect.poll(()=>visible(host)).toBe(false);
    expect(calls.some(b=>b.action!=='list')).toBe(false);
    expect(await read(host)).not.toContain(item.title);
  }
  expect(calls.every(b=>b.action==='list'||b.action==='detail'||(access==='owner'&&b.action==='sites'))).toBe(true);
  if(access==='owner')expect(calls.filter(b=>b.action==='sites')).toEqual([sitesRead]);
  expect(state.errors).toEqual([]);
});

test('private case link, playback, review history and notes survive background polls',async({page})=>{
  const id='1f36c4b4-4fca-444e-a004-cbfc6a41c690';
  const base='https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/cos-investigations/'+id+'/';
  const item={id,title:'Warehouse review',shortSite:'Warehouse',revision:10,status:'ready',stage:'Draft ready',progress:100,
    created_at:fresh,updated_at:fresh,site:'Warehouse',email:'Watchful email',
    gaps:['GPT partial footage','Watchful missing footage','Becklar activity log unavailable'],
    timeline:[{at:fresh,source:'Watchful',text:'Response log'}],
    history:[{at:fresh,revision:6,status:'ready'}],
    report:{summary:'Owner findings',confirmed:'Vehicle visible.',possible:'Second angle may overlap.',questions:'Exit time unknown.',
      customer:'A truck entered.',coverage:'Selected stills only.',monitoring:'Private response notes'},
    evidence:[{id:'a',camera:'Cam 1',at:fresh,seconds:14,key:true,caption:'Truck in sight',stillAt:fresh,
      still:base+'a.jpg?token=fixture',url:base+'a.mp4?token=fixture'}],
    files:{video:base+'compiled.mp4?token=fixture',pdf:base+'report.pdf?token=fixture'}};
  const calls=[];
  await linkCase(page,id);
  const {app,state}=await mountFleet(page,false,{cameraStatus,advancingClock:true,installRoutes:async page=>page.route(path,route=>{
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    const b=route.request().postDataJSON();calls.push(b);
    if (b.action==='list') return route.fulfill({headers,json:{cases:[item]}});
    if (b.action==='sites') return checkedSites(route,b);
    if (b.action==='history') return route.fulfill({headers,json:{item:{...item,title:'Previous version',revision:6}}});
    expect(b).toEqual({action:'detail',id});
    return route.fulfill({headers,json:{item}});
  })});
  await page.route(/a\.jpg\?token=fixture/,route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')}));
  const host=app.locator('.cos-board-host');
  await refresh(host);
  await expect.poll(()=>visible(host)).toBeTruthy();
  await expect.poll(()=>read(host)).toContain('Approve report');
  expect(await read(host)).not.toMatch(/gpt|watchful|becklar/i);
  expect(await run(host,r=>r.querySelectorAll('.iv-heading a').length)).toBe(2);
  expect(await run(host,r=>r.querySelector('.iv-limit').open)).toBe(false);
  await type(host,'ivNote','Check the drive at 8.');
  await run(host,r=>{
    const player=r.querySelector('.iv-media video');
    player.dataset.same='yes';
    Object.defineProperty(player,'paused',{value:false,configurable:true});
    const detail=r.querySelector('.iv-limit');
    detail.open=true;
    detail.scrollIntoView({block:'start'});
  });
  const details=calls.filter(b=>b.action==='detail').length;
  await page.clock.runFor(17000);
  await refresh(host);
  await expect.poll(()=>calls.filter(b=>b.action==='list').length).toBeGreaterThan(1);
  expect(calls.filter(b=>b.action==='detail')).toHaveLength(details);
  item.revision=11;
  item.stage='Additional footage checked';
  await refresh(host);
  await expect.poll(()=>calls.filter(b=>b.action==='detail').length).toBeGreaterThan(details);
  await page.clock.runFor(1100);
  expect(await read(host)).not.toContain('Additional footage checked');
  await run(host,r=>{delete r.querySelector('.iv-media video').paused;});
  await page.clock.runFor(1100);
  await expect.poll(()=>read(host)).toContain('Additional footage checked');
  expect(await run(host,r=>[r.querySelector('.iv-media video').dataset.same,r.getElementById('ivNote').value,r.querySelector('.iv-limit').open])).toEqual(['yes','Check the drive at 8.',true]);
  await run(host,r=>r.querySelector('.iv-history').click());
  await expect.poll(()=>read(host)).toContain('Previous version');
  expect(await read(host)).not.toContain('Approve report');
  await click(host,'‹ Current case');
  await expect.poll(()=>read(host)).toContain('Approve report');
  expect(await run(host,r=>r.getElementById('ivNote').value)).toBe('Check the drive at 8.');
  expect(calls.filter(b=>!['list','detail','history','sites'].includes(b.action))).toEqual([]);
  expect(calls.filter(b=>b.action==='sites')).toEqual([sitesRead]);
  expect(state.errors).toEqual([]);
});
