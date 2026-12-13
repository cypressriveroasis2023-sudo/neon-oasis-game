import {test, expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
import {readFileSync} from 'node:fs';

// 13 Dec 2026 (James: offload to the phone, keep nothing unless needed, then Drive): a clip comes back as the video itself
const CLIP = readFileSync(new URL('./fixtures/wall-one-frame.mp4', import.meta.url));
const phoneClip = (cors, meta) => ({status: 200, headers: {...cors, 'access-control-expose-headers': 'x-clip', 'content-type': 'video/mp4', 'x-clip': encodeURIComponent(JSON.stringify(meta))}, body: CLIP});

// Footage requests (James, 12 Dec 2026: "I get requests for footage from time to time I would like to have an area where
// I can investigate on COS"). The Footage tab: pick the unit and the time, COS asks every camera, pull clips under the
// request's name, and the request lists its clips with links to copy or email.
const unit = (name, extra = {}) => ({
  unit: name, placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN',
  cameras: 1, online: 1, offline: 0, unknown: 0, down: [], onlineInShop: false, publicIp: null, observedAt: fresh,
  cameraList: [{name: name + ' / Cam 1', status: 'online', atSite: true}], source: 'star4live', ...extra,
});
const units = [unit('HELIOS 001'), unit('SPOTTER 002')];
const reportOf = rows => ({
  contract: 'COS_STAR_UNIT_STATUS_V1', units: rows, counts: countUnits(rows),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live',
});
// The board draws inside a closed shadow root; read it through the host's own handle.
const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) => (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);

