import {readFileSync} from 'node:fs';
import {test, expect} from '@playwright/test';
import {mountFleet, fresh, now} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

const frame = readFileSync(new URL('./fixtures/wall-one-frame.mp4', import.meta.url));
const cameras = [1, 2].map(n => ({id: 414 + n, name: 'SPOTTER 002 / Cam ' + n, port: 1300 + n * 100, model: 'ALI-PB81-AI-D'}));
const drive = 'https://drive.google.com/file/d/fixture-only/view';
const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type,x-cos-receipt,x-cos-label,x-cos-case', 'access-control-allow-methods': 'POST,OPTIONS'};
const failure = error => ({status: 503, json: {error}});

// Use the real board's closed shadow root and mountFleet's isolated session and fixed clock.
const inBoard = (host, fn, input) => host.evaluate((element, [source, arg]) =>
  (0, eval)('(' + source + ')')(element.cosBoardRoot, arg), [fn.toString(), input]);
async function openDesk(page, respond, it = false, investigationOwner=false) {
  const units = [{
    unit: 'SPOTTER 002', placement: 'FIELD', site: 'Fixture yard', state: 'RED', cameras: 2, online: 0, offline: 2,
    unknown: 0, down: [], onlineInShop: false, publicIp: null, observedAt: fresh, source: 'star4live',
    cameraList: cameras.map(({name}) => ({name, status: 'offline', atSite: true})),
  }];
  const cameraStatus = {
    contract: 'COS_STAR_UNIT_STATUS_V1', units, counts: countUnits(units), canEdit: true, handEditsRead: true, otherSourcesRead: true,
    feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000}, refreshedAt: fresh,
  };
  const sdReport=investigationOwner?{day:'2026-10-04',checkedAt:fresh,cameras:[{id:415,unit:'SPOTTER 002',camera:cameras[0].name,verdict:'green',reason:'Saved recording index checked',recordedS:86400,daysHeld:12,totalMb:128000,at:fresh}]}:null;
  const {app, state} = await mountFleet(page, it, {cameraStatus,investigationOwner,sdReport});
  const host = app.locator('.cos-board-host');
  const asked = [];
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const fileAction=new URL(route.request().url()).searchParams.get('deskFile');
    const body=fileAction?{action:fileAction+'-file',receipt:route.request().headers()['x-cos-receipt'],file:route.request().postDataBuffer(),caseId:route.request().headers()['x-cos-case']}:route.request().postDataJSON();
    asked.push(body);
    const reply = await respond(body) ?? (body.action === 'cameras' ? {json: {cameras}}
      : body.action === 'clips' ? {json: {clips: []}} : failure('Unexpected Desk request'));
    return route.fulfill({status: 200, headers: cors, ...reply});
  });
  await expect.poll(() => inBoard(host, root => root.querySelector('#list .row .name')?.textContent)).toBe('Spotter 002');
  await inBoard(host, root => root.querySelector('#list .row').click());
  await expect.poll(() => inBoard(host, root => !!root.querySelector('[aria-controls="cardDesk"]'))).toBe(true);
  await inBoard(host, root => root.querySelector('[aria-controls="cardDesk"]').click());
  return {host, asked, state};
}

const count = (host, selector) => inBoard(host, (root, query) => root.getElementById('cardDesk').querySelectorAll(query).length, selector);
const content = (host, selector) => inBoard(host, (root, query) => query
  ? [...root.getElementById('cardDesk').querySelectorAll(query)].map(el => el.textContent).join(' ')
  : root.getElementById('cardDesk').textContent, selector);
const ready = host => expect.poll(() => count(host, '.dk-cam:enabled')).toBe(2);
const press = (host, name, twice = false) => inBoard(host, (root, [label, repeat]) => {
  const b = [...root.querySelectorAll('#cardDesk button, #cardDesk summary')].find(el => el.textContent.trim() === label);
  if (!b || b.disabled || !b.getClientRects().length) throw Error('Desk control not available: ' + label);
  b.click();
  if (repeat) b.click();
}, [name, twice]);
const input = (host, selector, value) => inBoard(host, (root, [query, text]) => {
  const element = root.getElementById('cardDesk').querySelector(query);
  element.focus();
  element.value = text;
  element.dispatchEvent(new Event('input', {bubbles: true}));
  element.dispatchEvent(new Event('change', {bubbles: true}));
  return element.isConnected && root.activeElement === element && element.value === text;
}, [selector, value]);

