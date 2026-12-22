import test from 'node:test';
import assert from 'node:assert/strict';
import { outputsMatch, warningPaddingEquivalent } from './match.ts';

const armed = Object.fromEntries(Array.from({length:7}, (_,d) => [String(d), ['00:00:00-23:59:59']]));
const active = () => ({Enabled:1, Begin:'00:00:00', End:'23:59:59', Volume:75});
const unused = () => ({Enabled:0, Begin:'24:00:00', End:'24:00:00', Volume:75});
const week = () => ({Num:7, Days:Array.from({length:7},(_,i)=>({ID:i+1,Num:4,TimeSectionInfos:[active(),unused(),unused(),unused()]}))});
const full = () => ({Num:3,Actions:[{ActID:28,Enabled:1,ActParam:{TimeMode:0,AudioCustomInfo:week()}},{ActID:29,Enabled:1,ActParam:{TimeMode:0,LightCustomInfo:{LightWeekPlanInfo:week()}}},{ActID:4,Enabled:1,ActParam:{Other:17}}]});
const compact = (value) => {
  const c=structuredClone(value);
  for (const day of [c.Actions[0].ActParam.AudioCustomInfo.Days[6],c.Actions[1].ActParam.LightCustomInfo.LightWeekPlanInfo.Days[5]]) {
    day.TimeSectionInfos.length=1; day.Num=1;
  }
  return c;
};
test('readback accepts compacted and expanded unused weekend padding, preserves raw baseline',()=>{
  const normal=full(), shortened=compact(normal), before=structuredClone(normal);
  assert(warningPaddingEquivalent(shortened,normal));
  assert(warningPaddingEquivalent(normal,shortened));
  assert(outputsMatch(shortened,armed,normal));
  assert(outputsMatch(normal,armed,shortened));
  assert.deepEqual(normal,before);
});
test('changed active period, per-period warning settings, other action, and malformed count still fail',()=>{
  for(const mutate of [
    c=>{c.Actions[0].ActParam.AudioCustomInfo.Days[6].TimeSectionInfos[0].End='22:00:00';},
    c=>{c.Actions[0].ActParam.AudioCustomInfo.Days[6].TimeSectionInfos[0].Volume=20;},
    c=>{c.Actions[2].ActParam.Other=18;},
    c=>{c.Actions[0].ActParam.AudioCustomInfo.Days[6].Num=2;},
    c=>{c.Actions[0].Enabled=0;},
    c=>{c.Actions.reverse();}
  ]) {
    const original=full(), actual=compact(original);mutate(actual);
    assert.equal(warningPaddingEquivalent(actual,original),false);
    assert.equal(outputsMatch(actual,armed,original),false);
  }
});
test('additional active or non-midnight trailing slots are not ignored',()=>{
  const expected=compact(full());
  for(const replace of [{Enabled:1,Begin:'24:00:00',End:'24:00:00',Volume:75},{Enabled:0,Begin:'12:00:00',End:'13:00:00',Volume:75}]) {
    const actual=full();
    actual.Actions[0].ActParam.AudioCustomInfo.Days[6].TimeSectionInfos[3]=replace;
    assert.equal(warningPaddingEquivalent(actual,expected),false);
  }
});