test('the Footage tab finds footage on every camera, pulls clips under a request and lists them to send', async ({page}) => {
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(units)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const asked = [], kept = [];
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    const cam = body.camera_id === 415 ? 'SPOTTER 002 / Cam 1' : 'SPOTTER 002 / Cam 2';
    if (body.action === 'clip' && body.to === 'phone') return route.fulfill(phoneClip(cors, {camera: cam, begin: body.begin, seconds: body.seconds, bytes: CLIP.length, case: body.case}));
    if (body.action === 'clip' && body.to === 'drive') { const c = {camera: cam, begin: body.begin, seconds: body.seconds, bytes: CLIP.length, case: body.case, url: 'https://drive.google.com/file/d/f' + kept.length + '/view', drive: true}; kept.push(c); return route.fulfill({status: 200, headers: cors, json: c}); }
    const json = body.action === 'requests' ? {clips: kept.map((c, i) => ({...c, id: i + 1, at: '2026-10-06T08:00:00Z', unit: 'SPOTTER 002'}))}
      : body.action === 'cameras' ? {cameras: [{id: 415, name: 'SPOTTER 002 / Cam 1', model: 'ALI-PB81-AI-D', port: 1400}, {id: 416, name: 'SPOTTER 002 / Cam 2', model: 'ALI-PB81-AI-D', port: 1500}]}
      : body.action === 'search' ? {segments: [{begin: body.begin, end: body.end, motion: false}, {begin: body.begin + 120, end: body.begin + 140, motion: true}]}
      : {};
    return route.fulfill({status: 200, headers: cors, json});
  });
  await inBoard(host, root => { root.getElementById('tabFoot').hidden = false; root.getElementById('tabFoot').click(); });
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody input[aria-label="Unit"]') !== null)).toBe(true);
  await inBoard(host, root => {
    const set = (l, v) => { const i = root.querySelector('#footBody input[aria-label="' + l + '"]'); i.value = v; i.dispatchEvent(new Event('change')); };
    set('Unit', 'SPOTTER 002'); set('Day', '2026-10-05'); set('From', '05:00'); set('To', '05:09'); set('Request name', 'Fixture request 88');
    [...root.querySelectorAll('#footBody .dk-go')].find(b => b.textContent === 'Find footage on every camera').click();
  });
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-cam .dk-bar').length)).toBe(2);
  expect(asked.filter(a => a.action === 'search').map(a => a.camera_id)).toEqual([415, 416]);
  // a 10-minute window: the whole window is 11 clips of up to 55 s; pull Cam 1's motion clip instead
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-cam').textContent)).toContain('Pull the whole window (11 clips)');
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-cam')][0].querySelector('.dk-go.alt').click());
  // the clip lands on this phone: it plays from the phone, Save / Send is ready at once, nothing kept in COS
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#footBody .ft-mine .ft-clip').length)).toBe(1);
  expect(asked.find(a => a.action === 'clip')).toMatchObject({camera_id: 415, seconds: 30, case: 'Fixture request 88', to: 'phone'});
  expect(await inBoard(host, root => root.querySelector('#footBody .ft-mine video').getAttribute('src'))).toMatch(/^blob:/);
  expect(await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-mine button')].map(b => b.textContent))).toEqual(['Save / Send', 'Keep in Drive']);
  // Keep in Drive: the same moment is saved to Drive under the request, and the request lists it
  await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-mine button')].find(b => b.textContent === 'Keep in Drive').click());
  await expect.poll(() => asked.find(a => a.action === 'clip' && a.to === 'drive')).toMatchObject({camera_id: 415, case: 'Fixture request 88'});
  await expect.poll(() => inBoard(host, root => root.querySelector('#footBody .ft-req.drive b')?.textContent || '')).toBe('Fixture request 88');
  expect(await inBoard(host, root => [...root.querySelectorAll('#footBody .ft-mine a')].map(a => a.textContent))).toEqual(['In Drive ✓ · Open']);
  // pull at a chosen time (James, 13 Dec 2026: a camera with no motion marks and a long window had nothing to pull)
  await inBoard(host, root => {
    const cam2 = [...root.querySelectorAll('#footBody .ft-cam')][1];
    const t = cam2.querySelector('input[type="time"]'); t.value = '05:03:10'; t.dispatchEvent(new Event('change'));
    const l = cam2.querySelector('select'); l.value = '15'; l.dispatchEvent(new Event('change'));
    [...cam2.querySelectorAll('button')].find(b => b.textContent === 'Pull this clip').click();
  });
  await expect.poll(() => asked.filter(a => a.action === 'clip' && a.to === 'phone').length).toBe(2);
  const second = asked.filter(a => a.action === 'clip' && a.to === 'phone')[1];
  expect(second).toMatchObject({camera_id: 416, seconds: 15, case: 'Fixture request 88'});
  expect(new Date(second.begin * 1000).toISOString()).toBe('2026-10-05T10:03:10.000Z');
  if (process.env.SHOT_DIR) {
    const shot = async (sel, n) => { await inBoard(host, (root, q) => root.querySelector(q).scrollIntoView({block: 'start'}), sel); await page.waitForTimeout(300); await page.screenshot({path: process.env.SHOT_DIR + '/' + test.info().project.name + '-foot-' + n + '.png'}); };
    await shot('#footBody .ft-hero', 1); await shot('#footBody .ft-mine', 2);
  }
  expect(state.errors).toEqual([]);
});