test('Camera Desk retries discovery and keeps partial results, future time and edited dates distinct', async ({page}) => {
  let loads = 0, searches = 0;
  const {host, asked, state} = await openDesk(page, body => {
    if (body.action === 'cameras' && ++loads === 1) return failure('Camera list unavailable');
    if (body.action !== 'search') return;
    const {begin, end} = body;
    const complete = ++searches > 1;
    return {json: {camera: cameras[0].name, begin, end, complete,
      warnings: complete ? [] : ['Only part of the recording list was returned.'],
      segments: [{begin, end: complete ? end : begin + 60, motion: false}]}};
  });
  await expect.poll(() => content(host, '.dk-msg')).toContain('Camera list unavailable');
  await inBoard(host, root => root.querySelector('#cardDesk .dk-retry').click());
  await ready(host);
  expect(loads).toBe(2);
  expect(await count(host, 'input[type="date"]')).toBe(1);
  // The fixture is at 1 PM Central. A search through tonight must not count future hours as an outage.
  expect(await input(host, 'input[aria-label="From"]', '12:00')).toBe(true);
  expect(await input(host, 'input[aria-label="To"]', '23:59')).toBe(true);
  await press(host, 'Find recordings');
  await expect.poll(() => content(host)).toMatch(/incomplete/i);
  expect(await content(host, '.dk-stat')).toMatch(/unverified/i);
  expect(await count(host, '.dk-bar')).toBe(1);
  expect(asked.find(b => b.action === 'search')).toMatchObject({camera_id: 415, begin: now / 1000 - 3600, end: now / 1000});
  await press(host, 'Find recordings');
  await expect.poll(() => searches).toBe(2);
  await ready(host);
  expect(await content(host)).not.toMatch(/incomplete|unverified/i);
  expect(await count(host, '.dk-bar')).toBe(1);
  // Replacing or refocusing a different native input loses the active month, day or time segment.
  expect(await input(host, 'input[type="date"]', '2026-10-05')).toBe(true);
  expect(await count(host, '.dk-bar, .dk-stat')).toBe(0);
  await press(host, 'Find recordings');
  await expect.poll(() => count(host, '.dk-bar')).toBe(1);
  expect(asked.filter(b => b.action === 'search').at(-1).begin).toBe(Date.UTC(2026, 9, 5, 17) / 1000);
  expect(state.errors).toEqual([]);
});

