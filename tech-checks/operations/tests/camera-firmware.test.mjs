// The card observes a server-owned job. No browser timer or local state should trigger an update.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fwWord, fwBusy, fwCanUpdate, fwCanReview, fwSummary, fwBuild, fwName, fwProgress, fwChips} from '../src/cosBoard/boardFirmware.ts';
import {parseCheck, parseJobs, parseHistory, checkFirmware, enqueueFirmware, firmwareJobs, firmwareHistory, cancelFirmware} from '../src/cameraFirmware.ts';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const unit = 'UNIT 001';
const cam = (state, more = {}) => ({id: 1, camera: 'Cam 001', model:'ALI-A', serial:'TEST0001', verified:true,
  version: 'A.260917', latest: 'A.261102', state, progress: null, note: null, ...more});
const receipt = (state, more={}) => ({...cam(state), unit, id:'job-1',batch:'batch-1',camera_id:1,observed:null,percent:null,
  created_at:'2026-12-15T10:15:00Z',updated_at:'2026-12-15T10:15:00Z',...more});
const checked = c => parseCheck({ok:true,unit,live:true,cameras:[c]}).cameras[0];
const parsed = j => parseJobs({ok:true,jobs:[j]})[0];

test('queue rank comes only from a waiting job with a positive server position',()=>{
  assert.equal(parsed(receipt('queued',{queue_position:2})).queue_position,2);
  for (const queue_position of [0, -1, '2', null, 1.5, Number.MAX_SAFE_INTEGER+1])
    assert.equal(parsed(receipt('queued',{queue_position})).queue_position,null);
  for (const state of ['checking','downloading','verifying','failed'])
    assert.equal(parsed(receipt(state,{queue_position:1})).queue_position,null);
});

test('account comes from the receipt and does not come from a login address, the viewer or the selected camera', async () => {
  const actor = {requested_by:'IT Account',by_user:'sensitive',by_email:'hidden@example.invalid'};
  const sent=[];
  const result=await enqueueFirmware(unit,[cam('update',actor)],async (_,init)=>{
    sent.push(init.body);
    return Response.json({ok:true,jobs:[receipt('queued',{...actor,requested_by:'Original account'})]});
  },'tok');
  assert.equal(result.data[0].requested_by,'Original account');
  assert.doesNotMatch(JSON.stringify([sent,result]),/sensitive|IT Account|hidden@/);
  assert.equal(parsed(receipt('queued')).requested_by,null);
  assert.equal(parsed(receipt('queued',{requested_by:actor.by_email})).requested_by,null);
  assert.equal(checked(cam('current',{last:{by:actor.by_email}})).last.by,'');
});

test('only terminal outcomes go into history and an old result cannot attest to new hardware', async () => {
  const row = {...receipt('done'), key:'log:17',at:'2026-12-01T10:15:00.000004Z',observed:'A.261102',requested_by:'Lab test'};
  const page = r => ({ok:true,records:[r],more:true});
  const first = parseHistory(page(row)).records[0];
  assert.equal(first.state,'done');
  assert.equal(first.serial,null);
  assert.equal(first.model,null);
  assert.equal(first.requested_by,'Lab test');
  assert.equal(parseHistory(page({...row,state:'installing'})),null);
  assert.equal(parseHistory(page({...row,at:'not a date'})),null);
  assert.equal(parseHistory(page({...row,observed:row.version})).records[0].state,'timeout');
  const sent=[];
  const next=await firmwareHistory(first,async (_,init)=>{
    sent.push(JSON.parse(init.body));
    return Response.json({ok:true,records:[],more:false});
  },'tok');
  assert.ok(next.ok);
  assert.deepEqual(sent,[{action:'history',before:row.at,key:row.key}]);
});