// These tests intercept every fixture request: a denied export must neither
// reach the clip action nor silently add anything to the phone or Drive.
async function boundedSearch(page) {
  const {app} = await mountFleet(page, false, {cameraStatus: reportOf(units)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const calls=[];
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status:204, headers:cors});
    const body=route.request().postDataJSON(); calls.push(body);
    if(body.action==='clip') return route.fulfill(phoneClip(cors,{camera:'Fixture / Cam',begin:body.begin,seconds:body.seconds,case:body.case,bytes:CLIP.length}));
    const cameras=body.unit==='HELIOS 001' ? [{id:501,name:'HELIOS 001 / Cam 1'}] : [{id:415,name:'SPOTTER 002 / Cam 1'},{id:416,name:'SPOTTER 002 / Cam 2'}];
    const json=body.action==='cameras' ? {cameras} : body.action==='search' ? {segments:[{begin:body.begin,end:body.end,motion:false}]} : {clips:[]};
    return route.fulfill({status:200, headers:cors, json});
  });
  await inBoard(host, root => { root.getElementById('tabFoot').hidden=false; root.getElementById('tabFoot').click(); });
  await expect.poll(() => inBoard(host, root => !!root.querySelector('#footBody input[aria-label="Unit"]'))).toBe(true);
  const edit=values=>inBoard(host,(root,updates)=>{
    for(const [label,value] of Object.entries(updates)){const input=root.querySelector('#footBody input[aria-label="'+label+'"]'); input.value=value; input.dispatchEvent(new Event('change'));}
  },values);
  const read=label=>inBoard(host,(root,label)=>root.querySelector('#footBody input[aria-label="'+label+'"]').value,label);
  const click=(label,under='#footBody')=>inBoard(host,(root,{label,under})=>[...root.querySelectorAll(under+' button')].find(b=>b.textContent===label)?.click(),{label,under});
  const ready=()=>expect.poll(()=>inBoard(host,root=>root.querySelectorAll('#footBody .ft-cam .dk-bar').length)).toBe(2);
  const result=()=>inBoard(host,root=>root.querySelector('#footBody .dk-msg')?.textContent||'');
  const exports=()=>calls.filter(x=>x.action==='clip');
  await edit({Unit:'Spotter 002',Day:'2026-10-05',From:'05:00',To:'05:09'});
  await click('Find footage on every camera'); await ready();
  return {host,read,edit,click,ready,result,exports};
}

for(const [label,change,button] of [
  ['unit and date',{Unit:'Helios 001',Day:'2026-10-04'},'Pull this clip'],
  ['From time',{From:'05:01'},"Pull each camera's chosen time"],
  ['To time',{To:'05:07'},'Pull this clip'],
  ['Last hour quick pick','Last hour','Pull this clip'],
  ['Today quick pick','Today',"Pull each camera's chosen time"],
  ['Yesterday quick pick','Yesterday','Pull this clip'],
  ['Last night quick pick','Last night','Pull this clip'],
]){
  test('Footage requires a fresh search after editing '+label,async({page})=>{
    const {host,read,edit,click,result,exports}=await boundedSearch(page);
    if(typeof change==='string'){
      await click(change);
      if(change==='Today'||change==='Yesterday') expect(await read('From')).toBe('00:00');
      if(change==='Yesterday'||change==='Last night') expect(await read('To')).toBe('23:59');
      if(change==='Last night') expect(await read('From')).toBe('18:00');
      if(change==='Last hour') expect(await read('From')).not.toBe('05:00');
    }else { await edit(change); for(const [key,val] of Object.entries(change)) expect(await read(key)).toBe(val); }
    await click(button);
    await expect.poll(async()=>({message:await result(),exports:exports().length}),{timeout:2500})
      .toMatchObject({message:expect.stringContaining('Find footage again'),exports:0});
    expect(await inBoard(host,root=>root.querySelectorAll('.ft-mine .ft-clip').length)).toBe(0);
  });
}

test('Footage blocks out-of-window export and trims an in-window clip at the end',async({page})=>{
  const {edit,click,result,exports}=await boundedSearch(page);
  await edit({'Start at SPOTTER 002 / Cam 1':'04:59:00'});
  await click('Pull this clip');
  await expect.poll(async()=>({message:await result(),exports:exports().length}),{timeout:2500})
    .toMatchObject({message:expect.stringContaining('Pick a clip start inside the searched window'),exports:0});
  await edit({'Start at SPOTTER 002 / Cam 1':'05:09:49'});
  await click('Pull this clip');
  await expect.poll(()=>exports().length).toBe(1);
  expect(exports()[0]).toMatchObject({camera_id:415,to:'phone',seconds:10});
  expect(new Date(exports()[0].begin*1000).toISOString()).toBe('2026-10-05T10:09:49.000Z');
});