test('IT can play a local Desk clip, keep its requested window once and switch cameras without stale video', async ({page}) => {
  const {host, asked, state} = await openDesk(page, body => {
    if(body.action==='keep-file')return {json:{cameraId:415,camera:cameras[0].name,begin:Date.UTC(2026,9,5,23,2,3)/1000,seconds:.04,bytes:frame.length,drive:true,url:drive}};
    if (body.action !== 'clip') return;
    if (body.camera_id === 416) return failure('Cam 2 could not transfer video');
    const meta = {cameraId:415,camera: cameras[0].name, begin: body.begin, requestedSeconds: body.seconds, receipt:'fixture.signed', seconds: 0.04,
      bytes: frame.length, size: '640x360', codec: 'H.264'};
    if (body.to === 'drive') return {json: {...meta, drive: true, url: drive}};
    return {body: frame, headers: {...cors, 'content-type': 'video/mp4', 'access-control-expose-headers': 'x-clip',
      'x-clip': encodeURIComponent(JSON.stringify(meta))}};
  }, true);
  await ready(host);
  await input(host, 'input[type="date"]', '2026-10-05');
  await input(host, 'input[aria-label="Starts at"]', '18:02:03');
  await press(host, 'Pull clip');
  await expect.poll(() => count(host, '.dk-player video[src^="blob:"]')).toBe(1);
  const start = Date.UTC(2026, 9, 5, 23, 2, 3) / 1000;
  const phone = asked.find(b => b.action === 'clip');
  expect(phone).toMatchObject({camera_id: 415, begin: start, to: 'phone'});
  expect(phone.seconds).toBeGreaterThanOrEqual(5);
  // Chromium builds without H.264 must still let the user save the file. Never fake the decoder.
  const supported = await inBoard(host, root => {
    const v = root.querySelector('#cardDesk .dk-player video');
    if (!v.canPlayType('video/mp4; codecs="avc1.4D4016"')) return false;
    v.muted = true;
    void v.play().catch(() => {});
    return true;
  });
  if (supported) {
    await expect.poll(() => inBoard(host, root => {
      const v = root.querySelector('#cardDesk .dk-player video');
      return v.readyState >= v.HAVE_CURRENT_DATA && !v.error ? [v.videoWidth, v.videoHeight] : [];
    })).toEqual([640, 360]);
  } else {
    await expect.poll(() => inBoard(host, root => !!root.querySelector('#cardDesk .dk-player video')?.error)).toBe(true);
  }
  expect(await content(host)).toContain('Save / Send');
  expect(asked.filter(b => b.to === 'drive')).toHaveLength(0);
  await press(host, 'Keep in Drive', true);
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#cardDesk a')]
    .find(a => /open/i.test(a.textContent) && /drive/i.test(a.textContent))?.href)).toBe(drive);
  expect(asked.filter(b => b.to === 'drive')).toHaveLength(0);
  expect(asked.filter(b=>b.action==='keep-file')).toEqual([{action:'keep-file',receipt:'fixture.signed',file:frame,caseId:undefined}]);
  await ready(host);
  await inBoard(host, root => root.querySelectorAll('#cardDesk .dk-cam')[1].click());
  expect(await count(host, '.dk-player video')).toBe(0);
  await press(host, 'Pull clip');
  await expect.poll(() => content(host, '.dk-msg')).toContain('Cam 2 could not transfer video');
  expect(asked.filter(b => b.action === 'clip').at(-1)).toMatchObject({camera_id: 416, to: 'phone'});
  expect(await count(host, '.dk-player video')).toBe(0);
  expect(state.errors).toEqual([]);
});

test('Desk history can refresh an error and missing links without treating a Drive page as a video', async ({page}) => {
  let reads = 0;
  const {host, asked, state} = await openDesk(page, body => {
    if (body.action !== 'clips') return;
    const saved = {id: 15, cameraId: 415, camera: cameras[0].name, begin: now / 1000 - 900, seconds: 30};
    if (++reads === 1) return failure('Saved clips unavailable');
    if (reads === 2) return {json: {clips: [{...saved, url: null}]}};
    return {json: {clips: [
      {...saved, cameraId: 9999, camera:'Wrong device', url: drive+'?bad=1'},
      {...saved, unit:'OTHER', camera:'Wrong unit', url: drive+'?bad=2'},
      {...saved, drive:true, url:drive},
    ]}};
  });
  await ready(host);
  await inBoard(host, root => {
    const tab = [...root.querySelectorAll('#cardDesk button, #cardDesk summary')].find(b => /^Saved clips/i.test(b.textContent.trim()));
    if (!tab) throw Error('Missing Saved clips control');
    if (!tab.parentElement.matches('details[open]') && tab.getAttribute('aria-expanded') !== 'true') tab.click();
  });
  await expect.poll(() => content(host)).toContain('Saved clips unavailable');
  await press(host, 'Refresh clips');
  await expect.poll(() => content(host)).toMatch(/no usable links/i);
  expect(await count(host, '.dk-ev.clips button:enabled, .dk-player video')).toBe(0);
  await press(host, 'Refresh clips');
  await expect.poll(() => inBoard(host, root => root.querySelector('#cardDesk .dk-ev.clips a')?.href)).toBe(drive);
  expect(await count(host, '.dk-ev.clips video, .dk-player video')).toBe(0);
  expect(await content(host)).not.toMatch(/Wrong device|Wrong unit/);
  expect(await content(host)).toContain('could not be matched');
  expect(asked.filter(b => b.action === 'clips').map(b => b.unit)).toEqual(Array(3).fill('SPOTTER 002'));
  expect(state.errors).toEqual([]);
});

