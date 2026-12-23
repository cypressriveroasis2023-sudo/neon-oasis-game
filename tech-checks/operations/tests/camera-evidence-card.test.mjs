import test from 'node:test';
import assert from 'node:assert/strict';
import {cameraEvidence,checkedUnit,matchingCheck,portIndex,withPortIds} from '../src/cosBoard/cameraEvidence.ts';
import {recheckLine} from '../src/cosBoard/boardRecheck.ts';

const now = Date.parse('2026-12-18T15:00:00Z');
const time = (ms=0) => new Date(now+ms).toISOString();
const unit = 'HELIOS 011';
const list = [0,1].map(i=>({name:unit+' /  Cam 00'+(i+1),p:1400+i*100,deviceId:751+i,type:'',st:i,lo:0}));
const u={k:unit,s:'v',pl:'field',pid:'900011',n:2,on:1,off:1,vd:'issues',t:now/1000-120};
const result={checkedAt:time(),unit,starRead:true,cameras:list.map(c=>({id:c.deviceId,name:c.name,port:c.p,star:'online',starLive:true,open:true,web:200,verdict:'online'}))};
const ports=list.map(c=>({unit,name:c.name,port:c.p,id:c.deviceId,at:time(-4000),open:true}));
const picture={unit,id:751,takenAt:time(-45000),ok:true,placement:'FIELD'};

test('bind missing IDs only via unique same unit + port + label and preserve explicit IDs',()=>{
 const old=list.map(({deviceId,...c})=>c);
 assert.deepEqual(withPortIds(unit,old,portIndex(ports)),list);
 for(const bad of [[...ports,ports[0]],[ports[0],{...ports[0],port:1900}],[{...ports[0],unit:'HELIOS 111'}],[{...ports[0],name:'Other'}]]){
  assert.equal(withPortIds(unit,old,portIndex(bad))[0].deviceId,undefined);
 }
 assert.equal(withPortIds(unit,list,portIndex([{...ports[0],id:123}]))[0].deviceId,751);
});

test('readings for a different unit, port, ID, an ambiguous link or previous check are rejected',()=>{
 const c=result.cameras[0];
 for(const other of [{unit:'HELIOS 010'},{checkedAt:time(-121000)},{checkedAt:time(60000)},{cameras:[c,c]},{cameras:[{...c,id:1000}]},{cameras:[{...c,port:1500}]}])
   assert.equal(matchingCheck(unit,list,{...result,...other},u.t,now),false);
 assert.equal(matchingCheck(unit,list,result,u.t,now+601000),false);
 assert.equal(checkedUnit(u,[...list,list[0]],result,now),null);
});

test('only fresh provider proof changes a count, retaining the original saved reading for expiry',()=>{
 const actual=checkedUnit(u,list,result,now);
 assert.equal(actual.unit.vd,'up'); assert.equal(actual.unit.off,0); assert.equal(actual.unit.bad,'');
 assert.equal(u.vd,'issues'); assert.equal(list[0].st,0);
 for(const change of [{pid:''},{x:true},{pl:'shop'},{s:'a'},{t:now/1000+10}]) assert.equal(checkedUnit({...u,...change},list,result,now),null);
 for(const change of [{type:'Removed'},{type:'In the shop'},{deviceId:0}]){
   const arr=[{...list[0],...change},list[1]];
   assert.notEqual(checkedUnit(u,arr,result,now)?.unit.vd,'up');
 }
 assert.equal(checkedUnit(u,list,{...result,starRead:false},now),null);
 const noLive={...result,cameras:result.cameras.map(c=>({...c,starLive:false}))};
 assert.equal(checkedUnit(u,list,noLive,now),null);
 assert.doesNotMatch(recheckLine(noLive,String),/\d online/);
 const mixed={...result,cameras:[{...result.cameras[0],star:'offline',verdict:'reachable'},result.cameras[1]]};
 assert.equal(checkedUnit(u,list,mixed,now).unit.vd,'issues');
});

test('a current matching picture and a responding port are independent of the provider and never imply recovery',()=>{
 const check=(pics,pr=ports)=>cameraEvidence(unit,list[0],list,pics,portIndex(pr),null,u.t,now);
 assert.ok(check([picture]).pictureAt); assert.ok(check([picture]).portAt);
 for(const bad of [{id:999},{unit:'HELIOS 123'},{placement:'SHOP'},{ok:false},{takenAt:time(30000)},{takenAt:time(-36*60000)}]) assert.equal(check([{...picture,...bad}]).pictureAt,0);
 assert.equal(check([picture,picture]).pictureAt,0);
 for(const bad of [{open:false},{id:88},{at:time(-36*60000)},{at:time(60000)}]) assert.equal(check([],[{...ports[0],...bad}]).portAt,0);
});
