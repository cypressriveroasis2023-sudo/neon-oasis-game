import test from 'node:test';
import assert from 'node:assert/strict';
import {parseValarm} from '../src/valarmPreview.ts';
import {replayValarmPilot,pilotLimits} from '../scripts/valarm-replay-pilot.mjs';

const guid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const hour=3_600_000, now=Date.UTC(2026,11,10,4);
const cosId=guid(1), productId='12345', device=guid(3), camera=guid(4);
const fieldSince=now-48*hour, verifiedAt=now-2*hour, occurredAt=now-hour;
const inv={cosId,productId,placement:'field',active:true,support:false,held:false,fieldSince};
const d={cosId,productId,device,channel:'recorder',verified:true,verifiedAt,fieldSince};
const c={...d,channel:2,camera};
const e={device,camera,state:'failing',occurredAt};
const run=(args={})=>replayValarmPilot({
  bindings:[d,c],inventory:[inv],now,feed:{complete:true,checkedAt:now-1000},...args
});
const camera2 = result => result.cards.find(r=>r.label==='Camera 2');
const assertHidden = result => { assert.equal(result.cards.length,0); assert.deepEqual(result.checkpoint,[]); };

test('explicit missing, no inference from device name or healthy silence',()=>{
  assert.deepEqual(camera2(run({events:[{...e,device:guid(99),name:'Camera 2'}]})),
    {productId,label:'Camera 2',state:'not_verified'});
});
test('fresh exact parsed alert projects only sanitized card data',()=>{
  assert.deepEqual(camera2(run({events:[{...e,messageId:'private',body:'private'}]})),
    {productId,label:'Camera 2',state:'failure_reported',occurredAt});
  assert.equal(run({events:[e]}).cards.find(x=>x.label==='Recorder').state,'not_verified');
});
test('checkpoint survives a JSON serialization and reopens',()=>{
  const first=run({events:[e]});
  assert.deepEqual(run({previous:JSON.parse(JSON.stringify(first.checkpoint))}),first);
});
test('retries and older transitions cannot replace latest',()=>{
  const newest={...e,state:'recovered',occurredAt:now-600_000};
  const first=run({events:[newest]});
  assert.deepEqual(run({previous:first.checkpoint,events:[e,newest,newest]}),first);
});
test('same channel and time disagree fail closed until a newer transition',()=>{
  const conflict=run({events:[e,{...e,state:'recovered'}]});
  assert.equal(camera2(conflict).state,'not_verified');
  assert.equal(camera2(run({previous:conflict.checkpoint,events:[e]})).state,'not_verified');
  assert.equal(camera2(run({previous:conflict.checkpoint,events:[{...e,occurredAt:now-1000,state:'recovered'}]})).state,'recovery_reported');
});
test('recorder recovery does not overwrite camera failure',()=>{
  const result=run({events:[e,{device,state:'recovered',occurredAt:now-1000}]});
  assert.deepEqual(result.cards.map(x=>x.state),['failure_reported','recovery_reported']);
});
test('stale feed, partial feed, and future feed cannot publish even a fresh alert',()=>{
  for(const feed of [{complete:true,checkedAt:now-pilotLimits.feedAge-1},{complete:false,checkedAt:now},{complete:true,checkedAt:now+1}])
    assert.equal(camera2(run({events:[e],feed})).state,'not_verified');
});
test('old, future, and pre-binding events do not apply',()=>{
  for(const stamp of [now-25*hour,now+1,verifiedAt-1])
    assert.equal(camera2(run({events:[{...e,occurredAt:stamp}]})).state,'not_verified');
});
test('current inventory duplicate, UUID/product disagreement, Shop and held all hide status',()=>{
  for(const inventory of [[],[inv,{...inv,cosId:guid(6)}],[inv,{...inv,productId:'12346'}],
    [{...inv,placement:'shop'}],[{...inv,held:true}],[{...inv,support:true}],
    [{...inv,active:false}],[{...inv,productId:'00012345'}]])
    assertHidden(run({inventory,events:[e]}));
});
test('duplicate destination, duplicate source and split device each fail closed',()=>{
  for(const extra of [{...c,camera:guid(9)},{...c,channel:4}])
    assert.equal(camera2(run({bindings:[d,c,extra],events:[e]})),undefined);
  assertHidden(run({bindings:[d,c,{...c,cosId:guid(6),productId:'12346'}],events:[e]}));
});
test('new field stint or remapping does not carry old events to a new identity',()=>{
  const previous=run({events:[e]}).checkpoint;
  assertHidden(run({inventory:[{...inv,fieldSince:now-60000}],previous}));
  assert.equal(camera2(run({bindings:[d,{...c,verifiedAt:now-60000}],previous})).state,'not_verified');
  assert.equal(camera2(run({bindings:[d,{...c,camera:guid(12)}],previous})).state,'not_verified');
});
test('stale/future bindings are withheld and no historical status survives a fresh Field epoch',()=>{
  for(const verifiedAt of [now-pilotLimits.bindingAge-1,now+1])
    assertHidden(run({bindings:[{...d,verifiedAt},{...c,verifiedAt}],events:[e]}));
  const newField=now-10000;
  const update=run({bindings:[{...c,fieldSince:newField,verifiedAt:now,boundSince:fieldSince}],
    inventory:[{...inv,fieldSince:newField}],events:[e]});
  assert.equal(camera2(update).state,'not_verified');
});
test('trusted-format synthetic email replay never exposes email body; forged input is held',()=>{
  const mail={mailbox:'valarm@camerasonsite.com',id:'synthetic-example',receivedAt:now,headers:[
    {name:'From',value:'Watchful <noreply@watchful.cloud>'},
    {name:'Date',value:new Date(now).toUTCString()},
    {name:'Subject',value:'Watchful — synthetic test'},
    {name:'Authentication-Results',value:'mx.google.com; dkim=pass header.i=@watchful.cloud; dmarc=pass header.from=watchful.cloud'}
  ],text:['DEVICE HEALTH UPDATE','Cameras offline (1)','Synthetic site (1)',
    `Fixture camera https://v2.watchful.co.nz/devices/${device}/camera/${camera} Healthy → Unhealthy`,
    '21:00:00 -06:00','Open Watchful portal https://v2.watchful.co.nz'].join('\n')};
  const events=parseValarm(mail);
  assert.equal(events.length,1);
  assert.deepEqual(camera2(run({events})),{productId,label:'Camera 2',state:'failure_reported',occurredAt});
  assert.equal(camera2(run({events:parseValarm({...mail,headers:mail.headers.slice(0,-1)})})).state,'not_verified');
});