test('the timeline, day shortcuts, seconds and every motion event point to the displayed camera and time', async ({page}, info) => {
  const {host, asked, state} = await openDesk(page, body => {
    if (body.action === 'search') return {json:{segments:[
      {begin:body.begin-900,end:body.end+900,motion:false},
      ...Array.from({length:64},(_,i)=>({begin:body.begin+100*i+20,end:body.begin+100*i+32,motion:true})),
    ]}};
    if (body.action === 'clip') return failure('No video from fixture');
  });
  await ready(host);
  await press(host,'Yesterday');
  const get = (selector) => inBoard(host, (root,sel) => root.querySelector('#cardDesk '+sel)?.value,selector);
  expect(await get('input[type=date]')).toBe('2026-10-05');
  await press(host,'Find recordings');
  await expect.poll(()=>count(host,'.dk-slider')).toBe(1);
  const midnight=Date.UTC(2026,9,5,5)/1000;
  expect(asked.find(q=>q.action==='search')).toMatchObject({begin:midnight,end:midnight+86400});
  expect(await content(host,'.dk-stats')).toContain('24h');
  expect(await content(host,'.dk-events')).toContain('64 motion events');
  await press(host,'Show more events');
  await press(host,'Show more events');
  expect(await count(host,'.dk-pull-event')).toBe(64);
  const slider = (await host.evaluateHandle(el=>el.cosBoardRoot.querySelector('#cardDesk .dk-slider'))).asElement();
  const bar = (await host.evaluateHandle(el=>el.cosBoardRoot.querySelector('#cardDesk .dk-bar'))).asElement();
  await bar.scrollIntoViewIfNeeded();
  const rect = await bar.boundingBox();
  const x = Math.round(rect.x+rect.width/4);
  await page.mouse.click(x, rect.y+rect.height/2);
  const selected = Number(await slider.inputValue());
  expect(Math.abs(selected-(midnight+(x-rect.x)/rect.width*86399))).toBeLessThan(86400/rect.width);
  await slider.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  expect(await get('input[aria-label="Starts at"]')).toBe('00:00:01');
  await press(host,'+5s');
  expect(await get('input[aria-label="Starts at"]')).toBe('00:00:06');
  if (process.env.SHOT_DIR) {
    await inBoard(host, root => root.querySelector('#cardDesk').scrollIntoView({block:'start'}));
    await page.screenshot({path: process.env.SHOT_DIR+'/'+info.project.name+'-search.png'});
    await inBoard(host, root => root.querySelector('#cardDesk .dk-adjust').scrollIntoView({block:'start'}));
    await page.screenshot({path: process.env.SHOT_DIR+'/'+info.project.name+'-pull.png'});
  }
  await input(host,'input[aria-label="From"]','00:01');
  expect(await count(host,'.dk-pull-event,.dk-results')).toBe(0);
  await press(host,'Pull clip');
  await expect.poll(()=>content(host,'.dk-msg')).toContain('No video from fixture');
  expect(asked.find(q=>q.to==='phone')).toMatchObject({camera_id:415,begin:midnight+6,seconds:30});
  await press(host,'Today');
  expect(await get('input[type=date]')).toBe('2026-10-06');
  await input(host,'input[aria-label="Starts at"]','12:59:50');
  await press(host,'Pull clip');
  expect(await content(host,'.dk-msg')).toMatch(/future/i);
  expect(asked.filter(q=>q.to==='phone')).toHaveLength(1);
  expect(state.errors).toEqual([]);
});

