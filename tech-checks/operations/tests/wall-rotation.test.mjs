import test from 'node:test';
import assert from 'node:assert/strict';
// Deno modules outside the Operations ESM package can be CommonJS to Node/tsx.
// Resolve the actual exports and keep all of the rotation/claim assertions.
import * as rotation from '../../supabase/functions/cos-camera-wall/rotation.ts';
const cardClaim=rotation.cardClaim??rotation.default?.cardClaim;
const rotate=rotation.rotate??rotation.default?.rotate;
assert.equal(typeof cardClaim,'function');
assert.equal(typeof rotate,'function');

const row={camera_device_id:1,host:'192.0.2.1'};
const card={action:'snap',camera_id:1,pid:'91000',auto:true};
test('no automatic capture on an invalid A#, wrong port, port zero, or access failure',async()=>{
 for (const b of [{...card,pid:undefined},{...card,camera_id:null},{...card,action:'avsnap',device:1,port:0}]){
  assert.equal((await cardClaim({rpc:()=>assert.fail('no lookup')},b)).state,'denied');
 }
 for(const [data,state] of [['denied','denied'],['paused','skip'],['busy','skip'],['capture','capture']]){
  const r=await cardClaim({rpc:(name,args)=>{
   assert.equal(name,'cos_wall_card_claim_v1');assert.deepEqual(args,{p_device:1,p_port:0,p_pid:card.pid});return {data}
  }},card);assert.equal(r.state,state);
 }
});
test('two viewers can reuse a recent capture with its original time and device',async()=>{
 const at='2026-12-18T17:02:00Z';
 const db={rpc:n=>({data:n==='cos_wall_card_claim_v1'?'saved':[{camera_device_id:2,taken_at:'other'}, {...row,taken_at:at}]}),
  storage:{from:()=>({createSignedUrl:(path,exp)=>{assert.equal(exp,3600);return {data:{signedUrl:path}}},info:()=>({data:{updated_at:at}})})}};
 assert.deepEqual((await cardClaim(db,card)).result,{takenAt:at,url:'1.mp4',id:1});
 assert.deepEqual((await cardClaim(db,{...card,action:'avsnap',device:2,port:1500})).result,{at,taken:0,url:'avigilon/2-1500.jpg',ok:true});
});
test('one camera per router, bounded work and no saved result for an incorrect ID',async()=>{
 for(const invalid of [[row,row],Array.from({length:9},(_,id)=>({host:String(id)}))]){
  await assert.rejects(rotate({rpc:()=>({data:invalid})},()=>assert.fail('capture')),/Invalid/);
 }
 const r=await rotate({rpc:()=>({data:[row]})},async()=>({camera_device_id:2,ok:true}));
 assert.equal(r.ok,false);assert.equal(r.unsaved,1);assert.equal(r.taken,0);
});
test('one slow or failing picture cannot erase the successful receipts',async()=>{
 const list=[row,{camera_device_id:2,host:'192.0.2.2'},{camera_device_id:3,host:'192.0.2.3'}];
 const attempts=[];
 const r=await rotate({rpc:(name,args)=>{
  if(name==='cos_wall_batch_v1'){assert.equal(args.p_limit,8);return {data:list}}
  assert.equal(name,'cos_wall_save_v1');attempts.push(args.p_rows[0].camera_device_id);return {data:1}
 }},async t=>{
   if(t.camera_device_id===2)throw Error('worker lost');
   return {camera_device_id:t.camera_device_id,ok:t.camera_device_id===1};
 });
 assert.deepEqual(attempts,[1,3]);assert.equal(r.requested,3);assert.equal(r.taken,1);assert.equal(r.failed,1);assert.equal(r.unsaved,1);
});
