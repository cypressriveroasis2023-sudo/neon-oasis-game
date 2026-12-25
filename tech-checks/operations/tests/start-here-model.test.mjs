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
// The repair shelf (24 Dec 2026): a unit IT fixed and put back says so, newest first, and each card reads in plain words.
const {repairWords,repairSteps}=await import('../../start-here/repairs.js');
test('a unit put back on the shelf is the newest step, with who fixed it and what was fixed',()=>{
 const steps=unitSteps('329',{
  transfers:[{state:'returned_repair',it_name:'Teddy',service_name:'Josh',manifest:[{family:'Sniper',unit_tag:'329'}],events:[{signed_at:'2026-12-20T10:00:00Z'}]}],
  repaired:[{family:'Sniper',unit_tag:'329',fixed_at:'2026-12-22T15:00:00Z',fixed_by_name:'Teddy Hopper',notes:'Replaced the power supply.'},{family:'Sniper',unit_tag:'330',fixed_at:'2026-12-23T15:00:00Z',fixed_by_name:'Victor',notes:'x'}]});
 assert.deepEqual(steps.map(s=>s.text),['Fixed by Teddy Hopper and back on the shelf: Replaced the power supply.','Back at the shop — needs repair']);
 assert.deepEqual(repairSteps(()=>true,null),[]);assert.deepEqual(unitSteps('329',{}),[]);
});
test('a repair card says who it came from, what was wrong and which checks were marked Problem, in the check-in words',()=>{
 const words=repairWords({family:'Sniper',unit_tag:'329',came_from:'Josh Mireles',checked_in_by:'Teddy Hopper',since:'2026-12-20T16:00:00Z',problem:' Will not power on. ',failed:['power_functions_ok','sd_cards_ok','something_new_ok']});
 assert.equal(words.unit,'Sniper 329');
 assert.equal(words.from,'Came back from Josh Mireles · checked in by Teddy Hopper · Dec 20, 10:00 AM');
 assert.equal(words.problem,'Will not power on.');
 assert.deepEqual(words.failed,['Does it power on and run?','Are the SD cards OK?','something new']);
 // a unit that passed on a handoff where another unit failed has nothing written against it
 assert.deepEqual(repairWords({family:'Ranger',unit_tag:'008',failed:[]}),{unit:'Ranger 008',from:'',problem:'No problem was written down for this unit.',failed:[]});
 assert.equal(repairWords(null).unit,'Unit');
});
