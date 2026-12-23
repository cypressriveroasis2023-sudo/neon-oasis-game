// Camera Desk client (James, 11 Dec 2026): times are Central, answers are checked before the board draws them,
// and a link is only ever a Tech Check storage link.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {centralToUnix, unixToCentral, deskSearch, deskClip, deskClipPhone, deskClipDrive, deskCameras, deskClips, deskInfo, deskFetchClip, deskAlarms, parseClip} from '../src/cameraDesk.ts';

test('Central wall time to unix and back, in winter and summer', () => {
  // 10 Dec 2026 1:15:20 PM CST = 19:15:20 UTC
  assert.equal(centralToUnix('2026-12-10', '13:15:20'), Date.UTC(2026, 11, 10, 19, 15, 20) / 1000);
  // 4 Jul 2026 9:00 AM CDT = 14:00 UTC
  assert.equal(centralToUnix('2026-07-04', '09:00'), Date.UTC(2026, 6, 4, 14, 0, 0) / 1000);
  assert.deepEqual(unixToCentral(Date.UTC(2026, 11, 10, 19, 15, 20) / 1000), {date: '2026-12-10', time: '13:15:20'});
  assert.ok(Number.isNaN(centralToUnix('12/10/2026', '13:15')));
});

const answer = (status, body) => async () => ({status, json: async () => body});

test('search keeps only real segments and says motion', async () => {
  const r = await deskSearch(415, 1, 2, answer(200, {segments: [{begin: 10, end: 20, motion: true}, {begin: 30, end: 25}, {begin: 'x'}]}), 't');
  assert.deepEqual(r, {ok: true, data: [{begin: 10, end: 20, motion: true}], warnings: ['Some recording entries were unreadable. Recording coverage is incomplete.']});
});

test('the server error is shown in its own words', async () => {
  const r = await deskSearch(415, 1, 2, answer(502, {error: 'The camera did not answer. It may be offline or its router may be down.'}), 't');
  assert.deepEqual(r, {ok: false, error: 'The camera did not answer. It may be offline or its router may be down.'});
  const none = await deskCameras('SS 030', answer(200, {}), null);
  assert.equal(none.ok, false);
});

test('malformed successful answers do not become no cameras or no recordings', async () => {
  for(const body of [null,{}, {error:'Recording service unavailable'}]){
    assert.equal((await deskSearch(415,1,2,answer(200,body),'t')).ok,false);
    assert.equal((await deskCameras('SPOTTER002',answer(200,body),'t')).ok,false);
  }
  assert.deepEqual(await deskSearch(415,1,2,answer(200,{segments:[]}),'t'),{ok:true,data:[]});
  const partial=await deskSearch(415,1,2,answer(200,{segments:[],complete:false,warnings:['Recording list incomplete']}),'t');
  assert.deepEqual(partial.warnings,['Recording list incomplete']);
  const camera=await deskCameras('SPOTTER002',answer(200,{cameras:[{id:1000101,name:'Recorder Cam 1',discoveryWarning:'Other channels unverified'}]}),'t');
  assert.equal(camera.data[0].discoveryWarning,'Other channels unverified');
});

test('invalid Central dates and DST gaps cannot silently search a different hour', () => {
  for(const [date,time] of [['2026-02-30','12:00'],['2026-12-14','24:30'],['2026-12-14','11:60'],['2026-03-08','02:30']]) assert.ok(Number.isNaN(centralToUnix(date,time)));
});

test('camera discovery distinguishes an empty unit from unreadable, ambiguous and partial results', async () => {
  const read = cameras => deskCameras('SS 030', answer(200, {cameras}), 't');
  const cam = {id: 415, name: 'SS030_4', port: 1700};
  assert.deepEqual(await read([]), {ok: true, data: []});
  for (const list of [[null], [{...cam, id: 1.5}], [{...cam, name: '  '}], [cam, {...cam, name: 'Different channel'}]]) {
    assert.equal((await read(list)).ok, false);
  }
  const partial = await read([cam, {}]);
  assert.deepEqual(partial.data.map(c => c.id), [415]);
  assert.match(partial.warnings[0], /incomplete/);
});

test('search validates echoed identity and time and keeps the camera name and incomplete-list warning', async () => {
  const read = extra => deskSearch(415, 100, 200, answer(200, {camera: 'SS030_4', begin: 100, end: 200, segments: [], ...extra}), 't');
  for (const bad of [{cameraId: 416}, {camera_id: 416}, {begin: 99}, {end: 201}, {segments: [{begin: 100, end: 110, motion: 'false'}]}]) {
    assert.equal((await read(bad)).ok, false);
  }
  const partial = await read({total: 2, listed: 0});
  assert.equal(partial.camera, 'SS030_4');
  assert.match(partial.warnings[0], /incomplete/);
});

