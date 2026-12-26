import test from 'node:test';
import assert from 'node:assert/strict';
import * as providerModule from '../../supabase/functions/cos-ask-vision/modelProvider.ts';
const {modelConfig,modelCandidates,selectTurnConfig,isAdvancedPrompt,checkPaidRequest,paidDailyCalls,MAX_PAID_CALLS_PER_TURN,userContent,requestBody,tokenUsage,GROQ_VISION,creditPilotConfig,CREDIT_PILOT_END}=providerModule.default??providerModule;
import {readFileSync} from 'node:fs';
const env=values=>name=>values[name];
const screenshot='data:image/png;base64,AAAA';
test('default keeps existing free model, paid key alone cannot switch it',()=>{
 const c=modelConfig(env({GROQ_API_KEY:'test',OPENAI_API_KEY:'not-used'}));
 assert.equal(c.provider,'groq');assert.equal(c.endpoint,'https://api.groq.com/openai/v1/chat/completions');
 assert.deepEqual(modelCandidates(c,false),['openai/gpt-oss-120b','openai/gpt-oss-20b']);
 assert.deepEqual(modelCandidates(c,true),[]);
});
test('Groq image route must be enabled and cannot fall back to text',()=>{
 const c=modelConfig(env({GROQ_API_KEY:'test',COS_ASK_VISION_GROQ_IMAGES:'true',COS_ASK_VISION_MODEL:'custom-text'}));
 assert.deepEqual(modelCandidates(c,true),[GROQ_VISION]);assert.equal(c.models[0],'custom-text');
 assert.deepEqual(modelCandidates(modelConfig(env({COS_ASK_VISION_GROQ_IMAGES:'true'})),true),[]);
});
test('OpenAI requires separate opt in and allowlisted model, with no cross-provider fallback',()=>{
 for(const cfg of [{OPENAI_API_KEY:'test'},{OPENAI_API_KEY:'test',COS_ASK_VISION_PAID_ENABLED:'false'},{COS_ASK_VISION_PAID_ENABLED:'true'},{OPENAI_API_KEY:'test',COS_ASK_VISION_PAID_ENABLED:'true',COS_ASK_VISION_OPENAI_MODEL:'arbitrary-model'}]){
  const c=modelConfig(env({COS_ASK_VISION_PROVIDER:'openai',GROQ_API_KEY:'never-used',...cfg}));
  assert.deepEqual(c.models,[]);assert.deepEqual(c.imageModels,[]);
 }
 const c=modelConfig(env({COS_ASK_VISION_PROVIDER:'openai',COS_ASK_VISION_PAID_ENABLED:'true',COS_ASK_VISION_PAID_DAILY_CALLS:'6',OPENAI_API_KEY:'test'}));
 assert.equal(c.endpoint,'https://api.openai.com/v1/chat/completions');
 assert.deepEqual(c.models,['gpt-5.6-terra']);assert.deepEqual(c.imageModels,c.models);
 assert.deepEqual(modelConfig(env({COS_ASK_VISION_PROVIDER:'https://evil.example',GROQ_API_KEY:'test'})).models,[]);
});
test('image content really includes the attachment, not an image disclaimer',()=>{
 assert.deepEqual(userContent('read',screenshot),[{type:'text',text:'read'},{type:'image_url',image_url:{url:screenshot}}]);
 assert.equal(userContent('read',null),'read');
 for(const i of ['https://example.com/private.png','data:image/svg+xml;base64,AAAA','data:image/png;base64,'+'A'.repeat(2800000)])assert.throws(()=>userContent('read',i));
});
test('provider request limits; no stored OpenAI response or external tool types',()=>{
 const messages=[{role:'user',content:userContent('read',screenshot)}],tools=[{type:'function',function:{name:'board_status'}}];
 const o=requestBody('openai','gpt-5.6-terra',messages,tools,false);
 assert.equal(o.store,false);assert.equal(o.max_completion_tokens,900);assert.equal(o.reasoning_effort,'none');assert.equal(o.temperature,undefined);assert.equal(o.messages[0].content[1].image_url.url,screenshot);assert.deepEqual(o.tools,tools);
 const g=requestBody('groq',GROQ_VISION,messages,tools,false);assert.equal(g.reasoning_effort,'none');assert.deepEqual(g.tools,tools);
 const t=requestBody('groq','openai/gpt-oss-120b',[],tools,false);assert.equal(t.max_tokens,1800);assert.equal(t.temperature,0.2);
 const f=requestBody('openai','gpt-5.6-terra',messages,tools,true);assert.equal(f.tools,undefined);assert.equal(f.tool_choice,undefined);assert.equal(f.messages.length,2);assert.equal(messages.length,1);
});
test('usage audit keeps only bounded numeric counters',()=>{
 assert.deepEqual(tokenUsage({prompt_tokens:12,completion_tokens:2,total_tokens:14,private:'data',reasoning:'hidden'}),{prompt_tokens:12,completion_tokens:2,total_tokens:14});
 assert.deepEqual(tokenUsage({prompt_tokens:'12',completion_tokens:-1,total_tokens:Infinity}),{});
});
test('actual edge entrypoint uses config and does not silently strip attachment',()=>{
 const src=readFileSync(new URL('../../supabase/functions/cos-ask-vision/index.ts',import.meta.url),'utf8');
 assert.match(src,/modelCandidates\(route,!!row\.image_data\)/);
 assert.match(src,/userContent\(row\.prompt,row\.image_data\?\?null\)/);
 assert.match(src,/fetch\(route\.endpoint/);
 assert.match(src,/round!==0\|\|modelIndex\+1>=candidates\.length/);
 assert.match(src,/getActor\(token\)/);
 assert.match(src,/if\(calls\.length>4\)throw Error\('TOOL_LIMIT'\)/);
 assert.doesNotMatch(src,/current free model cannot view images/);
});

import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
async function simulate(envValues,image,reply,options={}){
 const source=readFileSync(new URL('../../supabase/functions/cos-ask-vision/index.ts',import.meta.url),'utf8');
 const process=source.slice(source.indexOf('async function processTurn('),source.indexOf('\nDeno.serve('));
 const config=modelConfig(env(envValues));const audit=[],calls=[],finishes=[],writes=[],reservations=[],order=[],tools=[{type:'function',function:{name:'board_status'}}];
 const actor={id:'synthetic',role:'owner'};
 const row={thread_id:'synthetic',created_at:'2026-12-24',prompt:options.prompt??'Read test screenshot and check SS001',image_data:image};
 const db={rpc:async(name,args)=>{assert.equal(name,'cos_ask_vision_reserve_paid_call_v1');reservations.push(args);order.push('reserve');return options.reserve?.(reservations.length)??{data:true,error:null}},from:()=>{let writing=false;const q={update(x){writing=true;writes.push(x);return q},select(){return q},eq(){return q},lt(){return q},order(){return q},limit(){return Promise.resolve({data:options.history??[]})},maybeSingle(){return Promise.resolve({data:options.noQueued?null:row})},then(resolve){resolve({data:null,error:null})}};return q}};
 const vars={db,config,activeModelConfig:async()=>options.activeModelConfig?.()??config,models:config.models,key:config.key,modelCandidates,selectTurnConfig,isAdvancedPrompt,checkPaidRequest,MAX_PAID_CALLS_PER_TURN,userContent,requestBody,tokenUsage,table:'turns',COMPANY_RULES:'Synthetic test',tools,record:async(_id,k,d)=>audit.push({k,d}),finish:async(...a)=>finishes.push(a),getActor:async()=>actor,displayText:s=>s,runTool:async(name,args)=>{assert.equal(name,'board_status');return {confirmed:'unit is online'}},fetch:async(url,opt)=>{order.push('fetch');calls.push({url,body:JSON.parse(opt.body)});return reply(calls.length)},AbortSignal,Date,Error};
 const run=vm.runInNewContext(stripTypeScriptTypes(process,{mode:'transform'})+'\nprocessTurn',vars);
 await run('turn','synthetic-token',actor);return {calls,audit,finishes,writes,reservations,order};
}
const response=(message,model='synthetic')=>({ok:true,status:200,json:async()=>({model,choices:[{message}],usage:{prompt_tokens:10,total_tokens:15,completion_tokens:5}})});
test('actual processTurn sends image to configured vision model and continues after a read-only tool',async()=>{
 const r=await simulate({COS_ASK_VISION_GROQ_IMAGES:'true',GROQ_API_KEY:'test'},screenshot,n=>n===1?response({tool_calls:[{id:'tool-1',type:'function',function:{name:'board_status',arguments:'{"filter":"unit","unit":"SS001"}'}}]}):response({content:'SS001 is online. Screenshot read.'}));
 assert.equal(r.calls.length,2);assert.equal(r.calls[0].body.model,GROQ_VISION);
 assert.equal(r.calls[0].body.messages.at(-1).content[1].image_url.url,screenshot);
 assert.equal(r.calls[1].body.messages.at(-1).role,'tool');
 assert.deepEqual(r.finishes[0].slice(1),['completed','SS001 is online. Screenshot read.',null]);
 assert.ok(r.audit.some(x=>x.d.usage?.total_tokens===15));
 assert.ok(!JSON.stringify(r.audit).includes(screenshot));
});
test('actual processTurn fails honestly when screenshots are not enabled; no text-only request',async()=>{
 const r=await simulate({GROQ_API_KEY:'test'},screenshot,()=>{throw Error('unexpected fetch')});
 assert.equal(r.calls.length,0);assert.equal(r.finishes[0][1],'failed');assert.match(r.finishes[0][3],/No screenshot was analyzed/);
});
test('actual processTurn uses opted-in OpenAI model and does not switch providers if rejected',async()=>{
 const r=await simulate({COS_ASK_VISION_PROVIDER:'openai',COS_ASK_VISION_PAID_ENABLED:'true',COS_ASK_VISION_PAID_DAILY_CALLS:'6',OPENAI_API_KEY:'test',GROQ_API_KEY:'unused'},screenshot,()=>({ok:false,status:429,json:async()=>({error:{code:'credit_balance_exhausted'}})}));
 assert.equal(r.calls.length,1);assert.equal(r.calls[0].url,'https://api.openai.com/v1/chat/completions');assert.equal(r.calls[0].body.model,'gpt-5.6-terra');assert.equal(r.finishes[0][1],'failed');
});

const enabledHybrid={COS_ASK_VISION_PROVIDER:'hybrid',GROQ_API_KEY:'free',OPENAI_API_KEY:'credited',COS_ASK_VISION_PAID_ENABLED:'true',COS_ASK_VISION_PAID_DAILY_CALLS:'6',COS_ASK_VISION_HYBRID_IMAGES:'true',COS_ASK_VISION_HYBRID_ADVANCED:'true'};
test('hybrid ordinary text always stays on Groq and only explicit attachment or command selects credited Terra',()=>{
 const cfg=modelConfig(env(enabledHybrid));
 assert.equal(cfg.mode,'hybrid');
 assert.equal(selectTurnConfig(cfg,false,'Should I use advanced AI?').provider,'groq');
 assert.equal(selectTurnConfig(cfg,false,'Please use /advanced test').provider,'groq');
 assert.equal(selectTurnConfig(cfg,false,'/advanced check').provider,'openai');
 assert.equal(selectTurnConfig(cfg,true,'Read this screenshot').provider,'openai');
 assert.equal(selectTurnConfig(cfg,false,'/advanced').provider,'groq');
 for(const b of [undefined,'0','25','-1','1.5','NaN','06']){
   const c=modelConfig(env({...enabledHybrid,COS_ASK_VISION_PAID_DAILY_CALLS:b}));
   assert.equal(c.paid.key,'');
   assert.ok(c.key);
   assert.equal(paidDailyCalls(env({COS_ASK_VISION_PAID_DAILY_CALLS:b})),0);
 }
});
test('hybrid route is deliberate, never silently swaps when credited configuration is absent',()=>{
 const c=modelConfig(env({...enabledHybrid,COS_ASK_VISION_HYBRID_IMAGES:'false',COS_ASK_VISION_HYBRID_ADVANCED:'false',COS_ASK_VISION_GROQ_IMAGES:'true'}));
 assert.equal(selectTurnConfig(c,true,'Read this').imageModels[0],GROQ_VISION);
 assert.equal(selectTurnConfig(c,false,'/advanced check').key,'');
 const missing=modelConfig(env({...enabledHybrid,OPENAI_API_KEY:undefined}));
 assert.equal(selectTurnConfig(missing,true,'Read this').key,'');
 assert.equal(selectTurnConfig(missing,false,'normal question').key,'free');
 const notTerra=modelConfig(env({...enabledHybrid,COS_ASK_VISION_OPENAI_MODEL:'gpt-5.6-sol'}));
 assert.equal(selectTurnConfig(notTerra,true,'Read this').key,'');
 const textOnly=modelConfig(env({...enabledHybrid,COS_ASK_VISION_HYBRID_IMAGES:'false'}));
 assert.equal(selectTurnConfig(textOnly,true,'/advanced assess this screenshot').key,'');
 assert.equal(selectTurnConfig(textOnly,false,'/advanced assess text').key,'credited');
 assert.equal(selectTurnConfig(modelConfig(env({GROQ_API_KEY:'free'})),false,'/advanced check').key,'');
});
test('standard hybrid text sends no paid reservations, even while credited route is configured',async()=>{
 const r=await simulate(enabledHybrid,null,()=>response({content:'Ordinary answer'}));
 assert.equal(r.calls.length,1);assert.match(r.calls[0].url,/groq/);
 assert.equal(r.reservations.length,0);assert.equal(r.finishes[0][1],'completed');
});
test('explicit hybrid screenshot and advanced request require atomic reservation before calling Terra',async()=>{
 for(const [image,prompt] of [[screenshot,'Read the screenshot'],[null,'/advanced assess evidence']]){
  const r=await simulate(enabledHybrid,image,()=>response({content:'Credited answer'}),{prompt});
  assert.equal(r.calls.length,1);assert.match(r.calls[0].url,/api.openai.com/);
  assert.deepEqual(r.order,['reserve','fetch']);
  assert.equal(r.reservations[0].p_daily_limit,6);
  assert.equal(r.reservations[0].p_call,1);
  assert.equal(r.finishes[0][1],'completed');
 }
});
test('quota denial, missing migration, disabled advanced and oversized input do not call the paid provider',async()=>{
 for(const reserve of [()=>({data:false,error:null}),()=>({data:null,error:{message:'missing RPC'}})]){
  const r=await simulate(enabledHybrid,screenshot,()=>{throw Error('unexpected fetch')},{reserve});
  assert.equal(r.calls.length,0);assert.equal(r.reservations.length,1);
  assert.equal(r.finishes[0][1],'failed');assert.match(r.finishes[0][3],/allowance/);
 }
 const r=await simulate({...enabledHybrid,COS_ASK_VISION_HYBRID_ADVANCED:'false'},null,()=>{throw Error('unexpected fetch')},{prompt:'/advanced check'});
 assert.equal(r.calls.length,0);assert.match(r.finishes[0][3],/not currently enabled/);
 const large=await simulate(enabledHybrid,null,()=>{throw Error('unexpected fetch')},{prompt:'/advanced assess evidence',history:Array.from({length:4},()=>({prompt:'X'.repeat(9000),answer:'prior answer'}))});
 assert.equal(large.calls.length,0);assert.equal(large.reservations.length,0);assert.match(large.finishes[0][3],/too large/);
});
test('a rejected second credited tool round is counted and never retried or switched',async()=>{
 const r=await simulate(enabledHybrid,screenshot,n=>n===1?response({tool_calls:[{id:'tool-1',type:'function',function:{name:'board_status',arguments:'{}'}}]}):({ok:false,status:400,json:async()=>({error:{code:'tool_use_failed'}})}));
 assert.equal(r.calls.length,2);assert.equal(r.reservations.length,2);
 assert.deepEqual(r.order,['reserve','fetch','reserve','fetch']);assert.ok(r.calls.every(c=>c.url.includes('api.openai.com')));
 assert.equal(r.finishes[0][1],'failed');
});

test('no queued turn is an immediate no-call result even with full credit configuration',async()=>{
 const r=await simulate(enabledHybrid,screenshot,()=>{throw Error('unexpected fetch')},{noQueued:true});
 assert.equal(r.calls.length,0);assert.equal(r.reservations.length,0);assert.equal(r.finishes.length,0);
});

test('database pilot expires, fails closed, never overrides explicit env flags or free text',()=>{
 const base={GROQ_API_KEY:'free',OPENAI_API_KEY:'credited'};
 const now=Date.parse('2026-12-26T00:00:00Z');
 const enabled={enabled:true,expires_at:CREDIT_PILOT_END};
 const c=creditPilotConfig(env(base),enabled,now);
 assert.equal(c.mode,'hybrid');
 assert.equal(selectTurnConfig(c,false,'routine check').provider,'groq');
 assert.equal(selectTurnConfig(c,true,'inspect').imageModels[0],'gpt-5.6-terra');
 assert.equal(selectTurnConfig(c,false,'/advanced check').paidDailyCalls,6);
 for(const row of [null,{enabled:false,expires_at:CREDIT_PILOT_END},{enabled:'true',expires_at:CREDIT_PILOT_END},{enabled:true,expires_at:'invalid'},{enabled:true,expires_at:'2027-01-03T00:00:00Z'}])assert.equal(creditPilotConfig(env(base),row,now).mode,'groq');
 assert.equal(creditPilotConfig(env(base),enabled,Date.parse(CREDIT_PILOT_END)).mode,'groq');
 assert.equal(creditPilotConfig(env({...base,COS_ASK_VISION_PAID_ENABLED:'false'}),enabled,now).mode,'groq');
 assert.equal(creditPilotConfig(env({GROQ_API_KEY:'free'}),enabled,now).paid.key,'');
});
test('actual worker rechecks credited policy before each reservation and stops on revoke',async()=>{
 const base={GROQ_API_KEY:'free',OPENAI_API_KEY:'credited'};
 const enabled=creditPilotConfig(env(base),{enabled:true,expires_at:CREDIT_PILOT_END},Date.parse('2026-12-26T00:00:00Z'));
 const disabled=modelConfig(env(base));let reads=0;
 const r=await simulate(base,screenshot,n=>{throw Error('unexpected fetch')},{activeModelConfig:()=>++reads===1?enabled:disabled});
 assert.equal(r.calls.length,0);assert.equal(r.reservations.length,0);assert.equal(r.finishes[0][1],'failed');assert.match(r.finishes[0][3],/allowance could not be verified/);
});
test('database pilot routes only requested images and advanced text; ordinary stays free without config read',async()=>{
 const base={GROQ_API_KEY:'free',OPENAI_API_KEY:'credited'};
 const enabled=creditPilotConfig(env(base),{enabled:true,expires_at:CREDIT_PILOT_END},Date.parse('2026-12-26T00:00:00Z'));
 for (const [image,prompt] of [[screenshot,'inspect'],[null,'/advanced check']]){
  let reads=0;
  const r=await simulate(base,image,()=>response({content:'Synthetic result'},'gpt-5.6-terra'),{prompt,activeModelConfig:()=>{reads++;return enabled}});
  assert.equal(reads,2);assert.equal(r.calls.length,1);assert.equal(r.reservations[0].p_daily_limit,6);
  assert.equal(r.calls[0].body.model,'gpt-5.6-terra');assert.equal(r.finishes[0][1],'completed');
 }
 let reads=0;
 const r=await simulate(base,null,()=>response({content:'Ordinary result'}),{prompt:'routine',activeModelConfig:()=>{reads++;return enabled}});
 assert.equal(reads,0);assert.equal(r.reservations.length,0);assert.equal(r.calls[0].url,'https://api.groq.com/openai/v1/chat/completions');
});
