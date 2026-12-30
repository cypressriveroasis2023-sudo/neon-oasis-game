import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const source=read('../../supabase/functions/cos-camera-wall/wepAuthorization.ts');
const index=read('../../supabase/functions/cos-camera-wall/index.ts');
const load=(s,deps,globals={})=>{
  const result=ts.transpileModule(s,{reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
  assert.equal((result.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
  const o={exports:{}};
  new Function('exports','require','module',...Object.keys(globals),result.outputText)(o.exports,deps,o,...Object.values(globals));
  return o.exports;
};
const helper=load(source,()=>{throw Error('Unexpected helper import')});
const {WEP_SECRET_NAMES,wepAuthorizationParts,wepConfigurationPresence}=helper;
test('WEP preparation uses vendor documented SHA-256 and Unix seconds with no runtime dependency',async()=>{
  const timestampSeconds=1700000000;
  const input={nonce:'synthetic-test-nonce',key:'synthetic-key-only',integrationId:'synthetic-integration',timestampSeconds};
  const expected=createHash('sha256').update(String(timestampSeconds)+input.key,'utf8').digest('hex');
  const result=await wepAuthorizationParts(input);
  assert.deepEqual(result,{nonce:input.nonce,timestamp:String(timestampSeconds),hex:expected,integrationId:input.integrationId});
  assert.equal('key' in result,false);
  const omitted=await wepAuthorizationParts({nonce:input.nonce,key:input.key,timestampSeconds});
  assert.deepEqual(omitted,{nonce:input.nonce,timestamp:String(timestampSeconds),hex:expected});
  assert.notEqual((await wepAuthorizationParts({...input,timestampSeconds:timestampSeconds+1})).hex,expected);
});
test('WEP configuration presence returns only safe booleans and missing credentials remain fail closed',async()=>{
  const names=WEP_SECRET_NAMES;
  const env={[names.nonce]:'synthetic-nonce',[names.key]:'synthetic-key'};
  assert.deepEqual(wepConfigurationPresence(name=>env[name]),{configured:true,noncePresent:true,keyPresent:true,integrationIdPresent:false});
  assert.deepEqual(wepConfigurationPresence(()=>undefined),{configured:false,noncePresent:false,keyPresent:false,integrationIdPresent:false});
  assert.deepEqual(wepConfigurationPresence(name=>name===names.nonce?'synthetic-nonce':undefined),{configured:false,noncePresent:true,keyPresent:false,integrationIdPresent:false});
  for(const input of [{nonce:'',key:'test-key'},{nonce:'bad:field',key:'test-key'},{nonce:'valid',key:' '},{nonce:'valid',key:'test-key',timestampSeconds:NaN},{nonce:'valid',key:'test-key',integrationId:'bad:field'}]){
    await assert.rejects(wepAuthorizationParts(input),{message:'Invalid WEP authorization configuration.'});
  }
});

test('actual camera-wall status action respects existing Owner/IT authentication, never sends field traffic or returns secrets',async()=>{
  const names=WEP_SECRET_NAMES,id='11111111-1111-1111-1111-111111111111';
  const env={SUPABASE_URL:'https://synthetic.example',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service-role',SUPABASE_ANON_KEY:'synthetic-anon',[names.nonce]:'synthetic-secret-nonce',[names.key]:'synthetic-secret-key'};
  let served,role='owner',active=true,failEnv=false,secretReads=0,authCalls=[],rpcCalls=[];
  const Deno={env:{get:key=>{
    if(Object.values(names).includes(key)){secretReads++;if(failEnv)throw Error('sensitive internal error');}
    return env[key];
  }},serve:handler=>served=handler};
  const fetch=async (url)=>{
    authCalls.push(String(url));
    if(String(url)==='https://synthetic.example/auth/v1/user')return Response.json({id});
    if(String(url).startsWith('https://synthetic.example/rest/v1/profiles?'))return Response.json([{user_id:id,role,active,archived_at:null}]);
    throw Error('Unexpected network/field I/O');
  };
  const db={rpc:async(name)=>{
    rpcCalls.push(name);
    if(name==='verify_camera_health_cron_secret')return {data:true};
    throw Error('Unexpected database RPC');
  }};
  load(index,name=>name.includes('wepAuthorization')?helper:name.startsWith('npm:')?{createClient:()=>db}:{},{Deno,fetch});
  const request=async headers=>served(new Request('https://synthetic.example/functions/v1/cos-camera-wall',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify({action:'wep_status'})}));
  const absent=await request({});assert.equal(absent.status,401);assert.equal(secretReads,0);
  role='service';const denied=await request({Authorization:'Bearer synthetic-session'});assert.equal(denied.status,403);assert.equal(secretReads,0);
  role='owner';active=false;assert.equal((await request({Authorization:'Bearer synthetic-session'})).status,403);assert.equal(secretReads,0);active=true;
  const cron=await request({'x-camera-cron-secret':'synthetic-cron'});assert.equal(cron.status,403);assert.equal(secretReads,0);
  assert.deepEqual(rpcCalls,['verify_camera_health_cron_secret']);
  const owner=await request({Authorization:'Bearer synthetic-session'});assert.equal(owner.status,200);
  const receipt=await owner.json();
  assert.deepEqual(receipt,{ok:true,configured:true,noncePresent:true,keyPresent:true,integrationIdPresent:false,authenticationVerified:false,channelInventoryVerified:false,liveVideoVerified:false,recordedPlaybackVerified:false,pilotEnabled:false,scope:'Configuration presence only; partner reference and exact trusted pilot endpoint required.'});
  assert.equal(JSON.stringify(receipt).includes('synthetic-secret'),false);
  role='it';assert.equal((await request({Authorization:'Bearer synthetic-session'})).status,200);
  failEnv=true;const failure=await request({Authorization:'Bearer synthetic-session'});assert.equal(failure.status,503);assert.deepEqual(await failure.json(),{error:'Avigilon WEP configuration status is unavailable.'});
  assert.ok(authCalls.every(url=>url.startsWith('https://synthetic.example/auth/v1/user')||url.startsWith('https://synthetic.example/rest/v1/profiles?')));
  assert.deepEqual(rpcCalls,['verify_camera_health_cron_secret']);
});
