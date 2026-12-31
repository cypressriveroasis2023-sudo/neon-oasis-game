import test from 'node:test';
import assert from 'node:assert/strict';
import {createScheduledDispatchTransport,classifyDispatchProvider} from '../../supabase/functions/cos-scheduled-dispatch/transport.ts';
import {inspectTechText} from '../../supabase/functions/cos-tech-text/smsPolicy.ts';
import {dispatchManifestHash,runScheduledDispatch} from '../../supabase/functions/cos-scheduled-dispatch/runner.ts';
// All credentials/IDs/messages/responding endpoints are fictional and intercepted, never live.
const project='https://goqrnolcvqnirjmzaeyk.supabase.co', provider='https://dialpad.com/api/v2/sms';
const owner='11111111-1111-4111-8111-111111111111',tech='22222222-2222-4222-8222-222222222222',other='33333333-3333-4333-8333-333333333333',claimId='44444444-4444-4444-8444-444444444444';
const from='+12025550110',to='+12025550111',day='2027-01-04';
const envValues={SUPABASE_URL:project,SUPABASE_SERVICE_ROLE_KEY:'synthetic-service-only',DIALPAD_API_KEY:'synthetic-provider-only',COS_TEXT_FROM:from};
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const body=inspectTechText('Fixture summary: one fictional appointment.','Fixture');
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}});
const receipt=(message=body.message,extra={})=>({id:'9223372036854775807',direction:'outbound',from_number:from,to_numbers:[to],text:message,message_status:'pending',...extra});
async function input(overrides={}){
 const r={day,recipientId:tech,senderId:owner,kind:'summary',messageVersion:'m1',bodyHash:await digest(body.message),planVersion:'p1',manifestHash:'a'.repeat(64),configRevision:'c1',sourceRevision:'source1',chars:body.chars,segments:body.segments,maxPerPersonDay:10,...overrides};
 r.key=[r.day,r.recipientId,r.kind,r.jobId??'',r.appointmentId??'',r.bodyHash].join('|');return r;
}
function fixture({env={},claim,send,finish}={}){
 const calls=[], envReads=[];
 const adapter=createScheduledDispatchTransport({env:k=>{envReads.push(k);return {...envValues,...env}[k];},fetch:async(url,init)=>{
  const req={url,...init,body:JSON.parse(init.body)};calls.push(req);
  if(url===project+'/rest/v1/rpc/cos_scheduled_dispatch_claim_v1')return claim?claim(req):json({status:'claimed',claimId,recipientId:req.body.p_recipient,senderId:req.body.p_sender,senderName:'Fixture Owner',phone:to});
  if(url===provider)return send?send(req):json(receipt(req.body.text));
  if(url===project+'/rest/v1/rpc/cos_scheduled_dispatch_finish_v1')return finish?finish(req):json({ok:true,outcome:req.body.p_outcome});
  throw Error('Unexpected synthetic endpoint');
 }});return {adapter,calls,envReads,providerCalls:()=>calls.filter(c=>c.url===provider)};
}
const sendAsk=(c,overrides={})=>({claimId:c.claimId,recipientId:tech,senderId:owner,message:body.message,...overrides});

test('wrong project or unavailable existing server credentials fails closed without network or human JWT',()=>{
 const wrong=fixture({env:{SUPABASE_URL:'https://other.example'}});assert.deepEqual(wrong.adapter,{ready:false,reason:'wrong_project'});assert.deepEqual(wrong.envReads,['SUPABASE_URL']);assert.equal(wrong.calls.length,0);
 for(const env of [{SUPABASE_SERVICE_ROLE_KEY:undefined},{DIALPAD_API_KEY:undefined},{DIALPAD_API_KEY:'synthetic\nheader'}]){const f=fixture({env});assert.equal(f.adapter.ready,false);assert.equal(f.calls.length,0);}
});

test('exact service-only claim maps approved fields, one office-line SMS, matching 64-bit string receipt, independent finish',async()=>{
 const f=fixture();assert.equal(f.adapter.ready,true);const r=await input();const c=await f.adapter.claim(r);
 assert.deepEqual(c,{status:'claimed',claimId,recipientId:tech,senderId:owner,senderName:'Fixture Owner'});assert.ok(!JSON.stringify(c).includes(to));
 const [rpc]=f.calls;assert.equal(rpc.headers.Authorization,'Bearer synthetic-service-only');assert.equal(rpc.headers.apikey,'synthetic-service-only');assert.equal(rpc.redirect,'error');assert.deepEqual(rpc.body,{p_key:r.key,p_day:day,p_recipient:tech,p_kind:'summary',p_job:null,p_appointment:null,p_message_version:'m1',p_body_hash:r.bodyHash,p_plan_version:'p1',p_manifest_hash:r.manifestHash,p_config_revision:'c1',p_source_revision:'source1',p_sender:owner,p_chars:r.chars,p_segments:r.segments});
 const result=await f.adapter.send(sendAsk(c));assert.deepEqual(result,{status:'accepted',providerReceiptId:'9223372036854775807'});
 assert.equal(f.providerCalls().length,1);const [sms]=f.providerCalls();assert.deepEqual(sms.body,{from_number:from,to_numbers:[to],text:body.message});assert.equal(sms.headers.Authorization,'Bearer synthetic-provider-only');assert.ok(!('apikey' in sms.headers));assert.equal(sms.redirect,'error');
 await f.adapter.finish({claimId,outcome:result});assert.deepEqual(f.calls.at(-1).body,{p_claim:claimId,p_outcome:'accepted',p_provider_receipt_id:'9223372036854775807',p_provider_code:null});
 assert.equal((await f.adapter.send(sendAsk(c))).status,'unknown');assert.equal(f.providerCalls().length,1);await assert.rejects(f.adapter.finish({claimId,outcome:result}),/receipt cannot be confirmed/);
});

