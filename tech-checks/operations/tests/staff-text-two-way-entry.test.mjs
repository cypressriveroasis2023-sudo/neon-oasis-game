import test from 'node:test';import assert from 'node:assert/strict';
test('staff sending holds until signed reply-content access is proven; exact code and recipient use v2 claim',async()=>{
 const savedFetch=globalThis.fetch,savedDeno=globalThis.Deno,RealDate=globalThis.Date;let handler,dbPilot=false,calls=[],enabled='false',intake='false',testMode='false',ownerTest=false,proven=false,wordless=false,staffProof=false,pilotMarker=false;
 const U='abcdef12-3456-4000-8000-000000000001',office='+12815177600',phone='+17135550123',vars={SUPABASE_URL:'https://mock-supabase.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service',SUPABASE_ANON_KEY:'synthetic-anon',DIALPAD_API_KEY:'synthetic-key'};
 globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:['2026-12-26T16:00:00Z']))}};
 globalThis.Deno={env:{get:k=>k==='COS_STAFF_REPLIES_ENABLED'?enabled:k==='COS_STAFF_INTAKE_ENABLED'?intake:k==='COS_STAFF_OWNER_TEST_ENABLED'?testMode:vars[k]},serve:h=>{handler=h}};
 const json=x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
 globalThis.fetch=async(url,opts={})=>{const u=new URL(url),name=u.pathname.split('/').at(-1),body=opts.body?JSON.parse(opts.body):null;calls.push({name,body});if(u.origin===vars.SUPABASE_URL){switch(name){case'user':return json({id:U});case'cos_staff_owner_pilot_config_v1':return json(dbPilot);case'cos_staff_text_owner_v1':return json(true);case'cos_staff_text_setup_v3':return json({recipients:[{key:'sample',name:'Synthetic Tech',last4:'0123',enrolled:true}],recent:[]});case'cos_staff_text_target_v1':case'cos_text_test_number_v1':return json(phone);case'cos_staff_owner_test_ready_v1':return json(ownerTest);case'cos_text_reply_settings_v1':return json({enabled:true,on_at:'2026-12-26T14:00:00Z',on_by:pilotMarker?'COS OWNER-ONLY PILOT: Fixture Owner':'Fixture Owner',proven_at:proven?'2026-12-26T15:00:00Z':null});case'cos_staff_reply_status_v1':return json({proven_at:staffProof?'2026-12-26T15:20:00Z':null,wordless_at:wordless?'2026-12-26T15:30:00Z':null});case'cos_staff_text_claim_v2':case'cos_staff_text_claim_v3':case'cos_staff_text_claim_v4':case'cos_staff_owner_test_claim_v1':return json('new');case'cos_staff_enroll_v1':return json(true);case'cos_staff_text_finish_v1':case'cos_staff_text_finish_v2':return json(true);case'cos_staff_reply_inbox_v2':return json({replies:[]});case'cos_staff_reply_handled_v1':case'cos_staff_reply_handled_v2':case'cos_staff_case_review_v1':return json(true);default:assert.fail('unexpected RPC '+name)}}
 assert.equal(u.origin,'https://dialpad.com');if(name==='numbers')return json({items:[{number:office,target_type:'office'}]});if(name==='sms')return json({message_id:'synthetic-receipt'});assert.fail('unexpected external request '+name)};
 try{
  await import('../../supabase/functions/cos-staff-text/index.ts');assert.equal(typeof handler,'function');
  const req=b=>new Request(vars.SUPABASE_URL+'/functions/v1/cos-staff-text',{method:'POST',headers:{Authorization:'Bearer synthetic','Content-Type':'application/json'},body:JSON.stringify(b)});
  const ask={action:'send',staff:'sample',kind:'swap',reference:'23456',need:'Add plate photos',request:U};
  for(const mode of ['disabled','unproven','wordless']){enabled=mode==='disabled'?'false':'true';proven=mode==='wordless';wordless=mode==='wordless';calls=[];assert.equal((await (await handler(req(ask))).json()).result.state,'failed');assert.equal(calls.some(c=>c.name==='sms'||c.name==='cos_staff_text_claim_v2'),false)}
  enabled='true';proven=true;wordless=false;calls=[];
  assert.equal((await(await handler(req({action:'setup'}))).json()).ready,true);
  assert.equal((await(await handler(req(ask))).json()).result.state,'sent');
  const sms=calls.find(c=>c.name==='sms').body;assert.deepEqual(sms.to_numbers,[phone]);assert.equal(sms.from_number,office);assert.match(sms.text,/COS-R-ABCDEF123456/);assert.equal(calls.filter(c=>c.name==='cos_staff_text_claim_v2').length,1);
  assert.deepEqual((await(await handler(req({action:'inbox'}))).json()).replies,[]);
  assert.equal((await(await handler(req({action:'handled',event:'synthetic-event'}))).json()).handled,true);
  intake='true';proven=false;staffProof=true;calls=[];
  const ready=await(await handler(req({action:'setup'}))).json();assert.equal(ready.intakeReady,true);
  calls=[];assert.equal((await handler(req({action:'enroll',staff:'sample',phone:'+17135550199'}))).status,400);
  assert.equal(calls.some(c=>c.name==='cos_staff_enroll_v1'||c.name==='sms'),false);
  calls=[];assert.equal((await(await handler(req({action:'enroll',staff:'sample'}))).json()).enrolled,true);
  const enrolled=calls.find(c=>c.name==='cos_staff_enroll_v1').body;assert.equal(enrolled.p_phone,phone);assert.match(enrolled.p_hash,/^[a-f0-9]{64}$/);assert.equal(calls.some(c=>c.name==='sms'),false);
  calls=[];assert.equal((await(await handler(req(ask))).json()).result.state,'sent');assert.equal(calls.filter(c=>c.name==='cos_staff_text_claim_v4').length,1);assert.equal(calls.filter(c=>c.name==='cos_staff_text_claim_v2').length,0);
  const msg=calls.find(c=>c.name==='sms').body.text;assert.ok(msg.startsWith('Cameras Onsite Support Contact:'));assert.equal(calls.find(c=>c.name==='cos_staff_text_claim_v4').body.p_message,msg);const f=calls.find(c=>c.name==='cos_staff_text_finish_v2').body;assert.equal(f.p_http,200);assert.equal(f.p_provider_id,'synthetic-receipt');
  calls=[];assert.equal((await(await handler(req({action:'review_case',request:U,event:'synthetic-event',status:'blocked',kind:'po',reference:'PO123',note:'Awaiting vendor quote'}))).json()).saved,true);assert.equal(calls.some(c=>c.name==='sms'),false);assert.equal(calls.find(c=>c.name==='cos_staff_case_review_v1').body.p_ref,'PO123');
  calls=[];assert.equal((await handler(req({action:'test_welcome',request:U}))).status,403);assert.equal(calls.some(c=>c.name==='sms'),false);
  testMode='true';ownerTest=false;calls=[];assert.equal((await handler(req(ask))).status,409);assert.equal(calls.some(c=>c.name==='sms'),false);
  calls=[];assert.equal((await(await handler(req({action:'test_welcome',request:U}))).json()).result.state,'failed');assert.equal(calls.some(c=>c.name==='sms'),false);
  ownerTest=true;calls=[];assert.equal((await(await handler(req({action:'setup'}))).json()).testReady,false);assert.equal((await(await handler(req({action:'test_welcome',request:U}))).json()).result.state,'failed');assert.equal(calls.some(c=>c.name==='sms'),false);
  pilotMarker=true;calls=[];const t=await(await handler(req({action:'setup'}))).json();assert.equal(t.testReady,true);assert.equal(t.ready,false);assert.equal(t.intakeReady,false);
  calls=[];assert.equal((await(await handler(req({action:'test_welcome',request:U}))).json()).result.state,'sent');const w=calls.find(c=>c.name==='sms').body;assert.deepEqual(w.to_numbers,[phone]);assert.match(w.text,/^Cameras Onsite Support Contact: TEST ONLY\./);assert.match(w.text,/reply DONE/);assert.match(w.text,/No real job, PO or purchase/);assert.equal(calls.find(c=>c.name==='cos_staff_owner_test_claim_v1').body.p_message,w.text);assert.equal(calls.filter(c=>c.name==='sms').length,1);
  testMode=undefined;enabled=undefined;intake=undefined;dbPilot=true;calls=[];
  const dbTest=await(await handler(req({action:'setup'}))).json();assert.equal(dbTest.testMode,true);assert.equal(dbTest.testReady,true);assert.equal(dbTest.ready,false);assert.equal(dbTest.intakeReady,false);
  calls=[];assert.equal((await handler(req({action:'enroll',staff:'sample'}))).status,409);assert.equal(calls.some(c=>c.name==='cos_staff_enroll_v1'),false);
  calls=[];assert.equal((await handler(req(ask))).status,409);assert.equal(calls.some(c=>c.name==='sms'),false);
  dbPilot=false;calls=[];assert.equal((await handler(req({action:'test_welcome',request:U}))).status,403);assert.equal(calls.some(c=>c.name==='sms'),false);
  testMode='false';calls=[];assert.equal((await(await handler(req({action:'setup'}))).json()).ready,false);assert.equal((await(await handler(req(ask))).json()).result.state,'failed');assert.equal(calls.some(c=>c.name==='sms'),false);


 }finally{globalThis.fetch=savedFetch;globalThis.Deno=savedDeno;globalThis.Date=RealDate}
});