test('a COS address alone does not prove the device answered', async () => {
  const read = extra => deskInfo(415, answer(200, {camera: 'SS030_4', address: '192.0.2.1:1700', ...extra}), 't');
  assert.equal((await read({model: ' ', manufacturer: null})).ok, false);
  assert.equal((await read({cameraId: 416, model: 'ALI-X'})).ok, false);
  assert.equal((await read({model: 'ALI-X'})).data.model, 'ALI-X');
});

const signed = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/incident-review/desk/clip.mp4?token=fixture';
const clip = {camera: 'SS030_4', begin: 1797000000, seconds: 8.2, url: signed};
test('saved history keeps usable entries and distinguishes expired or invalid links and malformed dates from empty history', async () => {
  const read = clips => deskClips('SS 030', answer(200, {clips}), 't');
  assert.deepEqual(await read([]), {ok: true, data: []});
  for (const bad of [undefined, [null], [{...clip, url: null}], [{...clip, url: signed.split('?')[0]}], [{...clip, url: 'https://drive.google.com/'}]]) {
    assert.equal((await read(bad)).ok, false);
  }
  for (const begin of [undefined, 'bad', NaN, Infinity, 0, -1, clip.begin * 1000]) assert.equal(parseClip({...clip, begin}), null);
  const partial = await read([clip, {...clip, seconds: null}, {...clip, url: 'https://other.example/secret'}]);
  assert.deepEqual(partial.data.map(c => c.url), [signed]);
  assert.match(partial.warnings[0], /incomplete/);
});

test('a phone transfer must match the selected camera, start and returned byte count', async () => {
  const read = meta => deskClipPhone(415, clip.begin, 30, null, async () =>
    new Response(new Uint8Array([1, 2, 3]), {headers: {'content-type': 'video/mp4', 'x-clip': encodeURIComponent(JSON.stringify(meta))}}), 't');
  for (const bad of [null, {}, {...clip, begin: 1}, {...clip, cameraId: 416}, {...clip, bytes: 20}, {...clip, seconds: null}]) {
    assert.equal((await read(bad)).ok, false);
  }
  const short = await read({...clip, seconds: 0});
  assert.equal(short.data.seconds, 0, 'a zero-duration clip cannot count as a full request');
  URL.revokeObjectURL(short.data.url);
  const legacy = await deskClipPhone(415, clip.begin, 30, null, async () =>
    new Response(new Uint8Array([1, 2, 3]), {headers: {'content-type': 'video/mp4'}}), 't');
  assert.ok(legacy.data.file, 'a missing header must not break Footage picture decoding');
  assert.match(legacy.warnings[0], /name and video length/);
  assert.equal(legacy.data.seconds, 0);
  URL.revokeObjectURL(legacy.data.url);
});

test('Drive success requires a Drive file link for the requested camera and start', async () => {
  const read = extra => deskClipDrive(415, clip.begin, 30, null, answer(200, {...clip, url: 'https://drive.google.com/file/d/fixture/view', ...extra}), 't');
  for (const bad of [{url: signed}, {url: null}, {cameraId: 416}, {begin: 1}]) assert.equal((await read(bad)).ok, false);
});

test('save video rejects partial files and error pages, and reports progress for a successful signed download', async () => {
  const response = (body, type = 'video/mp4', length = 3) => async () => new Response(body, {headers: {'content-type': type, 'content-length': String(length)}});
  const save = fetcher => deskFetchClip(signed, 'clip.mp4', undefined, fetcher);
  await assert.rejects(save(response('oops', 'text/html', 4)), /video/);
  await assert.rejects(save(response('', 'video/mp4', 0)), /Incomplete/);
  await assert.rejects(save(response('ab')), /Incomplete/);
  await assert.rejects(deskFetchClip(signed.replace('incident-review/', 'other/'), 'clip.mp4', undefined, response('abc')), /clip link/);
  const progress = [];
  const file = await deskFetchClip(signed, 'clip.mp4', pct => progress.push(pct), response('abc'));
  assert.equal(file.size, 3);
  assert.equal(file.type, 'video/mp4');
  assert.deepEqual(progress, [99]);
});

test('Watchful must confirm the requested range and completeness before the UI can use the result', async () => {
  const range={begin:1797300000,end:1797303600}; let body;
  const fetcher=async(_url,init)=>{body=JSON.parse(init.body);return{status:200,json:async()=>({site:{id:'s',name:'Site'},alarms:[],range,complete:false,note:'Page cap reached'})};};
  const result=await deskAlarms('Site',[],24,undefined,range,fetcher,'t');
  assert.deepEqual({begin:body.begin,end:body.end},range);
  assert.equal(result.ok,true); assert.equal(result.data.complete,false); assert.equal(result.data.truncated,true);
  assert.equal(result.data.clipsIncluded,false);
  const wrong=await deskAlarms('Site',[],24,undefined,range,answer(200,{alarms:[],range:{begin:1,end:2},complete:true}),'t');
  assert.equal(wrong.ok,false); assert.match(wrong.error,/selected date and time/);
});

