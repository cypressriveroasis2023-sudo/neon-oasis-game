import test from 'node:test';
import assert from 'node:assert/strict';
import {approvalBlock,runStatus,sameWindow,scopeFor,previewFor,approveFor} from '../src/holidayNative.ts';
const now=Date.parse('2026-12-20T18:00:00Z'),window={start:now+100000,end:now+200000,zone:'America/Chicago',project:'00000000-0000-4000-8000-000000000001',eventId:'E'};
const scope={unit:'U',product:'123',site:'S',hold_reason:null,cameras:[{camera:1,eligible:true,name:'Cam 1',model:'Alibi'},{camera:2,eligible:true,name:'Cam 2',model:'Alibi'}],runs:[],release_enabled:true,restore_ready:true,observed_at:new Date(now).toISOString()};
const week=Object.fromEntries(Array.from({length:7},(_,i)=>[i,['00:00:00-23:59:59']]));
const receipt=id=>({preview_id:'00000000-0000-4000-8000-00000000000'+id,digest:'a'.repeat(64),camera:id,unit:'U',product:'123',site:'S',window,expires_at:new Date(now+10000).toISOString(),warnings:['light','sound'],status:'preview_only',watchfulMode:'Auto',normal:week,holiday:week});
test('exact full receipt list, expiration, shared event, gate and restoration readiness are required',()=>{
 const r=[receipt(1),receipt(2)];
 assert.equal(approvalBlock(scope,r,now),null);
 for(const s of [{...scope,release_enabled:false},{...scope,restore_ready:false},{...scope,hold_reason:'held'},{...scope,runs:[{phase:'needs_attention'}]}])assert.ok(approvalBlock(s,r,now));
 for(const rr of [[r[0]],[r[0],r[0]],[r[0],{...r[1],window:{...window,eventId:'other'}}],[r[0],{...r[1],product:'other'}]])assert.ok(approvalBlock(scope,rr,now));
 assert.ok(approvalBlock(scope,r,now+10000));assert.equal(sameWindow(window,{...window,eventId:'other'}),false);
});
test('statuses distinguish actual durable readback, failed apply, missed and unresolved writes',()=>{
 const r={phase:'ready',window,checked_at:null,attempted:[],applied:[],restored:[],apply_error:false,restore_error_count:0};
 assert.match(runStatus(r,now).label,/Queued/);
 assert.match(runStatus({...r,phase:'active'},now).label,/Needs attention/);
 assert.match(runStatus({...r,phase:'active',checked_at:new Date(window.start).toISOString(),applied:['intrusionPlan','intrusionLink']},window.start+1000).label,/Active/);
 assert.match(runStatus({...r,phase:'active',checked_at:new Date(window.start).toISOString(),applied:['intrusionPlan','intrusionLink']},window.end).label,/Needs attention/);
 assert.match(runStatus({...r,phase:'restored',checked_at:new Date(window.start+1000).toISOString(),restored:['intrusionPlan','intrusionLink'],apply_error:true},window.start+1000).label,/Restored · apply failed/);
 assert.match(runStatus({...r,phase:'restored',checked_at:new Date(window.end).toISOString(),restored:['intrusionPlan','intrusionLink'],restore_error_count:1},window.end).label,/Needs attention/);
 assert.match(runStatus({...r,phase:'held',attempted:['intrusionPlan']},now).label,/Needs attention/);
 assert.match(runStatus({...r,phase:'held'},now).label,/Held/);
});
test('API rejects malformed and wrong-identity replies and sends only server receipt IDs/digests for queue',async()=>{
 const f=x=>async()=>new Response(JSON.stringify(x),{status:200});
 assert.equal((await scopeFor('U',f({...scope,unit:'V'}),'owner')).ok,false);
 assert.equal((await previewFor(scope,1,'apply_christmas',f({...receipt(1),product:'999'}),'owner')).ok,false);
 let sent;
 const result=await approveFor(scope,[receipt(1),receipt(2)],async(_url,opts)=>{sent=JSON.parse(opts.body);return new Response(JSON.stringify({status:'queued_not_applied',unit:'U',product:'123',window,camera_ids:[1],run_ids:['00000000-0000-4000-8000-000000000001'],approved_at:new Date(now).toISOString()}))},'owner');
 assert.equal(result.ok,false);assert.equal(result.uncertain,true);assert.deepEqual(sent,{action:'approve',confirm:true,receipts:[1,2].map(id=>({preview_id:receipt(id).preview_id,digest:receipt(id).digest}))});
});
