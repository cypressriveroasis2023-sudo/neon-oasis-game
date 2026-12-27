import test from 'node:test';
import assert from 'node:assert/strict';
import * as staffRules from '../../supabase/functions/cos-staff-text/rules.ts';
const {readStaffAsk,sendStaff,hasOfficeNumber,OFFICE,quiet,message,providerReceipt}=staffRules.OFFICE?staffRules:staffRules.default;
const a={action:'send',request:'00000000-0000-4000-8000-000000000001',staff:'test_tech',kind:'swap',reference:'23456',need:'Add equipment plate photos'};
test('staff requests cannot address arbitrary numbers, customer records or sensitive instruction fields',()=>{
  assert.deepEqual(readStaffAsk(a),a);
  assert.deepEqual(readStaffAsk({action:'setup'}),{action:'setup'});
  assert.deepEqual(readStaffAsk({action:'enroll',staff:'test_tech'}),{action:'enroll',staff:'test_tech'});
  assert.equal(readStaffAsk({action:'enroll',staff:'test_tech',phone:'+17135550123'}),null);assert.deepEqual(readStaffAsk({action:'test_welcome',request:a.request}),{action:'test_welcome',request:a.request});assert.equal(readStaffAsk({action:'test_welcome',request:a.request,phone:'+17135550123'}),null);
  for(const bad of [{...a,phone:'+17135550123'},{...a,kind:'customer'},{...a,need:'Password is abc'},{...a,need:'Open https://example.com'},{...a,reference:'two records'},{...a,staff:'ANY'},{...a,request:'bad'},{action:'setup',phone:'123'}])assert.equal(readStaffAsk(bad),null);
  assert.equal(message(a),'Cameras Onsite Support Contact: Swap job 23456. Add equipment plate photos Please update the record when complete. Reply with COS-R-000000000000 and your update. Thank you.');
  assert.equal(quiet(new Date('2026-12-26T13:59:59Z')),true);
  assert.equal(quiet(new Date('2026-12-26T14:00:00Z')),false);
  assert.equal(quiet(new Date('2026-12-27T03:00:00Z')),true);
});
test('office number parse accepts exact line formats and rejects malformed or other numbers',()=>{
  for(const number of [OFFICE,OFFICE.slice(2),OFFICE.slice(2).replace(/^(...)(...)(....)$/,'($1) $2-$3')])assert.equal(hasOfficeNumber([{target_type:'office',number}]),true);
  for(const number of [OFFICE+' extension 1','x'+OFFICE,'+17135550123',OFFICE.slice(0,-1)])assert.equal(hasOfficeNumber([{target_type:'office',number}]),false);
  assert.equal(hasOfficeNumber([{target_type:'unknown',number:OFFICE}]),false);
});
test('only exact claimed staff recipients receive one send; failure and ambiguity held',async()=>{
  const base={target:async()=>'+17135550123',hash:async()=> 'a'.repeat(64), claim:async()=> 'new',finish:async()=>true,senderReady:async()=>true,isQuiet:()=>false};
  for(const [over,expected] of [[{isQuiet:()=>true},'quiet'],[{target:async()=>null},'unverified_recipient'],[{senderReady:async()=>false},'failed'],...['already','off','cap','forbidden','invalid','quiet','unverified_recipient'].map(state=>[{claim:async()=>state},state])]){
    assert.deepEqual(await sendStaff(a,{...base,...over,send:async()=>assert.fail('blocked text escaped')}),{state:expected});
  }
  for(const [status,state] of [[200,'sent'],[400,'failed'],[429,'unknown'],[500,'unknown'],[408,'unknown']]){
    let sent=0, finished=0;
    assert.deepEqual(await sendStaff(a,{...base,send:async (p,t)=>{sent++;assert.equal(p,'+17135550123');assert.equal(t,message(a));return new Response('{}',{status})},finish:async(id,s)=>{finished++;assert.equal(id,a.request);assert.equal(s,state);return true;}}),{state});
    assert.equal(sent,1);assert.equal(finished,1);
  }
  assert.deepEqual(await sendStaff(a,{...base,send:async()=>{throw Error('timeout')},finish:async(_,s)=>{assert.equal(s,'unknown');return true}}),{state:'unknown'});
  assert.deepEqual(await sendStaff(a,{...base,send:async()=>new Response('{}'),finish:async()=>false}),{state:'unknown'});
});

test('provider receipt IDs are exact, bounded, and ambiguity never manufactured',async()=>{
 assert.equal(await providerReceipt(new Response('{"id":12345678901234567890}')),'12345678901234567890');
 assert.equal(await providerReceipt(new Response('{"message_id":"synthetic-id"}')),'synthetic-id');
 assert.equal(await providerReceipt(new Response('{"id":"one","message_id":"two"}')),null);
 assert.equal(await providerReceipt(new Response('{"nested":{"id":"x"}}')),null);
 assert.equal(await providerReceipt(new Response('not JSON "id":"x"')),null);
 assert.equal(await providerReceipt(new Response('{"id":"x"}',{status:400})),null);
 assert.equal(await providerReceipt(new Response('{"id":"x","padding":"'+'a'.repeat(33000)+'"}')),null);
});