test('Desk rejects a different camera in a successful reply and explains recorder limitations',async({page})=>{
  const recorder={id:1001001,name:'SPOTTER 002 · Cam 1',model:'ALI-NR',port:81,discoveryWarning:'Only channel 1 is available to try.'};
  const {host,state}=await openDesk(page,body=>{
    if(body.action==='cameras')return {json:{cameras:[recorder]}};
    if(body.action==='search')return {json:{camera:'Other camera',segments:[]}};
    if(body.action==='info')return {json:{camera:recorder.name,serial:'FIXTURE',serialMatches:false,manufacturer:'Fixture maker'}};
    if(body.action==='clip')return {body:frame,headers:{...cors,'access-control-expose-headers':'x-clip','content-type':'video/mp4','x-clip':encodeURIComponent(JSON.stringify({camera:'Other camera',seconds:30,begin:body.begin}))}};
  });
  await expect.poll(()=>count(host,'.dk-cam:enabled')).toBe(1);
  expect(await content(host)).toContain('Only channel 1');
  await press(host,'Find recordings');
  await expect.poll(()=>content(host,'.dk-msg.err')).toMatch(/different camera/);
  expect(await count(host,'.dk-results')).toBe(0);
  await press(host,'Pull clip');
  await expect.poll(()=>content(host,'.dk-msg.err')).toMatch(/different camera/);
  expect(await count(host,'video')).toBe(0);
  await press(host,'Camera info');
  await expect.poll(()=>content(host,'.dk-info')).toMatch(/match unconfirmed/);
  expect(await content(host)).toContain('Recorder details');
  expect(await content(host)).toContain('Fixture maker');
  expect(state.errors).toEqual([]);
});

test('saved COS video plays from its file link, copies the right URL and downloads without leaving the card',async({page})=>{
  const signed='https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/incident-review/desk/sample.mp4?token=fixture';
  const {host,state}=await openDesk(page,body=>{
    if(body.action==='clips')return {json:{clips:[{cameraId:415,camera:cameras[0].name,begin:now/1000-60,seconds:30,url:signed}]}};
    if(body.action==='requests')return {json:{clips:[]}};
  });
  await ready(host);
  await page.route(signed,route=>route.fulfill({status:200,headers:{...cors,'content-type':'video/mp4'},body:frame}));
  await inBoard(host,root=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async url=>{root.host.dataset.copied=url;}}});
  });
  const before=page.url();
  await press(host,'Saved clips');
  await expect.poll(()=>count(host,'.dk-play:enabled')).toBe(1);
  await press(host,'Play');
  expect(await inBoard(host,root=>root.querySelector('#cardDesk video').src)).toBe(signed);
  expect(await content(host)).toContain('two hours');
  await press(host,'Copy link');
  await expect.poll(()=>inBoard(host,root=>root.host.dataset.copied)).toBe(signed);
  const pending=page.waitForEvent('download');
  await press(host,'Save video');
  const download=await pending;
  expect(readFileSync(await download.path())).toEqual(frame);
  expect(page.url()).toBe(before);
  await press(host,'Refresh clips');
  await expect.poll(()=>count(host,'.dk-play:enabled')).toBe(1);
  expect(await count(host,'video')).toBe(0);
  expect(state.errors).toEqual([]);
});


test('long and multi-camera downloads continue after closing the card and compare the same time',async({page})=>{
  const {host,asked,state}=await openDesk(page,async body=>{
    if(body.action==='search')return {json:{camera:cameras.find(c=>c.id===body.camera_id).name,begin:body.begin,end:body.end,segments:[{begin:body.begin,end:body.end,motion:false}]}};
    if(body.action==='clip'){
      await new Promise(r=>setTimeout(r,150));
      const meta={cameraId:body.camera_id,camera:cameras.find(c=>c.id===body.camera_id).name,begin:body.begin,seconds:body.seconds,bytes:frame.length,receipt:'fixture.signed'};
      return {body:frame,headers:{...cors,'content-type':'video/mp4','access-control-expose-headers':'x-clip','x-clip':encodeURIComponent(JSON.stringify(meta))}};
    }
  });
  await ready(host);
  await input(host,'input[type="date"]','2026-10-05');
  await input(host,'input[aria-label="Starts at"]','18:02:03');
  await input(host,'select[aria-label="Length"]','60');
  await inBoard(host,root=>root.querySelector('#cardDesk .dk-check input').click());
  await inBoard(host,root=>root.querySelectorAll('#cardDesk .dk-angles input')[1].click());
  await press(host,'Pull clip');
  await expect.poll(()=>content(host,'.dk-downloads')).toMatch(/Working|Queued|Complete/);
  await inBoard(host,root=>root.querySelector('#sheet').click());
  await expect.poll(()=>inBoard(host,root=>root.querySelector('.dk-job-launch')?.textContent)).toMatch(/Downloads/);
  await expect.poll(()=>asked.filter(b=>b.action==='clip').length).toBe(4);
  await inBoard(host,root=>root.querySelector('.dk-job-launch').click());
  await expect.poll(()=>content(host,'.dk-downloads')).toContain('Complete');
  expect(asked.filter(b=>b.action==='clip').map(b=>[b.camera_id,b.seconds])).toEqual([[415,55],[415,5],[416,55],[416,5]]);
  await press(host,'Compare downloaded angles');
  expect(await count(host,'.dk-comparison video')).toBe(2);
  expect(state.errors).toEqual([]);
});

