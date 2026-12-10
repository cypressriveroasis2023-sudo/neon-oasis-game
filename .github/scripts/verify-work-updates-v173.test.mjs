import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sha256} from './deploy-recorded-function.mjs';
import {verifyOverlay, verifyRecordedWorkUpdates} from './verify-work-updates-v173.mjs';
const root='cos-operations-pages/';
const serve=root+'serve.ts', imports=root+'deno.json', extra=root+'unitWorkUpdates.ts';
const before='const enabled=false;',after='const enabled=true;',parser=Buffer.from('export const demo = 1;');
const metadata={slug:'cos-operations-pages',status:'ACTIVE',version:173,ezbr_sha256:'abc',verify_jwt:false,import_map:true,
  entrypoint_path:'/synthetic/'+serve,import_map_path:'/synthetic/'+imports};
const files=[{name:serve,content:before},{name:imports,content:'{}'}];
const manifest={live:{status:'ACTIVE',version:173,ezbr_sha256:'abc'},base:{[serve]:sha256(before),[imports]:sha256('{}')},
  after:{[serve]:sha256(after),[imports]:sha256('{}'),[extra]:sha256(parser)},
  edits:[{needle:before,replacement:after}]};
function run(fetcher) {
  return verifyRecordedWorkUpdates({token:'synthetic-not-a-token',parserBytes:parser,fetcher,spec:manifest});
}

test('read-only overlay returns counts; neither bundle nor credentials appear in result',async()=>{
  const sent=[];
  const r=await run(async function(url,init){
    sent.push({url,method:init.method,redirect:init.redirect,auth:init.headers.Authorization});
    return Response.json(url.endsWith('/body')?{files}:metadata);
  });
  assert.deepEqual(r,{version:173,originalFiles:2,candidateFiles:3});
  assert.equal(sent.length,3);
  assert.deepEqual(sent.map(x=>x.method),['GET','GET','GET']);
  assert.equal(sent[0].url,sent[2].url);
  assert.equal(sent[1].url,sent[0].url+'/body');
  for (const read of sent) {
    assert.match(read.url,/^https:\/\/api\.supabase\.com\/v1\/projects\/[^/]+\/functions\/cos-operations-pages(?:\/body)?$/);
    assert.equal(read.redirect,'error');
    assert.equal(read.auth,'Bearer synthetic-not-a-token');
  }
});

test('rejects drift before and after body fetch, including altered auth or live config',async()=>{
 let n=0;
 await assert.rejects(run(async()=>{n++;return Response.json({...metadata,verify_jwt:true});}),/metadata_drift/);
 assert.equal(n,1);
 n=0;
 await assert.rejects(run(async url=>{n++;return Response.json(url.endsWith('/body')?{files}:{...metadata,version:n===3?174:173});}),/metadata_drift/);
 assert.equal(n,3);
});

test('rejects corrupted, missing, duplicate, surprising, and escaping file paths',()=>{
  for(const f of [[],[files[0],files[0]], [{...files[0],name:'../serve.ts'},files[1]],
   [{...files[0],name:'another/serve.ts'},files[1]]])
     assert.throws(()=>verifyOverlay(f,parser,manifest),/recorded_file_/);
  assert.throws(()=>verifyOverlay([{...files[0],content:after},files[1]],parser,manifest),/recorded_file_hash/);
  assert.throws(()=>verifyOverlay(files,Buffer.from('bogus'),manifest),/parser_hash/);
});

test('single exact anchor and candidate hash must match',()=>{
 assert.throws(()=>verifyOverlay(files,parser,{...manifest,edits:[{needle:'missing anchor',replacement:'bad'}]}),/overlay_anchor/);
 const repeated=before+before;
 assert.throws(()=>verifyOverlay([{...files[0],content:repeated},files[1]],parser,
  {...manifest,base:{...manifest.base,[serve]:sha256(repeated)}}),/overlay_anchor/);
 assert.throws(()=>verifyOverlay(files,parser,{...manifest,after:{...manifest.after,[serve]:sha256('bad')}}),/candidate_file_hash/);
});

test('accepts checked multipart filenames without returning file bytes',async()=>{
  const multipart='--safe-boundary\r\nContent-Disposition: form-data; name="files"; filename="serve.ts"\r\n\r\n'+before+'\r\n--safe-boundary\r\nContent-Disposition: form-data; name="files"; filename="'+imports+'"\r\n\r\n{}\r\n--safe-boundary--\r\n';
  assert.deepEqual(await run(async url=>url.endsWith('/body')?
    new Response(multipart,{headers:{'Content-Type':'multipart/form-data; boundary=safe-boundary'}}):Response.json(metadata)),
    {version:173,originalFiles:2,candidateFiles:3});
});

test('fails closed on failed response, oversized streams, and missing token',async()=>{
  await assert.rejects(run(async()=>new Response('do not echo this text',{status:403})),{message:'COS_WORK_UPDATE_PREFLIGHT:read_unavailable'});
  await assert.rejects(run(async()=>new Response(new Uint8Array(8*1024*1024+1))),/read_size/);
  let reads=0;
  await assert.rejects(verifyRecordedWorkUpdates({token:'',parserBytes:parser,fetcher:async()=>{reads++;},spec:manifest}),/missing_read_token/);
  assert.equal(reads,0);
});
