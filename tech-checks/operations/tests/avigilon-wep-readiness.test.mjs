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
const pilotSource=read('../../supabase/functions/cos-camera-wall/wepPilot.ts');
const pilot=load(pilotSource,()=>{throw Error('Unexpected pilot import')});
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
  assert.deepEqual(wepConfigurationPresence(name=>env[name]),{configured:true,noncePresent:true,keyPresent:true,nonceClean:true,keyClean:true,integrationIdPresent:false});
  assert.deepEqual(wepConfigurationPresence(()=>undefined),{configured:false,noncePresent:false,keyPresent:false,nonceClean:false,keyClean:false,integrationIdPresent:false});
  assert.deepEqual(wepConfigurationPresence(name=>name===names.nonce?'synthetic-nonce':undefined),{configured:false,noncePresent:true,keyPresent:false,nonceClean:true,keyClean:false,integrationIdPresent:false});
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
  assert.deepEqual(receipt,{ok:true,configured:true,noncePresent:true,keyPresent:true,nonceClean:true,keyClean:true,integrationIdPresent:false,authenticationVerified:false,channelInventoryVerified:false,liveVideoVerified:false,recordedPlaybackVerified:false,pilotEnabled:false,scope:'Configuration presence only; partner reference and exact trusted pilot endpoint required.'});
  assert.equal(JSON.stringify(receipt).includes('synthetic-secret'),false);
  role='it';assert.equal((await request({Authorization:'Bearer synthetic-session'})).status,200);
  failEnv=true;const failure=await request({Authorization:'Bearer synthetic-session'});assert.equal(failure.status,503);assert.deepEqual(await failure.json(),{error:'Avigilon WEP configuration status is unavailable.'});
  assert.ok(authCalls.every(url=>url.startsWith('https://synthetic.example/auth/v1/user')||url.startsWith('https://synthetic.example/rest/v1/profiles?')));
  assert.deepEqual(rpcCalls,['verify_camera_health_cron_secret']);
});