test('zoom narrows timeline, health reads saved SD result, and owner attaches the exact clip',async({page})=>{
  const id='00000000-0000-4000-8000-000000000123';
  const {host,asked,state}=await openDesk(page,body=>{
    if(body.action==='search')return {json:{camera:cameras[0].name,begin:body.begin,end:body.end,segments:[{begin:body.begin,end:body.end,motion:false}]}};
    if(body.action==='clip')return {body:frame,headers:{...cors,'content-type':'video/mp4','access-control-expose-headers':'x-clip','x-clip':encodeURIComponent(JSON.stringify({cameraId:415,camera:cameras[0].name,begin:body.begin,seconds:30,bytes:frame.length,receipt:'fixture.signed'}))}};
    if(body.action==='file-cases')return {json:{cases:[{id,title:'Fixture case'}]}};
    if(body.action==='attach-file')return {json:{attached:true,caseId:id}};
  },false,true);
  await ready(host);
  await input(host,'input[type="date"]','2026-10-05');
  await input(host,'input[aria-label="Starts at"]','18:02:03');
  await press(host,'Find recordings');
  await expect.poll(()=>count(host,'.dk-slider')).toBe(1);
  const span=()=>inBoard(host,root=>{const v=root.querySelector('#cardDesk .dk-slider');return Number(v.max)-Number(v.min);});
  const full=await span();await press(host,'Zoom in');expect(await span()).toBeLessThan(full);
  await press(host,'Full window');expect(await span()).toBe(full);
  await press(host,'Health');await press(host,'Refresh SD report');await expect.poll(()=>content(host,'.dk-health')).toContain('Saved recording index checked');
  expect(await content(host,'.dk-health')).toContain('12 days');
  await press(host,'Video');await press(host,'Pull clip');
  await expect.poll(()=>count(host,'.dk-player')).toBe(1);
  await expect.poll(()=>inBoard(host,root=>[...root.querySelectorAll('#cardDesk button')].some(b=>b.textContent==='Add to investigation'))).toBe(true);
  await press(host,'Add to investigation');await expect.poll(()=>content(host,'.dk-case-picker')).toContain('Fixture case');
  await press(host,'Fixture case · 00000000');await expect.poll(()=>content(host,'.dk-case-picker')).toContain('Attached to case');
  expect(asked.find(b=>b.action==='attach-file')).toMatchObject({receipt:'fixture.signed',file:frame,caseId:id});
  expect(asked.find(b=>b.action==='clip').proof).toBe(true);
  expect(state.errors).toEqual([]);
});

test('recording health cannot confirm partial, failed or seek-only playback',async({page})=>{
  const {host,asked,state}=await openDesk(page,body=>{
    if(body.action==='clip')return {body:frame,headers:{...cors,'content-type':'video/mp4','access-control-expose-headers':'x-clip',
      'x-clip':encodeURIComponent(JSON.stringify({cameraId:415,camera:cameras[0].name,begin:body.begin,seconds:5,bytes:frame.length,codec:'H.265',receipt:'fixture.signed'}))}};
  },false,true);
  await ready(host);
  const pull=async()=>{
    await press(host,'Pull clip');
    await expect.poll(()=>count(host,'.dk-player video')).toBe(1);
  };
  // Deterministic MediaElement event regression, not a simulated decoder test.
  // A real shop clip had frames at 3 seconds, then a decode error before 5 seconds.
  const playback=async(event,start,end,failed=false)=>inBoard(host,(root,{event,start,end,failed})=>{
    const v=root.querySelector('#cardDesk .dk-player video');
    const played={length:1,start:()=>start,end:()=>end};
    for(const [name,value] of Object.entries({duration:5,played,currentTime:end,readyState:2,ended:event==='ended',error:failed?{code:3}:null}))
      Object.defineProperty(v,name,{configurable:true,value});
    v.dispatchEvent(new Event(event));
  },{event,start,end,failed});
  const health=async(label)=>{
    await press(host,'Health');
    await expect.poll(()=>content(host,'.dk-health')).toContain(label);
  };
  await pull();
  await playback('timeupdate',0,3);
  await health('Playback was only partial');
  expect(await content(host,'.dk-health')).not.toContain('Playback confirmed');
  await press(host,'Video');
  await playback('timeupdate',0,3);
  await playback('error',0,3,true);
  expect(await content(host,'.dk-player')).toContain('Playback is not verified');
  await health('Playback failed on this device');
  expect(await content(host,'.dk-health')).not.toContain('Playback confirmed');
  await press(host,'Video');await pull();
  await playback('ended',4,5);
  await health('Playback was only partial');
  expect(await content(host,'.dk-health')).not.toContain('Playback confirmed');
  await press(host,'Video');await pull();
  await playback('ended',0,5);
  await health('Playback confirmed on this device');
  expect(asked.filter(b=>b.action==='clip')).toHaveLength(3);
  expect(state.errors).toEqual([]);
});

