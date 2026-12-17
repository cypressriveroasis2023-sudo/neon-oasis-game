import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../../supabase/functions/cos-ask-vision/intelligence.ts';
const {FLAGSHIP_MODEL,EFFICIENT_MODEL,modelChain,modelUnavailable,modelSettings,currentTopic,validPublicTopic,publicRequest,publicResult,safeSourceUrl}=mod.default??mod;
test('current flagship preferred, bounded fallback only on explicit model access rejection',()=>{
 assert.deepEqual(modelChain(undefined,'gpt-5.6-sol'),[FLAGSHIP_MODEL,EFFICIENT_MODEL,'gpt-5.6-sol']);
 assert.deepEqual(modelChain('gpt-6.2-sol','invalid / URL'),[EFFICIENT_MODEL,FLAGSHIP_MODEL,'gpt-5.6-sol']);
 assert.equal(modelUnavailable(404,{error:{code:'model_not_found'}}),true);
 assert.equal(modelUnavailable(403,{error:{code:'model_access_denied'}}),true);
 assert.equal(modelUnavailable(429,{error:{code:'model_not_found'}}),false);
 assert.equal(modelUnavailable(500,{error:{code:'model_not_found'}}),false);
 assert.equal(modelUnavailable(404,{error:{code:'unknown'}}),false);
 assert.deepEqual(modelSettings(FLAGSHIP_MODEL),{reasoning:{effort:'medium'},include:['reasoning.encrypted_content']});
 assert.deepEqual(modelSettings('gpt-5.6-sol'),{});
});
test('live AI lookup is triggered for current AI questions, not current COS equipment',()=>{
 assert.equal(currentTopic('What are the latest AI models available?'),'ai_models');
 assert.equal(currentTopic('What latest AI model does Vision use?'),'ai_models');
 assert.equal(currentTopic('What is the latest GPT image and video capability?'),'ai_vision');
 assert.equal(currentTopic('Current OpenAI API tool calling changes'),'ai_api');
 assert.equal(currentTopic('Current AI security guidelines'),'ai_safety');
 assert.equal(currentTopic('What is the current Field camera health?'),null);
});
test('public research request has exactly a fixed topic, official domains and live access, never private prompt',()=>{
 assert.equal(validPublicTopic('ai_models'),true);
 for(const invalid of ['__proto__','constructor','A# customer at private address','ai_models extra',null])assert.equal(validPublicTopic(invalid),false);
 assert.throws(()=>publicRequest('private customer data',EFFICIENT_MODEL,'2026-12-17'));
 const req=publicRequest('ai_models',EFFICIENT_MODEL,'2026-12-17');
 assert.equal(req.store,false);assert.equal(req.tool_choice,'required');assert.equal(req.tools[0].external_web_access,true);
 assert.equal(req.tools[0].type,'web_search');assert.ok(req.tools[0].filters.allowed_domains.includes('developers.openai.com'));
 assert.equal(Object.keys(req).includes('user'),false);
 assert.equal(JSON.stringify(req).includes('COS'),false);
 assert.equal(JSON.stringify(req).includes('customer'),false);
 assert.throws(()=>publicRequest('ai_models',EFFICIENT_MODEL,'private address'));
});
test('only completed search and actual official HTTPS citations become public references',()=>{
 const output={status:'completed',output:[{type:'web_search_call',status:'completed'},{type:'message',content:[{type:'output_text',text:'Official model catalog.',annotations:[{type:'url_citation',url:'https://developers.openai.com/api/docs/models',title:'Models'},{type:'url_citation',url:'https://fakeopenai.com/steal',title:'Fake'},{type:'url_citation',url:'http://openai.com/unsafe'},{type:'url_citation',url:'https://openai.com@evil.example/'}]}]}]};
 const r=publicResult('ai_models',output,'2026-12-17T16:00:00Z');
 assert.equal(r.sources.length,1);assert.equal(r.sources[0].url,'https://developers.openai.com/api/docs/models');assert.equal(r.summary,'Official model catalog.');
 assert.equal(publicResult('ai_models',{...output,status:'incomplete'},'now'),null);
 assert.equal(publicResult('ai_models',{...output,output:output.output.slice(1)},'now'),null);
 assert.equal(publicResult('ai_models',{...output,output:[output.output[0],{type:'message',content:[{type:'output_text',text:'No citation',annotations:[]}]}]},'now'),null);
 assert.equal(safeSourceUrl('https://openai.com.attacker.com',['openai.com']),null);
 assert.equal(safeSourceUrl('https://user:pass@openai.com/',['openai.com']),null);
 assert.equal(safeSourceUrl('javascript:alert(1)',['openai.com']),null);
});
