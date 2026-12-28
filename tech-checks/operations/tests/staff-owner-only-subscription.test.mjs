import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
const office='+12815177600',owner='+17135550123',other='+17135550124',secret='only-synthetic-provider-key',actor='10000000-0000-4000-8000-000000000001';
const vars={SUPABASE_URL:'https://mock-supabase.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service',SUPABASE_ANON_KEY:'synthetic-anon',DIALPAD_API_KEY:'synthetic-key',COS_STAFF_REPLIES_ENABLED:'true',COS_STAFF_INTAKE_ENABLED:'true',COS_STAFF_OWNER_TEST_ENABLED:'true'};
const payload={id:'synthetic-event-1',direction:'inbound',from_number:owner,to_number:office,text:'DONE'};
function sign(p,k=secret){const h=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),b=Buffer.from(JSON.stringify(p)).toString('base64url');return h+'.'+b+'.'+createHmac('sha256',k).update(h+'.'+b).digest('base64url')}
const data=x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
test('actual signed inbound and setup route: fresh exact owner-only subscription and no customer processing',async()=>{
 const priorFetch=globalThis.fetch,priorDeno=globalThis.Deno;
 let handler,events=[],settings={enabled:false,webhook_id:null,subscription_id:null},claim='new_request',enrolled=true,target=true,hooks=[],providerDiscovery=true,dbPilot=false,listEnvelope=null,providerStatus=403;
 globalThis.Deno={env:{get:k=>vars[k]},serve:h=>{handler=h}};
 globalThis.fetch=async(url,opts={})=>{
  const u=new URL(url),name=u.pathname.split('/').at(-1),body=opts.body?JSON.parse(opts.body):null;
  events.push({origin:u.origin,name,path:u.pathname,method:opts.method||'GET',body});
  if(u.origin==='https://dialpad.com'){
   if(u.pathname==='/api/v2/numbers')return data({items:target?[{number:office,target_type:'office',target_id:'123'}]:[],cursor:null});
   if(u.pathname==='/api/v2/webhooks'&&opts.method==='GET')return providerDiscovery?data(listEnvelope??{items:hooks,cursor:null}):new Response('private provider details',{status:providerStatus});
   if(u.pathname==='/api/v2/webhooks'&&opts.method==='POST')return data({id:91});
   if(u.pathname==='/api/v2/subscriptions/sms'&&opts.method==='POST')return data({id:92});
   assert.fail('unexpected provider path '+u.pathname);
  }
  assert.equal(u.origin,vars.SUPABASE_URL);
  if(u.pathname==='/auth/v1/user')return data({id:actor});
  if(u.pathname==='/rest/v1/profiles')return data([{user_id:actor,full_name:'Fixture Owner',role:'owner',active:true,archived_at:null}]);
  switch(name){
   case'cos_staff_owner_pilot_config_v1':return data(dbPilot);
   case'cos_text_reply_secret_v1':return data(secret);
   case'cos_text_reply_settings_v1':return data(settings);
   case'cos_text_test_number_v1':return data(owner);
   case'cos_staff_owner_test_ready_v1':return data(enrolled);
   case'cos_staff_reply_claim_v2':return data(claim);
   case'cos_text_reply_settings_set_v1':settings={enabled:body.p_enabled,webhook_id:body.p_webhook,subscription_id:body.p_subscription,on_by:body.p_name};return data({ok:true});
   case'cos_text_replies_v1':return data({enabled:settings.enabled});
   case'cos_text_reply_claim_v1':assert.fail('customer reply path must never run during owner pilot');
   default:assert.fail('unexpected RPC '+name);
  }
 };
 try{
  await import('../../supabase/functions/cos-text-blast/index.ts');assert.equal(typeof handler,'function');
  const request=() => new Request(vars.SUPABASE_URL+'/functions/v1/cos-text-blast',{method:'POST',headers:{Authorization:'Bearer synthetic'},body:JSON.stringify({action:'replies_on'})});
  const inbound=(event,key=secret)=>new Request(vars.SUPABASE_URL+'/functions/v1/cos-text-blast/inbound',{method:'POST',body:sign(event,key)});
  const providerWrites=()=>events.filter(e=>e.origin==='https://dialpad.com'&&e.method!=='GET');
  // Fail closed if existing state, exact enrolled owner, provider scope or duplicate discovery is not proved.
  settings={enabled:true,webhook_id:'existing',subscription_id:'existing'};assert.equal((await handler(request())).status,409);assert.equal(providerWrites().length,0);
  settings={enabled:false,webhook_id:null,subscription_id:null};enrolled=false;events=[];assert.equal((await handler(request())).status,409);assert.equal(providerWrites().length,0);
  enrolled=true;target=false;events=[];assert.equal((await handler(request())).status,409);assert.equal(providerWrites().length,0);
  target=true;hooks=[{hook_url:vars.SUPABASE_URL+'/functions/v1/cos-text-blast/inbound'}];events=[];let failure=await handler(request());assert.equal(failure.status,409);assert.match((await failure.json()).error,/existing exact COS callback/i);assert.equal(providerWrites().length,0);
  hooks=[];providerDiscovery=false;events=[];failure=await handler(request());assert.equal(failure.status,409);let diagnostic=(await failure.json()).error;assert.match(diagnostic,/HTTP 403/);assert.doesNotMatch(diagnostic,/private provider details/);assert.equal(providerWrites().length,0);
  providerDiscovery=true;listEnvelope={items:[]};events=[];failure=await handler(request());assert.equal(failure.status,409);assert.match((await failure.json()).error,/pagination terminator/);assert.equal(providerWrites().length,0);
  listEnvelope={items:[{hook_url:null,signature:{secret:'sensitive-fixture'}}],cursor:null};events=[];failure=await handler(request());assert.equal(failure.status,409);diagnostic=(await failure.json()).error;assert.match(diagnostic,/unidentifiable callback/);assert.doesNotMatch(diagnostic,/sensitive-fixture/);assert.equal(providerWrites().length,0);
  listEnvelope={items:[],cursor:'same-private-cursor'};events=[];failure=await handler(request());assert.equal(failure.status,409);diagnostic=(await failure.json()).error;assert.match(diagnostic,/repeated a pagination cursor/);assert.doesNotMatch(diagnostic,/same-private-cursor/);assert.equal(providerWrites().length,0);
  listEnvelope=null;events=[];assert.equal((await handler(request())).status,200);assert.equal(providerWrites().length,2);
  const sub=providerWrites().find(e=>e.path.endsWith('/subscriptions/sms'));assert.equal(sub.body.direction,'inbound');assert.equal(sub.body.target_type,'office');assert.equal(sub.body.target_id,123);assert.match(settings.on_by,/^COS OWNER-ONLY PILOT: /);
  assert.equal((await handler(inbound(payload,'wrong-secret'))).status,401);
  events=[];assert.equal((await handler(inbound({...payload,from_number:other,text:'1'}))).status,200);assert.equal(events.some(e=>e.name.includes('claim')),false);
  events=[];assert.equal((await handler(inbound(payload))).status,200);assert.equal(events.filter(e=>e.name==='cos_staff_reply_claim_v2').length,1);
  events=[];claim='not_staff';assert.equal((await handler(inbound(payload))).status,503);assert.equal(events.some(e=>e.name==='cos_text_reply_claim_v1'),false);
  events=[];vars.COS_STAFF_OWNER_TEST_ENABLED='false';assert.equal((await handler(inbound({...payload,from_number:other}))).status,503);assert.equal(events.some(e=>e.name.includes('claim')),false);events=[];assert.equal((await handler(request())).status,409);assert.equal(providerWrites().length,0);vars.COS_STAFF_OWNER_TEST_ENABLED='true';
  events=[];vars.COS_STAFF_INTAKE_ENABLED='false';assert.equal((await handler(inbound(payload))).status,503);assert.equal(events.some(e=>e.name.includes('claim')),false);
  delete vars.COS_STAFF_INTAKE_ENABLED;delete vars.COS_STAFF_REPLIES_ENABLED;delete vars.COS_STAFF_OWNER_TEST_ENABLED;
  dbPilot=true;claim='new_request';events=[];assert.equal((await handler(inbound(payload))).status,200);assert.equal(events.filter(e=>e.name==='cos_staff_reply_claim_v2').length,1);
  events=[];assert.equal((await handler(inbound({...payload,from_number:other,text:'1'}))).status,200);assert.equal(events.some(e=>e.name.includes('claim')),false);
  dbPilot=false;events=[];assert.equal((await handler(inbound(payload))).status,503);assert.equal(events.some(e=>e.name.includes('claim')),false);
 }finally{globalThis.fetch=priorFetch;globalThis.Deno=priorDeno;}
});
test('owner pilot leaves customer campaign reply claims and advertisements disabled',()=>{
 const source=readFileSync(new URL('../../supabase/functions/cos-text-blast/index.ts',import.meta.url),'utf8');
 assert.match(source,/const replyOn = !!pilotState && !pilotState.active && !pilotConfig\(rs\) && rs\?\.enabled === true/);
 assert.match(source,/if \(replyOn\) await asked/);
});