// Real independent FFmpeg HEVC with B frames, not a fake media event or a
// renamed AVC fixture. Test the bundled same-origin worker and native player.
test('HEVC compatible preview plays every second and keeps the exact original recording',async({page})=>{
  test.setTimeout(90000);
  const hevc=readFileSync(new URL('./fixtures/desk-hevc-5s.mp4',import.meta.url));
  const decoderRequests=[];
  page.on('request',r=>{if(/(?:preview\.worker|libav-0\.21\.8\.0\.3-cos-preview)/.test(r.url()))decoderRequests.push(r.url());});
  const {host,asked,state}=await openDesk(page,body=>{
    if(body.action==='keep-file')return {json:{cameraId:415,camera:cameras[0].name,begin:asked.find(b=>b.action==='clip').begin,seconds:5,bytes:hevc.length,drive:true,url:drive}};
    if(body.action==='clip')return {body:hevc,headers:{...cors,'content-type':'video/mp4','access-control-expose-headers':'x-clip',
      'x-clip':encodeURIComponent(JSON.stringify({cameraId:415,camera:cameras[0].name,begin:body.begin,seconds:5,bytes:hevc.length,codec:'H.265',size:'720x576',receipt:'fixture.signed'}))}};
  },false,true);
  await ready(host);
  await press(host,'Pull clip');
  await expect.poll(()=>count(host,'.dk-player video')).toBe(1);
  const original=await inBoard(host,root=>root.querySelector('#cardDesk .dk-player video').src);
  expect(decoderRequests).toEqual([]); // no initial decoder download
  await press(host,'Play compatible preview');
  await expect.poll(()=>content(host,'.dk-player'),{timeout:55000}).toContain('75 decoded pictures');
  const preview=await inBoard(host,root=>{
    const v=root.querySelector('#cardDesk .dk-player video');
    v.muted=true;void v.play().catch(()=>{});return v.src;
  });
  expect(preview).not.toBe(original);
  expect(preview).toMatch(/^blob:/);
  await expect.poll(()=>inBoard(host,root=>{
    const v=root.querySelector('#cardDesk .dk-player video');
    return {ended:v.ended,error:v.error?.code||null,duration:v.duration,current:v.currentTime,
      frames:v.getVideoPlaybackQuality().totalVideoFrames,
      played:Array.from({length:v.played.length},(_,i)=>[v.played.start(i),v.played.end(i)])};
  }),{timeout:20000}).toEqual({ended:true,error:null,duration:5,current:5,frames:75,played:[[0,5]]});
  expect(decoderRequests.length).toBeGreaterThanOrEqual(3);
  expect(decoderRequests.some(u=>/preview\.worker-.*\.js$/.test(u))).toBe(true);
  expect(decoderRequests.some(u=>/cos-preview\.wasm-.*\.mjs$/.test(u))).toBe(true);
  expect(decoderRequests.some(u=>/cos-preview\.wasm-.*\.wasm$/.test(u))).toBe(true);
  expect(decoderRequests.every(u=>u.startsWith('http://127.0.0.1:4173/'))).toBe(true);
  expect(asked.filter(b=>b.action==='clip')).toHaveLength(1);
  await press(host,'Keep in Drive');
  await expect.poll(()=>content(host,'.dk-player')).toContain('Drive copy');
  expect(asked.filter(b=>b.action==='keep-file')).toEqual([{action:'keep-file',receipt:'fixture.signed',file:hevc,caseId:undefined}]);
  await press(host,'Health');
  await expect.poll(()=>content(host,'.dk-health')).toContain('Playback confirmed on this device (compatible preview)');
  await press(host,'Video');
  expect(await inBoard(host,root=>root.querySelector('#cardDesk .dk-player video').src)).toBe(original);
  expect(state.errors).toEqual([]);
});

