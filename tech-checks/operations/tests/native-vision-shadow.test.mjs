import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reviewNext,MAX_NATIVE_CALLS_PER_CASE_DAY,MAX_OUTPUT_TOKENS} from '../../supabase/functions/cos-investigations/nativeReview.ts';
import {nativeShadow} from '../../supabase/functions/cos-investigations/nativeReviewService.ts';
import {handler} from '../../supabase/functions/cos-investigations/api.ts';
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const frame=(n,offset=n)=>{const bytes=Buffer.from([255,216,255,n,255,217]);return {sampleId:uid(n),sha256:createHash('sha256').update(bytes).digest('hex'),jpeg:'data:image/jpeg;base64,'+bytes.toString('base64'),offset}};
const clip=(n,frames=[frame(n)])=>({entryId:uid(n+100),sourceSha256:String(n%10).repeat(64),verified:true,frames});
const job=(clips=[clip(1)])=>({id:uid(999),revision:1,phase:'review',status:'running',focus:'vehicle',clips});
function mock(){
 const calls=[],attempts=new Map(),results=[];
 const d={enabled:true,reserve:async r=>{if(attempts.has(r.digest))return {state:'cached'};if(attempts.size>=MAX_NATIVE_CALLS_PER_CASE_DAY)return {state:'budget'};attempts.set(r.digest,r);return {state:'reserved',id:r.digest}},invoke:async req=>{calls.push(req);const frames=req.messages[1].content.filter(v=>v.type==='image_url');return {model:'gpt-5.6-terra',usage:{input:100,output:50},output:{observations:frames.map((_,i)=>({sample:i+1,visible:'Vehicle visible in still.',uncertainty:'Movement unverified.'}))}}},complete:async(id,result,usage)=>results.push({id,result,usage}),fail:async id=>results.push({id,failed:true})};
 return {d,calls,attempts,results};
}
test('empty, disabled, intake, stale and invalid evidence do not spend model calls',async()=>{
 const m=mock();
 for(const c of [null,{...job(),phase:'intake'},{...job(),status:'ready'},job([]),job([{...clip(1),verified:false}]),job([clip(1,[{...frame(1),sha256:'a'.repeat(64)}])])])await reviewNext(c,m.d);
 await reviewNext(job(),{...m.d,enabled:false});
 await reviewNext(job(),{...m.d,reserve:async()=>({state:'stale'})});
 assert.equal(m.calls.length,0);assert.equal(m.attempts.size,0);
});
test('same verified footage and focus across revisions is analyzed once',async()=>{
 const m=mock(),j=job([clip(1,[frame(1),frame(2),frame(3),frame(4),frame(5)])]);
 assert.equal((await reviewNext(j,m.d)).status,'sampled');
 assert.equal((await reviewNext({...j,revision:2},m.d)).status,'no_new_evidence');
 assert.equal(m.calls.length,1);assert.equal(m.calls[0].store,false);
 assert.equal(m.calls[0].max_completion_tokens,MAX_OUTPUT_TOKENS);
 assert.equal(m.calls[0].messages[1].content.filter(v=>v.type==='image_url').length,3);
 assert.equal(m.results[0].result.limitation.includes('remain unverified'),true);
 assert.ok(!JSON.stringify(m.results).includes('base64'));
});
test('one new entry per invocation, six total reservations; no hidden retry',async()=>{
 const m=mock(),j=job(Array.from({length:8},(_,i)=>clip(i+1)));
 for(let i=0;i<6;i++)assert.equal((await reviewNext(j,m.d)).status,'sampled');
 assert.equal((await reviewNext(j,m.d)).status,'budget');assert.equal(m.calls.length,6);
 const error=mock();error.d.invoke=async()=>{error.calls.push(1);throw Error('uncertain network')};
 assert.equal((await reviewNext(job(),error.d)).status,'failed');
 assert.equal((await reviewNext(job(),error.d)).status,'no_new_evidence');assert.equal(error.calls.length,1);
});
test('incorrect model or unsupported output cannot become candidate',async()=>{
 const m=mock();m.d.invoke=async()=>({model:'unexpected',usage:{input:0,output:0},output:{observations:[]}});
 assert.equal((await reviewNext(job(),m.d)).status,'failed');assert.equal(m.results[0].failed,true);
});
test('server shadow returns immediately without explicit paid and shadow opt-ins',async()=>{
 const db={from:()=>{throw Error('unexpected DB call')}};
 assert.equal((await nativeShadow(db,k=>({OPENAI_API_KEY:'test'}[k]),()=>{throw Error('unexpected model')})).status,'disabled');
});
test('native shadow action is scheduler-only and rejects arbitrary case or model selection',async()=>{
 let calls=0;
 const handle=handler({db:{rpc:async(_name,{candidate})=>({data:candidate==='test-secret'})},run:async()=>({}),probe:async()=>({}),nativeReviewShadow:async()=>{calls++;return {status:'idle'}}});
 const req=(b,headers={})=>handle(new Request('https://example.invalid',{method:'POST',headers,body:JSON.stringify(b)}));
 assert.equal((await req({action:'nativeReviewShadow'})).status,403);
 assert.equal((await req({action:'nativeReviewShadow'},{'x-camera-cron-secret':'wrong'})).status,403);
 assert.equal((await req({action:'nativeReviewShadow',model:'bad'},{'x-camera-cron-secret':'test-secret'})).status,400);
 const r=await req({action:'nativeReviewShadow'},{'x-camera-cron-secret':'test-secret'});
 assert.equal(r.status,200);assert.equal(calls,1);
});