test('tags say where each camera stands', () => {
  assert.equal(fwWord(cam('current')).text, 'Up to date');
  assert.equal(fwWord(cam('update')).tone, 'warn');
  assert.equal(fwWord(cam('updating', {progress: {phase: 'downloading', percent: 42},checked_at:new Date().toISOString()})).text, 'Camera reports downloading');
  assert.equal(fwWord(cam('updating', {progress: {phase: 'installing', percent: null},checked_at:new Date().toISOString()})).text, 'Camera reports installing');
  assert.equal(fwWord(cam('done')).text, 'Updated');
  assert.equal(fwWord(cam('failed')).tone, 'bad');
  assert.equal(fwWord(cam('offline')).text, 'Not answering');
  assert.equal(fwWord({}).text, 'Not checked');
});

test('a live, verified cloud offer is required for both individual and group updates', () => {
  assert.equal(fwCanUpdate(checked(cam('update')), true), true);
  assert.equal(fwCanUpdate(cam('update'), false), false);
  for(const state of ['current','blocked','unsupported','no_cloud','unknown','cloud_bad','offline','held','timeout','queued']) {
    assert.equal(fwCanUpdate(checked(cam(state)), true), false);
  }
  for(const shape of [{verified:false},{verified:undefined},{model:null},{serial:''},{serial:' '.repeat(4)},
    {version:null},{latest:null},{latest:'A.260917'},{actualSerial:'TEST0002'},{actualModel:'ALI-B'},{model:'m'.repeat(201)}]) {
    const c=checked(cam('update',shape));
    assert.equal(c.state,'blocked');
    assert.equal(fwCanUpdate(c,true),false);
  }
  assert.equal(fwWord(cam('cloud_bad')).text,'Build on hold');
});

test('a single rejection on another path is a warning and never qualifies for a bulk update', () => {
  const note='Another camera rejected this offer from an earlier version.';
  const four=[1,2,3,4].map(id=>checked(cam('review_one',{id,serial:'TEST000'+id,reviewKey:71,note})));
  for(const c of four){
    assert.equal(c.note,note);
    assert.equal(c.reviewKey,71);
    assert.equal(fwCanReview(c,true),true);
    assert.equal(fwCanReview(c,false),false);
    assert.equal(fwCanUpdate(c,true),false);
    assert.equal(fwWord(c).tone,'warn');
  }
  assert.equal(fwSummary(four).tone,'warn');
  assert.match(fwSummary(four).text,/Choose one camera/);
  assert.deepEqual(fwChips(four),[{text:'4 to review individually',tone:'warn'}]);
  assert.match(fwSummary([receipt('failed'),...four.slice(1)]).text,/Update failed/);
  assert.equal(fwCanReview(checked(cam('cloud_bad',{reviewKey:71})),true),false);
});

test('a review must have exact evidence and a matching camera, and can only send one camera', async () => {
  const c=cam('review_one',{reviewKey:71,note:'Another camera rejected this build.'});
  const sent=[];
  const fake=async(url,init)=>{
    sent.push(JSON.parse(init.body));
    return Response.json({ok:true,jobs:[receipt('queued')]});
  };
  for(const shape of [
    ...[null,undefined,-1,0,1.5,'71',true,Number.MAX_SAFE_INTEGER+1].map(reviewKey=>({reviewKey})),
    {state:'update'},{serial:null},{actualModel:'OTHER'},{actualSerial:'TEST0002'},{model:' '},
    {version:null},{latest:c.version},{latest:null},{verified:false},
  ]){
    const invalid={...c,...shape};
    const blocked=checked(invalid);
    assert.equal(blocked.state,'blocked');
    assert.equal(fwCanReview(blocked,true),false);
    assert.equal((await enqueueFirmware(unit,[invalid],fake,'tok')).ok,false);
  }
  for(const other of [cam('update',{id:2}),{...c,id:2}]){
    assert.equal((await enqueueFirmware(unit,[c,other],fake,'tok')).ok,false);
    assert.equal((await enqueueFirmware(unit,[other,c],fake,'tok')).ok,false);
  }
  assert.equal(sent.length,0);
  assert.equal((await enqueueFirmware(unit,[checked(c)],fake,'tok')).ok,true);
  const {id,model,serial,version,latest,reviewKey}=c;
  assert.deepEqual(sent,[{action:'enqueue',unit,cameras:[{id,model,serial,version,latest,reviewKey}]}]);
});

