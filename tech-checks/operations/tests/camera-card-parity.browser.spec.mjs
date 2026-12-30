import {test,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

const unit = (name, extra = {}) => ({
  unit: name, placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN',
  cameras: 1, online: 1, offline: 0, unknown: 0, down: [], onlineInShop: false, publicIp: null, observedAt: fresh,
  cameraList: [{name: name + ' / Cam 1', status: 'online', atSite: true}], source: 'star4live', ...extra,
});
const units = [
  unit('HELIOS 001'),
  unit('SPOTTER 002', {state: 'RED', online: 0, offline: 1, site: 'Fixture depot', publicIp: '203.0.113.42', cameraList: [{name: 'SPOTTER 002 / Cam 1', status: 'offline', atSite: true}]}),
  unit('SPOTTER 003', {state: 'YELLOW', cameras: 2, offline: 1, cameraList: [{name: 'SPOTTER 003 / Cam 1', status: 'online', atSite: true}, {name: 'SPOTTER 003 / Cam 2', status: 'offline', atSite: true}]}),
  unit('SPOTTER 004', {state: 'UNKNOWN', online: 0, unknown: 1, observedAt: '2026-10-01T00:00:00Z', cameraList: [{name: 'SPOTTER 004 / Cam 1', status: 'offline', atSite: true}]}),
  unit('SNIPER 301', {source:'ip_check', cameraList:[{name:'Avigilon fixture channel',status:'online'}]}),
  unit('RII-004', {source:'reconeyez',cameraList:[], placement:'FIELD'}),
  unit('SNIPER 4-100', {placement: 'SHOP', site: null, state: 'RED', online: 0, offline: 1, source: 'ip_check', cameraList: [{name: 'SNIPER 4-100 / Cam 1', status: 'offline', atSite: true}]}),
];
const reportOf = (rows, extra = {}) => ({
  contract: 'COS_STAR_UNIT_STATUS_V1', units: rows, counts: countUnits(rows),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live', ...extra,
});

const target = '1832148';
const blocked = 'Current tracker and mHelp source disagree for this Product ID.';
const seed=units.map((r,i)=>({...r,productId:r.unit==='RII-004'?'':r.unit==='SPOTTER 002'?target:String(2000000+i)}));
const inBoard=(host,fn,input)=>host.evaluate((element,[source,a])=>(0,eval)('('+source+')')(element.cosBoardRoot,a),[fn.toString(),input]);
for(const it of [false,true]) test((it?'IT':'Owner')+' camera cards use the same controls with truthful provider availability', async ({page},info)=>{
  test.skip(!['mobile-390','desktop-1440'].includes(info.project.name), 'phone and desktop widths');
  const {app,state} = await mountFleet(page,it,{cameraStatus:reportOf(seed),skipInitialFieldCount:true});
  const host=app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(()=>inBoard(host,root=>root.querySelectorAll("#tiles .tile").length)).toBe(4);
  const actions=()=>inBoard(host,root=>[...root.querySelectorAll('#panel .card-shortcuts button')].map(x=>[x.firstChild.textContent,x.disabled]));
  // James, 11 Dec 2026: Star4Live (Alibi) units get the Camera Desk in place of the playback note.
  for(const [label,seen,canCheck,desk] of [
    ['Helios 001','HELIOS 001 / Cam 1',true,true],
    ['Spotter 002','SPOTTER 002 / Cam 1',true,true],
    ['Sniper 301','Avigilon fixture channel',true,false],
    ['RII-004','No individual camera readings available here from Recon cloud',false,false],
  ]){
   const opened=await inBoard(host,(root,label)=>{
     for(const kind of ['up','down','issues','unknown']){
       root.querySelector('#tiles .t-'+kind).click();
       const row=[...root.querySelectorAll('#list .row')].find(item=>item.querySelector('.name').textContent===label);
       if(row){row.click();return true;}
     }
     return false;
   },label);
   assert.equal(opened,true,label+' can be reached through its camera-status tile');
   // James, 19 Dec 2026: a down (or camera-issues) field unit also gets Email customer.
   const mailable=await inBoard(host,root=>/\bs-(down|issues)\b/.test(root.getElementById('panel').className));
   assert.deepEqual(await actions(),[...(desk?[['Camera Desk',false],['Camera settings',false]]:[]),
     ['Cameras',false],['Details',false],['Email a vendor',false],...(mailable?[['Email customer',false]]:[]),['Firmware',false],['Fix record',false],
     ...(desk?[['Match Watchful',false]]:[]),['Other apps',false],...(label.startsWith('Helios')?[['Power',false]]:[]),
     ...(label.startsWith('Sniper')?[['Recorder video',false]]:[]),['Router',true],['Up and down',false],...(label==='Spotter 002'?[['Web ports',false]]:[]),['Where it is',false]]);
   assert.equal(await inBoard(host,root=>root.querySelector('.t-ck').disabled),!canCheck);
   await inBoard(host,root=>root.querySelector('[aria-controls="cameraRows"]').click());
   assert((await inBoard(host,root=>root.getElementById('cameraRows').textContent)).includes(seen));
   await inBoard(host,root=>root.querySelector('[aria-controls="cardApps"]').click());
   assert.equal(await inBoard(host,root=>root.getElementById('cardApps').open),true);
   if(desk) assert.equal(await inBoard(host,root=>!!root.getElementById('cardDesk') && !root.querySelector('.card-playback')),true);
   else assert((await inBoard(host,root=>root.querySelector('.card-playback').textContent)).includes('not available'));
   assert(!(await inBoard(host,root=>root.getElementById('panel').textContent)).includes('Send to IT'));
   await inBoard(host,root=>root.querySelector('#panel .close').click());
  }
  assert.deepEqual(state.errors,[]);
});

test('every unit tool has one tile, opens alone, and returns to the same tile',async ({page},info)=>{
  const {app,state}=await mountFleet(page,false,{cameraStatus:reportOf(seed),skipInitialFieldCount:true});
  const host=app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(()=>inBoard(host,root=>root.querySelectorAll('#tiles .tile').length)).toBe(4);
  await inBoard(host,root=>{
    root.querySelector('.tile.t-up').click();
    root.querySelector('#list .row').click();
  });
  const read=()=>inBoard(host,root=>{
    const grid=root.getElementById('cardTools'), tiles=[...grid.children], sections=[...root.getElementById('cardSections').children];
    return {
      labels:tiles.map(t=>t.firstChild.textContent),
      visual:[...tiles].sort((a,b)=>a.offsetTop-b.offsetTop || a.offsetLeft-b.offsetLeft).map(t=>t.firstChild.textContent),
      ids:tiles.filter(t=>t.matches('button:enabled')).map(t=>t.getAttribute('aria-controls')),
      boxes:sections.map(b=>b.id),
      active:tiles.filter(t=>t.getAttribute('aria-expanded')==='true').map(t=>t.getAttribute('aria-controls')),
      visible:sections.filter(b=>b.checkVisibility()).map(b=>b.id),
      open:sections.filter(b=>b.open).map(b=>b.id),
      selected:root.activeElement?.getAttribute('aria-controls'),
      external:tiles.filter(t=>t.matches('a[target="_blank"]')).map(t=>t.firstChild.textContent),
      fits:tiles.every(t=>t.scrollWidth<=t.clientWidth+1 && t.scrollHeight<=t.clientHeight+1 && t.clientHeight>=44)
        && grid.scrollWidth<=grid.clientWidth+1 && new Set(tiles.map(t=>t.clientHeight)).size===1,
    };
  });
  const start=await read();
  expect(start.ids).toEqual(start.boxes);
  expect(new Set(start.ids).size).toBe(start.ids.length);
  expect(start.labels).toEqual(['Camera Desk','Camera settings','Cameras','Details','Email a vendor','Firmware','Fix record',
    'Match Watchful','Other apps','Power','Router','Star4Live','Up and down','VCC','Where it is']);
  expect(start.visual).toEqual(start.labels);
  expect(start).toMatchObject({active:[],visible:[],open:[],fits:true,external:['Star4Live','VCC']});
  if(process.env.SHOT_DIR){
    await inBoard(host,root=>root.getElementById('cardTools').scrollIntoView({block:'center'}));
    await page.screenshot({path:process.env.SHOT_DIR+'/'+info.project.name+'-tools.png'});
  }
  for(const id of start.ids){
    const tile=await host.evaluateHandle((el,id)=>el.cosBoardRoot.querySelector('#cardTools [aria-controls="'+id+'"]'),id);
    await tile.asElement().click();
    const current=await read();
    expect(current.visible,id).toEqual([id]);
    expect(current.active,id).toEqual([id]);
    expect(current.open,id).toEqual(id==='cameraRows'?[]:[id]);
    if(id==='cameraRows' && process.env.SHOT_DIR) await page.screenshot({path:process.env.SHOT_DIR+'/'+info.project.name+'-cameras.png'});
    const back=await host.evaluateHandle(el=>el.cosBoardRoot.querySelector('#cardBack button'));
    await back.asElement().click();
    expect(await read()).toMatchObject({active:[],visible:[],open:[],selected:id});
  }
  await inBoard(host,root=>root.querySelector('[aria-controls="cardDetails"]').focus());
  await page.keyboard.press('Enter');
  expect((await read()).visible).toEqual(['cardDetails']);
  await page.keyboard.press('Space');
  expect(await read()).toMatchObject({visible:[],selected:'cardDetails'});
  await inBoard(host,root=>{
    root.querySelector('[aria-controls="cardPower"]').click();
    root.querySelector('[aria-controls="cardDetails"]').click();
  });
  expect(await read()).toMatchObject({visible:['cardDetails'],open:['cardDetails']});
  await inBoard(host,root=>{
    root.querySelector('#panel .close').click();
    root.querySelector('.tile.t-down').click();
    root.querySelector('#list .row').click();
  });
  expect((await read()).visible).toEqual([]);
  expect((await read()).ids).not.toContain('cardPower');
  expect(state.errors).toEqual([]);
});

test('Cameras and Web ports open below the grid with readable status, copy and device links',async ({page},info)=>{
  const ip='203.0.113.140';
  const record=unit('HELIOS 012',{productId:'2000012',publicIp:ip,state:'YELLOW',cameras:3,online:1,offline:1,unknown:1,
    cameraList:['online','offline','unknown'].map((status,i)=>({name:'Helios 012 / Cam 00'+(i+1),status,atSite:true,port:1400+i*100}))});
  const {app,state}=await mountFleet(page,false,{cameraStatus:reportOf([record]),skipInitialFieldCount:true});
  const host=app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(()=>inBoard(host,root=>root.querySelectorAll('#tiles .tile').length)).toBe(4);
  await inBoard(host,root=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.lastCopied=text;}}});
    root.querySelector('.tile.t-issues').click();
    root.querySelector('#list .row').click();
  });
  const click=async selector=>{
    const el=await host.evaluateHandle((e,s)=>e.cosBoardRoot.querySelector(s),selector);
    await el.asElement().click();
  };
  const checkLayout=()=>inBoard(host,root=>{
    const area=root.getElementById('cardSections'), grid=root.getElementById('cardTools');
    const active=[...area.children].find(el=>el.checkVisibility());
    const links=[...active.querySelectorAll('.lk')].filter(el=>el.checkVisibility());
    return {
      below:active.getBoundingClientRect().top>=grid.getBoundingClientRect().bottom-1,
      together:grid.getBoundingClientRect().bottom>0 && active.getBoundingClientRect().top<root.getElementById('sheet').getBoundingClientRect().bottom,
      visible:[...area.children].filter(el=>el.checkVisibility()).map(el=>el.id),
      fits:[active,...active.querySelectorAll('.cam,.device-head,.camaddr,.camlinks,.lk')].every(el=>el.scrollWidth<=el.clientWidth+1),
      tapTargets:links.every(el=>el.getBoundingClientRect().height>=44),
    };
  });
  if(process.env.SHOT_DIR){
    await inBoard(host,root=>root.getElementById('cardTools').scrollIntoView({block:'center'}));
    await page.screenshot({path:process.env.SHOT_DIR+'/'+info.project.name+'-grid.png'});
  }
  await click('#cardTools [aria-controls="cameraRows"]');
  await page.evaluate(()=>document.fonts.ready);
  if(process.env.SHOT_DIR) await page.screenshot({path:process.env.SHOT_DIR+'/'+info.project.name+'-devices.png'});
  expect(await checkLayout()).toEqual({below:true,together:true,visible:['cameraRows'],fits:true,tapTargets:true});
  const devices=await inBoard(host,root=>[...root.querySelectorAll('#cameraRows .cam')].map(row=>({
    status:row.querySelector('.cst').textContent,address:row.querySelector('.camaddr b').textContent,
    links:[...row.querySelectorAll('.camlinks a')].map(a=>a.getAttribute('href')),
  })));
  expect(devices).toEqual(['Online','Offline','No reading'].map((status,i)=>({
    status,address:ip+':'+(1400+i*100),links:['http://'+ip+':'+(1400+i*100),'https://'+ip+':'+(1443+i*100)]
  })));
  await click('#cameraRows .addr button');
  expect(await host.evaluate(()=>window.lastCopied)).toBe(ip);
  await click('#cameraRows .cam button');
  expect(await host.evaluate(()=>window.lastCopied)).toBe(ip+':1400');
  await click('#cameraRows .allports > summary');
  const ports=selector=>inBoard(host,(root,s)=>[...root.querySelectorAll(s+' .ports a')].filter(a=>a.checkVisibility()).map(a=>a.href),selector);
  const expected=await ports('#cameraRows .allports');
  expect(expected).toHaveLength(6);
  await click('#cardBack button');
  await click('#cardTools [aria-controls="cardPorts"]');
  expect(await checkLayout()).toEqual({below:true,together:true,visible:['cardPorts'],fits:true,tapTargets:true});
  expect(await ports('#cardPorts')).toEqual(expected);
  expect(state.errors).toEqual([]);
});