test('WEP exact target boundary rejects caller addresses, stale evidence and identity drift',async()=>{
 const {parseWepPilotKey,resolveWepTarget,wepPreflightReceipt,publicIpv4}=pilot,now=Date.now();
 const key=parseWepPilotKey({product_id:'1234',camera_device_id:10,connection_revision:1,host:'127.0.0.1'});
 assert.deepEqual(key,{productId:'1234',deviceId:10,revision:1});
 assert.equal(parseWepPilotKey({product_id:'1234',camera_device_id:10,connection_revision:-1}),null);
 assert.equal(parseWepPilotKey({product_id:'1234',camera_device_id:'10',connection_revision:1}),null);
 assert.equal(parseWepPilotKey({product_id:'1234;select',camera_device_id:10,connection_revision:1}),null);
 const row={product_id:'1234',device_id:10,revision:1,unit_key:'SYNTHETIC UNIT',host_ip:'8.8.8.8',endpoint_port:443,endpoint_checked_at:new Date(now-1000).toISOString(),inhand_checked_at:new Date(now-1000).toISOString()};
 const db=rows=>({rpc:async(name,args)=>{assert.equal(name,'cos_av_wep_target_v1');assert.deepEqual(args,{p_product_id:'1234',p_camera_device_id:10,p_connection_revision:1});return {data:rows};}});
 const found=await resolveWepTarget(db([row]),key,now);assert.ok(found);const receipt=wepPreflightReceipt(found);
 assert.equal(receipt.eligible,true);assert.equal(receipt.tlsVerified,false);assert.equal(receipt.authenticationVerified,false);assert.equal(receipt.recordedPlaybackVerified,false);assert.equal(receipt.pilotEnabled,false);
 assert.equal(JSON.stringify(receipt).includes(row.host_ip),false);
 for(const invalid of [['127.0.0.1','169.254.169.254','192.168.1.1','100.64.1.1','8.8.8.8:443','8.8.8.8/path','008.8.8.8','https://8.8.8.8','192.0.2.1','203.0.113.9','224.0.0.1']]){
  for(const host_ip of invalid){assert.equal(publicIpv4(host_ip),false);assert.equal(await resolveWepTarget(db([{...row,host_ip}]),key,now),null);}
 }
 for(const modified of [{product_id:'other'},{device_id:11},{revision:2},{endpoint_port:8443},{endpoint_checked_at:new Date(now-36*60*1000).toISOString()},{inhand_checked_at:new Date(now+1).toISOString()}]){
  assert.equal(await resolveWepTarget(db([{...row,...modified}]),key,now),null);
 }
 assert.equal(await resolveWepTarget(db([row,row]),key,now),null);
 assert.equal(await resolveWepTarget(db([]),key,now),null);
 assert.equal(wepPreflightReceipt(null).eligible,false);
 await assert.rejects(resolveWepTarget({rpc:async()=>({error:'failure'})},key,now),/lookup unavailable/);
});
test('WEP TLS boundary uses HTTPS, no auth, no redirect, bounded landing read and no false video proof',async()=>{
 const key={productId:'1234',deviceId:10,revision:1},at=new Date(Date.now()-1000).toISOString();
 const target=await pilot.resolveWepTarget({rpc:async()=>({data:[{product_id:key.productId,device_id:key.deviceId,revision:key.revision,unit_key:'SYNTHETIC UNIT',host_ip:'8.8.8.8',endpoint_port:443,endpoint_checked_at:at,inhand_checked_at:at}]})},key);
 assert.ok(target);assert.ok(Object.isFrozen(target));
 let calls=0;
 const mock=async(url,init)=>{calls++;assert.equal(String(url),'https://8.8.8.8/');assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.ok(init.signal instanceof AbortSignal);assert.equal(new Headers(init.headers).has('authorization'),false);return new Response('<title>Avigilon Control Center Web Endpoint</title>',{headers:{'content-type':'text/html'}});};
 assert.deepEqual(await pilot.probeWepLanding(target,mock),{tlsVerified:true,wepLandingRecognized:true,reason:'Recognized HTTPS WEP landing page; login and video not verified.'});
 const failure=await pilot.probeWepLanding(target,async()=>{calls++;throw Error('certificate internal diagnostic');});
 assert.deepEqual(failure,{tlsVerified:false,wepLandingRecognized:false,reason:'Trusted HTTPS request failed.'});
 assert.equal((await pilot.probeWepLanding({...target,host:'127.0.0.1'},mock)).tlsVerified,false);
 assert.equal((await pilot.probeWepLanding({...target,inhandCheckedAt:'2020-01-01T00:00:00Z'},mock)).tlsVerified,false);
 assert.equal((await pilot.probeWepLanding({...target},mock)).tlsVerified,false); // unissued clone
 assert.equal(calls,2);
 let canceled=false;
 const large=new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('x'.repeat(17000)));},cancel(){canceled=true;}});
 assert.equal((await pilot.probeWepLanding(target,async()=>new Response(large,{headers:{'content-type':'text/html'}}))).wepLandingRecognized,false);
 assert.equal(canceled,true);
});
test('actual COS preflight route requires Owner/IT and exact identity, returns no target address, performs no TLS or field traffic',async()=>{
 let served,role='owner',rpcCalls=[],authCalls=[];
 const id='11111111-1111-1111-1111-111111111111';
 const env={SUPABASE_URL:'https://synthetic.example',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service-role'};
 const row={product_id:'1234',device_id:10,revision:1,unit_key:'SYNTHETIC UNIT',host_ip:'8.8.8.8',endpoint_port:443,endpoint_checked_at:new Date(Date.now()-1000).toISOString(),inhand_checked_at:new Date(Date.now()-1000).toISOString()};
 const db={rpc:async(name,args)=>{rpcCalls.push({name,args});if(name==='verify_camera_health_cron_secret')return {data:true};assert.equal(name,'cos_av_wep_target_v1');return {data:[row]};}};
 const Deno={env:{get:k=>env[k]},serve:handler=>served=handler};
 const fetch=async url=>{authCalls.push(String(url));if(String(url)==='https://synthetic.example/auth/v1/user')return Response.json({id});if(String(url).startsWith('https://synthetic.example/rest/v1/profiles?'))return Response.json([{user_id:id,role,active:true,archived_at:null}]);throw Error('Unexpected network/field I/O');};
 load(index,name=>name.includes('wepAuthorization')?helper:name.includes('wepPilot')?pilot:name.startsWith('npm:')?{createClient:()=>db}:{},{Deno,fetch});
 const body={action:'wep_preflight',product_id:'1234',camera_device_id:10,connection_revision:1,host:'127.0.0.1'};
 const request=async(headers,payload=body)=>served(new Request('https://synthetic.example/functions/v1/cos-camera-wall',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(payload)}));
 assert.equal((await request({})).status,401);assert.equal(rpcCalls.length,0);
 role='service';assert.equal((await request({Authorization:'Bearer synthetic-session'})).status,403);assert.equal(rpcCalls.length,0);
 role='owner';assert.equal((await request({Authorization:'Bearer synthetic-session'},{action:'wep_preflight',host:'127.0.0.1'})).status,400);assert.equal(rpcCalls.length,0);
 const owner=await request({Authorization:'Bearer synthetic-session'});assert.equal(owner.status,200);const receipt=await owner.json();assert.equal(receipt.eligible,true);assert.equal(receipt.tlsVerified,false);assert.equal(receipt.pilotEnabled,false);assert.equal(JSON.stringify(receipt).includes(row.host_ip),false);
 assert.deepEqual(rpcCalls,[{name:'cos_av_wep_target_v1',args:{p_product_id:'1234',p_camera_device_id:10,p_connection_revision:1}}]);
 assert.equal((await request({'x-camera-cron-secret':'synthetic-cron'})).status,403);assert.equal(rpcCalls.length,2);
 assert.ok(authCalls.every(url=>url.startsWith('https://synthetic.example/auth/v1/user')||url.startsWith('https://synthetic.example/rest/v1/profiles?')));
});

