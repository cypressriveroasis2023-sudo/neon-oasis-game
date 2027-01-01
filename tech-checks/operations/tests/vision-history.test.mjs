import test from 'node:test';
import assert from 'node:assert/strict';
import { detail, handler } from '../../supabase/functions/cos-investigations/api.ts';
import { readCases } from '../src/investigations/client.ts';

const who = '584b5d10-3eef-4192-8e8c-18543620753d';
const other = '38b35d50-5757-41b6-9d31-127bd2435048';
const id = 'c8c4b7d3-f650-48b9-b55b-eb18e49451d1';
const at = '2026-11-12T14:00:00.000Z';
const clock = '2026-11-12T14:00:03.000Z';
const evidence = {
  id: 'first', selected: 'sample', path: id + '/original.mp4', camera: 'Camera 1', at,
  seconds: 10, caption: 'Key view · A vehicle is visible.', headline: 'Vehicle in the yard',
  clock, event: 'truck', previewStart: 1.25,
  samples: [{id: 'sample', path: id + '/sample.jpg', offset: 3.25, at}],
};
const fixture = {
  site: 'Example site', shortSite: 'Example', gaps: ['Watchful event video and separate Becklar operator records were unavailable.'],
  report: { customer: 'A truck is visible.', coverage: 'Camera 1', summary: 'Vehicle in the yard.', monitoring: 'Becklar log',
    response: 'Police arrival unconfirmed.', findings: 'No equipment visible on the truck.' },
  evidence: [{...evidence,posterPath:id+'/package/selected.jpg'}],
  timeline:[{at,source:'Watchful',text:'Becklar issued an alert.'}],
  files: {pdf:id + '/package/report.pdf', video:id + '/package/summary.mp4'},
};
const past = {owner_id: who, case_id:id, at, status:'ready', stage:'Reviewed by GPT', revision:4, snapshot: fixture};

function mock() {
  let j = {id, owner_id:who, title:'Test case', created_at:at, updated_at:clock, revision:7,
    email:'Original Watchful request', notes:['Later owner question'], status:'ready',
    stage:'GPT has finished.', progress:100, work:{site:'Later site', report:{...fixture.report,summary:'Later summary'}}};
  const history = [
    past,
    {...past, revision:1, status:'running', snapshot:null},
    {...past, revision:2, owner_id:other},
    {...past, revision:3, case_id:other},
    {...past, revision:5, status:'cancelled', stage:'Cancelled', snapshot:{evidence:[evidence]}},
    {...past, revision:7, snapshot:j.work},
  ];
  const signed = [];
  let updates = 0;
  const db = {
    auth:{ getUser:async token=>({data:{user:{id:token==='owned'?who:other,email_confirmed_at:at}}})},
    from(name) {
      let rows = {cos_investigator_owner:[{user_id:who}],
        profiles:[{user_id:who,role:'owner',active:true}],cos_investigations:[j],
        cos_investigation_history:history,
        cos_investigation_archive:[]}[name]; // 31 Dec 2026: the list leaves archived cases out (#1139); none are archived here

      let fields = '*', patch;
      function project(row) {
        return fields==='*' ? row : Object.fromEntries(fields.split(',').map(k=>[k,row[k]]));
      }
      return {
        select(list){fields=list||'*';return this;},
        eq(k,v){rows=rows.filter(x=>x[k]===v);return this;},
        in(k,list){rows=rows.filter(x=>list.includes(x[k]));return this;},
        lt(k,v){rows=rows.filter(x=>x[k]<v);return this;},
        not(k,op,v){assert.equal(op,'is');rows=rows.filter(x=>x[k]!==v);return this;},
        order(k){rows=[...rows].sort((a,b)=>b[k]-a[k]);return this;},
        limit:async n=>({data:rows.slice(0,n).map(project)}),
        update(p){patch=p; return this;},
        then(resolve){resolve({data:rows.map(project)});},
        maybeSingle:async()=>{
          assert.ok(rows.length<=1);
          if(!rows.length)return {data:null};
          if(patch){
            updates++;
            j={...j,...patch,revision:j.revision+1};
            return {data:j};
          }
          return {data:project(rows[0])};
        },
      };
    },
    storage:{from(bucket) {
      assert.equal(bucket,'cos-investigations');
      return {createSignedUrls:async(paths,seconds)=>{
        assert.equal(seconds,900);
        signed.push(paths);
        return {data:paths.map(path=>({path,signedUrl:'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/cos-investigations/'+path+'?token=mock'+signed.length}))};
      }};
    }},
  };
  const invoke = handler({db,run:assert.fail,probe:assert.fail});
  const call = (action,token='owned')=>readCases(action,(url,init)=>invoke(new Request(url,init)),token);
  return {db, signed, call, updates:()=>updates};
}