// James, 28 Dec 2026: "I can't see the addresses here". The address ran under the section's coloured bar.
test('Where it is shows the whole address clear of the coloured bar', async ({page},info)=>{
  const address='11201 Clay Rd, Houston, TX 77041-5578';
  const rows=seed.map(r=>r.unit==='HELIOS 001'?{...r,address}:r);
  const {app}=await mountFleet(page,false,{cameraStatus:reportOf(rows),skipInitialFieldCount:true});
  const host=app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(()=>inBoard(host,root=>root.querySelectorAll('#tiles .tile').length)).toBe(4);
  await inBoard(host,root=>{
    root.querySelector('#tiles .t-up').click();
    [...root.querySelectorAll('#list .row')].find(x=>x.querySelector('.name').textContent==='Helios 001').click();
    root.querySelector('[aria-controls="cardLocation"]').click();
  });
  const seen=await inBoard(host,root=>{
    const box=root.getElementById('cardLocation'), edge=box.getBoundingClientRect();
    return {open:box.open,parts:[...box.children].filter(x=>x.tagName!=='SUMMARY').map(x=>{
      const range=document.createRange();range.selectNodeContents(x);const r=range.getBoundingClientRect();
      return {text:x.textContent,left:r.left-edge.left,right:edge.right-r.right};
    })};
  });
  assert.equal(seen.open,true);
  assert.equal(seen.parts[0].text,address);
  for(const part of seen.parts) assert(part.left>=12 && part.right>=0,JSON.stringify(part));
  if(process.env.SHOT_DIR){
    await inBoard(host,root=>root.getElementById('cardLocation').scrollIntoView({block:'center'}));
    await page.screenshot({path:process.env.SHOT_DIR+'/address-'+info.project.name+'.png'});
  }
});