test('claim validation and shared budget refusal cannot bypass database or reach Dialpad',async()=>{
 const f=fixture();for(const r of [await input({chars:1501}),await input({segments:11}),await input({recipientId:owner}),await input({maxPerPersonDay:11}),{...(await input()),key:'fabricated'},await input({kind:'job',jobId:'wrong',appointmentId:'123'})])assert.equal((await f.adapter.claim(r)).status,'blocked');assert.equal(f.calls.length,0);
 const g=fixture({claim:()=>json({status:'blocked',why:'shared_hourly_budget'})});assert.equal((await g.adapter.claim(await input())).status,'blocked');assert.equal((await g.adapter.send({claimId,recipientId:tech,senderId:owner,message:body.message})).status,'unknown');assert.equal(g.providerCalls().length,0);
});

test('duplicate or malformed claim receipt never exposes a phone or grants a second transport',async()=>{
 for(const previous of ['accepted','pending','unknown','rejected']){const f=fixture({claim:()=>json({status:'duplicate',previous,phone:to})});assert.deepEqual(await f.adapter.claim(await input()),{status:'duplicate',previous});assert.equal((await f.adapter.send({claimId,recipientId:tech,senderId:owner,message:body.message})).status,'unknown');assert.equal(f.providerCalls().length,0);}
 for(const patch of [{recipientId:other},{senderId:other},{phone:'arbitrary'},{phone:from},{claimId:'not-a-uuid'},{senderName:''}]){const f=fixture({claim:()=>json({status:'claimed',claimId,recipientId:tech,senderId:owner,senderName:'Fixture Owner',phone:to,...patch})});assert.deepEqual(await f.adapter.claim(await input()),{status:'blocked'});assert.equal(f.providerCalls().length,0);}
});

test('claim consumption happens before await; wrong body, sender or recipient never sends or permits retry',async()=>{
 for(const change of [{message:body.message.replace('Fixture summary','Altered summary')},{recipientId:other},{senderId:other}]){const f=fixture();const c=await f.adapter.claim(await input());assert.equal((await f.adapter.send(sendAsk(c,change))).status,'unknown');assert.equal((await f.adapter.send(sendAsk(c))).status,'unknown');assert.equal(f.providerCalls().length,0);await f.adapter.finish({claimId,outcome:{status:'unknown'}});}
 const f=fixture();const c=await f.adapter.claim(await input());const rs=await Promise.all([f.adapter.send(sendAsk(c)),f.adapter.send(sendAsk(c))]);assert.equal(rs.filter(x=>x.status==='accepted').length,1);assert.equal(f.providerCalls().length,1);
 const g=fixture();const wrong=inspectTechText('Fixture summary: one fictional appointment.','Other');const rc=await g.adapter.claim(await input({bodyHash:await digest(wrong.message),chars:wrong.chars,segments:wrong.segments}));assert.equal((await g.adapter.send(sendAsk(rc,{message:wrong.message}))).status,'unknown');assert.equal(g.providerCalls().length,0);
});

test('provider response is request acceptance only, exact line/recipient/identity, unsafe/missing or failed receipt remains unknown',async()=>{
 const expected={from,to,message:body.message};
 for(const extra of [{id:12345,message_status:'success',message_delivery_result:'accepted'},{id:'1004',message_status:'pending',message_delivery_result:null}])assert.equal((await classifyDispatchProvider(json(receipt(body.message,extra)),expected)).status,'accepted');
 for(const patch of [{id:null},{id:9223372036854775807},{id:'9223372036854775808'},{id:'fake-token'},{from_number:to},{to_numbers:[to,from]},{direction:'inbound'},{message_status:'failed'},{message_status:null},{message_delivery_result:'rejected'},{text:'not the approved text'}])assert.deepEqual(await classifyDispatchProvider(json(receipt(body.message,patch)),expected),{status:'unknown'});
 assert.deepEqual(await classifyDispatchProvider(new Response('bad JSON',{status:200}),expected),{status:'unknown'});
 assert.deepEqual(await classifyDispatchProvider(json({...receipt(),extra:'x'.repeat(40*1024)}),expected),{status:'unknown'});
 assert.deepEqual(await classifyDispatchProvider(json(receipt(),201),expected),{status:'unknown'});
});