test('Footage regenerates its default label but keeps a deliberate request name',async({page})=>{
  const {read,edit,click,ready}=await boundedSearch(page);
  expect(await read('Request name')).toMatch(/Spotter 002 2026-10-05/i);
  await edit({Day:'2026-10-04'}); await click('Find footage on every camera'); await ready();
  expect(await read('Request name')).toMatch(/Spotter 002 2026-10-04/i);
  await edit({Day:'2026-10-03','Request name':'Keep this case'}); await click('Find footage on every camera'); await ready();
  expect(await read('Request name')).toBe('Keep this case');
});

// Motion (James, 13 Dec 2026): motion read from every camera's card, busiest unit first, Flag and Pull clip.
test('the Motion tab lists motion by unit, flags an event and pulls its clip', async ({page}) => {
  const {app, state} = await mountFleet(page, false, {cameraStatus: reportOf(units)});
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('.tile').length)).toBe(4);
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const asked = [];
  let flagged = false;
  const ev = (cameraId, camera, unit, begin) => ({cameraId, camera, unit, begin, end: begin + 12, flagged: false});
  await page.route(/\/functions\/v1\/cos-camera-motion(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    if (body.action === 'flag') { flagged = true; return route.fulfill({status: 200, headers: cors, json: {ok: true}}); }
    const events = [ev(415, 'SPOTTER 002 / Cam 1', 'SPOTTER 002', 1791200000), ev(416, 'SPOTTER 002 / Cam 2', 'SPOTTER 002', 1791199000), ev(9, 'HELIOS 001 / Cam 001', 'HELIOS 001', 1791198000)];
    if (flagged) events[0].flagged = true;
    return route.fulfill({status: 200, headers: cors, json: {at: '2026-10-06T08:00:00Z', hours: body.hours, scan: {cameras: 269, reached: 265, lastRun: '2026-10-06T07:53:00Z'}, events, flagged: flagged ? [events[0]] : []}});
  });
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const body = route.request().postDataJSON(); asked.push(body);
    if (body.action === 'clip') return route.fulfill(phoneClip(cors, {camera: 'SPOTTER 002 / Cam 1', begin: body.begin, seconds: body.seconds, bytes: CLIP.length, case: body.case}));
    const json = body.action === 'requests' ? {clips: []} : {};
    return route.fulfill({status: 200, headers: cors, json});
  });
  await inBoard(host, root => { root.getElementById('tabMotion').hidden = false; root.getElementById('tabMotion').click(); });
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#motBody .ft-req').length)).toBe(2);
  expect(await inBoard(host, root => [...root.querySelectorAll('#motBody .ft-req b')].map(b => b.textContent))).toEqual(['SPOTTER 002', 'HELIOS 001']);
  expect(await inBoard(host, root => root.querySelector('#motBody .note').textContent)).toContain('269 cameras read in the last 2 hours (4 did not answer)');
  await inBoard(host, root => [...root.querySelectorAll('#motBody .ft-clips li')][0].querySelector('button').click());
  await expect.poll(() => asked.find(a => a.action === 'flag')).toMatchObject({camera_id: 415, begin: 1791200000, on: true});
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#motBody .chips .chip')].map(c => c.textContent).join('|'))).toContain('Flagged (1)');
  await inBoard(host, root => [...root.querySelectorAll('#motBody .ft-clips li')][0].querySelectorAll('button')[1].click());
  await expect.poll(() => asked.find(a => a.action === 'clip')).toMatchObject({camera_id: 415, begin: 1791199995, seconds: 22});
  expect(asked.find(a => a.action === 'clip').case).toMatch(/^Motion \d{4}-\d{2}-\d{2}$/);
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#motBody .ft-clips li')][0].textContent)).toContain('Save / Send');
  expect(await inBoard(host, root => [...root.querySelectorAll('#motBody .ft-clips li')][0].textContent)).toContain('Keep in Drive');
  expect(state.errors).toEqual([]);
});
