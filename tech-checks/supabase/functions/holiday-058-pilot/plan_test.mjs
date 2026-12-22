import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../cos-match-watchful/match.ts";
import { UNIT, PRODUCT, PROJECT, NAME, ZONE, CAMERAS, NORMAL, ALL_DAY, prepare, pageState, mutation, due } from "./plan.ts";

const now = Date.parse("2026-12-22T16:00:00Z");
const stamp = () => new Date(now).toISOString();
const site = () => ({id: PROJECT, name: NAME, tz: ZONE, mode: "Test", readAt: stamp(), armed: NORMAL});
const week = () => ({Enabled: 1, Num: 7, Days: Array.from({length: 7}, (_, i) => {
  const ranges = NORMAL[String((i + 1) % 7)];
  const slots = ranges.map(r => {const [Begin, End] = r.split("-"); return {Enabled: 1, Begin, End};});
  while (slots.length < 4) slots.push({Enabled: 0, Begin: "24:00:00", End: "24:00:00"});
  return {ID: i + 1, Num: 4, TimeSectionInfos: slots};
})});
const link = () => ({Num: 5, Actions: [
  {ActID: 24, Enabled: 1, ActParam: {Enabled: 1, AudioID: 3}},
  {ActID: 25, Enabled: 1, ActParam: {Enabled: 1, Brightness: 50}},
  {ActID: 28, Enabled: 1, ActParam: {TimeMode: 0, AudioCustomInfo: week()}},
  {ActID: 29, Enabled: 1, ActParam: {TimeMode: 0, LightCustomInfo: {LightWeekPlanInfo: week()}}},
  {ActID: 4, Enabled: 1, ActParam: {Other: 17}},
]});
const readings = () => CAMERAS.map(c => ({
  ...c, unit: UNIT, product: PRODUCT, placement: "SHOP", model: "ALI-PB50-LUAIS",
  identityVerified: true, readAt: stamp(), ruleEnabled: 1, disarmMode: 0,
  settings: {intrusionPlan: week(), intrusionLink: link()},
}));
test("all three cameras can be planned with full warning weeks, no input mutated", () => {
  const r = readings(), original = structuredClone(r), p = prepare(site(), r, now);
  assert.deepEqual(p.map(x => x.camera), [39,38,37]);
  for (const plan of p) {
    assert.ok(M.matches("intrusion", plan.holiday.intrusionPlan, ALL_DAY));
    assert.ok(M.outputsMatch(plan.holiday.intrusionLink, ALL_DAY));
    for (const a of [24,25,4]) assert.deepEqual(
      plan.holiday.intrusionLink.Actions.find(x => x.ActID === a),
      plan.baseline.intrusionLink.Actions.find(x => x.ActID === a));
  }
  assert.deepEqual(r, original);
});
test("camera 1, another camera, missing camera, duplicate, wrong serial and FIELDED are held", () => {
  const r = readings();
  for (const x of [[...r, {...r[0],id:40}], r.slice(1), [r[0],r[0],r[2]],
    [{...r[0],id:40},r[1],r[2]], [{...r[0],serial:"wrong"},r[1],r[2]],
    [{...r[0],placement:"FIELD"},r[1],r[2]]]) assert.throws(()=>prepare(site(), x, now), /HOLD/);
});
test("wrong Watchful site, changed schedule, non-test mode or stale baseline never plans a write", () => {
  for (const s of [{...site(),id:"wrong"},{...site(),mode:"Monitor"},{...site(),armed:ALL_DAY},
    {...site(),readAt:new Date(now-360001).toISOString()}]) assert.throws(()=>prepare(s,readings(),now),/HOLD/);
});
test("disabled intrusion, unknown disarm, and missing warning must be held", () => {
  for (const patch of [{ruleEnabled:0},{disarmMode:null},{disarmMode:false},{disarmMode:1}]) {
    const r=readings(); Object.assign(r[0],patch); assert.throws(()=>prepare(site(),r,now),/HOLD/);
  }
  const r=readings(); r[0].settings.intrusionLink.Actions[0].Enabled=0;
  assert.throws(()=>prepare(site(),r,now),/HOLD/);
});
test("round trip restores the exact original pages and preserves warning configuration", () => {
  const plans=prepare(site(),readings(),now);
  for(const p of plans) for(const page of ["intrusionPlan","intrusionLink"]) {
    const apply=mutation(p,page,p.baseline[page],"apply",false);
    assert.equal(apply.action,"write");
    assert.equal(pageState(p,page,apply.data),"holiday");
    assert.equal(mutation(p,page,apply.data,"apply",true).action,"verified");
    const restore=mutation(p,page,apply.data,"restore",true);
    assert.equal(restore.action,"write");
    assert.ok(M.same(restore.data,p.baseline[page]));
    assert.equal(mutation(p,page,restore.data,"restore",true).action,"verified");
  }
});
test("unrelated edits and unrecorded holiday writes are held, not overwritten", () => {
  const p=prepare(site(),readings(),now)[0], page="intrusionLink";
  const edited=structuredClone(p.holiday[page]); edited.Actions[0].ActParam.AudioID=4;
  assert.equal(mutation(p,page,edited,"restore",true).action,"hold");
  assert.equal(mutation(p,page,p.holiday[page],"restore",false).action,"hold");
  assert.equal(mutation(p,page,p.holiday[page],"apply",false).action,"hold");
});
test("apply is window-bounded; failure and end time leave restoration due", () => {
  const end=now+30*60000;
  assert.equal(due(now-1,now,end,false,false),"wait");
  assert.equal(due(now,now,end,false,false),"apply");
  assert.equal(due(now+1000,now,end,true,true),"restore");
  assert.equal(due(end-1000,now,end,false,true),"wait");
  assert.equal(due(end+60000000,now,end,false,true),"restore");
  assert.equal(due(end+1,now,end,false,false),"hold");
  assert.equal(due(now,now,now,false,true),"restore");
});

test("058 Cam 3 style firmware compacting of already-all-day weekend slots permits exact baseline restoration",()=>{
  const p=prepare(site(),readings(),now)[0], observed=structuredClone(p.holiday.intrusionLink);
  for(const action of observed.Actions){const ds=action.ActID===28?action.ActParam.AudioCustomInfo.Days:action.ActID===29?action.ActParam.LightCustomInfo.LightWeekPlanInfo.Days:null;if(!ds)continue;for(const d of ds)if(d.TimeSectionInfos.length>1){d.TimeSectionInfos=d.TimeSectionInfos.slice(0,1);d.Num=1;}}
  assert.equal(pageState(p,"intrusionLink",observed),"holiday");
  assert.equal(mutation(p,"intrusionLink",observed,"restore",true).action,"write");
  assert.ok(M.same(mutation(p,"intrusionLink",observed,"restore",true).data,p.baseline.intrusionLink));
  const changed=structuredClone(observed);changed.Actions[0].ActParam.AudioID=44;
  assert.equal(pageState(p,"intrusionLink",changed),"unknown");
  const bad=structuredClone(observed);const a=bad.Actions.find(x=>x.ActID===28);a.ActParam.TimeMode=1;
  assert.equal(pageState(p,"intrusionLink",bad),"unknown");
});
