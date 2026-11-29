import {test} from 'node:test';
import assert from 'node:assert/strict';
const {unitMatches,unitSteps}=await import('../../start-here/host.js');
test('a unit is found by its number, with or without zeros, or by family and number',()=>{
 assert.ok(unitMatches('001','Sniper','001'));assert.ok(unitMatches('1','Sniper','001'));assert.ok(unitMatches('sniper 001','Sniper','001'));
 assert.ok(unitMatches('257HDC2','Spotter','257HDC2'));assert.ok(!unitMatches('002','Sniper','001'));assert.ok(!unitMatches('1','Sniper','010'));assert.ok(!unitMatches('','Sniper','001'));
});
test('the newest step is first, across handoffs, returns and Watchful setup',()=>{
 const steps=unitSteps('001',{
  transfers:[{state:'accepted',purpose:'installation',it_name:'Teddy',service_name:'Josh',manifest:[{family:'Sniper',unit_tag:'001'}],events:[{signed_at:'2026-11-20T10:00:00Z'},{signed_at:'2026-11-21T10:00:00Z'}]}],
  returns:[{state:'checked_in',family:'Sniper',unit_tag:'001',it_tech_name:'Victor',submitted_at:'2026-11-25T10:00:00Z',received_at:'2026-11-26T10:00:00Z'}],
  watchful:[{key:'SNIPER 001',label:'Sniper 001',signedOff:true}]});
 assert.equal(steps[0].text,'Checked in by Victor — ready');
 assert.match(steps[1].text,/^With Josh — signed for it \(for an install\)/);
 assert.ok(steps.some(s=>s.live));
});
