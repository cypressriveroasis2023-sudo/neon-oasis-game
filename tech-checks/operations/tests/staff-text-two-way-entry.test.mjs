import test from 'node:test';import assert from 'node:assert/strict';
test('staff sending holds until signed reply-content access is proven; exact code and recipient use v2 claim',async()=>{
 const savedFetch=globalThis.fetch,savedDeno=globalThis.Deno,RealDate=globalThis.Date;let handler,calls=[],enabled='false',proven=false,wordless=false;
 const U='abcdef12-3456-4000-8000-000000000001',office='+12815177600',phone='+17135550123',vars={SUPABASE_URL:'https://mock-supabase.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service',SUPABASE_ANON_KEY:'synthetic-anon',DIALPAD_API_KEY:'synthetic-key'};
 globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:['2026-12-26T16:00:00Z']))}};
 globalThis.Deno={env:{get:k=>k==='COS_STAFF_REPLIES_ENABLED'?enabled:vars[k]},serve:h=>{handler=h}};
 const json=x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
 globalThis.fetch=async(url,opts={})=>{const u=new URL(url),name=u.pathname.split('/').at(-1),body=opts.body?JSON.parse(opts.body):null;calls.push({name,body});if(u.origin===vars.SUPABASE_URL){switch(name){case'user':return json({id:U});case'cos_staff_text_owner_v1':return json(true);case'cos_staff_text_setup_v1':return json({recipients:[{key:'sample',name:'Synthetic Tech',last4:'0123'}],recent:[]});case'cos_staff_text_target_v1':return json(phone);case'cos_text_reply_settings_v1':return json({enabled:true,proven_at:proven?'2026-12-26T15:00:00Z':null});case'cos_staff_reply_status_v1':return json({proven_at:null,wordless_at:wordless?'2026-12-26T15:30:00Z':null});case'cos_staff_text_claim_v2':return json('new');case'cos_staff_text_finish_v1':return json(true);case'cos_staff_reply_inbox_v1':return json({replies:[]});case'cos_staff_reply_handled_v1':return json(true);default:assert.fail('unexpected RPC '+name)}}
 assert.equal(u.origin,'https://dialpad.com');if(name==='numbers')return json({items:[{number:office,target_type:'office'}]});if(name==='sms')return json({});assert.fail('unexpected external request '+name)};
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
 }finally{globalThis.fetch=savedFetch;globalThis.Deno=savedDeno;globalThis.Date=RealDate}
});