const tlsSource=read('../../supabase/functions/cos-camera-wall/wepTls.ts');
const tls=load(tlsSource,()=>{throw Error('Unexpected TLS import')});
const fakeDer=Buffer.from([0x30,0x82,0x01,0x00,...Array(32).fill(7)]).toString('base64');
const fakePem='-----BEGIN CERTIFICATE-----\n'+fakeDer+'\n-----END CERTIFICATE-----\n';
const fp=createHash('sha256').update(Buffer.from(fakeDer,'base64')).digest('hex');
test('WEP trust reads certificates only, honours the pin and never offers a bypass',async()=>{
  const N=tls.WEP_TRUST_NAMES;
  assert.equal((await tls.wepTrust(()=>undefined)).trust,null);
  assert.equal((await tls.wepTrust(n=>n===N.pem?fakePem+'-----BEGIN PRIVATE KEY-----\nAA==\n-----END PRIVATE KEY-----':undefined)).trust,null);
  assert.equal((await tls.wepTrust(n=>n===N.pem?'-----BEGIN CERTIFICATE-----\n!!!\n-----END CERTIFICATE-----':undefined)).trust,null);
  assert.equal((await tls.wepTrust(n=>({[N.pem]:fakePem,[N.sha256]:'00'.repeat(32)})[n])).trust,null);
  const ok=await tls.wepTrust(n=>({[N.pem]:fakePem,[N.sha256]:fp.toUpperCase().match(/../g).join(':')})[n]);
  assert.deepEqual([...ok.trust.fingerprints],[fp]);
  let seen;const client=tls.wepHttpClient(ok.trust,{createHttpClient:o=>{seen=o;return {c:1};}});
  assert.deepEqual(client,{c:1});assert.deepEqual(Object.keys(seen),['caCerts']);assert.equal(seen.caCerts.length,1);
  assert.equal(tls.wepHttpClient(null,{createHttpClient:()=>({})}),null);
  assert.equal(tls.wepHttpClient(ok.trust,{}),null);
  for(const s of [tlsSource,pilotSource]) assert.doesNotMatch(s,/unsafelyIgnoreCertificateErrors|rejectUnauthorized|NODE_TLS_REJECT|insecure\s*:/i);
});
test('WEP built-in trust is the public COS CA, pinned, and a secret still takes its place',async()=>{
  assert.doesNotMatch(tlsSource,/PRIVATE KEY-----/);
  const pemDer=Buffer.from(tls.COS_WEP_CA_PEM.replace(/-----[^-]+-----|\s/g,''),'base64');
  assert.equal(createHash('sha256').update(pemDer).digest('hex'),tls.COS_WEP_CA_SHA256);
  assert.equal(tls.COS_WEP_CA_SHA256,'7ae4eb90bf4d7085c5b07d6f7e7f71f943d6881d1d42165ea09b5d46c2c49e95');
  const b=await tls.wepTrustOrBuiltIn(()=>undefined);
  assert.deepEqual([...b.trust.fingerprints],[tls.COS_WEP_CA_SHA256]);assert.equal(b.reason,'Built-in COS WEP certificate.');
  const N=tls.WEP_TRUST_NAMES;
  const s=await tls.wepTrustOrBuiltIn(n=>n===N.pem?fakePem:undefined);
  assert.deepEqual([...s.trust.fingerprints],[fp]);
  assert.equal((await tls.wepTrustOrBuiltIn(n=>({[N.pem]:fakePem,[N.sha256]:'00'.repeat(32)})[n])).trust,null);
});
test('WEP trust adds the server-kept COS CA, skips a bad one, never drops the built-in one',async()=>{
  const all=await tls.wepTrustAll(()=>undefined,[fakePem,'-----BEGIN CERTIFICATE-----\n!!!\n-----END CERTIFICATE-----',fakePem]);
  assert.deepEqual([...all.trust.fingerprints],[tls.COS_WEP_CA_SHA256,fp]);assert.equal(all.trust.pems.length,2);
  const none=await tls.wepTrustAll(()=>undefined,[]);assert.deepEqual([...none.trust.fingerprints],[tls.COS_WEP_CA_SHA256]);
});
test('WEP landing probe passes only the pinned client and keeps redirects refused',async()=>{
  let init;const transport=async(_u,i)=>{init=i;throw Error('certificate rejected');};
  // An unissued target is refused before any request; the client is never used without an issued target.
  const r=await pilot.probeWepLanding({productId:'1',deviceId:1,revision:1,unitKey:'X',host:'8.8.8.8',port:443,endpointCheckedAt:new Date().toISOString(),inhandCheckedAt:new Date().toISOString()},transport,{c:1});
  assert.equal(r.tlsVerified,false);assert.equal(init,undefined);
  assert.match(pilotSource,/redirect:'error'/);assert.match(pilotSource,/\.\.\.\(client\?\{client\}:\{\}\)/);
});

test('a pasted label or two values in one secret is not configured, and the value is never echoed',()=>{
  const bad='User Nonce: synthabc User Key: synthdef';
  const r=wepConfigurationPresence(n=>n===WEP_SECRET_NAMES.nonce||n===WEP_SECRET_NAMES.key?bad:undefined);
  assert.equal(r.configured,false);assert.equal(r.nonceClean,false);assert.equal(r.keyClean,false);
  assert.ok(!JSON.stringify(r).includes('synth'));
});
