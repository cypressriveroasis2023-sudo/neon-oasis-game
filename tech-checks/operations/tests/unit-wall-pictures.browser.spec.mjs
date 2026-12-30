import {readFileSync} from 'node:fs';
import {test, expect} from '@playwright/test';
import {mountFleet, fresh, field} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

// Synthetic responses only. mountFleet blocks unhandled external requests. Different
// JPEG dimensions let us check the actual picture, even when its URL is a local blob.
const storage = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/';
const cors = {'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,GET,OPTIONS'};
const inBoard = (host, fn, input) => host.evaluate((el,[src,arg]) => (0,eval)('('+src+')')(el.cosBoardRoot,arg),[fn.toString(),input]);
const click = (host, selector) => inBoard(host,(root,s) => root.querySelector(s).click(),selector);
const width = (host, selector) => inBoard(host,(root,s) => root.querySelector(s)?.naturalWidth || 0,selector);
const preview = '#list .row .unit-thumb img';
const picture = '#panel #unitPicture .pic-frame img';
const refresh = '#panel #unitPicture .pic-refresh';
const refreshAll = '#panel #unitPicture .pic-refresh-all';
const chooseCamera = (host,index) => inBoard(host,(root,i)=>root.querySelectorAll('#unitPicture .pic-choice')[i].click(),index);
const thumbnails = host => inBoard(host,root=>[...root.querySelectorAll('#unitPicture .pic-choice')].map(b=>b.querySelector('img')?.naturalWidth || 0));
const health = host => inBoard(host,root=>[...root.querySelectorAll('#unitPicture .pic-choice .pic-health')].map(s=>s.textContent.trim()));
const age = host => inBoard(host,root => root.querySelector('#unitPicture .pic-time')?.textContent || '');
const avig = (device, unit, number, port) => ({
  device, unit, port, camera:'Camera '+number, at:fresh, src:'direct',
  url:storage+'avigilon/'+device+'-'+port+'.jpg?token=fixture',
});