test('4xx rejection is recorded; 408/409/425/429/5xx and timeout unknown; no automatic retry',async()=>{
 for(const code of [400,401,403,413,422,408,409,425,429,500,503]){const f=fixture({send:()=>json({error:'fictional'},code)});const c=await f.adapter.claim(await input());const o=await f.adapter.send(sendAsk(c));const expected=code<500&&![408,409,425,429].includes(code)?{status:'rejected',providerCode:code}:{status:'unknown'};assert.deepEqual(o,expected);await f.adapter.finish({claimId,outcome:o});assert.equal((await f.adapter.send(sendAsk(c))).status,'unknown');assert.equal(f.providerCalls().length,1);}
 const f=fixture({send:()=>{throw new Error('fictional timeout');}});const c=await f.adapter.claim(await input());assert.deepEqual(await f.adapter.send(sendAsk(c)),{status:'unknown'});await f.adapter.finish({claimId,outcome:{status:'unknown'}});assert.equal(f.providerCalls().length,1);
});

test('receipt cannot be forged, failed persistence is held, and no provider retry follows',async()=>{
 const f=fixture({finish:()=>json({ok:false,why:'fixture receipt unavailable'})});const c=await f.adapter.claim(await input());await assert.rejects(f.adapter.finish({claimId,outcome:{status:'accepted',providerReceiptId:'1004'}}),/receipt cannot be confirmed/);const o=await f.adapter.send(sendAsk(c));await assert.rejects(f.adapter.finish({claimId,outcome:{status:'unknown'}}),/receipt cannot be confirmed/);await assert.rejects(f.adapter.finish({claimId,outcome:o}),/receipt cannot be confirmed/);await assert.rejects(f.adapter.finish({claimId,outcome:o}),/receipt cannot be confirmed/);assert.equal(f.providerCalls().length,1);assert.equal(f.calls.filter(x=>x.url.endsWith('finish_v1')).length,1);
});

test('existing office fallback and exact no arbitrary destination',async()=>{
 const f=fixture({env:{COS_TEXT_FROM:undefined},send:req=>json(receipt(req.body.text,{from_number:req.body.from_number}))});const c=await f.adapter.claim(await input());assert.equal((await f.adapter.send(sendAsk(c))).status,'accepted');assert.equal(f.providerCalls()[0].body.from_number,'+12815177600');assert.deepEqual(f.providerCalls()[0].body.to_numbers,[to]);
});

test('runner integrates with exact server adapter and persisted mock receipt; repeated invocation never sends accepted content again',async()=>{
 const now=new Date(`${day}T13:04:00Z`),plan={day,version:'p1',holiday:'working',source:{day,revision:'s1',readAt:`${day}T13:00:00Z`,complete:true,verified:true,appointments:[{id:'12',jobId:'13',recipientId:tech,status:'scheduled',startUtc:`${day}T15:00:00Z`}]},messages:[{recipientId:tech,kind:'summary',version:'m1',words:'Fixture summary.'},{recipientId:tech,kind:'job',jobId:'13',appointmentId:'12',version:'m2',words:'Fixture job evidence.'}]};
 const config={enabled:true,revision:'c1',senderId:owner,senderName:'Fixture Owner',recipientIds:[tech],approval:{approvedBy:owner,approvedAt:`${day}T13:01:00Z`,reviewedReadAt:`${day}T13:00:00Z`,planVersion:'p1',manifestHash:'',sourceRevision:'s1',configRevision:'c1'}};config.approval.manifestHash=await dispatchManifestHash(plan,config);
 const people=[{id:tech,role:'service',dispatchKind:'service',active:true,enrolled:true,availability:'working'}];const ledger=new Map();let i=0;
 const deps={claim:req=>{const prior=ledger.get(req.body.p_key);if(prior)return json({status:'duplicate',previous:prior.status});const id=`55555555-5555-4555-8555-${String(++i).padStart(12,'0')}`;ledger.set(req.body.p_key,{id,status:'pending'});return json({status:'claimed',claimId:id,recipientId:tech,senderId:owner,senderName:'Fixture Owner',phone:to});},send:req=>json(receipt(req.body.text,{id:String(1000+i)})),finish:req=>{const l=[...ledger.values()].find(x=>x.id===req.body.p_claim);l.status=req.body.p_outcome;return json({ok:true,outcome:l.status});}};
 let f=fixture(deps);let r=await runScheduledDispatch({...f.adapter,now,plan,config,people});assert.equal(r.status,'complete');assert.deepEqual(r.results.map(x=>x.status),['accepted','accepted']);assert.equal(f.providerCalls().length,2);
 f=fixture(deps);r=await runScheduledDispatch({...f.adapter,now,plan,config,people});assert.equal(r.status,'complete');assert.deepEqual(r.results.map(x=>x.status),['duplicate','duplicate']);assert.equal(f.providerCalls().length,0);
});
