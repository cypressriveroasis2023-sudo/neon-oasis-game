import test from 'node:test';
import assert from 'node:assert/strict';
import {createServiceRequestHandler} from '../../supabase/functions/cos-service-request/request-handler.mjs';
const id='00000000-0000-4000-8000-000000000003',actor='00000000-0000-4000-8000-000000000001';
const make=(body,auth='Bearer token',origin='https://cypressriveroasis2023-sudo.github.io')=>new Request('https://example.test',{method:'POST',headers:{authorization:auth,origin},body:JSON.stringify(body)});
const input={action:'request',product:'101',requestId:id};
function setup({owner=true,enabled=true,sendState='sent',queueError=false}={}){
 const calls=[],sent=[];let signal=false;
 const handler=createServiceRequestHandler({enabled,authenticate:async()=>({id:actor,owner}),rpc:async(name,p)=>{calls.push([name,p]);if(name.endsWith('enqueue_v1')){if(queueError)throw Error();return{id,state:'queued',created:true}}if(name.endsWith('status_v1'))return{id,state:'created',number:'401'};if(p.p_action==='claim'){if(signal)return false;signal=true;return true;}return true},sendWake:async x=>{sent.push(x);return{state:sendState,reference:'demo'}}});
 return{handler,calls,sent};
}
test('one click queues one exact A# and sends one hint',async()=>{const s=setup(),r=await s.handler(make(input));assert.equal(r.status,200);assert.equal((await r.json()).notification,'sent');await s.handler(make(input));assert.deepEqual(s.sent,[id]);assert.equal(s.calls[0][1].p_product,'101')});
test('status read does not enqueue or send',async()=>{const s=setup(),r=await s.handler(make({action:'status',product:'101'}));assert.equal((await r.json()).request.number,'401');assert.equal(s.sent.length,0);assert.equal(s.calls.length,1)});
test('disabled, nonowner or unknown origin never writes',async()=>{for(const x of [{owner:false},{enabled:false}]){const s=setup(x);assert.notEqual((await s.handler(make(input))).status,200);assert.equal(s.calls.length,0)}const s=setup();assert.equal((await s.handler(make(input,'Bearer a','https://evil.invalid'))).status,403);assert.equal(s.calls.length,0)});
test('reject attacker-provided description, recipients and scheduling',async()=>{const s=setup();for(const extra of [{description:'do this'},{to:'anyone'},{appointment:1},{unit:'different'}])assert.equal((await s.handler(make({...input,...extra}))).status,400);assert.equal(s.calls.length,0)});
test('failed exact product admission sends nothing',async()=>{const s=setup({queueError:true});assert.equal((await s.handler(make(input))).status,409);assert.equal(s.sent.length,0)});
test('uncertain Gmail result requires review, not automatic resend',async()=>{const s=setup({sendState:'review'});assert.equal((await (await s.handler(make(input))).json()).notification,'review');await s.handler(make(input));assert.equal(s.sent.length,1)});