test('tiles present readable camera names and build dates', () => {
  assert.equal(fwBuild('GIPC-B6202.18.5.C00737.NB.261012'), 'Oct 12, 2026 build');
  assert.equal(fwBuild(null), 'Not read');
  assert.equal(fwBuild('odd'), 'odd');
  assert.equal(fwName('Helios 012 / Cam 001'), 'Cam 001');
  assert.equal(fwName('SolarSpotter 029_4'), 'Cam 4');
  assert.deepEqual(fwChips([cam('current'), cam('update'), cam('offline')]).map(x => x.text), ['1 up to date', '1 to update', '1 not answering']);
});

test('download 100% and a changed version alone never fill the whole bar', () => {
  let previous=0;
  for(const [state,percent] of [['queued'],['checking'],['starting'],['downloading',42],['downloading',100],['installing'],['restarting'],['verifying']]){
    const j=parsed(receipt(state,{percent}));
    assert.equal(fwBusy(j),true);
    assert.ok(fwProgress(j).value>=previous && fwProgress(j).value<100);
    previous=fwProgress(j).value;
  }
  assert.equal(fwWord(parsed(receipt('downloading',{percent:42}))) .text,'Camera reports downloading 42%');
  assert.equal(parsed(receipt('downloading',{percent:140})).percent,null);
  for(const observed of ['B.261102',null,'A.260917']){
    const unverifiable=parsed(receipt('done',{observed}));
    assert.equal(unverifiable.state,'held');
    assert.equal(fwProgress(unverifiable),null);
  }
  const done=parsed(receipt('done',{observed:'A.261102'}));
  assert.equal(fwBusy(done),false);
  assert.equal(fwProgress(done).value,100);
  for(const state of ['failed','held','timeout']) assert.equal(fwProgress(parsed(receipt(state))),null);
});

test('unit summary distinguishes unsupported and unverified cameras from success', () => {
  assert.match(fwSummary([cam('update'), cam('current')]).text, /1 of 2 cameras have newer firmware/);
  assert.match(fwSummary([cam('current'), cam('current')]).text, /All 2 cameras are up to date/);
  assert.match(fwSummary([cam('updating')]).text,/outside the COS queue/);
  assert.match(fwSummary([receipt('queued')]).text,/1 pending/);
  for(const state of ['failed','held','unknown','blocked','cloud_bad','no_cloud','unsupported','timeout']) {
    assert.equal(fwSummary([cam(state), cam('done')]).tone, 'err');
  }
  assert.equal(fwSummary([]).tone, 'warn');
});

test('duplicate cameras, malformed activity and wrong-unit reads are rejected', async () => {
  assert.equal(parseCheck({ok:true,unit,cameras:[cam('current'),cam('current')]}),null);
  assert.equal(parseCheck({ok:false}),null);
  assert.equal(parseJobs({ok:true,jobs:[receipt('new-status')]}),null);
  assert.equal(parseJobs({ok:true,jobs:[receipt('queued'),receipt('queued')]}),null);
  assert.equal(parseJobs({ok:true,jobs:[receipt('queued',{serial:null})]}),null);
  const answer=async()=>Response.json({ok:true,unit:'ANOTHER UNIT',cameras:[cam('update')]});
  assert.equal((await checkFirmware(unit,answer,'tok')).ok,false);
});

