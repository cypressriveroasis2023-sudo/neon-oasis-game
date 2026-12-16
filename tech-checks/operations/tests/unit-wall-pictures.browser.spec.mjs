import {readFileSync} from 'node:fs';
import {test, expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

// Synthetic responses only. mountFleet blocks unhandled external requests. Different
// JPEG dimensions let us check the actual picture, even when its URL is a local blob.
const storage = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/';
const cors = {'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,GET,OPTIONS'};
const inBoard = (host, fn, input) => host.evaluate((el,[src,arg]) => (0,eval)('('+src+')')(el.cosBoardRoot,arg),[fn.toString(),input]);
const click = (host, selector) => inBoard(host,(root,s) => root.querySelector(s).click(),selector);
const width = (host, selector) => inBoard(host,(root,s) => root.querySelector(s)?.naturalWidth || 0,selector);
const preview = '#list .row .unit-thumb img';
const picture = '#panel #unitPicture img';
const refresh = '#panel #unitPicture .pic-refresh';
const age = host => inBoard(host,root => root.querySelector('#unitPicture .pic-time')?.textContent || '');
const avig = (device, unit, number, port) => ({
  device, unit, port, camera:'Camera '+number, at:fresh, src:'direct',
  url:storage+'avigilon/'+device+'-'+port+'.jpg?token=fixture',
});

async function setup(page, {drops=[],alibi=false, denied=false, mismatch=false, recon=false, backup=false}={}) {
  const unit = recon ? 'RII010' : alibi ? 'HELIOS 012' : 'CAMV 013';
  const rows = [{
    unit, productId:'2000012', placement:'FIELD', site:'Fixture yard', siteNamePending:false, state:'GREEN',
    publicIp:'203.0.113.12', cameras:1, online:1, offline:0, unknown:0, down:[], onlineInShop:false, observedAt:fresh,
    cameraList:[{name:unit+' / Cam 1',status:'online',atSite:true}], source:recon?'reconeyez':alibi?'star4live':'ip_check',
  }];
  const cameraStatus = {
    contract:'COS_STAR_UNIT_STATUS_V1', units:rows, counts:countUnits(rows), refreshedAt:fresh, source:'Star4Live',
    feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},
    handEditsRead:true, otherSourcesRead:true, canEdit:true,
  };
  const {app,state} = await mountFleet(page,alibi,{cameraStatus,skipInitialFieldCount:true});
  const images = await page.evaluate(() => [160,192,224].map((w,i)=>{
    const canvas = document.createElement('canvas');
    canvas.width=w; canvas.height=w*9/16;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle=['#16608c','#348464','#93472c'][i];
    ctx.fillRect(0,0,w,canvas.height);
    ctx.fillStyle='white'; ctx.font='bold 18px sans-serif';
    ctx.fillText(['Camera 1','Camera 2','New picture'][i],12,34);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  }));
  const server = {shots:[], requests:[], reads:[], events:[], fail:false, hold:null};
  const other = avig(902,'CAM V 0130',1,1400);
  const first = avig(901,'CAM V 013',1,1400), second = avig(901,'CAM V 013',2,1500);
  const alarm = {...first,src:'watchful',port:0,url:storage+'watchful/901-abcdef01-1-'+Date.parse(fresh)/1000+'.jpg?token=fixture'};
  const detector = {id:701,device:'A1',name:'Detector 1',unit:'RII010 - Fixture yard',kind:'routine',at:fresh};
  server.recons=[{...detector,device:'B1',unit:'RII0100 - Fixture yard',id:700},detector];
  const camera = {
    id:415, unit:'HELIOS 012', camera:'HELIOS 012 / Cam 1', placement:'FIELD', takenAt:fresh, ok:true,
    url:storage+'415.mp4?token=fixture', thumb:storage+'thumbs/415-'+Date.parse(fresh)/1000+'.jpg?token=fixture',
  };
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, async route => {
    if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    const req = route.request().postDataJSON();
    const reply = (json,status=200) => route.fulfill({headers:cors,json,status});
    server.reads.push(req.action);
    if (denied) return reply({error:'Access denied.'},403);
    if (req.action==='read') return reply({cameras:alibi?[camera]:[]});
    if (req.action==='avigs') {
      if (alibi||mismatch||recon) return reply({avigs:[other]});
      if (backup) return reply({avigs:second.at===fresh?[other,alarm]:[other,first,second]});
      return reply({avigs:[other,second,first]});
    }
    if (req.action==='recons') return reply({recons:recon?server.recons:[]});
    if (req.action==='recon_pic') {
      server.events.push(req.event_id);
      const image = req.event_id===701 ? 0 : req.event_id===702 ? 2 : 1;
      return route.fulfill({headers:cors,contentType:'image/jpeg',body:Buffer.from(images[image],'base64')});
    }
    if (req.action==='drops') return reply({drops});
    if (req.action==='thumb') return reply({ok:true,thumb:storage+'thumbs/415-'+Date.parse(req.taken_at)/1000+'.jpg?token=fixture'});
    if (req.action!=='snap' && req.action!=='avsnap') return reply({error:'Unexpected action.'},400);
    server.shots.push(req);
    if (server.hold) await server.hold;
    if (server.fail) return reply({error:'Camera did not respond.'},502);
    const at = await page.evaluate(()=>new Date().toISOString());
    if (req.action==='snap') {
      Object.assign(camera,{takenAt:at,thumb:null});
      return reply({id:camera.id,url:camera.url,takenAt:at});
    }
    second.at=at;
    return reply({ok:true,at,url:second.url,taken:1});
  });
  await page.route('**/storage/v1/object/sign/camera-wall/**', route => {
    if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    const path = new URL(route.request().url()).pathname;
    server.requests.push(path);
    if (path.endsWith('/415.mp4')) return route.fulfill({headers:cors,contentType:'video/mp4',
      body:readFileSync(new URL('./fixtures/wall-one-frame.mp4',import.meta.url))});
    const i = path.endsWith('/901-1500.jpg') ? (second.at===fresh?1:2) : 0;
    return route.fulfill({headers:cors,contentType:'image/jpeg',body:Buffer.from(images[i],'base64')});
  });
  // Install the mocks above the fixture's catch-all, then test a normal first
  // visit to Fleet. There is no need to visit the Wall or start a camera read.
  await page.reload();
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(()=>server.reads.includes(denied?'read':'avigs')).toBe(true);
  await expect.poll(()=>inBoard(host,root=>!!root.querySelector('#tiles .t-up'))).toBe(true);
  await click(host,'#tiles .t-up');
  await expect.poll(()=>inBoard(host,root=>root.querySelector('#list .row .name')?.textContent)).toBe(recon?'RII-010':alibi?'Helios 012':'CAM V 013');
  await inBoard(host,root=>root.querySelector('#list .row').scrollIntoView({block:'center'}));
  return {host,server,state};
}

