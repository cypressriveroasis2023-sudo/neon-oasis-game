import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
const office='+12815177600',sender='+17135550123',secret='only-synthetic-webhook-secret';
const event={id:'synthetic-event-1',direction:'inbound',from_number:sender,to_number:office,text:'COS-R-ABCDEF123456 Confirmed plate photos'};
function sign(p,k=secret){const h=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),b=Buffer.from(JSON.stringify(p)).toString('base64url');return h+'.'+b+'.'+createHmac('sha256',k).update(h+'.'+b).digest('base64url')}
test('actual existing signed inbound route isolates staff replies from holiday and customer actions',async()=>{
 const savedFetch=globalThis.fetch,savedDeno=globalThis.Deno;let handler,calls=[],enabled='true',intake='false',claim='threaded';
 const vars={SUPABASE_URL:'https://mock-supabase.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service',SUPABASE_ANON_KEY:'synthetic-anon'};
 globalThis.Deno={env:{get:k=>k==='COS_STAFF_REPLIES_ENABLED'?enabled:k==='COS_STAFF_INTAKE_ENABLED'?intake:vars[k]},serve:h=>{handler=h}};
 const json=x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
 globalThis.fetch=async (url,opts={})=>{const u=new URL(url);assert.equal(u.origin,vars.SUPABASE_URL);const name=u.pathname.split('/').at(-1);calls.push({name,body:opts.body?JSON.parse(opts.body):null});switch(name){case'cos_staff_owner_pilot_config_v1':return json(false);case'cos_text_reply_secret_v1':return json(secret);case'cos_text_reply_settings_v1':return json({enabled:true});case'cos_staff_reply_claim_v1':case'cos_staff_reply_claim_v2':return json(claim);case'cos_text_reply_claim_v1':return json(null);default:assert.fail('unexpected request '+name)}};
 try{
  await import('../../supabase/functions/cos-text-blast/index.ts');assert.equal(typeof handler,'function');
  const req=token=>new Request(vars.SUPABASE_URL+'/functions/v1/cos-text-blast/inbound',{method:'POST',body:token});
  assert.equal((await handler(req(sign(event,'bad-secret')))).status,401);
  assert.equal(calls.some(c=>c.name==='cos_staff_reply_claim_v1'),false);
  calls=[];assert.equal((await handler(req(sign({...event,to_number:'+17135550124'})))).status,200);assert.equal(calls.some(c=>c.name.endsWith('claim_v1')),false);
  calls=[];assert.equal((await handler(req(sign(event)))).status,200);const staff=calls.find(c=>c.name==='cos_staff_reply_claim_v1');
  assert.ok(staff);assert.equal(staff.body.p_event,event.id);assert.equal(staff.body.p_phone,sender);assert.deepEqual(staff.body.p_refs,['ABCDEF123456']);assert.equal(staff.body.p_stop,false);assert.match(staff.body.p_hash,/^[a-f0-9]{64}$/);assert.equal(calls.some(c=>c.name==='cos_text_reply_claim_v1'),false);
  for(const state of ['duplicate','ambiguous','unthreaded','wordless','stop_requested','cap']){calls=[];claim=state;assert.equal((await handler(req(sign(event)))).status,200);assert.equal(calls.some(c=>c.name==='cos_text_reply_claim_v1'),false)}
  calls=[];claim='not_staff';assert.equal((await handler(req(sign(event)))).status,200);assert.equal(calls.some(c=>c.name==='cos_text_reply_claim_v1'),true);
  calls=[];enabled='false';assert.equal((await handler(req(sign(event)))).status,200);assert.equal(calls.some(c=>c.name==='cos_staff_reply_claim_v1'),false);assert.equal(calls.some(c=>c.name==='cos_text_reply_claim_v1'),true);
  calls=[];enabled='true';intake='true';claim='new_request';assert.equal((await handler(req(sign({...event,text:'Need a PO for a job'})))).status,200);
  const fresh=calls.find(c=>c.name==='cos_staff_reply_claim_v2');assert.ok(fresh);assert.deepEqual(fresh.body.p_refs,[]);assert.equal(calls.some(c=>c.name==='cos_text_reply_claim_v1'),false);
  calls=[];claim='dual_role';assert.equal((await handler(req(sign({...event,text:'1'})))).status,200);assert.equal(calls.some(c=>c.name==='cos_text_reply_claim_v1'),false);
  calls=[];claim='not_staff';assert.equal((await handler(req(sign(event)))).status,200);assert.equal(calls.some(c=>c.name==='cos_text_reply_claim_v1'),true);
  calls=[];claim='unavailable';assert.equal((await handler(req(sign(event)))).status,503);assert.equal(calls.some(c=>c.name==='cos_text_reply_claim_v1'),false);
  intake='false';
  calls=[];enabled='true';claim='invalid';assert.equal((await handler(req(sign(event)))).status,503);assert.equal(calls.some(c=>c.name==='cos_text_reply_claim_v1'),false);
 }finally{globalThis.fetch=savedFetch;globalThis.Deno=savedDeno}
});