test('enabled native service reads only bound owner review queue and sends no model requests when empty',async()=>{
 const seen=[];
 const db={from:table=>{seen.push(table);const q={select:()=>q,eq:()=>q,is:()=>q,order:()=>q,limit:async()=>({data:[]}),maybeSingle:async()=>({data:table==='cos_investigator_owner'?{user_id:uid(2)}:{role:'owner',active:true,archived_at:null,must_change_password:false}})};return q},rpc:()=>{throw Error('unexpected reservation')}};
 const r=await nativeShadow(db,key=>({OPENAI_API_KEY:'test',COS_NATIVE_REVIEW_SHADOW:'true',COS_ASK_VISION_PAID_ENABLED:'true'}[key]),()=>{throw Error('unexpected inference')});
 assert.equal(r.status,'idle');assert.deepEqual(seen,['cos_investigator_owner','profiles','cos_investigations']);
});

test('enabled server path obtains existing case frames and strictly reserves before one model call',async()=>{
 const f=frame(1,2),e={id:uid(101),sha256:'a'.repeat(64),seconds:8,path:uid(999)+'/clip.mp4',cameraId:4,samples:[{id:f.sampleId,offset:2,path:uid(999)+'/still.jpg'}]};
 const events=[];
 const db={from:table=>{const q={select:()=>q,eq:()=>q,is:()=>q,order:()=>q,limit:async()=>({data:[{id:uid(999),revision:1,status:'running',phase:'review',work:{focus:'vehicle',evidence:[e],cameras:[{id:4}]}}]}),in:async()=>({data:[{frame_id:f.sampleId,jpeg:f.jpeg.split(',')[1]}]}),maybeSingle:async()=>({data:table==='cos_investigator_owner'?{user_id:uid(2)}:{role:'owner',active:true,archived_at:null,must_change_password:false}})};return q},rpc:async(name,args)=>{events.push(name);return {data:name.includes('reserve')?{state:'reserved',id:uid(5)}:{state:'completed'}}}};
 const r=await nativeShadow(db,key=>({OPENAI_API_KEY:'test',COS_NATIVE_REVIEW_SHADOW:'true',COS_ASK_VISION_PAID_ENABLED:'true'}[key]),async(url,opt)=>{
   events.push('model');assert.equal(url,'https://api.openai.com/v1/chat/completions');const body=JSON.parse(opt.body);
   assert.ok(body.messages[1].content.some(x=>x.image_url?.url===f.jpeg));assert.ok(!opt.body.includes(uid(999)));assert.equal(body.store,false);
   return {ok:true,json:async()=>({model:'gpt-5.6-terra',choices:[{finish_reason:'stop',message:{content:JSON.stringify({observations:[{sample:1,visible:'A vehicle.',uncertainty:'Movement unknown.'}]})}}],usage:{prompt_tokens:300,completion_tokens:40}})};
 });
 assert.equal(r.status,'sampled');assert.deepEqual(events,['cos_native_vision_reserve_v1','model','cos_native_vision_finish_v1']);
});