test('CAM V pictures follow the selected camera, deduplicate Update and keep the last good frame on failure',async ({page},info)=>{
  const {host,server,state}=await setup(page);
  await expect.poll(()=>width(host,preview)).toBe(160);
  if(process.env.SHOT_DIR) await page.screenshot({path:process.env.SHOT_DIR+'/'+info.project.name+'-list-picture.png'});
  await click(host,'#list .row');
  await expect.poll(()=>width(host,picture)).toBe(160);
  expect(await inBoard(host,root=>[...root.querySelector('#unitPicture select').options].map(o=>o.text))).toEqual(['Camera 1','Camera 2']);
  await inBoard(host,root=>{
    const select=root.querySelector('#unitPicture select');
    select.selectedIndex=1;
    select.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await expect.poll(()=>width(host,picture)).toBe(192);
  const initial = await age(host);
  expect(initial).toBeTruthy();
  expect(server.shots).toEqual([]);
  expect(await inBoard(host,(root,s)=>root.querySelector(s).textContent,refresh)).toContain('Update picture');
  expect(await inBoard(host,root=>{
    const card=root.querySelector('#unitPicture');
    return card.scrollWidth<=card.clientWidth+1 && card.querySelector('.pic-refresh').getBoundingClientRect().height>=44;
  })).toBe(true);
  if(process.env.SHOT_DIR) await page.screenshot({path:process.env.SHOT_DIR+'/'+info.project.name+'-card-picture.png'});
  let release;
  server.hold=new Promise(resolve=>{release=resolve;});
  try {
    await inBoard(host,(root,s)=>{root.querySelector(s).click();root.querySelector(s).click();},refresh);
    await expect.poll(()=>server.shots.length).toBe(1);
    expect(await width(host,picture)).toBe(192);
    expect(await age(host)).toBe(initial);
  } finally {release();}
  await expect.poll(()=>width(host,picture)).toBe(224);
  const updated=await age(host);
  expect(updated).toBeTruthy();
  expect(updated).not.toBe(initial);
  expect(server.shots).toEqual([{action:'avsnap',device:901,port:1500}]);
  server.fail=true;
  await click(host,refresh);
  await expect.poll(()=>inBoard(host,root=>root.querySelector('#unitPicture .pic-message')?.textContent || '')).toMatch(/kept/i);
  expect(await width(host,picture)).toBe(224);
  expect(await age(host)).toBe(updated);
  expect(server.shots).toHaveLength(2);
  await click(host,'#panel .close');
  await expect.poll(()=>width(host,preview)).toBe(224);
  expect(server.requests.some(p=>p.includes('/902-'))).toBe(false);
  expect(state.errors).toEqual([]);
});

test('IT refreshes the Alibi Wall picture from a unit card without changing settings',async ({page})=>{
  const {host,server,state}=await setup(page,{alibi:true});
  await expect.poll(()=>width(host,preview)).toBe(160);
  await click(host,'#list .row');
  await expect.poll(()=>width(host,picture)).toBe(160);
  const initial=await age(host);
  expect(server.shots).toEqual([]);
  await click(host,refresh);
  await expect.poll(()=>width(host,picture),{timeout:15000}).toBe(640);
  expect(await age(host)).not.toBe(initial);
  expect(server.shots).toEqual([{action:'snap',camera_id:415}]);
  await click(host,'#panel .close');
  await expect.poll(()=>width(host,preview)).toBe(640);
  expect(state.errors).toEqual([]);
});

test('CAM V pictures stay with the requested camera if a user closes the card before the update finishes',async ({page})=>{
  const {host,server,state}=await setup(page);
  await click(host,'#list .row');
  await expect.poll(()=>width(host,picture)).toBe(160);
  await inBoard(host,root=>{
    const select=root.querySelector('#unitPicture select');
    select.selectedIndex=1;
    select.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await expect.poll(()=>width(host,picture)).toBe(192);
  let release;
  server.hold=new Promise(resolve=>{release=resolve;});
  try {
    await click(host,refresh);
    await expect.poll(()=>server.shots.length).toBe(1);
    await click(host,'#panel .close');
    await expect.poll(()=>width(host,preview)).toBe(192);
  } finally {release();}
  await expect.poll(()=>width(host,preview)).toBe(224);
  expect(await width(host,picture)).toBe(0);
  expect(server.shots).toEqual([{action:'avsnap',device:901,port:1500}]);
  expect(state.errors).toEqual([]);
});

for (const reason of ['access denied','only a different unit']) test('No unit photo or capture for '+reason,async ({page})=>{
  const {host,server,state}=await setup(page,{denied:reason==='access denied',mismatch:true});
  await click(host,'#list .row');
  await expect.poll(()=>inBoard(host,root=>root.getElementById('pname')?.textContent)).toBe('CAM V 013');
  expect(await inBoard(host,root=>!!root.querySelector('#list .unit-thumb img[src], #unitPicture img[src], #unitPicture .pic-refresh:enabled'))).toBe(false);
  expect(server.shots).toEqual([]);
  expect(server.requests).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('Use on card opens the chosen Avigilon camera and remembers it after a page reload',async ({page})=>{
  const {host,server,state}=await setup(page);
  await expect.poll(()=>width(host,preview)).toBe(160);
  const reads=server.reads.filter(a=>a==='avigs').length;
  await click(host,'#tabWall');
  await expect.poll(()=>server.reads.filter(a=>a==='avigs').length).toBeGreaterThan(reads);
  await expect.poll(()=>inBoard(host,root=>[...root.querySelectorAll('#wallBody .wtile .wcap b')].map(b=>b.textContent)))
    .toEqual(['Camera 1','Camera 2']);
  await inBoard(host,root=>[...root.querySelectorAll('#wallBody .wtile')].find(t=>t.querySelector('.wcap b').textContent==='Camera 2').click());
  await expect.poll(()=>width(host,'#wallBig .wpic img')).toBe(192);
  await inBoard(host,root=>[...root.querySelectorAll('#wallBig button')].find(b=>b.textContent==='Use on card').click());
  await expect.poll(()=>width(host,picture)).toBe(192);
  expect(await inBoard(host,root=>root.querySelector('#unitPicture select').selectedOptions[0].text)).toBe('Camera 2');
  await page.reload();
  await expect(host).toBeVisible();
  await expect.poll(()=>inBoard(host,root=>!!root.querySelector('#tiles .t-up'))).toBe(true);
  await click(host,'#tiles .t-up');
  await inBoard(host,root=>root.querySelector('#list .row').scrollIntoView({block:'center'}));
  await expect.poll(()=>width(host,preview)).toBe(192);
  await click(host,'#list .row');
  await expect.poll(()=>width(host,picture)).toBe(192);
  expect(server.shots).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('Recon uses the exact RII number across site suffixes and checks for newer events without a live snapshot',async ({page})=>{
  const {host,server,state}=await setup(page,{recon:true});
  await expect.poll(()=>width(host,preview)).toBe(160);
  await click(host,'#list .row');
  await expect.poll(()=>width(host,picture)).toBe(160);
  expect(await inBoard(host,(root,s)=>root.querySelector(s).textContent,refresh)).toMatch(/check for new photo/i);
  const initial=await age(host);
  server.recons[1]={...server.recons[1],id:702,kind:'alarm',at:await page.evaluate(()=>new Date().toISOString())};
  await click(host,refresh);
  await expect.poll(()=>width(host,picture)).toBe(224);
  expect(await age(host)).not.toBe(initial);
  expect(await inBoard(host,root=>root.querySelector('#unitPicture .pic-source').textContent)).toMatch(/recon alarm/i);
  await click(host,'#panel .close');
  await expect.poll(()=>width(host,preview)).toBe(224);
  expect([...new Set(server.events)]).toEqual([701,702]);
  server.recons.push({...server.recons[1],device:'A2',name:'Detector 2',id:703});
  await click(host,'#tabWall');
  await expect.poll(()=>inBoard(host,root=>root.querySelectorAll('#wallBody .wtile.wrecon').length)).toBe(2);
  await inBoard(host,root=>[...root.querySelectorAll('#wallBody .wtile.wrecon')].find(t=>t.querySelector('.wcap b').textContent==='Detector 2').click());
  await expect.poll(()=>width(host,picture)).toBe(192);
  expect(await inBoard(host,root=>root.querySelector('#unitPicture select').selectedOptions[0].text)).toBe('Detector 2');
  expect(server.shots).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('Watchful backup refresh uses port zero and selects the exact returned direct camera on that device',async ({page})=>{
  const {host,server,state}=await setup(page,{backup:true});
  await expect.poll(()=>width(host,preview)).toBe(160);
  await click(host,'#list .row');
  await expect.poll(()=>width(host,picture)).toBe(160);
  const source=()=>inBoard(host,root=>root.querySelector('#unitPicture .pic-source').textContent);
  expect(await source()).toMatch(/watchful alarm/i);
  expect(server.shots).toEqual([]);
  await click(host,refresh);
  await expect.poll(()=>width(host,picture)).toBe(224);
  expect(server.shots).toEqual([{action:'avsnap',device:901,port:0}]);
  expect(await source()).toMatch(/video wall/i);
  expect(await inBoard(host,root=>root.querySelector('#unitPicture select').selectedOptions[0].text)).toBe('Camera 2');
  await click(host,'#panel .close');
  await expect.poll(()=>width(host,preview)).toBe(224);
  expect(server.requests.some(p=>p.includes('/902-'))).toBe(false);
  expect(state.errors).toEqual([]);
});

// The video URLs are synthetic. Check rendering and scope without contacting a camera or claiming a live replay.
test('CAM V offline history separates partial video, gaps, pending work and last pictures',async ({page})=>{
  const url=storage.replace('camera-wall/','incident-review/drops/v2/901/7/11111111-2222-4333-8444-555555555555.mp4?token=fixture');
  const base={unit:'CAM V 013',productId:'2000012',cameraId:901,camera:'Camera 1',source:'avigilon',droppedAt:'2026-10-06T16:00:00Z',
    detectedAt:'2026-10-06T16:00:00Z',backAt:'2026-10-06T16:15:00Z',verified:false};
  const {host,state,server}=await setup(page,{drops:[
    {...base,id:7,state:'pulled',seconds:4.5,beginUnix:Date.parse(base.droppedAt)/1000-120,verified:true,partial:true,url},
    {...base,id:8,state:'no_video'},
    {...base,id:9,state:'waiting',reason:'The recorder is busy.'},
    {...base,id:10,state:'failed',reason:'Playback access was refused.'},
    {...base,id:11,state:'pulled',seconds:30,url:storage+'avigilon/901-1400.jpg?token=t'},
    {...base,id:12,state:'waiting',productId:'2000013',camera:'Another unit'},
    {...base,id:13,state:'waiting',unit:'CAM V 0130',camera:'Different unit key'},
  ]});
  await click(host,'#list .row');
  await expect.poll(()=>width(host,picture)).toBe(160);
  await click(host,'[aria-controls="cardDrops"]');
  const card=await inBoard(host,root=>{
    const el=root.getElementById('cardDrops');
    return {rows:[...el.querySelectorAll('.droprow')].map(r=>r.textContent),summary:el.querySelector('summary').textContent,
      links:[...el.querySelectorAll('video')].map(v=>v.getAttribute('src')),fits:el.scrollWidth<=el.clientWidth+1};
  });
  expect(card.rows).toHaveLength(5);
  expect(card.links).toEqual([url]);
  expect(card.summary).toContain('1 verified video · 1 pending');
  expect(card.rows[0]).toContain('Partial recording · 4.5 s · starts Oct 6, 10:58:00 AM CDT');
  expect(card.rows[0]).toContain('Estimated outage Oct 6, 11:00:00 AM CDT');
  expect(card.rows[1]).toContain('No recording found in the checked window.');
  expect(card.rows[2]).toContain('Recording retrieval pending.');
  expect(card.rows[2]).toContain('The recorder is busy.');
  expect(card.rows[3]).toContain('Playback access was refused.');
  expect(card.rows[4]).toContain('No verified video');
  expect(card.fits).toBe(true);
  expect(server.shots).toEqual([]);
  expect(state.errors).toEqual([]);
});
