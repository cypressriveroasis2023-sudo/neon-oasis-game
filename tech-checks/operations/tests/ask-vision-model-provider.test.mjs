import test from 'node:test';
import assert from 'node:assert/strict';
import * as providerModule from '../../supabase/functions/cos-ask-vision/modelProvider.ts';
const {modelConfig,modelCandidates,userContent,requestBody,tokenUsage,GROQ_VISION}=providerModule.default??providerModule;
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
 const c=modelConfig(env({COS_ASK_VISION_PROVIDER:'openai',COS_ASK_VISION_PAID_ENABLED:'true',OPENAI_API_KEY:'test'}));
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
 assert.equal(o.store,false);assert.equal(o.max_completion_tokens,1800);assert.equal(o.reasoning_effort,'none');assert.equal(o.temperature,undefined);assert.equal(o.messages[0].content[1].image_url.url,screenshot);assert.deepEqual(o.tools,tools);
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
 assert.match(src,/modelCandidates\(config,!!row\.image_data\)/);
 assert.match(src,/userContent\(row\.prompt,row\.image_data\?\?null\)/);
 assert.match(src,/fetch\(config\.endpoint/);
 assert.match(src,/round!==0\|\|modelIndex\+1>=candidates\.length/);
 assert.match(src,/getActor\(token\)/);
 assert.match(src,/if\(calls\.length>4\)throw Error\('TOOL_LIMIT'\)/);
 assert.doesNotMatch(src,/current free model cannot view images/);
});

import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
async function simulate(envValues,image,reply){
 const source=readFileSync(new URL('../../supabase/functions/cos-ask-vision/index.ts',import.meta.url),'utf8');
 const process=source.slice(source.indexOf('async function processTurn('),source.indexOf('\nDeno.serve('));
 const config=modelConfig(env(envValues));const audit=[],calls=[],finishes=[],writes=[],tools=[{type:'function',function:{name:'board_status'}}];
 const actor={id:'synthetic',role:'owner'};
 const row={thread_id:'synthetic',created_at:'2026-12-24',prompt:'Read test screenshot and check SS001',image_data:image};
 const db={from:()=>{let writing=false;const q={update(x){writing=true;writes.push(x);return q},select(){return q},eq(){return q},lt(){return q},order(){return q},limit(){return Promise.resolve({data:[]})},maybeSingle(){return Promise.resolve({data:row})},then(resolve){resolve({data:null,error:null})}};return q}};
 const vars={db,config,models:config.models,key:config.key,modelCandidates,userContent,requestBody,tokenUsage,table:'turns',COMPANY_RULES:'Synthetic test',tools,record:async(_id,k,d)=>audit.push({k,d}),finish:async(...a)=>finishes.push(a),getActor:async()=>actor,displayText:s=>s,runTool:async(name,args)=>{assert.equal(name,'board_status');return {confirmed:'unit is online'}},fetch:async(url,opt)=>{calls.push({url,body:JSON.parse(opt.body)});return reply(calls.length)},AbortSignal,Date};
 const run=vm.runInNewContext(stripTypeScriptTypes(process,{mode:'transform'})+'\nprocessTurn',vars);
 await run('turn','synthetic-token',actor);return {calls,audit,finishes,writes};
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
 const r=await simulate({COS_ASK_VISION_PROVIDER:'openai',COS_ASK_VISION_PAID_ENABLED:'true',OPENAI_API_KEY:'test',GROQ_API_KEY:'unused'},screenshot,()=>({ok:false,status:429,json:async()=>({error:{code:'credit_balance_exhausted'}})}));
 assert.equal(r.calls.length,1);assert.equal(r.calls[0].url,'https://api.openai.com/v1/chat/completions');assert.equal(r.calls[0].body.model,'gpt-5.6-terra');assert.equal(r.finishes[0][1],'failed');
});