test('invalid HEVC cannot become a playable preview or trigger another camera request',async({page})=>{
  test.setTimeout(90000);
  const {host,asked,state}=await openDesk(page,body=>{
    if(body.action==='clip')return {body:frame,headers:{...cors,'content-type':'video/mp4','access-control-expose-headers':'x-clip',
      'x-clip':encodeURIComponent(JSON.stringify({cameraId:415,camera:cameras[0].name,begin:body.begin,seconds:5,bytes:frame.length,codec:'H.265',receipt:'fixture.signed'}))}};
  },false,true);
  await ready(host);await press(host,'Pull clip');
  await expect.poll(()=>count(host,'.dk-player video')).toBe(1);
  const original=await inBoard(host,root=>root.querySelector('#cardDesk .dk-player video').src);
  await press(host,'Play compatible preview');
  await expect.poll(()=>content(host,'.dk-player'),{timeout:55000}).toContain('Could not verify a complete compatible preview');
  expect(await inBoard(host,root=>root.querySelector('#cardDesk .dk-player video').src)).toBe(original);
  expect(await content(host,'.dk-player')).toContain('Save / Send');
  expect(asked.filter(b=>b.action==='clip')).toHaveLength(1);
  expect(asked.filter(b=>b.action==='keep-file'||b.action==='attach-file')).toHaveLength(0);
  await press(host,'Health');expect(await content(host,'.dk-health')).not.toContain('Playback confirmed');
  expect(state.errors).toEqual([]);
});

test('leaving the camera cancels local preview preparation; retry uses the same file',async({page})=>{
  test.setTimeout(90000);
  const hevc=readFileSync(new URL('./fixtures/desk-hevc-5s.mp4',import.meta.url));
  const {host,asked,state}=await openDesk(page,body=>{
    if(body.action==='clip')return {body:hevc,headers:{...cors,'content-type':'video/mp4','access-control-expose-headers':'x-clip',
      'x-clip':encodeURIComponent(JSON.stringify({cameraId:415,camera:cameras[0].name,begin:body.begin,seconds:5,bytes:hevc.length,codec:'H.265',receipt:'fixture.signed'}))}};
  },false,true);
  await ready(host);await press(host,'Pull clip');
  await expect.poll(()=>count(host,'.dk-player video')).toBe(1);
  const original=await inBoard(host,root=>root.querySelector('#cardDesk .dk-player video').src);
  // Delay only the static worker request, not any decoder result.
  let release;const waiting=new Promise(r=>release=r);
  const workerRoute=async route=>{await waiting;await route.continue().catch(()=>{});};
  await page.route(/\/preview\.worker-[^/]+\.js$/,workerRoute);
  await press(host,'Play compatible preview');
  await expect.poll(()=>content(host,'.dk-player')).toContain('Preparing a compatible preview');
  await press(host,'Health');release();await page.unroute(/\/preview\.worker-[^/]+\.js$/,workerRoute);
  await press(host,'Video');
  expect(await inBoard(host,root=>root.querySelector('#cardDesk .dk-player video').src)).toBe(original);
  expect(await content(host,'.dk-player')).not.toContain('Preparing a compatible preview');
  await press(host,'Play compatible preview');
  await expect.poll(()=>content(host,'.dk-player'),{timeout:55000}).toContain('75 decoded pictures');
  expect(asked.filter(b=>b.action==='clip')).toHaveLength(1);
  expect(state.errors).toEqual([]);
});
