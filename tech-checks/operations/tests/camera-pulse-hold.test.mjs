import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergePulses,pulseUnit,HOLD_UP_MS} from '../src/cameraPulse.ts';
// James, 19 Dec 2026: Solar Spotter 004 / 040 read Unknown for 3 minutes while Star4Live said online.
const t0=Date.parse('2026-12-19T15:58:00Z');
const iso=ms=>new Date(ms).toISOString();
const base={id:81,unit:'TEST 121',pid:'121',ip:'203.0.113.11',port:1400,frameAt:null,misses:0};
const unit={k:base.unit,s:'v',pl:'field',pid:base.pid,ip:base.ip,n:1,on:1,off:0,t:t0/1000-60,vd:'up'};
const cam={deviceId:base.id,p:base.port,st:1,name:'Test 1',type:''};
const run=(at,diff,last)=>pulseUnit({...unit,t:at/1000-60},[cam],mergePulses(new Map(),[{...base,at:iso(at),...diff}],at),at,undefined,last).unit.vd;
test('an Up camera stays Up through one missed direct check while Star4Live says online',()=>{
  const last=new Map();
  assert.equal(run(t0,{direct:true,star:'online'},last),'up');
  assert.equal(run(t0+60000,{direct:false,star:'online'},last),'up');
  assert.equal(run(t0+HOLD_UP_MS,{direct:false,star:'online'},last),'up');
  assert.equal(run(t0+HOLD_UP_MS+60000,{direct:false,star:'online'},last),'unknown');
});
test('no hold without an earlier Up, after Star4Live offline, or without the board memory',()=>{
  assert.equal(run(t0,{direct:false,star:'online'},new Map()),'unknown');
  const last=new Map();
  run(t0,{direct:true,star:'online'},last);
  assert.notEqual(run(t0+60000,{direct:false,star:'offline'},last),'up');
  assert.equal(run(t0+120000,{direct:false,star:'online'},last),'unknown');
  assert.equal(run(t0+60000,{direct:false,star:'online'}),'unknown');
});
