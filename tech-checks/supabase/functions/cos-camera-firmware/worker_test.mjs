import assert from 'node:assert/strict';
import test from 'node:test';
import {advance,assess,compatible,view,historyView,lastResult,recorderInventory} from './worker.ts';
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
    ['verifying',{version:null}],['verifying',{serial:null}],['verifying',{serial:'other',version:latest}],
    ['verifying',{model:'other',version:latest}],['held',{version:latest+'X'}],['failed',{progress:step(5)}],
    ['installing',{version:latest,progress:step(0)}],['verifying',{version:latest,progress:step(16)}],
  ]){
    const calls=await run({j,r});assert.equal(calls.length,1);assert.equal(calls[0].state,state);
    if(state==='downloading') assert.equal(calls[0].pct,42);
  }
  assert.equal((await run({j:{started_at:new Date(now-31*60000).toISOString()}}))[0].state,'timeout');
});
test('slow cellular downloads, lost connections and busy cameras keep the only active slot until a confirmed outcome',async()=>{
  const j={started_at:new Date(now-45*60_000).toISOString(),state:'downloading',observed:version};
  for (const [state,r] of [
    ['downloading',{progress:step(1015)}],['installing',{progress:step(0)}],['restarting',{progress:step(4)}],
    ['verifying',{progress:step(11)}],['verifying',{progress:null}],['verifying',{progress:step(919)}],
    ['verifying',{serial:'other'}],['verifying',{version:latest,progress:step(11)}],
    ['failed',{progress:step(18)}],['verifying',{version:latest}],
  ]) {
    const calls=await run({j,r});
    assert.deepEqual(calls.map(x=>x.state),[state]);
  }
  for(const [opts,state] of [[{registry:async()=>null},'verifying'],[{read:async()=>{throw Error('slow link')}},'downloading']]){
    const calls=await run({j,opts});
    assert.deepEqual(calls.map(x=>x.state),[state]);
    assert.match(calls[0].note,/30 minutes/);
  }
  for(const [second,state] of [[reading,'timeout'],[{...reading,serial:'other'},'verifying'],
    [{...reading,version:latest},'verifying'],[{...reading,progress:step(0)},'verifying']]){
    let reads=0;
    const opts={read:async(_,before)=>{assert.equal(before,false);return ++reads===1?reading:second;}};
    assert.deepEqual((await run({j,opts})).map(x=>x.state),[state]);
    assert.equal(reads,2);
  }
  const done=await run({j:{...j,state:'verifying',observed:latest},r:{version:latest}});
  assert.deepEqual(done.map(x=>x.state),['done']);
});
test('only waiting jobs report a valid queue position',()=>{
  assert.equal(view({...job,state:'queued',queue_position:2}).queue_position,2);
  assert.equal(view({...job,state:'checking',queue_position:2}).queue_position,null);
  assert.equal(view({...job,state:'queued',queue_position:-1}).queue_position,null);
});
test('activity shows the account label and timestamps without releasing credentials or contact details',()=>{
  const row={...job,requested_by:'Test Operator',started_at:recent,finished_at:recent,at:recent,
    by_email:'private@example.invalid',by_user:'private',lease:'private',review_key:'private',key:'log:1'};
  for(const select of [view,historyView]){
    const v=select(row);
    assert.equal(v.requested_by,'Test Operator');
    assert.equal(v.started_at,recent);
    assert.equal(select({...row,requested_by:null}).requested_by,null);
    assert.equal(select({...row,requested_by:row.by_email}).requested_by,null);
    assert.ok(!JSON.stringify(v).includes('private'));
  }
  assert.equal(view(row).finished_at,recent);
  assert.equal(historyView(row).at,recent);
  assert.equal(lastResult(camera,[row]).by,'Test Operator');
  for(const changed of [{id:2},{device_serial:'REPLACED'},{device_model:'OTHER'}])
    assert.equal(lastResult({...camera,...changed},[row]),null);
});
test('no credential or lease in public view and no fabricated recorder identity',()=>{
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
  // A reviewed offer may change the firmware branch, as an ordinary one does. The platform may not.
  assert.equal(assess({...reading,version:version.replace('.6.9.', '.6.8.')},gate).state,'review_one');
  assert.equal(assess({...reading,version:version.replace('6213','6202')},gate).state,'blocked');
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

test('file errors and past installations have distinct status messages',()=>{
  const gate={decision:'review',reviewKey:1,note:'Review first.'};
  for(const code of [4,5,14,16]) {
    const a=assess({...reading,progress:step(code)},gate);
    assert.equal(a.state,'cloud_bad');
    assert.ok(a.note.includes('status '+code));
  }
});

test('retained status 4 requires two fresh, identical preflight sessions for explicit review',async()=>{
  const gate={decision:'review',reviewKey:91,note:'A different installation failed.'};
  const first={...reading, progress:step(4)};
  assert.equal(assess(first,gate,{...first}).state,'review_one');
  for(const different of [null,{...first,serial:'wrong'},{...first,model:'other'},
    {...first,version:latest},{...first,offer:null},{...first,offer:{...first.offer,HasNewVersion:0}},
    {...first,offer:{...first.offer,NewFirmwareVersion:latest+'1'}},
    ...[0,5,11,14,16,1020].map(n=>({...first,progress:step(n)}))]){
    let reads=0;
    const calls=await run({j:{review_key:91},opts:{evidence:async()=>gate,read:async()=>++reads===1?first:different}});
    assert.deepEqual(calls.map(c=>c.state),['held']);
    assert.equal(reads,2);
  }
  let reads=0;
  const result=await run({j:{review_key:91},opts:{evidence:async()=>gate,read:async()=>{reads++;return first;}}});
  assert.equal(reads,2);
  assert.deepEqual(result.map(c=>c.state),['starting','PUT','downloading']);
  assert.equal(assess(first,{decision:'hold'},first).state,'cloud_bad');
  const after=await run({j:{review_key:91,started_at:recent,state:'verifying'},r:first});
  assert.deepEqual(after.map(c=>c.state),['restarting']);
});

test('a camera that is busy installing or restarting shows that stage and keeps the queue',async()=>{
  let puts=0;
  const busy=async()=>{throw Error('no digest challenge (HTTP 500)');}, silent=async()=>{throw Error('connection refused');};
  const opts={upgrade:async()=>{puts++;return 'accepted';}};
  const last=async input=>(await run(input)).at(-1);
  const j={started_at:recent,state:'downloading'};
  assert.equal((await last({j,opts:{...opts,read:busy}})).state,'installing');
  assert.equal((await last({j:{...j,state:'verifying'},opts:{...opts,read:busy}})).state,'installing');
  // Silent while downloading stays on Download and keeps the last percent (17 Dec 2026).
  const dl=await last({j:{...j,percent:42},opts:{...opts,read:silent}});
  assert.equal(dl.state,'downloading');assert.equal(dl.pct,42);
  // Silent after an unclear acknowledgement stays an open question, as before.
  assert.equal((await last({j:{...j,state:'verifying'},opts:{...opts,read:silent}})).state,'verifying');
  for(const state of ['installing','restarting'])
    assert.equal((await last({j:{...j,state},opts:{...opts,read:silent}})).state,'restarting');
  // Once the new build has been read, a miss never moves the bar back.
  for(const read of [busy,silent])
    assert.equal((await last({j:{...j,state:'verifying',observed:latest},opts:{...opts,read}})).state,'verifying');
  // A sign-in refusal or any other answer is not an install.
  assert.equal((await last({j,opts:{...opts,read:async()=>{throw Error('login refused (HTTP 401, code 1/2); not retried');}}})).state,'verifying');
  // Before the request is sent, a busy camera is a hold with nothing sent.
  assert.deepEqual((await run({opts:{...opts,read:busy}})).map(c=>c.state),['held']);
  const old=new Date(now-31*60_000).toISOString();
  const slow=await last({j:{...j,started_at:old,state:'installing'},opts:{...opts,read:busy}});
  assert.equal(slow.state,'installing');assert.match(slow.note,/Over 30 minutes/);
  for(const c of [slow,await last({j,opts:{...opts,read:busy}})]) assert.equal(c.observed,undefined);
  assert.equal(puts,0);
});