test('the client sends exactly one signed request with the fields the user reviewed', async () => {
  const sent=[];
  const fake=async(url,init)=>{
    sent.push({url,init});
    return Response.json({ok:true,unit,live:true,cameras:[cam('update')],jobs:[receipt('queued')]});
  };
  const r=await checkFirmware(unit,fake,'tok');
  assert.equal(r.ok,true);
  assert.equal((await enqueueFirmware(unit,r.data.cameras,fake,'tok')).ok,true);
  assert.equal((await firmwareJobs(fake,'tok')).ok,true);
  for(const {url,init} of sent){
    assert.match(url,/functions\/v1\/cos-camera-firmware\?forceFunctionRegion=us-east-1$/);
    assert.equal(init.headers.Authorization,'Bearer tok');
  }
  const {id,model,serial,version,latest}=cam('update');
  assert.deepEqual(sent.map(x=>JSON.parse(x.init.body)),[
    {action:'check',unit},{action:'enqueue',unit,cameras:[{id,model,serial,version,latest}]},{action:'jobs'}]);
  assert.equal((await checkFirmware(unit,fake,null)).ok,false);
  assert.equal((await enqueueFirmware(unit,[cam('cloud_bad')],fake,'tok')).ok,false);
  assert.equal(sent.length,3);
});

test('a missing, mismatched or ambiguous receipt is never acknowledged as accepted or retried',async()=>{
  for(const jobs of [[],[receipt('queued',{serial:'TEST0002'})],[receipt('queued',{latest:'B.261102'})],null]){
    let calls=0;
    const result=await enqueueFirmware(unit,[cam('update')],async()=>{
      calls++;
      if(!jobs) throw Error('disconnected');
      return Response.json({ok:true,jobs});
    },'tok');
    assert.equal(calls,1);
    assert.equal(result.ok,false);
    assert.match(result.error,/unconfirmed/);
  }
});

test('the tab and activity are wired for Owner and IT and issue commands only through the hook', () => {
  const app = read('../src/cosBoard/boardApp.ts'), card = read('../src/cosBoard/boardFirmware.ts'), landing = read('../src/CosBoardLanding.tsx');
  assert.match(app, /label:"Firmware",box:fwBox\(v\)/);
  assert.match(card, /dep\.can\(\)!==true/);
  assert.match(card, /api\.enqueue\(d\.unit,selected\)/);
  assert.doesNotMatch(card, /\bfetch\(|supabase\.co|Try anyway|localStorage/);
  assert.match(landing, /firmware: \{check: \(unit: string\) => checkFirmware\(unit\), enqueue: enqueueFirmware, jobs: firmwareJobs/);
});

test('external device activity cannot imply COS dispatch or render a fabricated bar',()=>{
  const c=checked(cam('updating',{checked_at:'2026-01-01T15:12:13Z',progress:{phase:'downloading',percent:42}}));
  assert.equal(fwWord(c).text,'Camera status needs a fresh check');
  assert.equal(fwProgress(c),null);
  assert.equal(fwProgress(parsed(receipt('downloading'))),null);
  const unknown={...parsed(receipt('downloading',{percent:23})),statusUnknown:true};
  assert.match(fwWord(unknown).text,/Status unavailable/);
  assert.equal(fwProgress(unknown),null);
});

test('cancellation request targets only an explicitly cancellable queued job and verifies exact readback',async()=>{
  const j=parsed(receipt('queued',{can_cancel:true}));
  let sent=[];
  const ok=async(_url,req)=>{sent.push(JSON.parse(req.body));return new Response(JSON.stringify({ok:true,jobs:[receipt('cancelled')]}));};
  for(const row of [{...j,state:'installing'},{...j,can_cancel:false},{...j,started_at:'2026-12-16T10:00:00Z'}])
    assert.equal((await cancelFirmware(row,ok,'fixture')).ok,false);
  assert.equal(sent.length,0);
  assert.equal((await cancelFirmware(j,ok,'fixture')).ok,true);
  assert.deepEqual(sent,[{action:'cancel',unit,id:'job-1',camera_id:1}]);
  assert.equal((await cancelFirmware(j,async()=>new Response(JSON.stringify({ok:true,jobs:[receipt('cancelled',{camera_id:2})]})),'fixture')).ok,false);
});
