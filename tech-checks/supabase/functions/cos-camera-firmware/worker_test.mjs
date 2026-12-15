import assert from 'node:assert/strict';
import test from 'node:test';
import {advance,assess,compatible,view,recorderInventory} from './worker.ts';
import {step} from './firmware.ts';

const model='ALI-PB50-LUAIS-D',serial='TEST0000000000000001',unit='TEST 101';
const version='GIPC-B6213.6.9.C00702.NB.260917',latest='GIPC-B6213.6.9.C00706.NB.261102';
const camera={id:1,device_serial:serial,device_model:model,unit_key:unit,device_type:'IPC',activation_state:'active',
  source_metadata:{resourceSerial:serial,deviceModel:model,identityStatus:'verified',matchedBy:'device_serial'}};
const now=Date.parse('2026-12-15T15:00:00Z'), recent=new Date(now-5000).toISOString();
const job={id:'one',camera_id:1,serial,model,unit,version,latest,created_at:recent,started_at:null,state:'checking'};
const reading={model,serial,version,progress:{phase:'idle'},offer:{HasNewVersion:1,NewFirmwareVersion:latest}};
async function run({j={},r={},opts={}}={}) {
  const calls=[];
  await advance({...job,...j},{
    enabled:true,registry:async()=>camera,evidence:async()=>({decision:'clear'}),read:async()=>({...reading,...r}),
    save:async(state,note,observed,pct)=>{ calls.push({state,note,observed,pct});return true; },
    upgrade:async()=>{ calls.push({state:'PUT'});return 'accepted'; },...opts,
  },now);
  return calls;
}
test('exact current serial and model + compatible live offer precede durable start and one request',async()=>{
  assert.deepEqual((await run()).map(c=>c.state),['starting','PUT','downloading']);
  for (const [key,val] of Object.entries({serial:null,model:'ALI-PB50-LUAIS',version:null,offer:null,progress:step(11)})) {
    const calls=await run({r:{[key]:val}});
    assert.deepEqual(calls.map(c=>c.state),['held']);
  }
  for(const r of [{version:version.replace('260917','260901')},{offer:{HasNewVersion:1,NewFirmwareVersion:latest.replace('261102','261103')}},
    {progress:step(15)},{progress:step(0)},{progress:null},{serial:'WRONG'}]){
    assert.deepEqual((await run({r})).map(c=>c.state),['held']);
  }
  for(const opts of [{enabled:false},{registry:async()=>({...camera,device_type:'NVR'})},{registry:async()=>({...camera,unit_key:'NEW'})},
    {evidence:async()=>({decision:'hold'})},{evidence:async()=>{throw Error()}}]){
    assert.deepEqual((await run({opts})).map(c=>c.state),['held']);
  }
  let puts=0;
  await run({opts:{save:async()=>false,upgrade:async()=>puts++}});
  assert.equal(puts,0);
});
test('progress cannot mistake unknowns, malformed dates, older or cross-platform offers for valid upgrades',()=>{
  for(const code of [null,false,'',1.01,'2.9']) assert.equal(step(code).phase,'unknown');
  for(const target of ['anything.261120',latest.replace('6213','6202'),latest.replace('261102','261131'),version,version.replace('260917','250917')])
    assert.equal(compatible(version,target),false);
  assert.equal(assess(reading,{decision:'hold'}).state,'cloud_bad');
  assert.equal(assess({...reading,offer:{}},{decision:'clear'}).state,'no_cloud');
  assert.equal(assess({...reading,offer:{HasNewVersion:0}},{decision:'clear'}).state,'current');
  assert.equal(assess(reading,null).state,'blocked');
});
test('interrupted launch, lost acknowledgement and offline recovery never trigger a second PUT',async()=>{
  let puts=0;
  const opts={upgrade:async()=>{puts++;throw Error('connection lost');}};
  assert.deepEqual((await run({opts})).map(c=>c.state),['starting','verifying']);
  const j={started_at:recent,state:'starting'};
  assert.equal((await run({j,opts:{...opts,read:async()=>{throw Error('offline');}}}))[0].state,'verifying');
  assert.equal((await run({j,opts}))[0].state,'verifying');
  assert.equal((await run({j,opts,r:{version:latest,progress:step(4)}}))[0].state,'verifying');
  assert.equal((await run({j:{...j,state:'verifying',observed:latest},opts,r:{version:latest,progress:step(4)}}))[0].state,'done');
  assert.equal(puts,1);
});
test('download, install, restart, exact target, wrong build, wrong camera, failed check and timeout',async()=>{
  const j={started_at:recent};
  for(const [state,r] of [
    ['downloading',{progress:step(1042)}],['installing',{progress:step(0)}],['restarting',{progress:step(16)}],
    ['verifying',{version:null}],['verifying',{serial:null}],['held',{serial:'other',version:latest}],
    ['held',{model:'other',version:latest}],['held',{version:latest+'X'}],['failed',{progress:step(5)}],
    ['installing',{version:latest,progress:step(0)}],['verifying',{version:latest,progress:step(16)}],
  ]){
    const calls=await run({j,r});assert.equal(calls.length,1);assert.equal(calls[0].state,state);
    if(state==='downloading') assert.equal(calls[0].pct,42);
  }
  assert.equal((await run({j:{started_at:new Date(now-31*60000).toISOString()}}))[0].state,'timeout');
});
test('no credential, lease or operator details in public view and no fabricated recorder identity',()=>{
  const v=view({...job,lease:'private',by_email:'private',by_user:'private'});
  assert.ok(!JSON.stringify(v).includes('private'));
  const rec={...camera,device_type:'NVR',device_name:'Recorder'};
  const rows=recorderInventory(rec,[{ID:1,DeviceModel:model,SerialNumber:serial,FirmwareVersion:version},
    {ID:1,SerialNumber:'duplicate'},{ID:2,SerialNumber:' '},{ID:0,SerialNumber:serial},{ID:33,SerialNumber:serial}]);
  assert.equal(rows.length,1);assert.equal(rows[0].model,model);assert.equal(rows[0].state,'unsupported');
  assert.equal(rows[0].verified,false);
});

test('one rejection on a different path requires the exact reviewed receipt, a fresh offer and idle status',async()=>{
  const gate={decision:'review',reviewKey:98,note:'An earlier camera rejected this build from another version.'};
  const opts={evidence:async()=>gate};
  const j={review_key:98};
  assert.equal(assess(reading,gate).state,'review_one');
  assert.equal(assess({...reading,version:latest},{decision:'hold'}).state,'current');
  assert.equal(assess({...reading,version:version.replace('.6.9.', '.6.8.')},gate).state,'cloud_bad');
  for(const progress of [null, step(5),step(11),step(4),step(14),step(1003),step(0)]) {
    assert.notEqual(assess({...reading,progress},gate).state,'review_one');
  }
  for(const invalid of [{},null,{...gate,reviewKey:0},{...gate,note:''},{...gate,reviewKey:'98'}])
    assert.equal(assess(reading,invalid).state,'blocked');
  for(const input of [{opts},{opts,j:{review_key:91}},{j},{j,opts,r:{progress:step(5)}},
      {j,opts,r:{version:version.replace('260917','260915')}},{j,opts:{evidence:async()=>({decision:'hold'})}}])
    assert.deepEqual((await run(input)).map(x=>x.state),['held']);
  assert.deepEqual((await run({opts,j})).map(x=>x.state),['starting','PUT','downloading']);
  assert.equal('review_key' in view({...job,...j}),false);
});
