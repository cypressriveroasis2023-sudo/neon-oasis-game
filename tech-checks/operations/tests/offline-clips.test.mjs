import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDrops, readDrops} from '../src/cameraWall.ts';

const root='https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/';
const clip=root+'incident-review/drops/v2/901/7/12345678-aaaa-bbbb-cccc-012345678901.mp4?token=fixture';
const droppedAt='2026-12-15T23:00:00Z', end=Date.parse(droppedAt)/1000;
const base={id:7,cameraId:901,unit:'SNIPER 312',camera:'Camera 1',state:'pulled',seconds:30,droppedAt};
const job={...base,productId:'1234567',beginUnix:end-30,source:'avigilon',verified:true,partial:false,url:clip};
const read=changes=>parseDrops({drops:[{...job,...changes}]})[0];

test('historical playback requires a verified source, actual time, duration and matching private object',()=>{
  for(const source of ['avigilon','alibi','recorder']){
    const row=read({source});
    assert.equal(row.url,clip);
    assert.equal(row.beginUnix,end-30);
    assert.equal(row.partial,false);
  }
  for(const change of [{state:'waiting'},{state:'failed'},{state:'gave_up'},{state:'no_video'},
    {verified:false},{verified:'true'},{productId:null},{source:'unsupported'},{source:'snapshot'},
    {beginUnix:end-29},{beginUnix:end-1201},{beginUnix:null},{seconds:0},{seconds:31},{seconds:Infinity},
    {cameraId:902},{id:8}]) assert.equal(read(change).url,null,JSON.stringify(change));
  assert.equal(read({seconds:4.5,beginUnix:end-105}).partial,true);
  assert.equal(read({partial:true}).partial,true);
});

test('a one-frame Wall MP4, still, different case or missing link cannot be an outage recording',()=>{
  for(const url of [root+'camera-wall/901.mp4?token=fixture',root+'camera-wall/avigilon/901-1400.jpg?token=fixture',
    clip.replace('.mp4','.jpg'),clip.replace('/drops/','/desk/'),clip.replace('/901/','/901/../902/'),
    clip.replace('supabase.co','example.com'),clip.split('?')[0],null]){
    assert.equal(read({url}).url,null);
  }
  assert.deepEqual(parseDrops({drops:[null,{}, {...job,droppedAt:'yesterday'}, {...job,state:'unknown'}]}),[]);
});

test('only the legacy unit folder can supply a legacy clip and its recording time remains unverified',()=>{
  const url=root+'incident-review/drops/SPOTTER_002/Camera_1/before_1797375600.mp4?token=fixture';
  const legacy={...base,unit:'SPOTTER 002',url};
  const [old,wrong,missing]=parseDrops({drops:[legacy,{...legacy,unit:'SPOTTER 003'},{...legacy,url:clip}]});
  assert.equal(old.url,url);
  assert.equal(old.legacy,true);
  assert.equal(old.verified,false);
  assert.equal(old.beginUnix,null);
  assert.equal(wrong.url,null);
  assert.equal(missing.url,null);
});

test('reading clips requires a signed-in caller and never requests a picture or triggers replay',async()=>{
  const calls=[];
  const fetcher=async (_url,init)=>{calls.push(JSON.parse(init.body));return {status:403,json:async()=>({drops:[job]})};};
  assert.deepEqual(await readDrops(fetcher,null),{ok:false,status:401});
  assert.deepEqual(await readDrops(fetcher,'fixture'),{ok:false,status:403});
  assert.deepEqual(calls,[{action:'drops'}]);
});