test('History is owner and case scoped. Reading it cannot approve or replace the current draft',async()=>{
  const {call,signed,updates}=mock();
  const history = {action:'history',id,revision:4};
  await assert.rejects(call(history,'different'),e=>e.status===403);
  for(const revision of [1,2,3,6]) await assert.rejects(call({...history,revision}),e=>e.status===404);
  for(const revision of [0,7,8,3.5,'4']) await assert.rejects(call({...history,revision}),e=>e.status===400);
  await assert.rejects(call({...history,id:other}),e=>e.status===404);
  const listing = await call({action:'list'});
  assert.equal(listing[0].stage,'Vision has finished.');
  const current = await call({action:'detail',id});
  assert.deepEqual(current.history,[{at,revision:5,status:'cancelled'},{at,revision:4,status:'ready'}]);
  assert.equal(signed.length,0);
  const copy=await call(history);
  assert.equal(copy.revision,4);
  assert.equal(copy.email,'Original Watchful request');
  assert.doesNotMatch(JSON.stringify({...copy,email:null}),/Later|Watchful|Becklar|GPT/);
  assert.equal(copy.timeline[0].source,'Central Station');
  assert.equal(copy.report.response,fixture.report.response);
  assert.equal(copy.report.findings,fixture.report.findings);
  assert.equal(copy.shortSite,'Example');
  assert.equal(copy.evidence[0].headline,evidence.headline);
  assert.equal(copy.evidence[0].key,true);
  assert.equal(copy.evidence[0].clock,clock);
  assert.equal(copy.evidence[0].previewStart,1.25);
  assert.equal(copy.evidence[0].offset,3.25);
  assert.equal(copy.evidence[0].event,'truck');
  assert.match(copy.evidence[0].still,/selected.jpg\?token=/);
  assert.match(copy.evidence[0].url,/original.mp4\?token=/);
  assert.match(copy.files.pdf,/report.pdf\?token=/);
  assert.match(copy.files.video,/summary.mp4\?token=/);
  assert.equal(signed[0].length,4);
  assert.notEqual((await call(history)).files.pdf,copy.files.pdf);
  const partial = await call({...history,revision:5});
  assert.equal(partial.status,'cancelled');
  assert.equal(partial.evidence.length,1);
  assert.match(partial.evidence[0].still,/sample.jpg\?token=/);
  await assert.rejects(call({action:'approve',id,revision:4}),e=>e.status===409);
  assert.equal(updates(),0);
  const revised = await call({action:'revise',id,revision:7,note:'Another angle'});
  assert.equal(revised.status,'queued');
  assert.match(revised.stage,/Vision/);
  assert.equal(revised.history[0].revision,7);
  assert.equal((await call({...history,revision:7})).report.summary,'Later summary');
  assert.equal(updates(),1);
});

test('Only validated paths in the requested case can be signed',async()=>{
  const {db,signed}=mock();
  const paths = [other+'/other.mp4',id+'/../else.mp4',id+'/%2e%2e/o.mp4',id+'/hidden.mp4?param=login',
    id+'/folder/./o.mp4',id+'//o.mp4',id+'/archive/a.js'];
  const files={pdf:other+'/report.pdf',video:id+'/../../movie.mp4'};
  const out=await detail(db,{id,work:{files,evidence:paths.map(path=>({...evidence,path,posterPath:other+'/still.jpg'}))}});
  assert.equal(signed.length,0);
  assert.ok(out.evidence.every(e=>!e.url&&!e.still));
  assert.ok(!out.files.pdf&&!out.files.video);
  assert.match(out.gaps[0],/withheld/);
});

test('A five-second playback window cannot span a clock discontinuity',async()=>{
  const {db}=mock();
  const clips = [
    {offset:4.5,breaks:[5]},
    {offset:5,breaks:[5]},
    {offset:6,breaks:[5,9]},
    {offset:7,posterOnly:true},
    {offset:3,previewStart:4},
    {offset:1,breaks:[2]},
    {samples:[],breaks:[3]},
  ];
  const out=await detail(db,{id,work:{evidence:clips.map(c=>({...evidence,...c}))}});
  assert.equal(out.evidence[0].previewStart,0);
  assert.equal(out.evidence[1].previewStart,5);
  for (const i of [2,3,5,6]) {
    assert.equal(out.evidence[i].posterOnly,true);
    assert.match(out.evidence[i].url,/original.mp4/);
    assert.equal(out.evidence[i].previewStart,undefined);
  }
  assert.equal(out.evidence[4].previewStart,undefined);
});
