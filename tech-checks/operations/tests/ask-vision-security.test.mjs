import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as policyModule from '../../supabase/functions/cos-ask-vision/policy.ts';
const {actorFor,mayView,inputValid,displayText}=policyModule.default??policyModule;
const owner='123e4567-e89b-42d3-a456-426614174001', it='123e4567-e89b-42d3-a456-426614174002', other='123e4567-e89b-42d3-a456-426614174003';
const user=id=>({id,email_confirmed_at:'2026-12-17'});
const p=(id,role)=>({user_id:id,role,active:true,full_name:'Synthetic user'});
test('only bound owner receives oversight; verified IT gets own access',()=>{
 const a=actorFor(user(owner),p(owner,'owner'),owner), b=actorFor(user(it),p(it,'it'),owner);
 assert.equal(a.role,'owner');assert.equal(b.role,'it');
 assert.equal(actorFor(user(other),p(other,'owner'),owner),null);
 assert.equal(actorFor(user(other),p(other,'service'),owner),null);
 assert.equal(actorFor(user(it),{...p(it,'it'),active:false},owner),null);
 assert.equal(actorFor(user(it),{...p(it,'it'),archived_at:'now'},owner),null);
 assert.equal(actorFor(user(it),{...p(it,'it'),must_change_password:true},owner),null);
 assert.equal(actorFor(user(other),p(it,'it'),owner),null);
 assert.equal(actorFor({id:it},p(it,'it'),owner),null);
 assert.equal(mayView(a,{actor_id:it}),true);assert.equal(mayView(b,{actor_id:it}),true);assert.equal(mayView(b,{actor_id:owner}),false);assert.equal(mayView(b,{actor_id:other}),false);
});
test('limits inputs and attachments; no input-generated markup',()=>{
 let body={requestId:owner,threadId:it,prompt:'Check a camera'};
 assert.equal(inputValid(body),true);
 assert.equal(inputValid({...body,prompt:' '}),false);
 assert.equal(inputValid({...body,threadId:'other-user'}),false);
 assert.equal(inputValid({...body,prompt:'x'.repeat(12001)}),false);
 assert.equal(inputValid({...body,image:'data:image/svg+xml;base64,abc'}),false);
 assert.equal(inputValid({...body,image:'data:image/png;base64,AAAA'}),true);
 assert.equal(displayText('ChatGPT and Becklar'), 'Vision and Central Station');
});
