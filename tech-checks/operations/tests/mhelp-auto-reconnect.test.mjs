import test from 'node:test';
import assert from 'node:assert/strict';
import {createAutoReconnect} from '../../supabase/functions/cos-mhelp-auto-reconnect/index.ts';
import {createMhelpReconnect} from '../../supabase/functions/cos-operations-pages/mhelpReconnect.ts';
const NATIVE='https://tughscoxralhofrckvxy.supabase.co';
const secret='synthetic-auto-reconnect-secret';
class Required extends Error{}
const reply=(row,status=200)=>new Response(JSON.stringify(row),{status,headers:{'Content-Type':'application/json'}});
function fixture(change={}){
 const events=[];
 const values={SUPABASE_URL:NATIVE,COS_MHELP_CLIENT_ID:secret+'-client',COS_MHELP_CLIENT_SECRET:secret+'-client-secret',COS_MHELP_LOGIN_USERNAME:secret+'-user',COS_MHELP_LOGIN_PASSWORD:secret+'-password',...change.env};
 const handler=createAutoReconnect({
  env:name=>values[name],
  fetch:async(url,init)=>{
   const target=String(url);
   if(target.includes('camera-mhelp-readiness')){events.push({kind:'auth'});return change.auth?change.auth():reply({authenticated:true});}
   events.push({kind:'token',form:Object.fromEntries(new URLSearchParams(init.body))});
   return change.token?change.token():reply({access_token:secret+'-access',refresh_token:secret+'-refresh',token_type:'Bearer',expires_in:86400});
  },
  connected:async()=>{events.push({kind:'connected'});if(change.connected)return change.connected();throw new Required();},
  reconnectRequired:cause=>cause instanceof Required,
  reconnect:change.reconnectPath||{status:async()=>{events.push({kind:'status'});return change.status||{state:'ready',revision:7};},
   reconnect:async(value,reauthorize)=>{events.push({kind:'reconnect',value});await reauthorize();if(change.reconnect)return change.reconnect();return {state:'committed',revision:8};}},
  stillCurrent:change.stillCurrent||(async()=>true),
  gate:async revision=>{events.push({kind:'gate',revision});return change.gate||{allowed:true,attempt:41};},
  record:async(attempt,outcome)=>{events.push({kind:'record',attempt,outcome});return {recorded:true};},
 });
 const call=async(init={})=>{const response=await handler(new Request('https://x.test/functions/v1/cos-mhelp-auto-reconnect',{method:'POST',headers:{'Content-Type':'application/json','x-camera-cron-secret':'cron',...init.headers},body:init.body??'{"action":"auto_reconnect"}'}));const textBody=await response.text();return {status:response.status,text:textBody,body:JSON.parse(textBody)};};
 return {events,call,kinds:()=>events.map(e=>e.kind)};
}
test('connected: does nothing and never contacts the mHelpDesk sign-in', async()=>{
 const f=fixture({connected:async()=>({accessToken:'x',portalId:'224643'})});
 const r=await f.call();
 assert.deepEqual(r.body,{ok:true,action:'none',state:'connected',loginConfigured:true});
 assert.deepEqual(f.kinds(),['auth','connected']);
 const bare=fixture({connected:async()=>({accessToken:'x',portalId:'224643'}),env:{COS_MHELP_LOGIN_PASSWORD:undefined}});
 assert.deepEqual((await bare.call()).body,{ok:true,action:'none',state:'connected',loginConfigured:false});
});
test('reconnect required: signs in once and saves through the existing reconnect path', async()=>{
 const f=fixture();
 const r=await f.call();
 assert.deepEqual(r.body,{ok:true,action:'reconnected',state:'connected',revision:8});
 assert.deepEqual(f.kinds(),['auth','connected','status','gate','token','reconnect','record']);
 const form=f.events.find(e=>e.kind==='token').form;
 assert.equal(form.grant_type,'password');assert.equal(form.scope,'openid profile offline_access mhdapi');
 assert.equal(form.username,secret+'-user');assert.equal(form.password,secret+'-password');
 const sent=f.events.find(e=>e.kind==='reconnect').value;
 assert.equal(sent.accessToken,secret+'-access');assert.equal(sent.refreshToken,secret+'-refresh');assert.equal(sent.expectedRevision,7);
 assert.match(sent.requestId,/^[0-9a-f-]{36}$/);
 assert.deepEqual(f.events.at(-1),{kind:'record',attempt:41,outcome:'reconnected'});
 assert.ok(!r.text.includes(secret),'no credential in the answer');
});
test('a refused sign-in is recorded as refused and nothing is saved', async()=>{
 const f=fixture({token:()=>reply({error:'invalid_grant',error_description:secret+'-provider-text'},400)});
 const r=await f.call();
 assert.deepEqual(r.body,{ok:false,action:'sign_in',state:'reconnect_required',reason:'sign_in_refused',oauthError:'invalid_grant'});
 assert.ok(!f.kinds().includes('reconnect'));
 assert.deepEqual(f.events.at(-1),{kind:'record',attempt:41,outcome:'sign_in_refused'});
 assert.ok(!r.text.includes(secret));
});
test('a passing mHelpDesk fault is not counted as a refused sign-in', async()=>{
 for(const token of [()=>reply({error:'server_error'},500),()=>{throw Error(secret);},()=>reply({access_token:secret+'-access'}),()=>new Response('not json',{status:200})]){
  const f=fixture({token});const r=await f.call();
  assert.equal(r.body.reason,'sign_in_unavailable');assert.equal(f.events.at(-1).outcome,'sign_in_unavailable');assert.ok(!f.kinds().includes('reconnect'));assert.ok(!r.text.includes(secret));
 }
});
test('the limiter is asked before any sign-in, and a closed limiter means no sign-in', async()=>{
 const f=fixture({gate:{allowed:false,reason:'refused_recently'}});
 const r=await f.call();
 assert.deepEqual(r.body,{ok:false,action:'waiting',state:'reconnect_required',reason:'refused_recently'});
 assert.deepEqual(f.kinds(),['auth','connected','status','gate']);
});
test('no saved user name or password: no limiter attempt and no sign-in', async()=>{
 for(const env of [{COS_MHELP_LOGIN_USERNAME:undefined},{COS_MHELP_LOGIN_PASSWORD:''}]){
  const f=fixture({env});const r=await f.call();
  assert.equal(r.body.reason,'login_not_configured');assert.deepEqual(f.kinds(),['auth','connected']);
 }
});
test('an unknown connection state never triggers a sign-in', async()=>{
 const f=fixture({connected:async()=>{throw Error('store down');}});
 const r=await f.call();
 assert.equal(r.status,503);assert.equal(r.body.reason,'connection_state_unavailable');assert.deepEqual(f.kinds(),['auth','connected']);
});
test('a reconnect already in progress, or one that does not commit, is not reported as connected', async()=>{
 let f=fixture({status:{state:'pending',revision:7}});let r=await f.call();
 assert.equal(r.body.reason,'reconnect_already_running');assert.ok(!f.kinds().includes('token'));
 f=fixture({reconnect:()=>({state:'ready',revision:7})});r=await f.call();
 assert.equal(r.body.reason,'reconnect_unconfirmed');assert.equal(f.events.at(-1).outcome,'reconnect_unconfirmed');
 f=fixture({reconnect:()=>{throw Object.assign(Error(secret),{status:409});}});r=await f.call();
 assert.equal(r.body.reason,'reconnect_already_running');assert.equal(f.events.at(-1).outcome,'reconnect_failed');assert.ok(!r.text.includes(secret));
});
test('a stale attempt gets a 403 and the reconnect path saves nothing', async()=>{
 for(const stillCurrent of [async()=>false, async()=>{throw Error(secret);}]){
  const writes=[];
  const path=createMhelpReconnect({
   getConfig:()=>({clientId:secret+'-client',clientSecret:secret+'-client-secret',portalId:'224643'}),
   fetch:async()=>{throw Error('reconnect must not call out');},
   session:async body=>{writes.push(String(body.p_action));return {};},
  });
  const f=fixture({stillCurrent,reconnectPath:{status:async()=>({state:'ready',revision:7}),reconnect:path.reconnect}});
  const r=await f.call();
  assert.equal(r.status,403);
  assert.equal(r.body.reason,'attempt_not_current');
  assert.deepEqual(writes,[]);
  assert.equal(f.events.at(-1).outcome,'reconnect_failed');
  assert.ok(!r.text.includes(secret));
  assert.ok(!r.text.includes('Owner'));
 }
});
test('only the scheduled caller with the cron secret and the exact request may run it', async()=>{
 let f=fixture({auth:()=>reply({authenticated:false})});assert.equal((await f.call()).status,403);assert.deepEqual(f.kinds(),['auth']);
 f=fixture();assert.equal((await f.call({headers:{'x-camera-cron-secret':''}})).status,403);assert.deepEqual(f.kinds(),[]);
 f=fixture();assert.equal((await f.call({body:'{"action":"auto_reconnect","extra":1}'})).status,400);assert.deepEqual(f.kinds(),['auth']);
 f=fixture({env:{SUPABASE_URL:'https://other.supabase.co'}});assert.equal((await f.call()).status,503);assert.deepEqual(f.kinds(),[]);
});
