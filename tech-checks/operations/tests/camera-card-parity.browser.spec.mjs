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
   assert.deepEqual(await actions(),[['Cameras',false],['Router',true],['Other apps',false],...(desk?[['Camera Desk',false]]:[]),['Firmware',false],['Fix record',false],
     ...(desk?[['Camera settings',false],['Match Watchful',false]]:[]),...(label.startsWith('Helios')?[['Power',false]]:[]),
     ['Where it is',false],['Email a vendor',false],['Details',false]]);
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
  expect(start).toMatchObject({active:[],visible:[],open:[],fits:true,external:['VCC','Star4Live']});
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