async function setup(page, {alibi=false, denied=false, mismatch=false, recon=false, backup=false, degraded=false, four=false, outage=false, automatic='', spotter=''}={}) {
  if(spotter) alibi=true;
  const unit = spotter ? 'SOLAR SPOTTER 052' : recon ? 'RII010' : alibi ? 'HELIOS 012' : 'CAMV 013';
  const shop=automatic==='shop', held=automatic==='held';
  const rows = [{
    unit, productId:'2000012', placement:'FIELD', site:'Fixture yard', siteNamePending:false, state:'GREEN',
    publicIp:'203.0.113.12', cameras:1, online:1, offline:0, unknown:0, down:[], onlineInShop:false, observedAt:fresh,
    cameraList:[{name:unit+' / Cam 1',status:'online',atSite:true}], source:recon?'reconeyez':alibi?'star4live':'ip_check',
  }];
  if(spotter) Object.assign(rows[0],{site:'Shaw Business Park', cameras:4,online:4,cameraList:[1,2,3,4].map((n)=>({name:unit+' / Cam '+n,status:'online',atSite:true,port:1300+n*100}))});
  // Auto-refresh is allowed only for an exact, eligible Field link. Keep the
  // legacy fixture unchanged so manual actions still have independent coverage.
  if(outage){ Object.assign(rows[0],{state:'RED',online:0,offline:1,down:[{name:'Avigilon check',status:'offline'}],directCheck:{status:'offline',at:fresh,confirmed:true}}); rows[0].cameraList[0].status='offline'; }
  const options={};
  if (automatic) {
    const record=rows[0], n=shop?0:1;
    record.deviceIds=[alibi?'415':'901'];
    if (alibi) record.cameraList[0].port=1400;
    if (shop) {record.placement='SHOP'; record.onlineInShop=true;}
    options.advancingClock=true;
    options.field={...field,uploadInventory:{
      contract:'COS_MHELP_UPLOAD_INVENTORY_V1',source:'mhelpdesk_api',
      countBasis:'mhelp_product_records_not_unique_physical_units',sourceSha256:'b'.repeat(64),
      receivedAt:fresh,lastApiReadAt:fresh,
      records:[{productId:record.productId,recordId:'mhelp_product:'+record.productId,
        placement:record.placement,unitNumber:unit,customer:record.site,category:spotter?'Solar Spotter':alibi?'Helios':'CAM-V',
        uploadLifecycle:'UNFLAGGED',binding:held?{state:'held',reason:'identity_conflict'}:{state:'linked',reason:null}}],
      summary:{totalRecords:1,fieldRecords:n,shopRecords:1-n,unflaggedFieldRecords:n,doNotUseRecords:0,missingRecords:0},
    }};
  }
  const cameraStatus = {
    contract:'COS_STAR_UNIT_STATUS_V1', units:rows, counts:countUnits(rows), refreshedAt:fresh, source:'Star4Live',
    feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},
    handEditsRead:true, otherSourcesRead:true, canEdit:true,
  };
  const {app,state} = await mountFleet(page,alibi,{cameraStatus,skipInitialFieldCount:true,...options});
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
  if(degraded){
    first.at=new Date(Date.parse(fresh)-4*3600000).toISOString();
    second.url=null;
  }
  const alarm = {...first,at:outage?new Date(Date.parse(fresh)-5*86400000).toISOString():fresh,src:'watchful',port:0,url:storage+'watchful/901-abcdef01-1-'+Date.parse(fresh)/1000+'.jpg?token=fixture'};
  const detector = {id:701,device:'A1',name:'Detector 1',unit:'RII010 - Fixture yard',kind:'routine',at:fresh};
  server.recons=[{...detector,device:'B1',unit:'RII0100 - Fixture yard',id:700},detector];
  const camera = {
    id:415, unit, camera:unit+' / Cam 1', placement:shop?'SHOP':'FIELD', takenAt:fresh, ok:true,
    url:storage+'415.mp4?token=fixture', thumb:storage+'thumbs/415-'+Date.parse(fresh)/1000+'.jpg?token=fixture',
  };
  const oldAt=new Date(Date.parse(fresh)-4*3600000).toISOString();
  const alibiRows=spotter?[0,1,2,3].map(i=>({...camera,id:415+i,camera:unit+' / Cam '+(i+1),takenAt:spotter==='fresh'?fresh:oldAt,ok:spotter!=='failed',error:spotter==='failed'?'camera stopped sending video':null,triedAt:spotter==='failed'?fresh:null})): [camera];
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, async route => {
    if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    const req = route.request().postDataJSON();
    const reply = (json,status=200) => route.fulfill({headers:cors,json,status});
    server.reads.push(req.action);
    if (denied) return reply({error:'Access denied.'},403);
    if (req.action==='read') return reply({cameras:alibi?alibiRows:[]});
    if (req.action==='avigs') {
      if(four) return reply({avigs:[other,second,first,avig(901,'CAM V 013',4,1700),avig(901,'CAM V 013',3,1600)]});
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
    if (req.action==='drops') return reply({drops:[]});
    if (req.action==='thumb') return reply({ok:true,thumb:storage+'thumbs/415-'+Date.parse(req.taken_at)/1000+'.jpg?token=fixture'});
    if (req.action!=='snap' && req.action!=='avsnap') return reply({error:'Unexpected action.'},400);
    server.shots.push(req);
    if (server.hold) await server.hold;
    if (server.unverified) return reply({error:'No verified Field camera.'},409);
    if (server.blockShots) return reply({error:'Access denied.'},403);
    if (server.fail || (req.action==='avsnap' && server.failPort===req.port)) return reply({error:'Camera did not respond.'},502);
    const at = await page.evaluate(()=>new Date().toISOString());
    if (req.action==='snap') {
      const target=alibiRows.find(c=>c.id===req.camera_id)||camera;
      Object.assign(target,{takenAt:at,thumb:null,ok:true,error:null,triedAt:at});
      return reply({id:target.id,url:target.url,takenAt:at});
    }
    const target=req.port===first.port ? first : second;
    target.at=at;
    return reply({ok:true,at,url:target.url,taken:1});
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
  if (automatic) await expect(host).toHaveAttribute('data-cos-board','official');
  // Since 19 Dec a unit in review with the same A# keeps its camera reading, so a held Helios reads Up (still in review).
  await click(host,shop?'#shoprow .mini':outage?'#tiles .t-down':'#tiles .t-up');
  await expect.poll(()=>inBoard(host,root=>root.querySelector('#list .row .name')?.textContent)).toBe(spotter?'Solar Spotter 052':recon?'RII-010':alibi?'Helios 012':'CAM V 013');
  await inBoard(host,root=>root.querySelector('#list .row').scrollIntoView({block:'center'}));
  return {host,server,state};
}

const captureTime=host=>inBoard(host,root=>root.querySelector('#unitPicture .pic-time')?.dataset.capture);
const changeVisibility=(host,hidden)=>inBoard(host,(root,value)=>{
  const doc=root.ownerDocument;
  Object.defineProperty(doc,'hidden',{configurable:true,value});
  Object.defineProperty(doc,'visibilityState',{configurable:true,value:value?'hidden':'visible'});
  doc.dispatchEvent(new Event('visibilitychange'));
},hidden);

test('CAM V pictures show all saved views and selecting a thumbnail changes the card without taking a picture',async({page})=>{
  const {host,server,state}=await setup(page);
  await click(host,'#list .row');
  await expect.poll(()=>thumbnails(host)).toEqual([160,192]);
  await expect.poll(()=>health(host)).toEqual(['Current','Current']);
  expect(await inBoard(host,root=>[...root.querySelectorAll('#unitPicture .pic-choice')].every((b,i)=>
    b.getBoundingClientRect().height>=44 && (b.getAttribute('aria-label')||b.textContent).includes('Camera '+(i+1))))).toBe(true);
  await chooseCamera(host,1);
  await expect.poll(()=>width(host,picture)).toBe(192);
  expect(await inBoard(host,root=>[...root.querySelectorAll('#unitPicture .pic-choice')].map(b=>b.getAttribute('aria-pressed')==='true'))).toEqual([false,true]);
  await click(host,'#panel .close');
  await expect.poll(()=>width(host,preview)).toBe(192);
  expect(server.shots).toEqual([]);
  expect(server.requests.some(p=>p.includes('/902-'))).toBe(false);
  expect(state.errors).toEqual([]);
});

test('CAM V pictures distinguish an overdue saved view from a missing one without borrowing the other camera',async({page})=>{
  const {host,server,state}=await setup(page,{degraded:true});
  await click(host,'#list .row');
  await expect.poll(()=>thumbnails(host)).toEqual([160,0]);
  await expect.poll(()=>health(host)).toEqual(['Overdue','Missing']);
  await chooseCamera(host,1);
  await expect.poll(()=>width(host,picture)).toBe(0);
  expect(await captureTime(host)).toBeFalsy();
  await chooseCamera(host,0);
  await expect.poll(()=>width(host,picture)).toBe(160);
  expect(Date.parse(await captureTime(host))).toBe(Date.parse(fresh)-4*3600000);
  expect(server.shots).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('CAM V pictures refresh all in sequence and keep the original view and timestamp when one camera fails',async({page})=>{
  const {host,server,state}=await setup(page,{automatic:'field'});
  await click(host,'#list .row');
  await expect.poll(()=>thumbnails(host)).toEqual([160,192]);
  await expect.poll(()=>width(host,picture)).toBe(160);
  const before=await captureTime(host);
  let release;
  server.hold=new Promise(resolve=>{release=resolve;});
  server.failPort=1400;
  try{
    await click(host,refreshAll);
    await expect.poll(()=>server.shots.map(s=>s.port)).toEqual([1400]);
    // While the first request is blocked even another manual tap must not start a capture.
    await click(host,refresh);
    await page.clock.fastForward(1000);
    expect(server.shots.map(s=>s.port)).toEqual([1400]);
    expect(await width(host,picture)).toBe(160);
  }finally{release();}
  await expect.poll(()=>thumbnails(host)).toEqual([160,224]);
  await expect.poll(()=>health(host)).toEqual(['Failed','Current']);
  expect(server.shots.map(s=>[s.action,s.device,s.port])).toEqual([['avsnap',901,1400],['avsnap',901,1500]]);
  expect(await width(host,picture)).toBe(160);
  expect(await captureTime(host)).toBe(before);
  await chooseCamera(host,1);
  await expect.poll(()=>width(host,picture)).toBe(224);
  expect(await captureTime(host)).not.toBe(before);
  expect(state.errors).toEqual([]);
});

test('CAM V pictures enlarge, zoom and swipe without mixing the before and after views across cameras',async({page},info)=>{
  const {host,server,state}=await setup(page);
  await click(host,'#list .row');
  await expect.poll(()=>thumbnails(host)).toEqual([160,192]);
  await chooseCamera(host,1);
  await expect.poll(()=>width(host,picture)).toBe(192);
  await click(host,refresh);
  await expect.poll(()=>width(host,picture)).toBe(224);
  await click(host,'#unitPicture .pic-frame');
  const current='#pictureViewer .pv-now img', previous='#pictureViewer .pv-before img';
  const zoom=()=>inBoard(host,root=>Number(root.querySelector('#pictureViewer .pv-stage')?.dataset.zoom));
  await expect.poll(()=>width(host,current)).toBe(224);
  await click(host,'#pictureViewer .pv-plus');
  await expect.poll(zoom).toBeGreaterThan(1);
  await click(host,'#pictureViewer .pv-fit');
  await expect.poll(zoom).toBe(1);
  await click(host,'#pictureViewer .pv-compare');
  await expect.poll(()=>width(host,previous)).toBe(192);
  expect(await width(host,current)).toBe(224);
  if(process.env.SHOT_DIR) await page.screenshot({path:process.env.SHOT_DIR+'/'+info.project.name+'-compare-pictures.png'});
  await click(host,'#pictureViewer .pv-compare');
  await inBoard(host,root=>{
    const stage=root.querySelector('#pictureViewer .pv-stage'), rect=stage.getBoundingClientRect();
    for(const [type,dx] of [['pointerdown',0],['pointermove',95],['pointerup',95]]){
      stage.dispatchEvent(new PointerEvent(type,{pointerId:3,pointerType:'touch',bubbles:true,isPrimary:true,
        clientX:rect.left+rect.width/3+dx,clientY:rect.top+rect.height/2,buttons:type==='pointerup'?0:1}));
    }
  });
  await expect.poll(()=>width(host,current)).toBe(160);
  expect(await width(host,previous)).toBe(0);
  await click(host,'#pictureViewer .pv-close');
  await expect.poll(()=>width(host,picture)).toBe(160);
  expect(server.shots).toEqual([{action:'avsnap',device:901,port:1500}]);
  expect(state.errors).toEqual([]);
});

test('Owner minute pictures follow only the selected camera across board redraws and stop on close',async({page})=>{
  const {host,server,state}=await setup(page,{automatic:'field'});
  await expect.poll(()=>width(host,preview)).toBe(160);
  await page.clock.fastForward(61000);
  expect(server.shots).toEqual([]);
  await click(host,'#list .row');
  await expect.poll(()=>width(host,picture)).toBe(160);
  // A newly shown camera is asked after 5 seconds; choosing another camera starts its own 5 seconds.
  await page.clock.fastForward(3000);
  await inBoard(host,root=>{
    const select=root.querySelector('#unitPicture select');
    select.selectedIndex=1;
    select.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await expect.poll(()=>width(host,picture)).toBe(192);
  const before=await captureTime(host);
  // The board's saved-read timer redraws the open card while this timer runs.
  await page.clock.fastForward(4000);
  expect(server.shots).toEqual([]);
  let release;
  server.hold=new Promise(resolve=>{release=resolve;});
  try {
    await page.clock.fastForward(2000);
    await expect.poll(()=>server.shots.length).toBe(1);
    await click(host,refresh);
    expect(await inBoard(host,(root,s)=>root.querySelector(s).disabled,refresh)).toBe(true);
    expect(await width(host,picture)).toBe(192);
    expect(await captureTime(host)).toBe(before);
  } finally {release();}
  await expect.poll(()=>width(host,picture)).toBe(224);
  expect(await captureTime(host)).not.toBe(before);
  expect(server.shots).toEqual([{action:'avsnap',device:901,port:1500,auto:true,pid:'2000012'}]);
  // After the first ask the same camera is asked once a minute, not every 5 seconds.
  await page.clock.fastForward(30000);
  expect(server.shots).toHaveLength(1);
  await click(host,'#panel .close');
  await expect.poll(()=>width(host,preview)).toBe(224);
  await page.clock.fastForward(125000);
  expect(server.shots).toHaveLength(1);
  expect(state.errors).toEqual([]);
});

test('IT minute pictures preserve the prior frame on failure and stop when the phone is hidden',async({page})=>{
  const {host,server,state}=await setup(page,{automatic:'field',alibi:true});
  await click(host,'#list .row');
  await expect.poll(()=>width(host,picture)).toBe(160);
  const before=await captureTime(host);
  expect(before).toBe(fresh);
  server.fail=true;
  await page.clock.fastForward(61000);
  await expect.poll(()=>server.shots).toEqual([{action:'snap',camera_id:415,auto:true,pid:'2000012'}]);
  await expect.poll(()=>inBoard(host,root=>root.querySelector('#unitPicture')?.textContent)).toMatch(/kept/i);
  expect(await width(host,picture)).toBe(160);
  expect(await captureTime(host)).toBe(before);
  await changeVisibility(host,true);
  await page.clock.fastForward(125000);
  expect(server.shots).toHaveLength(1);
  expect(state.errors).toEqual([]);
});

test('IT minute pictures stop on a denied capture instead of retrying without access',async({page})=>{
  const {host,server,state}=await setup(page,{automatic:'field',alibi:true});
  await click(host,'#list .row');
  await expect.poll(()=>width(host,picture)).toBe(160);
  server.blockShots=true;
  await page.clock.fastForward(61000);
  await expect.poll(()=>server.shots.length).toBe(1);
  await expect.poll(()=>inBoard(host,root=>root.querySelector('#unitPicture')?.textContent)).toMatch(/automatic pictures paused/i);
  await page.clock.fastForward(61000);
  await page.clock.fastForward(61000);
  expect(server.shots).toHaveLength(1);
  expect(state.errors).toEqual([]);
});

for(const scope of ['shop','held']) test('No minute pictures for a '+scope+' unit card',async({page})=>{
  const {host,server,state}=await setup(page,{automatic:scope,alibi:true});
  await click(host,'#list .row');
  await expect.poll(()=>inBoard(host,root=>root.getElementById('pname')?.textContent)).toBe('Helios 012');
  await page.clock.fastForward(61000);
  await page.clock.fastForward(61000);
  expect(server.shots).toEqual([]);
  expect(state.errors).toEqual([]);
});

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

// This case must decode real H.264 bytes. Playwright 1.51's pinned Linux
// headless shell does not provide H.264 (VideoDecoder.isConfigSupported is false
// and HTMLVideoElement.canPlayType returns empty). Use real Chrome for this
// case at every viewport; retain the real clip, decoding and JPEG assertions.
const mediaTest=test.extend({channel:'chrome'});
mediaTest('IT refreshes the Alibi Wall picture from a unit card without changing settings',async ({page})=>{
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
  expect(await inBoard(host,root=>root.querySelector("#unitPicture").textContent)).toContain("Historical alarm image — not live video or outage duration.");
  expect(await inBoard(host,root=>root.querySelector("#panel .phead .pill").textContent)).toContain("video unverified");
  expect(await inBoard(host,root=>root.querySelector("#panel .diag").textContent)).toContain("Live video and recording");
  expect(server.shots).toEqual([]);
  await click(host,refresh);
  await expect.poll(()=>width(host,picture)).toBe(224);
  expect(server.shots).toEqual([{action:'avsnap',device:901,port:0}]);
  expect(await source()).toMatch(/video wall/i);
  expect(await inBoard(host,root=>root.querySelector("#unitPicture").textContent)).toContain("Direct still image only — not proof of recording or all cameras.");
  expect(await inBoard(host,root=>root.querySelector('#unitPicture select').selectedOptions[0].text)).toBe('Camera 2');
  await click(host,'#panel .close');
  await expect.poll(()=>width(host,preview)).toBe(224);
  expect(server.requests.some(p=>p.includes('/902-'))).toBe(false);
  expect(state.errors).toEqual([]);
});

test('CAM V pictures show four saved cameras, stop the batch on close, and retain the in-flight result',async({page},info)=>{
  const {host,server,state}=await setup(page,{automatic:'field',four:true});
  await click(host,'#list .row');
  await expect.poll(()=>thumbnails(host)).toEqual([160,192,160,160]);
  expect(await inBoard(host,root=>{
    const box=root.querySelector('#unitPicture');
    return box.scrollWidth<=box.clientWidth+1 && box.querySelector('.pic-refresh-all').getBoundingClientRect().height>=44;
  })).toBe(true);
  if(process.env.SHOT_DIR) await page.screenshot({path:process.env.SHOT_DIR+'/'+info.project.name+'-four-cameras.png'});
  const original=await captureTime(host);
  let release;
  server.hold=new Promise(resolve=>{release=resolve;});
  try{
    await click(host,refreshAll);
    await expect.poll(()=>server.shots.length).toBe(1);
    await click(host,'#panel .close');
  }finally{ release(); }
  await expect.poll(async()=>Date.parse(await inBoard(host,root=>root.querySelector('#list .unit-thumb .thumb-age')?.dataset.capture||''))).toBeGreaterThan(Date.parse(original));
  await page.clock.fastForward(65000);
  expect(server.shots).toEqual([{action:'avsnap',device:901,port:1400,auto:true,pid:'2000012'}]);
  expect(state.errors).toEqual([]);
});

test('CAM V pictures explain a Field hold and never retry it as a manual request',async({page})=>{
  const {host,server,state}=await setup(page,{automatic:'field'});
  server.unverified=true;
  await click(host,'#list .row');
  await expect.poll(()=>thumbnails(host)).toEqual([160,192]);
  await page.clock.fastForward(61000);
  await expect.poll(()=>inBoard(host,root=>root.querySelector('#unitPicture .pic-message')?.textContent||'')).toMatch(/on hold/i);
  expect(await inBoard(host,(root,s)=>root.querySelector(s).disabled,refresh)).toBe(true);
  await page.clock.fastForward(125000);
  expect(server.shots).toEqual([{action:'avsnap',device:901,port:1400,auto:true,pid:'2000012'}]);
  expect(await width(host,picture)).toBe(160);
  expect(state.errors).toEqual([]);
});


test('confirmed Avigilon outage keeps five-day alarm age separate from the endpoint check',async ({page})=>{
 const {host,server}=await setup(page,{backup:true,outage:true});
 await click(host,'#list .row');
 await expect.poll(()=>width(host,picture)).toBe(160);
 expect(await age(host)).toContain('5 d ago');
 const txt=await inBoard(host,root=>root.querySelector('#panel').textContent);
 expect(txt).toContain('Historical alarm image — not live video or outage duration.');
 expect(txt).toContain('Last endpoint contact');
 expect(txt).toContain('Latest failed endpoint check');
 expect(txt).toContain('Individual video is unverified');
 expect(server.shots).toEqual([]);
});


const videoEvidence = host => inBoard(host,root=>({
  connection:root.querySelector('#panel .phead .pill')?.textContent,
  unverified:!root.querySelector('#pictureEvidenceBadge')?.hidden,
  cause:root.querySelector('#panel .diag .cause')?.textContent||'',
  message:root.querySelector('#unitPicture .pic-message')?.textContent||'',
  cameras:[...root.querySelectorAll('#unitPicture .pic-choice .pic-health')].map(s=>s.textContent.trim()),
  fits:root.querySelector('#panel .phead')?.scrollWidth<=root.querySelector('#panel .phead')?.clientWidth+1,
}));

test('SS052 four connected cameras with failed stale pictures say VIDEO UNVERIFIED, not an invented capture hold',async({page})=>{
  const {host,server,state}=await setup(page,{spotter:'failed',automatic:'held'});
  await click(host,'#list .row');
  await expect.poll(async()=> (await videoEvidence(host)).cameras).toEqual(['Failed','Failed','Failed','Failed']);
  const e=await videoEvidence(host);
  expect(e.connection).toMatch(/up|online/i); expect(e.unverified).toBe(true);
  expect(e.cause).toContain('VIDEO UNVERIFIED: 0 of 4 current pictures (4 failed)');
  expect(e.cause).toContain('All cameras are reporting'); expect(e.cause).not.toContain('Nothing wrong');
  expect(e.message).toContain('camera stopped sending video'); expect(e.message).not.toMatch(/on hold/i);
  expect(e.fits).toBe(true); expect(server.shots).toEqual([]); expect(state.errors).toEqual([]);
});

test('SS052 fresh decoded pictures remove the warning but do not prove recording or monitoring',async({page})=>{
  const {host,state}=await setup(page,{spotter:'fresh',automatic:'held'});
  await click(host,'#list .row');
  await expect.poll(async()=> (await videoEvidence(host)).cameras).toEqual(['Current','Current','Current','Current']);
  await expect.poll(async()=> (await videoEvidence(host)).unverified).toBe(false);
  const e=await videoEvidence(host);
  expect(e.cause).toContain('Recent pictures are available'); expect(e.cause).toContain('recording and monitoring separately');
  expect(e.cause).not.toContain('Nothing wrong'); expect(e.fits).toBe(true); expect(state.errors).toEqual([]);
});

test('SS052 overdue pictures on reviewed inventory do not claim the scheduled worker is on hold',async({page})=>{
  const {host,server,state}=await setup(page,{spotter:'stale',automatic:'held'});
  await click(host,'#list .row');
  await expect.poll(async()=> (await videoEvidence(host)).cameras).toEqual(['Overdue','Overdue','Overdue','Overdue']);
  const e=await videoEvidence(host);
  expect(e.unverified).toBe(true); expect(e.cause).toContain('4 overdue');
  expect(e.message).toContain('Scheduled capture status is unknown'); expect(e.message).not.toMatch(/on hold/i);
  expect(server.shots).toEqual([]); expect(state.errors).toEqual([]);
});

test('SS052 overdue pictures and explicit automatic server refusal retain real hold and do not retry manually',async({page})=>{
  const {host,server,state}=await setup(page,{spotter:'stale',automatic:'field'});
  server.unverified=true;
  await click(host,'#list .row');
  await expect.poll(async()=> (await videoEvidence(host)).cameras).toEqual(['Overdue','Overdue','Overdue','Overdue']);
  await page.clock.fastForward(61000);
  await expect.poll(async()=> (await videoEvidence(host)).message).toContain('server did not verify this Field camera');
  expect((await videoEvidence(host)).unverified).toBe(true);
  expect(await inBoard(host,(root,s)=>root.querySelector(s).disabled,refresh)).toBe(true);
  await page.clock.fastForward(125000);
  expect(server.shots).toEqual([{action:'snap',camera_id:415,auto:true,pid:'2000012'}]);
  expect(state.errors).toEqual([]);
});


mediaTest('SS052 manual new still updates the picture count without changing its four connected cameras',async({page})=>{
  const {host,server,state}=await setup(page,{spotter:'failed',automatic:'held'});
  await click(host,'#list .row');
  await expect.poll(async()=> (await videoEvidence(host)).cameras).toEqual(['Failed','Failed','Failed','Failed']);
  await page.clock.fastForward(5000);
  await click(host,refresh);
  await expect.poll(async()=> (await videoEvidence(host)).cameras).toEqual(['Current','Failed','Failed','Failed']);
  const e=await videoEvidence(host);
  expect(e.unverified).toBe(true); expect(e.cause).toContain('1 of 4 current pictures (3 failed)');
  expect(e.connection).toMatch(/up|online/i); expect(server.shots).toEqual([{action:'snap',camera_id:415}]);
  expect(state.errors).toEqual([]);
});