test('a clip link must be a Tech Check storage link', async () => {
  const good = await deskClip(415, 1797000000, 30, answer(200, {camera: 'SS030_4', begin: 1797000000, seconds: 30, bytes: 5, url: 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/x.mp4?token=a'}), 't');
  assert.equal(good.ok, true);
  const bad = await deskClip(415, 1797000000, 30, answer(200, {camera: 'SS030_4', begin: 1797000000, seconds: 30, url: 'https://evil.example/x.mp4'}), 't');
  assert.equal(bad.ok, false);
  assert.equal(parseClip({camera: 'a', begin: 0}), null);
});

test('the requested camera window survives shorter or longer phone video and the later Drive response', async () => {
  for (const returnedSeconds of [14, 47]) {
    let asked;
    const phone = await deskClipPhone(415, 1797000000, 30, 'Fixture', async (_url, init) => {
      asked = JSON.parse(init.body);
      return new Response(new Uint8Array([1, 2, 3]), {status: 200, headers: {'content-type': 'video/mp4',
        'x-clip': encodeURIComponent(JSON.stringify({camera: 'Fixture Cam 1', seconds: returnedSeconds, requestedSeconds: 14}))}});
    }, 't');
    assert.equal(phone.ok, true); assert.equal(asked.seconds, 30);
    assert.equal(phone.data.requestedSeconds, 30); assert.equal(phone.data.seconds, returnedSeconds);
    URL.revokeObjectURL(phone.data.url);
    const drive = await deskClipDrive(415, 1797000000, 30, 'Fixture', answer(200, {
      camera: 'Fixture Cam 1', begin: 1797000000, seconds: returnedSeconds, url: 'https://drive.google.com/file/d/fixture/view',
    }), 't');
    assert.equal(drive.ok, true); assert.equal(drive.data.requestedSeconds, 30); assert.equal(drive.data.seconds, returnedSeconds);
  }
  assert.equal(parseClip({begin: 1797000000, seconds: 14}).requestedSeconds, undefined, 'older saved clips have no known original window');
  assert.equal(parseClip({begin: 1797000000, seconds: 14, requestedSeconds: 30}).requestedSeconds, 30);
  assert.equal(parseClip({begin: 1797000000, seconds: 14, requestedSeconds: 300}).requestedSeconds, undefined);
});

test('Watchful action times stay attached to their actions and review links stay on the returned site/reference', async () => {
  const site = {id: '11111111-1111-4111-8111-111111111111', name: 'Fixture site'};
  const url = 'https://v2.watchful.co.nz/customer/22222222-2222-4222-8222-222222222222/project/' + site.id + '?tab=alerts&alertId=A-12';
  const alarm = {ref: 'A-12', at: '2026-12-13T23:02:47Z', seen: 'A later observation', done: ['keyholder', 'police'],
    doneAt: '2026-12-13T23:10:00Z', actions: [{kind: 'keyholder', at: '2026-12-13T23:10:00Z'}, {kind: 'police', at: '2026-12-13T23:15:00Z'}], reviewUrl: url};
  const read = async row => deskAlarms('Fixture site', [], 24, undefined, undefined, answer(200, {site, alarms: [row], complete: true}), 't');
  const r = await read(alarm);
  assert.equal(r.ok, true); assert.deepEqual(r.data.alarms[0].actions, alarm.actions);
  assert.equal(r.data.alarms[0].reviewUrl, url); assert.equal(r.data.eventsIncluded, false); assert.equal(r.data.clipsIncluded, false);
  for (const wrong of [url.replace('v2.watchful.co.nz', 'evil.example'), url.replace(site.id, '33333333-3333-4333-8333-333333333333'), url.replace('A-12', 'A-13'), 'javascript:alert(1)']) {
    assert.equal((await read({...alarm, reviewUrl: wrong})).data.alarms[0].reviewUrl, null);
  }
  const old = await read({...alarm, actions: undefined, reviewUrl: undefined});
  assert.deepEqual(old.data.alarms[0].actions, [], 'an older server does not establish a per-action timestamp');
});

test('the desk sits on the unit card for Owner and IT, on Star4Live units only', () => {
  const src = readFileSync(new URL('../src/cosBoard/boardApp.ts', import.meta.url), 'utf8');
  assert.match(src, /function deskBox\(v\)\{\n  if\(!hooks \|\| !hooks\.desk \|\| S\.can!==true \|\| !v\.u \|\| v\.u\.s!=="v" \|\| v\.mhOnly\) return null;/);
  assert.match(src, /deskCard=deskBox\(v\);\s*if\(!deskCard\) cameras\.append\(h\("p",\{class:"note card-playback"/);
  const host = readFileSync(new URL('../src/CosBoardLanding.tsx', import.meta.url), 'utf8');
  assert.match(host, /desk: \{\n\s+cameras: \(unit: string\) => deskCameras\(unit\)/);
});
